//! Which of the lyrics that were found belong to the song, the best first.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use super::title::{self, Wanted};

/// A record of LRCLIB, as far as it matters here.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Record {
    pub id: u64,
    #[serde(rename = "trackName")]
    pub title: String,
    #[serde(rename = "artistName")]
    pub artist: String,
    pub duration: f64,
    #[serde(rename = "syncedLyrics", default)]
    pub synced: Option<String>,
    #[serde(rename = "plainLyrics", default)]
    pub plain: Option<String>,
}

/// An answer of LRCLIB. Some of its records lack a length or a name, those are of no use.
pub fn read(answer: &str) -> serde_json::Result<Vec<Record>> {
    let records: Vec<serde_json::Value> = serde_json::from_str(answer)?;
    Ok(records.into_iter().filter_map(|record| serde_json::from_value(record).ok()).collect())
}

pub struct Ranked {
    pub record: Record,
    /// Both the name and the artist fit: no need to search on.
    pub is_sure: bool,
}

/// Two lengths that differ by less are the same recording.
const SAME_LENGTH_S: f64 = 2.5;
/// Shorter than this is a clip that somebody made, not the song.
const SHORTEST_S: f64 = 30.0;
/// How much of a name has to be the same.
const FITS: f64 = 0.7;

/// `duration`: how long the song that plays is, 0 when the player does not say.
pub fn rank(records: Vec<Record>, wanted: &Wanted, duration: f64) -> Vec<Ranked> {
    let mut found: Vec<(f64, Ranked)> = Vec::new();
    for record in usable(records) {
        let names: Vec<String> = title::names(&record.title).into_iter().filter(|name| !is_artist(name, &record.artist)).collect();
        let (fit, part) = wanted
            .parts
            .iter()
            .map(|part| (names.iter().map(|name| likeness(name, part)).fold(0.0, f64::max), part))
            .fold((0.0, None), |best: (f64, Option<&String>), (fit, part)| if fit > best.0 { (fit, Some(part)) } else { best });
        if fit < FITS {
            continue;
        }
        let mut others = wanted.parts.iter().filter(|other| Some(*other) != part).chain(Some(&wanted.artist));
        let by_them = others.any(|name| is_artist(name, &record.artist));
        let score = fit * 50.0 + if by_them { 30.0 } else { 0.0 } + if record.synced.is_some() { 20.0 } else { 0.0 };
        found.push((score, Ranked { record, is_sure: by_them && fit > 0.9 }));
    }

    // A cover often has another length than the song, and its title may not say whose song it is.
    // What most of the records have is then the original.
    let agree = |same: &dyn Fn(&Record) -> bool| found.iter().filter(|(_, ranked)| same(&ranked.record)).count();
    let usual: Vec<f64> = found
        .iter()
        .map(|(_, Ranked { record, .. })| {
            let apart = (record.duration - duration).abs();
            let length = if apart <= SAME_LENGTH_S {
                15.0 - apart
            } else {
                // Close is better than far, but what matters is how many have this length.
                let most = agree(&|other| (other.duration - record.duration).abs() <= SAME_LENGTH_S);
                10.0 * most as f64 / found.len() as f64
            };
            let artist = agree(&|other| is_artist(&other.artist, &record.artist));
            length + 10.0 * artist as f64 / found.len() as f64
        })
        .collect();
    for ((score, _), more) in found.iter_mut().zip(usual) {
        *score += more;
    }
    found.sort_by(|a, b| b.0.total_cmp(&a.0));
    once_each(found.into_iter().map(|(_, ranked)| ranked).collect())
}

/// For a text that somebody typed: as LRCLIB ordered them, those with times first.
pub fn typed(records: Vec<Record>) -> Vec<Ranked> {
    let mut found: Vec<Ranked> = usable(records).map(|record| Ranked { record, is_sure: false }).collect();
    found.sort_by_key(|ranked| ranked.record.synced.is_none());
    once_each(found)
}

fn usable(records: Vec<Record>) -> impl Iterator<Item = Record> {
    let has_words = |text: &Option<String>| text.as_ref().is_some_and(|text| !text.trim().is_empty());
    records.into_iter().filter(move |record| record.duration >= SHORTEST_S && (has_words(&record.synced) || has_words(&record.plain)))
}

fn once_each(ranked: Vec<Ranked>) -> Vec<Ranked> {
    let mut kept: Vec<Ranked> = Vec::new();
    for next in ranked {
        let is_listed = kept.iter().any(|Ranked { record, .. }| {
            words(&record.title) == words(&next.record.title)
                && words(&record.artist) == words(&next.record.artist)
                && (record.duration - next.record.duration).abs() <= 1.0
                && record.synced.is_some() == next.record.synced.is_some()
        });
        if !is_listed {
            kept.push(next);
        }
    }
    kept
}

/// "KAJAWI" and "Kajawi Official" are the same people.
fn is_artist(name: &str, artist: &str) -> bool {
    let (name, artist) = (words(name), words(artist));
    !name.is_empty() && !artist.is_empty() && (name.is_subset(&artist) || artist.is_subset(&name))
}

/// 1 for the same name, 0 for one that has nothing in common.
fn likeness(a: &str, b: &str) -> f64 {
    let (a, b) = (words(a), words(b));
    let all = a.union(&b).count();
    if all == 0 { 0.0 } else { a.intersection(&b).count() as f64 / all as f64 }
}

/// The words without signs, in small letters. Japanese has no spaces between words, so there every
/// pair of letters counts as one.
fn words(text: &str) -> HashSet<String> {
    let text = title::simple(text).to_lowercase();
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .flat_map(|word| {
            let letters: Vec<char> = word.chars().collect();
            if letters.len() < 2 || letters.iter().all(|c| (*c as u32) < 0x2e80) {
                vec![word.to_string()]
            } else {
                letters.windows(2).map(|pair| pair.iter().collect()).collect()
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::super::title::wanted;
    use super::*;

    fn record(id: u64, title: &str, artist: &str, duration: f64) -> Record {
        Record { id, title: title.into(), artist: artist.into(), duration, synced: Some("[00:01.00] x".into()), plain: Some("x".into()) }
    }
    fn ids(records: Vec<Record>, title: &str, artist: &str, duration: f64) -> Vec<u64> {
        rank(records, &wanted(title, artist), duration).iter().map(|ranked| ranked.record.id).collect()
    }

    #[test]
    fn the_length_picks_the_version() {
        let records = vec![record(1, "Hati-Hati di Jalan", "Tulus", 261.0), record(2, "Hati-Hati di Jalan", "Tulus", 242.0), record(3, "Hati-hati di jalan", "Tulus", 4.0)];
        assert_eq!(ids(records.clone(), "Tulus - Hati-Hati di Jalan (Official Lyric Video)", "Tulus", 242.0), [2, 1]);
        assert_eq!(ids(records, "Tulus - Hati-Hati di Jalan (Official Music Video)", "Tulus", 262.0), [1, 2]);
    }

    #[test]
    fn a_cover_of_another_length_gets_the_usual_one() {
        let records = vec![
            record(1, "Menteri Durmagati", "KAJAWI", 300.0),
            record(2, "Menteri Durmagati", "KAJAWI", 243.0),
            record(3, "Menteri Durmagati", "Kajawi Official", 244.0),
            record(4, "Menteri Durmagati", "KAJAWI", 4.0),
        ];
        let found = ids(records, "MENTERI DURMAGATI - KAJAWI / Cover by First Singer & Second Singer", "First Singer", 271.0);
        assert!([2, 3].contains(&found[0]), "{found:?}");
        assert!(!found.contains(&4), "a few seconds are never the song: {found:?}");
    }

    #[test]
    fn the_same_name_by_somebody_else_comes_after() {
        let records = vec![record(1, "アオイハル", "Conton Candy", 178.0), record(2, "アオイハル", "ミセカイ", 181.0)];
        assert_eq!(ids(records, "【Cover】ミセカイ - アオイハル", "Somebody", 178.0), [2, 1]);
    }

    #[test]
    fn a_cover_that_names_nobody_gets_the_one_who_has_it_most() {
        let records = vec![record(1, "夜に駆ける", "Raon", 264.2), record(2, "夜に駆ける", "YOASOBI", 261.0), record(3, "夜に駆ける", "YOASOBI, Ayase", 258.0)];
        let found = rank(records, &wanted("【歌ってみた】夜に駆ける", "Somebody"), 262.0);
        assert_eq!((found[0].record.id, found[0].is_sure), (2, false));
    }

    #[test]
    fn of_two_that_fit_the_closer_one() {
        let records = vec![record(1, "Night Drive", "Sample Artist", 202.0), record(2, "Night Drive", "Sample Artist", 200.0)];
        assert_eq!(ids(records, "Night Drive", "Sample Artist", 200.2), [2, 1]);
    }

    #[test]
    fn an_answer_may_have_holes() {
        let answer = r#"[{"id":1,"trackName":"A","artistName":"B","duration":null,"plainLyrics":"x"},{"id":2,"trackName":null},
            {"id":3,"trackName":"Night Drive","artistName":"Sample Artist","duration":200.5,"plainLyrics":"x","syncedLyrics":null,"lyricsfile":"y"}]"#;
        let ids: Vec<u64> = read(answer).unwrap().iter().map(|record| record.id).collect();
        assert_eq!(ids, [3]);
        assert!(read("Bad gateway").is_err());
    }

    #[test]
    fn something_else_altogether_is_left_out() {
        let records = vec![record(1, "Night Driver", "Other", 200.0), record(2, "Drive", "Other", 200.0), record(3, "Night Drive", "Sample Artist", 200.0)];
        assert_eq!(ids(records, "Night Drive", "Sample Artist", 200.0), [3]);
    }

    #[test]
    fn lyrics_with_times_come_first() {
        let mut untimed = record(1, "Night Drive", "Sample Artist", 200.0);
        untimed.synced = None;
        assert_eq!(ids(vec![untimed, record(2, "Night Drive", "Sample Artist", 206.0)], "Night Drive", "Sample Artist", 200.0), [2, 1]);
    }

    #[test]
    fn titles_with_the_artist_in_them() {
        let records = vec![record(1, "TULUS - Hati-Hati di Jalan (Official Lyric Video)", "Tulus", 242.0)];
        assert_eq!(ids(records, "Hati-Hati di Jalan", "Tulus", 242.0), [1]);
    }

    #[test]
    fn sure_only_with_the_artist() {
        let found = |title: &str, artist: &str| rank(vec![record(1, "Night Drive", "Sample Artist", 200.0)], &wanted(title, artist), 200.0)[0].is_sure;
        assert!(found("Night Drive", "Sample Artist"));
        assert!(found("Sample Artist - Night Drive", "A Channel"));
        assert!(!found("Night Drive", "A Channel"));
    }

    #[test]
    fn the_same_lyrics_are_listed_once() {
        let records = vec![record(1, "Night Drive", "Sample Artist", 200.0), record(2, "Night Drive", "sample artist", 200.4), record(3, "Night Drive", "Sample Artist", 230.0)];
        assert_eq!(ids(records, "Night Drive", "Sample Artist", 200.0), [1, 3]);
    }
}
