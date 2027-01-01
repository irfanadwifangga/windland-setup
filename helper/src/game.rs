//! Game mode: starts by itself when a game window comes to the front, ends when the game exits.
//!
//!   windland game          { ok, game, front }  what game mode is doing now
//!   windland game watch    the same, one line per change (the bar starts it; it also does the work)
//!
//! While a game runs:
//!   - the bar keeps toasts back (quiet mode, reason "game") and shows them after the game;
//!   - the fastest power plan is on (Ultimate, else High performance), the old one comes back;
//!   - sync apps (OneDrive, Google Drive, Dropbox by default) run in efficiency mode.
//!
//! While the game window is in front, GlazeWM is paused, so alt+q, alt+f and the like reach the
//! game instead of closing or zooming it. Alt+Tab away and GlazeWM works again.
//!
//! What counts as a game: an exe under a store's game folder (Steam, Epic, Riot, ...), Roblox, or
//! one named in settings.json `game.apps`. `game.ignore` and `game.background` change the lists.
//! What was changed is kept in game.json, so a restarted bar (alt+shift+r) undoes it correctly.

use std::os::windows::process::CommandExt;
use std::process::Command;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::glazewm::Client;
use crate::{lifetime, output, settings, store};

const FILE: &str = "game.json";
const CHECK_EVERY: Duration = Duration::from_millis(1500);
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const HIGH_PERFORMANCE: &str = "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c";

/// Folders that only hold games (lower case, as part of the exe path).
const GAME_FOLDERS: &[&str] = &[
    r"\steamapps\common\",
    r"\epic games\",
    r"\riot games\",
    r"\hoyoplay\games\",
    r"\xboxgames\",
    r"\gog galaxy\games\",
    r"\ea games\",
    r"\ubisoft game launcher\games\",
];
/// Games that install somewhere else, by exe. Roblox has its own folder, but shares it with Roblox
/// Studio, and other starters (Bloxstrap) keep it in theirs.
const GAMES: &[&str] = &["robloxplayerbeta"];
/// Programs in those folders that are not games.
const NOT_GAMES: &[&str] = &[
    "wallpaper32",
    "wallpaper64",
    "ui32",
    "unitycrashhandler32",
    "unitycrashhandler64",
    "crashreportclient",
    "easyanticheat",
    "easyanticheat_eos",
    "start_protected_game",
    "launcher",
    "riotclientservices",
];

/// What game mode changed, so it can be put back.
#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
pub struct State {
    /// The game's exe path; None when no game mode is on.
    pub game: Option<String>,
    /// True while the game is in front and we paused GlazeWM (not when the user had paused it).
    pub paused_glazewm: bool,
    /// The power plan to go back to, when we changed it.
    pub previous_plan: Option<String>,
    /// Processes we put in efficiency mode.
    pub throttled: Vec<u32>,
}

pub fn run(args: &[&str]) {
    match args {
        [] => println!("{}", json(&store::read::<State>(FILE), false)),
        ["watch"] => watch(),
        _ => output::print_error("unknown action"),
    }
}

// ---------------------------------------------------------------------------------------------
// Pure parts (tested)

/// File name without folder and .exe, lower case: "Sky" from "D:\...\Sky.exe".
pub fn exe_stem(path: &str) -> String {
    let name = path.rsplit(['\\', '/']).next().unwrap_or(path).to_lowercase();
    name.strip_suffix(".exe").unwrap_or(&name).to_string()
}

/// Is the program at `path` a game? `extra` and `ignore` are exe names from settings.
pub fn is_game(path: &str, extra: &[String], ignore: &[String]) -> bool {
    let stem = exe_stem(path);
    let named = |list: &[String]| list.iter().any(|name| exe_stem(name) == stem);
    if named(ignore) {
        return false;
    }
    if named(extra) || GAMES.contains(&stem.as_str()) {
        return true;
    }
    let lower = path.to_lowercase();
    GAME_FOLDERS.iter().any(|folder| lower.contains(folder)) && !NOT_GAMES.contains(&stem.as_str())
}

/// The GUID of the active plan in `powercfg /getactivescheme` output.
pub fn active_plan(output: &str) -> Option<String> {
    guid_in(output)
}

/// The fastest plan in `powercfg /list` output: one named Ultimate, else High performance.
pub fn fastest_plan(output: &str) -> Option<String> {
    let lines: Vec<&str> = output.lines().filter(|line| line.contains('(')).collect();
    lines
        .iter()
        .find(|line| line.to_lowercase().contains("ultimate"))
        .and_then(|line| guid_in(line))
        .or_else(|| lines.iter().find_map(|line| guid_in(line).filter(|guid| guid == HIGH_PERFORMANCE)))
}

fn guid_in(text: &str) -> Option<String> {
    text.split(|c: char| !(c.is_ascii_hexdigit() || c == '-'))
        .find(|word| word.len() == 36 && word.matches('-').count() == 4)
        .map(|guid| guid.to_lowercase())
}

fn json(state: &State, front: bool) -> String {
    let game = state.game.as_deref().map(|path| {
        let name = path.rsplit(['\\', '/']).next().unwrap_or(path);
        name.strip_suffix(".exe").or_else(|| name.strip_suffix(".EXE")).unwrap_or(name).to_string()
    });
    serde_json::json!({ "ok": true, "game": game, "front": front && game.is_some() }).to_string()
}

// ---------------------------------------------------------------------------------------------
// The watch loop

fn watch() {
    let mut state: State = store::read(FILE);
    let mut last = String::new();
    // A game mode left on by an earlier run: keep it if the game still runs, else undo it.
    if state.game.as_deref().is_some_and(|game| !system::running(game)) {
        end(&mut state);
    }
    lifetime::print_if_changed(&mut last, json(&state, false));
    lifetime::exit_with_parent();

    loop {
        let config = settings::load().game;
        let front = system::foreground_exe();
        let front_is_game = front.as_deref().is_some_and(|path| is_game(path, &config.apps, &config.ignore));

        match (&state.game, front_is_game) {
            (None, true) => begin(&mut state, front.clone().unwrap_or_default(), &config),
            (Some(game), _) if !system::running(game) => end(&mut state),
            _ => {}
        }
        // GlazeWM paused only while the game itself is in front.
        let game_in_front = state.game.is_some() && front == state.game;
        if game_in_front != state.paused_glazewm {
            set_glazewm_paused(&mut state, game_in_front);
        }
        save(&state);
        if !lifetime::print_if_changed(&mut last, json(&state, game_in_front)) {
            end(&mut state);
            return;
        }
        std::thread::sleep(CHECK_EVERY);
    }
}

fn begin(state: &mut State, game: String, config: &settings::Game) {
    state.game = Some(game);
    if config.power_plan {
        let active = powercfg(&["/getactivescheme"]).as_deref().and_then(active_plan);
        let fastest = powercfg(&["/list"]).as_deref().and_then(fastest_plan);
        if let (Some(active), Some(fastest)) = (active, fastest)
            && active != fastest
            && powercfg(&["/setactive", &fastest]).is_some()
        {
            state.previous_plan = Some(active);
        }
    }
    state.throttled = system::throttle(&config.background);
    save(state);
}

fn end(state: &mut State) {
    if state.paused_glazewm {
        set_glazewm_paused(state, false);
    }
    if let Some(plan) = state.previous_plan.take() {
        powercfg(&["/setactive", &plan]);
    }
    system::unthrottle(&std::mem::take(&mut state.throttled));
    state.game = None;
    save(state);
}

/// Pauses or resumes GlazeWM, but never resumes it when the user paused it themselves.
fn set_glazewm_paused(state: &mut State, pause: bool) {
    let Ok(mut client) = Client::connect() else { return };
    let paused: bool = client.query("paused").unwrap_or(false);
    if pause && !paused {
        if client.run("wm-toggle-pause").is_ok() {
            state.paused_glazewm = true;
        }
    } else if !pause && state.paused_glazewm {
        if paused {
            let _ = client.run("wm-toggle-pause");
        }
        state.paused_glazewm = false;
    }
}

fn save(state: &State) {
    let _ = store::write(FILE, state);
}

fn powercfg(args: &[&str]) -> Option<String> {
    let output = Command::new("powercfg").args(args).creation_flags(CREATE_NO_WINDOW).output().ok()?;
    output.status.success().then(|| String::from_utf8_lossy(&output.stdout).into_owned())
}

/// Windows calls: the window in front, running processes, efficiency mode.
pub mod system {
    use std::collections::HashMap;

    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, PROCESS_POWER_THROTTLING_CURRENT_VERSION, PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
        PROCESS_POWER_THROTTLING_STATE, PROCESS_SET_INFORMATION, ProcessPowerThrottling, SetProcessInformation,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

    use super::exe_stem;

    /// Exe path of the program whose window is in front.
    pub fn foreground_exe() -> Option<String> {
        unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd.is_null() {
                return None;
            }
            let mut pid = 0;
            GetWindowThreadProcessId(hwnd, &mut pid);
            crate::volume::process_name(pid)
        }
    }

    /// (pid, exe name) of every process.
    pub fn processes() -> Vec<(u32, String)> {
        snapshot().into_iter().map(|(pid, _, name)| (pid, name)).collect()
    }

    /// Who started whom: pid -> pid of its parent. The parent may be gone by now.
    pub fn parents() -> HashMap<u32, u32> {
        snapshot().into_iter().map(|(pid, parent, _)| (pid, parent)).collect()
    }

    /// (pid, parent pid, exe name) of every process.
    fn snapshot() -> Vec<(u32, u32, String)> {
        let mut list = Vec::new();
        unsafe {
            let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snapshot.is_null() || snapshot as isize == -1 {
                return list;
            }
            let mut entry: PROCESSENTRY32W = std::mem::zeroed();
            entry.dwSize = size_of::<PROCESSENTRY32W>() as u32;
            let mut ok = Process32FirstW(snapshot, &mut entry);
            while ok != 0 {
                let len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
                list.push((entry.th32ProcessID, entry.th32ParentProcessID, String::from_utf16_lossy(&entry.szExeFile[..len])));
                ok = Process32NextW(snapshot, &mut entry);
            }
            CloseHandle(snapshot);
        }
        list
    }

    /// Does a process with this exe path still run?
    pub fn running(path: &str) -> bool {
        let stem = exe_stem(path);
        processes()
            .into_iter()
            .filter(|(_, name)| exe_stem(name) == stem)
            .any(|(pid, _)| crate::volume::process_name(pid).is_some_and(|p| p.eq_ignore_ascii_case(path)))
    }

    fn set_efficiency(pid: u32, on: bool) -> bool {
        unsafe {
            let handle: HANDLE = OpenProcess(PROCESS_SET_INFORMATION, 0, pid);
            if handle.is_null() {
                return false;
            }
            // On: Windows runs it slowly and on efficient cores. Off: Windows decides again.
            let state = PROCESS_POWER_THROTTLING_STATE {
                Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
                ControlMask: if on { PROCESS_POWER_THROTTLING_EXECUTION_SPEED } else { 0 },
                StateMask: if on { PROCESS_POWER_THROTTLING_EXECUTION_SPEED } else { 0 },
            };
            let ok = SetProcessInformation(
                handle,
                ProcessPowerThrottling,
                (&raw const state).cast(),
                size_of::<PROCESS_POWER_THROTTLING_STATE>() as u32,
            );
            CloseHandle(handle);
            ok != 0
        }
    }

    /// Efficiency mode for every process named in `names`; returns the ones that took it.
    pub fn throttle(names: &[String]) -> Vec<u32> {
        let wanted: Vec<String> = names.iter().map(|name| exe_stem(name)).collect();
        processes()
            .into_iter()
            .filter(|(_, name)| wanted.contains(&exe_stem(name)))
            .filter(|(pid, _)| set_efficiency(*pid, true))
            .map(|(pid, _)| pid)
            .collect()
    }

    pub fn unthrottle(pids: &[u32]) {
        for &pid in pids {
            set_efficiency(pid, false);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn steam_games_are_games_and_their_helpers_are_not() {
        let none: Vec<String> = Vec::new();
        assert!(is_game(r"D:\Program\Steam\steamapps\common\Sky Children of the Light\Sky.exe", &none, &none));
        assert!(is_game(r"C:\Program Files\Epic Games\Fortnite\FortniteClient-Win64-Shipping.exe", &none, &none));
        assert!(!is_game(r"D:\Program\Steam\steamapps\common\wallpaper_engine\wallpaper64.exe", &none, &none));
        assert!(!is_game(r"D:\Program\Steam\steam.exe", &none, &none));
        assert!(!is_game(r"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe", &none, &none));
    }

    #[test]
    fn roblox_is_a_game_wherever_it_lives_and_its_studio_is_not() {
        let roblox = |path: &str| is_game(path, &[], &[]);
        assert!(roblox(r"C:\Users\me\AppData\Local\Roblox\Versions\version-1\RobloxPlayerBeta.exe"));
        assert!(roblox(r"C:\Users\me\AppData\Local\Bloxstrap\Versions\version-1\RobloxPlayerBeta.exe"));
        assert!(!roblox(r"C:\Users\me\AppData\Local\Roblox\Versions\version-1\RobloxStudioBeta.exe"));
        assert!(!roblox(r"C:\Users\me\AppData\Local\Roblox\Versions\version-1\RobloxCrashHandler.exe"));
        assert!(!is_game(r"C:\x\RobloxPlayerBeta.exe", &[], &["RobloxPlayerBeta".to_string()]));
    }

    #[test]
    fn settings_can_add_and_remove_games() {
        let extra = vec!["minecraft.exe".to_string()];
        let ignore = vec!["Sky".to_string()];
        assert!(is_game(r"C:\Games\Minecraft.exe", &extra, &[]));
        assert!(!is_game(r"D:\Steam\steamapps\common\Sky\Sky.exe", &[], &ignore));
    }

    #[test]
    fn reads_power_plans() {
        let list = "Existing Power Schemes (* Active)\n-----\n\
            Power Scheme GUID: 381b4222-f694-41f0-9685-ff5bb260df2e  (Balanced)\n\
            Power Scheme GUID: d245b8f0-9ecf-479f-9fd2-9e32953cf1de  (Ultimate Performance)\n\
            Power Scheme GUID: 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c  (High performance) *\n";
        assert_eq!(fastest_plan(list).as_deref(), Some("d245b8f0-9ecf-479f-9fd2-9e32953cf1de"));
        let no_ultimate = list.replace("(Ultimate Performance)", "(Mine)");
        assert_eq!(fastest_plan(&no_ultimate).as_deref(), Some(HIGH_PERFORMANCE));
        assert_eq!(fastest_plan("Power Scheme GUID: 381b4222-f694-41f0-9685-ff5bb260df2e  (Balanced)"), None);
        assert_eq!(
            active_plan("Power Scheme GUID: 8C5E7FDA-E8BF-4A96-9A85-A6E23A8C635C  (High performance)").as_deref(),
            Some(HIGH_PERFORMANCE)
        );
    }

    #[test]
    fn status_line_names_the_game() {
        let state = State { game: Some(r"D:\x\Sky.exe".into()), ..State::default() };
        assert_eq!(json(&state, true), r#"{"ok":true,"game":"Sky","front":true}"#);
        assert_eq!(json(&State::default(), true), r#"{"ok":true,"game":null,"front":false}"#);
    }
}
