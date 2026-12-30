//! Quick notes from the launcher: type "note ..." and Enter keeps it.
//!
//!   windland launcher notes                   { ok, notes: [{ id, text, at }] }  newest first
//!   windland launcher note add <hex utf-8>    { ok, note }
//!   windland launcher note copy <id>          { ok }  the note's text on the clipboard
//!   windland launcher note del <id>           { ok }
//!
//! The text comes as hex so any character passes the widget's argument check (zpack.json).
//! Kept in %LOCALAPPDATA%\windland\notes.json as plain text: for passwords and keys, the
//! clipboard history (encrypted, 30 minutes) is the place.

use std::hash::{DefaultHasher, Hash, Hasher};

use serde::{Deserialize, Serialize};

use crate::{clipboard, output, store};

const FILE: &str = "notes.json";
pub const MAX_NOTES: usize = 200;
pub const MAX_CHARS: usize = 2000;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Note {
    pub id: String,
    pub text: String,
    /// Unix seconds.
    pub at: i64,
}

pub fn run(args: &[&str]) {
    match args {
        ["add", hex] => add(hex),
        ["copy", id] => copy(id),
        ["del", id] => delete(id),
        _ => output::print_error("unknown action"),
    }
}

pub fn print_list() {
    let notes: Vec<Note> = store::read(FILE);
    println!("{}", serde_json::json!({ "ok": true, "notes": notes }));
}

fn add(hex: &str) {
    let Some(text) = decode(hex) else { return output::print_error("the note is not valid text") };
    let mut notes: Vec<Note> = store::read(FILE);
    let Some(note) = insert(&mut notes, &text, now()) else { return output::print_error("the note is empty") };
    if let Err(error) = store::write(FILE, &notes) {
        return output::print_error(&error.to_string());
    }
    println!("{}", serde_json::json!({ "ok": true, "note": note }));
}

fn copy(id: &str) {
    let notes: Vec<Note> = store::read(FILE);
    let Some(note) = notes.iter().find(|note| note.id == id) else { return output::print_error("unknown note") };
    if !clipboard::set_plain(&note.text) {
        return output::print_error("could not set the clipboard");
    }
    println!("{}", serde_json::json!({ "ok": true }));
}

fn delete(id: &str) {
    let mut notes: Vec<Note> = store::read(FILE);
    let before = notes.len();
    notes.retain(|note| note.id != id);
    if notes.len() == before {
        return output::print_error("unknown note");
    }
    match store::write(FILE, &notes) {
        Ok(()) => println!("{}", serde_json::json!({ "ok": true })),
        Err(error) => output::print_error(&error.to_string()),
    }
}

fn now() -> i64 {
    chrono::Utc::now().timestamp()
}

/// "68690a" -> "hi\n". None for odd length, a bad digit or bytes that are not UTF-8.
pub fn decode(hex: &str) -> Option<String> {
    if hex.len() % 2 != 0 {
        return None;
    }
    let bytes = (0..hex.len())
        .step_by(2)
        .map(|i| hex.get(i..i + 2).and_then(|pair| u8::from_str_radix(pair, 16).ok()))
        .collect::<Option<Vec<u8>>>()?;
    String::from_utf8(bytes).ok()
}

/// Trims and cuts the text, puts it first; the same text again only moves up.
/// The oldest notes beyond MAX_NOTES go. None when nothing is left after trimming.
pub fn insert(notes: &mut Vec<Note>, text: &str, now: i64) -> Option<Note> {
    let text: String = text.trim().chars().take(MAX_CHARS).collect();
    if text.is_empty() {
        return None;
    }
    notes.retain(|note| note.text != text);
    let note = Note { id: id_for(&text, now), text, at: now };
    notes.insert(0, note.clone());
    notes.truncate(MAX_NOTES);
    Some(note)
}

/// 16 hex digits, as the launcher's argument check expects.
fn id_for(text: &str, now: i64) -> String {
    let mut hasher = DefaultHasher::new();
    text.hash(&mut hasher);
    now.hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_hex_text() {
        assert_eq!(decode("68690a").as_deref(), Some("hi\n"));
        assert_eq!(decode("e29c93").as_deref(), Some("✓"));
        assert_eq!(decode("686"), None);
        assert_eq!(decode("zz"), None);
        assert_eq!(decode("ff"), None);
    }

    #[test]
    fn newest_first_same_text_moves_up() {
        let mut notes = Vec::new();
        insert(&mut notes, " beli kabel ", 1).unwrap();
        insert(&mut notes, "port 5173 buat vite", 2).unwrap();
        insert(&mut notes, "beli kabel", 3).unwrap();
        let texts: Vec<&str> = notes.iter().map(|note| note.text.as_str()).collect();
        assert_eq!(texts, ["beli kabel", "port 5173 buat vite"]);
        assert_eq!(notes[0].at, 3);
        assert_eq!(notes[0].id.len(), 16);
        assert!(notes[0].id.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn empty_is_refused_long_is_cut_and_old_ones_go() {
        let mut notes = Vec::new();
        assert!(insert(&mut notes, "   \n", 1).is_none());
        let long = insert(&mut notes, &"a".repeat(MAX_CHARS + 50), 1).unwrap();
        assert_eq!(long.text.chars().count(), MAX_CHARS);
        for i in 0..MAX_NOTES + 5 {
            insert(&mut notes, &format!("note {i}"), i as i64);
        }
        assert_eq!(notes.len(), MAX_NOTES);
        assert_eq!(notes[0].text, format!("note {}", MAX_NOTES + 4));
    }
}
