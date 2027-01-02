//! Optional settings in %APPDATA%\windland\settings.json (next to ical-url.txt), so numbers
//! that depend on your setup can change without compiling windland again.
//! Every field is optional; a missing file or field means the default below.
//!
//! ```json
//! { "zoom": { "gap": 8, "top": 56 },
//!   "game": { "apps": ["Minecraft.exe"], "ignore": [], "background": ["OneDrive.exe"], "powerPlan": true },
//!   "launcher": { "projectRoots": ["D:\\Project"], "editor": "zed" },
//!   "rain": { "place": "Menteng" },
//!   "devices": { "internet": true, "sound": true, "drives": true, "charger": true } }
//! ```

use std::path::PathBuf;

use serde::{Deserialize, Serialize};

#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Settings {
    pub zoom: Zoom,
    pub game: Game,
    pub launcher: Launcher,
    pub rain: Rain,
    pub devices: Devices,
}

/// Warnings of heavy rain (rain.rs).
#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Rain {
    /// Your kecamatan: "Menteng". If others have that name too, with the region that BMKG puts it in:
    /// "Menteng, Jakarta" (Bogor, Depok, Tangerang and Bekasi are in there too). Empty: nobody is asked.
    pub place: String,
}

/// Which news about this PC you want (devices.rs).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Devices {
    pub internet: bool,
    pub sound: bool,
    pub drives: bool,
    pub charger: bool,
}

impl Default for Devices {
    fn default() -> Self {
        Devices { internet: true, sound: true, drives: true, charger: true }
    }
}

/// Recent projects in the launcher (recent.rs).
#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Launcher {
    /// Folders to look for git repos in; empty = the usual places (~\Projects, D:\Project, ...).
    pub project_roots: Vec<String>,
    /// Editor for repos without a .zed or .vscode folder: "zed" or "code". None = Zed if it
    /// is installed, else VS Code.
    pub editor: Option<String>,
}

/// Game mode (game.rs).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Game {
    /// Exe names that are games although they are not in a store's game folder.
    pub apps: Vec<String>,
    /// Exe names in a game folder that are not games (or that should not start game mode).
    pub ignore: Vec<String>,
    /// Apps put in efficiency mode while a game runs.
    pub background: Vec<String>,
    /// Switch to the fastest power plan while a game runs.
    pub power_plan: bool,
}

impl Default for Game {
    fn default() -> Self {
        Game {
            apps: Vec::new(),
            ignore: Vec::new(),
            background: ["OneDrive.exe", "GoogleDriveFS.exe", "Dropbox.exe"].map(String::from).to_vec(),
            power_plan: true,
        }
    }
}

/// Margins around a zoomed window, in logical pixels (before Windows display scaling).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Zoom {
    /// Left, right and bottom. Keep in step with `outer_gap` in glazewm/config.yaml.
    pub gap: i32,
    /// Top: the space the Zebar bar takes (8px margin + 40px bar + 8px gap).
    pub top: i32,
}

impl Default for Zoom {
    fn default() -> Self {
        Zoom { gap: 8, top: 56 }
    }
}

pub fn path() -> PathBuf {
    if let Ok(file) = std::env::var("WINDLAND_SETTINGS") {
        return PathBuf::from(file);
    }
    let appdata = std::env::var("APPDATA").unwrap_or_default();
    PathBuf::from(appdata).join(r"windland\settings.json")
}

/// The settings, or the defaults when there is no file.
/// A broken file also gives the defaults (a typo must not break alt+f), and the reason goes
/// to windland.log; `windland settings` and `doctor` show it too.
pub fn load() -> Settings {
    read().unwrap_or_else(|error| {
        crate::log::error(&error);
        Settings::default()
    })
}

/// Ok(defaults) without a file, Err(reason) for a file that cannot be used.
pub fn read() -> Result<Settings, String> {
    let path = path();
    match std::fs::read_to_string(&path) {
        Ok(text) => parse(&text).map_err(|error| format!("{}: {error}", path.display())),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Settings::default()),
        Err(error) => Err(format!("{}: {error}", path.display())),
    }
}

fn parse(text: &str) -> Result<Settings, String> {
    let settings: Settings = serde_json::from_str(text).map_err(|error| error.to_string())?;
    let Zoom { gap, top } = settings.zoom;
    if !(0..=200).contains(&gap) || !(0..=400).contains(&top) {
        return Err(format!("zoom gap {gap} / top {top} out of range (gap 0-200, top 0-400)"));
    }
    Ok(settings)
}

/// `windland settings`: where the file is and what is in effect.
pub fn show() {
    let path = path();
    match read() {
        Ok(settings) => {
            let state = if path.is_file() { "read" } else { "not there, using defaults" };
            println!("{} ({state})", path.display());
            println!("{}", serde_json::to_string_pretty(&settings).unwrap_or_default());
        }
        Err(error) => {
            println!("Cannot use {error}");
            println!("Using the defaults until it is fixed:");
            println!("{}", serde_json::to_string_pretty(&Settings::default()).unwrap_or_default());
            std::process::exit(1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_fields_keep_their_defaults() {
        assert_eq!(parse("{}").unwrap(), Settings::default());
        let game = parse(r#"{"game":{"apps":["Minecraft.exe"]}}"#).unwrap().game;
        assert_eq!(game.apps, ["Minecraft.exe"]);
        assert!(game.power_plan);
        let devices = parse(r#"{"devices":{"sound":false}}"#).unwrap().devices;
        assert!(!devices.sound && devices.internet);
        assert_eq!(parse(r#"{"zoom":{"top":72}}"#).unwrap().zoom, Zoom { gap: 8, top: 72 });
    }

    #[test]
    fn typos_are_errors_not_silently_ignored() {
        assert!(parse(r#"{"zoom":{"tpo":72}}"#).unwrap_err().contains("unknown field"));
    }

    #[test]
    fn rejects_numbers_that_would_hide_the_window() {
        assert!(parse(r#"{"zoom":{"gap":-5}}"#).is_err());
        assert!(parse(r#"{"zoom":{"top":5000}}"#).is_err());
    }
}
