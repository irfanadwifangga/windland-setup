//! Windows notifications for the dashboard and the bottom-right toasts.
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
//!
//! Module layout: `db` = reading SQLite, `toast` = pure text work on the toast XML (tested),
//! `watch` = the long-running loop. This file only glues them and prints.

mod db;
mod toast;
mod watch;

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
}

#[derive(Serialize)]
struct List<'a> {
    ok: bool,
    notifications: &'a [Notification],
}

/// The whole JSON line for the current state: a list, or { ok: false, error }.
fn read_json() -> String {
    match db::read(LIMIT) {
        Ok(notifications) => output::json(&List { ok: true, notifications: &notifications }),
        Err(error) => output::error_json(&error),
    }
}

/// The newest notifications (used by `doctor`).
pub fn read(limit: usize) -> Result<Vec<Notification>, String> {
    db::read(limit)
}

pub fn list() {
    println!("{}", read_json());
}

pub fn watch() {
    watch::run(db::path(), read_json);
}
