//! What is playing now (Spotify, a browser tab, ...), through Windows' media session API.
//! Replaces scripts/media.ps1, which needed Windows PowerShell 5.1 for WinRT and took a
//! noticeable moment to start on every poll.
//!
//!   windland media timeline     { ok, position, duration, playing, rate, canSeek }   (seconds)
//!   windland media seek 93.5    { ok }
//!   windland media art          { ok, title, artist, dataUrl }   cover / thumbnail as a data: URL
//!   windland media watch        one line per change: {"type":"timeline",...} / {"type":"art",...}
//!   windland media follow [app|auto]   { ok, app }   the app to show when several play (see pick)
//!
//! Why the `windows` crate here and `windows-sys` elsewhere: this API is WinRT (COM objects,
//! async operations, events, strings with reference counts). `windows` wraps all that in safe
//! types; `windows-sys` only has raw C functions, which is all `idle` and `sound` need.
//!
//! Layout: `timeline` = pure maths for the live position, `watch` = the long-running command.
//! This file reads one session (shared by the one-shot commands and `watch`).

pub mod aimp;
mod cover;
mod look;
mod timeline;
mod watch;

use base64::Engine;
use serde::Serialize;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session,
    GlobalSystemMediaTransportControlsSessionManager as SessionManager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as PlaybackStatus,
};
use windows::Storage::Streams::{DataReader, InputStreamOptions};
use windows::core::Result;

use crate::{output, store};
use look::Look;

/// Stop reading a thumbnail after this much (the PowerShell version used the same cap).
const MAX_ART_BYTES: usize = 5 * 1024 * 1024;
/// The app picked in the bar (`media follow`), so the bar and the helper show the same one.
const FOLLOW_FILE: &str = "media-follow.json";

#[derive(Default, Serialize, serde::Deserialize)]
struct Follow {
    app: Option<String>,
}

pub fn run(args: &[&str]) {
    match args {
        ["watch"] => return watch::run(),
        ["follow", rest @ ..] => return println!("{}", follow_json(rest)),
        _ => {}
    }
    let session = match current() {
        Ok(Some(session)) => session,
        Ok(None) => return output::print_error("no-session"),
        Err(error) => return output::print_error(&error.message()),
    };
    let line = match args {
        ["timeline"] => timeline_json(&session),
        ["seek", seconds] => match seconds.parse::<f64>() {
            Ok(seconds) => seek_json(&session, seconds),
            Err(_) => output::error_json("bad seconds"),
        },
        ["art"] => art_json(&session),
        _ => output::error_json("unknown action"),
    };
    println!("{line}");
}

fn manager() -> Result<SessionManager> {
    // `.join()` blocks until the WinRT async operation finishes; fine for a one-shot command.
    SessionManager::RequestAsync()?.join()
}

/// The session the media commands work on (and the bar shows).
fn current() -> Result<Option<Session>> {
    pick(&manager()?)
}

/// The app picked in the bar, if it still has a session; else Windows' "current" session when
/// it is playing; otherwise the first session that is playing (Windows often keeps a paused
/// browser tab current while AIMP or Spotify plays); otherwise Windows' current one.
/// The bar uses the same rule (shownSession in zebar/src/shared/media.ts).
fn pick(manager: &SessionManager) -> Result<Option<Session>> {
    if let Some(wanted) = followed_app() {
        for session in manager.GetSessions()? {
            if app_id(&session).as_deref() == Some(wanted.as_str()) {
                return Ok(Some(session));
            }
        }
    }
    let playing = |session: &Session| {
        session.GetPlaybackInfo().and_then(|info| info.PlaybackStatus()).is_ok_and(|status| status == PlaybackStatus::Playing)
    };
    let current = manager.GetCurrentSession().ok();
    if current.as_ref().is_some_and(playing) {
        return Ok(current);
    }
    for session in manager.GetSessions()? {
        if playing(&session) {
            return Ok(Some(session));
        }
    }
    Ok(current)
}

fn followed_app() -> Option<String> {
    store::read::<Follow>(FOLLOW_FILE).app
}

/// `media follow` shows the picked app; `media follow <app>` picks one; `auto` goes back to the rule.
fn follow_json(args: &[&str]) -> String {
    let app = match args {
        [] => return serde_json::json!({ "ok": true, "app": followed_app() }).to_string(),
        ["auto"] => None,
        [app] => Some(app.to_string()),
        _ => return output::error_json("unknown action"),
    };
    match store::write(FOLLOW_FILE, &Follow { app: app.clone() }) {
        Ok(()) => serde_json::json!({ "ok": true, "app": app }).to_string(),
        Err(error) => output::error_json(&error.to_string()),
    }
}

fn app_id(session: &Session) -> Option<String> {
    Some(session.SourceAppUserModelId().ok()?.to_string_lossy())
}

/// App id ("AIMP.exe", "Chrome", ...) of the session the media commands work on, so `volume app`
/// can follow the same app the bar shows.
pub fn current_app_id() -> Option<String> {
    app_id(&current().ok()??)
}

/// For `doctor`: whether the media API answers, and which app plays now.
pub fn status() -> Result<String> {
    Ok(match current()? {
        Some(session) => format!("session from {}", session.SourceAppUserModelId()?.to_string_lossy()),
        None => "API answers, nothing playing right now".to_string(),
    })
}

fn read_timeline(session: &Session) -> Result<timeline::Timeline> {
    let props = session.GetTimelineProperties()?;
    let info = session.GetPlaybackInfo()?;
    let rate = info.PlaybackRate().and_then(|rate| rate.Value()).unwrap_or(1.0);
    // AIMP's media plugin reports no timeline (length 0): ask AIMP itself.
    if props.EndTime()?.duration == 0
        && let Some(times) = aimp_for(session).and_then(|aimp| aimp.times())
    {
        const TICKS_PER_MS: i64 = 10_000;
        return Ok(timeline::Timeline {
            start: 0,
            end: times.duration_ms * TICKS_PER_MS,
            position: times.position_ms * TICKS_PER_MS,
            last_updated: timeline::now_ticks(), // read just now
            playing: times.playing,
            rate: 1.0,
            can_seek: true,
        });
    }
    Ok(timeline::Timeline {
        start: props.StartTime()?.duration,
        end: props.EndTime()?.duration,
        position: props.Position()?.duration,
        last_updated: props.LastUpdatedTime()?.universal_time,
        playing: info.PlaybackStatus()? == PlaybackStatus::Playing,
        rate: if rate == 0.0 { 1.0 } else { rate },
        can_seek: info.Controls()?.IsPlaybackPositionEnabled()?,
    })
}

fn timeline_json(session: &Session) -> String {
    match read_timeline(session) {
        Ok(timeline) => output::json(&timeline.live(timeline::now_ticks())),
        Err(error) => output::error_json(&error.message()),
    }
}

fn seek_json(session: &Session, seconds: f64) -> String {
    if let Some(aimp) = aimp_for(session) {
        aimp.seek(seconds);
        return serde_json::json!({ "ok": true }).to_string();
    }
    let ticks = (seconds * 10_000_000.0) as i64;
    let ok = session.TryChangePlaybackPositionAsync(ticks).and_then(|operation| operation.join()).unwrap_or(false);
    serde_json::json!({ "ok": ok }).to_string()
}

/// AIMP's own remote control, when this session is AIMP's and AIMP is running.
fn aimp_for(session: &Session) -> Option<aimp::Aimp> {
    let app = session.SourceAppUserModelId().ok()?.to_string_lossy();
    if aimp::is_aimp(&app) { aimp::Aimp::find() } else { None }
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Art {
    pub ok: bool,
    pub title: String,
    pub artist: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data_url: Option<String>,
    /// "no-art" / "empty-art" when there is no picture (yet).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<&'static str>,
    #[serde(skip)]
    look: Option<Look>,
    /// From the file that plays, so it is never the one of the song before.
    #[serde(skip)]
    is_from_file: bool,
}

impl Art {
    /// The same picture, maybe in another size.
    fn is_like(&self, other: &Art) -> bool {
        self.data_url == other.data_url || self.look.as_ref().zip(other.look.as_ref()).is_some_and(|(a, b)| a.is_like(b))
    }

    fn width(&self) -> u32 {
        self.look.as_ref().map_or(0, |look| look.width)
    }
}

fn read_art(session: &Session) -> Result<Art> {
    let props = session.TryGetMediaPropertiesAsync()?.join()?;
    let title = props.Title()?.to_string_lossy();
    let artist = props.Artist()?.to_string_lossy();
    let missing = |error| Art { title: title.clone(), artist: artist.clone(), error: Some(error), ..Art::default() };

    let Ok(thumbnail) = props.Thumbnail() else {
        return Ok(cover_from_file(session, &title, &artist).unwrap_or_else(|| missing("no-art")));
    };
    let stream = thumbnail.OpenReadAsync()?.join()?;
    let content_type = stream.ContentType()?.to_string_lossy();
    let content_type = if content_type.starts_with("image/") { content_type } else { "image/jpeg".into() };

    // Browsers report Size = 0 for thumbnails, so read in chunks until the stream ends
    // instead of trusting the size. Partial = return whatever is available per call.
    let reader = DataReader::CreateDataReader(&stream)?;
    reader.SetInputStreamOptions(InputStreamOptions::Partial)?;
    let mut bytes = Vec::new();
    while bytes.len() < MAX_ART_BYTES {
        let loaded = reader.LoadAsync(65_536)?.join()? as usize;
        if loaded == 0 {
            break;
        }
        let mut chunk = vec![0u8; loaded];
        reader.ReadBytes(&mut chunk)?;
        bytes.extend_from_slice(&chunk);
    }
    if bytes.is_empty() {
        return Ok(cover_from_file(session, &title, &artist).unwrap_or_else(|| missing("empty-art")));
    }
    Ok(Art { ok: true, data_url: Some(data_url(&content_type, &bytes)), title, artist, look: Look::of(&bytes), ..Art::default() })
}

fn data_url(content_type: &str, bytes: &[u8]) -> String {
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    format!("data:{content_type};base64,{encoded}")
}

/// AIMP sends no cover: find one for the file it plays (inside the file, or in its folder).
fn cover_from_file(session: &Session, title: &str, artist: &str) -> Option<Art> {
    aimp_for(session)?;
    let file = aimp::file_name()?;
    let (bytes, content_type) = cover::for_file(std::path::Path::new(&file))?;
    let data_url = Some(data_url(&content_type, &bytes));
    Some(Art { ok: true, title: title.into(), artist: artist.into(), data_url, is_from_file: true, ..Art::default() })
}

/// For `doctor`: whether AIMP's shared memory gives the file it plays (needed for its cover).
pub fn aimp_file_status() -> Option<String> {
    aimp::Aimp::find()?;
    Some(match aimp::file_name() {
        Some(file) => match cover::for_file(std::path::Path::new(&file)) {
            Some(_) => "AIMP's track file found, cover found".into(),
            None => "AIMP's track file found, no cover in the file or its folder".into(),
        },
        None => "AIMP runs, but its track file could not be read".into(),
    })
}

fn art_json(session: &Session) -> String {
    match read_art(session) {
        Ok(art) => output::json(&art),
        Err(error) => output::error_json(&error.message()),
    }
}
