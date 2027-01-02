//! Reads what Claude Code's /usage says (English, made for people):
//!
//!   Current session: 60% used · 2h 55m of 5h · resets Jan 2, 7:40am (Asia/Jakarta)
//!   Current week (all models): 47% used · day 3 of 7 · resets Jan 7, 12am (Asia/Jakarta)

use chrono::{DateTime, Datelike, Days, Duration, NaiveDate, NaiveTime, TimeZone, Utc};
use chrono_tz::Tz;
use serde::{Deserialize, Serialize};

const SESSION_S: i64 = 5 * 60 * 60;
const WEEK_S: i64 = 7 * 24 * 60 * 60;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Limit {
    /// "session" or "week".
    pub kind: String,
    /// The model it is for; None when it counts for all of them.
    pub model: Option<String>,
    /// In percent.
    pub used: u8,
    /// When it starts over (Unix ms). None before the first message of a session.
    pub resets: Option<i64>,
    /// How long it runs, in seconds.
    pub length: i64,
}

/// Every limit in the text; the other lines say nothing about them.
pub fn read(text: &str, now: DateTime<Utc>) -> Vec<Limit> {
    text.lines().filter_map(|line| limit(line.trim(), now)).collect()
}

fn limit(line: &str, now: DateTime<Utc>) -> Option<Limit> {
    let (name, rest) = line.split_once(": ")?;
    let (kind, length, model) = if name == "Current session" {
        ("session", SESSION_S, None)
    } else {
        let model = name.strip_prefix("Current week")?.trim().trim_matches(['(', ')']);
        ("week", WEEK_S, (!model.is_empty() && model != "all models").then(|| model.trim_end_matches(" only").to_string()))
    };
    let used = rest.split_once("% used")?.0.trim_start_matches('<').parse::<f64>().ok()?;
    let resets = rest.split_once("resets ").and_then(|(_, when)| moment(when, now)).map(|at| at.timestamp_millis());
    Some(Limit { kind: kind.into(), model, used: used.round().clamp(0.0, 100.0) as u8, resets, length })
}

/// "Jan 2, 7:40am (Asia/Jakarta)", or only the time when that is less than a day away.
fn moment(text: &str, now: DateTime<Utc>) -> Option<DateTime<Utc>> {
    let (when, zone) = text.split_once(" (")?;
    let zone: Tz = zone.split(')').next()?.parse().ok()?;
    let today = now.with_timezone(&zone).date_naive();
    let (date, time) = when.rsplit_once(", ").map_or((None, when), |(date, time)| (Some(date), time));
    let time = clock(time)?;
    let at = |day: NaiveDate| zone.from_local_datetime(&day.and_time(time)).earliest().map(|at| at.to_utc());
    match date {
        // It does not say which year. A moment ago still counts: the answer took a few seconds.
        Some(date) => (0..2)
            .filter_map(|later| NaiveDate::parse_from_str(&format!("{date} {}", today.year() + later), "%b %d %Y").ok())
            .filter_map(at)
            .find(|at| *at > now - Duration::days(1)),
        None => (0..2).filter_map(|later| at(today + Days::new(later))).find(|at| *at > now),
    }
}

/// "7:40am", "12am" (midnight), "12pm" (noon).
fn clock(text: &str) -> Option<NaiveTime> {
    let text = text.trim();
    let (time, afternoon) = match text.strip_suffix("am") {
        Some(time) => (time, 0),
        None => (text.strip_suffix("pm")?, 12),
    };
    let (hour, minute) = time.split_once(':').unwrap_or((time, "0"));
    let hour = hour.trim().parse::<u32>().ok().filter(|hour| (1..=12).contains(hour))?;
    NaiveTime::from_hms_opt(hour % 12 + afternoon, minute.trim().parse().ok()?, 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEXT: &str = "You are currently using your subscription to power your Claude Code usage\n\n\
        Current session: 60% used · 2h 55m of 5h · resets Jan 2, 7:40am (Asia/Jakarta)\n\
        Current week (all models): 47% used · day 3 of 7 · resets Jan 7, 12am (Asia/Jakarta)\n";

    fn at(text: &str) -> DateTime<Utc> {
        text.parse().unwrap()
    }

    #[test]
    fn session_and_week() {
        let limits = read(TEXT, at("2027-01-01T22:35:00Z"));
        assert_eq!(limits.len(), 2);
        assert_eq!(
            limits[0],
            Limit { kind: "session".into(), model: None, used: 60, resets: Some(at("2027-01-02T00:40:00Z").timestamp_millis()), length: 18_000 }
        );
        assert_eq!((limits[1].kind.as_str(), limits[1].used, limits[1].length), ("week", 47, 604_800));
        assert_eq!(limits[1].resets, Some(at("2027-01-06T17:00:00Z").timestamp_millis()));
    }

    #[test]
    fn a_week_of_one_model() {
        let limits = read("Current week (Opus only): 3% used · resets Jan 7, 12am (UTC)\nCurrent week (Sonnet): 0% used", at("2027-01-02T00:00:00Z"));
        assert_eq!(limits.iter().map(|limit| limit.model.as_deref()).collect::<Vec<_>>(), [Some("Opus"), Some("Sonnet")]);
        assert_eq!(limits[1].resets, None, "nothing to start over yet");
    }

    #[test]
    fn the_year_it_does_not_say() {
        let resets = |line: &str, now: &str| read(line, at(now))[0].resets.map(|ms| DateTime::from_timestamp_millis(ms).unwrap().to_rfc3339());
        assert_eq!(resets("Current week (all models): 9% used · resets Jan 3, 9am (UTC)", "2026-12-29T12:00:00Z").as_deref(), Some("2027-01-03T09:00:00+00:00"));
        assert_eq!(resets("Current session: 9% used · resets Dec 31, 11:30pm (UTC)", "2026-12-31T20:00:00Z").as_deref(), Some("2026-12-31T23:30:00+00:00"));
        assert_eq!(resets("Current session: 99% used · resets Jan 2, 7:40am (UTC)", "2027-01-02T07:40:03Z").as_deref(), Some("2027-01-02T07:40:00+00:00"), "just now");
    }

    #[test]
    fn only_a_time_is_the_next_one() {
        let resets = |now: &str| read("Current session: 9% used · resets 2:05am (Asia/Jakarta)", at(now))[0].resets;
        assert_eq!(resets("2027-01-01T18:00:00Z"), Some(at("2027-01-01T19:05:00Z").timestamp_millis()));
        assert_eq!(resets("2027-01-01T20:00:00Z"), Some(at("2027-01-02T19:05:00Z").timestamp_millis()));
    }

    #[test]
    fn midnight_and_noon() {
        let time = |text: &str| clock(text).map(|time| time.format("%H:%M").to_string());
        assert_eq!(time("12am").as_deref(), Some("00:00"));
        assert_eq!(time("12:30pm").as_deref(), Some("12:30"));
        assert_eq!(time("11pm").as_deref(), Some("23:00"));
        assert_eq!(time("13pm"), None);
        assert_eq!(time("7:40"), None);
    }

    #[test]
    fn other_answers_have_no_limits() {
        assert_eq!(read("Invalid API key · Please run /login", Utc::now()), []);
        assert_eq!(read("Total cost: $0.00\nCurrent session: soon", Utc::now()), []);
        assert_eq!(read("", Utc::now()), []);
    }
}
