//! `media watch`: instead of the bar asking every few seconds, Windows tells us when something
//! changes, and we print one JSON line per change:
//!   {"type":"timeline","ok":true,"position":..,"duration":..,"playing":..,"rate":..,"canSeek":..}
//!   {"type":"art","ok":true,"title":"..","artist":"..","dataUrl":"data:image/..."}
//!
//! WinRT events arrive on Windows' own background threads. Each handler only sends a small
//! `Change` into a channel; the main thread does the actual reading and printing, so all the
//! work (and all the printing) happens in one place, in order.

use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::time::{Duration, Instant};

use serde::Serialize;
use windows::Foundation::TypedEventHandler;
use windows::Media::Control::GlobalSystemMediaTransportControlsSession as Session;

use super::{Art, app_id, pick, read_art, read_timeline, timeline};
use crate::lifetime;

/// Re-send the position this often while playing: browsers update it rarely, and a fresh
/// anchor keeps the bar's local ticking honest. Paused tracks produce the same line: not sent.
/// Also how soon another app that starts playing is noticed (only the followed app's own
/// events arrive).
const HEARTBEAT: Duration = Duration::from_secs(15);
/// Players fire several events per change (title, then artist, then thumbnail...).
const SETTLE: Duration = Duration::from_millis(150);
/// A browser has the title of a new song about a second before its cover.
const LATE: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, Copy, PartialEq)]
enum Change {
    /// another app became the current media session, or apps opened or closed one
    Session,
    /// play / pause / seek / rate
    Playback,
    /// title, artist or cover
    Track,
}

/// The handlers we registered on one session. Dropping it unregisters them (RAII again).
struct Subscription {
    session: Session,
    tokens: [i64; 3],
}

impl Subscription {
    fn new(session: Session, changes: &Sender<Change>) -> windows::core::Result<Self> {
        // One sender clone per handler: each closure must own what it uses ('static + Send).
        let (a, b, c) = (changes.clone(), changes.clone(), changes.clone());
        let tokens = [
            session.PlaybackInfoChanged(&TypedEventHandler::new(move |_, _| {
                let _ = a.send(Change::Playback);
                Ok(())
            }))?,
            session.TimelinePropertiesChanged(&TypedEventHandler::new(move |_, _| {
                let _ = b.send(Change::Playback);
                Ok(())
            }))?,
            session.MediaPropertiesChanged(&TypedEventHandler::new(move |_, _| {
                let _ = c.send(Change::Track);
                Ok(())
            }))?,
        ];
        Ok(Subscription { session, tokens })
    }
}

impl Drop for Subscription {
    fn drop(&mut self) {
        let [playback, timeline, media] = self.tokens;
        let _ = self.session.RemovePlaybackInfoChanged(playback);
        let _ = self.session.RemoveTimelinePropertiesChanged(timeline);
        let _ = self.session.RemoveMediaPropertiesChanged(media);
    }
}

/// Which covers are news. Until a browser has the one of a new song, Windows still hands out the one
/// of the song before. Then it hands out two: the same once more, but smaller.
#[derive(Default)]
struct Covers {
    sent: Option<Art>,
    /// A new song that came with the cover of the one before, and until when that is not believed.
    /// Afterwards it is: they may be from one album.
    doubted: Option<((String, String), Instant)>,
}

impl Covers {
    fn is_news(&mut self, art: &Art, now: Instant) -> bool {
        let song = |art: &Art| (art.title.clone(), art.artist.clone());
        let doubted = self.doubted.take();
        if let Some(sent) = self.sent.as_ref().filter(|sent| sent.is_like(art)) {
            if song(sent) == song(art) && art.width() <= sent.width() {
                return false;
            }
            if song(sent) != song(art) && art.ok && !art.is_from_file {
                let until = doubted.filter(|(doubted, _)| *doubted == song(art)).map_or(now + LATE, |(_, until)| until);
                if now < until {
                    self.doubted = Some((song(art), until));
                    return false;
                }
            }
        }
        self.sent = Some(art.clone());
        true
    }

    /// When to look again, if nothing happens until then. Once: a player that is gone by then has
    /// nothing to show, and that is for the heartbeat to find out.
    fn patience(&self, now: Instant) -> Option<Duration> {
        self.doubted.as_ref().and_then(|(_, until)| until.checked_duration_since(now))
    }
}

/// `{"type": kind, ...body}`: one struct, flattened, so every line says what it is.
#[derive(Serialize)]
struct Line<T: Serialize> {
    #[serde(rename = "type")]
    kind: &'static str,
    #[serde(flatten)]
    body: T,
}

fn line<T: Serialize>(kind: &'static str, body: T) -> String {
    crate::output::json(&Line { kind, body })
}

fn error_line(kind: &'static str, error: &str) -> String {
    crate::log::error(error);
    line(kind, serde_json::json!({ "ok": false, "error": error }))
}

pub fn run() {
    let manager = match super::manager() {
        Ok(manager) => manager,
        Err(error) => {
            lifetime::print_line(&error_line("timeline", &error.message()));
            return;
        }
    };

    let (sender, changes) = mpsc::channel();
    let on_session = sender.clone();
    // Keep the token alive for the whole run; the handler stays registered until we exit.
    let _session_token = manager.CurrentSessionChanged(&TypedEventHandler::new(move |_, _| {
        let _ = on_session.send(Change::Session);
        Ok(())
    }));
    let on_sessions = sender.clone();
    let _sessions_token = manager.SessionsChanged(&TypedEventHandler::new(move |_, _| {
        let _ = on_sessions.send(Change::Session);
        Ok(())
    }));

    // A new pick in the bar (`media follow`) writes FOLLOW_FILE: look again at once.
    let on_follow = sender.clone();
    let _follow_watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        if event.is_ok_and(|event| event.paths.iter().any(|path| path.ends_with(super::FOLLOW_FILE))) {
            let _ = on_follow.send(Change::Session);
        }
    })
    .and_then(|mut watcher| {
        let file = crate::store::path(super::FOLLOW_FILE);
        if let Some(folder) = file.parent() {
            let _ = std::fs::create_dir_all(folder);
            notify::Watcher::watch(&mut watcher, folder, notify::RecursiveMode::NonRecursive)?;
        }
        Ok(watcher)
    });

    let mut subscription: Option<Subscription> = None;
    // App of the followed session: a different pick (another app started playing) resubscribes.
    let mut followed: Option<String> = None;
    let mut last_timeline = String::new();
    let mut covers = Covers::default();
    let mut pending = vec![Change::Session];
    let mut started = false;

    loop {
        let picked = pick(&manager).ok().flatten();
        let picked_app = picked.as_ref().and_then(app_id);
        if pending.contains(&Change::Session) || picked_app != followed {
            // Dropping the old subscription unregisters its handlers.
            subscription = picked.and_then(|s| Subscription::new(s, &sender).ok());
            followed = picked_app;
            pending.push(Change::Session); // so the new app's cover is sent below
        }

        let timeline_line = match &subscription {
            Some(sub) => match read_timeline(&sub.session) {
                Ok(read) => line("timeline", read.live(timeline::now_ticks())),
                Err(error) => error_line("timeline", &error.message()),
            },
            None => error_line("timeline", "no-session"),
        };
        if !lifetime::print_if_changed(&mut last_timeline, timeline_line) {
            return;
        }

        let is_due = covers.doubted.is_some() || pending.contains(&Change::Session) || pending.contains(&Change::Track);
        if let Some(sub) = &subscription
            && is_due
            && let Ok(art) = read_art(&sub.session)
            && covers.is_news(&art, Instant::now())
            && !lifetime::print_line(&line("art", art))
        {
            return;
        }

        if !started {
            lifetime::exit_with_parent();
            started = true;
        }

        pending.clear();
        match changes.recv_timeout(covers.patience(Instant::now()).unwrap_or(HEARTBEAT)) {
            Ok(change) => {
                pending.push(change);
                // gather the rest of the burst
                while let Ok(change) = changes.recv_timeout(SETTLE) {
                    pending.push(change);
                }
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::Look;
    use super::*;

    fn cover(title: &str, picture: &str) -> Art {
        let ok = !picture.is_empty();
        Art { ok, title: title.into(), data_url: ok.then(|| picture.into()), ..Art::default() }
    }

    #[test]
    fn the_cover_of_the_song_before_is_not_the_one_of_this() {
        let (mut covers, start) = (Covers::default(), Instant::now());
        let after = |ms| start + Duration::from_millis(ms);
        assert!(covers.is_news(&cover("one", "red"), start));
        assert!(!covers.is_news(&cover("one", "red"), after(10)));
        // The new title first, then its cover.
        assert!(!covers.is_news(&cover("two", "red"), after(1000)));
        assert_eq!(covers.patience(after(1300)), Some(LATE - Duration::from_millis(300)));
        assert!(covers.is_news(&cover("two", "blue"), after(2300)));
        assert!(!covers.is_news(&cover("two", "blue"), after(2400)));
        assert_eq!(covers.patience(after(2400)), None);
    }

    #[test]
    fn two_songs_of_one_album_have_the_same_cover() {
        let (mut covers, start) = (Covers::default(), Instant::now());
        assert!(covers.is_news(&cover("one", "red"), start));
        assert!(!covers.is_news(&cover("two", "red"), start));
        // Skipped: the next song gets its own time.
        assert!(!covers.is_news(&cover("three", "red"), start + LATE));
        assert!(!covers.is_news(&cover("three", "red"), start + LATE + LATE / 2));
        assert!(covers.is_news(&cover("three", "red"), start + LATE + LATE));
        // A file has its own cover in it, and a song without one says so: no need to wait.
        assert!(covers.is_news(&Art { is_from_file: true, ..cover("four", "red") }, start + LATE * 2));
        assert!(covers.is_news(&cover("five", ""), start + LATE * 2));
        assert!(covers.is_news(&cover("six", ""), start + LATE * 2));
    }

    #[test]
    fn keeps_the_larger_one_of_the_same_cover() {
        let sized = |title: &str, width: u32, color: u8| {
            let mut png = Vec::new();
            let mut encoder = png::Encoder::new(&mut png, width, width);
            encoder.set_color(png::ColorType::Grayscale);
            encoder.write_header().unwrap().write_image_data(&vec![color; (width * width) as usize]).unwrap();
            Art { look: Look::of(&png), ..cover(title, &format!("{color} {width}")) }
        };
        let (mut covers, start) = (Covers::default(), Instant::now());
        assert!(covers.is_news(&sized("one", 120, 50), start));
        assert!(covers.is_news(&sized("one", 150, 50), start));
        assert!(!covers.is_news(&sized("one", 120, 50), start));
        // The small one is still the one of the song before.
        assert!(!covers.is_news(&sized("two", 120, 50), start));
        assert!(covers.is_news(&sized("two", 120, 200), start));
    }

    #[test]
    fn a_player_that_closes_meanwhile_is_not_asked_without_end() {
        let (mut covers, start) = (Covers::default(), Instant::now());
        covers.is_news(&cover("one", "red"), start);
        covers.is_news(&cover("two", "red"), start);
        assert_eq!(covers.patience(start), Some(LATE));
        assert_eq!(covers.patience(start + LATE + Duration::from_millis(1)), None);
    }

    #[test]
    fn every_line_starts_with_its_type() {
        assert_eq!(error_line("timeline", "no-session"), r#"{"type":"timeline","ok":false,"error":"no-session"}"#);
        let art = Art { title: "Lagu".into(), error: Some("no-art"), ..Art::default() };
        assert_eq!(line("art", art), r#"{"type":"art","ok":false,"title":"Lagu","artist":"","error":"no-art"}"#);
    }
}
