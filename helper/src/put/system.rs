//! Windows' own window to choose a folder, and its own way to copy, move and recycle files: the
//! ones that Explorer uses.

use std::ffi::OsString;
use std::os::windows::ffi::OsStringExt;
use std::path::{Path, PathBuf};

use windows::Win32::Foundation::ERROR_CANCELLED;
use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree};
use windows::Win32::UI::Shell::{
    FILEOPERATION_FLAGS, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOCONFIRMMKDIR, FOF_RENAMEONCOLLISION, FOF_WANTNUKEWARNING, FOFX_RECYCLEONDELETE,
    FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS, FileOpenDialog, FileOperation, IFileOpenDialog, IFileOperation, IShellItem, SHCreateItemFromParsingName,
    SIGDN_FILESYSPATH,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DestroyWindow, GetSystemMetrics, SM_CXSCREEN, SM_CYSCREEN, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP,
};
use windows::core::{HRESULT, HSTRING, Result, w};

use crate::picked;
use crate::share::names;

/// COPYENGINE_E_USER_CANCELLED
const STOPPED: HRESULT = HRESULT(0x8027_0000_u32 as i32);

fn item(path: &Path) -> Result<IShellItem> {
    // SAFETY: the path lives until the call is over.
    unsafe { SHCreateItemFromParsingName(&HSTRING::from(path.as_os_str()), None) }
}

/// None when it was closed without one. It opens at `start`, or else where you were the last time,
/// and the first time at `home`.
pub fn ask_folder(title: &str, button: &str, start: Option<&Path>, home: &Path) -> Result<Option<PathBuf>> {
    // SAFETY: the dialog is used on this thread only, and the window that it belongs to is there
    // until it is closed. Its path is copied before it is freed.
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let dialog: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
        dialog.SetOptions(dialog.GetOptions()? | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM)?;
        dialog.SetTitle(&HSTRING::from(title))?;
        dialog.SetOkButtonLabel(&HSTRING::from(button))?;
        dialog.SetDefaultFolder(&item(home)?)?;
        if let Some(start) = start {
            dialog.SetFolder(&item(start)?)?;
        }
        // In the middle of the screen, and in front: this program has no window of its own.
        let (x, y) = (GetSystemMetrics(SM_CXSCREEN) / 2, GetSystemMetrics(SM_CYSCREEN) / 2);
        let owner = CreateWindowExW(WS_EX_TOPMOST | WS_EX_TOOLWINDOW, w!("STATIC"), w!(""), WS_POPUP, x, y, 0, 0, None, None, None, None)?;
        let shown = dialog.Show(Some(owner));
        let _ = DestroyWindow(owner);
        if let Err(error) = shown {
            return if error.code() == ERROR_CANCELLED.to_hresult() { Ok(None) } else { Err(error) };
        }
        let name = dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
        let path = PathBuf::from(OsString::from_wide(name.as_wide()));
        CoTaskMemFree(Some(name.0 as *const _));
        Ok(Some(path))
    }
}

fn operation(flags: FILEOPERATION_FLAGS) -> Result<IFileOperation> {
    // SAFETY: nothing is handed over but the flags.
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let operation: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_INPROC_SERVER)?;
        operation.SetOperationFlags(flags)?;
        Ok(operation)
    }
}

/// Whether it did everything: false when you stopped it.
fn perform(operation: &IFileOperation) -> Result<bool> {
    // SAFETY: the operation has all it needs.
    unsafe {
        match operation.PerformOperations() {
            Err(error) if error.code() == STOPPED => Ok(false),
            Err(error) => Err(error),
            Ok(()) => Ok(!operation.GetAnyOperationsAborted()?.as_bool()),
        }
    }
}

/// Copies or moves them into a folder, beside what is there. Gives the new place of the first one,
/// or None when you stopped it.
pub fn put(paths: &[PathBuf], folder: &Path, is_move: bool) -> Result<Option<PathBuf>> {
    // Moving something to where it is would only rename it.
    let (there, others): (Vec<&PathBuf>, Vec<&PathBuf>) = paths.iter().partition(|path| is_move && path.parent() == Some(folder));
    if others.is_empty() {
        return Ok(there.first().map(|path| path.to_path_buf()));
    }
    let operation = operation(FOF_NOCONFIRMMKDIR | FOF_RENAMEONCOLLISION | FOF_ALLOWUNDO)?;
    let to = item(folder)?;
    let mut first = None;
    for path in others {
        let target = names::free(folder, &picked::name_of(path));
        let (from, name) = (item(path)?, HSTRING::from(picked::name_of(&target)));
        // SAFETY: the operation keeps what it needs of these.
        unsafe {
            if is_move { operation.MoveItem(&from, &to, &name, None)? } else { operation.CopyItem(&from, &to, &name, None)? }
        }
        first.get_or_insert(target);
    }
    Ok(if perform(&operation)? { first } else { None })
}

/// Puts them in the recycle bin; Windows asks first where there is none. False when it did not.
pub fn recycle(paths: &[PathBuf]) -> Result<bool> {
    let operation = operation(FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_WANTNUKEWARNING | FOFX_RECYCLEONDELETE)?;
    for path in paths {
        // SAFETY: the operation keeps what it needs of it.
        unsafe { operation.DeleteItem(&item(path)?, None)? };
    }
    perform(&operation)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn puts_them_beside_what_is_there() {
        let root = std::env::temp_dir().join(format!("windland-put-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let (from, to) = (root.join("from"), root.join("to"));
        std::fs::create_dir_all(from.join("stems")).unwrap();
        std::fs::create_dir(&to).unwrap();
        std::fs::write(from.join("mix.wav"), b"mix").unwrap();
        std::fs::write(from.join(r"stems\bass.wav"), b"bass").unwrap();
        let mix = [from.join("mix.wav")];
        assert_eq!(put(&mix, &to, false).unwrap(), Some(to.join("mix.wav")));
        assert_eq!(put(&mix, &to, false).unwrap(), Some(to.join("mix (2).wav")));
        assert!(mix[0].is_file() && to.join("mix (2).wav").is_file());
        assert_eq!(put(&[mix[0].clone(), from.join("stems")], &to, true).unwrap(), Some(to.join("mix (3).wav")));
        assert!(!mix[0].exists() && !from.join("stems").exists());
        assert_eq!(std::fs::read(to.join(r"stems\bass.wav")).unwrap(), b"bass");
        // It is there already.
        assert_eq!(put(&[to.join("mix.wav")], &to, true).unwrap(), Some(to.join("mix.wav")));
        assert_eq!(std::fs::read_dir(&to).unwrap().count(), 4);
        std::fs::remove_dir_all(root).unwrap();
    }
}
