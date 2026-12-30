//! `notifications watch`: print the list now, then again on every change, until Zebar goes away.
//!
//! The main thread waits for file events in the database folder (or 5 s, as a fallback) and
//! prints; `lifetime` handles exiting when Zebar closes our stdin or quits.

use std::path::PathBuf;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::Duration;

use notify::{RecursiveMode, Watcher};

use crate::lifetime;

const FALLBACK: Duration = Duration::from_secs(5);
/// Windows writes db + wal in bursts: wait until it is quiet for this long.
const SETTLE: Duration = Duration::from_millis(250);

/// Watches the folder of each file (Windows' database, windland's inbox...).
pub fn run(files: &[PathBuf], read_json: fn() -> String) {
    let mut last = String::new();
    // The first result goes out before anything can make us exit.
    if !lifetime::print_if_changed(&mut last, read_json()) {
        return;
    }
    lifetime::exit_with_parent();

    let (sender, events) = mpsc::channel();
    // Keep `_watcher` alive: dropping it stops the watching. Without a watcher the 5 s
    // fallback still catches every change, just later.
    // A folder that cannot be watched (not there yet) is left to the fallback.
    let _watcher = notify::recommended_watcher(sender).map(|mut watcher| {
        for folder in files.iter().filter_map(|file| file.parent()) {
            let _ = watcher.watch(folder, RecursiveMode::NonRecursive);
        }
        watcher
    });

    loop {
        match events.recv_timeout(FALLBACK) {
            Ok(_) => while events.recv_timeout(SETTLE).is_ok() {}, // swallow the burst
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => std::thread::sleep(FALLBACK), // no watcher
        }
        if !lifetime::print_if_changed(&mut last, read_json()) {
            return;
        }
    }
}
