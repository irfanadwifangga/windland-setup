//! Starting programs the way Explorer does, so they never become our child processes.
//!
//! Through ShellExecute the program starts on its own, like a double click, which is what a
//! browser or a terminal that stays open needs. It also gets none of Zebar's handles (W28);
//! for a child started with std::process::Command, handles.rs sees to that.

use std::path::PathBuf;

use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::{SHOW_WINDOW_CMD, SW_HIDE, SW_SHOWNORMAL};
use windows::core::PCWSTR;

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(Some(0)).collect()
}

/// Opens `file` (a program, a folder, a document or a web address) with optional arguments.
pub fn execute(file: &str, parameters: Option<&str>) -> Result<(), String> {
    start(file, parameters, SW_SHOWNORMAL)
}

/// The same for a command line tool, without flashing its console window. What the tool opens shows as usual.
pub fn execute_hidden(file: &str, parameters: Option<&str>) -> Result<(), String> {
    start(file, parameters, SW_HIDE)
}

fn start(file: &str, parameters: Option<&str>, show: SHOW_WINDOW_CMD) -> Result<(), String> {
    let verb = wide("open");
    let file = wide(file);
    let parameters = parameters.map(wide);
    // SAFETY: every string ends in 0 and lives until the call returns.
    let result = unsafe {
        ShellExecuteW(
            None,
            PCWSTR(verb.as_ptr()),
            PCWSTR(file.as_ptr()),
            parameters.as_ref().map_or(PCWSTR::null(), |p| PCWSTR(p.as_ptr())),
            PCWSTR::null(),
            show,
        )
    };
    // Above 32 means it started (Windows' old convention for this call).
    if result.0 as isize > 32 { Ok(()) } else { Err(format!("Windows could not open it (code {})", result.0 as isize)) }
}

/// The full path of a program on PATH, like `where`.
pub fn which(exe: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path).map(|dir| dir.join(exe)).find(|candidate| candidate.is_file())
}
