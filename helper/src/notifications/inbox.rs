//! Notifications windland makes itself (`windland notify`, or `windland terminal done` when a
//! long command finishes). They are kept in %LOCALAPPDATA%\windland\inbox.json for an hour and
//! listed next to Windows' own, so the toast widget and the dashboard show them with no new
//! code, and Windows itself shows no second banner.

use chrono::{DateTime, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};

use super::Notification;
use crate::store;

const FILE: &str = "inbox.json";
const KEEP: usize = 20;
const KEEP_MS: i64 = 60 * 60 * 1000;
/// Shown as the app name in toasts and in the dashboard.
const APP: &str = "Terminal";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Item {
    id: String,
    title: String,
    body: String,
    at_ms: i64,
    /// Shown as the app name; older items without one are "Terminal".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    app: Option<String>,
}

pub fn path() -> std::path::PathBuf {
    store::path(FILE)
}

pub fn add(title: &str, body: &str) -> std::io::Result<()> {
    let now = Utc::now().timestamp_millis();
    let items = with_new(store::read(FILE), title, body, now);
    store::write(FILE, &items)
}

/// Like `add`, under another app name (the toast widget shows some apps its own way).
pub fn add_from(app: &str, title: &str, body: &str) -> std::io::Result<()> {
    let now = Utc::now().timestamp_millis();
    let mut items = with_new(store::read(FILE), title, body, now);
    items[0].app = Some(app.into());
    store::write(FILE, &items)
}

/// Newest first, without the expired ones, at most KEEP.
fn with_new(mut items: Vec<Item>, title: &str, body: &str, now_ms: i64) -> Vec<Item> {
    items.retain(|item| now_ms - item.at_ms < KEEP_MS);
    items.insert(0, Item { id: format!("windland-{now_ms}"), title: title.into(), body: body.into(), at_ms: now_ms, app: None });
    items.truncate(KEEP);
    items
}

pub fn read() -> Vec<Notification> {
    let now = Utc::now().timestamp_millis();
    let items: Vec<Item> = store::read(FILE);
    items.into_iter().filter(|item| now - item.at_ms < KEEP_MS).map(to_notification).collect()
}

fn to_notification(item: Item) -> Notification {
    Notification {
        id: item.id,
        app: item.app.unwrap_or_else(|| APP.into()),
        app_id: None,
        launch: None,
        title: item.title,
        body: item.body,
        time: DateTime::from_timestamp_millis(item.at_ms).map(|time| time.to_rfc3339_opts(SecondsFormat::Millis, true)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_new_items_first_and_drops_old_ones() {
        let old = Item { id: "a".into(), title: "old".into(), body: "".into(), at_ms: 0, app: None };
        let recent = Item { id: "b".into(), title: "recent".into(), body: "".into(), at_ms: KEEP_MS, app: None };
        let items = with_new(vec![recent.clone(), old], "new", "body", KEEP_MS + 10);
        assert_eq!(items.iter().map(|i| i.title.as_str()).collect::<Vec<_>>(), ["new", "recent"]);
        assert_eq!(items[0].id, format!("windland-{}", KEEP_MS + 10));
    }

    #[test]
    fn caps_the_list() {
        let items = (0..30).fold(Vec::new(), |items, n| with_new(items, &n.to_string(), "", 1000 + n));
        assert_eq!(items.len(), KEEP);
        assert_eq!(items[0].title, "29");
    }

    #[test]
    fn times_look_like_windows_notifications() {
        let n = to_notification(Item { id: "x".into(), title: "t".into(), body: "b".into(), at_ms: 1_767_225_600_000, app: None });
        assert_eq!(n.time.as_deref(), Some("2026-01-01T00:00:00.000Z"));
        assert_eq!(n.app, "Terminal");
    }
}
