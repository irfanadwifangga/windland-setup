//! The shelf: files that you put down on the bar for a moment, and take out again somewhere else.
//!
//!   windland shelf list             { ok, files: [{ id, name, size, kind }] }, the newest first
//!   windland shelf add <files>      puts them on it (see picked.rs), and prints the list
//!   windland shelf remove <id>...   takes them off it, and prints the list
//!   windland shelf drag <id>...     they hang on the mouse until you let go: { ok, state: "carried" },
//!                                   and then "dropped" or "back"
//!
//! What a phone sends lands on it too (share.rs).
//!
//! Only where a file is gets remembered (shelf.json in the state folder). The file stays where it
//! was; one that is no longer there is not on the shelf either.

mod drag;

use std::fs::File;
use std::path::{Path, PathBuf};

use serde_json::{Value, json};

use crate::launcher::app_id;
use crate::{lifetime, log, output, picked, store};

const FILE: &str = "shelf.json";
/// More would no longer be a shelf. The oldest ones fall off.
const MAX: usize = 30;

pub fn run(args: &[&str]) {
    let done = match args {
        ["list"] => Ok(()),
        ["add", files @ ..] => picked::paths(files).and_then(|paths| change(|all| put_down(all, paths))),
        ["remove", which @ ..] if !which.is_empty() => change(|all| all.retain(|path| !is_one_of(which, path))),
        ["drag", which @ ..] if !which.is_empty() => return carry(which),
        _ => Err("usage: windland shelf list|add <files>|remove <id>...|drag <id>...".into()),
    };
    match done {
        Ok(()) => println!("{}", json!({ "ok": true, "files": files().iter().map(|path| about(path)).collect::<Vec<_>>() })),
        Err(error) => output::print_error(&error),
    }
}

/// Those that are still there, the newest first.
pub fn files() -> Vec<PathBuf> {
    let _turn = turn();
    store::read::<Vec<PathBuf>>(FILE).into_iter().filter(|path| path.exists()).collect()
}

/// One that has just come from the phone.
pub fn keep(path: &Path) {
    if let Err(error) = change(|all| put_down(all, vec![path.to_path_buf()])) {
        log::error(&format!("could not save {FILE}: {error}"));
    }
}

/// The phone may send a file while you take another one off: until this is dropped, they wait for
/// each other.
fn turn() -> Option<File> {
    let lock = File::create(store::path("shelf.lock")).ok()?;
    lock.lock().ok()?;
    Some(lock)
}

fn change(how: impl FnOnce(&mut Vec<PathBuf>)) -> Result<(), String> {
    let _turn = turn();
    let mut all = store::read(FILE);
    how(&mut all);
    store::write(FILE, &all).map_err(|error| error.to_string())
}

/// In front, in the order that they came in. Nothing lies there twice.
fn put_down(all: &mut Vec<PathBuf>, new: Vec<PathBuf>) {
    all.retain(|path| !new.contains(path));
    all.splice(0..0, new);
    all.truncate(MAX);
}

pub fn id_of(path: &Path) -> String {
    app_id(&path.to_string_lossy())
}

fn is_one_of(which: &[&str], path: &Path) -> bool {
    which.contains(&id_of(path).as_str())
}

fn about(path: &Path) -> Value {
    let mut about = picked::describe(path, &picked::name_of(path));
    about["id"] = id_of(path).into();
    about
}

fn carry(which: &[&str]) {
    let paths: Vec<PathBuf> = files().into_iter().filter(|path| is_one_of(which, path)).collect();
    if paths.is_empty() {
        return output::print_error("shelf-gone");
    }
    let say = |state: &str| lifetime::print_line(&json!({ "ok": true, "state": state }).to_string());
    if let Err(error) = drag::drag(&paths, || _ = say("carried"), |is_dropped| _ = say(if is_dropped { "dropped" } else { "back" })) {
        output::print_error(&format!("drag: {error}"));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paths(names: &[&str]) -> Vec<PathBuf> {
        names.iter().map(|name| PathBuf::from(format!(r"D:\Mixing\{name}"))).collect()
    }

    #[test]
    fn the_newest_lie_in_front_and_nothing_twice() {
        let mut all = paths(&["a.wav", "b.wav"]);
        put_down(&mut all, paths(&["c.wav", "b.wav"]));
        assert_eq!(all, paths(&["c.wav", "b.wav", "a.wav"]));
    }

    #[test]
    fn the_oldest_fall_off() {
        let mut all = paths(&["old.wav"]);
        let new: Vec<String> = (0..MAX).map(|n| format!("{n}.wav")).collect();
        put_down(&mut all, paths(&new.iter().map(String::as_str).collect::<Vec<_>>()));
        assert_eq!((all.len(), all.contains(&paths(&["old.wav"])[0])), (MAX, false));
    }

    #[test]
    fn finds_them_by_their_ids() {
        let [a, b] = &paths(&["a.wav", "b.wav"])[..] else { unreachable!() };
        assert!(is_one_of(&[&id_of(b), &id_of(a)], a));
        assert!(!is_one_of(&[&id_of(b)], a));
        // Explorer writes the same path in other letters now and then.
        assert!(is_one_of(&[&id_of(&PathBuf::from(r"d:\mixing\A.WAV"))], a));
    }
}
