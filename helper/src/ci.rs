//! GitHub Actions status of your repos, for the launcher ("ci").
//!
//!   windland launcher ci             { ok, runs: [{ id, repo, workflow, title, branch, state, at }] }
//!   windland launcher ci open <id>   opens that run on github.com in the browser
//!
//! The repos are the launcher's recent git repos whose `origin` is on GitHub (the newest
//! MAX_REPOS). Each one's latest workflow run comes from `gh api` when the GitHub CLI is
//! signed in (private repos too), else from the public API without a token (public repos
//! only, 60 calls an hour). Results are kept for CACHE_SECS in ci-cache.json, so opening the
//! launcher again does not ask GitHub again.

use serde::{Deserialize, Serialize};

use crate::{output, recent, store};

const MAX_REPOS: usize = 8;
const CACHE_FILE: &str = "ci-cache.json";
const CACHE_SECS: i64 = 90;

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Default)]
pub struct Run {
    /// GitHub's run id, as text.
    pub id: String,
    /// "owner/name"
    pub repo: String,
    pub workflow: String,
    /// The commit message's first line (GitHub's display title).
    pub title: String,
    pub branch: String,
    /// success, failure, cancelled, running, queued, other
    pub state: String,
    /// Unix seconds of the last update.
    pub at: i64,
    pub url: String,
}

#[derive(Serialize, Deserialize, Default)]
struct Cache {
    at: i64,
    runs: Vec<Run>,
}

pub fn run(args: &[&str]) {
    match args {
        [] => print(),
        ["open", id] => open(id),
        _ => output::print_error("unknown action"),
    }
}

fn print() {
    let now = chrono::Utc::now().timestamp();
    let cache: Cache = store::read(CACHE_FILE);
    let runs = if now - cache.at < CACHE_SECS && !cache.runs.is_empty() {
        cache.runs
    } else {
        let runs = fetch_all();
        let _ = store::write(CACHE_FILE, &Cache { at: now, runs: runs.clone() });
        runs
    };
    // The url stays in the helper: the launcher opens a run by its id.
    let shown: Vec<serde_json::Value> = runs
        .iter()
        .map(|run| {
            serde_json::json!({ "id": run.id, "repo": run.repo, "workflow": run.workflow, "title": run.title,
                "branch": run.branch, "state": run.state, "at": run.at })
        })
        .collect();
    println!("{}", serde_json::json!({ "ok": true, "runs": shown }));
}

fn open(id: &str) {
    let cache: Cache = store::read(CACHE_FILE);
    let Some(run) = cache.runs.into_iter().find(|run| run.id == id) else { return output::print_error("unknown run") };
    if !run.url.starts_with("https://github.com/") {
        return output::print_error("not a GitHub link");
    }
    match std::process::Command::new("explorer.exe").arg(&run.url).spawn() {
        Ok(_) => println!("{}", serde_json::json!({ "ok": true })),
        Err(error) => output::print_error(&error.to_string()),
    }
}

/// "https://github.com/a/b.git", "git@github.com:a/b.git", "ssh://git@github.com/a/b" -> "a/b".
pub fn github_slug(url: &str) -> Option<String> {
    let url = url.trim();
    let rest = url
        .strip_prefix("https://github.com/")
        .or_else(|| url.strip_prefix("http://github.com/"))
        .or_else(|| url.strip_prefix("git@github.com:"))
        .or_else(|| url.strip_prefix("ssh://git@github.com/"))?;
    let rest = rest.trim_end_matches('/').trim_end_matches(".git");
    let (owner, name) = rest.split_once('/')?;
    let ok = |part: &str| !part.is_empty() && part.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    (ok(owner) && ok(name) && !name.contains('/')).then(|| format!("{owner}/{name}"))
}

/// The url of `[remote "origin"]` in a .git/config.
pub fn origin_url(config: &str) -> Option<String> {
    let mut in_origin = false;
    for line in config.lines().map(str::trim) {
        if line.starts_with('[') {
            in_origin = line == r#"[remote "origin"]"#;
        } else if in_origin && let Some((key, value)) = line.split_once('=') && key.trim() == "url" {
            return Some(value.trim().to_string());
        }
    }
    None
}

/// GitHub's status + conclusion as one word.
pub fn state(status: &str, conclusion: Option<&str>) -> String {
    match (status, conclusion) {
        ("completed", Some(conclusion @ ("success" | "failure" | "cancelled"))) => conclusion.into(),
        ("completed", Some("timed_out" | "startup_failure")) => "failure".into(),
        ("completed", _) => "other".into(),
        ("in_progress", _) => "running".into(),
        ("queued" | "waiting" | "pending" | "requested", _) => "queued".into(),
        _ => "other".into(),
    }
}

/// The latest run from GitHub's JSON for /actions/runs?per_page=1.
pub fn parse_latest(repo: &str, json: &serde_json::Value) -> Option<Run> {
    let run = json.get("workflow_runs")?.get(0)?;
    let text = |key: &str| run.get(key).and_then(|value| value.as_str()).unwrap_or_default().to_string();
    let at = chrono::DateTime::parse_from_rfc3339(&text("updated_at")).map(|time| time.timestamp()).unwrap_or(0);
    Some(Run {
        id: run.get("id")?.as_u64()?.to_string(),
        repo: repo.into(),
        workflow: text("name"),
        title: text("display_title").lines().next().unwrap_or_default().to_string(),
        branch: text("head_branch"),
        state: state(&text("status"), run.get("conclusion").and_then(|value| value.as_str())),
        at,
        url: text("html_url"),
    })
}

fn repos() -> Vec<String> {
    let mut slugs = Vec::new();
    for project in recent::list().into_iter().filter(|project| project.kind == recent::Kind::Repo) {
        let config = std::fs::read_to_string(project.path.join(".git").join("config")).unwrap_or_default();
        if let Some(slug) = origin_url(&config).and_then(|url| github_slug(&url))
            && !slugs.contains(&slug)
        {
            slugs.push(slug);
        }
        if slugs.len() == MAX_REPOS {
            break;
        }
    }
    slugs
}

fn fetch_all() -> Vec<Run> {
    let use_gh = gh_works();
    let handles: Vec<_> = repos()
        .into_iter()
        .map(|repo| std::thread::spawn(move || fetch(&repo, use_gh)))
        .collect();
    let mut runs: Vec<Run> = handles.into_iter().filter_map(|handle| handle.join().ok().flatten()).collect();
    runs.sort_by_key(|run| std::cmp::Reverse(run.at));
    runs
}

fn fetch(repo: &str, use_gh: bool) -> Option<Run> {
    let path = format!("repos/{repo}/actions/runs?per_page=1");
    let text = if use_gh {
        let out = gh(&["api", &path])?;
        String::from_utf8(out).ok()?
    } else {
        ureq::get(&format!("https://api.github.com/{path}"))
            .header("User-Agent", "windland")
            .header("Accept", "application/vnd.github+json")
            .call()
            .ok()?
            .body_mut()
            .read_to_string()
            .ok()?
    };
    parse_latest(repo, &serde_json::from_str(&text).ok()?)
}

fn gh_works() -> bool {
    gh(&["auth", "status"]).is_some()
}

/// Runs the GitHub CLI without a console window; its stdout when it succeeded.
fn gh(args: &[&str]) -> Option<Vec<u8>> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let out = std::process::Command::new("gh")
        .args(args)
        .stdin(std::process::Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    out.status.success().then_some(out.stdout)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn github_urls_become_slugs() {
        assert_eq!(github_slug("https://github.com/irfanadwifangga/windland-setup.git").as_deref(), Some("irfanadwifangga/windland-setup"));
        assert_eq!(github_slug("git@github.com:a/b.git").as_deref(), Some("a/b"));
        assert_eq!(github_slug("ssh://git@github.com/a/b/").as_deref(), Some("a/b"));
        assert_eq!(github_slug("https://gitlab.com/a/b.git"), None);
        assert_eq!(github_slug("https://github.com/a"), None);
        assert_eq!(github_slug("https://github.com/a/b/c"), None);
    }

    #[test]
    fn finds_the_origin_url() {
        let config = "[core]\n\tbare = false\n[remote \"upstream\"]\n\turl = https://github.com/x/y\n[remote \"origin\"]\n\turl = git@github.com:a/b.git\n\tfetch = +refs/heads/*\n";
        assert_eq!(origin_url(config).as_deref(), Some("git@github.com:a/b.git"));
        assert_eq!(origin_url("[core]\n"), None);
    }

    #[test]
    fn reads_the_latest_run() {
        let json = serde_json::json!({ "total_count": 1, "workflow_runs": [{
            "id": 52833869737u64, "name": "helper", "display_title": "Show ports\n\nbody", "head_branch": "main",
            "status": "completed", "conclusion": "success", "updated_at": "2026-12-30T20:31:00Z",
            "html_url": "https://github.com/a/b/actions/runs/52833869737" }] });
        let run = parse_latest("a/b", &json).unwrap();
        assert_eq!(run.id, "52833869737");
        assert_eq!(run.title, "Show ports");
        assert_eq!(run.state, "success");
        assert_eq!(run.at, 1798662660);
        assert!(parse_latest("a/b", &serde_json::json!({ "total_count": 0, "workflow_runs": [] })).is_none());
    }

    #[test]
    fn one_word_states() {
        assert_eq!(state("in_progress", None), "running");
        assert_eq!(state("queued", None), "queued");
        assert_eq!(state("completed", Some("failure")), "failure");
        assert_eq!(state("completed", Some("timed_out")), "failure");
        assert_eq!(state("completed", Some("skipped")), "other");
    }
}
