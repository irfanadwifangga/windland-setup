//! What is playing now (Spotify, a browser tab, ...), through Windows' media session API.
//! Replaces scripts/media.ps1, which needed Windows PowerShell 5.1 for WinRT and took a
//! noticeable moment to start on every poll.
//!
//!   windland media timeline     { ok, position, duration, playing, rate, canSeek }   (seconds)
//!   windland media seek 93.5    { ok }
//!   windland media art          { ok, title, dataUrl }   cover / thumbnail as a data: URL
//!
//! Why the `windows` crate here and `windows-sys` elsewhere: this API is WinRT (COM objects,
//! async operations, strings with reference counts). `windows` wraps all that in safe types;
//! `windows-sys` only has raw C functions, which is all `idle` and `sound` need.

mod timeline;

use base64::Engine;
use serde::Serialize;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session,
    GlobalSystemMediaTransportControlsSessionManager as SessionManager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as PlaybackStatus,
};
use windows::Storage::Streams::{DataReader, InputStreamOptions};
use windows::core::Result;

use crate::output;

/// Stop reading a thumbnail after this much (the PowerShell version used the same cap).
const MAX_ART_BYTES: usize = 5 * 1024 * 1024;

pub fn run(args: &[&str]) {
    let result = match args {
        ["timeline"] => current().map(|session| session.map(|s| timeline_json(&s))),
        ["seek", seconds] => match seconds.parse::<f64>() {
            Ok(seconds) => current().map(|session| session.map(|s| seek_json(&s, seconds))),
            Err(_) => Ok(Some(output::error_json("bad seconds"))),
        },
        ["art"] => current().map(|session| session.map(|s| art_json(&s))),
        _ => Ok(Some(output::error_json("unknown action"))),
    };
    let line = match result {
        Ok(Some(line)) => line,
        Ok(None) => output::error_json("no-session"),
        Err(error) => output::error_json(&error.message()),
    };
    println!("{line}");
}

/// The session Windows shows in its own media flyout, if any.
fn current() -> Result<Option<Session>> {
    // `.join()` blocks until the WinRT async operation finishes; fine for a one-shot command.
    let manager = SessionManager::RequestAsync()?.join()?;
    Ok(manager.GetCurrentSession().ok())
}

fn timeline_json(session: &Session) -> String {
    let read = || -> Result<timeline::Timeline> {
        let props = session.GetTimelineProperties()?;
        let info = session.GetPlaybackInfo()?;
        let rate = info.PlaybackRate().and_then(|rate| rate.Value()).unwrap_or(1.0);
        Ok(timeline::Timeline {
            start: props.StartTime()?.duration,
            end: props.EndTime()?.duration,
            position: props.Position()?.duration,
            last_updated: props.LastUpdatedTime()?.universal_time,
            playing: info.PlaybackStatus()? == PlaybackStatus::Playing,
            rate: if rate == 0.0 { 1.0 } else { rate },
            can_seek: info.Controls()?.IsPlaybackPositionEnabled()?,
        })
    };
    match read() {
        Ok(timeline) => output::json(&timeline.live(timeline::now_ticks())),
        Err(error) => output::error_json(&error.message()),
    }
}

fn seek_json(session: &Session, seconds: f64) -> String {
    let ticks = (seconds * 10_000_000.0) as i64;
    let ok = session.TryChangePlaybackPositionAsync(ticks).and_then(|operation| operation.join()).unwrap_or(false);
    serde_json::json!({ "ok": ok }).to_string()
}

fn art_json(session: &Session) -> String {
    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct Art {
        ok: bool,
        title: String,
        data_url: String,
    }

    let read = || -> Result<std::result::Result<Art, (&'static str, String)>> {
        let props = session.TryGetMediaPropertiesAsync()?.join()?;
        let title = props.Title()?.to_string_lossy();
        let Ok(thumbnail) = props.Thumbnail() else {
            return Ok(Err(("no-art", title)));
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
            return Ok(Err(("empty-art", title)));
        }
        let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
        Ok(Ok(Art { ok: true, title, data_url: format!("data:{content_type};base64,{encoded}") }))
    };

    match read() {
        Ok(Ok(art)) => output::json(&art),
        Ok(Err((error, title))) => serde_json::json!({ "ok": false, "error": error, "title": title }).to_string(),
        Err(error) => output::error_json(&error.message()),
    }
}
