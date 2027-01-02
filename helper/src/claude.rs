//! Toasts for Claude Code: it stands still until you answer, or (in a terminal) it finished.
//! Also which sessions there are, and how much of your plan is used up.
//!
//!   windland claude hook           run by Claude Code's hooks, with the event as JSON on stdin.
//!                                  Prints nothing: Claude Code would read it as an answer.
//!   windland claude watch          see claude/sessions.rs, for `show <pid>` too
//!   windland claude usage [now]    see claude/usage.rs
//!
//! The hooks go in ~/.claude/settings.json (see helper/README.md). No toast while the window the
//! session runs in has the focus: you are looking at it. The Claude desktop app sends a Windows
//! notification of its own when a session finishes, and the toasts show those already, so from
//! there only "waiting" is added.

use std::collections::HashMap;

use serde::Deserialize;

use crate::glazewm::Node;
use crate::notifications::{self, ClaudeItem};
use crate::{log, output};

mod cli;
mod limits;
mod sessions;
mod usage;

/// The notification types that mean "Claude needs you"; the others are only news.
const WAITING: [&str; 4] = ["permission_prompt", "elicitation_dialog", "elicitation_url_dialog", "agent_needs_input"];
/// Claude's closing message in the toast is cut to this many characters.
const MAX_BODY: usize = 160;

#[derive(Deserialize, Default)]
#[serde(default)]
struct Event {
    hook_event_name: String,
    notification_type: String,
    session_id: String,
    cwd: String,
    last_assistant_message: Option<String>,
}

/// Where the session runs.
#[derive(Default)]
struct Host {
    /// Its window has the focus.
    focused: bool,
    /// App id of the Claude desktop app, when the session runs in there.
    desktop: Option<String>,
}

#[derive(Debug, PartialEq)]
enum Action {
    Show { state: &'static str, body: String },
    /// The session moved on: an older "waiting" is no longer true.
    Forget,
    Nothing,
}

pub fn run(args: &[&str]) {
    match args {
        ["hook"] => hook(),
        ["watch"] => sessions::watch(),
        ["show", pid] => match pid.parse().map_err(|_| "not a process id".to_string()).and_then(system::show) {
            Ok(()) => println!("{}", serde_json::json!({ "ok": true })),
            Err(error) => output::print_error(&error),
        },
        ["usage", rest @ ..] => usage::run(rest),
        _ => output::print_error("unknown action"),
    }
}

/// Goes wrong quietly (only in `windland log`): it must never get in Claude Code's way.
fn hook() {
    let event: Event = match serde_json::from_reader(std::io::stdin().lock()) {
        Ok(event) => event,
        Err(error) => return log::error(&format!("not a hook event: {error}")),
    };
    let host = system::host();
    let result = match action(&event, &host) {
        Action::Show { state, body } => notifications::add_claude(ClaudeItem {
            state,
            project: project(&event.cwd).into(),
            session: event.session_id,
            body,
            app_id: host.desktop,
        }),
        Action::Forget => notifications::forget_claude(&event.session_id),
        Action::Nothing => Ok(()),
    };
    if let Err(error) = result {
        log::error(&error.to_string());
    }
}

fn action(event: &Event, host: &Host) -> Action {
    match event.hook_event_name.as_str() {
        "Notification" if WAITING.contains(&event.notification_type.as_str()) && !host.focused => {
            Action::Show { state: "waiting", body: String::new() }
        }
        "Stop" if host.focused || host.desktop.is_some() => Action::Forget,
        "Stop" => Action::Show { state: "done", body: first_line(event.last_assistant_message.as_deref().unwrap_or_default()) },
        _ => Action::Nothing,
    }
}

/// "D:\Project\web\portfolio-site" -> "portfolio-site". A worktree that Claude Code made for a session
/// is inside the project, and named after the session.
fn project(cwd: &str) -> &str {
    let inside = [r"\.claude\worktrees\", "/.claude/worktrees/"];
    folder_name(inside.iter().find_map(|inside| cwd.split_once(inside)).map_or(cwd, |(project, _)| project))
}

fn folder_name(path: &str) -> &str {
    path.rsplit(['\\', '/']).find(|part| !part.is_empty()).unwrap_or_default()
}

/// The first line of Claude's closing message, without Markdown marks.
fn first_line(message: &str) -> String {
    let plain = |line: &str| line.trim_start_matches(['#', '>', '-', '*', ' ']).replace("**", "").replace('`', "").trim().to_string();
    let line = message.lines().map(plain).find(|line| !line.is_empty()).unwrap_or_default();
    if line.chars().count() <= MAX_BODY {
        return line;
    }
    format!("{}…", line.chars().take(MAX_BODY - 1).collect::<String>())
}

/// The processes above `pid`, nearest first.
fn ancestors(pid: u32, parents: &HashMap<u32, u32>) -> Vec<u32> {
    let mut chain = vec![pid];
    while let Some(&parent) = parents.get(&chain[chain.len() - 1]) {
        if chain.contains(&parent) {
            break; // a reused process id
        }
        chain.push(parent);
    }
    chain.split_off(1)
}

/// The window of the first process in `line` that has one. `windows`: each with its process, the front
/// one first. Only those that GlazeWM has (`nodes`): further up the line is Explorer, and the desktop
/// itself is a window of that.
fn window_of<'a>(line: &[u32], windows: &[(isize, u32)], nodes: &'a [Node]) -> Option<&'a Node> {
    line.iter().find_map(|pid| {
        let mut own = windows.iter().filter(|(_, owner)| owner == pid);
        own.find_map(|(window, _)| nodes.iter().find(|node| node.handle == *window))
    })
}

/// Windows calls: which window this process came from.
mod system {
    use windows_sys::Win32::Foundation::{CloseHandle, ERROR_SUCCESS};
    use windows_sys::Win32::Storage::Packaging::Appx::GetApplicationUserModelId;
    use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};

    use super::{Host, ancestors, window_of};
    use crate::glazewm::{self, Client, Node};
    use crate::{game, running, shell, terminal};

    /// Start of the Claude desktop app's app id (the rest depends on who signed the package).
    const DESKTOP: &str = "Claude_";

    /// Claude Code starts us, and was itself started by a shell in a terminal, by an editor or by
    /// the desktop app: the first one up the line that shows a window is the one you look at.
    pub fn host() -> Host {
        let above = ancestors(std::process::id(), &game::system::parents());
        let windowed = running::windowed_pids();
        let window = above.iter().find(|pid| windowed.contains(pid));
        Host {
            focused: window.is_some_and(|&pid| pid == terminal::foreground_pid()),
            desktop: above.iter().filter_map(|&pid| app_id(pid)).find(|id| id.starts_with(DESKTOP)),
        }
    }

    /// Brings the window to the front that the session with this process runs in.
    pub fn show(pid: u32) -> Result<(), String> {
        let mut line = ancestors(pid, &game::system::parents());
        line.insert(0, pid);
        if focus(&line).map_err(|error| error.to_string())? {
            return Ok(());
        }
        // The desktop app goes on when its window is closed. Started once more, it opens it again.
        let desktop = line.iter().filter_map(|&pid| app_id(pid)).find(|id| id.starts_with(DESKTOP)).ok_or("it has no window")?;
        shell::execute("explorer.exe", Some(&format!(r"shell:AppsFolder\{desktop}")))
    }

    fn focus(line: &[u32]) -> Result<bool, glazewm::Error> {
        #[derive(serde::Deserialize)]
        struct Windows {
            windows: Vec<Node>,
        }
        let mut client = Client::connect()?;
        let nodes = client.query::<Windows>("windows")?.windows;
        let Some(node) = window_of(line, &running::windows(), &nodes) else { return Ok(false) };
        // It focuses a minimized window without showing it.
        if node.state() == "minimized" {
            client.command(&node.id, "toggle-minimized")?;
        }
        client.run(&format!("focus --container-id {}", node.id))?;
        Ok(true)
    }

    /// App id of a process that belongs to a packaged (Store or MSIX) app.
    fn app_id(pid: u32) -> Option<String> {
        let mut buffer = [0u16; 256]; // Windows allows 130
        let mut length = buffer.len() as u32;
        // SAFETY: the handle is checked, used once and closed; the buffer outlives the call.
        unsafe {
            let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if process.is_null() {
                return None;
            }
            let status = GetApplicationUserModelId(process, &mut length, buffer.as_mut_ptr());
            CloseHandle(process);
            // `length` counts the zero at the end.
            (status == ERROR_SUCCESS).then(|| String::from_utf16_lossy(&buffer[..(length as usize).saturating_sub(1)]))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// As in the hooks reference (code.claude.com/docs/en/hooks).
    fn waiting(kind: &str) -> Event {
        let json = format!(
            r#"{{"session_id":"abc123","transcript_path":"C:\\x.jsonl","cwd":"D:\\Project\\web\\portfolio-site",
                "hook_event_name":"Notification","message":"Claude needs your permission","notification_type":"{kind}"}}"#
        );
        serde_json::from_str(&json).unwrap()
    }

    fn stop(message: &str) -> Event {
        let json = serde_json::json!({
            "session_id": "abc123", "cwd": r"D:\Project\web\portfolio-site", "permission_mode": "default",
            "hook_event_name": "Stop", "stop_hook_active": false, "last_assistant_message": message,
            "background_tasks": [], "session_crons": []
        });
        serde_json::from_value(json).unwrap()
    }

    fn desktop(focused: bool) -> Host {
        Host { focused, desktop: Some("Claude_pzs8sxrjxfjjc!Claude".into()) }
    }

    #[test]
    fn waiting_shows_unless_you_are_looking_at_it() {
        let shown = Action::Show { state: "waiting", body: String::new() };
        assert_eq!(action(&waiting("permission_prompt"), &Host::default()), shown);
        assert_eq!(action(&waiting("permission_prompt"), &desktop(false)), shown);
        assert_eq!(action(&waiting("permission_prompt"), &desktop(true)), Action::Nothing);
        assert_eq!(action(&waiting("elicitation_dialog"), &Host::default()), shown);
    }

    #[test]
    fn other_news_shows_nothing() {
        for kind in ["idle_prompt", "auth_success", "agent_completed", ""] {
            assert_eq!(action(&waiting(kind), &Host::default()), Action::Nothing, "{kind}");
        }
        assert_eq!(action(&Event::default(), &Host::default()), Action::Nothing);
    }

    #[test]
    fn finished_shows_for_terminals_only() {
        let event = stop("## Done\n\nAdded the form.");
        assert_eq!(action(&event, &Host::default()), Action::Show { state: "done", body: "Done".into() });
        // The desktop app says so itself; a toast here would be the second one.
        assert_eq!(action(&event, &desktop(false)), Action::Forget);
        assert_eq!(action(&event, &Host { focused: true, desktop: None }), Action::Forget);
    }

    #[test]
    fn a_missing_closing_message_is_fine() {
        let event: Event = serde_json::from_str(r#"{"hook_event_name":"Stop","last_assistant_message":null}"#).unwrap();
        assert_eq!(action(&event, &Host::default()), Action::Show { state: "done", body: String::new() });
    }

    #[test]
    fn names_the_project_after_its_folder() {
        assert_eq!(project(r"D:\Project\web\portfolio-site"), "portfolio-site");
        assert_eq!(project(r"D:\Project\web\portfolio-site\"), "portfolio-site");
        assert_eq!(project("/home/me/app"), "app");
        assert_eq!(project(r"D:\Project\web\portfolio-site\.claude\worktrees\fix-login"), "portfolio-site");
        assert_eq!(project(r"D:\"), "D:");
        assert_eq!(project(""), "");
    }

    #[test]
    fn keeps_the_first_line_without_markdown() {
        assert_eq!(first_line("\n\n**Added** the `contact` form.\n\nDetails below."), "Added the contact form.");
        assert_eq!(first_line("### All tests pass"), "All tests pass");
        assert_eq!(first_line("- first point"), "first point");
        assert_eq!(first_line(""), "");
        let long = first_line(&"é".repeat(300));
        assert_eq!(long.chars().count(), MAX_BODY);
        assert!(long.ends_with('…'));
    }

    #[test]
    fn finds_the_window_that_a_session_runs_in() {
        let node = |handle: isize| Node { handle, ..Node::default() };
        // claude 5 <- pwsh 4 <- wezterm 3 (two windows) <- explorer 2 (a folder, and the desktop)
        let windows = [(31, 3), (21, 2), (32, 3), (20, 2)];
        let found = |line: &[u32], nodes: &[Node]| window_of(line, &windows, nodes).map(|node| node.handle);
        assert_eq!(found(&[5, 4, 3, 2], &[node(21), node(32), node(31)]), Some(31));
        // The desktop app with its window closed: nothing but the desktop is left.
        assert_eq!(found(&[5, 4, 2], &[node(31)]), None);
    }

    #[test]
    fn walks_up_to_the_first_process() {
        // windland <- claude <- pwsh <- wezterm-gui <- a process that is gone
        let parents = HashMap::from([(5, 4), (4, 3), (3, 2), (2, 1)]);
        assert_eq!(ancestors(5, &parents), [4, 3, 2, 1]);
        // A reused process id can make a circle.
        assert_eq!(ancestors(5, &HashMap::from([(5, 4), (4, 5)])), [4]);
        assert!(ancestors(9, &parents).is_empty());
    }
}
