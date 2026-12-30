//! Repos with work that is not on the remote yet, for the launcher ("git").
//!
//!   windland launcher repos           { ok, checked, repos: [{ id, name, where, branch, changed,
//!                                       untracked, ahead, behind, unpublished, modified }] }
//!   windland launcher repo term <id>  opens WezTerm in that repo (Explorer when there is none)
//!   windland launcher repo edit <id>  opens it in its editor
//!
//! The repos are the ones under the project folders, like the launcher's recent projects.
//! This never fetches: it costs no network and changes nothing, so "behind" is as of the last
//! fetch. git runs with --no-optional-locks so it never holds the index lock while you work.

use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::{output, recent, shell};

/// git processes at a time.
const PARALLEL: usize = 8;

// ---------------------------------------------------------------------------------------------
// Pure parts (tested)

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct Status {
    pub branch: String,
    /// Tracked files with changes (staged or not), conflicts included.
    pub changed: u32,
    pub untracked: u32,
    pub ahead: u32,
    pub behind: u32,
    /// The branch has a remote branch it pushes to.
    pub upstream: bool,
    /// No commit yet.
    pub initial: bool,
}

impl Status {
    /// A branch with commits that was never pushed, in a repo that has a remote.
    pub fn unpublished(&self, has_remote: bool) -> bool {
        has_remote && !self.upstream && !self.initial && self.branch != "(detached)"
    }

    /// Something here is only on this PC. Only behind is not: nothing would be lost.
    pub fn needs_attention(&self, has_remote: bool) -> bool {
        self.changed > 0 || self.untracked > 0 || self.ahead > 0 || self.unpublished(has_remote)
    }
}

/// `git status --porcelain=v2 --branch`.
pub fn parse(text: &str) -> Status {
    let mut status = Status::default();
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix("# branch.oid ") {
            status.initial = rest.trim() == "(initial)";
        } else if let Some(rest) = line.strip_prefix("# branch.head ") {
            status.branch = rest.trim().to_string();
        } else if line.starts_with("# branch.upstream ") {
            status.upstream = true;
        } else if let Some(rest) = line.strip_prefix("# branch.ab ") {
            for part in rest.split_whitespace() {
                if let Some(count) = part.strip_prefix('+') {
                    status.ahead = count.parse().unwrap_or(0);
                } else if let Some(count) = part.strip_prefix('-') {
                    status.behind = count.parse().unwrap_or(0);
                }
            }
        } else if line.starts_with("? ") {
            status.untracked += 1;
        } else if line.starts_with("1 ") || line.starts_with("2 ") || line.starts_with("u ") {
            status.changed += 1;
        }
    }
    status
}

/// .git/config names at least one remote.
pub fn has_remote(config: &str) -> bool {
    config.lines().any(|line| line.trim_start().starts_with("[remote \""))
}

// ---------------------------------------------------------------------------------------------
// I/O

#[derive(Debug, Serialize)]
struct Row {
    id: String,
    name: String,
    #[serde(rename = "where")]
    place: String,
    branch: String,
    changed: u32,
    untracked: u32,
    ahead: u32,
    behind: u32,
    unpublished: bool,
    modified: i64,
}

pub fn print() {
    let dirs = recent::repo_dirs();
    let mut rows = Vec::new();
    std::thread::scope(|scope| {
        for chunk in dirs.chunks(PARALLEL) {
            let running: Vec<_> = chunk.iter().map(|dir| scope.spawn(move || row(dir))).collect();
            rows.extend(running.into_iter().filter_map(|thread| thread.join().ok().flatten()));
        }
    });
    rows.sort_by(|a, b| b.modified.cmp(&a.modified).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    println!("{}", serde_json::json!({ "ok": true, "checked": dirs.len(), "repos": rows }));
}

pub fn run(args: &[&str]) {
    let (action, id) = match args {
        [action @ ("term" | "edit"), id] => (*action, *id),
        _ => return output::print_error("usage: windland launcher repo term|edit <id>"),
    };
    let Some(dir) = find(id) else { return output::print_error("unknown repo") };
    let started = if action == "term" { open_terminal(&dir) } else { recent::open_in_editor(&dir).map_err(|error| error.to_string()) };
    match started {
        Ok(()) => println!("{}", serde_json::json!({ "ok": true })),
        Err(error) => output::print_error(&error),
    }
}

fn find(id: &str) -> Option<PathBuf> {
    recent::repo_dirs().into_iter().find(|dir| crate::launcher::app_id(&dir.to_string_lossy()) == id)
}

fn row(dir: &Path) -> Option<Row> {
    let status = parse(&git_status(dir)?);
    let config = std::fs::read_to_string(dir.join(".git").join("config")).unwrap_or_default();
    let remote = has_remote(&config);
    if !status.needs_attention(remote) {
        return None;
    }
    Some(Row {
        id: crate::launcher::app_id(&dir.to_string_lossy()),
        name: dir.file_name()?.to_string_lossy().into_owned(),
        place: recent::place(dir),
        unpublished: status.unpublished(remote),
        branch: status.branch,
        changed: status.changed,
        untracked: status.untracked,
        ahead: status.ahead,
        behind: status.behind,
        modified: recent::repo_activity(dir).unwrap_or(0),
    })
}

fn git_status(dir: &Path) -> Option<String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let output = std::process::Command::new("git")
        .arg("--no-optional-locks")
        .arg("-C")
        .arg(dir)
        .args(["status", "--porcelain=v2", "--branch"])
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    output.status.success().then(|| String::from_utf8_lossy(&output.stdout).into_owned())
}

fn open_terminal(dir: &Path) -> Result<(), String> {
    match shell::which("wezterm-gui.exe") {
        Some(wezterm) => shell::execute(&wezterm.to_string_lossy(), Some(&format!("start --cwd \"{}\"", dir.display()))),
        None => shell::execute(&dir.to_string_lossy(), None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_branch_counts_and_files() {
        let text = "# branch.oid 0dc74f1aa\n# branch.head main\n# branch.upstream origin/main\n# branch.ab +2 -1\n\
1 .M N... 100644 100644 100644 aaa bbb helper/src/main.rs\n\
2 R. N... 100644 100644 100644 aaa bbb R100 new.rs\told.rs\n\
u UU N... 100644 100644 100644 100644 a b c conflict.rs\n\
? notes.txt\n? scratch/\n! ignored.log\n";
        let status = parse(text);
        assert_eq!(status.branch, "main");
        assert_eq!((status.changed, status.untracked, status.ahead, status.behind), (3, 2, 2, 1));
        assert!(status.upstream && !status.initial);
        assert!(status.needs_attention(true));
    }

    #[test]
    fn clean_and_pushed_needs_nothing() {
        let status = parse("# branch.oid abc\n# branch.head main\n# branch.upstream origin/main\n# branch.ab +0 -3\n");
        assert!(!status.needs_attention(true));
    }

    #[test]
    fn a_branch_never_pushed() {
        let status = parse("# branch.oid abc\n# branch.head feature\n");
        assert!(status.unpublished(true));
        assert!(status.needs_attention(true));
        // A repo with no remote at all has nowhere to push.
        assert!(!status.needs_attention(false));
        // No commits yet: nothing to push either.
        assert!(!parse("# branch.oid (initial)\n# branch.head main\n").unpublished(true));
    }

    #[test]
    fn finds_remotes_in_the_config() {
        assert!(has_remote("[core]\n\tbare = false\n[remote \"origin\"]\n\turl = x\n"));
        assert!(!has_remote("[core]\n\tbare = false\n[branch \"main\"]\n"));
    }
}
