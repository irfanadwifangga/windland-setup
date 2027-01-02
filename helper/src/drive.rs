//! Files to somebody else through Google Drive, without a browser: copied into the drive that the
//! Google Drive app adds to Windows, which uploads them, and the link goes to the clipboard.
//!
//!   windland drive send <account|any> <files> <en|id>    see picked.rs for <files>
//!   windland drive share <id>      Google Drive's own window for who can open it
//!
//! One JSON line per change, for the card below the clock (zebar/src/toast/FileCard.tsx):
//!   { ok, state: "files", files: [{ name, size, kind }] }
//!   { ok, state: "starting" }                         the app was not running
//!   { ok, state: "choose", drives: [{ id, name }] }   more than one account; asks nothing more
//!   and then those of `windland put` (put.rs), which has Windows ask for the folder:
//!   { ok, state: "copying", part, account }           0 to 1
//!   { ok, state: "uploading", account }
//!   { ok, state: "done", id, name, url, copied, open, moved }
//!     copied: the link is on the clipboard (not when you copied something else meanwhile)
//!     open: whoever has the link can see it; null when nobody knows
//!     moved: the ones here are in the recycle bin now (put.rs)
//!   { ok, state: "open" }                             since then
//!
//! Who can open a link is up to the folder or to the file itself,
//! and only Google's own window changes that.

use std::ffi::OsStr;
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use crate::{browser, clipboard, lifetime, output, picked, put, results, sent};
use crate::share::names;
use app::Account;

mod app;

const CHUNK: usize = 1024 * 1024;
const TELL_EVERY: Duration = Duration::from_millis(200);
const LOOK_EVERY: Duration = Duration::from_millis(500);
/// How often, and how long, to look whether others can open it by now.
const ASK_EVERY: Duration = Duration::from_secs(4);
const ASK_FOR: Duration = Duration::from_secs(15 * 60);
const ANSWER_WITHIN: Duration = Duration::from_secs(10);

pub fn run(args: &[&str]) {
    match args {
        ["send", account, what @ .., lang] => {
            let sent = picked::paths(what).and_then(|paths| if paths.is_empty() { Err("drive-nothing".into()) } else { send(account, &paths, lang) });
            if let Err(error) = sent {
                output::print_error(&error);
            }
        }
        ["share", id] => share(id),
        _ => output::print_error("usage: windland drive send <account|any> <files> <en|id>|share <id>"),
    }
}

/// The accounts a file can go to, as far as anybody knows; null without the app.
pub fn accounts() -> Value {
    if app::program().is_none() { Value::Null } else { app::known().iter().map(|one| json!({ "id": one.id, "name": one.name })).collect() }
}

/// Where you start to look for a folder in a drive: where files go that go the same way as here, as
/// far as that is there ("Mixing\Ada" for "D:\Work\Mixing\Ada\Song"), or else at its top.
fn start(from: &Path, drive: &Path) -> PathBuf {
    let names: Vec<&OsStr> = from.components().filter_map(|part| if let Component::Normal(name) = part { Some(name) } else { None }).collect();
    let as_far = |way: &[&OsStr]| {
        way.iter().fold((drive.to_path_buf(), true), |(folder, is_there), name| {
            let next = folder.join(name);
            if is_there && next.is_dir() { (next, true) } else { (folder, false) }
        })
    };
    // Of several, the one that is there the furthest, and then the nearest.
    let ways = (0..names.len()).map(|first| as_far(&names[first..]).0);
    ways.max_by_key(|folder| folder.components().count()).unwrap_or_else(|| drive.to_path_buf())
}

fn say(line: Value) -> bool {
    lifetime::print_line(&line.to_string())
}

fn send(account: &str, paths: &[PathBuf], lang: &str) -> Result<(), String> {
    let is_over = lifetime::told_to_stop();
    say(json!({ "ok": true, "state": "files", "files": picked::described(paths) }));

    let accounts = app::ready(account, || _ = say(json!({ "ok": true, "state": "starting" })), &is_over)?;
    if accounts.is_empty() {
        return Err("drive-signed-out".into());
    }
    let Some(account) = accounts.iter().find(|one| accounts.len() == 1 || one.id == account) else {
        let drives: Vec<Value> = accounts.iter().map(|one| json!({ "id": one.id, "name": one.name })).collect();
        say(json!({ "ok": true, "state": "choose", "drives": drives }));
        return Ok(());
    };
    let from = paths.first().and_then(|path| path.parent()).unwrap_or(&account.folder);
    put::ask(paths, false, Some(&start(from, &account.folder)), lang, &is_over)
}

/// The account that this folder is in, if the app runs.
pub fn account_of(folder: &Path) -> Option<Account> {
    app::known().into_iter().find(|one| !one.folder.as_os_str().is_empty() && folder.starts_with(&one.folder))
}

/// Into this folder of the account, and the link to the clipboard. `leave`: takes the ones here
/// away once they are in the cloud, and says whether it did.
pub fn upload(
    paths: &[PathBuf],
    account: &Account,
    folder: &Path,
    lang: &str,
    is_over: &dyn Fn() -> bool,
    leave: impl FnOnce() -> bool,
) -> Result<(), String> {
    let clipboard = clipboard::changes();
    // One that is there already only needs its link.
    let is_there = matches!(paths, [only] if only.parent() == Some(folder));
    let target = if is_there { Some(paths[0].clone()) } else { put(paths, account, folder, lang, is_over)? };
    let Some(target) = target else { return Ok(()) };
    say(json!({ "ok": true, "state": "uploading", "account": account.name }));
    let Some(id) = uploaded(&target, is_over) else { return Ok(()) };
    let url = if target.is_dir() { format!("https://drive.google.com/drive/folders/{id}") } else { format!("https://drive.google.com/file/d/{id}/view") };
    let copied = clipboard::changes() == clipboard && clipboard::set_plain(&url);
    sent::add(&target, &url, &account.folder, &account.name);
    let open = is_open(&url);
    let (id, name, moved) = (results::add(&target), picked::name_of(&target), !is_there && leave());
    say(json!({ "ok": true, "state": "done", "id": id, "name": name, "url": url, "copied": copied, "open": open, "moved": moved }));

    let since = Instant::now();
    let mut asked = Instant::now();
    while open == Some(false) && !is_over() && since.elapsed() < ASK_FOR {
        std::thread::sleep(LOOK_EVERY);
        if asked.elapsed() >= ASK_EVERY {
            asked = Instant::now();
            if is_open(&url) == Some(true) {
                say(json!({ "ok": true, "state": "open" }));
                break;
            }
        }
    }
    Ok(())
}

/// Copies them into this folder of the account. One file keeps its name; several get a folder, so that
/// they have one link. None when it was told to stop, and then nothing is left behind.
fn put(paths: &[PathBuf], account: &Account, folder: &Path, lang: &str, is_over: &dyn Fn() -> bool) -> Result<Option<PathBuf>, String> {
    let failed = |error: io::Error| format!("Google Drive: {error}");
    let added: Vec<&Path> = folder.ancestors().take_while(|path| !path.exists()).collect();
    std::fs::create_dir_all(folder).map_err(failed)?;
    let target = names::free(folder, &name_for(paths, lang));
    let total: u64 = paths.iter().map(|path| size_of(path)).sum();
    let mut done = 0;
    let mut told = Instant::now() - TELL_EVERY;
    let mut moved = |bytes: u64| {
        done += bytes;
        if told.elapsed() >= TELL_EVERY {
            told = Instant::now();
            say(json!({ "ok": true, "state": "copying", "part": done as f64 / total.max(1) as f64, "account": account.name }));
        }
        !is_over()
    };
    moved(0);
    let copied = match paths {
        [only] => copy(only, &target, &mut moved),
        several => std::fs::create_dir(&target).and_then(|()| several.iter().try_for_each(|path| copy(path, &names::free(&target, &picked::name_of(path)), &mut moved))),
    };
    if let Err(error) = copied {
        let _ = if target.is_dir() { std::fs::remove_dir_all(&target) } else { std::fs::remove_file(&target) };
        let _ = added.iter().try_for_each(std::fs::remove_dir);
        return if error.kind() == io::ErrorKind::Interrupted { Ok(None) } else { Err(failed(error)) };
    }
    Ok(Some(target))
}

/// "mix.wav", or "mix (3 files)" for three.
fn name_for(paths: &[PathBuf], lang: &str) -> String {
    match paths {
        [only] => picked::name_of(only),
        several => {
            let stem = several[0].file_stem().unwrap_or_default().to_string_lossy();
            format!("{stem} ({} {})", several.len(), if lang == "id" { "file" } else { "files" })
        }
    }
}

fn size_of(path: &Path) -> u64 {
    if !path.is_dir() {
        return std::fs::metadata(path).map_or(0, |meta| meta.len());
    }
    std::fs::read_dir(path).map_or(0, |entries| entries.flatten().map(|entry| size_of(&entry.path())).sum())
}

/// `moved` hears of every piece, and ends it with false.
fn copy(from: &Path, to: &Path, moved: &mut dyn FnMut(u64) -> bool) -> io::Result<()> {
    if from.is_dir() {
        std::fs::create_dir(to)?;
        return std::fs::read_dir(from)?.try_for_each(|entry| {
            let entry = entry?;
            copy(&entry.path(), &to.join(entry.file_name()), moved)
        });
    }
    let (mut source, mut target) = (std::fs::File::open(from)?, std::fs::File::create_new(to)?);
    let mut piece = vec![0; CHUNK];
    loop {
        let length = source.read(&mut piece)?;
        if length == 0 {
            break;
        }
        target.write_all(&piece[..length])?;
        if !moved(length as u64) {
            return Err(io::ErrorKind::Interrupted.into());
        }
    }
    let _ = source.metadata().and_then(|meta| meta.modified()).and_then(|time| target.set_modified(time));
    target.flush()
}

/// Waits until all of it is in the cloud, and gives its id there. None when told to stop.
fn uploaded(target: &Path, is_over: &dyn Fn() -> bool) -> Option<String> {
    let mut waiting = vec![target.to_path_buf()];
    while !waiting.is_empty() {
        if is_over() {
            return None;
        }
        waiting = waiting
            .into_iter()
            .flat_map(|path| match app::cloud_id(&path) {
                None => vec![path],
                Some(_) if path.is_dir() => std::fs::read_dir(&path).map(|entries| entries.flatten().map(|entry| entry.path()).collect()).unwrap_or_default(),
                Some(_) => Vec::new(),
            })
            .collect();
        if !waiting.is_empty() {
            std::thread::sleep(LOOK_EVERY);
        }
    }
    app::cloud_id(target)
}

/// Asks like somebody who is not signed in. Google sends them to its sign-in page otherwise.
fn is_open(url: &str) -> Option<bool> {
    let agent: ureq::Agent =
        ureq::Agent::config_builder().timeout_global(Some(ANSWER_WITHIN)).max_redirects(0).max_redirects_will_error(false).http_status_as_error(false).build().into();
    match agent.get(url).call().ok()?.status().as_u16() {
        200 => Some(true),
        300..=499 => Some(false),
        _ => None,
    }
}

fn share(id: &str) {
    let Some(path) = results::find(id) else { return output::print_error("that file is no longer there") };
    let done = app::open_sharing(&path).or_else(|error| {
        crate::log::error(&error);
        let id = app::cloud_id(&path).ok_or("it is not in Google Drive yet")?;
        browser::open(&format!("https://drive.google.com/open?id={id}")).map(|_| ())
    });
    match done {
        Ok(()) => println!("{}", json!({ "ok": true })),
        Err(error) => output::print_error(&error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("windland-drive-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&folder);
        std::fs::create_dir_all(&folder).unwrap();
        folder
    }

    #[test]
    fn one_file_keeps_its_name_and_several_get_a_folder() {
        let one = [PathBuf::from("mix.wav")];
        let three = ["mix v2.wav", "vocal.wav", "cover.png"].map(PathBuf::from);
        assert_eq!(name_for(&one, "id"), "mix.wav");
        assert_eq!(name_for(&three, "id"), "mix v2 (3 file)");
        assert_eq!(name_for(&three, "en"), "mix v2 (3 files)");
    }

    #[test]
    fn starts_where_the_files_are_here() {
        let root = folder("start");
        std::fs::create_dir_all(root.join(r"Mixing\Ada")).unwrap();
        std::fs::create_dir(root.join("Covers")).unwrap();
        let at = |from: &str| start(Path::new(from), &root);
        assert_eq!(at(r"F:\Work\Mixing\Ada\Song"), root.join(r"Mixing\Ada"));
        // Both are there, and the second one further.
        assert_eq!(at(r"D:\Covers\Mixing\Ada"), root.join(r"Mixing\Ada"));
        assert_eq!(at(r"D:\Mixing\Covers"), root.join("Covers"));
        assert_eq!(at(r"C:\Downloads"), root);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn goes_over_whole_and_replaces_nothing() {
        let root = folder("put");
        std::fs::write(root.join("mix.wav"), vec![7u8; CHUNK + 5]).unwrap();
        std::fs::create_dir(root.join("stems")).unwrap();
        std::fs::write(root.join(r"stems\bass.wav"), b"bass").unwrap();
        let account = Account { id: "0A".into(), name: "me".into(), folder: root.join("drive") };
        let to = account.folder.join("Windland");
        let first = put(&[root.join("mix.wav")], &account, &to, "en", &|| false).unwrap().unwrap();
        let second = put(&[root.join("mix.wav")], &account, &to, "en", &|| false).unwrap().unwrap();
        assert!(first.ends_with(r"Windland\mix.wav") && second.ends_with(r"Windland\mix (2).wav"), "{first:?} {second:?}");
        assert_eq!(std::fs::read(&first).unwrap().len(), CHUNK + 5);
        let both = put(&[root.join("mix.wav"), root.join("stems")], &account, &to, "id", &|| false).unwrap().unwrap();
        assert_eq!(std::fs::read(both.join(r"stems\bass.wav")).unwrap(), b"bass");
        assert!(both.ends_with("mix (2 file)") && both.join("mix.wav").is_file());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn leaves_nothing_behind_when_told_to_stop() {
        let root = folder("stop");
        std::fs::write(root.join("mix.wav"), vec![7u8; 3 * CHUNK]).unwrap();
        let account = Account { id: "0A".into(), name: "me".into(), folder: root.join("drive") };
        let to = account.folder.join("Windland");
        let asked = std::cell::Cell::new(0);
        let stop_after_two = || {
            asked.set(asked.get() + 1);
            asked.get() > 2
        };
        assert_eq!(put(&[root.join("mix.wav")], &account, &to, "en", &stop_after_two), Ok(None));
        assert!(!account.folder.exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    /// The app keeps the id in a stream of the file; "local-..." until it is uploaded.
    #[test]
    fn waits_for_everything_in_a_folder() {
        let root = folder("upload");
        let file = root.join("mix.wav");
        std::fs::write(&file, b"mix").unwrap();
        let give = |path: &Path, id: &str| std::fs::write(format!("{}:user.drive.id", path.display()), id).unwrap();
        give(&root, "folder-id");
        give(&file, "local-123");
        assert_eq!(app::cloud_id(&file), None);
        let asked = std::cell::Cell::new(0);
        let done = uploaded(&root, &|| {
            asked.set(asked.get() + 1);
            if asked.get() == 3 {
                give(&file, "file-id\0");
            }
            false
        });
        assert_eq!(done.as_deref(), Some("folder-id"));
        assert!(asked.get() >= 3);
        assert_eq!(app::cloud_id(&file).as_deref(), Some("file-id"));
        assert_eq!(uploaded(&root, &|| true), None);
        std::fs::remove_dir_all(root).unwrap();
    }
}
