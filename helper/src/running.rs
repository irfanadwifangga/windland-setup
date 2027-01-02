//! Closing a stuck app from the launcher: "kill discord".
//!
//!   windland launcher running          { ok, apps: [{ name, count, windowed }] }
//!   windland launcher killapp <exe>    { ok, name, stopped, failed }
//!
//! Only apps you run yourself are listed: programs in the Windows folder, Windows' own
//! processes (the ports list's protected ones) and Windland's parts are left out, so a stray
//! Enter cannot take down Explorer or the bar. Every process of that exe is stopped, as Task
//! Manager's "End task" does for an app with several processes (browsers, Discord).

use std::collections::{BTreeMap, HashSet};

use serde::Serialize;

use crate::{output, ports};

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct RunningApp {
    /// Exe name as Windows lists it, e.g. "Discord.exe".
    pub name: String,
    /// How many processes it has.
    pub count: usize,
    /// One of them shows a window (the ones you most likely mean come first).
    pub windowed: bool,
}

/// One process: (pid, exe name, full path or None when we may not look at it).
pub type Process = (u32, String, Option<String>);

pub fn print() {
    let apps = group(&processes(), &windowed_pids(), &windows_dir());
    println!("{}", serde_json::json!({ "ok": true, "apps": apps }));
}

pub fn kill(name: &str) {
    let windows = windows_dir();
    let targets: Vec<u32> = processes()
        .into_iter()
        .filter(|process| process.1.eq_ignore_ascii_case(name) && allowed(process, &windows))
        .map(|process| process.0)
        .collect();
    if targets.is_empty() {
        return output::print_error("no app with that name is running (or it is one Windland leaves alone)");
    }
    let stopped = targets.iter().filter(|&&pid| ports::terminate(pid)).count();
    let failed = targets.len() - stopped;
    if stopped == 0 {
        return output::print_error("Windows did not let it close (it may run as administrator)");
    }
    println!("{}", serde_json::json!({ "ok": true, "name": name, "stopped": stopped, "failed": failed }));
}

/// Not Windows' own, not Windland's, and readable (a process we cannot read is another user's
/// or an elevated one: it could not be stopped from here anyway).
pub fn allowed((pid, name, path): &Process, windows_dir: &str) -> bool {
    let Some(path) = path else { return false };
    !ports::is_protected(name, *pid) && !path.to_lowercase().starts_with(windows_dir)
}

/// One row per exe, apps with a window first, then by name.
pub fn group(processes: &[Process], windowed: &HashSet<u32>, windows_dir: &str) -> Vec<RunningApp> {
    let mut apps: BTreeMap<String, RunningApp> = BTreeMap::new();
    for process in processes.iter().filter(|process| allowed(process, windows_dir)) {
        let app = apps
            .entry(process.1.to_lowercase())
            .or_insert_with(|| RunningApp { name: process.1.clone(), count: 0, windowed: false });
        app.count += 1;
        app.windowed |= windowed.contains(&process.0);
    }
    let mut list: Vec<RunningApp> = apps.into_values().collect();
    list.sort_by(|a, b| b.windowed.cmp(&a.windowed).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    list
}

fn processes() -> Vec<Process> {
    crate::game::system::processes()
        .into_iter()
        .map(|(pid, name)| {
            let path = crate::volume::process_name(pid);
            (pid, name, path)
        })
        .collect()
}

/// "c:\windows\" (lowercase), from %SystemRoot%.
pub fn windows_dir() -> String {
    let root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
    format!("{}\\", root.trim_end_matches('\\').to_lowercase())
}

/// Pids that own a visible window with a title.
pub fn windowed_pids() -> HashSet<u32> {
    windows().into_iter().map(|(_, pid)| pid).collect()
}

/// Every visible window with a title and the process that owns it, the front one first.
pub fn windows() -> Vec<(isize, u32)> {
    use windows_sys::Win32::Foundation::{HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowTextLengthW, GetWindowThreadProcessId, IsWindowVisible};

    unsafe extern "system" fn each(hwnd: HWND, data: LPARAM) -> windows_sys::core::BOOL {
        // SAFETY: `data` is the &mut Vec passed to EnumWindows below, alive for the whole call.
        unsafe {
            if IsWindowVisible(hwnd) != 0 && GetWindowTextLengthW(hwnd) > 0 {
                let mut pid = 0u32;
                GetWindowThreadProcessId(hwnd, &mut pid);
                (*(data as *mut Vec<(isize, u32)>)).push((hwnd as isize, pid));
            }
        }
        1
    }

    let mut windows = Vec::new();
    // SAFETY: the callback only touches `windows`, which outlives the call.
    unsafe { EnumWindows(Some(each), &mut windows as *mut Vec<(isize, u32)> as LPARAM) };
    windows
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(pid: u32, name: &str, path: Option<&str>) -> Process {
        (pid, name.into(), path.map(String::from))
    }

    #[test]
    fn groups_apps_and_puts_windowed_ones_first() {
        let list = [
            p(10, "Discord.exe", Some(r"C:\Users\a\AppData\Local\Discord\Discord.exe")),
            p(11, "Discord.exe", Some(r"C:\Users\a\AppData\Local\Discord\Discord.exe")),
            p(12, "aimp.exe", Some(r"C:\Program Files\AIMP\AIMP.exe")),
            p(13, "svchost.exe", Some(r"C:\Windows\System32\svchost.exe")),
            p(14, "notepad.exe", Some(r"C:\Windows\notepad.exe")),
            p(15, "zebar.exe", Some(r"C:\Program Files\glzr.io\Zebar\zebar.exe")),
            p(16, "secret.exe", None),
        ];
        let windowed: HashSet<u32> = [11].into();
        let apps = group(&list, &windowed, r"c:\windows\");
        assert_eq!(
            apps,
            [
                RunningApp { name: "Discord.exe".into(), count: 2, windowed: true },
                RunningApp { name: "aimp.exe".into(), count: 1, windowed: false },
            ]
        );
    }
}
