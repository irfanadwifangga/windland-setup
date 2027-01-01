//! For the PowerShell profile in terminal/ (and any script): Windland toasts on request.
//!
//!   windland notify <title> [body]                        a toast now      { ok }
//!   windland terminal done <seconds> <exit code> <command>
//!       a toast that a long command finished, unless a terminal window has focus (you saw it
//!       finish anyway)                                                       { ok, shown }
//!
//! The toast goes through windland's own notification list (see notifications/inbox.rs), so
//! the toast widget shows it, quiet mode holds it, and Windows shows no second banner.

use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

use crate::{notifications, output};

/// Windows whose focus means "you are looking at the terminal".
const TERMINALS: [&str; 5] = ["wezterm-gui.exe", "windowsterminal.exe", "openconsole.exe", "conhost.exe", "alacritty.exe"];
/// The command line in the toast's title is cut to this many characters.
const MAX_TITLE: usize = 80;

pub fn notify(args: &[&str]) {
    match args {
        [title, body @ ..] if !title.trim().is_empty() => print_added(title, &body.join(" ")),
        _ => output::print_error("usage: windland notify <title> [body]"),
    }
}

pub fn run(args: &[&str]) {
    match args {
        ["done", seconds, code, command @ ..] => {
            let (Ok(seconds), Ok(code)) = (seconds.parse::<u64>(), code.parse::<i64>()) else {
                return output::print_error("usage: windland terminal done <seconds> <exit code> <command>");
            };
            if terminal_has_focus() {
                return println!("{}", serde_json::json!({ "ok": true, "shown": false }));
            }
            let (title, body) = done_text(&command.join(" "), seconds, code);
            print_added(&title, &body);
        }
        _ => output::print_error("unknown action"),
    }
}

fn print_added(title: &str, body: &str) {
    match notifications::notify(title, body) {
        Ok(()) => println!("{}", serde_json::json!({ "ok": true, "shown": true })),
        Err(error) => output::print_error(&error.to_string()),
    }
}

/// Title: the command (cut). Body: "✓ 1m 23s" or "✗ exit 2 · 1m 23s". No words to translate.
fn done_text(command: &str, seconds: u64, code: i64) -> (String, String) {
    let command = command.trim();
    let title = if command.chars().count() > MAX_TITLE {
        format!("{}…", command.chars().take(MAX_TITLE - 1).collect::<String>())
    } else {
        command.to_string()
    };
    let took = duration(seconds);
    let body = if code == 0 { format!("✓ {took}") } else { format!("✗ exit {code} · {took}") };
    (title, body)
}

/// 45 -> "45s", 83 -> "1m 23s", 3700 -> "1h 1m".
fn duration(seconds: u64) -> String {
    match seconds {
        0..60 => format!("{seconds}s"),
        60..3600 => format!("{}m {}s", seconds / 60, seconds % 60),
        _ => format!("{}h {}m", seconds / 3600, seconds % 3600 / 60),
    }
}

/// The process whose window has the focus; 0 when no window has it.
pub fn foreground_pid() -> u32 {
    // SAFETY: two plain Win32 calls; a null window gives pid 0, which matches nothing.
    unsafe {
        let mut pid = 0u32;
        GetWindowThreadProcessId(GetForegroundWindow(), &mut pid);
        pid
    }
}

fn terminal_has_focus() -> bool {
    let Some(path) = crate::volume::process_name(foreground_pid()) else { return false };
    let exe = path.rsplit('\\').next().unwrap_or(&path).to_ascii_lowercase();
    TERMINALS.contains(&exe.as_str())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_durations() {
        assert_eq!(duration(45), "45s");
        assert_eq!(duration(83), "1m 23s");
        assert_eq!(duration(3700), "1h 1m");
    }

    #[test]
    fn describes_the_finished_command() {
        assert_eq!(done_text("cargo build --release", 83, 0), ("cargo build --release".into(), "✓ 1m 23s".into()));
        assert_eq!(done_text("bun run build", 20, 1).1, "✗ exit 1 · 20s");
        let (title, _) = done_text(&"x".repeat(100), 20, 0);
        assert_eq!(title.chars().count(), MAX_TITLE);
        assert!(title.ends_with('…'));
    }
}
