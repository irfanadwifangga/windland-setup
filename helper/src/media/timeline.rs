//! Pure maths for the live playback position.
//!
//! Windows reports a position only as "position at LastUpdatedTime", and browsers update it
//! rarely (play/pause/seek). So: position + time passed since then * rate, capped at the end.
//! All times are Windows ticks (100 ns); TimeSpans are durations, DateTimes count from 1601.

use serde::Serialize;

const TICKS_PER_SECOND: f64 = 10_000_000.0;
/// Ticks between 1601-01-01 (Windows) and 1970-01-01 (Unix).
const UNIX_EPOCH_TICKS: i64 = 116_444_736_000_000_000;

pub struct Timeline {
    pub start: i64,
    pub end: i64,
    pub position: i64,
    /// 0 when the player never said (shows as year 1601).
    pub last_updated: i64,
    pub playing: bool,
    pub rate: f64,
    pub can_seek: bool,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Live {
    pub ok: bool,
    /// seconds from the start of the track
    pub position: f64,
    pub duration: f64,
    pub playing: bool,
    pub rate: f64,
    pub can_seek: bool,
}

pub fn now_ticks() -> i64 {
    let since_unix = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
    UNIX_EPOCH_TICKS + (since_unix.as_nanos() / 100) as i64
}

fn seconds(ticks: i64) -> f64 {
    ticks as f64 / TICKS_PER_SECOND
}

/// Rounds to 3 decimals, like the PowerShell version's [Math]::Round(x, 3).
fn round3(value: f64) -> f64 {
    (value * 1000.0).round() / 1000.0
}

impl Timeline {
    pub fn live(&self, now: i64) -> Live {
        let (start, end) = (seconds(self.start), seconds(self.end));
        let mut position = seconds(self.position);
        if self.playing && self.last_updated > 0 {
            let elapsed = seconds(now - self.last_updated);
            if elapsed > 0.0 {
                position += elapsed * self.rate;
            }
        }
        if end > 0.0 {
            position = position.min(end);
        }
        Live {
            ok: true,
            position: round3(position - start),
            duration: round3(end - start),
            playing: self.playing,
            rate: self.rate,
            can_seek: self.can_seek,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const S: i64 = 10_000_000; // one second in ticks
    const NOW: i64 = UNIX_EPOCH_TICKS + 1_000_000 * S;

    fn track(playing: bool, last_updated: i64) -> Timeline {
        Timeline { start: 0, end: 200 * S, position: 60 * S, last_updated, playing, rate: 1.0, can_seek: true }
    }

    #[test]
    fn moves_forward_while_playing() {
        let live = track(true, NOW - 5 * S).live(NOW);
        assert_eq!(live.position, 65.0);
        assert_eq!(live.duration, 200.0);
    }

    #[test]
    fn stands_still_when_paused() {
        assert_eq!(track(false, NOW - 5 * S).live(NOW).position, 60.0);
    }

    #[test]
    fn respects_playback_rate_and_the_end() {
        let mut fast = track(true, NOW - 10 * S);
        fast.rate = 2.0;
        assert_eq!(fast.live(NOW).position, 80.0);
        assert_eq!(track(true, NOW - 500 * S).live(NOW).position, 200.0);
    }

    #[test]
    fn ignores_an_unknown_update_time() {
        assert_eq!(track(true, 0).live(NOW).position, 60.0);
    }

    #[test]
    fn rounds_to_milliseconds() {
        let mut odd = track(false, 0);
        odd.position = 12_345_678; // 1.2345678 s
        assert_eq!(odd.live(NOW).position, 1.235);
    }
}
