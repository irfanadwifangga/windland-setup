//! Time per app: which program's window was in front, and for how long, today.
//!
//! `windland apptime`       -> today's totals once
//! `windland apptime watch` -> counts every few seconds and prints the totals each minute
//!
//! Only time with keyboard or mouse use counts: after two idle minutes nothing is added, so a
//! video left playing in the front or a walk away from the desk does not show up as work.
//! The numbers stay on this PC, in apptime.json next to the other windland files, and days
//! older than two weeks are dropped.

use std::collections::HashMap;
use std::time::Duration;

use indexmap::IndexMap;
use serde::{Deserialize, Serialize};

use crate::{lifetime, output, store};

const FILE: &str = "apptime.json";
const OWNER_FILE: &str = "apptime-watch.json";
const TICK: Duration = Duration::from_secs(5);
/// Save and print every this many ticks (once a minute).
const SAVE_EVERY: u32 = 12;
/// No keyboard or mouse for this long: away, nothing counts.
const IDLE_LIMIT_SECS: u32 = 120;
const KEEP_DAYS: usize = 14;
const SHOWN: usize = 8;

/// Not time spent in an app: the lock screen, the task switcher, the desktop's own windows.
/// reshell.exe is WinRust's taskbar ("topbar").
const NOT_APPS: [&str; 6] = ["lockapp.exe", "searchhost.exe", "shellexperiencehost.exe", "startmenuexperiencehost.exe", "zebar.exe", "reshell.exe"];

#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
pub struct App {
    pub name: String,
    pub seconds: u64,
    /// Unix seconds of the first counted moment that day (0 in files from before it existed).
    #[serde(default)]
    pub first: i64,
    /// The exe, for its icon once the app is closed.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub path: String,
}

/// Day ("2026-12-31") -> exe file name in lower case -> time.
type Days = IndexMap<String, IndexMap<String, App>>;

// ---------------------------------------------------------------------------------------------
// Pure parts (tested)

/// "C:\Program Files\Image-Line\FL Studio\FL64.exe" -> "fl64.exe".
pub fn exe_key(path: &str) -> String {
    path.rsplit(['\\', '/']).next().unwrap_or(path).to_lowercase()
}

/// Whether a tick counts, and for which app.
pub fn counted(exe_path: Option<&str>, idle_secs: u32) -> Option<String> {
    if idle_secs >= IDLE_LIMIT_SECS {
        return None;
    }
    let key = exe_key(exe_path?);
    (!key.is_empty() && !NOT_APPS.contains(&key.as_str())).then_some(key)
}

/// Adds `seconds` to an app on a day; `name` is only used the first time the app shows up.
pub fn add(days: &mut Days, day: &str, key: &str, name: impl FnOnce() -> String, seconds: u64, now: i64) {
    let apps = days.entry(day.to_string()).or_default();
    let app = apps.entry(key.to_string()).or_insert_with(|| App { name: name(), seconds: 0, first: now, path: String::new() });
    app.seconds += seconds;
}

/// Keeps the newest `keep` days.
pub fn prune(days: &mut Days, keep: usize) {
    days.sort_keys();
    while days.len() > keep {
        days.shift_remove_index(0);
    }
}

/// When the day's use began: the earliest first moment of any app, 0 when unknown.
pub fn started(days: &Days, day: &str) -> i64 {
    days.get(day).and_then(|apps| apps.values().map(|app| app.first).filter(|&first| first > 0).min()).unwrap_or(0)
}

/// The day's apps, most time first, and the total.
pub fn summary(days: &Days, day: &str, shown: usize) -> (u64, Vec<(String, App)>) {
    let Some(apps) = days.get(day) else { return (0, Vec::new()) };
    let total = apps.values().map(|app| app.seconds).sum();
    let mut list: Vec<(String, App)> = apps.iter().map(|(key, app)| (key.clone(), app.clone())).collect();
    list.sort_by(|a, b| b.1.seconds.cmp(&a.1.seconds).then_with(|| a.0.cmp(&b.0)));
    list.truncate(shown);
    (total, list)
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct WeekDay {
    /// "2026-12-31"
    pub day: String,
    pub total: u64,
    /// Seconds of each of the week's top apps (same order as `Week::apps`), then the rest.
    pub split: Vec<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct WeekApp {
    pub exe: String,
    pub name: String,
    pub seconds: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Week {
    /// Oldest first, today last; a day without use is there with 0.
    pub days: Vec<WeekDay>,
    /// The apps with the most time over those days, most first.
    pub apps: Vec<WeekApp>,
    pub total: u64,
}

/// The `n` days up to `today`, and the `top` apps of those days together; each day is split
/// into those apps and the rest, for stacked bars.
pub fn week(days: &Days, today: chrono::NaiveDate, n: u64, top: usize) -> Week {
    let dates: Vec<String> = (0..n)
        .rev()
        .filter_map(|back| today.checked_sub_days(chrono::Days::new(back)))
        .map(|date| date.format("%Y-%m-%d").to_string())
        .collect();
    let mut totals: IndexMap<String, (String, u64)> = IndexMap::new();
    for apps in dates.iter().filter_map(|date| days.get(date)) {
        for (key, app) in apps {
            totals.entry(key.clone()).or_insert_with(|| (app.name.clone(), 0)).1 += app.seconds;
        }
    }
    let mut ranked: Vec<WeekApp> = totals.into_iter().map(|(exe, (name, seconds))| WeekApp { exe, name, seconds }).collect();
    ranked.sort_by(|a, b| b.seconds.cmp(&a.seconds).then_with(|| a.exe.cmp(&b.exe)));
    ranked.truncate(top);
    let week_days: Vec<WeekDay> = dates
        .into_iter()
        .map(|day| {
            let apps = days.get(&day);
            let total: u64 = apps.map_or(0, |apps| apps.values().map(|app| app.seconds).sum());
            let mut split: Vec<u64> = ranked.iter().map(|top| apps.and_then(|apps| apps.get(&top.exe)).map_or(0, |app| app.seconds)).collect();
            split.push(total - split.iter().sum::<u64>());
            WeekDay { day, total, split }
        })
        .collect();
    let total = week_days.iter().map(|day| day.total).sum();
    Week { days: week_days, apps: ranked, total }
}

/// Exe name -> path of every app counted in the kept days, for icons of closed apps.
pub fn known_paths() -> Vec<(String, String)> {
    let days: Days = store::read(FILE);
    days.values()
        .flat_map(|apps| apps.iter())
        .filter(|(_, app)| !app.path.is_empty())
        .map(|(key, app)| (key.clone(), app.path.clone()))
        .collect()
}

/// "FL64" from "fl64.exe" when the exe has no description.
pub fn fallback_name(key: &str) -> String {
    key.strip_suffix(".exe").unwrap_or(key).to_string()
}

// ---------------------------------------------------------------------------------------------
// I/O

pub fn run(args: &[&str]) {
    match args {
        [] => {
            print(&store::read(FILE));
        }
        ["watch"] => watch(),
        _ => output::print_error("unknown action"),
    }
}

fn today() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

fn print(days: &Days) -> bool {
    let day = today();
    let (total, apps) = summary(days, &day, SHOWN);
    let count = days.get(&day).map_or(0, |apps| apps.values().filter(|app| app.seconds >= 60).count());
    let started = started(days, &day);
    let apps: Vec<_> = apps
        .into_iter()
        .map(|(exe, app)| serde_json::json!({ "exe": exe, "name": app.name, "seconds": app.seconds }))
        .collect();
    let week = week(days, chrono::Local::now().date_naive(), 7, 4);
    lifetime::print_line(
        &serde_json::json!({ "ok": true, "day": day, "total": total, "apps": apps, "count": count, "started": started, "week": week }).to_string(),
    )
}

/// Is this process still the newest `apptime watch`? A bar reload starts a new one.
fn still_newest() -> bool {
    let owner: u32 = store::read(OWNER_FILE);
    owner == std::process::id() || owner == 0
}

fn watch() {
    let _ = store::write(OWNER_FILE, &std::process::id());
    let mut days: Days = store::read(FILE);
    // exe path -> display name ("FL Studio"), read from the exe once.
    let mut names: HashMap<String, String> = HashMap::new();
    print(&days);
    // Exit with the bar: a watch left behind keeps Zebar's inherited handles (its local
    // server port among them) open, and the next Zebar cannot start its widgets.
    lifetime::exit_with_parent();
    let mut ticks = 0;
    loop {
        std::thread::sleep(TICK);
        let path = crate::game::system::foreground_exe();
        let idle = crate::idle::idle_now().unwrap_or(0);
        if let (Some(key), Some(path)) = (counted(path.as_deref(), idle), path.as_deref()) {
            let name = || names.entry(path.to_string()).or_insert_with(|| version::description(path).unwrap_or_else(|| fallback_name(&key))).clone();
            let day = today();
            add(&mut days, &day, &key, name, TICK.as_secs(), chrono::Utc::now().timestamp());
            if let Some(app) = days.get_mut(&day).and_then(|apps| apps.get_mut(&key))
                && app.path.is_empty()
            {
                app.path = path.to_string();
            }
        }
        ticks += 1;
        if ticks % SAVE_EVERY == 0 {
            if !still_newest() {
                return; // a newer watch took over; it saves from here on
            }
            prune(&mut days, KEEP_DAYS);
            let _ = store::write(FILE, &days);
            if !print(&days) {
                return; // nobody reads us any more
            }
        }
    }
}

mod version {
    use std::ffi::c_void;

    use windows_sys::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW};

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(Some(0)).collect()
    }

    /// The exe's "File description" (what Task Manager shows), e.g. "FL Studio".
    pub fn description(path: &str) -> Option<String> {
        let file = wide(path);
        // SAFETY: every buffer below is sized by the call before it; pointers from
        // VerQueryValueW point into `data`, which lives until the end of the function.
        unsafe {
            let size = GetFileVersionInfoSizeW(file.as_ptr(), std::ptr::null_mut());
            if size == 0 {
                return None;
            }
            let mut data = vec![0u8; size as usize];
            if GetFileVersionInfoW(file.as_ptr(), 0, size, data.as_mut_ptr().cast()) == 0 {
                return None;
            }
            // Language and code page of the first string table.
            let mut ptr: *mut c_void = std::ptr::null_mut();
            let mut len = 0u32;
            let translation = wide(r"\VarFileInfo\Translation");
            let table = if VerQueryValueW(data.as_ptr().cast(), translation.as_ptr(), &mut ptr, &mut len) != 0 && len >= 4 {
                let pair = ptr.cast::<u16>();
                format!("{:04x}{:04x}", *pair, *pair.add(1))
            } else {
                "040904b0".to_string() // English, Unicode
            };
            let key = wide(&format!(r"\StringFileInfo\{table}\FileDescription"));
            if VerQueryValueW(data.as_ptr().cast(), key.as_ptr(), &mut ptr, &mut len) == 0 || len == 0 {
                return None;
            }
            let text = std::slice::from_raw_parts(ptr.cast::<u16>(), len as usize);
            let text = String::from_utf16_lossy(text).trim_end_matches('\0').trim().to_string();
            (!text.is_empty()).then_some(text)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seven_days_with_top_apps_and_the_rest() {
        let mut days = Days::new();
        add(&mut days, "2026-12-30", "fl64.exe", || "FL Studio".into(), 3600, 0);
        add(&mut days, "2026-12-30", "zed.exe", || "Zed".into(), 600, 0);
        add(&mut days, "2026-12-31", "zed.exe", || "Zed".into(), 1200, 0);
        add(&mut days, "2026-12-31", "discord.exe", || "Discord".into(), 300, 0);
        add(&mut days, "2026-12-20", "fl64.exe", || "FL Studio".into(), 9999, 0); // older than a week
        let today = chrono::NaiveDate::from_ymd_opt(2026, 12, 31).unwrap();
        let week = week(&days, today, 7, 2);
        assert_eq!(week.days.len(), 7);
        assert_eq!(week.days[0].day, "2026-12-25");
        assert_eq!(week.days[0].total, 0);
        assert_eq!(week.days[0].split, [0, 0, 0]);
        let names: Vec<&str> = week.apps.iter().map(|app| app.exe.as_str()).collect();
        assert_eq!(names, ["fl64.exe", "zed.exe"]);
        assert_eq!(week.days[5].split, [3600, 600, 0]);
        assert_eq!(week.days[6].split, [0, 1200, 300]); // Discord is not top 2: in the rest
        assert_eq!(week.total, 3600 + 600 + 1200 + 300);
    }

    #[test]
    fn keys_are_lower_case_file_names() {
        assert_eq!(exe_key(r"C:\Program Files\Image-Line\FL Studio\FL64.exe"), "fl64.exe");
        assert_eq!(exe_key("zed.exe"), "zed.exe");
    }

    #[test]
    fn idle_time_and_desktop_windows_do_not_count() {
        assert_eq!(counted(Some(r"C:\a\Zed.exe"), 10).as_deref(), Some("zed.exe"));
        assert_eq!(counted(Some(r"C:\a\Zed.exe"), 120), None);
        assert_eq!(counted(Some(r"C:\Windows\LockApp.exe"), 0), None);
        assert_eq!(counted(None, 0), None);
    }

    #[test]
    fn adds_up_per_day_and_keeps_the_first_name() {
        let mut days = Days::new();
        add(&mut days, "2026-12-31", "zed.exe", || "Zed".into(), 5, 100);
        add(&mut days, "2026-12-31", "zed.exe", || "other".into(), 5, 105);
        add(&mut days, "2026-12-31", "fl64.exe", || "FL Studio".into(), 30, 200);
        let (total, list) = summary(&days, "2026-12-31", 8);
        assert_eq!(total, 40);
        assert_eq!(list[0].1, App { name: "FL Studio".into(), seconds: 30, first: 200, path: String::new() });
        assert_eq!(list[1].1, App { name: "Zed".into(), seconds: 10, first: 100, path: String::new() });
        assert_eq!(started(&days, "2026-12-31"), 100);
        assert_eq!(summary(&days, "2027-01-01", 8), (0, Vec::new()));
    }

    #[test]
    fn keeps_only_the_newest_days() {
        let mut days = Days::new();
        for day in ["2026-12-30", "2026-12-28", "2026-12-31", "2026-12-29"] {
            add(&mut days, day, "a.exe", || "a".into(), 1, 0);
        }
        prune(&mut days, 2);
        assert_eq!(days.keys().collect::<Vec<_>>(), ["2026-12-30", "2026-12-31"]);
    }

    #[test]
    fn names_without_a_description() {
        assert_eq!(fallback_name("fl64.exe"), "fl64");
    }
}
