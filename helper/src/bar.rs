//! The bar's window and the one the toasts are in.
//!
//!   windland bar visible    { ok, visible }: you can see the bar, no other window covers it (a
//!                           fullscreen game behind the window in front, a maximized app). The
//!                           toasts hang from the bar, or else from the top of the screen.
//!   windland bar behind     { ok }: puts the toasts in front of it. An open panel brings the bar
//!                           to the front of everything, where it would take their clicks.

use windows_sys::Win32::Foundation::POINT;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    FindWindowW, GA_ROOT, GetAncestor, GetSystemMetrics, GetWindowTextW, HWND_TOPMOST, SM_CXSCREEN, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE,
    SWP_NOMOVE, SWP_NOSIZE, SetWindowPos, WindowFromPoint,
};
use windows_sys::w;

use crate::output;

/// The title Zebar gives the bar's window.
const TITLE: &str = "Zebar - windland / bar";
/// Halfway down the bar: 8px margin, 40px high. With display scaling it still hits the bar.
const MIDDLE: i32 = 28;

pub fn run(args: &[&str]) {
    match args {
        ["visible"] => println!("{}", serde_json::json!({ "ok": true, "visible": visible() })),
        ["behind"] => println!("{}", serde_json::json!({ "ok": toasts_in_front() })),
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

/// They are always on top already; asking again puts them in front of the others that are.
fn toasts_in_front() -> bool {
    // SAFETY: the title ends with a zero, and Windows checks the window itself.
    unsafe {
        let toasts = FindWindowW(std::ptr::null(), w!("Zebar - windland / toast"));
        !toasts.is_null() && SetWindowPos(toasts, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS) != 0
    }
}
