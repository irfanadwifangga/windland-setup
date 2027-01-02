//! The Alt+Space launcher's helper. The launcher itself is a Zebar widget (zebar/src/launcher);
//! this file gives it what a web page cannot get: the Start menu's apps with their icons, the
//! keyboard focus, and a memory of what was opened how often.
//!
//!   windland launcher apps          { ok, apps: [{ id, name, icon }], usage: { key: score } }
//!   windland launcher run <id>      start an app from `apps` (and count it)
//!   windland launcher used <key>    count a window or command that was picked ("cmd:zoom")
//!   windland launcher focus         give the launcher window the keyboard focus
//!
//! Apps come from shell:AppsFolder, the same list Start shows (desktop and Store apps). An app
//! is started the way Start does it: explorer shell:AppsFolder\<AppUserModelID>. Icons are
//! drawn once by the shell and kept as PNG files in the state folder (launcher-icons\).

use std::collections::HashMap;
use std::path::PathBuf;

use base64::Engine;
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};

use crate::{output, store};

const APPS_FILE: &str = "launcher-apps.json";
const USAGE_FILE: &str = "launcher-usage.json";
pub const ICON_DIR: &str = "launcher-icons";
/// Icons are drawn at this size: sharp at 24 CSS px on a 200 % screen.
pub const ICON_SIZE: i32 = 48;
/// Title Zebar gives the launcher widget's window ("Zebar - <pack> / <widget>").
const WINDOW_TITLE: &str = "Zebar - windland / launcher";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct App {
    pub id: String,
    pub name: String,
    /// AppUserModelID: what explorer shell:AppsFolder\... starts.
    pub aumid: String,
}

#[derive(Debug, Default, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct Use {
    pub count: u32,
    /// Unix seconds of the last time.
    pub last: i64,
}

pub fn run(args: &[&str]) {
    match args {
        ["apps"] => apps(),
        ["run", id] => launch(id),
        ["recent"] => crate::recent::print(),
        ["clips"] => crate::clipboard::print_list(),
        ["ports"] => crate::ports::print(),
        ["kill", pid, port] => crate::ports::kill(pid, port),
        ["clips", "clear"] => crate::clipboard::clear(),
        ["clip", rest @ ..] => crate::clipboard::clip(rest),
        ["copy-text", hex] => crate::clipboard::copy_text(hex),
        ["lan", port] => crate::lan::print(port),
        ["copied"] => crate::share::print_copied(),
        ["pictures", rest @ ..] => crate::pictures::run(rest),
        ["notes"] => crate::notes::print_list(),
        ["note", rest @ ..] => crate::notes::run(rest),
        ["timers"] => crate::timers::print_list(),
        ["timer", rest @ ..] => crate::timers::launcher(rest),
        ["downloads"] => crate::downloads::print(),
        ["download", rest @ ..] => crate::downloads::run(rest),
        ["sent", rest @ ..] => crate::sent::run(rest),
        ["files", text] => crate::files::print(text),
        ["file", rest @ ..] => crate::files::run(rest),
        ["running"] => crate::running::print(),
        ["killapp", name] => crate::running::kill(name),
        ["outputs"] => crate::outputs::print(),
        ["output", id] => crate::outputs::set(id),
        ["ci", rest @ ..] => crate::ci::run(rest),
        ["web", rest @ ..] => crate::web::run(rest),
        ["repos"] => crate::repos::print(),
        ["repo", rest @ ..] => crate::repos::run(rest),
        ["dev", rest @ ..] => crate::dev::run(rest),
        ["updates"] => crate::winget::print(),
        ["update", id] => crate::winget::update(Some(id)),
        ["update-all"] => crate::winget::update(None),
        ["copy", id] => crate::clipboard::copy(id),
        ["open", id] => {
            if crate::recent::open(id) {
                record(&format!("proj:{id}"));
            }
        }
        ["used", key] => {
            record(key);
            println!("{}", serde_json::json!({ "ok": true }));
        }
        ["focus"] => focus(WINDOW_TITLE),
        ["focus", "--title", title] => focus(title),
        _ => output::print_error("unknown action"),
    }
}

// ---------------------------------------------------------------------------------------------
// Pure parts (tested)

/// Stable short id for an app: FNV-1a of its AppUserModelID, 16 hex digits. Stable across
/// builds (unlike std's hasher), so counts in launcher-usage.json survive updates.
pub fn app_id(aumid: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in aumid.to_lowercase().bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{hash:016x}")
}

/// How strongly to rank something that was picked `count` times, last at `last` (unix
/// seconds): the count, worth half after two weeks without use.
pub fn score(used: Use, now: i64) -> f64 {
    let days = ((now - used.last).max(0) as f64) / 86_400.0;
    f64::from(used.count) / (1.0 + days / 14.0)
}

/// Start menu entries that are not apps: uninstallers, read-me files, help, web links.
pub fn is_app(name: &str, aumid: &str) -> bool {
    let name = name.to_lowercase();
    let aumid = aumid.to_lowercase();
    let junk_name = ["uninstall", "readme", "read me", "release notes", "help", "documentation", "website", "license"];
    let junk_ext = [".url", ".txt", ".chm", ".pdf", ".html", ".htm", ".md", ".rtf", ".ini", ".log"];
    !name.is_empty()
        && !junk_name.iter().any(|word| name.contains(word))
        && !junk_ext.iter().any(|ext| aumid.ends_with(ext))
        && !aumid.starts_with("http")
}

/// Accepted `used` keys: a kind and a name, e.g. "cmd:zoom" or "win:chrome".
pub fn valid_key(key: &str) -> bool {
    let Some((kind, name)) = key.split_once(':') else { return false };
    !kind.is_empty()
        && kind.bytes().all(|b| b.is_ascii_lowercase())
        && (1..=80).contains(&name.len())
        && name.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
}

/// Straight RGBA from the shell's premultiplied BGRA.
pub fn bgra_premultiplied_to_rgba(pixels: &mut [u8]) {
    for px in pixels.as_chunks_mut::<4>().0 {
        let [b, g, r, a] = *px;
        let unpremultiply = |c: u8| if a == 0 { 0 } else { ((u32::from(c) * 255 + u32::from(a) / 2) / u32::from(a)).min(255) as u8 };
        *px = [unpremultiply(r), unpremultiply(g), unpremultiply(b), a];
    }
}

// ---------------------------------------------------------------------------------------------
// I/O

fn now() -> i64 {
    chrono::Utc::now().timestamp()
}

fn apps() {
    let list = match enumerate() {
        Ok(list) => list,
        Err(error) => return output::print_error(&format!("could not read the Start menu: {error}")),
    };
    // Remember id -> AppUserModelID for `run`.
    let _ = store::write(APPS_FILE, &list);

    let icon_dir = store::path(ICON_DIR);
    let _ = std::fs::create_dir_all(&icon_dir);
    let engine = base64::engine::general_purpose::STANDARD;
    let apps: Vec<_> = list
        .iter()
        .map(|app| {
            let icon = icon_png(&icon_dir, app).map(|png| format!("data:image/png;base64,{}", engine.encode(png)));
            serde_json::json!({ "id": app.id, "name": app.name, "icon": icon })
        })
        .collect();

    let now = now();
    let usage: IndexMap<String, Use> = store::read(USAGE_FILE);
    let scores: HashMap<&String, f64> = usage.iter().map(|(key, used)| (key, score(*used, now))).collect();
    println!("{}", serde_json::json!({ "ok": true, "apps": apps, "usage": scores }));
}

fn record(key: &str) {
    if !valid_key(key) {
        return;
    }
    let mut usage: IndexMap<String, Use> = store::read(USAGE_FILE);
    let entry = usage.entry(key.to_string()).or_default();
    entry.count = entry.count.saturating_add(1);
    entry.last = now();
    let _ = store::write(USAGE_FILE, &usage);
}

fn launch(id: &str) {
    let cached: Vec<App> = store::read(APPS_FILE);
    let app = cached.into_iter().find(|app| app.id == id).or_else(|| enumerate().ok()?.into_iter().find(|app| app.id == id));
    let Some(app) = app else { return output::print_error("unknown app") };
    record(&format!("app:{}", app.id));
    match std::process::Command::new("explorer.exe").arg(format!(r"shell:AppsFolder\{}", app.aumid)).spawn() {
        Ok(_) => println!("{}", serde_json::json!({ "ok": true, "name": app.name })),
        Err(error) => output::print_error(&error.to_string()),
    }
}

/// The PNG of an app's icon, drawn once and kept in the icon folder.
fn icon_png(dir: &std::path::Path, app: &App) -> Option<Vec<u8>> {
    let file: PathBuf = dir.join(format!("{}.png", app.id));
    if let Ok(png) = std::fs::read(&file) {
        return Some(png);
    }
    let png = shell::icon(&app.aumid, ICON_SIZE)?;
    let _ = std::fs::write(&file, &png);
    Some(png)
}

fn enumerate() -> windows::core::Result<Vec<App>> {
    let mut apps: Vec<App> = shell::apps_folder()?
        .into_iter()
        .filter(|(name, aumid)| is_app(name, aumid))
        .map(|(name, aumid)| App { id: app_id(&aumid), name, aumid })
        .collect();
    apps.sort_by_key(|app| app.name.to_lowercase());
    apps.dedup_by(|a, b| a.id == b.id);
    Ok(apps)
}

fn focus(title: &str) {
    match window::focus(title) {
        Some(focused) => println!("{}", serde_json::json!({ "ok": true, "focused": focused })),
        None => output::print_error("launcher window not found"),
    }
}

/// shell:AppsFolder and icons, through the shell's COM interfaces.
pub mod shell {
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::Graphics::Gdi::{
        BI_RGB, BITMAP, BITMAPINFO, BITMAPINFOHEADER, CreateCompatibleDC, DIB_RGB_COLORS, DeleteDC, DeleteObject, GetDIBits, GetObjectW, HBITMAP,
    };
    use windows::Win32::System::Com::{COINIT_APARTMENTTHREADED, CoInitializeEx, CoTaskMemFree};
    use windows::Win32::UI::Shell::{
        BHID_EnumItems, FOLDERID_AppsFolder, IEnumShellItems, IShellItem, IShellItemImageFactory, KF_FLAG_DEFAULT,
        SHCreateItemFromParsingName, SHGetKnownFolderItem, SIGDN, SIGDN_NORMALDISPLAY, SIGDN_PARENTRELATIVEPARSING,
        SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY, SIIGBF_RESIZETOFIT, SIIGBF_THUMBNAILONLY,
    };
    use windows::core::{HSTRING, Result};

    fn init() {
        // Shell items want a single-threaded apartment. Already initialised is fine.
        let _ = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
    }

    fn name(item: &IShellItem, kind: SIGDN) -> Option<String> {
        unsafe {
            let text = item.GetDisplayName(kind).ok()?;
            let value = text.to_string().ok();
            CoTaskMemFree(Some(text.0.cast()));
            value
        }
    }

    /// (display name, AppUserModelID) of every entry in shell:AppsFolder.
    pub fn apps_folder() -> Result<Vec<(String, String)>> {
        init();
        unsafe {
            let folder: IShellItem = SHGetKnownFolderItem(&FOLDERID_AppsFolder, KF_FLAG_DEFAULT, None)?;
            let items: IEnumShellItems = folder.BindToHandler(None, &BHID_EnumItems)?;
            let mut out = Vec::new();
            loop {
                let mut batch = [None];
                let mut fetched = 0;
                if items.Next(&mut batch, Some(&mut fetched)).is_err() || fetched == 0 {
                    break;
                }
                let Some(item) = batch[0].take() else { break };
                if let (Some(display), Some(aumid)) = (name(&item, SIGDN_NORMALDISPLAY), name(&item, SIGDN_PARENTRELATIVEPARSING)) {
                    out.push((display, aumid));
                }
            }
            Ok(out)
        }
    }

    /// The app's icon as a PNG, `size` px square.
    pub fn icon(aumid: &str, size: i32) -> Option<Vec<u8>> {
        icon_of(&format!(r"shell:AppsFolder\{aumid}"), size)
    }

    /// The icon of anything the shell can parse (an exe path, a shell: path) as a PNG.
    pub fn icon_of(parsing_name: &str, size: i32) -> Option<Vec<u8>> {
        init();
        unsafe {
            let path = HSTRING::from(parsing_name);
            let factory: IShellItemImageFactory = SHCreateItemFromParsingName(&path, None).ok()?;
            let bitmap = factory.GetImage(SIZE { cx: size, cy: size }, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK).ok()?;
            png_of(bitmap, size, size)
        }
    }

    /// The picture Explorer shows of a file as a PNG, its longest side `size` px. None for a file
    /// that only has an icon.
    pub fn picture_of(path: &str, size: i32) -> Option<Vec<u8>> {
        init();
        unsafe {
            let factory: IShellItemImageFactory = SHCreateItemFromParsingName(&HSTRING::from(path), None).ok()?;
            let bitmap = factory.GetImage(SIZE { cx: size, cy: size }, SIIGBF_RESIZETOFIT | SIIGBF_THUMBNAILONLY).ok()?;
            let mut about = BITMAP::default();
            let known = GetObjectW(bitmap.into(), size_of::<BITMAP>() as i32, Some((&raw mut about).cast()));
            let (width, height) = (about.bmWidth, about.bmHeight.abs());
            if known == 0 || !(1..=size).contains(&width) || !(1..=size).contains(&height) {
                let _ = DeleteObject(bitmap.into());
                return None;
            }
            png_of(bitmap, width, height)
        }
    }

    /// Frees the bitmap too.
    ///
    /// # Safety
    /// `bitmap` has to be one of our own, `width` by `height`.
    unsafe fn png_of(bitmap: HBITMAP, width: i32, height: i32) -> Option<Vec<u8>> {
        let mut pixels = vec![0u8; (width * height * 4) as usize];
        // SAFETY: Windows writes 32-bit rows of `width` into a buffer of exactly that size.
        let rows = unsafe {
            let dc = CreateCompatibleDC(None);
            let mut info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: width,
                    biHeight: -height, // top-down rows
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let rows = GetDIBits(dc, bitmap, 0, height as u32, Some(pixels.as_mut_ptr().cast()), &mut info, DIB_RGB_COLORS);
            let _ = DeleteDC(dc);
            let _ = DeleteObject(bitmap.into());
            rows
        };
        if rows == 0 {
            return None;
        }
        // A photo has no transparency; some come without any alpha at all, which is not "invisible".
        if pixels.as_chunks::<4>().0.iter().all(|[.., alpha]| *alpha == 0) {
            pixels.as_chunks_mut::<4>().0.iter_mut().for_each(|[.., alpha]| *alpha = 255);
        }
        super::bgra_premultiplied_to_rgba(&mut pixels);
        encode_png(&pixels, width as u32, height as u32)
    }

    fn encode_png(rgba: &[u8], width: u32, height: u32) -> Option<Vec<u8>> {
        let mut png = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut png, width, height);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer = encoder.write_header().ok()?;
            writer.write_image_data(rgba).ok()?;
        }
        Some(png)
    }
}

/// Handing the keyboard focus to the launcher window.
mod window {
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, VK_MENU, keybd_event};
    use windows_sys::Win32::UI::WindowsAndMessaging::{FindWindowW, GetForegroundWindow, SetForegroundWindow};

    /// Windows only lets the program the user last typed into or clicked take the focus. The
    /// launcher opens from a GlazeWM shortcut, so neither Zebar nor this helper is that program.
    /// A tap of Alt (what Windows itself does for Alt+Tab) unlocks it; the key goes up after the
    /// launcher has the focus, so no other app sees a lone Alt and opens its menu bar.
    /// (Tried first and not enough on Windows 11: an empty SendInput mouse event, and
    /// AttachThreadInput to the window that has the focus.)
    pub fn focus(title: &str) -> Option<bool> {
        let wide: Vec<u16> = title.encode_utf16().chain(Some(0)).collect();
        unsafe {
            let hwnd: HWND = FindWindowW(std::ptr::null(), wide.as_ptr());
            if hwnd.is_null() {
                return None;
            }
            if GetForegroundWindow() != hwnd {
                keybd_event(VK_MENU as u8, 0, KEYEVENTF_EXTENDEDKEY, 0);
                SetForegroundWindow(hwnd);
                keybd_event(VK_MENU as u8, 0, KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP, 0);
            }
            Some(GetForegroundWindow() == hwnd)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_are_stable_and_ignore_case() {
        assert_eq!(app_id("Microsoft.WindowsTerminal_8wekyb3d8bbwe!App"), app_id("microsoft.windowsterminal_8wekyb3d8bbwe!app"));
        assert_eq!(app_id("a").len(), 16);
        assert_ne!(app_id("a"), app_id("b"));
        // FNV-1a of "a": fixed forever, usage files depend on it.
        assert_eq!(app_id("a"), "af63dc4c8601ec8c");
    }

    #[test]
    fn recent_use_ranks_higher() {
        let now = 1_000_000_000;
        let fresh = score(Use { count: 3, last: now }, now);
        let old = score(Use { count: 3, last: now - 14 * 86_400 }, now);
        assert_eq!(fresh, 3.0);
        assert_eq!(old, 1.5);
        assert!(score(Use { count: 10, last: now - 7 * 86_400 }, now) > fresh);
    }

    #[test]
    fn leaves_out_uninstallers_and_documents() {
        assert!(is_app("Visual Studio Code", r"{6D809377-6AF0-444B-8957-A3773F02200E}\Microsoft VS Code\Code.exe"));
        assert!(is_app("Discord", "com.squirrel.Discord.Discord"));
        assert!(!is_app("Uninstall AIMP", r"C:\Program Files\AIMP\Uninstall.exe"));
        assert!(!is_app("FL Studio Manual", r"C:\Program Files\Image-Line\manual.pdf"));
        assert!(!is_app("Rust Website", "https://www.rust-lang.org/"));
        assert!(!is_app("", "x"));
    }

    #[test]
    fn checks_used_keys() {
        assert!(valid_key("cmd:zoom"));
        assert!(valid_key("win:chrome.exe"));
        assert!(!valid_key("cmd"));
        assert!(!valid_key("Cmd:zoom"));
        assert!(!valid_key("cmd:"));
        assert!(!valid_key(r"cmd:..\x"));
    }

    #[test]
    fn unpremultiplies_icon_pixels() {
        let mut px = [64, 32, 128, 128, 0, 0, 0, 0];
        bgra_premultiplied_to_rgba(&mut px);
        assert_eq!(px, [255, 64, 128, 128, 0, 0, 0, 0]);
    }
}
