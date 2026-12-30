//! Opening a web address in the browser you actually use.
//!
//!   windland browser <http(s) address>   { ok, browser }
//!
//! `explorer.exe <url>` follows Windows' https association. After a debloat removes Edge, that
//! association can still name Edge's ProgId (MSEdgeHTM) with nothing behind it, and Windows
//! then opens something else. So the browser is looked up here: the ProgId's own open command
//! when it still exists, else the first installed of Brave, Chrome, Firefox, Edge.
//!
//! The browser starts through ShellExecute, not as our child process: a child would inherit
//! Zebar's handles (W28) for as long as the browser stays open.

use crate::output;

/// Tried in this order when the default browser cannot be found (App Paths names).
const FALLBACKS: [&str; 4] = ["brave.exe", "chrome.exe", "firefox.exe", "msedge.exe"];

pub fn run(args: &[&str]) {
    match args {
        [url] if is_web(url) => match open(url) {
            Ok(browser) => println!("{}", serde_json::json!({ "ok": true, "browser": browser })),
            Err(error) => output::print_error(&error),
        },
        _ => output::print_error("usage: windland browser <http(s) address>"),
    }
}

pub fn is_web(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    (lower.starts_with("https://") || lower.starts_with("http://")) && !url.chars().any(|c| c.is_whitespace() || c == '"')
}

/// Opens `url`; the browser's exe path (or "default") when it started.
pub fn open(url: &str) -> Result<String, String> {
    if !is_web(url) {
        return Err("not a web address".into());
    }
    match find() {
        Some(exe) => shell::execute(&exe, Some(&format!("\"{url}\""))).map(|()| exe),
        None => shell::execute(url, None).map(|()| "default".into()),
    }
}

/// The exe from an open command: `"C:\...\brave.exe" --single-argument %1` -> `C:\...\brave.exe`.
pub fn exe_from_command(command: &str) -> Option<String> {
    let command = command.trim();
    let exe = if let Some(rest) = command.strip_prefix('"') {
        rest.split('"').next()?.to_string()
    } else {
        let end = command.to_ascii_lowercase().find(".exe")? + 4;
        command[..end].to_string()
    };
    (!exe.is_empty()).then_some(exe)
}

fn find() -> Option<String> {
    let existing = |path: String| std::path::Path::new(&path).is_file().then_some(path);
    let prog_id = registry::string(registry::Root::CurrentUser, r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice", "ProgId");
    let from_default = prog_id
        .and_then(|id| registry::string(registry::Root::Classes, &format!(r"{id}\shell\open\command"), ""))
        .and_then(|command| exe_from_command(&command))
        .and_then(existing);
    from_default.or_else(|| {
        FALLBACKS.iter().find_map(|name| {
            let key = format!(r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{name}");
            registry::string(registry::Root::LocalMachine, &key, "")
                .or_else(|| registry::string(registry::Root::CurrentUser, &key, ""))
                .and_then(existing)
        })
    })
}

mod registry {
    use windows_sys::Win32::System::Registry::{HKEY, HKEY_CLASSES_ROOT, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_REG_EXPAND_SZ, RRF_RT_REG_SZ, RegGetValueW};

    pub enum Root {
        CurrentUser,
        LocalMachine,
        Classes,
    }

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(Some(0)).collect()
    }

    /// A text value; "" as the value name reads the key's default value.
    pub fn string(root: Root, key: &str, value: &str) -> Option<String> {
        let root: HKEY = match root {
            Root::CurrentUser => HKEY_CURRENT_USER,
            Root::LocalMachine => HKEY_LOCAL_MACHINE,
            Root::Classes => HKEY_CLASSES_ROOT,
        };
        let key = wide(key);
        let value = wide(value);
        let mut buffer = vec![0u16; 2048];
        let mut size = (buffer.len() * 2) as u32;
        // SAFETY: buffer and size describe the same allocation; both names end in 0.
        let status = unsafe {
            RegGetValueW(
                root,
                key.as_ptr(),
                value.as_ptr(),
                RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ,
                std::ptr::null_mut(),
                buffer.as_mut_ptr().cast(),
                &mut size,
            )
        };
        if status != 0 {
            return None;
        }
        let chars = (size as usize / 2).saturating_sub(1);
        Some(String::from_utf16_lossy(&buffer[..chars]).trim_matches('"').to_string())
    }
}

mod shell {
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    use windows::core::PCWSTR;

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(Some(0)).collect()
    }

    pub fn execute(file: &str, parameters: Option<&str>) -> Result<(), String> {
        let verb = wide("open");
        let file = wide(file);
        let parameters = parameters.map(wide);
        // SAFETY: every string ends in 0 and lives until the call returns.
        let result = unsafe {
            ShellExecuteW(
                None,
                PCWSTR(verb.as_ptr()),
                PCWSTR(file.as_ptr()),
                parameters.as_ref().map_or(PCWSTR::null(), |p| PCWSTR(p.as_ptr())),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            )
        };
        // Above 32 means it started (Windows' old convention for this call).
        if result.0 as isize > 32 { Ok(()) } else { Err(format!("Windows could not open it (code {})", result.0 as isize)) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_exe_from_open_commands() {
        assert_eq!(
            exe_from_command(r#""C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe" --single-argument %1"#).as_deref(),
            Some(r"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe")
        );
        assert_eq!(exe_from_command(r"C:\Apps\Firefox\firefox.exe -osint -url %1").as_deref(), Some(r"C:\Apps\Firefox\firefox.exe"));
        assert_eq!(exe_from_command("rundll32 url.dll"), None);
    }

    #[test]
    fn only_web_addresses() {
        assert!(is_web("https://www.google.com/search?q=a%20b"));
        assert!(is_web("HTTP://example.com"));
        assert!(!is_web("file:///C:/Windows"));
        assert!(!is_web("https://a.com\" --flag"));
        assert!(!is_web("https://a.com b"));
    }
}
