//! Recent projects for the launcher: FL Studio projects (.flp) from FL Studio's own recent
//! list, and git repos under the project folders, newest first.
//!
//! `windland launcher recent`    -> { ok, projects: [{ id, kind, name, where, modified, editor }] }
//! `windland launcher open <id>` -> opens it: .flp with FL Studio, a repo in its editor.
//!
//! Zebar only ever sends an id back, never a path, so the launcher cannot open arbitrary files.

use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;

use crate::{output, settings, shell};

const MAX_FLP: usize = 15;
const MAX_REPOS: usize = 15;
/// How deep to look under a project folder (D:\Project\a\b\c\repo is depth 4).
const DEPTH: usize = 4;
/// Folders that never hold a repo of their own and can be huge.
const SKIP: [&str; 7] = ["node_modules", "target", ".git", "dist", "vendor", "build", ".venv"];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Flp,
    Repo,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Project {
    pub id: String,
    pub kind: Kind,
    pub name: String,
    /// The folder it is in, shortened, for the subtitle.
    #[serde(rename = "where")]
    pub place: String,
    /// Unix seconds: last save (.flp) or last git activity (repo).
    pub modified: i64,
    /// Program a repo opens in ("zed" or "code"); empty for .flp.
    pub editor: String,
    #[serde(skip)]
    pub path: PathBuf,
}

// ---------------------------------------------------------------------------------------------
// Pure parts (tested)

/// FL Studio's MRU list as stored: values "0".."49", "0" newest. Keeps the first of each
/// path (the list can hold one twice) and only .flp files.
pub fn dedupe_flp(paths: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    paths
        .into_iter()
        .filter(|path| path.to_lowercase().ends_with(".flp"))
        .filter(|path| seen.insert(path.to_lowercase()))
        .collect()
}

/// "D:\Project\side-project\windland-setup" -> "side-project": the parent folder's name,
/// or the drive for a file at the top of a drive. FL Studio keeps each song in a folder of
/// the same name ("WIP\Her\Her.flp"), so then it is the folder above ("WIP"): that is what
/// tells two songs with one name apart.
pub fn place(path: &Path) -> String {
    let mut parent = path.parent();
    let stem = path.file_stem().map(|stem| stem.to_string_lossy().to_lowercase());
    if let (Some(folder), Some(stem)) = (parent, stem)
        && folder.file_name().is_some_and(|name| name.to_string_lossy().to_lowercase() == stem)
    {
        parent = folder.parent().or(parent);
    }
    match parent {
        Some(parent) => parent
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| parent.to_string_lossy().trim_end_matches('\\').to_string()),
        None => String::new(),
    }
}

/// Which editor a repo opens in: the one whose settings folder it has, else the default.
pub fn editor_for(has_zed: bool, has_vscode: bool, default: &str) -> String {
    match (has_zed, has_vscode) {
        (true, _) => "zed".into(),
        (false, true) => "code".into(),
        _ => default.into(),
    }
}

/// Newest first; ties by name so the order is stable.
pub fn sort_newest(projects: &mut [Project]) {
    projects.sort_by(|a, b| b.modified.cmp(&a.modified).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
}

// ---------------------------------------------------------------------------------------------
// I/O

pub fn print() {
    let projects = list();
    println!("{}", serde_json::json!({ "ok": true, "projects": projects }));
}

/// Opens the project with this id. True when it started.
pub fn open(id: &str) -> bool {
    let Some(project) = list().into_iter().find(|project| project.id == id) else {
        output::print_error("unknown project");
        return false;
    };
    let started = match project.kind {
        // The shell picks the program for .flp: the FL Studio version that is installed.
        Kind::Flp => std::process::Command::new("explorer.exe").arg(&project.path).spawn().map(|_| ()),
        Kind::Repo => run_editor(&project.editor, &project.path),
    };
    match started {
        Ok(()) => {
            println!("{}", serde_json::json!({ "ok": true, "name": project.name }));
            true
        }
        Err(error) => {
            output::print_error(&error.to_string());
            false
        }
    }
}

pub fn list() -> Vec<Project> {
    let mut projects = flp_projects();
    projects.extend(repos());
    sort_newest(&mut projects);
    projects
}

fn modified(path: &Path) -> Option<i64> {
    let time = std::fs::metadata(path).ok()?.modified().ok()?;
    Some(time.duration_since(UNIX_EPOCH).ok()?.as_secs() as i64)
}

fn flp_projects() -> Vec<Project> {
    dedupe_flp(registry::fl_studio_mru())
        .into_iter()
        .map(PathBuf::from)
        .filter_map(|path| {
            let modified = modified(&path)?; // gone: moved or deleted
            Some(Project {
                id: crate::launcher::app_id(&path.to_string_lossy()),
                kind: Kind::Flp,
                name: path.file_stem()?.to_string_lossy().trim().to_string(),
                place: place(&path),
                modified,
                editor: String::new(),
                path,
            })
        })
        .take(MAX_FLP)
        .collect()
}

/// Project folders from settings, or the usual places when there are none.
pub fn roots() -> Vec<PathBuf> {
    let configured = settings::load().launcher.project_roots;
    if !configured.is_empty() {
        return configured.iter().map(|root| PathBuf::from(expand(root))).collect();
    }
    let home = std::env::var("USERPROFILE").unwrap_or_default();
    [
        format!(r"{home}\Projects"),
        format!(r"{home}\source\repos"),
        format!(r"{home}\Documents\GitHub"),
        r"C:\Project".into(),
        r"D:\Project".into(),
        r"D:\Projects".into(),
    ]
    .into_iter()
    .map(PathBuf::from)
    .collect()
}

/// %VAR% in a settings path.
fn expand(text: &str) -> String {
    let mut out = text.to_string();
    for (key, value) in std::env::vars() {
        out = out.replace(&format!("%{key}%"), &value);
    }
    out
}

/// Every git repo under the project folders.
pub fn repo_dirs() -> Vec<PathBuf> {
    let mut found = Vec::new();
    for root in roots() {
        walk(&root, 0, &mut found);
    }
    found
}

/// Unix seconds of the last git activity in a repo (commit, checkout, staging, fetch).
pub fn repo_activity(path: &Path) -> Option<i64> {
    let git = path.join(".git");
    ["logs\\HEAD", "index", "FETCH_HEAD"].iter().filter_map(|file| modified(&git.join(file))).max()
}

fn default_editor() -> String {
    settings::load().launcher.editor.unwrap_or_else(|| if on_path("zed.exe") { "zed".into() } else { "code".into() })
}

/// Opens a repo in the editor it uses (see editor_for).
pub fn open_in_editor(path: &Path) -> std::io::Result<()> {
    let editor = editor_for(path.join(".zed").is_dir(), path.join(".vscode").is_dir(), &default_editor());
    run_editor(&editor, path)
}

fn repos() -> Vec<Project> {
    let default_editor = default_editor();
    let mut projects: Vec<Project> = repo_dirs()
        .into_iter()
        .filter_map(|path| {
            let modified = repo_activity(&path)?;
            Some(Project {
                id: crate::launcher::app_id(&path.to_string_lossy()),
                kind: Kind::Repo,
                name: path.file_name()?.to_string_lossy().into_owned(),
                place: place(&path),
                modified,
                editor: editor_for(path.join(".zed").is_dir(), path.join(".vscode").is_dir(), &default_editor),
                path,
            })
        })
        .collect();
    sort_newest(&mut projects);
    projects.truncate(MAX_REPOS);
    projects
}

/// Folders with a .git folder; does not look inside a repo.
fn walk(dir: &Path, depth: usize, found: &mut Vec<PathBuf>) {
    if dir.join(".git").is_dir() {
        found.push(dir.to_path_buf());
        return;
    }
    if depth >= DEPTH {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with('.') || SKIP.contains(&name.as_ref()) {
            continue;
        }
        if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
            walk(&entry.path(), depth + 1, found);
        }
    }
}

fn on_path(exe: &str) -> bool {
    std::env::var_os("PATH").is_some_and(|path| std::env::split_paths(&path).any(|dir| dir.join(exe).is_file()))
}

/// Through the shell (see shell.rs): as our child process the editor would hold Zebar's port for as long
/// as it is open, and after a reload the new bar stays empty.
fn run_editor(editor: &str, path: &Path) -> std::io::Result<()> {
    // Both are command line tools that open the editor: zed.exe, and a .cmd file for VS Code.
    let program = match editor {
        "code" => "code.cmd".to_owned(),
        _ if Path::new(editor).extension().is_none() => format!("{editor}.exe"),
        _ => editor.to_owned(),
    };
    let program = shell::which(&program).ok_or_else(|| std::io::Error::other(format!("{program} is not on PATH")))?;
    shell::execute_hidden(&program.to_string_lossy(), Some(&format!("\"{}\"", path.display()))).map_err(std::io::Error::other)
}

mod registry {
    use windows_sys::Win32::System::Registry::{HKEY_CURRENT_USER, RRF_RT_REG_SZ, RegGetValueW};

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(Some(0)).collect()
    }

    fn string(key: &str, value: &str) -> Option<String> {
        let key = wide(key);
        let value = wide(value);
        let mut buffer = vec![0u16; 1024];
        let mut size = (buffer.len() * 2) as u32; // in bytes
        // SAFETY: buffer and size describe the same allocation; both names end in 0.
        let status = unsafe {
            RegGetValueW(HKEY_CURRENT_USER, key.as_ptr(), value.as_ptr(), RRF_RT_REG_SZ, std::ptr::null_mut(), buffer.as_mut_ptr().cast(), &mut size)
        };
        if status != 0 {
            return None;
        }
        let chars = (size as usize / 2).saturating_sub(1); // size includes the closing 0
        Some(String::from_utf16_lossy(&buffer[..chars]))
    }

    /// FL Studio's recent projects, newest first, from the newest FL Studio that has a list.
    /// Each version keeps its own key ("FL Studio 25\MRU"), so try new to old.
    pub fn fl_studio_mru() -> Vec<String> {
        for version in (20..=40).rev() {
            let key = format!(r"Software\Image-Line\FL Studio {version}\MRU");
            let list: Vec<String> = (0..50).map_while(|index| string(&key, &index.to_string())).collect();
            if !list.is_empty() {
                return list;
            }
        }
        Vec::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_first_of_each_flp() {
        let list = dedupe_flp([r"F:\a\Song.flp", r"F:\a\song.FLP", r"F:\a\notes.txt", r"F:\b\Other.flp"].map(String::from));
        assert_eq!(list, [r"F:\a\Song.flp", r"F:\b\Other.flp"]);
    }

    #[test]
    fn place_is_the_parent_folder() {
        assert_eq!(place(Path::new(r"D:\Project\side-project\windland-setup")), "side-project");
        assert_eq!(place(Path::new(r"F:\Song.flp")), "F:");
        assert_eq!(place(Path::new(r"F:\mix\Rama\Her\Her.flp")), "Rama");
        assert_eq!(place(Path::new(r"F:\WIP\Her (WIP)\Her.flp")), "Her (WIP)");
    }

    #[test]
    fn editor_follows_settings_folder() {
        assert_eq!(editor_for(true, true, "code"), "zed");
        assert_eq!(editor_for(false, true, "zed"), "code");
        assert_eq!(editor_for(false, false, "zed"), "zed");
    }

    /// Zebar starts the helper with its local server port open for inheritance. An editor that got hold of
    /// it kept the port after Zebar was restarted, and the new bar stayed empty.
    #[test]
    fn an_editor_does_not_keep_zebars_port() {
        use std::net::TcpListener;
        use std::os::windows::io::AsRawSocket;
        use std::time::{Duration, Instant};
        use windows_sys::Win32::Foundation::{HANDLE_FLAG_INHERIT, SetHandleInformation};

        let folder = std::env::temp_dir().join(format!("windland-editor-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let editor = folder.join("editor.cmd");
        std::fs::write(&editor, "@echo started> \"%~1\\started.txt\"\r\n@ping -n 9 127.0.0.1 >nul\r\n").unwrap();

        let port = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = port.local_addr().unwrap();
        // SAFETY: the socket is open; this only marks it as inheritable, as Zebar's is.
        unsafe { SetHandleInformation(port.as_raw_socket() as _, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT) };
        run_editor(&editor.to_string_lossy(), &folder).unwrap();
        drop(port); // Zebar is gone, the editor (about 8 seconds) is still running

        let until = |seconds, done: &dyn Fn() -> bool| {
            let end = Instant::now() + Duration::from_secs(seconds);
            while !done() && Instant::now() < end {
                std::thread::sleep(Duration::from_millis(50));
            }
            done()
        };
        assert!(until(4, &|| folder.join("started.txt").is_file()), "the editor did not start with the folder");
        // Short programs of other tests may hold the port for a moment, hence the wait.
        assert!(until(3, &|| TcpListener::bind(address).is_ok()), "the editor still holds {address}");
        let _ = std::fs::remove_dir_all(&folder);
    }

    #[test]
    fn newest_first_then_name() {
        let project = |name: &str, modified| Project {
            id: String::new(),
            kind: Kind::Repo,
            name: name.into(),
            place: String::new(),
            modified,
            editor: String::new(),
            path: PathBuf::new(),
        };
        let mut list = vec![project("b", 1), project("c", 5), project("a", 1)];
        sort_newest(&mut list);
        let names: Vec<_> = list.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(names, ["c", "a", "b"]);
    }
}
