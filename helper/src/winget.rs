//! App updates through winget, for the launcher ("update").
//!
//!   windland launcher updates              { ok, updates: [{ id, name, version, available }], at }
//!   windland launcher update <id>          opens a terminal running `winget upgrade --id <id>`
//!   windland launcher update-all           the same for every app
//!
//! The list comes from `winget upgrade --source winget` (only the community repository, so no
//! Microsoft Store agreement can stop it waiting for an answer) and is kept CACHE_SECS in
//! updates-cache.json: winget takes a few seconds. The update itself runs in a terminal you
//! can see, so installers, agreements and admin prompts stay yours to answer.

use serde::{Deserialize, Serialize};

use crate::{output, store};

const CACHE_FILE: &str = "updates-cache.json";
const CACHE_SECS: i64 = 10 * 60;

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Update {
    pub id: String,
    pub name: String,
    pub version: String,
    pub available: String,
}

#[derive(Serialize, Deserialize, Default)]
struct Cache {
    at: i64,
    updates: Vec<Update>,
}

pub fn print() {
    let now = chrono::Utc::now().timestamp();
    let cache: Cache = store::read(CACHE_FILE);
    if now - cache.at < CACHE_SECS {
        return println!("{}", serde_json::json!({ "ok": true, "updates": cache.updates, "at": cache.at }));
    }
    let Some(text) = run_winget(&["upgrade", "--source", "winget", "--disable-interactivity"]) else {
        return output::print_error("winget is not installed or did not answer");
    };
    let updates = parse(&text);
    let _ = store::write(CACHE_FILE, &Cache { at: now, updates: updates.clone() });
    println!("{}", serde_json::json!({ "ok": true, "updates": updates, "at": now }));
}

pub fn update(id: Option<&str>) {
    if let Some(id) = id
        && !valid_id(id)
    {
        return output::print_error("not a winget id");
    }
    let mut args = vec!["upgrade"];
    match id {
        Some(id) => args.extend(["--id", id, "--exact"]),
        None => args.push("--all"),
    }
    args.extend(["--source", "winget"]);
    // The list is stale once something was updated.
    let _ = std::fs::remove_file(store::path(CACHE_FILE));
    match open_terminal(&args) {
        Ok(()) => println!("{}", serde_json::json!({ "ok": true })),
        Err(error) => output::print_error(&error.to_string()),
    }
}

/// "Microsoft.VisualStudioCode", "yt-dlp.FFmpeg", "9NBLGGH4NNS1": letters, digits and . _ - +.
pub fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 100 && id.chars().all(|c| c.is_ascii_alphanumeric() || "._-+".contains(c))
}

/// Reads winget's table. The column starts come from the header line (the one above the
/// dashes), so the words in it can be in any language. Spinner frames that winget writes
/// before the table (text, then a carriage return) are dropped.
pub fn parse(text: &str) -> Vec<Update> {
    let lines: Vec<&str> = text.lines().map(|line| line.rsplit('\r').next().unwrap_or(line)).collect();
    let Some(dashes) = lines.iter().position(|line| line.trim().len() > 10 && line.trim().chars().all(|c| c == '-')) else {
        return Vec::new();
    };
    let Some(header) = dashes.checked_sub(1).map(|index| lines[index]) else { return Vec::new() };
    let starts = column_starts(header);
    if starts.len() < 4 {
        return Vec::new();
    }
    lines[dashes + 1..]
        .iter()
        .take_while(|line| !line.trim().is_empty())
        .filter_map(|line| {
            let cells = cut(line, &starts);
            let update = Update { name: cells[0].clone(), id: cells[1].clone(), version: cells[2].clone(), available: cells[3].clone() };
            (valid_id(&update.id) && !update.available.is_empty()).then_some(update)
        })
        .collect()
}

/// Where each header word starts (in characters).
fn column_starts(header: &str) -> Vec<usize> {
    let chars: Vec<char> = header.chars().collect();
    (0..chars.len()).filter(|&i| !chars[i].is_whitespace() && (i == 0 || chars[i - 1].is_whitespace())).collect()
}

fn cut(line: &str, starts: &[usize]) -> Vec<String> {
    let chars: Vec<char> = line.chars().collect();
    starts
        .iter()
        .enumerate()
        .map(|(index, &start)| {
            let end = starts.get(index + 1).copied().unwrap_or(chars.len()).min(chars.len());
            chars.get(start.min(chars.len())..end).map(|cell| cell.iter().collect::<String>().trim().to_string()).unwrap_or_default()
        })
        .collect()
}

fn run_winget(args: &[&str]) -> Option<String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let out = std::process::Command::new("winget")
        .args(args)
        .stdin(std::process::Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    // winget's exit code is not 0 when nothing can be upgraded; the text is what counts.
    Some(String::from_utf8_lossy(&out.stdout).into_owned())
}

/// WezTerm when it is there, else a console window; either stays open afterwards.
///
/// Started through Explorer from a small .cmd file, not as our own child: a child would
/// inherit Zebar's handles (its local server port among them, see W28) for as long as the
/// terminal stays open, and the bar could not restart meanwhile. Every part of the command
/// is a fixed word or an id that passed `valid_id`, so the file holds nothing else.
fn open_terminal(args: &[&str]) -> std::io::Result<()> {
    let command = format!("winget {}", args.join(" "));
    let script = format!(
        "@echo off\r\nwhere wezterm-gui >nul 2>nul && (start \"\" wezterm-gui start -- cmd /k {command} & exit /b)\r\n{command}\r\npause\r\n"
    );
    let path = store::path("winget-update.cmd");
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    std::fs::write(&path, script)?;
    std::process::Command::new("explorer.exe").arg(&path).spawn().map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    const TABLE: &str = "   - \r   \\ \rName              Id                      Version                       Available\r\n\
-----------------------------------------------------------------------------------------------------\r\n\
App Installer     Microsoft.AppInstaller  1.30.319.0                    1.30.320\r\n\
FFmpeg for yt-dlp yt-dlp.FFmpeg           N-125875-g5d4d3bdc61-20260731 N-129398-gbfce5ca571-20261129\r\n\
uv                astral-sh.uv            0.11.28                       0.14.0\r\n\
\r\n\
16 upgrades available.\r\n";

    #[test]
    fn reads_the_table() {
        let updates = parse(TABLE);
        assert_eq!(updates.len(), 3);
        assert_eq!(
            updates[0],
            Update { id: "Microsoft.AppInstaller".into(), name: "App Installer".into(), version: "1.30.319.0".into(), available: "1.30.320".into() }
        );
        assert_eq!(updates[1].name, "FFmpeg for yt-dlp");
        assert_eq!(updates[1].available, "N-129398-gbfce5ca571-20261129");
        assert_eq!(updates[2].id, "astral-sh.uv");
    }

    #[test]
    fn nothing_to_update_is_an_empty_list() {
        assert!(parse("No installed package found matching input criteria.\r\n").is_empty());
        assert!(parse("").is_empty());
    }

    #[test]
    fn ids_are_checked() {
        assert!(valid_id("Microsoft.VisualStudioCode"));
        assert!(valid_id("9NBLGGH4NNS1"));
        assert!(!valid_id("a b"));
        assert!(!valid_id("x;rm"));
        assert!(!valid_id(""));
    }
}
