//! Quick timers from the launcher: "timer 10m cek render" rings in ten minutes.
//!
//!   windland launcher timers                     { ok, timers: [{ id, label, ends, seconds }] }  soonest first
//!   windland launcher timer add <seconds> [hex]  { ok, timer }   the label as hex, like notes
//!   windland launcher timer del <id>             { ok }          cancels it
//!   windland timer watch                         the list now and on every change
//!   windland timer done <id>                     { ok }          the toast widget rang it
//!
//! Kept in %LOCALAPPDATA%\windland\timers.json. Nothing waits in the background here: the toast
//! widget watches the list, sets its own clock for each timer and rings it, so a timer survives
//! a bar restart (alt+shift+r) and rings late, but rings, after the PC slept.

use std::hash::{DefaultHasher, Hash, Hasher};

use serde::{Deserialize, Serialize};

use crate::{notes, notifications, output, store};

const FILE: &str = "timers.json";
pub const MAX_SECONDS: u64 = 24 * 60 * 60;
pub const MAX_TIMERS: usize = 20;
pub const MAX_LABEL: usize = 80;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Timer {
    pub id: String,
    pub label: String,
    /// Unix milliseconds.
    pub ends: i64,
    /// How long it was set for, for "10 min" in the toast.
    pub seconds: u64,
}

pub fn run(args: &[&str]) {
    match args {
        ["watch"] => notifications::watch_files(&[store::path(FILE)], list_json),
        ["done", id] => remove(id),
        _ => output::print_error("unknown action"),
    }
}

/// The launcher's commands (`windland launcher timer ...`).
pub fn launcher(args: &[&str]) {
    match args {
        ["add", seconds] => add(seconds, ""),
        ["add", seconds, hex] => add(seconds, hex),
        ["del", id] => remove(id),
        _ => output::print_error("unknown action"),
    }
}

pub fn print_list() {
    println!("{}", list_json());
}

fn list_json() -> String {
    let mut timers: Vec<Timer> = store::read(FILE);
    timers.sort_by_key(|timer| timer.ends);
    serde_json::json!({ "ok": true, "timers": timers }).to_string()
}

fn add(seconds: &str, hex: &str) {
    let Ok(seconds) = seconds.parse::<u64>() else { return output::print_error("seconds must be a number") };
    let label = if hex.is_empty() { Some(String::new()) } else { notes::decode(hex) };
    let Some(label) = label else { return output::print_error("the label is not valid text") };
    let mut timers: Vec<Timer> = store::read(FILE);
    let timer = match insert(&mut timers, seconds, &label, now_ms()) {
        Ok(timer) => timer,
        Err(error) => return output::print_error(error),
    };
    match store::write(FILE, &timers) {
        Ok(()) => println!("{}", serde_json::json!({ "ok": true, "timer": timer })),
        Err(error) => output::print_error(&error.to_string()),
    }
}

fn remove(id: &str) {
    let mut timers: Vec<Timer> = store::read(FILE);
    let before = timers.len();
    timers.retain(|timer| timer.id != id);
    if timers.len() == before {
        // Already rung or cancelled (two clicks, two widgets): nothing to do.
        return println!("{}", serde_json::json!({ "ok": true, "gone": true }));
    }
    match store::write(FILE, &timers) {
        Ok(()) => println!("{}", serde_json::json!({ "ok": true })),
        Err(error) => output::print_error(&error.to_string()),
    }
}

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

/// Adds a timer of `seconds` with a trimmed, cut label.
pub fn insert(timers: &mut Vec<Timer>, seconds: u64, label: &str, now_ms: i64) -> Result<Timer, &'static str> {
    if seconds == 0 || seconds > MAX_SECONDS {
        return Err("a timer runs from 1 second to 24 hours");
    }
    if timers.len() >= MAX_TIMERS {
        return Err("too many timers running");
    }
    let label: String = label.trim().chars().take(MAX_LABEL).collect();
    let ends = now_ms + seconds as i64 * 1000;
    let mut hasher = DefaultHasher::new();
    (ends, &label, timers.len()).hash(&mut hasher);
    let timer = Timer { id: format!("{:016x}", hasher.finish()), label, ends, seconds };
    timers.push(timer.clone());
    Ok(timer)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adds_with_end_time_and_clean_label() {
        let mut timers = Vec::new();
        let timer = insert(&mut timers, 600, "  cek render  ", 1_000).unwrap();
        assert_eq!(timer.ends, 601_000);
        assert_eq!(timer.label, "cek render");
        assert_eq!(timer.id.len(), 16);
        assert_eq!(timers.len(), 1);
        let long = insert(&mut timers, 5, &"x".repeat(200), 1_000).unwrap();
        assert_eq!(long.label.chars().count(), MAX_LABEL);
        assert_ne!(long.id, timer.id);
    }

    #[test]
    fn refuses_odd_lengths_and_too_many() {
        let mut timers = Vec::new();
        assert!(insert(&mut timers, 0, "", 0).is_err());
        assert!(insert(&mut timers, MAX_SECONDS + 1, "", 0).is_err());
        for i in 0..MAX_TIMERS {
            insert(&mut timers, 60 + i as u64, "", 0).unwrap();
        }
        assert!(insert(&mut timers, 60, "", 0).is_err());
    }
}
