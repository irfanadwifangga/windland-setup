//! `windland sound notification`: plays the sound picked in Control Panel > Sound > Sounds >
//! "Notification" (silent if it is set to "(None)"). Windows plays it only with its own
//! banners, which are turned off so the windland toasts are not doubled.
//! Replaces scripts/sound.ps1 (two raw Win32 calls, so windows-sys is enough).

use windows_sys::Win32::Media::Audio::{PlaySoundW, SND_FILENAME, SND_NODEFAULT, SND_SYNC};
use windows_sys::Win32::System::Registry::{HKEY_CURRENT_USER, RRF_RT_REG_EXPAND_SZ, RRF_RT_REG_SZ, RegGetValueW};

const KEY: &str = r"AppEvents\Schemes\Apps\.Default\Notification.Default\.Current";
const FALLBACK: &str = r"Windows Notify System Generic.wav";

/// Rust strings are UTF-8; Win32 "W" functions want UTF-16 ending in a 0.
fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

/// The (default) value of the key: Some("") when set to "(None)", None when the key is missing.
/// REG_EXPAND_SZ values like %SystemRoot%\Media\... come back already expanded.
fn chosen_file() -> Option<String> {
    let key = wide(KEY);
    let mut buffer = vec![0u16; 1024];
    let mut size = (buffer.len() * 2) as u32; // in bytes
    // SAFETY: buffer and size describe the same allocation; null value name = the (default) value.
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            key.as_ptr(),
            std::ptr::null(),
            RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ,
            std::ptr::null_mut(),
            buffer.as_mut_ptr().cast(),
            &mut size,
        )
    };
    if status != 0 {
        return None;
    }
    let chars = (size as usize / 2).saturating_sub(1); // size includes the closing 0
    Some(String::from_utf16_lossy(&buffer[..chars]))
}

/// The file to play, or None for silence ("(None)" chosen, or the file is missing).
fn notification_file() -> Option<String> {
    let file = match chosen_file() {
        Some(file) if file.is_empty() => return None, // "(None)" chosen
        Some(file) => file,
        None => {
            let windows = std::env::var("WINDIR").unwrap_or_else(|_| r"C:\Windows".into());
            format!(r"{windows}\Media\{FALLBACK}")
        }
    };
    std::path::Path::new(&file).exists().then_some(file)
}

pub fn run(args: &[&str]) {
    match args {
        ["notification"] => {}
        // `windland sound which`: shows the file without playing it (for checking by hand)
        ["which"] => return println!("{}", notification_file().unwrap_or_else(|| "(silent)".into())),
        _ => return,
    }
    let Some(file) = notification_file() else { return };
    let file = wide(&file);
    // SAFETY: `file` is a 0-terminated UTF-16 path that lives until the call returns (SND_SYNC).
    unsafe {
        PlaySoundW(file.as_ptr(), std::ptr::null_mut(), SND_FILENAME | SND_SYNC | SND_NODEFAULT);
    }
}
