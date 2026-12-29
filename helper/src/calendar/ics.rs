//! A small iCalendar (RFC 5545) reader: just enough of the format for calendar feeds.
//!   - long lines are "folded": a line starting with a space or tab continues the previous one
//!   - each line is NAME;PARAM=value;PARAM=value:VALUE
//!   - BEGIN:X / END:X wrap components (VCALENDAR > VEVENT, VTIMEZONE, ...)

#[derive(Debug, Clone, PartialEq)]
pub struct Property {
    /// upper-cased, e.g. "DTSTART"
    pub name: String,
    /// (NAME, value), names upper-cased, e.g. ("TZID", "Asia/Jakarta")
    pub params: Vec<(String, String)>,
    pub value: String,
}

impl Property {
    pub fn param(&self, name: &str) -> Option<&str> {
        self.params.iter().find(|(key, _)| key == name).map(|(_, value)| value.as_str())
    }
}

/// One VEVENT: its properties in file order (several RRULE/EXDATE lines are allowed).
#[derive(Debug, Clone, Default)]
pub struct Event {
    pub properties: Vec<Property>,
}

impl Event {
    pub fn get(&self, name: &str) -> Option<&Property> {
        self.properties.iter().find(|p| p.name == name)
    }

    pub fn all<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a Property> {
        self.properties.iter().filter(move |p| p.name == name)
    }

    /// A text value with iCal escapes undone (\n, \, \; \\).
    pub fn text(&self, name: &str) -> Option<String> {
        self.get(name).map(|p| unescape(&p.value)).filter(|text| !text.is_empty())
    }
}

#[derive(Debug, Default)]
pub struct Calendar {
    pub name: Option<String>,
    pub events: Vec<Event>,
}

pub fn parse(text: &str) -> Calendar {
    let mut calendar = Calendar::default();
    // Which components we are inside, e.g. ["VCALENDAR", "VEVENT", "VALARM"].
    let mut stack: Vec<String> = Vec::new();
    let mut event: Option<Event> = None;

    for line in unfold(text) {
        let Some(property) = parse_line(&line) else { continue };
        match property.name.as_str() {
            "BEGIN" => {
                let kind = property.value.to_uppercase();
                if kind == "VEVENT" && stack.last().map(String::as_str) == Some("VCALENDAR") {
                    event = Some(Event::default());
                }
                stack.push(kind);
            }
            "END" => {
                if stack.pop().as_deref() == Some("VEVENT") && let Some(done) = event.take() {
                    calendar.events.push(done);
                }
            }
            _ => match stack.last().map(String::as_str) {
                // only the event's own lines, not those of an alarm inside it
                Some("VEVENT") => {
                    if let Some(event) = event.as_mut() {
                        event.properties.push(property);
                    }
                }
                Some("VCALENDAR") if property.name == "X-WR-CALNAME" => calendar.name = Some(unescape(&property.value)),
                _ => {}
            },
        }
    }
    calendar
}

/// Joins folded lines back together.
fn unfold(text: &str) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for raw in text.split('\n') {
        let raw = raw.strip_suffix('\r').unwrap_or(raw);
        if let Some(rest) = raw.strip_prefix([' ', '\t'])
            && let Some(last) = lines.last_mut()
        {
            last.push_str(rest);
        } else if !raw.is_empty() {
            lines.push(raw.to_string());
        }
    }
    lines
}

/// NAME;A=1;B="x:y":VALUE -> Property. Colons inside quoted parameter values do not count.
fn parse_line(line: &str) -> Option<Property> {
    let mut in_quotes = false;
    let colon = line.char_indices().find(|&(_, c)| {
        if c == '"' {
            in_quotes = !in_quotes;
        }
        c == ':' && !in_quotes
    })?;
    let (head, value) = (&line[..colon.0], &line[colon.0 + 1..]);
    let mut parts = head.split(';');
    let name = parts.next()?.trim().to_uppercase();
    let params = parts
        .filter_map(|part| part.split_once('='))
        .map(|(key, value)| (key.to_uppercase(), value.trim_matches('"').to_string()))
        .collect();
    Some(Property { name, params, value: value.to_string() })
}

pub fn unescape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        match chars.next() {
            Some('n' | 'N') => out.push('\n'),
            Some(other) => out.push(other), // \, \; \\
            None => out.push('\\'),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const ICS: &str = "BEGIN:VCALENDAR\r\nX-WR-CALNAME:Kerja\r\nBEGIN:VEVENT\r\nUID:a1\r\nSUMMARY:Rapat\\, tim\r\nDESCRIPTION:panjang sekali\r\n  lanjut\r\nDTSTART;TZID=Asia/Jakarta:20261230T100000\r\nBEGIN:VALARM\r\nSUMMARY:alarm\r\nEND:VALARM\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";

    #[test]
    fn reads_events_and_calendar_name() {
        let calendar = parse(ICS);
        assert_eq!(calendar.name.as_deref(), Some("Kerja"));
        assert_eq!(calendar.events.len(), 1);
        let event = &calendar.events[0];
        assert_eq!(event.text("SUMMARY").as_deref(), Some("Rapat, tim"), "the alarm's SUMMARY is ignored");
        assert_eq!(event.text("DESCRIPTION").as_deref(), Some("panjang sekali lanjut"));
        assert_eq!(event.get("DTSTART").unwrap().param("TZID"), Some("Asia/Jakarta"));
    }

    #[test]
    fn keeps_colons_inside_quoted_params() {
        let property = parse_line(r#"ATTENDEE;CN="Rina: PM":mailto:rina@example.com"#).unwrap();
        assert_eq!(property.param("CN"), Some("Rina: PM"));
        assert_eq!(property.value, "mailto:rina@example.com");
    }
}
