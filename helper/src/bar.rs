//! Can you see the bar, or does another window cover it (a fullscreen game behind the window in
//! front, a maximized app)? The toasts hang from the bar, or else from the top of the screen.
//!
//!   windland bar visible    { ok, visible }

use windows_sys::Win32::Foundation::POINT;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GA_ROOT, GetAncestor, GetSystemMetrics, GetWindowTextW, SM_CXSCREEN, WindowFromPoint,
};

use crate::output;

/// The title Zebar gives the bar's window.
const TITLE: &str = "Zebar - windland / bar";
/// Halfway down the bar: 8px margin, 40px high. With display scaling it still hits the bar.
const MIDDLE: i32 = 28;

pub fn run(args: &[&str]) {
    match args {
        ["visible"] => println!("{}", serde_json::json!({ "ok": true, "visible": visible() })),
        _ => output::print_error("unknown action"),
    }
}

/// Whether the window you would click at the clock is the bar.
fn visible() -> bool {
    let mut title = [0u16; 64];
    // SAFETY: plain Win32 calls; a null window has no title, and the buffer outlives the call.
    let length = unsafe {
        let clock = POINT { x: GetSystemMetrics(SM_CXSCREEN) / 2, y: MIDDLE };
        GetWindowTextW(GetAncestor(WindowFromPoint(clock), GA_ROOT), title.as_mut_ptr(), title.len() as i32)
    };
    String::from_utf16_lossy(&title[..length.max(0) as usize]) == TITLE
}
