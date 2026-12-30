//! App icons by process name, for the bar, the dashboard and the time-per-app card.
//!
//! `windland icons brave discord fl64` -> { ok, icons: { "brave": "data:image/png;base64,...", "fl64": null } }
//!
//! GlazeWM only knows a window's process name, not its exe path, so the path comes from the
//! running processes, or from today's time-per-app file for an app that has been closed. Each
//! icon is drawn once and kept as a PNG next to the launcher's icons.

use std::collections::HashMap;

use base64::Engine;

use crate::{apptime, launcher, store};

const MAX_NAMES: usize = 30;

// ---------------------------------------------------------------------------------------------
// Pure parts (tested)

/// "Brave.exe" -> "brave".
pub fn normalize(name: &str) -> String {
    let lower = name.trim().to_lowercase();
    lower.strip_suffix(".exe").unwrap_or(&lower).to_string()
}

/// Only plain file-name characters: the name becomes part of a file name. Spaces are fine
/// inside ("native access").
pub fn valid(name: &str) -> bool {
    (1..=60).contains(&name.len())
        && name.bytes().all(|b| b.is_ascii_alphanumeric() || b"._- ".contains(&b))
        && !name.starts_with(['.', ' '])
        && !name.ends_with(' ')
}

// ---------------------------------------------------------------------------------------------
// I/O

pub fn run(args: &[&str]) {
    let names: Vec<String> = args.iter().map(|name| normalize(name)).filter(|name| valid(name)).take(MAX_NAMES).collect();
    let dir = store::path(launcher::ICON_DIR);
    let _ = std::fs::create_dir_all(&dir);
    let engine = base64::engine::general_purpose::STANDARD;
    let mut paths: Option<HashMap<String, String>> = None;

    let mut icons = serde_json::Map::new();
    for name in names {
        let file = dir.join(format!("exe-{name}.png"));
        let png = std::fs::read(&file).ok().or_else(|| {
            let path = paths.get_or_insert_with(known_paths).get(&name)?.clone();
            let png = launcher::shell::icon_of(&path, launcher::ICON_SIZE)?;
            let _ = std::fs::write(&file, &png);
            Some(png)
        });
        let value = png.map(|png| format!("data:image/png;base64,{}", engine.encode(png)));
        icons.insert(name, serde_json::json!(value));
    }
    println!("{}", serde_json::json!({ "ok": true, "icons": icons }));
}

/// Process name -> exe path, for running processes and for apps counted today.
fn known_paths() -> HashMap<String, String> {
    let mut paths = HashMap::new();
    for (pid, exe) in crate::game::system::processes() {
        let name = normalize(&exe);
        if paths.contains_key(&name) {
            continue;
        }
        if let Some(path) = crate::volume::process_name(pid) {
            paths.insert(name, path);
        }
    }
    for (name, path) in apptime::known_paths() {
        paths.entry(normalize(&name)).or_insert(path);
    }
    paths
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_lower_case_without_exe() {
        assert_eq!(normalize("Brave.EXE"), "brave");
        assert_eq!(normalize("wezterm-gui"), "wezterm-gui");
    }

    #[test]
    fn only_file_name_characters() {
        assert!(valid("fl64"));
        assert!(valid("ms-teams"));
        assert!(!valid(r"..\x"));
        assert!(valid("native access"));
        assert!(!valid(" a"));
        assert!(!valid(""));
        assert!(!valid(".hidden"));
    }
}
