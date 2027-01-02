//! Files to a phone and back by QR code: no app, no cable, nothing leaves the local network.
//!
//!   windland share send <files> <lang>    see picked.rs for <files>
//!   windland share receive <lang>         takes files into the Downloads folder, and puts them on the shelf
//!   windland launcher copied              { ok, files: [{ id, name, size, kind }] }
//!
//! One JSON line per change, for the card below the clock (zebar/src/toast/ShareCard.tsx):
//!   { ok, state: "ready", files: [{ name, size, kind }], addresses: [{ ip, kind, url }] }
//!   { ok, state: "opened" | "playing" | "moving" | "done" | "failed", name, done, total }
//!     a file from the phone also has its kind; once it is here its id in Downloads, and `was`, its
//!     name on the way, when that one was taken
//!   { ok, state: "picture", name, url }   what a photo looks like, as soon as Windows has it
//!   { ok, state: "clock", closes }        when it closes by itself (Unix ms), null while files move
//!   { ok, state: "closed", reason: "stopped" | "idle" | "blocked" }
//!
//! With WINDLAND_SHARE_LOCAL set, only this PC can reach it, to try it out without opening anything.
//!
//! Runs until it is told to stop (any line on stdin), the bar is gone, or the phone is done with
//! it. What the phone talks to is in share/server.rs, with what keeps it safe.

use std::collections::HashSet;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{RecvTimeoutError, channel};
use std::time::Duration;

use base64::Engine;
use serde_json::{Value, json};

use crate::{clipboard, downloads, lan, launcher, lifetime, output, picked, pictures, shelf};
use picked::describe;
use pages::Lang;
use server::{Event, File, Limits, Offer, Session};

mod http;
pub mod names;
mod pages;
mod server;

/// Nobody has used it for this long: it closes.
const IDLE: Duration = Duration::from_secs(5 * 60);
/// Sooner once the phone has every file, or has sent some.
const IDLE_AFTER_SENDING: Duration = Duration::from_secs(20);
const IDLE_AFTER_RECEIVING: Duration = Duration::from_secs(60);
const MAX_SENT: usize = 50;
/// The card shows a few files; the others can do without a picture.
const MAX_PICTURES: usize = 12;
/// The clock on the card may be this far off.
const CLOCK_MS: i64 = 900;
const LIMITS: Limits = Limits { file_bytes: 4 * 1024 * 1024 * 1024, files: 200 };

pub fn run(args: &[&str]) {
    let (what, lang) = match args {
        [what @ .., lang] => (what, Lang::named(lang)),
        [] => (args, None),
    };
    let Some(lang) = lang else { return output::print_error("usage: windland share send ...|receive <en|id>") };
    let paths = match what {
        ["send", what @ ..] => picked::paths(what).map(only_files),
        ["receive"] => return start(Offer::Inbox { folder: downloads::folder(), limits: LIMITS }, lang),
        _ => return output::print_error("unknown action"),
    };
    match paths {
        Ok(paths) if paths.is_empty() => output::print_error(if what.contains(&"copied") { "share-nothing-copied" } else { "share-folder" }),
        Ok(paths) => start(Offer::Files(named(paths)), lang),
        Err(error) => output::print_error(&error),
    }
}

pub fn print_copied() {
    let about = |file: &File| {
        let mut about = describe(&file.path, &file.name);
        about["id"] = launcher::app_id(&file.path.to_string_lossy()).into();
        about
    };
    println!("{}", json!({ "ok": true, "files": named(copied()).iter().map(about).collect::<Vec<_>>() }));
}

pub fn copied() -> Vec<PathBuf> {
    only_files(clipboard::copied_files())
}

/// A folder would have to be packed first.
fn only_files(paths: Vec<PathBuf>) -> Vec<PathBuf> {
    paths.into_iter().filter(|path| path.is_file()).take(MAX_SENT).collect()
}

/// Two of the same name from two folders become "a.wav" and "a (2).wav", as they will on the phone.
fn named(paths: Vec<PathBuf>) -> Vec<File> {
    let mut taken = HashSet::new();
    paths
        .into_iter()
        .map(|path| {
            let own = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
            let name = (1..).map(|n| names::numbered(&own, n)).find(|name| taken.insert(name.to_lowercase())).unwrap_or(own);
            File { path, name }
        })
        .collect()
}

/// Tells what they look like, without making the code wait for it.
fn show_pictures(of: Vec<(String, PathBuf)>) {
    std::thread::spawn(move || {
        for (name, path) in of.into_iter().filter(|(_, path)| pictures::has_one(path)).take(MAX_PICTURES) {
            if let Some(url) = pictures::of(&path) {
                lifetime::print_line(&json!({ "ok": true, "state": "picture", "name": name, "url": url }).to_string());
            }
        }
    });
}

fn networks() -> Vec<lan::Address> {
    if std::env::var_os("WINDLAND_SHARE_LOCAL").is_some() {
        return vec![lan::Address { ip: std::net::Ipv4Addr::LOCALHOST, kind: "ethernet" }];
    }
    lan::here()
}

fn start(offer: Offer, lang: Lang) {
    let Some(token) = token() else { return output::print_error("no random numbers from Windows") };
    let (offered, inbox) = match &offer {
        Offer::Files(files) => (files.iter().map(|file| describe(&file.path, &file.name)).collect(), None),
        Offer::Inbox { folder, .. } => (Vec::new(), Some(folder.clone())),
    };
    let to_show: Vec<_> = match &offer {
        Offer::Files(files) => files.iter().map(|file| (file.name.clone(), file.path.clone())).collect(),
        Offer::Inbox { .. } => Vec::new(),
    };
    let wanted = offered.len();
    let (tell, events) = channel();
    let session = Session::new(token.clone(), offer, lang, tell);

    let mut addresses = Vec::new();
    for lan::Address { ip, kind } in networks() {
        // Each on a port of its own that Windows picks; only on this address, not on all of them.
        let Ok(listener) = TcpListener::bind((ip, 0)) else { continue };
        let Ok(at) = listener.local_addr() else { continue };
        addresses.push(json!({ "ip": ip, "kind": kind, "url": format!("http://{at}/{token}") }));
        session.listen(listener);
    }
    if addresses.is_empty() {
        return output::print_error("share-no-network");
    }
    let mut last = String::new();
    lifetime::print_if_changed(&mut last, json!({ "ok": true, "state": "ready", "files": offered, "addresses": addresses }).to_string());
    show_pictures(to_show);

    let is_over = lifetime::told_to_stop();
    let mut progress = Progress::default();
    let mut clock = Clock::default();
    let reason = loop {
        match events.recv_timeout(Duration::from_millis(500)) {
            Ok(Event::Blocked) => break "blocked",
            Ok(event) => {
                progress.note(&event);
                let file = arrived(&event, inbox.as_deref());
                // Before the card hears of it: the bar looks at the shelf right then.
                if let Some((_, path)) = &file {
                    shelf::keep(path);
                }
                lifetime::print_if_changed(&mut last, line(&event, inbox.as_deref()));
                if let Some(file) = file {
                    show_pictures(vec![file]);
                }
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break "stopped",
        }
        if is_over() {
            break "stopped";
        }
        let patience = progress.patience(wanted);
        if session.is_idle(patience) {
            break "idle";
        }
        let closes = session.quiet_for().map(|quiet| now_ms() + patience.saturating_sub(quiet).as_millis() as i64);
        if clock.moved(closes) {
            lifetime::print_line(&json!({ "ok": true, "state": "clock", "closes": closes }).to_string());
        }
    };
    session.stop();
    // What was under way cleans up after itself first.
    for _ in 0..30 {
        if !session.is_moving() {
            break;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    lifetime::print_line(&json!({ "ok": true, "state": "closed", "reason": reason }).to_string());
}

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

/// What the card was told about when it closes.
#[derive(Default)]
struct Clock(Option<Option<i64>>);

impl Clock {
    /// Whether the card has to know: it counts down by itself.
    fn moved(&mut self, closes: Option<i64>) -> bool {
        let is_same = match (self.0, closes) {
            (Some(Some(told)), Some(closes)) => (told - closes).abs() < CLOCK_MS,
            (Some(told), closes) => told == closes,
            (None, _) => false,
        };
        if !is_same {
            self.0 = Some(closes);
        }
        !is_same
    }
}

/// What the phone has done so far, to know when it is done.
#[derive(Default)]
struct Progress {
    done: HashSet<String>,
    played: bool,
}

impl Progress {
    fn note(&mut self, event: &Event) {
        match event {
            Event::Done { name, .. } => {
                self.done.insert(name.clone());
            }
            Event::Playing { .. } => self.played = true,
            _ => {}
        }
    }

    /// `wanted`: how many files there are to fetch, 0 when the phone sends them.
    fn patience(&self, wanted: usize) -> Duration {
        match (self.done.len(), wanted) {
            (0, _) => IDLE,
            // A player fetches the next piece of a song when it gets there.
            _ if self.played => IDLE,
            (_, 0) => IDLE_AFTER_RECEIVING,
            (done, wanted) if done >= wanted => IDLE_AFTER_SENDING,
            _ => IDLE,
        }
    }
}

/// A file from the phone that is all here: its name, and where it is.
fn arrived(event: &Event, inbox: Option<&Path>) -> Option<(String, PathBuf)> {
    match (event, inbox) {
        (Event::Done { name, .. }, Some(folder)) => Some((name.clone(), folder.join(name))),
        _ => None,
    }
}

/// A file from the phone also gets its kind, and its id in the Downloads list to show it in its folder.
fn line(event: &Event, inbox: Option<&Path>) -> String {
    let mut line = json!({ "ok": true });
    if let (Some(line), Ok(Value::Object(event))) = (line.as_object_mut(), serde_json::to_value(event)) {
        line.extend(event);
    }
    if let (Event::Moving { name, .. } | Event::Done { name, .. }, Some(_)) = (event, inbox) {
        line["kind"] = downloads::kind_of(name).into();
    }
    if let Some((_, path)) = arrived(event, inbox) {
        line["id"] = downloads::id_for(&path).into();
    }
    line.to_string()
}

/// 128 bits from Windows' own generator, as 22 characters that fit in an address.
fn token() -> Option<String> {
    use windows_sys::Win32::Security::Cryptography::{BCRYPT_USE_SYSTEM_PREFERRED_RNG, BCryptGenRandom};
    let mut bits = [0u8; 16];
    // SAFETY: Windows writes as many bytes as it is told, which is all of the buffer.
    let status = unsafe { BCryptGenRandom(std::ptr::null_mut(), bits.as_mut_ptr(), bits.len() as u32, BCRYPT_USE_SYSTEM_PREFERRED_RNG) };
    (status == 0).then(|| base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bits))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn done(name: &str) -> Event {
        Event::Done { name: name.into(), was: None }
    }

    #[test]
    fn closes_soon_after_the_last_file() {
        let mut progress = Progress::default();
        progress.note(&Event::Opened);
        assert_eq!(progress.patience(2), IDLE);
        progress.note(&done("a.wav"));
        progress.note(&done("a.wav")); // the same one again
        assert_eq!(progress.patience(2), IDLE);
        progress.note(&done("b.wav"));
        assert_eq!(progress.patience(2), IDLE_AFTER_SENDING);
        assert_eq!(progress.patience(0), IDLE_AFTER_RECEIVING);
    }

    #[test]
    fn two_files_of_one_name_get_their_own() {
        let files = named([r"D:\Mix.wav", r"D:\mix.wav", r"D:\cover.png"].map(PathBuf::from).to_vec());
        let names: Vec<_> = files.iter().map(|file| file.name.as_str()).collect();
        if cfg!(windows) {
            assert_eq!(names, ["Mix.wav", "mix (2).wav", "cover.png"]);
        }
    }

    #[test]
    fn the_clock_is_told_only_when_it_jumps() {
        let mut clock = Clock::default();
        assert!(clock.moved(Some(300_000)));
        assert!(!clock.moved(Some(300_400)), "it counts down by itself");
        assert!(clock.moved(None), "a file is on its way");
        assert!(!clock.moved(None));
        assert!(clock.moved(Some(320_000)));
        assert!(clock.moved(Some(40_000)), "the last file has arrived");
    }

    #[test]
    fn a_song_that_plays_keeps_it_open() {
        let mut progress = Progress::default();
        progress.note(&Event::Playing { name: "a.wav".into() });
        progress.note(&done("a.wav"));
        assert_eq!(progress.patience(1), IDLE);
    }

    #[test]
    fn lines_for_the_card() {
        assert_eq!(line(&Event::Opened, None), r#"{"ok":true,"state":"opened"}"#);
        let moving = Event::Moving { name: "a.wav".into(), done: 5, total: 10 };
        assert_eq!(line(&moving, None), r#"{"ok":true,"state":"moving","name":"a.wav","done":5,"total":10}"#);
        assert_eq!(line(&done("a.wav"), None), r#"{"ok":true,"state":"done","name":"a.wav"}"#);
        let received = line(&done("a.wav"), Some(Path::new(r"C:\Downloads")));
        assert!(received.contains(r#""id":""#) && received.contains(r#""kind":"audio""#), "{received}");
    }

    #[test]
    fn only_what_comes_from_the_phone_arrives() {
        let downloads = Path::new("Downloads");
        assert_eq!(arrived(&done("a.wav"), Some(downloads)), Some(("a.wav".into(), downloads.join("a.wav"))));
        assert_eq!(arrived(&done("a.wav"), None), None, "the phone took it from here");
        assert_eq!(arrived(&Event::Moving { name: "a.wav".into(), done: 5, total: 10 }, Some(downloads)), None);
    }

    #[test]
    fn every_token_is_new() {
        let (a, b) = (token().unwrap(), token().unwrap());
        assert_eq!(a.len(), 22);
        assert_ne!(a, b);
    }
}
