//! How much of your Claude plan is used up: the five-hour session, and the week.
//!
//!   windland claude usage        { ok, at, limits: [{ kind, model, used, resets, length }] }
//!   windland claude usage now    the same, at most a minute old
//!
//! Claude Code is asked itself: `claude -p /usage` prints what its own /usage screen shows. That
//! uses nothing up. It keeps a processor core busy for a few seconds, so an answer is good for ten
//! minutes, or until a limit starts over, and nobody asks while you are away.

use std::time::Duration;

use chrono::Utc;
use serde::{Deserialize, Serialize};

use super::cli;
use super::limits::{self, Limit};
use crate::{idle, output, store};

const FILE: &str = "claude-usage.json";
const GOOD_FOR_MS: i64 = 10 * 60 * 1000;
const FRESH_MS: i64 = 60 * 1000;
/// Without keyboard and mouse for this long, the last answer will do.
const AWAY_S: u32 = 10 * 60;
const PATIENCE: Duration = Duration::from_secs(45);

#[derive(Debug, Default, Serialize, Deserialize)]
struct Usage {
    /// When Claude Code was asked (Unix ms).
    at: i64,
    limits: Vec<Limit>,
}

impl Usage {
    fn is_good(&self, now: i64, good_for: i64) -> bool {
        let started_over = |limit: &Limit| limit.resets.is_some_and(|at| (self.at..=now).contains(&at));
        !self.limits.is_empty() && (0..good_for).contains(&(now - self.at)) && !self.limits.iter().any(started_over)
    }
}

pub fn run(args: &[&str]) {
    let good_for = match args {
        [] => GOOD_FOR_MS,
        ["now"] => FRESH_MS,
        _ => return output::print_error("usage: windland claude usage [now]"),
    };
    let last: Usage = store::read(FILE);
    let is_away = idle::idle_now().is_some_and(|seconds| seconds > AWAY_S);
    if last.is_good(Utc::now().timestamp_millis(), good_for) || (is_away && !last.limits.is_empty()) {
        return print(&last);
    }
    match ask() {
        Ok(limits) => {
            let usage = Usage { at: Utc::now().timestamp_millis(), limits };
            let _ = store::write(FILE, &usage);
            print(&usage);
        }
        Err(error) => output::print_error(&error),
    }
}

fn print(usage: &Usage) {
    println!("{}", serde_json::json!({ "ok": true, "at": usage.at, "limits": usage.limits }));
}

fn ask() -> Result<Vec<Limit>, String> {
    #[derive(Deserialize)]
    struct Answer {
        result: String,
    }
    // Without your MCP servers it is done in half the time; without your hooks there is no toast to
    // say so.
    let question = ["-p", "/usage", "--output-format", "json", "--no-session-persistence", "--strict-mcp-config"];
    let text = cli::ask(&[&question[..], &["--settings", r#"{"disableAllHooks":true}"#]].concat(), PATIENCE)?;
    let answer: Answer = serde_json::from_str(&text).map_err(|_| "claude gave no answer")?;
    let limits = limits::read(&answer.result, Utc::now());
    // Signed out, or paying per use.
    if limits.is_empty() { Err("claude-no-limits".into()) } else { Ok(limits) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn usage(at: i64, resets: Option<i64>) -> Usage {
        Usage { at, limits: vec![Limit { kind: "session".into(), model: None, used: 60, resets, length: 18_000 }] }
    }

    #[test]
    fn good_for_a_while() {
        let usage = usage(1_000_000, Some(9_000_000));
        assert!(usage.is_good(1_000_000 + GOOD_FOR_MS - 1, GOOD_FOR_MS));
        assert!(!usage.is_good(1_000_000 + GOOD_FOR_MS, GOOD_FOR_MS));
        assert!(!usage.is_good(1_000_000 + FRESH_MS, FRESH_MS));
        assert!(!usage.is_good(999_000, GOOD_FOR_MS), "the clock was set back");
        assert!(!Usage::default().is_good(0, GOOD_FOR_MS), "never asked");
    }

    #[test]
    fn not_once_a_limit_has_started_over() {
        let usage = usage(1_000_000, Some(1_100_000));
        assert!(usage.is_good(1_099_999, GOOD_FOR_MS));
        assert!(!usage.is_good(1_100_000, GOOD_FOR_MS));
    }
}
