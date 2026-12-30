//! Google Calendar (or any iCal feed) -> upcoming events as JSON, for the bar's dashboard.
//!
//! Reads one secret iCal address per line from %APPDATA%\windland\ical-url.txt (kept out of
//! the repo: whoever has that URL can read the calendar). Recurring events are expanded and
//! only events overlapping [today 00:00, +31 days) are returned.
//!
//!   windland calendar events
//!   -> { ok, events: [{ id, title, start, end, allDay, location, calendar, meeting }], cachedAt, warnings? }
//!      meeting: the event's Meet / Zoom / Teams link, if it has one (see `meeting`)
//!
//! Fetching is cached for 10 minutes in %LOCALAPPDATA%\windland\calendar-cache.json, so the bar
//! can ask often without hammering Google.
//!
//! Layout: `ics` reads the file format, `when` the four kinds of iCal time, `expand` turns
//! events into occurrences. This file does the I/O: sources, cache, HTTP, output.

mod expand;
mod ics;
mod meeting;
mod when;

use std::time::Duration;

use chrono::{Local, TimeZone, Utc};
use serde::{Deserialize, Serialize};

use crate::{output, store};

const RANGE_DAYS: i64 = 31;
const CACHE_MS: i64 = 10 * 60 * 1000;
const CACHE_FILE: &str = "calendar-cache.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    pub id: String,
    pub title: String,
    /// ISO instant, or YYYY-MM-DD for all-day events (a calendar date, not an instant).
    pub start: String,
    /// Exclusive end, same format as start.
    pub end: String,
    pub all_day: bool,
    pub location: Option<String>,
    pub calendar: Option<String>,
    /// Video-call link (https, on the call service's own host).
    #[serde(default)]
    pub meeting: Option<String>,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Cache {
    source_key: String,
    cached_at: i64,
    events: Vec<Event>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Answer<'a> {
    ok: bool,
    events: &'a [Event],
    cached_at: i64,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    warnings: Vec<String>,
}

pub fn run(args: &[&str]) {
    match args {
        ["events"] | [] => println!("{}", events_json()),
        [other, ..] => output::print_error(&format!("unknown action {other}")),
    }
}

/// How many iCal addresses are configured (used by `doctor`; never shows them).
pub fn source_count() -> usize {
    sources().len()
}

fn sources() -> Vec<String> {
    let file = std::env::var("WINDLAND_ICAL_FILE").unwrap_or_else(|_| {
        let app_data = std::env::var("APPDATA").unwrap_or_default();
        format!(r"{app_data}\windland\ical-url.txt")
    });
    std::fs::read_to_string(file)
        .unwrap_or_default()
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .map(String::from)
        .collect()
}

/// FNV-1a: a tiny, stable hash, so the cache knows which sources produced it. (Not for
/// security; std's DefaultHasher may change between Rust versions, this never does.)
fn source_key(sources: &[String]) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in sources.join("\n").bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    // "v2": the cache from before `meeting` existed is fetched again.
    format!("v2-{hash:016x}")
}

/// http(s) addresses are fetched; anything else is read as a local .ics file (for testing).
fn load(source: &str) -> Result<String, String> {
    let lower = source.to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://")) {
        return std::fs::read_to_string(source).map_err(|e| e.to_string());
    }
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(15)))
        .build()
        .into();
    // Errors never include the URL: it is a secret.
    let mut response = agent.get(source).header("User-Agent", "windland-bar").call().map_err(|error| match error {
        ureq::Error::StatusCode(code) => format!("HTTP {code}"),
        ureq::Error::Timeout(_) => "timeout".to_string(),
        ureq::Error::HostNotFound => "host not found (offline?)".to_string(),
        _ => "network error".to_string(),
    })?;
    response.body_mut().read_to_string().map_err(|_| "could not read the response".to_string())
}

fn events_json() -> String {
    let sources = sources();
    if sources.is_empty() {
        return output::error_json("not-configured");
    }
    let key = source_key(&sources);
    let now_ms = Utc::now().timestamp_millis();

    let cache: Cache = store::read(CACHE_FILE);
    if cache.source_key == key && now_ms - cache.cached_at < CACHE_MS {
        let answer = Answer { ok: true, events: &cache.events, cached_at: cache.cached_at, warnings: vec![] };
        return output::json(&answer);
    }

    let today = Local::now().date_naive().and_hms_opt(0, 0, 0).unwrap();
    let range_start = Local.from_local_datetime(&today).earliest().map_or_else(Utc::now, |t| t.with_timezone(&Utc));
    let range_end = range_start + chrono::Duration::days(RANGE_DAYS);

    let mut events = Vec::new();
    let mut errors = Vec::new();
    for (index, source) in sources.iter().enumerate() {
        match load(source) {
            Ok(text) => events.extend(expand::events_in(&ics::parse(&text), range_start, range_end)),
            Err(error) => errors.push(format!("calendar {}: {error}", index + 1)),
        }
    }
    if events.is_empty() && errors.len() == sources.len() {
        return output::error_json(&errors.join("; "));
    }

    events.sort_by(|a, b| a.start.cmp(&b.start));
    let cache = Cache { source_key: key, cached_at: now_ms, events };
    let _ = store::write(CACHE_FILE, &cache); // the cache is optional
    output::json(&Answer { ok: true, events: &cache.events, cached_at: now_ms, warnings: errors })
}
