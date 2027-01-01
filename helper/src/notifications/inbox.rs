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
const CLAUDE_APP: &str = "Claude Code";

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
struct Item {
    id: String,
    title: String,
    body: String,
    at_ms: i64,
    /// Shown as the app name; older items without one are "Terminal".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    app: Option<String>,
    /// Opened when the toast is clicked.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    app_id: Option<String>,
    /// Only for Claude Code: its state ("waiting" or "done") and session.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    claude: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    session: Option<String>,
}

/// What a Claude Code session wants to tell (see claude.rs). The UI words `state` itself, in its
/// own language.
pub struct ClaudeItem {
    pub state: &'static str,
    pub session: String,
    pub project: String,
    pub body: String,
    pub app_id: Option<String>,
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

/// Puts a Claude Code session on the list, in place of what it said before.
pub fn add_claude(item: ClaudeItem) -> std::io::Result<()> {
    store::write(FILE, &with_claude(store::read(FILE), item, Utc::now().timestamp_millis()))
}

/// Takes a Claude Code session off the list, if it is on it.
pub fn forget_claude(session: &str) -> std::io::Result<()> {
    match without_session(store::read(FILE), session) {
        Some(items) => store::write(FILE, &items),
        None => Ok(()),
    }
}

fn with_claude(mut items: Vec<Item>, new: ClaudeItem, now_ms: i64) -> Vec<Item> {
    items.retain(|item| item.session.as_ref() != Some(&new.session));
    let mut items = with_new(items, &new.project, &new.body, now_ms);
    let first = &mut items[0];
    first.app = Some(CLAUDE_APP.into());
    first.app_id = new.app_id;
    first.claude = Some(new.state.into());
    first.session = Some(new.session);
    items
}

/// None when the session is not on the list.
fn without_session(mut items: Vec<Item>, session: &str) -> Option<Vec<Item>> {
    let before = items.len();
    items.retain(|item| item.session.as_deref() != Some(session));
    (items.len() < before).then_some(items)
}

/// Newest first, without the expired ones, at most KEEP.
fn with_new(mut items: Vec<Item>, title: &str, body: &str, now_ms: i64) -> Vec<Item> {
    items.retain(|item| now_ms - item.at_ms < KEEP_MS);
    items.insert(0, Item { id: format!("windland-{now_ms}"), title: title.into(), body: body.into(), at_ms: now_ms, ..Item::default() });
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
        app_id: item.app_id,
        launch: None,
        title: item.title,
        body: item.body,
        time: DateTime::from_timestamp_millis(item.at_ms).map(|time| time.to_rfc3339_opts(SecondsFormat::Millis, true)),
        claude: item.claude,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_new_items_first_and_drops_old_ones() {
        let old = Item { id: "a".into(), title: "old".into(), at_ms: 0, ..Item::default() };
        let recent = Item { id: "b".into(), title: "recent".into(), at_ms: KEEP_MS, ..Item::default() };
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

    fn claude(session: &str, state: &'static str) -> ClaudeItem {
        ClaudeItem { state, session: session.into(), project: "portfolio-site".into(), body: String::new(), app_id: None }
    }

    #[test]
    fn a_claude_session_has_one_item() {
        let items = with_claude(Vec::new(), claude("s1", "waiting"), 1000);
        let items = with_claude(items, claude("s2", "waiting"), 2000);
        let items = with_claude(items, claude("s1", "done"), 3000);
        let left: Vec<_> = items.iter().map(|i| (i.session.as_deref(), i.claude.as_deref())).collect();
        assert_eq!(left, [(Some("s1"), Some("done")), (Some("s2"), Some("waiting"))]);

        let n = to_notification(items[0].clone());
        assert_eq!((n.app.as_str(), n.title.as_str(), n.claude.as_deref()), ("Claude Code", "portfolio-site", Some("done")));
    }

    #[test]
    fn forgets_a_session_and_keeps_the_rest() {
        let other = Item { id: "a".into(), title: "cargo build".into(), at_ms: 1, ..Item::default() };
        let items = with_claude(vec![other.clone()], claude("s1", "waiting"), 1000);
        assert_eq!(without_session(items.clone(), "s1"), Some(vec![other]));
        // Nothing to write when there is none: every write wakes the toast widget.
        assert_eq!(without_session(items, "s2"), None);
    }

    #[test]
    fn old_files_still_read() {
        let items: Vec<Item> = serde_json::from_str(r#"[{"id":"a","title":"t","body":"b","at_ms":5,"app":"Color picker"}]"#).unwrap();
        assert_eq!((items[0].app.as_deref(), items[0].claude.as_deref()), (Some("Color picker"), None));
    }

    #[test]
    fn times_look_like_windows_notifications() {
        let n = to_notification(Item { id: "x".into(), title: "t".into(), body: "b".into(), at_ms: 1_767_225_600_000, ..Item::default() });
        assert_eq!(n.time.as_deref(), Some("2026-01-01T00:00:00.000Z"));
        assert_eq!(n.app, "Terminal");
    }
}
