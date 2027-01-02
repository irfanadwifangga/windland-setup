//! The files that a command is about, the way the bar and the launcher name them:
//!
//!   file <hex text> <id>    one that the launcher found (files.rs)
//!   download <id>           one of the newest downloads (downloads.rs)
//!   copied                  what was copied in Explorer
//!   paths <hex>             what was dropped on the bar: the paths, one on each line
//!
//!   windland picked <files>    what they are, and what can be done with them:
//!     { ok, files: [{ name, size, kind }], count, formats, hasFilee,
//!       drives: [{ id, name }] | null }    accounts of Google Drive (drive.rs)

use std::path::{Path, PathBuf};

use serde_json::{Value, json};

use crate::{clipboard, convert, downloads, drive, files, notes, output};

/// As many as are described; the others are only counted.
const MAX_SHOWN: usize = 50;

pub fn paths(what: &[&str]) -> Result<Vec<PathBuf>, String> {
    match what {
        ["file", hex, id] => files::listed(hex, id).map(|path| vec![path]),
        ["download", id] => downloads::listed(id).map(|path| vec![path]),
        ["copied"] => Ok(clipboard::copied_files()),
        ["paths", hex] => Ok(existing(&notes::decode(hex).ok_or("the paths are not valid text")?)),
        _ => Err("unknown action".into()),
    }
}

fn existing(lines: &str) -> Vec<PathBuf> {
    lines.lines().map(PathBuf::from).filter(|path| path.is_absolute() && path.exists()).collect()
}

pub fn run(args: &[&str]) {
    let paths = match paths(args) {
        Ok(paths) => paths,
        Err(error) => return output::print_error(&error),
    };
    let files = described(&paths[..paths.len().min(MAX_SHOWN)]);
    let formats: Vec<&str> = convert::formats(&paths).into_iter().map(|(_, name)| name).collect();
    println!("{}", json!({ "ok": true, "files": files, "count": paths.len(), "drives": drive::accounts(), "formats": formats, "hasFilee": convert::has_filee() }));
}

pub fn name_of(path: &Path) -> String {
    path.file_name().unwrap_or_default().to_string_lossy().into_owned()
}

pub fn described(paths: &[PathBuf]) -> Vec<Value> {
    paths.iter().map(|path| describe(path, &name_of(path))).collect()
}

/// `name`: the one it goes by, which is not always its own.
pub fn describe(path: &Path, name: &str) -> Value {
    let is_folder = path.is_dir();
    let size = if is_folder { 0 } else { std::fs::metadata(path).map_or(0, |meta| meta.len()) };
    json!({ "name": name, "size": size, "kind": if is_folder { "folder" } else { downloads::kind_of(name) } })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_whole_paths_that_are_there() {
        let here = std::env::current_exe().unwrap();
        let lines = format!("{}\nCargo.toml\nC:\\not here\\mix.wav\n", here.display());
        assert_eq!(existing(&lines), [here]);
    }

    #[test]
    fn what_a_file_is() {
        let here = std::env::current_dir().unwrap();
        assert_eq!(describe(&here, "helper")["kind"], "folder");
        assert_eq!(describe(&here.join("Cargo.toml"), "mix.wav")["kind"], "audio");
        assert!(describe(&here.join("Cargo.toml"), "mix.wav")["size"].as_u64() > Some(0));
    }
}
