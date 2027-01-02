//! Lyrics for what plays, from LRCLIB (https://lrclib.net): a free database without accounts.
//!
//!   windland lyrics find <hex title> <hex artist or -> <seconds>   for a song, the likeliest first
//!   windland lyrics search <hex text>                              for what somebody typed
//!     { ok, matches: [{ id, title, artist, duration, sure, synced, lines: [{ at, text, latin }] }] }
//!     `latin`: Japanese and Korean lines in Latin letters, to sing along with
//!
//! The title of what plays goes to their server, so the bar asks only while the lyrics are on the
//! screen (zebar/src/shared/lyrics/). Answers are kept for a month: a song is asked for once.

use std::hash::{DefaultHasher, Hash, Hasher};
use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::{notes, output, store, web};
use lrc::Line;
use matching::{Ranked, Record};

mod korean;
mod lrc;
mod matching;
mod romaji;
mod title;

const SEARCH: &str = "https://lrclib.net/api/search?q=";
/// They ask every app to say what it is.
const USER_AGENT: &str = concat!("windland/", env!("CARGO_PKG_VERSION"), " (https://github.com/irfanadwifangga/windland-setup)");
const TIMEOUT: Duration = Duration::from_secs(10);
const MAX_MATCHES: usize = 8;

const FOLDER: &str = "lyrics";
const KEEP_SECS: i64 = 30 * 24 * 60 * 60;
/// For a song without lyrics: somebody may add them.
const KEEP_NOTHING_SECS: i64 = 24 * 60 * 60;
const MAX_KEPT: usize = 300;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Match {
    id: u64,
    title: String,
    artist: String,
    duration: f64,
    /// False when only the name fits: it may be another song.
    sure: bool,
    /// Whether the lines have times.
    synced: bool,
    lines: Vec<Line>,
}

impl From<Ranked> for Match {
    fn from(Ranked { record, is_sure: sure }: Ranked) -> Self {
        let timed = record.synced.as_deref().map(lrc::parse).unwrap_or_default();
        let synced = !timed.is_empty();
        let untimed = || record.plain.iter().flat_map(|text| text.lines()).map(|line| Line::new(0.0, line.trim())).collect();
        let lines = if synced { timed } else { untimed() };
        Self { id: record.id, title: record.title, artist: record.artist, duration: record.duration, sure, synced, lines }
    }
}

pub fn run(args: &[&str]) {
    let found = match args {
        ["find", title, artist, seconds] => {
            let artist = if *artist == "-" { Some(String::new()) } else { notes::decode(artist) };
            let (Some(title), Some(artist), Ok(seconds)) = (notes::decode(title), artist, seconds.parse::<u32>()) else {
                return output::print_error("usage: windland lyrics find <hex title> <hex artist or -> <seconds>");
            };
            remembered(&format!("{title}\n{artist}\n{seconds}"), || find(&title, &artist, seconds.into()))
        }
        ["search", text] => match notes::decode(text) {
            Some(text) => remembered(text.trim(), || Ok(listed(matching::typed(ask(&text)?)))),
            None => return output::print_error("the text is not valid text"),
        },
        _ => return output::print_error("usage: windland lyrics find <hex title> <hex artist or -> <seconds>|search <hex text>"),
    };
    match found {
        Ok(matches) => println!("{}", json!({ "ok": true, "matches": matches })),
        Err(error) => output::print_error(&error),
    }
}

/// Asks with less and less until the name and the artist both fit.
fn find(title: &str, artist: &str, seconds: f64) -> Result<Vec<Match>, String> {
    let wanted = title::wanted(title, artist);
    let mut records = Vec::new();
    let mut ranked = Vec::new();
    for query in wanted.queries() {
        match ask(&query) {
            Ok(more) => records.extend(more),
            Err(error) if records.is_empty() => return Err(error),
            Err(_) => break,
        }
        ranked = matching::rank(records.clone(), &wanted, seconds);
        if ranked.first().is_some_and(|best| best.is_sure && best.record.synced.is_some()) {
            break;
        }
    }
    Ok(listed(ranked))
}

fn listed(ranked: Vec<Ranked>) -> Vec<Match> {
    ranked.into_iter().take(MAX_MATCHES).map(Into::into).collect()
}

fn ask(query: &str) -> Result<Vec<Record>, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(TIMEOUT)).build().into();
    let answer = agent.get(format!("{SEARCH}{}", web::encode(query))).header("User-Agent", USER_AGENT).call();
    let text = answer.and_then(|mut answer| answer.body_mut().read_to_string()).map_err(|error| match error {
        ureq::Error::StatusCode(429 | 503) => "lyrics-busy".to_string(),
        ureq::Error::StatusCode(code) => format!("lrclib.net: HTTP {code}"),
        _ => "lyrics-offline".to_string(),
    })?;
    matching::read(&text).map_err(|error| format!("lrclib.net: {error}"))
}

// ---------------------------------------------------------------------------------------------
// Answers from before

#[derive(Default, Serialize, Deserialize)]
struct Kept {
    at: i64,
    matches: Vec<Match>,
}

fn is_fresh(kept: &Kept, now: i64) -> bool {
    now - kept.at < if kept.matches.is_empty() { KEEP_NOTHING_SECS } else { KEEP_SECS }
}

fn remembered(what: &str, look: impl FnOnce() -> Result<Vec<Match>, String>) -> Result<Vec<Match>, String> {
    let mut hasher = DefaultHasher::new();
    what.to_lowercase().hash(&mut hasher);
    let file = format!("{FOLDER}/{:016x}.json", hasher.finish());
    let now = chrono::Utc::now().timestamp();
    let mut kept: Kept = store::read(&file);
    let is_kept = is_fresh(&kept, now);
    if !is_kept {
        kept = Kept { at: now, matches: look()? };
    }
    if spell_out(&mut kept.matches) || !is_kept {
        let _ = store::write(&file, &kept);
        forget_oldest();
    }
    Ok(kept.matches)
}

/// Adds Latin letters to Japanese and Korean lyrics. Says whether there was anything to add.
fn spell_out(matches: &mut [Match]) -> bool {
    let is_foreign = |line: &Line| romaji::is_japanese(&line.text) || korean::is_korean(&line.text);
    let is_open = |lines: &[Line]| lines.iter().any(is_foreign) && lines.iter().all(|line| line.latin.is_none());
    let mut open: Vec<_> = matches.iter_mut().map(|found| &mut found.lines).filter(|lines| is_open(lines)).collect();
    // Japanese needs its dictionary, which takes a moment to open.
    let is_japanese = open.iter().any(|lines| lines.iter().any(|line| romaji::is_japanese(&line.text)));
    let reader = is_japanese.then(romaji::Reader::open);
    for line in open.iter_mut().flat_map(|lines| lines.iter_mut()) {
        line.latin = if korean::is_korean(&line.text) {
            Some(korean::latin(&line.text))
        } else {
            reader.as_ref().and_then(|reader| reader.read(&line.text))
        };
    }
    !open.is_empty()
}

fn forget_oldest() {
    let Ok(files) = std::fs::read_dir(store::path(FOLDER)) else { return };
    let mut files: Vec<_> = files
        .flatten()
        .map(|file| (file.metadata().and_then(|about| about.modified()).unwrap_or(SystemTime::UNIX_EPOCH), file.path()))
        .collect();
    files.sort();
    let too_many = files.len().saturating_sub(MAX_KEPT);
    for (_, path) in &files[..too_many] {
        let _ = std::fs::remove_file(path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(synced: Option<&str>, plain: Option<&str>) -> Match {
        let (title, artist) = ("Night Drive".into(), "Sample Artist".into());
        let record = Record { id: 7, title, artist, duration: 200.0, synced: synced.map(Into::into), plain: plain.map(Into::into) };
        Ranked { record, is_sure: true }.into()
    }

    #[test]
    fn takes_the_lines_with_times_when_there_are_any() {
        let timed = found(Some("[00:02.00] one"), Some("one"));
        assert_eq!((timed.synced, timed.lines), (true, vec![Line::new(2.0, "one")]));
        for broken in [None, Some(""), Some("no times in here")] {
            let untimed = found(broken, Some("one\n\ntwo "));
            let words: Vec<_> = untimed.lines.iter().map(|line| line.text.as_str()).collect();
            assert_eq!((untimed.synced, words), (false, vec!["one", "", "two"]));
        }
    }

    #[test]
    fn spells_out_japanese_and_korean_once() {
        let mut matches = [
            found(Some("[00:01.00] one"), None),
            found(Some("[00:01.00] 僕の歌\n[00:02.00] oh, yeah"), None),
            found(Some("[00:01.00] 내 노래\n[00:02.00] oh, yeah"), None),
        ];
        assert!(spell_out(&mut matches));
        let latin = |found: &Match| found.lines.iter().map(|line| line.latin.clone().unwrap_or_default()).collect::<Vec<_>>();
        assert_eq!(latin(&matches[0]), [""]);
        assert_eq!(latin(&matches[1]), ["boku no uta", ""]);
        assert_eq!(latin(&matches[2]), ["nae norae", ""]);
        assert!(!spell_out(&mut matches), "the next time they are there already");
    }

    #[test]
    fn looks_again_sooner_when_there_was_nothing() {
        let day = 24 * 60 * 60;
        let nothing = Kept { at: 1000, matches: Vec::new() };
        assert!(is_fresh(&nothing, 1000 + day - 1) && !is_fresh(&nothing, 1000 + day));
        let something = Kept { at: 1000, matches: vec![found(None, Some("x"))] };
        assert!(is_fresh(&something, 1000 + 29 * day) && !is_fresh(&something, 1000 + 31 * day));
        assert!(!is_fresh(&Kept::default(), 1_800_000_000));
    }
}
