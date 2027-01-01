//! Windows notifications for the dashboard and the toasts.
//!
//! The official API (UserNotificationListener) needs a packaged app identity, which Zebar
//! scripts do not have. Windows also keeps the notification center in a local SQLite file:
//!   %LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db
//! Its layout is undocumented, so `db` checks the columns first and reports
//! "unsupported-schema" instead of guessing if a Windows update changes them.
//! Read-only: notifications cannot be dismissed or clicked from here.
//!
//!   windland notifications list    one JSON result, then exit
//!   windland notifications watch   one JSON result per line: now, then on every change
//! Output: { ok, notifications: [{ id, app, appId, launch, title, body, time }] }  newest first, max 20
//! Windland's own notifications (`windland notify`, see `inbox`) are listed with them.
//!
//! Module layout: `db` = reading SQLite, `toast` = pure text work on the toast XML (tested),
//! `watch` = the long-running loop. This file only glues them and prints.

mod db;
mod inbox;
mod toast;
mod watch;

pub use inbox::add as notify;
pub use inbox::add_from as notify_from;
pub use inbox::{ClaudeItem, add_claude, forget_claude};

use serde::Serialize;

use crate::output;

const LIMIT: usize = 20;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Notification {
    pub id: String,
    pub app: String,
    pub app_id: Option<String>,
    /// A URI the toast opens when clicked, only for protocol toasts (e.g. https://...).
    pub launch: Option<String>,
    pub title: String,
    pub body: String,
    /// ISO instant, like JavaScript's toISOString().
    pub time: Option<String>,
    /// Only Windland's own about a Claude Code session: "waiting" or "done" (see claude.rs).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub claude: Option<String>,
}

#[derive(Serialize)]
struct List<'a> {
    ok: bool,
    notifications: &'a [Notification],
}

/// The whole JSON line for the current state: a list, or { ok: false, error }.
fn read_json() -> String {
    match read_all(LIMIT) {
        Ok(notifications) => output::json(&List { ok: true, notifications: &notifications }),
        Err(error) => output::error_json(&error),
    }
}

/// Windows' notifications and windland's own, newest first. Windland's still show when
/// Windows' database cannot be read.
fn read_all(limit: usize) -> Result<Vec<Notification>, String> {
    let mut all = inbox::read();
    match db::read(limit) {
        Ok(found) => all.extend(found),
        Err(error) if all.is_empty() => return Err(error),
        Err(_) => {}
    }
    // Both write ISO instants in the same format, so text order is time order.
    all.sort_by(|a, b| b.time.cmp(&a.time));
    all.truncate(limit);
    Ok(all)
}

/// The newest notifications in Windows' database (used by `doctor`).
pub fn read(limit: usize) -> Result<Vec<Notification>, String> {
    db::read(limit)
}

pub fn list() {
    println!("{}", read_json());
}

pub fn watch() {
    watch::run(&[db::path(), inbox::path()], read_json);
}

/// Prints `read_json()` now and whenever one of these files changes (used by `quiet watch`).
pub fn watch_files(files: &[std::path::PathBuf], read_json: fn() -> String) {
    watch::run(files, read_json);
}
