//! `windland devices watch`: small news about this PC, one JSON line each. Every kind can be
//! turned off in settings.json (devices).
//!
//!   { ok, kind: "internet", isOn, away }             gone for a while, or back after `away` seconds
//!   { ok, kind: "sound", name }                      it comes out of something else now
//!   { ok, kind: "drive", isHere, letter, name, free, size }    plugged in, or gone; bytes
//!   { ok, kind: "charger", isIn, percent }
//!
//! `windland devices open <letter>`: a drive, in Arke or else in Explorer.

use std::time::{Duration, Instant};

use serde_json::{Value, json};

use crate::{files, lifetime, output, settings};

mod system;

const LOOK_EVERY: Duration = Duration::from_secs(2);
/// Wi-Fi that changes over is back sooner.
const OFFLINE_FOR: Duration = Duration::from_secs(8);

pub fn run(args: &[&str]) {
    match args {
        ["watch"] => watch(),
        ["open", letter] if letter.len() == 1 && letter.as_bytes()[0].is_ascii_uppercase() => match files::open_folder(&format!(r"{letter}:\")) {
            Ok(()) => println!("{}", json!({ "ok": true })),
            Err(error) => output::print_error(&error),
        },
        _ => output::print_error("usage: windland devices watch|open <letter>"),
    }
}

fn watch() {
    let wanted = settings::load().devices;
    lifetime::print_line(&json!({ "ok": true, "kind": "watching" }).to_string());
    lifetime::exit_with_parent();
    let mut news = News::new(system::look());
    loop {
        std::thread::sleep(LOOK_EVERY);
        for line in news.next(system::look(), Instant::now()) {
            let is_wanted = match line["kind"].as_str() {
                Some("internet") => wanted.internet,
                Some("sound") => wanted.sound,
                Some("drive") => wanted.drives,
                _ => wanted.charger,
            };
            if is_wanted && !lifetime::print_line(&line.to_string()) {
                return;
            }
        }
    }
}

/// What there is at one moment.
#[derive(Clone, Default)]
struct Seen {
    is_online: bool,
    /// The speakers or headphones that Windows plays through.
    sound: Option<String>,
    drives: Vec<Drive>,
    /// None without a battery.
    is_charging: Option<bool>,
    percent: u8,
}

#[derive(Clone, PartialEq)]
struct Drive {
    letter: char,
    name: String,
    free: u64,
    size: u64,
}

/// Something that now and then is something else for a moment: new once it is seen twice.
struct Steady<T> {
    known: T,
    next: Option<T>,
}

impl<T: PartialEq + Clone> Steady<T> {
    fn new(known: T) -> Self {
        Steady { known, next: None }
    }

    /// What it was before, when it has changed.
    fn changed(&mut self, seen: &T) -> Option<T> {
        if *seen == self.known {
            self.next = None;
            return None;
        }
        if self.next.replace(seen.clone()).as_ref() != Some(seen) {
            return None;
        }
        self.next = None;
        Some(std::mem::replace(&mut self.known, seen.clone()))
    }
}

struct News {
    sound: Steady<Option<String>>,
    is_charging: Steady<Option<bool>>,
    drives: Vec<Drive>,
    offline_since: Option<Instant>,
    is_told: bool,
}

impl News {
    fn new(seen: Seen) -> Self {
        News { sound: Steady::new(seen.sound), is_charging: Steady::new(seen.is_charging), drives: seen.drives, offline_since: None, is_told: false }
    }

    fn next(&mut self, seen: Seen, now: Instant) -> Vec<Value> {
        let mut news = Vec::new();
        if seen.is_online {
            let since = self.offline_since.take();
            if let Some(since) = since.filter(|_| std::mem::take(&mut self.is_told)) {
                news.push(json!({ "ok": true, "kind": "internet", "isOn": true, "away": (now - since).as_secs() }));
            }
        } else {
            let since = *self.offline_since.get_or_insert(now);
            if !self.is_told && now - since >= OFFLINE_FOR {
                self.is_told = true;
                news.push(json!({ "ok": true, "kind": "internet", "isOn": false, "away": 0 }));
            }
        }
        if self.sound.changed(&seen.sound).flatten().is_some()
            && let Some(name) = &seen.sound
        {
            news.push(json!({ "ok": true, "kind": "sound", "name": name }));
        }
        if self.is_charging.changed(&seen.is_charging).flatten().is_some()
            && let Some(is_in) = seen.is_charging
        {
            news.push(json!({ "ok": true, "kind": "charger", "isIn": is_in, "percent": seen.percent }));
        }
        let is_in = |drives: &[Drive], letter: char| drives.iter().any(|drive| drive.letter == letter);
        let came = seen.drives.iter().filter(|drive| !is_in(&self.drives, drive.letter)).map(|drive| (drive, true));
        let went = self.drives.iter().filter(|drive| !is_in(&seen.drives, drive.letter)).map(|drive| (drive, false));
        for (drive, is_here) in came.chain(went) {
            news.push(json!({ "ok": true, "kind": "drive", "isHere": is_here, "letter": drive.letter, "name": drive.name, "free": drive.free, "size": drive.size }));
        }
        self.drives = seen.drives;
        news
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seen(is_online: bool, sound: &str, letters: &str, is_charging: bool) -> Seen {
        let drives = letters.chars().map(|letter| Drive { letter, name: "USB".into(), free: 1, size: 2 }).collect();
        Seen { is_online, sound: Some(sound.into()), drives, is_charging: Some(is_charging), percent: 80 }
    }

    /// The kinds of news from a row of looks, two seconds apart.
    fn kinds(looks: &[Seen]) -> Vec<String> {
        let start = Instant::now();
        let mut news = News::new(looks[0].clone());
        let all = looks.iter().enumerate().skip(1).flat_map(|(n, look)| news.next(look.clone(), start + LOOK_EVERY * n as u32));
        all.map(|line| ["isOn", "isHere", "isIn"].iter().find_map(|key| line.get(key)).map_or(line["kind"].to_string(), |is| format!("{} {is}", line["kind"]))).collect()
    }

    #[test]
    fn says_what_changed_once_it_stays() {
        let (usual, other) = (seen(true, "Speakers", "", true), seen(true, "Headphones", "", false));
        assert!(kinds(&[usual.clone(), usual.clone(), usual.clone()]).is_empty());
        assert!(kinds(&[usual.clone(), other.clone(), usual.clone()]).is_empty(), "only for a moment");
        assert_eq!(kinds(&[usual.clone(), other.clone(), other.clone(), other]), [r#""sound""#, r#""charger" false"#]);
    }

    #[test]
    fn a_drive_comes_and_goes() {
        let (without, with) = (seen(true, "Speakers", "", true), seen(true, "Speakers", "E", true));
        assert_eq!(kinds(&[without.clone(), with.clone(), with, without]), [r#""drive" true"#, r#""drive" false"#]);
    }

    #[test]
    fn a_short_gap_in_the_internet_is_no_news() {
        let (on, off) = (seen(true, "Speakers", "", true), seen(false, "Speakers", "", true));
        let gap = |looks: usize| {
            let mut all = vec![on.clone()];
            all.extend(std::iter::repeat_n(off.clone(), looks));
            all.push(on.clone());
            kinds(&all)
        };
        assert!(gap(3).is_empty());
        assert_eq!(gap(8), [r#""internet" false"#, r#""internet" true"#]);
    }
}
