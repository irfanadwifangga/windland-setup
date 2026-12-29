//! Pure text work on a toast's XML payload and its sender id. No I/O, all tested.

use std::sync::LazyLock;

use regex::Regex;

// Compiled once, on first use (LazyLock), instead of on every call.
static TEXT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?is)<text\b[^>]*>(.*?)</text>").unwrap());
static TOAST_TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)<toast\b[^>]*>").unwrap());
static PROTOCOL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"(?i)activationType\s*=\s*"protocol""#).unwrap());
static LAUNCH: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"(?i)\blaunch\s*=\s*"([^"]*)""#).unwrap());
static CDATA: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)<!\[CDATA\[(.*?)\]\]>").unwrap());
static ENTITY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)&(#x?[0-9a-f]+|\w+);").unwrap());

/// The payload column holds UTF-8 bytes (sometimes stored as text).
pub fn xml_from_bytes(bytes: &[u8]) -> String {
    let text = String::from_utf8_lossy(bytes);
    text.strip_prefix('\u{feff}').unwrap_or(&text).to_string()
}

/// The <text> lines of the toast (first = title, rest = body), empty ones dropped.
pub fn texts(xml: &str) -> Vec<String> {
    TEXT.captures_iter(xml)
        .map(|found| decode(&found[1]))
        .filter(|text| !text.is_empty())
        .collect()
}

/// The URI a toast opens when clicked, if it is a protocol toast
/// (<toast activationType="protocol" launch="https://...">). Other activation types need COM
/// activation of the app, which is not possible from here.
pub fn launch_uri(xml: &str) -> Option<String> {
    let tag = TOAST_TAG.find(xml)?.as_str();
    if !PROTOCOL.is_match(tag) {
        return None;
    }
    let launch = LAUNCH.captures(tag)?;
    Some(decode(&launch[1])).filter(|uri| !uri.is_empty())
}

/// CDATA and XML entities -> plain text, trimmed.
pub fn decode(text: &str) -> String {
    let text = CDATA.replace_all(text, "$1");
    let text = ENTITY.replace_all(&text, |found: &regex::Captures| {
        let entity = &found[1];
        let decoded = if let Some(number) = entity.strip_prefix('#') {
            let code = match number.strip_prefix(['x', 'X']) {
                Some(hex) => u32::from_str_radix(hex, 16).ok(),
                None => number.parse().ok(),
            };
            code.and_then(char::from_u32).map(String::from)
        } else {
            match entity.to_lowercase().as_str() {
                "amp" => Some("&".into()),
                "lt" => Some("<".into()),
                "gt" => Some(">".into()),
                "quot" => Some("\"".into()),
                "apos" => Some("'".into()),
                _ => None,
            }
        };
        // unknown entity: keep it as written
        decoded.unwrap_or_else(|| found[0].to_string())
    });
    text.trim().to_string()
}

/// "MSTeams_8wekyb3d8bbwe!MSTeams" -> "MSTeams"; "Microsoft.Windows.Explorer" -> "File Explorer".
pub fn app_name(id: Option<&str>) -> String {
    let Some(id) = id.filter(|id| !id.is_empty()) else { return "App".into() };
    match id.to_lowercase().as_str() {
        "microsoft.windows.explorer" => return "File Explorer".into(),
        "windows.systemtoast.securityandmaintenance" => return "Keamanan Windows".into(),
        "chrome" => return "Chrome".into(),
        _ => {}
    }
    let mut name = id.split('!').next().unwrap_or(id);
    name = name.split('_').next().unwrap_or(name);
    let mut name = name.to_string();
    if name.contains('\\') {
        let file = name.rsplit('\\').next().unwrap_or(&name).to_string();
        name = strip_suffix_ignore_case(&file, ".exe");
    }
    let name = name.rsplit('.').next().unwrap_or(&name).to_string();
    if name.is_empty() { id.to_string() } else { name }
}

fn strip_suffix_ignore_case(text: &str, suffix: &str) -> String {
    if text.len() >= suffix.len() && text[text.len() - suffix.len()..].eq_ignore_ascii_case(suffix) {
        text[..text.len() - suffix.len()].to_string()
    } else {
        text.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const XML: &str = r#"<toast activationType="protocol" launch="https://mail.example.com/?a=1&amp;b=2">
        <visual><binding template="ToastGeneric">
          <text>Rina</text><text><![CDATA[Halo & selamat pagi]]></text><text></text><text>Jam 10 &#x1F600;</text>
        </binding></visual></toast>"#;

    #[test]
    fn reads_text_lines() {
        assert_eq!(texts(XML), ["Rina", "Halo & selamat pagi", "Jam 10 \u{1F600}"]);
    }

    #[test]
    fn reads_protocol_launch_only() {
        assert_eq!(launch_uri(XML).as_deref(), Some("https://mail.example.com/?a=1&b=2"));
        assert_eq!(launch_uri(r#"<toast launch="action=open"><text>x</text></toast>"#), None);
    }

    #[test]
    fn decodes_entities() {
        assert_eq!(decode("  a &lt;b&gt; &QUOT;c&quot; &#65; &unknown; "), r#"a <b> "c" A &unknown;"#);
    }

    #[test]
    fn names_apps() {
        assert_eq!(app_name(Some("MSTeams_8wekyb3d8bbwe!MSTeams")), "MSTeams");
        assert_eq!(app_name(Some("Microsoft.Windows.Explorer")), "File Explorer");
        assert_eq!(app_name(Some(r"C:\Program Files\Discord\Discord.EXE")), "Discord");
        assert_eq!(app_name(Some("com.squirrel.slack.slack")), "slack");
        assert_eq!(app_name(None), "App");
    }

    #[test]
    fn drops_byte_order_mark() {
        assert_eq!(xml_from_bytes(b"\xEF\xBB\xBF<toast/>"), "<toast/>");
    }
}
