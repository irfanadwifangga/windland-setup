//! Turns parsed VEVENTs into the occurrences that overlap a time range: recurring events
//! (RRULE + RDATE - EXDATE) are expanded with the `rrule` crate, and single edited occurrences
//! (a VEVENT with RECURRENCE-ID) replace the occurrence they belong to.

use std::collections::HashMap;

use chrono::{DateTime, Duration, TimeZone, Utc};
use rrule::{RRule, Tz, Unvalidated};

use super::Event as Out;
use super::ics::{Calendar, Event};
use super::when::{When, parse_duration};

/// Safety cap per recurring event inside the range (a daily event for 31 days needs ~31).
const MAX_OCCURRENCES: u16 = 500;

pub fn events_in(calendar: &Calendar, range_start: DateTime<Utc>, range_end: DateTime<Utc>) -> Vec<Out> {
    // uid -> edited occurrences, keyed by the instant of the occurrence they replace
    let mut overrides: HashMap<&str, Vec<(DateTime<Utc>, &Event)>> = HashMap::new();
    for event in &calendar.events {
        if let (Some(uid), Some(id)) = (event.get("UID"), event.get("RECURRENCE-ID"))
            && let Some(when) = When::from_property(id)
        {
            overrides.entry(uid.value.as_str()).or_default().push((when.instant(), event));
        }
    }

    let mut result = Vec::new();
    for event in &calendar.events {
        if event.get("RECURRENCE-ID").is_some() {
            continue; // handled through `overrides`
        }
        if event.get("STATUS").is_some_and(|status| status.value.eq_ignore_ascii_case("CANCELLED")) {
            continue;
        }
        let Some((start, end)) = span(event) else { continue };
        let uid = event.get("UID").map_or("", |p| p.value.as_str());
        let mut push = |start: When, end: When, item: &Event| {
            if end.instant() <= range_start || start.instant() >= range_end {
                return;
            }
            result.push(Out {
                id: format!("{uid}@{}", start.label()),
                title: item.text("SUMMARY").unwrap_or_else(|| "(Tanpa judul)".into()),
                start: start.output(),
                end: end.output(),
                all_day: start.is_date(),
                location: item.text("LOCATION"),
                calendar: calendar.name.clone(),
                meeting: super::meeting::link(item),
            });
        };

        if event.get("RRULE").is_none() && event.get("RDATE").is_none() {
            push(start, end, event);
            continue;
        }

        let length = end.instant() - start.instant();
        let edits = overrides.get(uid).map(Vec::as_slice).unwrap_or_default();
        match occurrences(event, start, range_start - length, range_end) {
            Some(starts) => {
                for occurrence in starts {
                    match edits.iter().find(|(instant, _)| *instant == occurrence.instant()) {
                        Some((_, edited)) => {
                            if let Some((start, end)) = span(edited) {
                                push(start, end, edited);
                            }
                        }
                        None => push(occurrence, occurrence.plus(length_in(&start, &end, length)), event),
                    }
                }
            }
            // A rule we cannot read: show at least the first occurrence rather than nothing.
            None => push(start, end, event),
        }
    }
    result
}

/// DTSTART and the (exclusive) end: DTEND, or DTSTART + DURATION, or one day for an all-day
/// event without either (what ical.js does), or zero length.
fn span(event: &Event) -> Option<(When, When)> {
    let start = When::from_property(event.get("DTSTART")?)?;
    let end = event
        .get("DTEND")
        .and_then(When::from_property)
        .or_else(|| event.get("DURATION").and_then(|d| parse_duration(&d.value)).map(|d| start.plus(d)))
        .unwrap_or_else(|| if start.is_date() { start.plus(Duration::days(1)) } else { start });
    Some((start, end))
}

/// How far each occurrence's end lies after its start: whole days for all-day events (so a
/// DST change does not shift them), the plain difference otherwise.
fn length_in(start: &When, end: &When, length: Duration) -> Duration {
    match (start, end) {
        (When::Date(a), When::Date(b)) => *b - *a,
        _ => length,
    }
}

/// The rule's time zone, matching how the event's own times are written.
fn zone(start: &When) -> Tz {
    match start {
        When::Utc(_) => Tz::UTC,
        When::Zoned(_, zone) => Tz::Tz(*zone),
        When::Date(_) | When::Floating(_) => Tz::LOCAL,
    }
}

/// An instant from the rule back into the event's own kind of time.
fn back(start: &When, occurrence: DateTime<Tz>) -> When {
    match start {
        When::Date(_) => When::Date(occurrence.date_naive()),
        When::Utc(_) => When::Utc(occurrence.naive_utc()),
        When::Zoned(_, zone) => When::Zoned(occurrence.naive_local(), *zone),
        When::Floating(_) => When::Floating(occurrence.naive_local()),
    }
}

/// Start times of the series between `after` and `before`, or None if the rule is unreadable.
fn occurrences(event: &Event, start: When, after: DateTime<Utc>, before: DateTime<Utc>) -> Option<Vec<When>> {
    let tz = zone(&start);
    let to_tz = |instant: DateTime<Utc>| instant.with_timezone(&tz);
    let dt_start = to_tz(start.instant());

    let mut set = match event.get("RRULE") {
        Some(rule) => {
            let rule: RRule<Unvalidated> = fix_until(&rule.value, &start).parse().ok()?;
            rule.build(dt_start).ok()?
        }
        // RDATE only: the start itself plus the listed dates
        None => rrule::RRuleSet::new(dt_start).rdate(dt_start),
    };
    for (name, add) in [("RDATE", true), ("EXDATE", false)] {
        for property in event.all(name) {
            for value in property.value.split(',') {
                let date_only = property.param("VALUE") == Some("DATE");
                let Some(when) = When::parse(value.trim(), property.param("TZID"), date_only) else { continue };
                let instant = to_tz(when.instant());
                set = if add { set.rdate(instant) } else { set.exdate(instant) };
            }
        }
    }

    let found = set.after(to_tz(after)).before(to_tz(before)).all(MAX_OCCURRENCES);
    Some(found.dates.into_iter().map(|date| back(&start, date)).collect())
}

/// The rrule crate insists that UNTIL is UTC when DTSTART has a named zone, and local when
/// DTSTART is local. Feeds do not always follow that, so rewrite UNTIL to what it expects.
fn fix_until(rule: &str, start: &When) -> String {
    let parts: Vec<String> = rule
        .split(';')
        .map(|part| {
            let Some(value) = part.strip_prefix("UNTIL=") else { return part.to_string() };
            let Some(until) = When::parse(value, None, false) else { return part.to_string() };
            let instant = until.instant();
            match start {
                When::Zoned(..) | When::Utc(_) => format!("UNTIL={}", instant.format("%Y%m%dT%H%M%SZ")),
                When::Date(_) | When::Floating(_) => {
                    let local = chrono::Local.from_utc_datetime(&instant.naive_utc());
                    format!("UNTIL={}", local.format("%Y%m%dT%H%M%S"))
                }
            }
        })
        .collect();
    parts.join(";")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::calendar::ics;

    fn calendar(events: &str) -> Calendar {
        ics::parse(&format!("BEGIN:VCALENDAR\nX-WR-CALNAME:Tes\n{events}END:VCALENDAR\n"))
    }

    fn utc(text: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(text).unwrap().with_timezone(&Utc)
    }

    const WEEKLY: &str = "BEGIN:VEVENT\nUID:w\nSUMMARY:Standup\nDTSTART;TZID=Asia/Jakarta:20261201T090000\nDTEND;TZID=Asia/Jakarta:20261201T093000\nRRULE:FREQ=WEEKLY;UNTIL=20270131T000000Z\nEXDATE;TZID=Asia/Jakarta:20261229T090000\nEND:VEVENT\n";

    #[test]
    fn expands_weekly_events_inside_the_range() {
        let found = events_in(&calendar(WEEKLY), utc("2026-12-20T00:00:00Z"), utc("2027-01-10T00:00:00Z"));
        let starts: Vec<&str> = found.iter().map(|e| e.start.as_str()).collect();
        // Dec 22 and Jan 5; Dec 29 is an EXDATE. 09:00 Jakarta = 02:00 UTC.
        assert_eq!(starts, ["2026-12-22T02:00:00.000Z", "2027-01-05T02:00:00.000Z"]);
        assert_eq!(found[0].end, "2026-12-22T02:30:00.000Z");
        assert_eq!(found[0].id, "w@2026-12-22T09:00:00");
        assert_eq!(found[0].calendar.as_deref(), Some("Tes"));
    }

    #[test]
    fn applies_edited_occurrences() {
        let edit = "BEGIN:VEVENT\nUID:w\nRECURRENCE-ID;TZID=Asia/Jakarta:20261222T090000\nSUMMARY:Standup (geser)\nDTSTART;TZID=Asia/Jakarta:20261222T130000\nDTEND;TZID=Asia/Jakarta:20261222T133000\nEND:VEVENT\n";
        let found = events_in(&calendar(&format!("{WEEKLY}{edit}")), utc("2026-12-20T00:00:00Z"), utc("2026-12-24T00:00:00Z"));
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].title, "Standup (geser)");
        assert_eq!(found[0].start, "2026-12-22T06:00:00.000Z");
    }

    #[test]
    fn keeps_all_day_events_as_dates() {
        let event = "BEGIN:VEVENT\nUID:d\nSUMMARY:Libur\nDTSTART;VALUE=DATE:20270101\nRRULE:FREQ=YEARLY\nEND:VEVENT\n";
        let found = events_in(&calendar(event), utc("2026-12-29T00:00:00Z"), utc("2027-01-29T00:00:00Z"));
        assert_eq!(found.len(), 1);
        assert_eq!((found[0].start.as_str(), found[0].end.as_str()), ("2027-01-01", "2027-01-02"));
        assert!(found[0].all_day);
    }

    #[test]
    fn finds_old_daily_series() {
        // started three years ago: far more than 500 occurrences before the range
        let event = "BEGIN:VEVENT\nUID:o\nSUMMARY:Minum obat\nDTSTART:20231201T120000Z\nRRULE:FREQ=DAILY\nEND:VEVENT\n";
        let found = events_in(&calendar(event), utc("2026-12-29T00:00:00Z"), utc("2026-12-31T00:00:00Z"));
        assert_eq!(found.len(), 2);
    }

    #[test]
    fn skips_cancelled_and_handles_untitled() {
        let events = "BEGIN:VEVENT\nUID:c\nSTATUS:CANCELLED\nDTSTART:20261230T010000Z\nEND:VEVENT\nBEGIN:VEVENT\nUID:u\nDTSTART:20261230T010000Z\nDURATION:PT2H\nEND:VEVENT\n";
        let found = events_in(&calendar(events), utc("2026-12-29T00:00:00Z"), utc("2027-01-29T00:00:00Z"));
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].title, "(Tanpa judul)");
        assert_eq!(found[0].end, "2026-12-30T03:00:00.000Z");
    }
}
