//! Small JSON files under %LOCALAPPDATA%\windland that remember things between runs
//! (zoomed windows, what retile tiled, the calendar cache).
//! Same folder and file names as the Bun scripts, so state carries over during the switch.

use std::path::PathBuf;

use serde::Serialize;
use serde::de::DeserializeOwned;

pub fn path(file: &str) -> PathBuf {
    let base = std::env::var("WINDLAND_STATE_DIR")
        .or_else(|_| std::env::var("LOCALAPPDATA").map(|dir| format!(r"{dir}\windland")))
        .unwrap_or_else(|_| std::env::temp_dir().join("windland").to_string_lossy().into_owned());
    PathBuf::from(base).join(file)
}

/// A missing or broken file gives the default value: state is a convenience, never a reason
/// to fail a shortcut.
pub fn read<T: DeserializeOwned + Default>(file: &str) -> T {
    std::fs::read_to_string(path(file))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

pub fn write<T: Serialize>(file: &str, value: &T) -> std::io::Result<()> {
    let path = path(file);
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    std::fs::write(path, serde_json::to_string(value)?)
}
