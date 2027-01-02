//! Files and folders in the launcher: ".pdf report", "/music", or just a name.
//!
//!   windland launcher files <hex text>            { ok, files: [{ id, name, where, kind, size }] }
//!   windland launcher file open <hex text> <id>   opens a file with its program, a folder in Arke
//!   windland launcher file show <hex text> <id>   shows it selected in its folder, in Arke
//!   windland launcher file start                  starts Arke in the background, waits until it answers
//!
//! The names come from Arke's index (files/arke.rs); no file is read and no disk is searched.
//! Zebar only sends an id back, never a path: the helper asks again with the same text and finds
//! the id in the answer, so the launcher can only open what it has just listed.

mod arke;

use std::collections::HashSet;

use serde::Serialize;

use crate::launcher::app_id;
use crate::{downloads, notes, output};
use arke::Hit;

const MAX_FILES: usize = 30;
/// Longest place shown under a name, in characters: the launcher has room for one line.
const MAX_PLACE: usize = 64;
/// Folders at the top of a drive that belong to Windows and to installed programs.
const SYSTEM: [&str; 6] = ["windows", "windows.old", "program files", "program files (x86)", "programdata", "$recycle.bin"];
/// Packages and git's own files, wherever they are.
const PACKAGES: [&str; 5] = ["node_modules", ".git", ".venv", "site-packages", "__pycache__"];

pub fn print(hex: &str) {
    #[derive(Serialize)]
    struct Row<'a> {
        id: String,
        name: &'a str,
        #[serde(rename = "where")]
        place: String,
        kind: &'static str,
        size: Option<u64>,
    }

    let Some(text) = notes::decode(hex) else { return output::print_error("the text is not valid") };
    let hits = match find(&text) {
        Ok(hits) => hits,
        Err(error) => return output::print_error(&error.to_string()),
    };
    let home = std::env::var("USERPROFILE").unwrap_or_default();
    let files: Vec<Row> = hits
        .iter()
        .take(MAX_FILES)
        .map(|hit| {
            let name = hit.path.rsplit('\\').next().unwrap_or(&hit.path);
            let kind = if hit.is_dir { "folder" } else { downloads::kind_of(name) };
            Row { id: app_id(&hit.path), name, place: place(&hit.path, &home), kind, size: hit.size }
        })
        .collect();
    println!("{}", serde_json::json!({ "ok": true, "files": files }));
}

pub fn run(args: &[&str]) {
    let done = match args {
        ["start"] => arke::start().map_err(|error| error.to_string()),
        ["open", hex, id] => pick(hex, id).and_then(|hit| open(&hit)),
        ["show", hex, id] => pick(hex, id).and_then(|hit| arke::reveal(&hit.path).map_err(|error| error.to_string())),
        _ => Err("usage: windland launcher file open|show <hex text> <id>, or file start".into()),
    };
    match done {
        Ok(()) => println!("{}", serde_json::json!({ "ok": true })),
        Err(error) => output::print_error(&error),
    }
}

/// For `windland doctor`. File search is optional, so only an Arke that fails is a problem.
pub fn status() -> Result<String, String> {
    match arke::probe() {
        Ok(()) => Ok("Arke answers (in the launcher: .pdf report, /music, or a name)".into()),
        Err(arke::Error::Missing) => Ok("Arke is not installed (optional: the launcher finds files through it, https://arke.page)".into()),
        Err(arke::Error::NotReady) => Ok("Arke is not running; the launcher starts it when you look for a file".into()),
        Err(arke::Error::TooOld) => Err("this Arke cannot search; update it to 0.12 or newer".into()),
        Err(error) => Err(error.to_string()),
    }
}

fn find(text: &str) -> Result<Vec<Hit>, arke::Error> {
    let mut hits: Vec<Hit> = Vec::new();
    for search in searches(text) {
        let known: HashSet<String> = hits.iter().map(|hit| hit.path.clone()).collect();
        hits.extend(arke::search(&search)?.into_iter().filter(|hit| !known.contains(&hit.path)));
        if hits.len() >= MAX_FILES {
            break;
        }
    }
    Ok(useful(hits))
}

/// The file the launcher listed for this text, to send it to a phone (share.rs).
pub fn listed(hex: &str, id: &str) -> Result<std::path::PathBuf, String> {
    let hit = pick(hex, id)?;
    if hit.is_dir { Err("share-folder".into()) } else { Ok(hit.path.into()) }
}

/// All the files it listed for this text, with their ids (pictures.rs).
pub fn all_listed(hex: &str) -> Result<Vec<(String, std::path::PathBuf)>, String> {
    let text = notes::decode(hex).ok_or("the text is not valid")?;
    let hits = find(&text).map_err(|error| error.to_string())?;
    Ok(hits.into_iter().filter(|hit| !hit.is_dir).map(|hit| (app_id(&hit.path), hit.path.into())).collect())
}

/// The item the launcher listed for this text.
fn pick(hex: &str, id: &str) -> Result<Hit, String> {
    let text = notes::decode(hex).ok_or("the text is not valid")?;
    let hits = find(&text).map_err(|error| error.to_string())?;
    hits.into_iter().find(|hit| app_id(&hit.path) == id).ok_or_else(|| "that file is no longer there".into())
}

pub fn open_folder(path: &str) -> Result<(), String> {
    arke::open(path).or_else(|_| crate::shell::execute(path, None))
}

/// Shows it selected in its folder: in Arke, or in Explorer while there is none.
pub fn reveal(path: &str) -> Result<(), String> {
    arke::reveal(path).or_else(|_| crate::shell::execute("explorer.exe", Some(&format!("/select,\"{path}\""))))
}

fn open(hit: &Hit) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    if hit.is_dir {
        return arke::open(&hit.path).map_err(|error| error.to_string());
    }
    // Explorer picks the program like a double click does, and asks when there is none. Quoted
    // by hand: Rust only quotes a path with spaces, and explorer splits an unquoted one at commas.
    std::process::Command::new("explorer.exe")
        .raw_arg(format!("\"{}\"", hit.path))
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

// ---------------------------------------------------------------------------------------------
// Pure parts (tested)

/// What was typed, in Arke's search syntax; the second search only runs when the first one
/// finds little. Empty while there is nothing to look for yet.
///   ".pdf report"  files with that extension (without a word: newest first)
///   "/music"       folders only
///   "report"       files and folders
fn searches(text: &str) -> Vec<String> {
    // Arke wants a backslash for "a name in a folder" (mix\her).
    let words = |text: &str| text.split_whitespace().collect::<Vec<_>>().join(" ").replace('/', r"\");
    let text = text.trim();
    if let Some(name) = text.strip_prefix('/') {
        let name = words(name);
        return if name.is_empty() { Vec::new() } else { vec![format!("folder: {name}")] };
    }
    if let Some(rest) = text.strip_prefix('.') {
        let (extension, name) = rest.split_once(char::is_whitespace).unwrap_or((rest, ""));
        if extension.is_empty() {
            return Vec::new();
        }
        // ".env.local" and "./notes" are names.
        if !extension.contains(['.', '/', '\\']) {
            let name = words(name);
            return if name.is_empty() {
                vec![format!("ext:{extension}"), format!("file: .{extension}")]
            } else {
                vec![format!("ext:{extension} {name}")]
            };
        }
    }
    let name = words(text);
    if name.is_empty() { Vec::new() } else { vec![name] }
}

/// Inside a folder that programs fill, not you: Windows, installed programs, app data, packages
/// and build output. They crowd out everything else: 44 of the first 50 hits for "readme".
fn is_junk(path: &str) -> bool {
    let path = path.to_lowercase();
    let parts: Vec<&str> = path.split('\\').collect();
    // Without the item's own name: C:\Windows itself is a fine answer to "/windows".
    let folders = &parts[..parts.len() - 1];
    let system = folders.get(1).is_some_and(|top| SYSTEM.contains(top));
    // AppData, Scoop, and the folders tools make for themselves in your profile (.cargo, .bun).
    let profile = folders.get(1) == Some(&"users")
        && folders.get(3).is_some_and(|folder| folder.starts_with('.') || ["appdata", "scoop"].contains(folder));
    let packages = parts.iter().any(|part| PACKAGES.contains(part));
    // Cargo's target\debug and target\<triple>\release. "target" alone can be a folder of yours.
    let build = folders.iter().position(|folder| *folder == "target").is_some_and(|at| {
        folders[at + 1..].iter().take(2).any(|folder| ["debug", "release"].contains(folder))
    });
    system || profile || packages || build
}

/// The hits without the junk, unless junk is all there is.
fn useful(hits: Vec<Hit>) -> Vec<Hit> {
    let (junk, yours): (Vec<Hit>, Vec<Hit>) = hits.into_iter().partition(|hit| is_junk(&hit.path));
    if yours.is_empty() { junk } else { yours }
}

/// The folder an item is in, on one line: your profile folder is "~", and a long path loses its
/// middle ("F:\…\Rama\Her"), because the last folders say most.
fn place(path: &str, home: &str) -> String {
    let Some(end) = path.rfind('\\') else { return String::new() };
    let mut folder = path[..end].to_string();
    if folder.ends_with(':') {
        return folder + r"\"; // the top of a drive
    }
    if !home.is_empty()
        && folder.get(..home.len()).is_some_and(|start| start.to_lowercase() == home.to_lowercase())
        && (folder.len() == home.len() || folder[home.len()..].starts_with('\\'))
    {
        folder.replace_range(..home.len(), "~");
    }
    if folder.chars().count() <= MAX_PLACE {
        return folder;
    }
    let (start, rest) = folder.split_once('\\').unwrap_or((&folder, ""));
    let mut kept = String::new();
    for name in rest.rsplit('\\') {
        let longer = if kept.is_empty() { name.to_string() } else { format!(r"{name}\{kept}") };
        // 3: the "\…\" between the drive and the rest.
        if !kept.is_empty() && start.chars().count() + 3 + longer.chars().count() > MAX_PLACE {
            break;
        }
        kept = longer;
    }
    format!(r"{start}\…\{kept}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hit(path: &str) -> Hit {
        Hit { path: path.into(), is_dir: false, size: None }
    }

    #[test]
    fn an_extension_with_words_is_one_search() {
        assert_eq!(searches(".pdf invoice march"), ["ext:pdf invoice march"]);
        assert_eq!(searches("  .wav;mp3  vocal "), ["ext:wav;mp3 vocal"]);
    }

    #[test]
    fn a_lone_extension_also_looks_for_dotfiles() {
        // ".env" is a name, not an extension: Arke finds nothing for ext:gitignore.
        assert_eq!(searches(".env"), ["ext:env", "file: .env"]);
    }

    #[test]
    fn a_slash_means_folders() {
        assert_eq!(searches("/music"), ["folder: music"]);
        assert_eq!(searches("/ night drive"), ["folder: night drive"]);
    }

    #[test]
    fn a_name_is_searched_as_typed() {
        assert_eq!(searches("laporan 2026"), ["laporan 2026"]);
        // Arke wants a backslash for "a name in a folder".
        assert_eq!(searches("mix/her"), [r"mix\her"]);
    }

    #[test]
    fn nothing_typed_yet_searches_nothing() {
        for text in ["", "  ", ".", "/", " / "] {
            assert!(searches(text).is_empty(), "{text:?}");
        }
    }

    #[test]
    fn junk_is_what_programs_fill() {
        for path in [
            r"C:\Windows\System32\notepad.exe",
            r"C:\Program Files (x86)\Steam\readme.txt",
            r"C:\ProgramData\x\log.txt",
            r"D:\$RECYCLE.BIN\S-1-5\$R1.pdf",
            r"C:\Users\Some One\AppData\Local\nvim\readme.md",
            r"C:\Users\a\.cargo\registry\src\readme.md",
            r"D:\code\web\node_modules\react\README.md",
            r"D:\code\web\node_modules",
            r"D:\code\web\.git\config",
            r"D:\code\tool\target\debug\build\out.txt",
            r"D:\code\tool\target\x86_64-pc-windows-msvc\release\tool.exe",
        ] {
            assert!(is_junk(path), "{path}");
        }
    }

    #[test]
    fn your_own_folders_are_not_junk_for_their_name() {
        for path in [
            r"D:\docs\report.pdf",
            r"C:\Windows",
            r"C:\Users\a\AppData",
            r"D:\backup\Windows\drivers.zip",
            r"D:\sales\target\2026.xlsx",
            r"D:\code\web\.github\workflows\ci.yml",
            r"D:\code\web\.gitignore",
        ] {
            assert!(!is_junk(path), "{path}");
        }
    }

    #[test]
    fn junk_shows_only_when_nothing_else_matches() {
        let mixed = vec![hit(r"C:\Windows\a.txt"), hit(r"D:\docs\a.txt"), hit(r"D:\x\node_modules\a.txt")];
        assert_eq!(useful(mixed), [hit(r"D:\docs\a.txt")]);
        let only_junk = vec![hit(r"C:\Windows\hosts"), hit(r"C:\Windows\System32\hosts")];
        assert_eq!(useful(only_junk.clone()), only_junk);
    }

    #[test]
    fn place_is_the_folder_above() {
        let home = r"C:\Users\Some One";
        assert_eq!(place(r"D:\Project\windland\README.md", home), r"D:\Project\windland");
        assert_eq!(place(r"F:\song.flp", home), r"F:\");
        assert_eq!(place(r"C:\Users\Some One\Music\a.wav", home), r"~\Music");
        assert_eq!(place(r"c:\users\some one\notes.txt", home), "~");
        // Another profile that only starts the same.
        assert_eq!(place(r"C:\Users\Some One Else\a.txt", home), r"C:\Users\Some One Else");
    }

    #[test]
    fn a_long_place_loses_its_middle() {
        let path = r"F:\Mixing and mastering\Clients 2026\Rama\Album two\Her (final mix)\stems\vocal.wav";
        let short = place(path, "");
        assert_eq!(short, r"F:\…\Clients 2026\Rama\Album two\Her (final mix)\stems");
        assert!(short.chars().count() <= MAX_PLACE);
    }
}
