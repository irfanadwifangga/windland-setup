//! For long-running commands that Zebar starts with shellSpawn (`notifications watch`,
//! `media watch`): print JSON lines, and exit on our own when Zebar goes away.
//! Shared module since the second watch command arrived (it lived in notifications/watch.rs).
//!
//!   stdin thread   reads until stdin closes (Zebar dropped the pipe) -> exit
//!   parent thread  checks every 5 s that the parent process (Zebar) still runs -> else exit

use std::io::{Read, Write};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

const CHECK_EVERY: Duration = Duration::from_secs(5);

/// Starts both exit watchers. Call it after the first line is printed, so a quick
/// `'' | windland ... watch` still gets one result before stdin reads as closed.
pub fn exit_with_parent() {
    std::thread::spawn(exit_when_stdin_closes);
    if let Some(parent) = parent::id() {
        std::thread::spawn(move || exit_when_gone(parent));
    }
}

/// Tells whether the process that started us is gone.
fn parent_gone() -> impl Fn() -> bool {
    let parent = parent::id();
    move || parent.is_some_and(|parent| !parent::is_alive(parent))
}

/// Tells whether to end: any line on stdin asks for it, or the bar is gone. For a command that has
/// to tidy up first.
pub fn told_to_stop() -> impl Fn() -> bool {
    let stop = Arc::new(AtomicBool::new(false));
    let told = Arc::clone(&stop);
    std::thread::spawn(move || {
        let _ = std::io::stdin().read_line(&mut String::new());
        told.store(true, Ordering::SeqCst);
    });
    let is_gone = parent_gone();
    move || stop.load(Ordering::SeqCst) || is_gone()
}

/// Prints `line` unless it equals the last one. False when stdout is gone (nobody reads us).
pub fn print_if_changed(last: &mut String, line: String) -> bool {
    if line == *last {
        return true;
    }
    let written = print_line(&line);
    *last = line;
    written
}

/// One line, flushed at once: Zebar reads line by line, and stdout is buffered in a pipe.
pub fn print_line(line: &str) -> bool {
    let mut out = std::io::stdout().lock();
    writeln!(out, "{line}").and_then(|_| out.flush()).is_ok()
}

fn exit_when_stdin_closes() {
    let mut sink = [0u8; 256];
    let mut stdin = std::io::stdin();
    while matches!(stdin.read(&mut sink), Ok(n) if n > 0) {}
    std::process::exit(0);
}

fn exit_when_gone(parent: u32) {
    loop {
        std::thread::sleep(CHECK_EVERY);
        if !parent::is_alive(parent) {
            std::process::exit(0);
        }
    }
}

/// Win32 calls for "who started me, and is it still running?". Rust's std has no parent pid.
mod parent {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE, STILL_ACTIVE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};

    /// Walks a snapshot of all processes to find our own entry and its parent id.
    pub fn id() -> Option<u32> {
        let me = std::process::id();
        // SAFETY: plain Win32 calls; the snapshot handle is closed on every path below, and
        // `entry` is a correctly sized, zero-initialised struct as the API requires.
        unsafe {
            let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snapshot == INVALID_HANDLE_VALUE {
                return None;
            }
            let mut entry: PROCESSENTRY32W = std::mem::zeroed();
            entry.dwSize = size_of::<PROCESSENTRY32W>() as u32;
            let mut found = None;
            let mut ok = Process32FirstW(snapshot, &mut entry) != 0;
            while ok {
                if entry.th32ProcessID == me {
                    found = Some(entry.th32ParentProcessID);
                    break;
                }
                ok = Process32NextW(snapshot, &mut entry) != 0;
            }
            CloseHandle(snapshot);
            found
        }
    }

    pub fn is_alive(pid: u32) -> bool {
        // SAFETY: the handle is checked for null and closed after use.
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if handle.is_null() {
                return false; // gone (or not ours to look at: treat as gone, like the Bun version)
            }
            let mut code = 0u32;
            let ok = GetExitCodeProcess(handle, &mut code) != 0;
            CloseHandle(handle);
            ok && code == STILL_ACTIVE as u32
        }
    }

    #[cfg(test)]
    mod tests {
        #[test]
        fn finds_a_living_parent() {
            // cargo test runs us from cargo, which is still running
            let parent = super::id().expect("a parent process");
            assert!(super::is_alive(parent));
            assert!(super::is_alive(std::process::id()));
        }
    }
}
