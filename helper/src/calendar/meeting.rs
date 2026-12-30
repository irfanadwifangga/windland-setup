//! The video-call link of an event (Google Meet, Zoom, Teams, Webex), for the dashboard's
//! "Join" button. Google puts Meet links in X-GOOGLE-CONFERENCE and the description; Zoom and
//! Teams invites usually in LOCATION or the description.

use std::sync::LazyLock;

use regex::Regex;

use super::ics::Event;

/// Only https links on the call services' own hosts: the bar opens this in the browser, and an
/// event's text can be written by anyone who invites you.
static LINK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r#"(?i)https://(?:meet\.google\.com/[a-z0-9-]+|(?:[a-z0-9-]+\.)?zoom\.us/[a-z]/[^\s"<>\\]+|teams\.(?:microsoft|live)\.com/[^\s"<>\\]+|(?:[a-z0-9-]+\.)?webex\.com/[^\s"<>\\]+)"#,
    )
    .unwrap()
});

pub fn link(event: &Event) -> Option<String> {
    ["X-GOOGLE-CONFERENCE", "URL", "LOCATION", "DESCRIPTION"]
        .iter()
        .filter_map(|name| event.text(name))
        .find_map(|text| find(&text))
}

fn find(text: &str) -> Option<String> {
    let found = LINK.find(text)?.as_str();
    // A sentence may end right after the link.
    Some(found.trim_end_matches(['.', ',', ')', ';', '>']).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_call_links() {
        assert_eq!(find("Join: https://meet.google.com/abc-defg-hij."), Some("https://meet.google.com/abc-defg-hij".into()));
        assert_eq!(find("https://us02web.zoom.us/j/123456?pwd=xyz now"), Some("https://us02web.zoom.us/j/123456?pwd=xyz".into()));
        assert_eq!(
            find("Click https://teams.microsoft.com/l/meetup-join/19%3ameeting_x/0?context=%7b%7d"),
            Some("https://teams.microsoft.com/l/meetup-join/19%3ameeting_x/0?context=%7b%7d".into())
        );
        assert_eq!(find("https://company.webex.com/meet/rina"), Some("https://company.webex.com/meet/rina".into()));
    }

    #[test]
    fn ignores_other_links() {
        assert_eq!(find("Room 4, https://example.com/meet.google.com/x"), None);
        assert_eq!(find("http://meet.google.com/abc-defg-hij"), None);
        assert_eq!(find("https://evil.example/zoom.us/j/1"), None);
        assert_eq!(find("no link"), None);
    }

    #[test]
    fn reads_the_event_fields_in_order() {
        let calendar = crate::calendar::ics::parse(
            "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nLOCATION:Ruang 2\r\nDESCRIPTION:Link: https://meet.google.com/aaa-bbbb-ccc\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n",
        );
        assert_eq!(link(&calendar.events[0]).as_deref(), Some("https://meet.google.com/aaa-bbbb-ccc"));
    }
}
