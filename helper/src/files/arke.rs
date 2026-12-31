//! Asking Arke (the file manager) for files. It keeps a live index of every local drive, so a
//! search over all of them takes about 50 ms and never wakes a sleeping hard disk.
//!
//! Arke answers one line of JSON to `arke.exe --api` (docs/integration.md in its repo; `search`
//! came with 0.12). Everything Windland knows about Arke is in this file: with another index
//! behind the launcher, only this file changes.

use std::fmt;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::Deserialize;

use crate::shell;

/// The most Arke returns for one search. All of them, because the junk is taken out afterwards.
const LIMIT: usize = 1000;
/// A search that finds nothing, to see whether Arke answers.
const PROBE: &str = "ext:windland";
/// How long an Arke we start may take to load its index.
const START_TIMEOUT: Duration = Duration::from_secs(10);

/// Something Arke found.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Hit {
    pub path: String,
    pub is_dir: bool,
    /// Bytes; None for a folder, or when the index does not know it.
    pub size: Option<u64>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Error {
    /// There is no arke.exe on this PC.
    Missing,
    /// An Arke from before 0.12, which cannot search.
    TooOld,
    /// Not running, or its index is switched off or not built yet.
    NotReady,
    /// Anything else, in Arke's own words.
    Failed(String),
}

/// The first three are codes the launcher has its own text for (zebar/src/launcher/files.tsx).
impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Missing => f.write_str("arke-missing"),
            Error::TooOld => f.write_str("arke-too-old"),
            Error::NotReady => f.write_str("arke-not-ready"),
            Error::Failed(why) => write!(f, "Arke: {why}"),
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Pure parts (tested)

/// Arke's reply: the hits (none for a command that only does something), or its error.
fn parse(reply: &str) -> Result<Vec<Hit>, Error> {
    #[derive(Deserialize)]
    struct Reply {
        #[serde(default)]
        hits: Vec<Hit>,
        error: Option<Problem>,
    }
    #[derive(Deserialize)]
    struct Problem {
        code: String,
        message: String,
    }

    let reply: Reply = serde_json::from_str(reply.trim()).map_err(|error| Error::Failed(format!("unexpected answer ({error})")))?;
    match reply.error {
        None => Ok(reply.hits),
        Some(problem) => Err(match problem.code.as_str() {
            "unavailable" => Error::NotReady,
            "unknown_command" => Error::TooOld,
            _ => Error::Failed(problem.message),
        }),
    }
}

/// The request that shows an item selected in its folder, in a tab of its own.
fn reveal_request(path: &Path) -> serde_json::Value {
    match (path.parent(), path.file_name()) {
        (Some(folder), Some(name)) => {
            let (folder, name) = (folder.to_string_lossy(), name.to_string_lossy());
            serde_json::json!({ "v": 1, "cmd": "open", "path": folder, "select": [name], "new_tab": true })
        }
        _ => open_request(&path.to_string_lossy()),
    }
}

fn open_request(folder: &str) -> serde_json::Value {
    serde_json::json!({ "v": 1, "cmd": "open", "path": folder, "new_tab": true })
}

// ---------------------------------------------------------------------------------------------
// I/O

/// Names that match `query` (Arke's search syntax), best first, on every local drive.
pub fn search(query: &str) -> Result<Vec<Hit>, Error> {
    ask(&serde_json::json!({ "v": 1, "cmd": "search", "query": query, "limit": LIMIT }))
}

/// Opens a folder in a new tab, so the tab you were using stays as it is.
pub fn open(folder: &str) -> Result<(), Error> {
    let_arke_come_forward();
    ask(&open_request(folder)).map(|_| ())
}

/// Shows a file or folder selected in the folder it is in.
pub fn reveal(path: &str) -> Result<(), Error> {
    let_arke_come_forward();
    ask(&reveal_request(Path::new(path))).map(|_| ())
}

/// Whether Arke answers searches right now.
pub fn probe() -> Result<(), Error> {
    search(PROBE).map(|_| ())
}

/// Starts Arke without a window and waits until it answers. When it already runs, the second
/// one leaves by itself.
pub fn start() -> Result<(), Error> {
    let exe = exe().ok_or(Error::Missing)?;
    // Through the shell, so Arke does not hold on to Zebar's handles (see shell.rs).
    shell::execute(&exe.to_string_lossy(), Some("--background")).map_err(Error::Failed)?;
    let deadline = Instant::now() + START_TIMEOUT;
    loop {
        match probe() {
            Err(Error::NotReady) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(200)),
            answer => return answer,
        }
    }
}

/// One request through `arke.exe --api -`, which hands it to the Arke that is running.
fn ask(request: &serde_json::Value) -> Result<Vec<Hit>, Error> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let failed = |error: std::io::Error| Error::Failed(error.to_string());
    let mut arke = Command::new(exe().ok_or(Error::Missing)?)
        .args(["--api", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(failed)?;
    if let Some(mut input) = arke.stdin.take() {
        input.write_all(request.to_string().as_bytes()).map_err(failed)?;
    } // closed here: Arke reads until the end of its input
    let output = arke.wait_with_output().map_err(failed)?;
    parse(&String::from_utf8_lossy(&output.stdout))
}

/// arke.exe: Scoop's own copy (the one on PATH is a shim, a second process for every search),
/// then PATH, then where Arke's installer puts it.
fn exe() -> Option<PathBuf> {
    let dir = |name: &str| std::env::var_os(name).map(PathBuf::from);
    let scoop = dir("SCOOP").or_else(|| dir("USERPROFILE").map(|home| home.join("scoop")));
    let installers = [dir("LOCALAPPDATA").map(|dir| dir.join("Programs")), dir("ProgramFiles")];
    scoop
        .map(|dir| dir.join(r"apps\arke\current\arke.exe"))
        .filter(|exe| exe.is_file())
        .or_else(|| shell::which("arke.exe"))
        .or_else(|| installers.into_iter().flatten().map(|dir| dir.join(r"Arke\arke.exe")).find(|exe| exe.is_file()))
}

/// Windows lets a program come to the front only when the one in front allows it. The launcher
/// has the focus and started us, so we may pass that on to Arke.
fn let_arke_come_forward() {
    use windows_sys::Win32::UI::WindowsAndMessaging::{ASFW_ANY, AllowSetForegroundWindow};
    // SAFETY: a plain call without pointers. When it fails, Arke's taskbar button blinks instead.
    unsafe { AllowSetForegroundWindow(ASFW_ANY) };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_hits() {
        // A real answer, shortened. Unknown fields ("more") may come with later versions.
        let reply = r#"{"v":1,"hits":[{"path":"D:\\docs\\report.pdf","is_dir":false,"size":12345},{"path":"D:\\docs","is_dir":true,"size":null}],"more":true}"#;
        let hits = parse(reply).unwrap();
        assert_eq!(hits[0], Hit { path: r"D:\docs\report.pdf".into(), is_dir: false, size: Some(12345) });
        assert_eq!(hits[1], Hit { path: r"D:\docs".into(), is_dir: true, size: None });
    }

    #[test]
    fn a_done_command_has_no_hits() {
        assert_eq!(parse(r#"{"v":1,"ok":true}"#), Ok(vec![]));
    }

    #[test]
    fn tells_not_ready_from_too_old_from_other_errors() {
        let error = |code: &str| parse(&format!(r#"{{"v":1,"error":{{"code":"{code}","message":"why"}}}}"#)).unwrap_err();
        assert_eq!(error("unavailable"), Error::NotReady);
        assert_eq!(error("unknown_command"), Error::TooOld);
        assert_eq!(error("not_found"), Error::Failed("why".into()));
    }

    #[test]
    fn no_answer_is_an_error() {
        assert!(matches!(parse(""), Err(Error::Failed(_))));
    }

    #[test]
    fn reveals_an_item_in_the_folder_above_it() {
        let request = reveal_request(Path::new(r"D:\music\Her.flp"));
        assert_eq!(request["cmd"], "open");
        assert_eq!(request["path"], r"D:\music");
        assert_eq!(request["select"], serde_json::json!(["Her.flp"]));
        assert_eq!(request["new_tab"], true);
        // A drive has nothing above it: just open it.
        let drive = reveal_request(Path::new(r"D:\"));
        assert_eq!(drive["path"], r"D:\");
        assert_eq!(drive.get("select"), None);
    }
}
