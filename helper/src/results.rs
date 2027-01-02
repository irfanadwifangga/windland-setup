//! Files that Windland made or put somewhere for you (converted, or copied into Google Drive), so
//! that the cards can show them. Zebar gets an id, never the power to open just any path.
//!
//!   windland result open <id>    with its program
//!   windland result show <id>    selected in its folder

use std::path::{Path, PathBuf};

use crate::launcher::app_id;
use crate::{output, shell, store};

const FILE: &str = "results.json";
const MAX: usize = 50;

/// Remembers a file, and gives the id it is asked for with.
pub fn add(path: &Path) -> String {
    let id = app_id(&path.to_string_lossy());
    let mut paths: Vec<PathBuf> = store::read(FILE);
    paths.retain(|other| other != path);
    paths.push(path.into());
    let old = paths.len().saturating_sub(MAX);
    let _ = store::write(FILE, &paths.split_off(old));
    id
}

pub fn find(id: &str) -> Option<PathBuf> {
    store::read::<Vec<PathBuf>>(FILE).into_iter().find(|path| app_id(&path.to_string_lossy()) == id && path.exists())
}

pub fn run(args: &[&str]) {
    let (is_show, id) = match args {
        ["open", id] => (false, id),
        ["show", id] => (true, id),
        _ => return output::print_error("usage: windland result open|show <id>"),
    };
    let Some(path) = find(id) else { return output::print_error("that file is no longer there") };
    let path = path.to_string_lossy();
    let done = if is_show { crate::files::reveal(&path) } else { shell::execute(&path, None) };
    match done {
        Ok(()) => println!("{}", serde_json::json!({ "ok": true })),
        Err(error) => output::print_error(&error),
    }
}
