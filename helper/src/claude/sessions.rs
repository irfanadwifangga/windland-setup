//! The Claude Code sessions on this PC: which ones work, and which ones wait for you.
//!
//!   windland claude watch        a line at once, and one for every change:
//!                                { ok, sessions: [{ pid, project, name, state, why, since, started }] }
//!   windland claude show <pid>   { ok }   the window that this session runs in comes to the front
//!
//! Claude Code is asked itself: `claude agents --json`, which it has for status bars. It knows every
//! session with a process here, started in the desktop app's Code tab, a terminal or an editor. What
//! runs on Anthropic's servers is not one of them.
//!
//! That takes a fifth of a second, so it is asked when there is something new. Claude Code keeps a
//! small file for every running session, and writes to it when the session starts, works, asks or
//! ends. What is in there is its own business: that it changes is enough.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Sender};
use std::time::Duration;

use chrono::Utc;
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};

use super::{cli, folder_name, project};
use crate::{lifetime, log, store};

/// The list as it was: since when each session is in its state, also after the bar was restarted.
const FILE: &str = "claude-sessions.json";
const PATIENCE: Duration = Duration::from_secs(15);
/// A new session writes more than one file.
const SETTLE: Duration = Duration::from_millis(200);
/// One that was killed writes nothing any more.
const LOOK_AGAIN: Duration = Duration::from_secs(60);
/// In case Claude Code keeps those files somewhere else one day.
const LOOK_FOR_ONE: Duration = Duration::from_secs(5 * 60);
/// Seen for the first time this soon, a session was opened just now.
const NEW_MS: i64 = 15_000;

/// What Claude Code says about one (https://code.claude.com/docs/en/agent-view#list-sessions-as-json).
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct Listed {
    /// Only while it has a process.
    pid: Option<u32>,
    cwd: String,
    name: String,
    started_at: i64,
    /// "busy", "waiting" or "idle". Not there yet while it starts.
    status: String,
    waiting_for: Option<String>,
    /// Only for a session in the background: "working", "blocked", "done", ...
    state: String,
}

/// In the order of the list.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum State {
    Waiting,
    Working,
    /// It has worked, and can go on.
    Done,
    /// Nobody has asked it anything yet.
    Ready,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Session {
    pid: u32,
    project: String,
    /// What it is about, if somebody has said so.
    name: Option<String>,
    state: State,
    /// What it waits for: "permission prompt", "input needed", ...
    why: Option<String>,
    /// When it got into this state (Unix ms). None: before anybody looked.
    since: Option<i64>,
    started: i64,
}

pub fn watch() {
    let (sender, news) = mpsc::channel();
    let mut watcher = None;
    let mut sessions: Vec<Session> = store::read(FILE);
    let (mut last, mut last_error) = (String::new(), String::new());
    let mut is_first = true;
    loop {
        // The folder is not there before Claude Code has run for the first time.
        watcher = watcher.or_else(|| watch_files(&sender));
        match list() {
            Ok(listed) => {
                let now = read(listed, &sessions, &cli::folder(), Utc::now().timestamp_millis());
                if now != sessions {
                    let _ = store::write(FILE, &now);
                    sessions = now;
                }
                if !lifetime::print_if_changed(&mut last, serde_json::json!({ "ok": true, "sessions": sessions }).to_string()) {
                    return;
                }
            }
            // While it updates itself, for one. What was true before is the best guess.
            Err(error) => {
                if error != last_error && error != cli::MISSING {
                    log::error(&error);
                }
                last_error = error;
            }
        }
        if is_first {
            lifetime::exit_with_parent();
            is_first = false;
        }
        if news.recv_timeout(if sessions.is_empty() { LOOK_FOR_ONE } else { LOOK_AGAIN }).is_ok() {
            while news.recv_timeout(SETTLE).is_ok() {}
        }
    }
}

fn list() -> Result<Vec<Listed>, String> {
    let text = cli::ask(&["agents", "--json"], PATIENCE)?;
    serde_json::from_str(&text).map_err(|error| format!("claude agents --json: {error}"))
}

fn watch_files(news: &Sender<()>) -> Option<RecommendedWatcher> {
    let news = news.clone();
    let mut watcher = notify::recommended_watcher(move |_: notify::Result<notify::Event>| {
        let _ = news.send(());
    })
    .ok()?;
    watcher.watch(&files()?, RecursiveMode::NonRecursive).ok()?;
    Some(watcher)
}

fn files() -> Option<PathBuf> {
    let home = || Some(PathBuf::from(std::env::var_os("USERPROFILE")?).join(".claude"));
    Some(std::env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from).or_else(home)?.join("sessions"))
}

/// `ours`: where Windland itself asks for your limits.
fn read(listed: Vec<Listed>, before: &[Session], ours: &Path, now: i64) -> Vec<Session> {
    let session = |one: Listed| {
        let pid = one.pid?;
        let was = before.iter().find(|was| (was.pid, was.started) == (pid, one.started_at));
        let state = one.state(was.map(|was| was.state));
        Some(Session {
            pid,
            project: project(&one.cwd).into(),
            name: own_name(&one.name, folder_name(&one.cwd)),
            state,
            since: match was {
                Some(was) if was.state == state => was.since,
                Some(_) => Some(now),
                None => (now - one.started_at < NEW_MS).then_some(one.started_at),
            },
            why: one.waiting_for.filter(|_| state == State::Waiting),
            started: one.started_at,
        })
    };
    let mut sessions: Vec<_> = listed.into_iter().filter(|one| Path::new(&one.cwd) != ours).filter_map(session).collect();
    sessions.sort_by_key(|session| (session.state, session.started));
    sessions
}

impl Listed {
    fn state(&self, before: Option<State>) -> State {
        match (self.status.as_str(), self.state.as_str()) {
            ("waiting", _) | (_, "blocked") => State::Waiting,
            // In the background it also works between two steps, like waiting for a build.
            ("busy", _) | (_, "working") => State::Working,
            (_, "done" | "failed") => State::Done,
            _ if before.is_some_and(|state| state != State::Ready) => State::Done,
            _ => State::Ready,
        }
    }
}

/// None for what Claude Code calls a session that nobody has named: "portfolio-site-3f".
fn own_name(name: &str, folder: &str) -> Option<String> {
    let letters = |text: &str| text.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect::<String>();
    let is_made_up = name.rsplit_once('-').is_some_and(|(start, end)| {
        end.len() == 2 && end.chars().all(|c| c.is_ascii_hexdigit()) && letters(start) == letters(folder)
    });
    (!is_made_up && !name.is_empty() && name != folder).then(|| name.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const START: i64 = 1_000_000;

    /// As `claude agents --json` (2.1.345) prints it for a session of the desktop app.
    fn listed(pid: u32, status: &str) -> Listed {
        let json = serde_json::json!({
            "pid": pid, "cwd": r"D:\Project\web\portfolio-site", "kind": "interactive", "startedAt": START,
            "sessionId": "f3a1", "name": "portfolio-site-3f", "status": status
        });
        serde_json::from_value(json).unwrap()
    }

    fn states(sessions: &[Session]) -> Vec<(u32, State, Option<i64>)> {
        sessions.iter().map(|session| (session.pid, session.state, session.since)).collect()
    }

    fn after(before: &[Session], now: i64, listed: Vec<Listed>) -> Vec<Session> {
        read(listed, before, Path::new(r"C:\windland\"), now)
    }

    #[test]
    fn follows_a_session_from_start_to_end() {
        let mut starting = listed(7, "");
        starting.status = String::new();
        let sessions = after(&[], START + 500, vec![starting]);
        assert_eq!(states(&sessions), [(7, State::Ready, Some(START))]);
        assert_eq!((sessions[0].project.as_str(), &sessions[0].name), ("portfolio-site", &None));

        let sessions = after(&sessions, START + 9_000, vec![listed(7, "busy")]);
        assert_eq!(states(&sessions), [(7, State::Working, Some(START + 9_000))]);
        let sessions = after(&sessions, START + 20_000, vec![listed(7, "busy")]);
        assert_eq!(states(&sessions), [(7, State::Working, Some(START + 9_000))]);

        let asks = Listed { waiting_for: Some("permission prompt".into()), ..listed(7, "waiting") };
        let sessions = after(&sessions, START + 30_000, vec![asks]);
        assert_eq!(states(&sessions), [(7, State::Waiting, Some(START + 30_000))]);
        assert_eq!(sessions[0].why.as_deref(), Some("permission prompt"));

        let sessions = after(&sessions, START + 40_000, vec![listed(7, "idle")]);
        assert_eq!(states(&sessions), [(7, State::Done, Some(START + 40_000))]);
        assert_eq!(sessions[0].why, None);
        assert!(after(&sessions, START + 50_000, vec![]).is_empty());
    }

    #[test]
    fn those_that_wait_come_first() {
        let sessions = after(&[], START, vec![listed(1, "idle"), listed(2, "busy"), listed(3, "waiting"), listed(4, "busy")]);
        assert_eq!(sessions.iter().map(|session| session.pid).collect::<Vec<_>>(), [3, 2, 4, 1]);
    }

    #[test]
    fn says_nothing_about_a_time_that_nobody_saw() {
        let late = START + 60 * 60 * 1000;
        assert_eq!(states(&after(&[], late, vec![listed(7, "busy")])), [(7, State::Working, None)]);
        // The same process id, an hour later: another session.
        let old = after(&[], START, vec![listed(7, "busy")]);
        let other = Listed { started_at: late, ..listed(7, "idle") };
        assert_eq!(states(&after(&old, late + 100, vec![other])), [(7, State::Ready, Some(late))]);
    }

    #[test]
    fn leaves_out_what_does_not_run_and_windlands_own() {
        let gone = Listed { pid: None, state: "blocked".into(), ..listed(7, "") };
        let ours = Listed { cwd: r"C:\windland".into(), ..listed(8, "busy") };
        assert!(after(&[], START, vec![gone, ours]).is_empty());
    }

    #[test]
    fn a_background_session_works_between_its_steps_too() {
        let state = |state: &str, status: &str| Listed { state: state.into(), ..listed(7, status) }.state(None);
        assert_eq!(state("working", "idle"), State::Working);
        assert_eq!(state("blocked", "idle"), State::Waiting);
        assert_eq!(state("done", "idle"), State::Done);
    }

    #[test]
    fn shows_only_names_that_somebody_gave() {
        assert_eq!(own_name("portfolio-site-3f", "portfolio-site"), None);
        assert_eq!(own_name("my-shop-a0", "My Shop"), None);
        assert_eq!(own_name("", "shop"), None);
        assert_eq!(own_name("Fix the login form", "shop").as_deref(), Some("Fix the login form"));
        assert_eq!(own_name("shop-login", "shop").as_deref(), Some("shop-login"));
    }
}
