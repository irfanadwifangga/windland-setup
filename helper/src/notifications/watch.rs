//! `notifications watch`: print the list now, then again on every change, until Zebar goes away.
//!
//! Three threads, each blocking on one thing (simpler than one loop polling everything):
//!   main    waits for file events in the database folder (or 5 s, as a fallback) and prints
//!   stdin   reads until stdin closes (Zebar killed the pipe) -> exit
//!   parent  checks every 5 s that the parent process (Zebar) is still alive -> else exit

use std::io::{Read, Write};
use std::path::Path;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::Duration;

use notify::{RecursiveMode, Watcher};

const FALLBACK: Duration = Duration::from_secs(5);
/// Windows writes db + wal in bursts: wait until it is quiet for this long.
const SETTLE: Duration = Duration::from_millis(250);

pub fn run(db_path: impl AsRef<Path>, read_json: fn() -> String) {
    let mut last = String::new();
    // The first result goes out before anything can make us exit.
    if !print_if_changed(&mut last, read_json()) {
        return;
    }
    std::thread::spawn(exit_when_stdin_closes);
    if let Some(parent) = parent::id() {
        std::thread::spawn(move || exit_when_gone(parent));
    }

    let (sender, events) = mpsc::channel();
    // Keep `_watcher` alive: dropping it stops the watching. Without a watcher the 5 s
    // fallback still catches every change, just later.
    let _watcher = notify::recommended_watcher(sender).and_then(|mut watcher| {
        let folder = db_path.as_ref().parent().unwrap_or(Path::new("."));
        watcher.watch(folder, RecursiveMode::NonRecursive)?;
        Ok(watcher)
    });

    loop {
        match events.recv_timeout(FALLBACK) {
            Ok(_) => while events.recv_timeout(SETTLE).is_ok() {}, // swallow the burst
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => std::thread::sleep(FALLBACK), // no watcher
        }
        if !print_if_changed(&mut last, read_json()) {
            return;
        }
    }
}

/// Prints `line` unless it equals the last one. False when stdout is gone (nobody reads us).
fn print_if_changed(last: &mut String, line: String) -> bool {
    if line == *last {
        return true;
    }
    let mut out = std::io::stdout().lock();
    // Zebar reads line by line, so flush every line (stdout is buffered in a pipe).
    let written = writeln!(out, "{line}").and_then(|_| out.flush()).is_ok();
    *last = line;
    written
}

fn exit_when_stdin_closes() {
    let mut sink = [0u8; 256];
    let mut stdin = std::io::stdin();
    while matches!(stdin.read(&mut sink), Ok(n) if n > 0) {}
    std::process::exit(0);
}

fn exit_when_gone(parent: u32) {
    loop {
        std::thread::sleep(FALLBACK);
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
