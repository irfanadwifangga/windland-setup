//! AIMP's own remote control: the hidden "AIMP2_RemoteInfo" window answers WM_AIMP_PROPERTY
//! messages. Used for position, duration and seeking, which AIMP's Windows media plugin does
//! not send (Windows then reports a timeline of length 0 and the bar hides the seek bar).
//! Constants from AIMP's remote API (apiRemote.h), as also used by pyaimp.

use windows_sys::Win32::Foundation::{CloseHandle, HWND};
use windows_sys::Win32::System::Memory::{FILE_MAP_READ, MapViewOfFile, OpenFileMappingW, UnmapViewOfFile};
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

/// AIMP also keeps the current track's details in shared memory of this name and size
/// (AIMP_REMOTE_ACCESS_MAP_FILE_SIZE): a fixed header, then the text fields as UTF-16.
const MAP_NAME: &str = "AIMP2_RemoteInfo";
const MAP_SIZE: usize = 2048;

/// The file AIMP plays now (for its cover), or None when AIMP is closed or plays a stream.
pub fn file_name() -> Option<String> {
    let name: Vec<u16> = MAP_NAME.encode_utf16().chain([0]).collect();
    // SAFETY: read-only view of AIMP's shared memory, MAP_SIZE bytes as AIMP documents; the
    // bytes are copied out before the view and the handle are closed, on every path.
    let bytes = unsafe {
        let mapping = OpenFileMappingW(FILE_MAP_READ, 0, name.as_ptr());
        if mapping.is_null() {
            return None;
        }
        let view = MapViewOfFile(mapping, FILE_MAP_READ, 0, 0, MAP_SIZE);
        let bytes = (!view.Value.is_null()).then(|| std::slice::from_raw_parts(view.Value as *const u8, MAP_SIZE).to_vec());
        if !view.Value.is_null() {
            UnmapViewOfFile(view);
        }
        CloseHandle(mapping);
        bytes?
    };
    parse_file_name(&bytes).filter(|path| std::path::Path::new(path).is_file())
}

/// TAIMPRemoteFileInfo (packed): 15 numbers (FileSize is 8 bytes) = 64 bytes, of which the
/// last six are the lengths (in UTF-16 units) of Album, Artist, Date, FileName, Genre, Title;
/// then 6 unused numbers (24 bytes); then those six strings back to back.
fn parse_file_name(bytes: &[u8]) -> Option<String> {
    const LENGTHS_AT: usize = 40;
    const TEXT_AT: usize = 88;
    let number = |at: usize| Some(u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?) as usize);
    let lengths: Vec<usize> = (0..6).map(|i| number(LENGTHS_AT + i * 4)).collect::<Option<_>>()?;
    // FileName is the 4th string: skip Album, Artist and Date.
    let start = TEXT_AT + 2 * lengths[..3].iter().sum::<usize>();
    let end = start + 2 * lengths[3];
    if lengths[3] == 0 || end > bytes.len() {
        return None;
    }
    let units: Vec<u16> = bytes[start..end].as_chunks::<2>().0.iter().map(|pair| u16::from_le_bytes(*pair)).collect();
    Some(String::from_utf16_lossy(&units)).filter(|path| !path.trim().is_empty())
}

/// Media sessions from AIMP: its app id is the exe path or name ("AIMP.exe", "...\AIMP\AIMP.exe").
pub fn is_aimp(app_id: &str) -> bool {
    let name = app_id.rsplit(['\\', '/']).next().unwrap_or(app_id).to_ascii_lowercase();
    name == "aimp.exe" || name == "aimp"
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Header with the six text lengths, then the texts, like AIMP writes them.
    fn shared_memory(texts: [&str; 6]) -> Vec<u8> {
        let mut bytes = vec![0u8; 88];
        for (i, text) in texts.iter().enumerate() {
            let length = text.encode_utf16().count() as u32;
            bytes[40 + i * 4..44 + i * 4].copy_from_slice(&length.to_le_bytes());
        }
        for text in texts {
            bytes.extend(text.encode_utf16().flat_map(u16::to_le_bytes));
        }
        bytes.resize(2048, 0);
        bytes
    }

    #[test]
    fn reads_the_file_name_from_shared_memory() {
        let bytes = shared_memory(["Album", "Artis", "2024", r"D:\Musik\Lagu ä.flac", "Pop", "Judul"]);
        assert_eq!(parse_file_name(&bytes).as_deref(), Some(r"D:\Musik\Lagu ä.flac"));
    }

    #[test]
    fn ignores_missing_or_broken_file_names() {
        assert_eq!(parse_file_name(&shared_memory(["A", "B", "C", "", "D", "E"])), None);
        let mut broken = shared_memory(["A", "B", "C", "x", "D", "E"]);
        broken[52..56].copy_from_slice(&5000u32.to_le_bytes()); // longer than the memory
        assert_eq!(parse_file_name(&broken), None);
        assert_eq!(parse_file_name(&[0u8; 10]), None);
    }

    #[test]
    fn recognises_aimp_app_ids() {
        assert!(is_aimp("AIMP.exe"));
        assert!(is_aimp(r"C:\Program Files\AIMP\AIMP.exe"));
        assert!(!is_aimp("Chrome"));
        assert!(!is_aimp("Spotify.exe"));
    }
}
