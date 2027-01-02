//! Lyrics with times ("LRC"): `[mm:ss.xx] words`, one line after the other.

use std::sync::LazyLock;

use regex::Regex;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Line {
    /// Seconds into the song.
    pub at: f64,
    /// Empty where nobody sings.
    pub text: String,
    /// A Japanese or Korean line in Latin letters (romaji.rs, korean.rs).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub latin: Option<String>,
}

impl Line {
    pub fn new(at: f64, text: impl Into<String>) -> Self {
        Self { at, text: text.into(), latin: None }
    }
}

static TIMED: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\s*((?:\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]\s*)+)(.*)$").unwrap());
static TIME: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]").unwrap());
static OFFSET: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)^\s*\[offset:\s*([+-]?\d{1,6})\s*\]").unwrap());
/// Some files also have a time for every word.
static WORD_TIME: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>").unwrap());

pub fn parse(text: &str) -> Vec<Line> {
    // Milliseconds; a positive one means that everything is sung sooner.
    let offset: i64 = text.lines().find_map(|line| OFFSET.captures(line)).and_then(|found| found[1].parse().ok()).unwrap_or(0);
    let mut lines = Vec::new();
    for line in text.lines() {
        let Some(found) = TIMED.captures(line) else { continue };
        let words = WORD_TIME.replace_all(&found[2], " ").split_whitespace().collect::<Vec<_>>().join(" ");
        for time in TIME.captures_iter(&found[1]) {
            let number = |index: usize| time.get(index).and_then(|digits| digits.as_str().parse::<i64>().ok()).unwrap_or(0);
            // ".5" is half a second, ".05" is not.
            let fraction = number(3) * 10_i64.pow(3 - time.get(3).map_or(3, |digits| digits.len() as u32));
            let at = (number(1) * 60_000 + number(2) * 1000 + fraction - offset).max(0);
            lines.push(Line::new(at as f64 / 1000.0, words.as_str()));
        }
    }
    lines.sort_by(|a, b| a.at.total_cmp(&b.at));
    lines
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lines(text: &str) -> Vec<(f64, String)> {
        parse(text).into_iter().map(|line| (line.at, line.text)).collect()
    }
    fn line(at: f64, text: &str) -> (f64, String) {
        (at, text.to_string())
    }

    #[test]
    fn times_and_words() {
        assert_eq!(lines("[00:01.50] first\n[01:02.25] second"), [line(1.5, "first"), line(62.25, "second")]);
        assert_eq!(lines("[00:01]no fraction\r\n[00:02.5]one digit\n[00:03.123]three"), [line(1.0, "no fraction"), line(2.5, "one digit"), line(3.123, "three")]);
    }

    #[test]
    fn a_pause_is_an_empty_line() {
        assert_eq!(lines("[00:01.00] words\n[00:05.00]\n[00:09.00] more"), [line(1.0, "words"), line(5.0, ""), line(9.0, "more")]);
    }

    #[test]
    fn a_line_that_comes_back_has_more_than_one_time() {
        assert_eq!(lines("[00:30.00][00:10.00] again\n[00:20.00] between"), [line(10.0, "again"), line(20.0, "between"), line(30.0, "again")]);
    }

    #[test]
    fn what_is_about_the_file_is_left_out() {
        assert_eq!(lines("[ti:Night Drive]\n[ar:Sample]\n[length:03:32]\n[00:01.00] words\nno time at all"), [line(1.0, "words")]);
    }

    #[test]
    fn an_offset_moves_everything() {
        assert_eq!(lines("[offset:+500]\n[00:02.00] earlier"), [line(1.5, "earlier")]);
        assert_eq!(lines("[offset:-500]\n[00:02.00] later\n[00:00.00] x"), [line(0.5, "x"), line(2.5, "later")]);
        assert_eq!(lines("[offset:+5000]\n[00:02.00] never before the start"), [line(0.0, "never before the start")]);
    }

    #[test]
    fn times_of_single_words_are_dropped() {
        assert_eq!(lines("[00:01.00] <00:01.00> one <00:01.50> two"), [line(1.0, "one two")]);
    }
}
