use windows_sys::Win32::System::SystemInformation::GetTickCount;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};

/// Returns (now, last input) in milliseconds, or None if the call fails
fn read_ticks() -> Option<(u32, u32)> {
    //Windows requires the struct size to be filled in first
    let mut info = LASTINPUTINFO {
        cbSize: size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };

    // C-style BOOL: 0 means failure
    if unsafe { GetLastInputInfo(&mut info) } == 0 {
        return None;
    };

    // read "now" afterwards, so it is never older than the last input
    let now = unsafe { GetTickCount() };

    Some((now, info.dwTime))
}

/// Seconds since the last keyboard or mouse input, or None if Windows does not say.
pub fn idle_now() -> Option<u32> {
    read_ticks().map(|(now, last)| idle_seconds(now, last))
}

pub fn seconds() {
    match read_ticks() {
        Some((now, last)) => {
            println!(
                "{}",
                serde_json::json!({"ok": true, "idleSeconds": idle_seconds(now, last)})
            )
        }
        None => {
            println!(
                "{}",
                serde_json::json!({"ok": true, "error": "GetLastInputInfo failed"})
            )
        }
    }
}

/// Both arguments are milliseconds since Windows started.
fn idle_seconds(now_ms: u32, last_input_ms: u32) -> u32 {
    now_ms.wrapping_sub(last_input_ms) / 1000
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_whole_seconds() {
        assert_eq!(idle_seconds(10_000, 4_000), 6);
        assert_eq!(idle_seconds(10_999, 10_000), 0);
    }

    #[test]
    fn survives_counter_wrap() {
        // last input just before the counter restarted from zero
        assert_eq!(idle_seconds(2_000, u32::MAX - 999), 3);
    }
}
