//! AIMP's own remote control: the hidden "AIMP2_RemoteInfo" window answers WM_AIMP_PROPERTY
//! messages. Used for position, duration and seeking, which AIMP's Windows media plugin does
//! not send (Windows then reports a timeline of length 0 and the bar hides the seek bar).
//! Constants from AIMP's remote API (apiRemote.h), as also used by pyaimp.

use windows_sys::Win32::Foundation::HWND;
use windows_sys::Win32::UI::WindowsAndMessaging::{FindWindowW, SendMessageW, WM_USER};

const CLASS: &str = "AIMP2_RemoteInfo";
const WM_AIMP_PROPERTY: u32 = WM_USER + 0x77;
const GET: usize = 0;
const SET: usize = 1;
const POSITION: usize = 0x20; // milliseconds
const DURATION: usize = 0x30; // milliseconds
const STATE: usize = 0x40; // 0 stopped, 1 paused, 2 playing
const VOLUME: usize = 0x50; // percent
const MUTE: usize = 0x60; // 0 or 1

/// Position and length of the current track, in milliseconds.
#[derive(Debug, PartialEq)]
pub struct Times {
    pub position_ms: i64,
    pub duration_ms: i64,
    pub playing: bool,
}

pub struct Aimp(HWND);

impl Aimp {
    /// The running AIMP, or None when it is not open.
    pub fn find() -> Option<Aimp> {
        let class: Vec<u16> = CLASS.encode_utf16().chain([0]).collect();
        // SAFETY: `class` is a NUL-terminated UTF-16 string that lives across the call.
        let window = unsafe { FindWindowW(class.as_ptr(), std::ptr::null()) };
        (!window.is_null()).then_some(Aimp(window))
    }

    fn get(&self, property: usize) -> isize {
        // SAFETY: SendMessageW only passes two integers to AIMP's window and returns its answer.
        unsafe { SendMessageW(self.0, WM_AIMP_PROPERTY, property | GET, 0) }
    }

    /// None when AIMP has no track loaded (duration 0).
    pub fn times(&self) -> Option<Times> {
        let duration_ms = self.get(DURATION) as i64;
        if duration_ms <= 0 {
            return None;
        }
        let position_ms = (self.get(POSITION) as i64).clamp(0, duration_ms);
        Some(Times { position_ms, duration_ms, playing: self.get(STATE) == 2 })
    }

    fn set(&self, property: usize, value: isize) {
        // SAFETY: as in `get`.
        unsafe { SendMessageW(self.0, WM_AIMP_PROPERTY, property | SET, value) };
    }

    pub fn seek(&self, seconds: f64) {
        self.set(POSITION, (seconds.max(0.0) * 1000.0).round() as isize);
    }

    /// AIMP's own volume, 0-100. AIMP often plays through ASIO or WASAPI exclusive mode, where
    /// Windows' volume mixer has no session for it, so this is the volume that always works.
    pub fn volume(&self) -> u8 {
        self.get(VOLUME).clamp(0, 100) as u8
    }

    pub fn set_volume(&self, percent: u8) {
        self.set(VOLUME, isize::from(percent.min(100)));
    }

    pub fn muted(&self) -> bool {
        self.get(MUTE) != 0
    }

    pub fn set_mute(&self, mute: bool) {
        self.set(MUTE, isize::from(mute));
    }
}

/// Media sessions from AIMP: its app id is the exe path or name ("AIMP.exe", "...\AIMP\AIMP.exe").
pub fn is_aimp(app_id: &str) -> bool {
    let name = app_id.rsplit(['\\', '/']).next().unwrap_or(app_id).to_ascii_lowercase();
    name == "aimp.exe" || name == "aimp"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognises_aimp_app_ids() {
        assert!(is_aimp("AIMP.exe"));
        assert!(is_aimp(r"C:\Program Files\AIMP\AIMP.exe"));
        assert!(!is_aimp("Chrome"));
        assert!(!is_aimp("Spotify.exe"));
    }
}
