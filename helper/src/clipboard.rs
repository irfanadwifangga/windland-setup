//! Clipboard history for the launcher.
//!
//! `windland clipboard watch`          -> keeps the history while the bar runs (one ok line)
//! `windland launcher clips`           -> the history for the launcher: previews only
//! `windland launcher copy <id>`       -> puts an item back on the clipboard
//! `windland launcher clips clear`     -> empties the history
//!
//! What keeps it safe:
//! - Text that a password manager marks as private (Bitwarden, KeePass, 1Password set
//!   "ExcludeClipboardContentFromMonitorProcessing" or "CanIncludeInClipboardHistory" = 0) is
//!   never kept.
//! - The history file is encrypted with Windows DPAPI: only this Windows account can read it.
//! - Text that looks like a password, API key, token or one-time code is kept 30 minutes,
//!   anything else a week, at most 50 items.
//! - Zebar only gets a preview; a secret shows as "•••• ab12" and its text never leaves the
//!   helper. Copying it back marks it private again, so Windows' own history (win+v) skips it.
//! - No clip text goes to windland.log or the output of an error.

use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::{lifetime, output, store};

const FILE: &str = "clipboard.bin";
const OWNER_FILE: &str = "clipboard-watch.json";
const POLL: Duration = Duration::from_millis(400);
const MAX_ITEMS: usize = 50;
const MAX_CHARS: usize = 20_000;
pub const SECRET_KEEP_SECS: i64 = 30 * 60;
pub const TEXT_KEEP_SECS: i64 = 7 * 24 * 60 * 60;
const PREVIEW_CHARS: usize = 200;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Item {
    pub id: String,
    pub text: String,
    pub secret: bool,
    /// Unix seconds when it was last copied.
    pub at: i64,
}

// ---------------------------------------------------------------------------------------------
// Pure parts (tested)

/// Does this text look like a password, API key, token or one-time code?
pub fn looks_secret(text: &str) -> bool {
    let text = text.trim();
    if text.starts_with("-----BEGIN") {
        return true; // PEM private key or certificate
    }
    if text.is_empty() || text.len() > 512 || text.chars().any(char::is_whitespace) {
        return false;
    }
    let lower = text.to_lowercase();
    if lower.starts_with("http://") || lower.starts_with("https://") || text.contains(":\\") || text.starts_with('\\') {
        return false; // links and paths
    }
    // One-time codes: 6 to 8 digits.
    if (6..=8).contains(&text.len()) && text.bytes().all(|b| b.is_ascii_digit()) {
        return true;
    }
    const PREFIXES: [&str; 12] = ["sk-", "sk_", "pk_", "rk_", "ghp_", "gho_", "github_pat_", "glpat-", "xox", "akia", "aiza", "eyj"];
    if text.len() >= 16 && PREFIXES.iter().any(|prefix| lower.starts_with(prefix)) {
        return true;
    }
    let is_email = text.contains('@') && text.rsplit('@').next().is_some_and(|domain| domain.contains('.')) && text.matches('@').count() == 1;
    if is_email || text.len() < 8 {
        return false;
    }
    let lowers = text.bytes().any(|b| b.is_ascii_lowercase());
    let uppers = text.bytes().any(|b| b.is_ascii_uppercase());
    let digits = text.bytes().any(|b| b.is_ascii_digit());
    let symbols = text.bytes().any(|b| b.is_ascii_punctuation());
    let classes = [lowers, uppers, digits, symbols].iter().filter(|&&on| on).count();
    // Long random-looking tokens (hex, base64), or short ones that mix most kinds of characters.
    let distinct = text.chars().collect::<std::collections::HashSet<_>>().len();
    // A digit is required in the short case, so names like "README.md" stay ordinary text.
    (text.len() >= 20 && digits && (lowers || uppers) && distinct >= 12) || (classes >= 3 && digits)
}

/// What Zebar sees: a secret's last four characters, or the start of the text on one line.
pub fn preview(item: &Item) -> String {
    if item.secret {
        let tail: String = item.text.trim().chars().rev().take(4).collect::<Vec<_>>().into_iter().rev().collect();
        return format!("•••• {tail}");
    }
    let one_line = item.text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut short: String = one_line.chars().take(PREVIEW_CHARS).collect();
    if one_line.chars().count() > PREVIEW_CHARS {
        short.push('…');
    }
    short
}

/// Adds a copied text at the top; the same text copied again moves up instead of twice.
pub fn push(items: &mut Vec<Item>, text: String, now: i64) {
    if text.trim().is_empty() || text.chars().count() > MAX_CHARS {
        return;
    }
    items.retain(|item| item.text != text);
    let id = crate::launcher::app_id(&format!("{now}:{text}"));
    let secret = looks_secret(&text);
    items.insert(0, Item { id, text, secret, at: now });
    items.truncate(MAX_ITEMS);
}

/// Drops what is past its time. True when something went.
pub fn expire(items: &mut Vec<Item>, now: i64) -> bool {
    let before = items.len();
    items.retain(|item| now - item.at < if item.secret { SECRET_KEEP_SECS } else { TEXT_KEEP_SECS });
    items.len() != before
}

// ---------------------------------------------------------------------------------------------
// I/O

fn now() -> i64 {
    chrono::Utc::now().timestamp()
}

/// The history, decrypted; empty when there is none or it cannot be read.
fn load() -> Vec<Item> {
    let Ok(sealed) = std::fs::read(store::path(FILE)) else { return Vec::new() };
    let Some(plain) = dpapi::unprotect(&sealed) else { return Vec::new() };
    serde_json::from_slice(&plain).unwrap_or_default()
}

fn save(items: &[Item]) {
    let Ok(plain) = serde_json::to_vec(items) else { return };
    if let Some(sealed) = dpapi::protect(&plain) {
        let _ = std::fs::write(store::path(FILE), sealed);
    }
}

pub fn run(args: &[&str]) {
    match args {
        ["watch"] => watch(),
        _ => output::print_error("unknown action"),
    }
}

/// `launcher clips`: previews, newest first.
pub fn print_list() {
    let mut items = load();
    if expire(&mut items, now()) {
        save(&items);
    }
    let list: Vec<_> = items
        .iter()
        .map(|item| serde_json::json!({ "id": item.id, "preview": preview(item), "secret": item.secret, "at": item.at }))
        .collect();
    println!("{}", serde_json::json!({ "ok": true, "clips": list }));
}

pub fn clear() {
    save(&[]);
    println!("{}", serde_json::json!({ "ok": true }));
}

/// `launcher copy <id>`: back on the clipboard, to paste wherever you want.
pub fn copy(id: &str) {
    let items = load();
    let Some(item) = items.iter().find(|item| item.id == id) else { return output::print_error("unknown clip") };
    if !win::set_text(&item.text, item.secret) {
        return output::print_error("could not set the clipboard");
    }
    println!("{}", serde_json::json!({ "ok": true }));
}

/// Puts plain text on the clipboard (a note, a picked color): history keeps it as usual.
pub fn set_plain(text: &str) -> bool {
    win::set_text(text, false)
}

fn still_newest() -> bool {
    let owner: u32 = store::read(OWNER_FILE);
    owner == std::process::id() || owner == 0
}

fn watch() {
    let _ = store::write(OWNER_FILE, &std::process::id());
    lifetime::print_line(r#"{"ok":true}"#);
    // Exit with the bar: a watch left behind keeps Zebar's inherited handles (its local
    // server port among them) open, and the next Zebar cannot start its widgets.
    lifetime::exit_with_parent();
    let mut seen = win::sequence();
    let mut polls: u32 = 0;
    loop {
        std::thread::sleep(POLL);
        polls = polls.wrapping_add(1);
        let sequence = win::sequence();
        if sequence != seen {
            seen = sequence;
            if let Some(text) = win::read_text() {
                let mut items = load();
                expire(&mut items, now());
                push(&mut items, text, now());
                save(&items);
            }
        }
        // About once a minute: drop expired secrets even when nothing is copied, and step aside
        // for a newer watch after a bar reload.
        if polls % 150 == 0 {
            if !still_newest() {
                return;
            }
            let mut items = load();
            if expire(&mut items, now()) {
                save(&items);
            }
        }
    }
}

mod win {
    use windows_sys::Win32::Foundation::{GlobalFree, HANDLE};
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, GetClipboardData, GetClipboardSequenceNumber, IsClipboardFormatAvailable, OpenClipboard,
        RegisterClipboardFormatW, SetClipboardData,
    };
    use windows_sys::Win32::System::Memory::{GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock};

    const CF_UNICODETEXT: u32 = 13;

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(Some(0)).collect()
    }

    fn format(name: &str) -> u32 {
        let name = wide(name);
        // SAFETY: a 0-terminated name.
        unsafe { RegisterClipboardFormatW(name.as_ptr()) }
    }

    pub fn sequence() -> u32 {
        // SAFETY: no arguments.
        unsafe { GetClipboardSequenceNumber() }
    }

    /// The clipboard, open for the closure; closed again afterwards. Retries a few times,
    /// because the app that just copied may still hold it.
    fn with_clipboard<T>(f: impl FnOnce() -> T) -> Option<T> {
        for _ in 0..5 {
            // SAFETY: no owner window; closed below.
            if unsafe { OpenClipboard(std::ptr::null_mut()) } != 0 {
                let result = f();
                unsafe { CloseClipboard() };
                return Some(result);
            }
            std::thread::sleep(std::time::Duration::from_millis(30));
        }
        None
    }

    /// The copied text, or None when there is none or the copying app marked it private.
    pub fn read_text() -> Option<String> {
        let exclude = format("ExcludeClipboardContentFromMonitorProcessing");
        let ignore = format("Clipboard Viewer Ignore");
        let history = format("CanIncludeInClipboardHistory");
        with_clipboard(|| unsafe {
            // SAFETY: the clipboard is open; handles are only used while it is.
            if IsClipboardFormatAvailable(exclude) != 0 || IsClipboardFormatAvailable(ignore) != 0 {
                return None;
            }
            if IsClipboardFormatAvailable(history) != 0 {
                let handle = GetClipboardData(history);
                let ptr = GlobalLock(handle).cast::<u32>();
                let allowed = ptr.is_null() || *ptr != 0;
                GlobalUnlock(handle);
                if !allowed {
                    return None;
                }
            }
            if IsClipboardFormatAvailable(CF_UNICODETEXT) == 0 {
                return None;
            }
            let handle = GetClipboardData(CF_UNICODETEXT);
            if handle.is_null() {
                return None;
            }
            let ptr = GlobalLock(handle).cast::<u16>();
            if ptr.is_null() {
                return None;
            }
            let max = GlobalSize(handle) / 2;
            let len = (0..max).take_while(|&i| *ptr.add(i) != 0).count();
            let text = String::from_utf16_lossy(std::slice::from_raw_parts(ptr, len));
            GlobalUnlock(handle);
            Some(text)
        })
        .flatten()
    }

    fn global_copy(bytes: &[u8]) -> HANDLE {
        // SAFETY: the allocation is sized for `bytes`; the clipboard owns it after SetClipboardData.
        unsafe {
            let handle = GlobalAlloc(GMEM_MOVEABLE, bytes.len().max(1));
            if handle.is_null() {
                return std::ptr::null_mut();
            }
            let ptr = GlobalLock(handle).cast::<u8>();
            if ptr.is_null() {
                GlobalFree(handle);
                return std::ptr::null_mut();
            }
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), ptr, bytes.len());
            GlobalUnlock(handle);
            handle
        }
    }

    /// Puts text on the clipboard. A secret is marked private again, so neither this history
    /// nor Windows' own keeps another copy.
    pub fn set_text(text: &str, secret: bool) -> bool {
        let utf16: Vec<u8> = text.encode_utf16().chain(Some(0)).flat_map(u16::to_le_bytes).collect();
        let marks = secret.then(|| (format("ExcludeClipboardContentFromMonitorProcessing"), format("CanIncludeInClipboardHistory")));
        with_clipboard(|| unsafe {
            // SAFETY: the clipboard is open and emptied first; each handle is handed to it.
            EmptyClipboard();
            let data = global_copy(&utf16);
            if data.is_null() || SetClipboardData(CF_UNICODETEXT, data).is_null() {
                return false;
            }
            if let Some((exclude, history)) = marks {
                SetClipboardData(exclude, global_copy(&[0]));
                SetClipboardData(history, global_copy(&0u32.to_le_bytes()));
            }
            true
        })
        .unwrap_or(false)
    }
}

/// Encryption tied to this Windows account (Data Protection API).
mod dpapi {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData};

    fn blob(bytes: &[u8]) -> CRYPT_INTEGER_BLOB {
        CRYPT_INTEGER_BLOB { cbData: bytes.len() as u32, pbData: bytes.as_ptr().cast_mut() }
    }

    fn take(out: CRYPT_INTEGER_BLOB) -> Vec<u8> {
        // SAFETY: DPAPI allocated `out` with LocalAlloc; copied, then freed once.
        unsafe {
            let bytes = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
            LocalFree(out.pbData.cast());
            bytes
        }
    }

    pub fn protect(plain: &[u8]) -> Option<Vec<u8>> {
        let input = blob(plain);
        let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
        // SAFETY: input points into `plain`, which outlives the call.
        let ok = unsafe { CryptProtectData(&input, std::ptr::null(), std::ptr::null(), std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out) };
        (ok != 0).then(|| take(out))
    }

    pub fn unprotect(sealed: &[u8]) -> Option<Vec<u8>> {
        let input = blob(sealed);
        let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
        // SAFETY: as above.
        let ok = unsafe {
            CryptUnprotectData(&input, std::ptr::null_mut(), std::ptr::null(), std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
        };
        (ok != 0).then(|| take(out))
    }

    #[cfg(test)]
    mod tests {
        #[test]
        fn round_trip() {
            let sealed = super::protect(b"hello").unwrap();
            assert_ne!(sealed, b"hello");
            assert_eq!(super::unprotect(&sealed).unwrap(), b"hello");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_keys_passwords_and_codes() {
        for secret in [
            "sk-proj-abcdefghijklmnop1234",
            "ghp_0123456789abcdefABCDEF0123456789abcd",
            "Hunter2!x",
            "a3f9c2e81b7d4f6a9e0c5b2d8f1a7e3c",
            "482913",
            "-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----",
        ] {
            assert!(looks_secret(secret), "{secret}");
        }
    }

    #[test]
    fn leaves_ordinary_text_alone() {
        for text in [
            "hello world",
            "https://example.com/path?x=1",
            r"D:\Project\side-project",
            "irfan@example.com",
            "windland",
            "12345",
            "cargo install --path .",
        ] {
            assert!(!looks_secret(text), "{text}");
        }
    }

    #[test]
    fn previews_hide_secrets() {
        let item = |text: &str, secret| Item { id: "x".into(), text: text.into(), secret, at: 0 };
        assert_eq!(preview(&item("sk-proj-abcdefghijklmnop1234", true)), "•••• 1234");
        assert_eq!(preview(&item("two\n  lines", false)), "two lines");
    }

    #[test]
    fn same_text_moves_up_and_secrets_expire_first() {
        let mut items = Vec::new();
        push(&mut items, "first".into(), 0);
        push(&mut items, "Hunter2!x".into(), 10);
        push(&mut items, "first".into(), 20);
        assert_eq!(items.iter().map(|i| i.text.as_str()).collect::<Vec<_>>(), ["first", "Hunter2!x"]);
        assert!(items[1].secret);
        assert!(expire(&mut items, 10 + SECRET_KEEP_SECS));
        assert_eq!(items.len(), 1);
        assert!(!expire(&mut items, 20 + SECRET_KEEP_SECS));
    }
}
