//! `windland doctor`: checks everything Windland needs, one line per check, for humans.
//! Exit code 1 if something is wrong, so scripts can use it too.
//!
//! Each check is a plain function returning Ok(what we found) or Err(what is wrong and what to
//! do). `report` only formats; it is pure and tested. The checks themselves look at the real
//! machine, so they are tried by hand: run `windland doctor`.

use std::path::{Path, PathBuf};

use crate::glazewm::{self, Client, FloatingRules, Node};
use crate::{keys, notifications, ports, store};

type Outcome = Result<String, String>;

/// Zebar serves the bar's pages here. When it cannot get the port, the bar's window is there but empty.
const ZEBAR_PORT: u16 = 6124;

pub fn run() {
    let checks: Vec<(&str, Outcome)> = vec![
        ("windland on PATH", on_path()),
        ("GlazeWM config", glazewm_config()),
        ("GlazeWM running", glazewm_running()),
        ("Zebar pack link", zebar_pack()),
        ("Zebar running", bar_server(ports::owner(ZEBAR_PORT))),
        ("State folder", state_folder()),
        ("Notifications", notifications_db()),
        ("Media sessions", media()),
        ("AIMP cover", aimp_cover()),
        ("Calendar", calendar()),
        ("Settings", settings()),
        ("File search", crate::files::status()),
        ("Terminal tools", terminal_tools()),
        ("WezTerm config", wezterm_config()),
        ("Error log", error_log()),
    ];
    let (text, all_ok) = report(&checks);
    print!("{text}");
    if !all_ok {
        std::process::exit(1);
    }
}

/// "[ok] name   found" / "[!!] name   problem", aligned, plus a summary line.
fn report(checks: &[(&str, Outcome)]) -> (String, bool) {
    let width = checks.iter().map(|(name, _)| name.len()).max().unwrap_or(0);
    let mut text = String::new();
    let mut problems = 0;
    for (name, outcome) in checks {
        let (mark, detail) = match outcome {
            Ok(found) => ("ok", found),
            Err(problem) => {
                problems += 1;
                ("!!", problem)
            }
        };
        text.push_str(&format!("[{mark}] {name:<width$}  {detail}\n"));
    }
    text.push_str(&match problems {
        0 => "All good.\n".to_string(),
        n => format!("{n} problem(s) found.\n"),
    });
    (text, problems == 0)
}

fn on_path() -> Outcome {
    let path = std::env::var("PATH").unwrap_or_default();
    let found: Vec<PathBuf> =
        path.split(';').map(|dir| Path::new(dir).join("windland.exe")).filter(|exe| exe.is_file()).collect();
    match found.first() {
        None => Err("not found; run scripts\\install.ps1 (GlazeWM and Zebar call `windland` by name)".into()),
        Some(first) if found.len() == 1 => Ok(first.display().to_string()),
        Some(first) => Ok(format!("{} (and {} more copies later on PATH)", first.display(), found.len() - 1)),
    }
}

fn glazewm_config() -> Outcome {
    let path = glazewm::config_path();
    let yaml = std::fs::read_to_string(&path).map_err(|e| format!("cannot read {path}: {e}"))?;
    let shortcuts: usize = keys::parser::parse(&yaml).iter().map(|section| section.items.len()).sum();
    let rules = FloatingRules::parse(&yaml).len();
    if std::env::var("GLAZEWM_CONFIG_PATH").is_err() {
        return Err(format!("{path} read, but GLAZEWM_CONFIG_PATH is not set (run scripts\\install.ps1)"));
    }
    Ok(format!("{path}: {shortcuts} shortcuts, {rules} floating rules"))
}

fn glazewm_running() -> Outcome {
    let mut client = Client::connect().map_err(|e| e.to_string())?;
    #[derive(serde::Deserialize)]
    struct Monitors {
        monitors: Vec<Node>,
    }
    let Monitors { monitors } = client.query("monitors").map_err(|e| e.to_string())?;
    let windows: usize = monitors.iter().map(|m| m.windows().len()).sum();
    Ok(format!("IPC answers: {} monitor(s), {windows} window(s)", monitors.len()))
}

fn zebar_pack() -> Outcome {
    let home = std::env::var("USERPROFILE").unwrap_or_default();
    let link = Path::new(&home).join(r".glzr\zebar\windland");
    let target = std::fs::read_link(&link).or_else(|_| link.canonicalize());
    match target {
        Ok(target) if target.join("zpack.json").is_file() => Ok(format!("{} -> {}", link.display(), target.display())),
        Ok(target) => Err(format!("{} points to {}, which has no zpack.json", link.display(), target.display())),
        Err(_) => Err(format!("{} missing (run scripts\\install.ps1)", link.display())),
    }
}

fn bar_server(owner: Option<ports::Listener>) -> Outcome {
    let Some(ports::Listener { process, pid, .. }) = owner else {
        return Err(format!("nothing serves the bar (port {ZEBAR_PORT}): press alt+shift+r"));
    };
    if process.eq_ignore_ascii_case("zebar.exe") {
        Ok(format!("serves the bar on port {ZEBAR_PORT}"))
    } else if process.starts_with("pid ") {
        Err(format!(
            "port {ZEBAR_PORT} is still held by a program that an earlier Zebar started, so the bar stays empty: \
             close what you opened from the launcher, then press alt+shift+r"
        ))
    } else {
        Err(format!("{process} (pid {pid}) has port {ZEBAR_PORT}, so the bar stays empty: close it, then press alt+shift+r"))
    }
}

fn state_folder() -> Outcome {
    let probe = "doctor-probe.json";
    store::write(probe, &true).map_err(|e| format!("cannot write to {}: {e}", store::path(probe).display()))?;
    let _ = std::fs::remove_file(store::path(probe));
    Ok(store::path("").display().to_string())
}

fn notifications_db() -> Outcome {
    let found = notifications::read(20)?;
    Ok(format!("database readable, {} recent toast(s)", found.len()))
}

fn media() -> Outcome {
    crate::media::status().map_err(|e| e.message())
}

fn aimp_cover() -> Outcome {
    // Informational: only matters for AIMP, which sends no cover itself.
    Ok(crate::media::aimp_file_status().unwrap_or_else(|| "AIMP not running (nothing to check)".into()))
}

/// The tools terminal/profile.ps1 uses; each is optional there, so this never fails.
const TERMINAL_TOOLS: [&str; 9] = ["wezterm", "starship", "zoxide", "fzf", "fd", "bat", "lsd", "btm", "carapace"];

fn terminal_tools() -> Outcome {
    let missing: Vec<&str> = TERMINAL_TOOLS.iter().copied().filter(|tool| !exe_on_path(tool)).collect();
    Ok(if missing.is_empty() {
        format!("all {} found", TERMINAL_TOOLS.len())
    } else {
        format!("missing: {} (optional; scripts\\install.ps1 installs them)", missing.join(", "))
    })
}

/// Also finds Store apps' aliases (WindowsApps\pwsh.exe), which are links, not files.
fn exe_on_path(name: &str) -> bool {
    let path = std::env::var("PATH").unwrap_or_default();
    path.split(';').filter(|dir| !dir.is_empty()).any(|dir| std::fs::symlink_metadata(Path::new(dir).join(format!("{name}.exe"))).is_ok())
}

fn wezterm_config() -> Outcome {
    let home = std::env::var("USERPROFILE").unwrap_or_default();
    let file = Path::new(&home).join(".wezterm.lua");
    Ok(match std::fs::read_to_string(&file) {
        Ok(text) if text.contains("windland") => format!("{} loads the repo's terminal\\wezterm.lua", file.display()),
        Ok(_) => format!("{} is your own (optional: scripts\\install.ps1 points it at the repo)", file.display()),
        Err(_) => "no ~/.wezterm.lua (optional: scripts\\install.ps1 makes one)".into(),
    })
}

fn calendar() -> Outcome {
    match crate::calendar::source_count() {
        0 => Ok("not set up (optional: one iCal address per line in %APPDATA%\\windland\\ical-url.txt)".into()),
        n => Ok(format!("{n} iCal address(es) configured (not fetched here)")),
    }
}

fn settings() -> Outcome {
    let path = crate::settings::path();
    crate::settings::read()?;
    Ok(if path.is_file() { format!("{} read", path.display()) } else { "no settings.json, using defaults (optional)".into() })
}

fn error_log() -> Outcome {
    // Informational: old errors may be fixed already, so this check never fails.
    Ok(match crate::log::summary() {
        None => "empty".into(),
        Some((count, last)) => format!("{count} line(s), newest: {last} (`windland log` shows more)"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aligns_and_counts_problems() {
        let checks = [("A", Ok("fine".to_string())), ("Longer name", Err("broken".to_string()))];
        let (text, all_ok) = report(&checks);
        assert!(!all_ok);
        assert_eq!(text, "[ok] A            fine\n[!!] Longer name  broken\n1 problem(s) found.\n");
    }

    #[test]
    fn the_bar_needs_zebar_on_its_port() {
        let owner = |process: &str| Some(ports::Listener { port: ZEBAR_PORT, pid: 42, process: process.into(), address: "127.0.0.1".into() });
        assert!(bar_server(owner("zebar.exe")).unwrap().contains("6124"));
        assert!(bar_server(None).unwrap_err().contains("alt+shift+r"));
        // Another program took the port: name it.
        assert!(bar_server(owner("node.exe")).unwrap_err().contains("node.exe"));
        // The owner is gone, but something it started still holds the port (an editor did, on 1 Jan 2027).
        let held = bar_server(owner("pid 42")).unwrap_err();
        assert!(held.contains("launcher") && !held.contains("pid 42"), "{held}");
    }

    #[test]
    fn says_all_good_without_problems() {
        let (text, all_ok) = report(&[("A", Ok("fine".to_string()))]);
        assert!(all_ok);
        assert!(text.ends_with("All good.\n"));
    }
}
