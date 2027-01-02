//! Files into a folder that you choose, on this PC or in Google Drive.
//!
//!   windland put copy|move <files> <en|id>    see picked.rs for <files>
//!
//! Windows asks for the folder, and also copies or moves them: with a window of its own when that
//! takes long, and never over a file that is there. In Google Drive they are uploaded and get a
//! link instead (drive.rs). Moved ones go to the recycle bin here, once they are in the cloud.
//!
//! One JSON line per change, for the card below the clock (zebar/src/toast/FileCard.tsx):
//!   { ok, state: "files", files: [{ name, size, kind }] }
//!   { ok, state: "picking" }
//!   { ok, state: "cancelled" }                no folder was chosen, or you stopped Windows
//!   { ok, state: "putting" }
//!   { ok, state: "put", id, folder, moved }   id: for `windland result show`
//! and in Google Drive those of `windland drive send` from "copying" on.

use std::path::{Path, PathBuf};

use serde_json::{Value, json};

use crate::{drive, lifetime, log, output, picked, results};

mod system;

pub fn run(args: &[&str]) {
    let done = match args {
        [how @ ("copy" | "move"), what @ .., lang] => picked::paths(what).and_then(|paths| {
            let is_over = lifetime::told_to_stop();
            say(json!({ "ok": true, "state": "files", "files": picked::described(&paths) }));
            ask(&paths, *how == "move", None, lang, &is_over)
        }),
        _ => Err("usage: windland put copy|move <files> <en|id>".into()),
    };
    if let Err(error) = done {
        output::print_error(&error);
    }
}

fn say(line: Value) {
    lifetime::print_line(&line.to_string());
}

/// Asks for the folder, and puts them there. `start`: where Windows' window opens; otherwise where
/// you were the last time.
pub fn ask(paths: &[PathBuf], is_move: bool, start: Option<&Path>, lang: &str, is_over: &dyn Fn() -> bool) -> Result<(), String> {
    let first = paths.first().ok_or("drive-nothing")?;
    let failed = |error: windows::core::Error| format!("Windows: {error}");
    let (title, button) = match (is_move, lang) {
        (false, "id") => ("Salin ke folder mana?", "Salin ke sini"),
        (true, "id") => ("Pindahin ke folder mana?", "Pindahin ke sini"),
        (false, _) => ("Copy to which folder?", "Copy here"),
        (true, _) => ("Move to which folder?", "Move here"),
    };
    say(json!({ "ok": true, "state": "picking" }));
    let folder = system::ask_folder(title, button, start, first.parent().unwrap_or(first)).map_err(failed)?;
    let Some(folder) = folder.filter(|_| !is_over()) else {
        say(json!({ "ok": true, "state": "cancelled" }));
        return Ok(());
    };
    if let Some(account) = drive::account_of(&folder) {
        let leave = || is_move && system::recycle(paths).unwrap_or_else(|error| {
            log::error(&failed(error));
            false
        });
        return drive::upload(paths, &account, &folder, lang, is_over, leave);
    }
    say(json!({ "ok": true, "state": "putting" }));
    let line = match system::put(paths, &folder, is_move).map_err(failed)? {
        Some(there) => {
            let name = folder.file_name().map_or_else(|| folder.display().to_string(), |name| name.to_string_lossy().into_owned());
            json!({ "ok": true, "state": "put", "id": results::add(&there), "folder": name, "moved": is_move })
        }
        None => json!({ "ok": true, "state": "cancelled" }),
    };
    say(line);
    Ok(())
}
