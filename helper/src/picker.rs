//! Screen color picker.
//!
//!   windland pick color    { ok, hex, rgb, copied } after a click, { ok, cancelled } otherwise
//!
//! The screen is copied first and shown frozen under one window that covers every monitor, so
//! the picker itself never ends up in the color it reads. A lens next to the cursor shows the
//! pixels around it, magnified, with the hex code under them. A left click (or Enter) copies
//! the hex code and shows a toast; Esc or a right click cancels; the arrow keys move the cursor
//! one pixel. After a minute with no click it closes by itself, so a frozen screen never stays.

use crate::{clipboard, notifications, output};

/// The toast's app name; the toast widget shows these with a swatch of the color.
const APP: &str = "Color picker";
/// Pixels across the lens; odd, so the middle one is the one picked.
const SPAN: i32 = 15;

pub fn run(args: &[&str]) {
    match args {
        ["color"] => pick(),
        _ => output::print_error("unknown action"),
    }
}

fn pick() {
    match win::pick() {
        Ok(Some(color)) => {
            let hex = hex(color);
            let [r, g, b] = color;
            let rgb = format!("rgb({r}, {g}, {b})");
            let copied = clipboard::set_plain(&hex);
            let _ = notifications::notify_from(APP, &hex, &rgb);
            println!("{}", serde_json::json!({ "ok": true, "hex": hex, "rgb": rgb, "copied": copied }));
        }
        Ok(None) => println!("{}", serde_json::json!({ "ok": true, "cancelled": true })),
        Err(error) => output::print_error(error),
    }
}

/// [30, 144, 255] -> "#1E90FF".
pub fn hex([r, g, b]: [u8; 3]) -> String {
    format!("#{r:02X}{g:02X}{b:02X}")
}

/// Dark text reads better on a light color (perceived brightness out of 255).
pub fn dark_text([r, g, b]: [u8; 3]) -> bool {
    (299 * r as u32 + 587 * g as u32 + 114 * b as u32) / 1000 > 150
}

/// Top-left corner of a box of `size` next to the cursor: below right, or on the other side
/// where it would leave `area` (left, top, right, bottom).
pub fn place(cursor: (i32, i32), size: (i32, i32), gap: i32, area: (i32, i32, i32, i32)) -> (i32, i32) {
    let (x, y) = cursor;
    let (width, height) = size;
    let (left, top, right, bottom) = area;
    let px = if x + gap + width > right { x - gap - width } else { x + gap };
    let py = if y + gap + height > bottom { y - gap - height } else { y + gap };
    (px.max(left), py.max(top))
}

/// The color at (x, y) of a top-down BGRA image `width` pixels wide.
pub fn pixel(bgra: &[u8], width: i32, x: i32, y: i32) -> Option<[u8; 3]> {
    if x < 0 || y < 0 || x >= width {
        return None;
    }
    let i = (y as usize * width as usize + x as usize) * 4;
    bgra.get(i..i + 3).map(|p| [p[2], p[1], p[0]])
}

mod win {
    use std::cell::{Cell, RefCell};
    use std::mem::{size_of, zeroed};
    use std::ptr::{null, null_mut};

    use windows_sys::Win32::Foundation::{CloseHandle, ERROR_ALREADY_EXISTS, GetLastError, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
    use windows_sys::Win32::Graphics::Gdi::{
        BI_RGB, BITMAPINFO, BITMAPINFOHEADER, BeginPaint, BitBlt, CAPTUREBLT, COLORONCOLOR, CreateCompatibleBitmap, CreateCompatibleDC,
        CreateFontW, CreateSolidBrush, DIB_RGB_COLORS, DT_CENTER, DT_SINGLELINE, DT_VCENTER, DeleteDC, DeleteObject, DrawTextW, EndPaint,
        FillRect, FrameRect, GetDC, GetDIBits, GetDeviceCaps, GetMonitorInfoW, HDC, HFONT, InvalidateRect, LOGPIXELSY,
        MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromPoint, PAINTSTRUCT, ReleaseDC, SRCCOPY, SelectObject, SetBkMode,
        SetStretchBltMode, SetTextColor, SetViewportOrgEx, StretchBlt, TRANSPARENT,
    };
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::System::Threading::CreateMutexW;
    use windows_sys::Win32::UI::HiDpi::{DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, SetProcessDpiAwarenessContext};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{VK_DOWN, VK_ESCAPE, VK_LEFT, VK_RETURN, VK_RIGHT, VK_SPACE, VK_UP};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetCursorPos, GetMessageW, GetSystemMetrics,
        HWND_TOPMOST, IDC_CROSS, KBDLLHOOKSTRUCT, LoadCursorW, MSG, PostMessageW, PostQuitMessage, RegisterClassW, SM_CXVIRTUALSCREEN,
        SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, SWP_SHOWWINDOW, SetCursorPos, SetForegroundWindow, SetTimer,
        SetWindowPos, SetWindowsHookExW, TranslateMessage, UnhookWindowsHookEx, WH_KEYBOARD_LL, WM_APP, WM_DESTROY, WM_ERASEBKGND,
        WM_KEYDOWN, WM_KEYUP, WM_LBUTTONUP, WM_MOUSEMOVE, WM_PAINT, WM_RBUTTONUP, WM_SYSKEYDOWN, WM_SYSKEYUP, WM_TIMER, WNDCLASSW,
        WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP,
    };

    use super::{SPAN, dark_text, hex, pixel, place};

    const TIMEOUT_MS: u32 = 60_000;
    /// Posted by the keyboard hook: wparam says what to do.
    const WM_PICKER: u32 = WM_APP + 7;
    const DO_CANCEL: usize = 0;
    const DO_PICK: usize = 1;

    struct State {
        /// Top-left of all monitors together, in screen pixels.
        origin: (i32, i32),
        width: i32,
        shot_dc: HDC,
        bgra: Vec<u8>,
        /// Cursor in window pixels.
        cursor: (i32, i32),
        /// Where the lens and its label were last drawn (with the border), in window pixels.
        drawn: RECT,
        zoom: i32,
        label: i32,
        gap: i32,
        font: HFONT,
        result: Option<Option<[u8; 3]>>,
    }

    thread_local! {
        static STATE: RefCell<Option<State>> = const { RefCell::new(None) };
        static WINDOW: Cell<HWND> = const { Cell::new(null_mut()) };
    }

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(Some(0)).collect()
    }

    /// Some(color) after a pick, None when cancelled.
    pub fn pick() -> Result<Option<[u8; 3]>, &'static str> {
        // SAFETY: plain Win32 calls on this thread; every handle made here is freed before return.
        unsafe {
            let mutex = CreateMutexW(null(), 0, wide("Local\\windland-color-picker").as_ptr());
            if GetLastError() == ERROR_ALREADY_EXISTS {
                CloseHandle(mutex);
                return Err("the color picker is already open");
            }
            // Physical pixels everywhere, so the cursor and the copy of the screen line up.
            SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
            let result = run();
            CloseHandle(mutex);
            result
        }
    }

    unsafe fn run() -> Result<Option<[u8; 3]>, &'static str> {
        unsafe {
            let origin = (GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN));
            let (width, height) = (GetSystemMetrics(SM_CXVIRTUALSCREEN), GetSystemMetrics(SM_CYVIRTUALSCREEN));
            if width <= 0 || height <= 0 {
                return Err("could not read the screen size");
            }

            let screen = GetDC(null_mut());
            let scale = GetDeviceCaps(screen, LOGPIXELSY as i32).max(96);
            let shot_dc = CreateCompatibleDC(screen);
            let shot_bitmap = CreateCompatibleBitmap(screen, width, height);
            let shot_old = SelectObject(shot_dc, shot_bitmap);
            let copied = BitBlt(shot_dc, 0, 0, width, height, screen, origin.0, origin.1, SRCCOPY | CAPTUREBLT);
            ReleaseDC(null_mut(), screen);

            // The pixels themselves, read once: the bitmap may not stay selected meanwhile.
            let mut bgra = vec![0u8; width as usize * height as usize * 4];
            let mut info: BITMAPINFO = zeroed();
            info.bmiHeader.biSize = size_of::<BITMAPINFOHEADER>() as u32;
            info.bmiHeader.biWidth = width;
            info.bmiHeader.biHeight = -height; // top-down
            info.bmiHeader.biPlanes = 1;
            info.bmiHeader.biBitCount = 32;
            info.bmiHeader.biCompression = BI_RGB;
            SelectObject(shot_dc, shot_old);
            let lines = GetDIBits(shot_dc, shot_bitmap, 0, height as u32, bgra.as_mut_ptr().cast(), &mut info, DIB_RGB_COLORS);
            SelectObject(shot_dc, shot_bitmap);

            let free = |font: HFONT| {
                SelectObject(shot_dc, shot_old);
                DeleteObject(shot_bitmap);
                DeleteDC(shot_dc);
                if !font.is_null() {
                    DeleteObject(font);
                }
            };
            if copied == 0 || lines == 0 {
                free(null_mut());
                return Err("could not read the screen");
            }

            let size = |px: i32| px * scale / 96;
            let font = CreateFontW(-size(16), 0, 0, 0, 600, 0, 0, 0, 1, 0, 0, 5, 0, wide("Segoe UI").as_ptr());
            STATE.with_borrow_mut(|state| {
                *state = Some(State {
                    origin,
                    width,
                    shot_dc,
                    bgra,
                    cursor: (-1000, -1000),
                    drawn: RECT { left: 0, top: 0, right: 0, bottom: 0 },
                    zoom: size(9),
                    label: size(30),
                    gap: size(24),
                    font,
                    result: None,
                })
            });

            let instance = GetModuleHandleW(null());
            let class = wide("WindlandColorPicker");
            let window_class = WNDCLASSW {
                style: 0,
                lpfnWndProc: Some(window_proc),
                cbClsExtra: 0,
                cbWndExtra: 0,
                hInstance: instance,
                hIcon: null_mut(),
                hCursor: LoadCursorW(null_mut(), IDC_CROSS),
                hbrBackground: null_mut(),
                lpszMenuName: null(),
                lpszClassName: class.as_ptr(),
            };
            RegisterClassW(&window_class);
            let title = wide("Windland color picker");
            // A tool window: GlazeWM leaves it alone and it has no taskbar button.
            let hwnd = CreateWindowExW(
                WS_EX_TOOLWINDOW | WS_EX_TOPMOST,
                class.as_ptr(),
                title.as_ptr(),
                WS_POPUP,
                origin.0,
                origin.1,
                width,
                height,
                null_mut(),
                null_mut(),
                instance,
                null(),
            );
            if hwnd.is_null() {
                STATE.with_borrow_mut(|state| *state = None);
                free(font);
                return Err("could not open the picker window");
            }
            WINDOW.set(hwnd);
            // SetWindowPos, not ShowWindow: the first ShowWindow may follow the hidden start of
            // `shell-exec --hide-window`.
            SetWindowPos(hwnd, HWND_TOPMOST, origin.0, origin.1, width, height, SWP_SHOWWINDOW);
            SetForegroundWindow(hwnd);
            // Esc and the arrows work even when Windows keeps the focus elsewhere.
            let hook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_hook), instance, 0);
            SetTimer(hwnd, 1, TIMEOUT_MS, None);
            let mut point = POINT { x: 0, y: 0 };
            GetCursorPos(&mut point);
            move_to(hwnd, point.x - origin.0, point.y - origin.1);

            let mut msg: MSG = zeroed();
            while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            if !hook.is_null() {
                UnhookWindowsHookEx(hook);
            }
            WINDOW.set(null_mut());
            let state = STATE.with_borrow_mut(Option::take);
            free(font);
            Ok(state.and_then(|state| state.result).flatten())
        }
    }

    unsafe extern "system" fn window_proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        // SAFETY: called by Windows on this thread with a valid window.
        unsafe {
            match msg {
                WM_MOUSEMOVE => {
                    let x = (lparam & 0xFFFF) as i16 as i32;
                    let y = ((lparam >> 16) & 0xFFFF) as i16 as i32;
                    move_to(hwnd, x, y);
                    0
                }
                // On release: the button-up would otherwise reach the window below.
                WM_LBUTTONUP => finish(hwnd, true),
                WM_RBUTTONUP => finish(hwnd, false),
                WM_TIMER => finish(hwnd, false),
                WM_PICKER => finish(hwnd, wparam == DO_PICK),
                WM_ERASEBKGND => 1,
                WM_PAINT => {
                    paint(hwnd);
                    0
                }
                WM_DESTROY => {
                    PostQuitMessage(0);
                    0
                }
                _ => DefWindowProcW(hwnd, msg, wparam, lparam),
            }
        }
    }

    unsafe extern "system" fn keyboard_hook(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        // SAFETY: for WH_KEYBOARD_LL, lparam points to a KBDLLHOOKSTRUCT while the hook runs.
        unsafe {
            let hwnd = WINDOW.get();
            let message = wparam as u32;
            if code >= 0 && !hwnd.is_null() {
                let key = (*(lparam as *const KBDLLHOOKSTRUCT)).vkCode as u16;
                let down = message == WM_KEYDOWN || message == WM_SYSKEYDOWN;
                let up = message == WM_KEYUP || message == WM_SYSKEYUP;
                let step = match key {
                    VK_LEFT => Some((-1, 0)),
                    VK_RIGHT => Some((1, 0)),
                    VK_UP => Some((0, -1)),
                    VK_DOWN => Some((0, 1)),
                    _ => None,
                };
                let handled = step.is_some() || matches!(key, VK_ESCAPE | VK_RETURN | VK_SPACE);
                if handled && down {
                    if let Some((dx, dy)) = step {
                        let mut point = POINT { x: 0, y: 0 };
                        GetCursorPos(&mut point);
                        SetCursorPos(point.x + dx, point.y + dy);
                    } else {
                        let what = if key == VK_ESCAPE { DO_CANCEL } else { DO_PICK };
                        PostMessageW(hwnd, WM_PICKER, what, 0);
                    }
                }
                // Swallowed both ways, so the window below never sees half a key press.
                if handled && (down || up) {
                    return 1;
                }
            }
            CallNextHookEx(null_mut(), code, wparam, lparam)
        }
    }

    /// Records the answer once and closes the window.
    unsafe fn finish(hwnd: HWND, take: bool) -> LRESULT {
        let first = STATE.with_borrow_mut(|state| {
            let Some(state) = state.as_mut() else { return false };
            if state.result.is_some() {
                return false;
            }
            let (x, y) = state.cursor;
            state.result = Some(if take { pixel(&state.bgra, state.width, x, y) } else { None });
            true
        });
        if first {
            // SAFETY: our own window, outside any borrow of STATE (DestroyWindow sends messages).
            unsafe { DestroyWindow(hwnd) };
        }
        0
    }

    unsafe fn move_to(hwnd: HWND, x: i32, y: i32) {
        let rects = STATE.with_borrow_mut(|state| {
            let state = state.as_mut()?;
            state.cursor = (x, y);
            let old = state.drawn;
            let new = lens_frame(state);
            state.drawn = new;
            Some((old, new))
        });
        if let Some((old, new)) = rects {
            // SAFETY: our own window.
            unsafe {
                InvalidateRect(hwnd, &old, 0);
                InvalidateRect(hwnd, &new, 0);
            }
        }
    }

    /// The lens with its label and border, in window pixels, kept on the cursor's monitor.
    fn lens_frame(state: &State) -> RECT {
        let side = SPAN * state.zoom;
        let (x, y) = state.cursor;
        let point = POINT { x: x + state.origin.0, y: y + state.origin.1 };
        // SAFETY: plain Win32 calls with a filled-in struct.
        let area = unsafe {
            let monitor = MonitorFromPoint(point, MONITOR_DEFAULTTONEAREST);
            let mut info: MONITORINFO = zeroed();
            info.cbSize = size_of::<MONITORINFO>() as u32;
            GetMonitorInfoW(monitor, &mut info);
            let r = info.rcMonitor;
            (r.left - state.origin.0, r.top - state.origin.1, r.right - state.origin.0, r.bottom - state.origin.1)
        };
        let border = 2;
        let size = (side + 2 * border, side + state.label + 2 * border);
        let (left, top) = place((x, y), size, state.gap, area);
        RECT { left, top, right: left + size.0, bottom: top + size.1 }
    }

    unsafe fn paint(hwnd: HWND) {
        STATE.with_borrow(|state| {
            // SAFETY: BeginPaint/EndPaint pair on our own window; GDI objects freed here.
            unsafe {
                let mut ps: PAINTSTRUCT = zeroed();
                let hdc = BeginPaint(hwnd, &mut ps);
                if let Some(state) = state.as_ref() {
                    let area = ps.rcPaint;
                    let (width, height) = (area.right - area.left, area.bottom - area.top);
                    if width > 0 && height > 0 {
                        // Drawn off screen first, then copied in one go: no flicker.
                        let back = CreateCompatibleDC(hdc);
                        let bitmap = CreateCompatibleBitmap(hdc, width, height);
                        let old = SelectObject(back, bitmap);
                        SetViewportOrgEx(back, -area.left, -area.top, null_mut());
                        BitBlt(back, area.left, area.top, width, height, state.shot_dc, area.left, area.top, SRCCOPY);
                        draw_lens(back, state);
                        SetViewportOrgEx(back, 0, 0, null_mut());
                        BitBlt(hdc, area.left, area.top, width, height, back, 0, 0, SRCCOPY);
                        SelectObject(back, old);
                        DeleteObject(bitmap);
                        DeleteDC(back);
                    }
                }
                EndPaint(hwnd, &ps);
            }
        });
    }

    fn rgb([r, g, b]: [u8; 3]) -> u32 {
        r as u32 | ((g as u32) << 8) | ((b as u32) << 16)
    }

    unsafe fn fill(dc: HDC, rect: &RECT, color: u32) {
        // SAFETY: a brush made and freed here.
        unsafe {
            let brush = CreateSolidBrush(color);
            FillRect(dc, rect, brush);
            DeleteObject(brush);
        }
    }

    unsafe fn frame(dc: HDC, rect: &RECT, color: u32) {
        // SAFETY: a brush made and freed here.
        unsafe {
            let brush = CreateSolidBrush(color);
            FrameRect(dc, rect, brush);
            DeleteObject(brush);
        }
    }

    unsafe fn draw_lens(dc: HDC, state: &State) {
        let (x, y) = state.cursor;
        let Some(color) = pixel(&state.bgra, state.width, x, y) else { return };
        let outer = state.drawn;
        let zoom = state.zoom;
        let side = SPAN * zoom;
        let (left, top) = (outer.left + 2, outer.top + 2);
        // SAFETY: drawing into the back buffer handed in by paint.
        unsafe {
            fill(dc, &outer, rgb([24, 24, 27]));
            SetStretchBltMode(dc, COLORONCOLOR);
            StretchBlt(dc, left, top, side, side, state.shot_dc, x - SPAN / 2, y - SPAN / 2, SPAN, SPAN, SRCCOPY);
            // The picked pixel: a white box inside a black one, visible on any color.
            let middle = SPAN / 2 * zoom;
            let cell = RECT { left: left + middle, top: top + middle, right: left + middle + zoom, bottom: top + middle + zoom };
            frame(dc, &RECT { left: cell.left - 1, top: cell.top - 1, right: cell.right + 1, bottom: cell.bottom + 1 }, 0);
            frame(dc, &cell, rgb([255, 255, 255]));

            let mut label = RECT { left, top: top + side, right: left + side, bottom: top + side + state.label };
            fill(dc, &label, rgb(color));
            let previous = SelectObject(dc, state.font);
            SetBkMode(dc, TRANSPARENT as i32);
            SetTextColor(dc, if dark_text(color) { rgb([17, 17, 17]) } else { rgb([250, 250, 250]) });
            let mut text: Vec<u16> = hex(color).encode_utf16().collect();
            DrawTextW(dc, text.as_mut_ptr(), text.len() as i32, &mut label, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
            SelectObject(dc, previous);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hex_codes() {
        assert_eq!(hex([30, 144, 255]), "#1E90FF");
        assert_eq!(hex([0, 0, 0]), "#000000");
    }

    #[test]
    fn text_color_follows_brightness() {
        assert!(dark_text([255, 255, 255]));
        assert!(dark_text([255, 221, 0]));
        assert!(!dark_text([0, 0, 0]));
        assert!(!dark_text([30, 60, 160]));
    }

    #[test]
    fn lens_flips_near_edges() {
        let area = (0, 0, 1920, 1080);
        assert_eq!(place((100, 100), (150, 180), 24, area), (124, 124));
        assert_eq!(place((1900, 100), (150, 180), 24, area), (1726, 124));
        assert_eq!(place((100, 1070), (150, 180), 24, area), (124, 866));
        // A second monitor left of the main one starts at a negative x.
        assert_eq!(place((-1900, 50), (150, 180), 24, (-1920, 0, 0, 1080)), (-1876, 74));
    }

    #[test]
    fn reads_bgra_pixels() {
        // 2 x 2: blue, green / red, white (stored as B, G, R, A).
        let bgra = [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255];
        assert_eq!(pixel(&bgra, 2, 0, 0), Some([0, 0, 255]));
        assert_eq!(pixel(&bgra, 2, 1, 0), Some([0, 255, 0]));
        assert_eq!(pixel(&bgra, 2, 0, 1), Some([255, 0, 0]));
        assert_eq!(pixel(&bgra, 2, 1, 1), Some([255, 255, 255]));
        assert_eq!(pixel(&bgra, 2, 2, 0), None);
        assert_eq!(pixel(&bgra, 2, 0, 2), None);
        assert_eq!(pixel(&bgra, 2, -1, 0), None);
    }
}
