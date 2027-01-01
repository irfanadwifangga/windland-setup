//! `windland volume app <app>` [`set <0-100>` | `mute on|off`]: the volume of one app (as in
//! Windows' volume mixer), so the media card can turn the music down without touching Discord
//! or a game. `<app>` is the media session's app id ("AIMP.exe", "Spotify.exe", "Chrome", ...),
//! matched to the app's audio sessions by process name. An app can have several sessions
//! (browsers do): all of them are changed, the loudest one is reported.
//!
//! `current` as `<app>` means the app the media card shows. `set` above 0 also unmutes, like
//! Windows' own slider, so a drag needs one call per step.
//!
//!   { ok, app, volume, muted }   or   { ok: false, error: "no-audio" } when the app plays nothing
//!
//! `windland volume list`: every app with sound, for the mixer in the media panel.
//!   { ok, apps: [{ app, volume, muted }] }   (AIMP included, with its own volume)
//!
//! Windows' audio API is COM (WASAPI): device enumerator -> default speakers -> session manager
//! -> one ISimpleAudioVolume per app session.

use serde::Serialize;
use windows::Win32::Media::Audio::{
    DEVICE_STATE_ACTIVE, eRender, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator, ISimpleAudioVolume,
    MMDeviceEnumerator,
};
use windows::Win32::System::Com::{CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx};
use windows::core::Interface;
use windows_sys::Win32::Foundation::CloseHandle;
use windows_sys::Win32::System::Threading::{
    OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};

use crate::media::aimp::{self, Aimp};
use crate::{output, running};

#[derive(Debug, PartialEq, Serialize)]
pub struct AppVolume {
    pub ok: bool,
    pub app: String,
    /// 0-100
    pub volume: u8,
    pub muted: bool,
}

pub fn run(args: &[&str]) {
    // `current` = the app of the media session the bar shows (see media::current_app_id).
    let current;
    let args: Vec<&str> = match args {
        ["app", "current", rest @ ..] => {
            let Some(app) = crate::media::current_app_id() else { return output::print_error("no-session") };
            current = app;
            ["app", current.as_str()].into_iter().chain(rest.iter().copied()).collect()
        }
        _ => args.to_vec(),
    };
    let args = args.as_slice();
    // AIMP: its own volume (see Aimp::volume), not the mixer's.
    if let ["app", app, rest @ ..] = args
        && aimp::is_aimp(app)
        && let Some(player) = Aimp::find()
    {
        return println!("{}", aimp_volume(&player, app, rest));
    }
    let line = match args {
        ["list"] => list(),
        ["app", app] => report(app),
        ["app", app, "set", level] => match level.parse::<u8>() {
            Ok(level) if level <= 100 => change(app, |v| unsafe {
                v.SetMasterVolume(f32::from(level) / 100.0, std::ptr::null())?;
                if level > 0 {
                    v.SetMute(false, std::ptr::null())?;
                }
                Ok(())
            }),
            _ => output::error_json("bad level"),
        },
        ["app", app, "mute", state @ ("on" | "off")] => {
            let mute = *state == "on";
            change(app, |v| unsafe { v.SetMute(mute, std::ptr::null()) })
        }
        _ => output::error_json("unknown action"),
    };
    println!("{line}");
}

fn aimp_volume(player: &Aimp, app: &str, rest: &[&str]) -> String {
    match rest {
        [] => {}
        ["set", level] => match level.parse::<u8>() {
            Ok(level) if level <= 100 => {
                player.set_volume(level);
                if level > 0 {
                    player.set_mute(false);
                }
            }
            _ => return output::error_json("bad level"),
        },
        ["mute", state @ ("on" | "off")] => player.set_mute(*state == "on"),
        _ => return output::error_json("unknown action"),
    }
    output::json(&AppVolume { ok: true, app: app.to_string(), volume: player.volume(), muted: player.muted() })
}

fn report(app: &str) -> String {
    match read(app) {
        Ok(Some(found)) => output::json(&found),
        Ok(None) => output::error_json("no-audio"),
        Err(error) => output::error_json(&error.message()),
    }
}

fn change(app: &str, apply: impl Fn(&ISimpleAudioVolume) -> windows::core::Result<()>) -> String {
    let result = sessions_of(app).and_then(|sessions| {
        for volume in &sessions {
            apply(volume)?;
        }
        Ok(sessions.len())
    });
    match result {
        Ok(0) => output::error_json("no-audio"),
        Ok(_) => report(app),
        Err(error) => output::error_json(&error.message()),
    }
}

fn read(app: &str) -> windows::core::Result<Option<AppVolume>> {
    let mut best: Option<AppVolume> = None;
    for volume in sessions_of(app)? {
        // SAFETY: plain COM getters on a live interface.
        let (level, muted) = unsafe { (volume.GetMasterVolume()?, volume.GetMute()?.as_bool()) };
        let level = (level * 100.0).round().clamp(0.0, 100.0) as u8;
        if best.as_ref().is_none_or(|b| level > b.volume) {
            best = Some(AppVolume { ok: true, app: app.to_string(), volume: level, muted });
        }
    }
    Ok(best)
}

/// The volume controls of every audio session of this app, on any active output device
/// (an app can play on another device than the default one).
fn sessions_of(app: &str) -> windows::core::Result<Vec<ISimpleAudioVolume>> {
    let wanted = app_key(app);
    Ok(all_sessions()?
        .into_iter()
        .filter(|session| session.process.as_deref().is_some_and(|name| app_key(name) == wanted))
        .map(|session| session.volume)
        .collect())
}

/// Processes that play this app's sound (an app can have several, a browser's audio runs in a
/// helper process). For the visualizer, which listens to them alone.
pub fn pids_of(app: &str) -> Vec<u32> {
    let wanted = app_key(app);
    all_sessions()
        .unwrap_or_default()
        .into_iter()
        .filter(|session| session.pid != 0 && session.process.as_deref().is_some_and(|name| app_key(name) == wanted))
        .map(|session| session.pid)
        .collect()
}

struct Session {
    pid: u32,
    /// exe path; None for system sounds (pid 0) or a process we may not look at
    process: Option<String>,
    volume: ISimpleAudioVolume,
}

fn all_sessions() -> windows::core::Result<Vec<Session>> {
    let mut found = Vec::new();
    // SAFETY: COM calls in the documented order; every interface is released by its Drop.
    unsafe {
        // Ok, or "already initialised" on this thread: both fine.
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let devices = enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
        for d in 0..devices.GetCount()? {
            let device = devices.Item(d)?;
            let Ok(manager) = device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else { continue };
            let sessions = manager.GetSessionEnumerator()?;
            for index in 0..sessions.GetCount()? {
                let session = sessions.GetSession(index)?;
                let Ok(control) = session.cast::<IAudioSessionControl2>() else { continue };
                let pid = control.GetProcessId().unwrap_or(0);
                let process = if pid == 0 { None } else { process_name(pid) };
                found.push(Session { pid, process, volume: session.cast::<ISimpleAudioVolume>()? });
            }
        }
    }
    Ok(found)
}

#[derive(Debug, PartialEq, Serialize)]
struct Mixed {
    /// exe name, e.g. "Discord.exe": what `volume app <app>` takes
    app: String,
    volume: u8,
    muted: bool,
}

/// `windland volume list`: one row per app (its sessions together, the loudest one shown),
/// in the order Windows lists them, plus AIMP with its own volume when it runs.
fn list() -> String {
    let sessions = match all_sessions() {
        Ok(sessions) => sessions,
        Err(error) => return output::error_json(&error.message()),
    };
    let windows = running::windows_dir();
    let mut apps: Vec<Mixed> = Vec::new();
    for session in &sessions {
        let Some(path) = session.process.as_deref() else { continue }; // system sounds
        if !in_mixer(path, &windows) {
            continue;
        }
        let app = path.rsplit('\\').next().unwrap_or(path).to_string();
        // SAFETY: plain COM getters on a live interface.
        let Ok((level, muted)) = (unsafe { session.volume.GetMasterVolume().and_then(|l| Ok((l, session.volume.GetMute()?.as_bool()))) }) else {
            continue;
        };
        let volume = (level * 100.0).round().clamp(0.0, 100.0) as u8;
        match apps.iter_mut().find(|row| app_key(&row.app) == app_key(&app)) {
            Some(row) if volume > row.volume => (row.volume, row.muted) = (volume, muted),
            Some(_) => {}
            None => apps.push(Mixed { app, volume, muted }),
        }
    }
    if let Some(player) = Aimp::find()
        && !apps.iter().any(|row| aimp::is_aimp(&row.app))
    {
        apps.push(Mixed { app: "AIMP.exe".into(), volume: player.volume(), muted: player.muted() });
    }
    serde_json::json!({ "ok": true, "apps": apps }).to_string()
}

/// An app you would mix. The visualizer listening (`windland audio watch`) has a session too, and
/// so does a part of Windows like the sound driver's service.
fn in_mixer(path: &str, windows_dir: &str) -> bool {
    app_key(path) != "windland" && !path.to_lowercase().starts_with(windows_dir)
}

/// "C:\...\AIMP.exe", "AIMP.exe" and "aimp" all become "aimp"; store apps
/// ("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify") become their last part ("spotify").
fn app_key(id: &str) -> String {
    let name = id.rsplit(['\\', '/', '!']).next().unwrap_or(id).to_ascii_lowercase();
    name.strip_suffix(".exe").unwrap_or(&name).to_string()
}

/// The exe path of a running process, or None if it is gone or protected.
pub fn process_name(pid: u32) -> Option<String> {
    // SAFETY: the handle is checked, used once and closed; the buffer outlives the call.
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }
        let mut buffer = [0u16; 1024];
        let mut length = buffer.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, PROCESS_NAME_WIN32, buffer.as_mut_ptr(), &mut length);
        CloseHandle(handle);
        (ok != 0).then(|| String::from_utf16_lossy(&buffer[..length as usize]))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_ids_and_process_paths_meet_in_the_middle() {
        assert_eq!(app_key(r"C:\Program Files\AIMP\AIMP.exe"), "aimp");
        assert_eq!(app_key("AIMP.exe"), "aimp");
        assert_eq!(app_key("Chrome"), "chrome");
        assert_eq!(app_key(r"C:\Program Files\Google\Chrome\Application\chrome.exe"), "chrome");
        assert_eq!(app_key("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"), "spotify");
    }

    #[test]
    fn the_mixer_has_apps_only() {
        let listed = |path: &str| in_mixer(path, r"c:\windows\");
        assert!(listed(r"C:\Users\me\AppData\Local\Discord\app-1.0\Discord.exe"));
        assert!(!listed(r"C:\Users\me\.cargo\bin\windland.exe"));
        assert!(!listed(r"C:\WINDOWS\System32\DriverStore\FileRepository\realtekservice.inf_amd64_1\RtkAudUService64.exe"));
    }
}
