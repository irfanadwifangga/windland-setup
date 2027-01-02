//! What went to Google Drive through Windland, so that you can copy a link again when somebody
//! asks for it.
//!
//!   windland launcher sent              { ok, files: [{ id, name, kind, place, account, at }] }, newest first
//!   windland launcher sent copy <id>    its link to the clipboard
//!   windland launcher sent show <id>    the file, selected in its folder
//!   windland launcher sent forget <id>  out of this list; the file stays where it is

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::launcher::app_id;
use crate::{clipboard, downloads, files, output, store};

const FILE: &str = "sent.json";
const MAX: usize = 200;

#[derive(Clone, Serialize, Deserialize)]
struct Sent {
    id: String,
    name: String,
    url: String,
    path: PathBuf,
    /// Its folders in the drive, from the top: "Mixing › Ada".
    place: String,
    account: String,
    /// Unix seconds.
    at: i64,
}

pub fn run(args: &[&str]) {
    let mut all: Vec<Sent> = store::read(FILE);
    let (action, id) = match args {
        [] => return println!("{}", json!({ "ok": true, "files": all.iter().rev().map(about).collect::<Vec<_>>() })),
        [action, id] => (*action, *id),
        _ => return output::print_error("usage: windland launcher sent [copy|show|forget <id>]"),
    };
    let Some(at) = all.iter().position(|one| one.id == id) else { return output::print_error("that file is not in the list") };
    let done = match action {
        "copy" => clipboard::set_plain(&all[at].url).then_some(()).ok_or("the clipboard is in use".to_string()),
        "show" if all[at].path.exists() => files::reveal(&all[at].path.to_string_lossy()),
        "show" => Err("sent-gone".into()),
        "forget" => {
            all.remove(at);
            store::write(FILE, &all).map_err(|error| error.to_string())
        }
        _ => Err("unknown action".into()),
    };
    match done {
        Ok(()) => println!("{}", json!({ "ok": true })),
        Err(error) => output::print_error(&error),
    }
}

fn about(one: &Sent) -> Value {
    let kind = if Path::new(&one.name).extension().is_none() { "folder" } else { downloads::kind_of(&one.name) };
    json!({ "id": one.id, "name": one.name, "kind": kind, "place": one.place, "account": one.account, "at": one.at })
}

/// Remembers a file that is in the cloud now. `drive`: the top of the account that it is in.
pub fn add(path: &Path, url: &str, drive: &Path, account: &str) {
    let mut all: Vec<Sent> = store::read(FILE);
    let place: Vec<_> = folders_of(path, drive).iter().map(|name| name.to_string_lossy().into_owned()).collect();
    let sent = Sent {
        id: app_id(url),
        name: crate::picked::name_of(path),
        url: url.into(),
        path: path.into(),
        place: place.join(" › "),
        account: account.into(),
        at: chrono::Utc::now().timestamp(),
    };
    remember(&mut all, sent);
    let _ = store::write(FILE, &all);
}

fn folders_of(path: &Path, drive: &Path) -> PathBuf {
    path.parent().and_then(|folder| folder.strip_prefix(drive).ok()).unwrap_or(Path::new("")).into()
}

/// The newest is last, and nothing is in it twice.
fn remember(all: &mut Vec<Sent>, sent: Sent) {
    all.retain(|other| other.id != sent.id);
    all.push(sent);
    all.drain(..all.len().saturating_sub(MAX));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sent(n: usize) -> Sent {
        Sent { id: n.to_string(), name: format!("mix {n}.wav"), url: String::new(), path: PathBuf::new(), place: String::new(), account: String::new(), at: n as i64 }
    }

    #[test]
    fn sent_again_moves_to_the_end_and_old_ones_go() {
        let mut all = Vec::new();
        (0..MAX + 3).for_each(|n| remember(&mut all, sent(n)));
        remember(&mut all, sent(10));
        assert_eq!(all.len(), MAX);
        assert_eq!((all[0].at, all.last().unwrap().at), (3, 10));
        assert_eq!(all.iter().filter(|one| one.id == "10").count(), 1);
    }

    #[test]
    fn knows_the_folders_in_the_drive() {
        let drive = Path::new(r"H:\My Drive");
        assert_eq!(folders_of(Path::new(r"H:\My Drive\Mixing\Ada\mix.wav"), drive), Path::new(r"Mixing\Ada"));
        assert_eq!(folders_of(Path::new(r"H:\My Drive\mix.wav"), drive), Path::new(""));
    }
}
