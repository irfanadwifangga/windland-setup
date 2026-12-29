//! DTSTART / DTEND / EXDATE / RECURRENCE-ID values. iCal has four kinds of time:
//!   20261230                          a calendar date (all-day), not an instant
//!   20261230T030000Z                  UTC
//!   TZID=Asia/Jakarta:20261230T100000  wall time in a named zone
//!   20261230T100000                   "floating": wall time wherever you are (= local here)

use chrono::{DateTime, Duration, Local, NaiveDate, NaiveDateTime, TimeZone, Utc};

use super::ics::Property;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum When {
    Date(NaiveDate),
    Utc(NaiveDateTime),
    Zoned(NaiveDateTime, chrono_tz::Tz),
    Floating(NaiveDateTime),
}

impl When {
    pub fn from_property(property: &Property) -> Option<When> {
        let value = property.value.trim();
        // EXDATE/RDATE may list several values; callers split, this takes the first.
        let value = value.split(',').next()?;
        Self::parse(value, property.param("TZID"), property.param("VALUE") == Some("DATE"))
    }

    pub fn parse(value: &str, tzid: Option<&str>, date_only: bool) -> Option<When> {
        if date_only || value.len() == 8 {
            return NaiveDate::parse_from_str(value, "%Y%m%d").ok().map(When::Date);
        }
        if let Some(utc) = value.strip_suffix('Z') {
            return NaiveDateTime::parse_from_str(utc, "%Y%m%dT%H%M%S").ok().map(When::Utc);
        }
        let wall = NaiveDateTime::parse_from_str(value, "%Y%m%dT%H%M%S").ok()?;
        // Unknown zone names (Outlook's "SE Asia Standard Time", say) fall back to local time.
        match tzid.and_then(|name| name.trim_matches('"').parse::<chrono_tz::Tz>().ok()) {
            Some(zone) => Some(When::Zoned(wall, zone)),
            None => Some(When::Floating(wall)),
        }
    }

    pub fn is_date(&self) -> bool {
        matches!(self, When::Date(_))
    }

    /// The instant this starts. A date counts from local midnight (like ical.js toJSDate).
    pub fn instant(&self) -> DateTime<Utc> {
        let local = |wall: NaiveDateTime| {
            // .earliest(): on a DST gap/overlap pick a sensible one instead of failing
            Local.from_local_datetime(&wall).earliest().map_or_else(|| wall.and_utc(), |t| t.with_timezone(&Utc))
        };
        match *self {
            When::Date(date) => local(date.and_hms_opt(0, 0, 0).unwrap()),
            When::Utc(wall) => wall.and_utc(),
            When::Zoned(wall, zone) => zone.from_local_datetime(&wall).earliest().map_or_else(|| wall.and_utc(), |t| t.with_timezone(&Utc)),
            When::Floating(wall) => local(wall),
        }
    }

    /// The same kind of time, moved by a duration (DTEND from DURATION, or a default end).
    pub fn plus(&self, duration: Duration) -> When {
        match *self {
            When::Date(date) => When::Date(date + duration),
            When::Utc(wall) => When::Utc(wall + duration),
            When::Zoned(wall, zone) => When::Zoned(wall + duration, zone),
            When::Floating(wall) => When::Floating(wall + duration),
        }
    }

    /// "2026-12-30" for dates; otherwise the wall time, plus Z for UTC (like ical.js toString).
    /// Used in event ids.
    pub fn label(&self) -> String {
        match self {
            When::Date(date) => date.format("%Y-%m-%d").to_string(),
            When::Utc(wall) => wall.format("%Y-%m-%dT%H:%M:%SZ").to_string(),
            When::Zoned(wall, _) | When::Floating(wall) => wall.format("%Y-%m-%dT%H:%M:%S").to_string(),
        }
    }

    /// What the bar gets: "2026-12-30" for all-day, an ISO instant with ms otherwise.
    pub fn output(&self) -> String {
        match self {
            When::Date(date) => date.format("%Y-%m-%d").to_string(),
            _ => self.instant().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
        }
    }
}

/// ISO 8601 durations as iCal uses them: P1D, PT1H30M, P2W, -PT15M.
pub fn parse_duration(text: &str) -> Option<Duration> {
    let (negative, text) = match text.strip_prefix('-') {
        Some(rest) => (true, rest),
        None => (false, text.strip_prefix('+').unwrap_or(text)),
    };
    let text = text.strip_prefix('P')?;
    let mut total = Duration::zero();
    let mut number = String::new();
    for c in text.chars() {
        match c {
            '0'..='9' => number.push(c),
            'T' => {}
            unit => {
                let n: i64 = number.parse().ok()?;
                number.clear();
                total += match unit {
                    'W' => Duration::weeks(n),
                    'D' => Duration::days(n),
                    'H' => Duration::hours(n),
                    'M' => Duration::minutes(n),
                    'S' => Duration::seconds(n),
                    _ => return None,
                };
            }
        }
    }
    Some(if negative { -total } else { total })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_all_four_kinds() {
        assert!(When::parse("20261230", None, false).unwrap().is_date());
        let utc = When::parse("20261230T030000Z", None, false).unwrap();
        assert_eq!(utc.output(), "2026-12-30T03:00:00.000Z");
        assert_eq!(utc.label(), "2026-12-30T03:00:00Z");
        let jakarta = When::parse("20261230T100000", Some("Asia/Jakarta"), false).unwrap();
        assert_eq!(jakarta.output(), "2026-12-30T03:00:00.000Z", "Jakarta is UTC+7");
        assert_eq!(jakarta.label(), "2026-12-30T10:00:00");
        assert!(matches!(When::parse("20261230T100000", Some("SE Asia Standard Time"), false), Some(When::Floating(_))));
    }

    #[test]
    fn reads_durations() {
        assert_eq!(parse_duration("PT1H30M"), Some(Duration::minutes(90)));
        assert_eq!(parse_duration("P1D"), Some(Duration::days(1)));
        assert_eq!(parse_duration("P2W"), Some(Duration::days(14)));
        assert_eq!(parse_duration("-PT15M"), Some(Duration::minutes(-15)));
        assert_eq!(parse_duration("1H"), None);
    }
}
