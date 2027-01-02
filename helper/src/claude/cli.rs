//! Claude Code, asked as a program. Its login stays between it and Anthropic.

use std::io::Read;
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::mpsc::channel;
use std::time::Duration;

use crate::{shell, store};

/// The answer when there is no Claude Code on this PC.
pub const MISSING: &str = "claude-missing";
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Where it is asked: a folder of ours, so that no project adds its own settings.
pub fn folder() -> PathBuf {
    store::path("")
}

/// What `claude <args>` prints.
pub fn ask(args: &[&str], patience: Duration) -> Result<String, String> {
    let program = program().ok_or(MISSING)?;
    std::fs::create_dir_all(folder()).map_err(|error| error.to_string())?;
    let mut claude = Command::new(program)
        .args(args)
        .env_remove("CLAUDECODE")
        .current_dir(folder())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|error| format!("could not start claude: {error}"))?;
    let mut stdout = claude.stdout.take().ok_or("claude has no output")?;
    let (tell, answer) = channel();
    std::thread::spawn(move || {
        let mut text = String::new();
        let _ = stdout.read_to_string(&mut text);
        let _ = tell.send(text);
    });
    let text = answer.recv_timeout(patience);
    if text.is_err() {
        let _ = claude.kill();
    }
    let _ = claude.wait();
    text.map_err(|_| "claude took too long".into())
}

/// On PATH, or where its installer puts it: Zebar may have started before that was on PATH.
fn program() -> Option<PathBuf> {
    let installed = || PathBuf::from(std::env::var_os("USERPROFILE")?).join(r".local\bin\claude.exe").into();
    shell::which("claude.exe").or_else(installed).filter(|path: &PathBuf| path.is_file())
}
