//! `notifications watch`: print the list now, then again on every change, until Zebar goes away.
//!
//! The main thread waits for file events in the database folder (or 5 s, as a fallback) and
//! prints; `lifetime` handles exiting when Zebar closes our stdin or quits.

use std::path::Path;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::Duration;

use notify::{RecursiveMode, Watcher};

use crate::lifetime;

const FALLBACK: Duration = Duration::from_secs(5);
/// Windows writes db + wal in bursts: wait until it is quiet for this long.
const SETTLE: Duration = Duration::from_millis(250);

pub fn run(db_path: impl AsRef<Path>, read_json: fn() -> String) {
    let mut last = String::new();
    // The first result goes out before anything can make us exit.
    if !lifetime::print_if_changed(&mut last, read_json()) {
        return;
    }
    lifetime::exit_with_parent();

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
        if !lifetime::print_if_changed(&mut last, read_json()) {
            return;
        }
    }
}
