//! The JSON every Zebar-facing command prints: `{ "ok": true, ... }` or `{ "ok": false, "error": "..." }`.
//! Shared now that several features print results (keys, idle, notifications, media, calendar).

use serde::Serialize;

pub fn json<T: Serialize>(value: &T) -> String {
    // Serializing our own structs cannot fail (no maps with non-string keys), so a failure
    // here is a bug worth a loud error line rather than a panic in a bar widget.
    serde_json::to_string(value).unwrap_or_else(|error| error_json(&format!("serialize: {error}")))
}

pub fn error_json(error: &str) -> String {
    serde_json::json!({ "ok": false, "error": error }).to_string()
}

pub fn print<T: Serialize>(value: &T) {
    println!("{}", json(value));
}

pub fn print_error(error: &str) {
    println!("{}", error_json(error));
}
