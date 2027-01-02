//! windland.log in the state folder: one line per error, so a bar that silently shows nothing
//! can be explained afterwards (`windland log`, or open the file).
//! Only real errors go in. Normal states such as "nothing is playing" are not errors.
//! Messages never contain the iCal addresses (calendar errors are written without them).

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::sync::{Mutex, OnceLock};

use crate::store;

const FILE: &str = "windland.log";
/// When the log grows past this, it becomes windland.old.log and a new one starts.
const MAX_BYTES: u64 = 256 * 1024;
/// `{ ok: false }` answers that only describe the situation, not a failure.
const NOT_ERRORS: [&str; 20] = [
    "no-session",
    "not-configured",
    "arke-missing",
    "arke-too-old",
    "arke-not-ready",
    "clip-secret",
    "clip-gone",
    "clip-pins-full",
    "share-folder",
    "share-no-network",
    "share-nothing-copied",
    "lyrics-busy",
    "lyrics-offline",
    "claude-missing",
    "claude-no-limits",
    "drive-missing",
    "drive-signed-out",
    "drive-nothing",
    "convert-missing",
    "convert-nothing",
];

static COMMAND: OnceLock<String> = OnceLock::new();
static LAST: Mutex<Option<String>> = Mutex::new(None);

/// Called once in main, so every line says which command failed.
pub fn set_command(args: &[&str]) {
    let _ = COMMAND.set(describe(args));
}

/// Long hex is a text of the person's own (a note, a search, something to copy) or an id, which
/// says nothing here: both stay out of the log.
fn describe(args: &[&str]) -> String {
    let is_hex = |arg: &str| arg.len() >= 8 && arg.bytes().all(|byte| byte.is_ascii_hexdigit());
    args.iter().map(|arg| if is_hex(arg) { "…" } else { arg }).collect::<Vec<_>>().join(" ")
}

pub fn error(message: &str) {
    if NOT_ERRORS.contains(&message) {
        return;
    }
    // A watch can run into the same error every few seconds: one line is enough.
    if let Ok(mut last) = LAST.lock() {
        if last.as_deref() == Some(message) {
            return;
        }
        *last = Some(message.to_string());
    }
    let time = chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
    let command = COMMAND.get().map_or("?", String::as_str);
    // Writing the log must never break the command that failed, so its own errors are dropped.
    let _ = append(&line(&time, command, message));
}

/// `windland log`: the last lines, newest last.
pub fn show() {
    let path = store::path(FILE);
    match fs::read_to_string(&path) {
        Ok(text) => {
            let lines: Vec<&str> = text.lines().collect();
            for line in &lines[lines.len().saturating_sub(20)..] {
                println!("{line}");
            }
            println!("({} line(s) in {})", lines.len(), path.display());
        }
        Err(_) => println!("No errors logged yet ({} does not exist).", path.display()),
    }
}

/// For `doctor`: how many errors are logged and the newest one.
pub fn summary() -> Option<(usize, String)> {
    let text = fs::read_to_string(store::path(FILE)).ok()?;
    let last = text.lines().last()?.to_string();
    Some((text.lines().count(), last))
}

fn line(time: &str, command: &str, message: &str) -> String {
    // One entry per line, even when a message has line breaks in it.
    format!("{time} [{command}] {}\n", message.replace(['\r', '\n'], " "))
}

fn append(line: &str) -> std::io::Result<()> {
    if cfg!(test) {
        return Ok(()); // tests of other modules print errors too; keep the real log clean
    }
    let path = store::path(FILE);
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    if fs::metadata(&path).is_ok_and(|meta| meta.len() > MAX_BYTES) {
        fs::rename(&path, store::path("windland.old.log"))?; // replaces the older one
    }
    OpenOptions::new().create(true).append(true).open(&path)?.write_all(line.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_text_in_the_arguments_stays_out() {
        // "Hunter2!x" as hex, and the id of a clip.
        assert_eq!(describe(&["launcher", "copy-text", "48756e746572322178"]), "launcher copy-text …");
        assert_eq!(describe(&["launcher", "clip", "pin", "0123456789abcdef"]), "launcher clip pin …");
        assert_eq!(describe(&["launcher", "kill", "12345", "3000"]), "launcher kill 12345 3000");
        assert_eq!(describe(&["launcher", "timer", "add", "600"]), "launcher timer add 600");
    }

    #[test]
    fn one_entry_per_line() {
        assert_eq!(
            line("2026-12-29 23:59:00", "calendar events", "fetch failed:\r\ntimeout"),
            "2026-12-29 23:59:00 [calendar events] fetch failed:  timeout\n"
        );
    }
}
