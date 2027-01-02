//! Files out of the shelf, the way they come out of Explorer: real files, for any program.
//!
//! The mouse button went down on the bar, and as long as it stays down Windows gives the mouse to the
//! bar. So a window that nobody sees comes up under the pointer, and the button goes up and down
//! again on it. From there it is an ordinary drag, with this program as its source.

use std::cell::Cell;
use std::ffi::c_void;
use std::mem::{ManuallyDrop, size_of, zeroed};
use std::path::PathBuf;
use std::ptr::{null, null_mut};
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{DRAGDROP_S_DROP, HGLOBAL};
use windows::Win32::System::Com::{DVASPECT_CONTENT, FORMATETC, IDataObject, STGMEDIUM, STGMEDIUM_0, TYMED_HGLOBAL};
use windows::Win32::System::Ole::{DROPEFFECT_COPY, DROPEFFECT_LINK, DROPEFFECT_MOVE, OleInitialize};
use windows::Win32::UI::Shell::Common::ITEMIDLIST;
use windows::Win32::UI::Shell::{BHID_DataObject, ILFree, SHCreateShellItemArrayFromIDLists, SHParseDisplayName};
use windows::core::{Error, HRESULT, HSTRING, Interface, Result, link};
use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows_sys::Win32::System::DataExchange::RegisterClipboardFormatW;
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Memory::{GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalUnlock};
use windows_sys::Win32::UI::HiDpi::{DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, SetProcessDpiAwarenessContext};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP,
    MOUSEINPUT, SendInput, VK_LBUTTON, VK_RBUTTON,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GA_ROOT, GetAncestor, GetCursorPos, GetSystemMetrics, HWND_TOPMOST,
    LWA_ALPHA, MSG, PM_REMOVE, PeekMessageW, RegisterClassW, SM_SWAPBUTTON, SM_XVIRTUALSCREEN, SWP_NOACTIVATE, SWP_SHOWWINDOW,
    SetForegroundWindow, SetLayeredWindowAttributes, SetWindowPos, WM_LBUTTONDOWN, WNDCLASSW, WS_EX_LAYERED, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
    WS_POPUP, WindowFromPoint,
};

// As in the windows crate, which does not tell a drop from a drag that was given up.
link!("shell32.dll" "system" fn SHDoDragDrop(hwnd: *mut c_void, data: *mut c_void, source: *mut c_void, allowed: u32, effect: *mut u32) -> HRESULT);

/// Around the pointer: it goes on moving until the window is there.
const SIZE: i32 = 240;
const PATIENCE: Duration = Duration::from_millis(500);
const A_MOMENT: Duration = Duration::from_secs(5);

thread_local! {
    static IS_PRESSED: Cell<bool> = const { Cell::new(false) };
}

/// `on_start`: from now on they hang on the mouse. `on_end`: whether somebody took them. Nobody does
/// after Esc, where files are not wanted, or when the button was up before it started.
pub fn drag(paths: &[PathBuf], on_start: impl FnOnce(), on_end: impl FnOnce(bool)) -> Result<()> {
    // SAFETY: plain calls on this thread. The window and the data are there until the drag is over.
    unsafe {
        SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        OleInitialize(None)?;
        let data = data_of(paths)?;
        let Some(window) = take_button()? else {
            on_end(false);
            return Ok(());
        };
        // Out of the way, or it would be what the files are over. Not hidden: as the window in front it
        // gets the mouse wherever that goes, and Esc as well.
        SetWindowPos(window, HWND_TOPMOST, GetSystemMetrics(SM_XVIRTUALSCREEN) - SIZE, 0, 1, 1, SWP_NOACTIVATE);
        on_start();
        let mut effect = 0;
        let allowed = (DROPEFFECT_COPY | DROPEFFECT_MOVE | DROPEFFECT_LINK).0;
        let result = SHDoDragDrop(null_mut(), data.as_raw(), null_mut(), allowed, &mut effect);
        let is_dropped = result == DRAGDROP_S_DROP && effect != 0;
        if is_dropped {
            // You go on where you let go of them. Explorer would stay in front, but this is the bar.
            let mut at = POINT { x: 0, y: 0 };
            GetCursorPos(&mut at);
            SetForegroundWindow(GetAncestor(WindowFromPoint(at), GA_ROOT));
        }
        DestroyWindow(window);
        result.ok()?;
        on_end(is_dropped);
        // Explorer would still be there for a program that reads the files a moment after the drop.
        let end = Instant::now() + A_MOMENT;
        while is_dropped && Instant::now() < end {
            answer();
            std::thread::sleep(Duration::from_millis(5));
        }
        Ok(())
    }
}

/// Windows delivers what other programs ask, and where the mouse went down, as messages.
fn answer() {
    // SAFETY: messages of this thread, one at a time.
    unsafe {
        let mut message: MSG = zeroed();
        while PeekMessageW(&mut message, null_mut(), 0, 0, PM_REMOVE) != 0 {
            DispatchMessageW(&message);
        }
    }
}

/// What Explorer would hand over for these files. They are copied unless you ask for something else:
/// what lies on the shelf stays where it was.
fn data_of(paths: &[PathBuf]) -> Result<IDataObject> {
    // SAFETY: the lists are freed once the array has its own copies of them.
    unsafe {
        let mut lists: Vec<*const ITEMIDLIST> = Vec::new();
        let mut result = Ok(());
        for path in paths {
            let mut list = null_mut();
            result = SHParseDisplayName(&HSTRING::from(path.as_os_str()), None, &mut list, 0, None);
            if result.is_err() {
                break;
            }
            lists.push(list);
        }
        let items = result.and_then(|()| SHCreateShellItemArrayFromIDLists(&lists));
        lists.iter().for_each(|list| ILFree(Some(*list)));
        let data: IDataObject = items?.BindToHandler(None, &BHID_DataObject)?;
        prefer_copy(&data)?;
        Ok(data)
    }
}

fn prefer_copy(data: &IDataObject) -> Result<()> {
    let name = wide("Preferred DropEffect");
    // SAFETY: four bytes of our own, which the data object frees.
    unsafe {
        let memory = GlobalAlloc(GMEM_MOVEABLE, size_of::<u32>());
        let place = GlobalLock(memory).cast::<u32>();
        if place.is_null() {
            return Err(Error::from_thread());
        }
        *place = DROPEFFECT_COPY.0;
        GlobalUnlock(memory);
        let format = FORMATETC { cfFormat: RegisterClipboardFormatW(name.as_ptr()) as u16, ptd: null_mut(), dwAspect: DVASPECT_CONTENT.0, lindex: -1, tymed: TYMED_HGLOBAL.0 as u32 };
        let medium = STGMEDIUM { tymed: TYMED_HGLOBAL.0 as u32, u: STGMEDIUM_0 { hGlobal: HGLOBAL(memory) }, pUnkForRelease: ManuallyDrop::new(None) };
        data.SetData(&format, &medium, true)
    }
}

/// A window of ours that the button went down on, or None when it is up already.
unsafe fn take_button() -> Result<Option<HWND>> {
    unsafe {
        // Windows speaks of the left button here, also when left and right are swapped.
        let (key, up, down) = if GetSystemMetrics(SM_SWAPBUTTON) == 0 { (VK_LBUTTON, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_LEFTDOWN) } else { (VK_RBUTTON, MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_RIGHTDOWN) };
        let instance = GetModuleHandleW(null());
        let class = wide("WindlandShelfDrag");
        let window_class = WNDCLASSW { lpfnWndProc: Some(window_proc), hInstance: instance, lpszClassName: class.as_ptr(), ..zeroed() };
        RegisterClassW(&window_class);
        let mut at = POINT { x: 0, y: 0 };
        GetCursorPos(&mut at);
        let (x, y) = (at.x - SIZE / 2, at.y - SIZE / 2);
        let window = CreateWindowExW(WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_LAYERED, class.as_ptr(), null(), WS_POPUP, x, y, SIZE, SIZE, null_mut(), null_mut(), instance, null());
        if window.is_null() {
            return Err(Error::from_thread());
        }
        // As good as invisible. With nothing at all the mouse would go through it.
        SetLayeredWindowAttributes(window, 0, 1, LWA_ALPHA);
        SetWindowPos(window, HWND_TOPMOST, x, y, SIZE, SIZE, SWP_SHOWWINDOW);
        if GetAsyncKeyState(key as i32) >= 0 {
            DestroyWindow(window);
            return Ok(None);
        }
        let mouse = |flags| INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dwFlags: flags, ..zeroed() } } };
        let both = [mouse(up), mouse(down)];
        SendInput(both.len() as u32, both.as_ptr(), size_of::<INPUT>() as i32);
        let start = Instant::now();
        while !IS_PRESSED.get() {
            if start.elapsed() > PATIENCE {
                DestroyWindow(window);
                return Err(Error::new(HRESULT(-1), "the mouse button did not come over"));
            }
            answer();
            std::thread::sleep(Duration::from_millis(1));
        }
        Ok(Some(window))
    }
}

unsafe extern "system" fn window_proc(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if message == WM_LBUTTONDOWN {
        IS_PRESSED.set(true);
        return 0;
    }
    // SAFETY: called by Windows on this thread, with a window of this class.
    unsafe { DefWindowProcW(window, message, wparam, lparam) }
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(Some(0)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;
    use windows::Win32::Foundation::POINTL;
    use windows::Win32::System::Ole::{DROPEFFECT, IDropTarget};
    use windows::Win32::System::SystemServices::{MK_LBUTTON, MK_SHIFT, MODIFIERKEYS_FLAGS};
    use windows::Win32::UI::Shell::{BHID_SFUIObject, IShellItem, SHCreateItemFromParsingName};

    /// The files come over a folder, as Explorer would open it: what it would do with them.
    fn over(folder: &Path, data: &IDataObject, keys: MODIFIERKEYS_FLAGS) -> (IDropTarget, DROPEFFECT) {
        unsafe {
            let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(folder.as_os_str()), None).unwrap();
            let target: IDropTarget = item.BindToHandler(None, &BHID_SFUIObject).unwrap();
            let mut effect = DROPEFFECT_COPY | DROPEFFECT_MOVE | DROPEFFECT_LINK;
            target.DragEnter(data, keys, POINTL::default(), &mut effect).unwrap();
            (target, effect)
        }
    }

    /// A file, and a folder to take it to.
    fn places(name: &str) -> (PathBuf, PathBuf, PathBuf) {
        let here = std::env::temp_dir().join(format!("windland-{name}-{}", std::process::id()));
        let (from, to) = (here.join("from"), here.join("to"));
        std::fs::create_dir_all(&from).unwrap();
        std::fs::create_dir_all(&to).unwrap();
        let file = from.join("mix v3 ünï.wav");
        std::fs::write(&file, "x").unwrap();
        (here, file, to)
    }

    #[test]
    fn a_folder_copies_them_and_moves_them_with_shift() {
        let (here, file, to) = places("over");
        unsafe { OleInitialize(None).unwrap() };
        let data = data_of(std::slice::from_ref(&file)).unwrap();
        assert_eq!(over(&to, &data, MK_LBUTTON).1, DROPEFFECT_COPY);
        assert_eq!(over(&to, &data, MK_LBUTTON | MK_SHIFT).1, DROPEFFECT_MOVE);
        std::fs::remove_dir_all(&here).unwrap();
    }

    #[test]
    fn let_go_over_a_folder_it_has_a_copy_and_the_file_stays() {
        let (here, file, to) = places("drop");
        unsafe { OleInitialize(None).unwrap() };
        let data = data_of(std::slice::from_ref(&file)).unwrap();
        let (target, mut effect) = over(&to, &data, MK_LBUTTON);
        unsafe { target.Drop(&data, MK_LBUTTON, POINTL::default(), &mut effect).unwrap() };
        assert_eq!(std::fs::read(to.join(file.file_name().unwrap())).unwrap(), b"x");
        assert!(file.exists());
        std::fs::remove_dir_all(&here).unwrap();
    }
}
