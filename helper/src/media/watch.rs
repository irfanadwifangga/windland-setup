//! `media watch`: instead of the bar asking every few seconds, Windows tells us when something
//! changes, and we print one JSON line per change:
//!   {"type":"timeline","ok":true,"position":..,"duration":..,"playing":..,"rate":..,"canSeek":..}
//!   {"type":"art","ok":true,"title":"..","artist":"..","dataUrl":"data:image/..."}
//!
//! WinRT events arrive on Windows' own background threads. Each handler only sends a small
//! `Change` into a channel; the main thread does the actual reading and printing, so all the
//! work (and all the printing) happens in one place, in order.

use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::time::Duration;

use serde::Serialize;
use windows::Foundation::TypedEventHandler;
use windows::Media::Control::GlobalSystemMediaTransportControlsSession as Session;

use super::{app_id, pick, read_art, read_timeline, timeline, track};
use crate::lifetime;

/// Re-send the position this often while playing: browsers update it rarely, and a fresh
/// anchor keeps the bar's local ticking honest. Paused tracks produce the same line: not sent.
/// Also how soon another app that starts playing is noticed (only the followed app's own
/// events arrive).
const HEARTBEAT: Duration = Duration::from_secs(15);
/// Players fire several events per change (title, then artist, then thumbnail...).
const SETTLE: Duration = Duration::from_millis(150);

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
    // The track whose cover we already sent; None = send (or retry) on the next track event.
    let mut art_sent_for: Option<(String, String)> = None;
    let mut pending = vec![Change::Session];
    let mut started = false;

    loop {
        let picked = pick(&manager).ok().flatten();
        let picked_app = picked.as_ref().and_then(app_id);
        if pending.contains(&Change::Session) || picked_app != followed {
            // Dropping the old subscription unregisters its handlers.
            subscription = picked.and_then(|s| Subscription::new(s, &sender).ok());
            followed = picked_app;
            art_sent_for = None;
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

        if let Some(sub) = &subscription
            && (pending.contains(&Change::Session) || pending.contains(&Change::Track))
            && let Ok(now_playing) = track(&sub.session)
            && art_sent_for.as_ref() != Some(&now_playing)
            && let Ok(art) = read_art(&sub.session)
        {
            // Only a real picture counts as sent: players often publish the cover a moment
            // after the title, and that later event retries.
            art_sent_for = art.ok.then_some(now_playing);
            if !lifetime::print_line(&line("art", art)) {
                return;
            }
        }

        if !started {
            lifetime::exit_with_parent();
            started = true;
        }

        pending.clear();
        match changes.recv_timeout(HEARTBEAT) {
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
    use super::*;

    #[test]
    fn every_line_starts_with_its_type() {
        assert_eq!(error_line("timeline", "no-session"), r#"{"type":"timeline","ok":false,"error":"no-session"}"#);
        let art = super::super::Art { ok: false, title: "Lagu".into(), artist: "".into(), data_url: None, error: Some("no-art") };
        assert_eq!(line("art", art), r#"{"type":"art","ok":false,"title":"Lagu","artist":"","error":"no-art"}"#);
    }
}
