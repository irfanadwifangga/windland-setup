//! What Windows knows about windows: their style, their owner, and which is in front of which.

use windows_sys::Win32::Foundation::{HWND, LPARAM};
use windows_sys::Win32::System::Threading::{CreateMutexW, INFINITE, WaitForSingleObject};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GA_ROOTOWNER, GW_OWNER, GWL_EXSTYLE, GWL_STYLE, GetAncestor, GetWindow, GetWindowLongPtrW, HWND_BOTTOM, HWND_NOTOPMOST, SWP_ASYNCWINDOWPOS,
    SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SetWindowPos, WS_EX_TOPMOST, WS_MAXIMIZEBOX, WS_THICKFRAME,
};

use super::Layers;

/// Waits until no other one of these runs. It lasts until this program ends.
pub fn wait_for_turn() {
    let name: Vec<u16> = "Local\\windland-windows-watch\0".encode_utf16().collect();
    // SAFETY: the name ends with a zero; the handle stays open on purpose.
    unsafe {
        let turn = CreateMutexW(std::ptr::null(), 0, name.as_ptr());
        if !turn.is_null() {
            WaitForSingleObject(turn, INFINITE);
        }
    }
}

/// It can be resized and maximized, and it does not belong to another window.
pub fn can_fill_the_screen(handle: isize) -> bool {
    const NEEDED: u32 = WS_MAXIMIZEBOX | WS_THICKFRAME;
    // SAFETY: Windows checks the handle itself and answers 0 for a window that is gone.
    let (style, owner) = unsafe { (GetWindowLongPtrW(handle as HWND, GWL_STYLE) as u32, GetWindow(handle as HWND, GW_OWNER)) };
    style & NEEDED == NEEDED && owner.is_null()
}

/// The window that it belongs to, like the app of a dialog, or itself when there is none.
pub fn root_owner(handle: isize) -> isize {
    // SAFETY: as above.
    unsafe { GetAncestor(handle as HWND, GA_ROOTOWNER) as isize }
}

/// Puts what is in the wrong place right, and leaves the rest alone.
pub fn keep(layers: &Layers) {
    if !layers.tiles.is_empty() {
        let order = front_to_back();
        let place = |handle: &isize| order.iter().position(|other| other == handle);
        let lowest_tile = layers.tiles.iter().filter_map(place).max();
        if layers.full.iter().filter_map(place).any(|place| Some(place) < lowest_tile) {
            // One below the other, so they stay in the order that you used them.
            layers.full.iter().for_each(|&handle| put(handle, HWND_BOTTOM));
        }
    }
    // GlazeWM puts them right behind the front one. If that is always on top, like the question of
    // Windows' firewall, so are they from then on, and they cover the toasts and the launcher.
    let front_is_topmost = is_topmost(layers.front);
    for &handle in layers.floating.iter().filter(|&&handle| is_topmost(handle)) {
        put(handle, if front_is_topmost { HWND_NOTOPMOST } else { layers.front as HWND });
    }
}

fn is_topmost(handle: isize) -> bool {
    // SAFETY: as above.
    unsafe { GetWindowLongPtrW(handle as HWND, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST != 0 }
}

fn put(handle: isize, behind: HWND) {
    // SAFETY: as above. Asynchronous, so an app that hangs does not keep us waiting.
    unsafe { SetWindowPos(handle as HWND, behind, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS) };
}

/// All top-level windows, the one in front first.
fn front_to_back() -> Vec<isize> {
    unsafe extern "system" fn add(window: HWND, list: LPARAM) -> i32 {
        // SAFETY: `list` is the Vec below, which lives until EnumWindows is done.
        unsafe { (*(list as *mut Vec<isize>)).push(window as isize) };
        1
    }
    let mut list: Vec<isize> = Vec::new();
    // SAFETY: see `add`.
    unsafe { EnumWindows(Some(add), &raw mut list as LPARAM) };
    list
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_windows_and_survives_one_that_is_gone() {
        assert!(!can_fill_the_screen(0));
        assert_eq!(root_owner(0), 0);
        assert!(!is_topmost(0));
        keep(&Layers { front: 0, tiles: vec![0], full: vec![0], floating: vec![0] });
        // There is a desktop wherever this runs.
        assert!(!front_to_back().is_empty());
    }
}
