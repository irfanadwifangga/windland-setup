//! Starting programs the way Explorer does, so they never become our child processes.
//!
//! A child started with std::process::Command inherits Zebar's handles (W28) and holds them
//! for as long as it runs. Through ShellExecute the program starts on its own, like a double
//! click, which is what a browser or a terminal that stays open needs.

use std::path::PathBuf;

use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
use windows::core::PCWSTR;

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(Some(0)).collect()
}

/// Opens `file` (a program, a folder, a document or a web address) with optional arguments.
pub fn execute(file: &str, parameters: Option<&str>) -> Result<(), String> {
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
            SW_SHOWNORMAL,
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
