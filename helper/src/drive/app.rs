//! The Google Drive app (Drive for desktop). Every account that streams its files is a drive of its
//! own, and a file in it carries its id in the cloud as a stream, "user.drive.id".

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::{shell, store};

/// The accounts that were there the last time, to offer them before the app runs.
const KNOWN_FILE: &str = "drive-accounts.json";
/// It needs about 15 seconds on a slow start.
const STARTS_WITHIN: Duration = Duration::from_secs(90);
/// The drives of several accounts come one after the other.
const SETTLES: Duration = Duration::from_secs(3);
const LOOK_EVERY: Duration = Duration::from_millis(300);
/// What it calls itself in Explorer's menu, in the languages of its own window.
const SHARE: [&str; 3] = ["share", "bagikan", "berbagi"];

pub struct Account {
    /// Of its "My Drive".
    pub id: String,
    /// Its e-mail address, as far as the name of a drive has room for it.
    pub name: String,
    /// "My Drive", whatever it is called in your language. Empty before the app runs.
    pub folder: PathBuf,
}

#[derive(Serialize, Deserialize)]
struct Known {
    id: String,
    name: String,
}

/// The newest version that is installed.
pub fn program() -> Option<PathBuf> {
    let folder = PathBuf::from(std::env::var_os("ProgramFiles")?).join(r"Google\Drive File Stream");
    let version = |path: &Path| path.file_name()?.to_str()?.split('.').map(|part| part.parse::<u32>().ok()).collect::<Option<Vec<_>>>();
    let (_, newest) = std::fs::read_dir(folder).ok()?.flatten().filter_map(|entry| Some((version(&entry.path())?, entry.path()))).max()?;
    Some(newest.join("GoogleDriveFS.exe")).filter(|path| path.is_file())
}

/// Those that are there, or that were the last time.
pub fn known() -> Vec<Account> {
    let mounted = mounted();
    if !mounted.is_empty() {
        return mounted;
    }
    store::read::<Vec<Known>>(KNOWN_FILE).into_iter().map(|one| Account { id: one.id, name: one.name, folder: PathBuf::new() }).collect()
}

/// The accounts once they are there. Starts the app if it has to, and says so with `starting`.
/// `wanted`: no need to wait for the others.
pub fn ready(wanted: &str, starting: impl FnOnce(), is_over: &dyn Fn() -> bool) -> Result<Vec<Account>, String> {
    let program = program().ok_or("drive-missing")?;
    let mut found = mounted();
    if found.is_empty() {
        starting();
        if !is_running() {
            shell::execute(&program.to_string_lossy(), Some("--startup_mode"))?;
        }
        let since = Instant::now();
        let mut changed = Instant::now();
        while since.elapsed() < STARTS_WITHIN && !is_over() {
            std::thread::sleep(LOOK_EVERY);
            let now = mounted();
            if now.len() != found.len() {
                changed = Instant::now();
            }
            found = now;
            if found.iter().any(|one| one.id == wanted) || (!found.is_empty() && changed.elapsed() >= SETTLES) {
                break;
            }
        }
    }
    let known: Vec<Known> = found.iter().map(|one| Known { id: one.id.clone(), name: one.name.clone() }).collect();
    if !known.is_empty() && (wanted == "any" || store::read::<Vec<Known>>(KNOWN_FILE).len() < known.len()) {
        let _ = store::write(KNOWN_FILE, &known);
    }
    Ok(found)
}

/// Its id in the cloud; None while it is only here.
pub fn cloud_id(path: &Path) -> Option<String> {
    let id = std::fs::read_to_string(format!("{}:user.drive.id", path.display())).ok()?;
    let id = id.trim_matches(['\0', ' ', '\n', '\r']);
    (!id.is_empty() && !id.starts_with("local")).then(|| id.to_string())
}

fn mounted() -> Vec<Account> {
    system::drives().into_iter().filter_map(|(root, label)| account(&root, &label)).collect()
}

fn account(root: &str, label: &str) -> Option<Account> {
    let folders = std::fs::read_dir(root).ok()?.flatten().map(|entry| entry.path()).filter(|path| path.is_dir());
    // The ids of the top folder of a drive start like this.
    let (folder, id) = folders.filter_map(|path| Some((path.clone(), cloud_id(&path)?))).find(|(_, id)| id.starts_with("0A"))?;
    Some(Account { id, name: label.split(" - ").next().unwrap_or(label).into(), folder })
}

fn is_running() -> bool {
    crate::game::system::processes().iter().any(|(_, name)| name.eq_ignore_ascii_case("GoogleDriveFS.exe"))
}

/// Does what "Share with Google Drive" in Explorer's menu does: Google Drive's window to share it.
/// That menu is empty everywhere when Google Drive was started from a packaged app (from the
/// Microsoft Store, or Claude's): what it writes in the registry then stays in there. Quitting it
/// and starting it again helps.
pub fn open_sharing(path: &Path) -> Result<(), String> {
    system::pick_from_menu(path, |text| {
        let text = text.to_lowercase();
        SHARE.iter().any(|word| text.starts_with(word))
    })
    .map_err(|error| format!("Google Drive's menu: {error}"))
}

mod system {
    use std::path::Path;

    use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx, IDataObject};
    use windows::Win32::UI::Shell::{BHID_DataObject, CMF_NORMAL, CMINVOKECOMMANDINFO, IContextMenu, IShellExtInit, IShellItem, SHCreateItemFromParsingName};
    use windows::Win32::UI::WindowsAndMessaging::{
        CreatePopupMenu, DestroyMenu, GetMenuItemCount, GetMenuItemID, GetMenuStringW, MF_BYPOSITION, SW_SHOWNORMAL,
    };
    use windows::core::{Error, GUID, HSTRING, Interface, PCSTR, Result};
    use windows_sys::Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW};
    use windows_sys::Win32::System::WindowsProgramming::DRIVE_FIXED;

    /// What Google Drive adds to Explorer's menu ("DriveFS ContextMenu Handler").
    const MENU: GUID = GUID::from_u128(0xEE15C2BD_CECB_49F8_A113_CA1BFC528F5B);
    const FIRST: u32 = 1;
    const LAST: u32 = 0x7fff;

    /// The drives that may be Google's, with their names: it makes FAT32 ones.
    pub fn drives() -> Vec<(String, String)> {
        // SAFETY: no arguments.
        let there = unsafe { GetLogicalDrives() };
        (0..26u8).filter(|n| there & 1 << n != 0).map(|n| format!("{}:\\", (b'A' + n) as char)).filter_map(|root| Some((root.clone(), label(&root)?))).collect()
    }

    fn label(root: &str) -> Option<String> {
        let root: Vec<u16> = root.encode_utf16().chain(Some(0)).collect();
        // As long as Windows allows them to be: Google's driver says "bad length" to less.
        let (mut name, mut format) = ([0u16; 261], [0u16; 261]);
        // SAFETY: the name ends with a zero, and both buffers are as long as they say.
        let is_there = unsafe {
            GetDriveTypeW(root.as_ptr()) == DRIVE_FIXED
                && GetVolumeInformationW(
                    root.as_ptr(),
                    name.as_mut_ptr(),
                    name.len() as u32,
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    format.as_mut_ptr(),
                    format.len() as u32,
                ) != 0
        };
        let text = |buffer: &[u16]| String::from_utf16_lossy(buffer.split(|c| *c == 0).next().unwrap_or_default());
        (is_there && text(&format) == "FAT32").then(|| text(&name))
    }

    /// Chooses the first item of Google Drive's menu for this file that `is_wanted`.
    pub fn pick_from_menu(path: &Path, is_wanted: impl Fn(&str) -> bool) -> Result<()> {
        // SAFETY: as documented for a menu extension: it gets the file first, then fills our menu,
        // then hears which item was chosen. The menu is ours and destroyed afterwards.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(path.as_os_str()), None)?;
            let data: IDataObject = item.BindToHandler(None, &BHID_DataObject)?;
            let extension: IContextMenu = CoCreateInstance(&MENU, None, CLSCTX_INPROC_SERVER)?;
            extension.cast::<IShellExtInit>()?.Initialize(None, &data, Default::default())?;
            let menu = CreatePopupMenu()?;
            extension.QueryContextMenu(menu, 0, FIRST, LAST, CMF_NORMAL).ok()?;
            let about = |at| {
                let mut text = [0u16; 128];
                let length = GetMenuStringW(menu, at as u32, Some(&mut text), MF_BYPOSITION).max(0) as usize;
                (GetMenuItemID(menu, at), String::from_utf16_lossy(&text[..length]).replace('&', ""))
            };
            let items: Vec<(u32, String)> = (0..GetMenuItemCount(Some(menu))).map(about).collect();
            let _ = DestroyMenu(menu);
            let wanted = items.iter().find(|(id, text)| (FIRST..=LAST).contains(id) && is_wanted(text));
            let (id, _) = wanted.ok_or_else(|| Error::new(windows::Win32::Foundation::E_FAIL, format!("not in {items:?}")))?;
            extension.InvokeCommand(&CMINVOKECOMMANDINFO {
                cbSize: size_of::<CMINVOKECOMMANDINFO>() as u32,
                lpVerb: PCSTR((id - FIRST) as usize as *const u8),
                nShow: SW_SHOWNORMAL.0,
                ..Default::default()
            })
        }
    }
}
