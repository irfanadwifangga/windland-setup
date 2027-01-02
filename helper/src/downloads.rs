//! The newest files in Downloads, for the launcher ("dl").
//!
//!   windland launcher downloads            { ok, folder, files: [{ id, name, kind, size, modified }] }
//!   windland launcher download open <id>   opens it with its program (a folder in Explorer)
//!   windland launcher download show <id>   Explorer, with the file selected
//!
//! Zebar only sends an id back, never a path: the helper finds the file again by its id, so
//! the launcher can only open what is in the Downloads folder. Downloads still in progress
//! (.crdownload, .part, ...) are left out.

use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;

use crate::output;

const MAX_FILES: usize = 25;
const PARTIAL: [&str; 6] = ["crdownload", "part", "partial", "tmp", "opdownload", "download"];

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Download {
    pub id: String,
    pub name: String,
    /// audio, archive, image, video, document, project, program, folder, file
    pub kind: &'static str,
    pub size: u64,
    /// Unix seconds.
    pub modified: i64,
    #[serde(skip)]
    pub path: PathBuf,
}

pub fn print() {
    let folder = folder();
    let files = list(&folder);
    println!("{}", serde_json::json!({ "ok": true, "folder": folder.to_string_lossy(), "files": files }));
}

pub fn run(args: &[&str]) {
    let (show, id) = match args {
        ["open", id] => (false, *id),
        ["show", id] => (true, *id),
        _ => return output::print_error("unknown action"),
    };
    let Some(file) = list(&folder()).into_iter().find(|file| file.id == id) else {
        return output::print_error("that file is no longer in Downloads");
    };
    let mut command = std::process::Command::new("explorer.exe");
    if show {
        use std::os::windows::process::CommandExt;
        // explorer wants /select,"path" as one argument, quoted its own way.
        command.raw_arg(format!("/select,\"{}\"", file.path.display()));
    } else {
        command.arg(&file.path);
    }
    match command.spawn() {
        Ok(_) => println!("{}", serde_json::json!({ "ok": true, "name": file.name })),
        Err(error) => output::print_error(&error.to_string()),
    }
}

/// The one with this id, to send it to a phone (share.rs).
pub fn listed(id: &str) -> Result<PathBuf, String> {
    let file = list(&folder()).into_iter().find(|file| file.id == id).ok_or("that file is no longer in Downloads")?;
    if file.path.is_dir() { Err("share-folder".into()) } else { Ok(file.path) }
}

/// All of them, with their ids (pictures.rs).
pub fn all_listed() -> Vec<(String, PathBuf)> {
    list(&folder()).into_iter().map(|file| (file.id, file.path)).collect()
}

/// Windows' Downloads folder (it can be moved), else %USERPROFILE%\Downloads.
pub fn folder() -> PathBuf {
    known_folder().unwrap_or_else(|| PathBuf::from(std::env::var("USERPROFILE").unwrap_or_default()).join("Downloads"))
}

fn known_folder() -> Option<PathBuf> {
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::{FOLDERID_Downloads, KF_FLAG_DEFAULT, SHGetKnownFolderPath};
    // SAFETY: the returned string is copied, then freed with CoTaskMemFree as documented.
    unsafe {
        let path = SHGetKnownFolderPath(&FOLDERID_Downloads, KF_FLAG_DEFAULT, None).ok()?;
        let text = path.to_string().ok();
        CoTaskMemFree(Some(path.0 as *const _));
        text.map(PathBuf::from)
    }
}

fn list(folder: &Path) -> Vec<Download> {
    let Ok(entries) = std::fs::read_dir(folder) else { return Vec::new() };
    let mut files: Vec<Download> = entries
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            let meta = entry.metadata().ok()?;
            if is_partial(&name) || name.starts_with('.') || name.eq_ignore_ascii_case("desktop.ini") {
                return None;
            }
            let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_secs() as i64;
            let path = entry.path();
            Some(Download {
                id: id_for(&path),
                kind: if meta.is_dir() { "folder" } else { kind_of(&name) },
                size: if meta.is_dir() { 0 } else { meta.len() },
                name,
                modified,
                path,
            })
        })
        .collect();
    files.sort_by(|a, b| b.modified.cmp(&a.modified).then_with(|| a.name.cmp(&b.name)));
    files.truncate(MAX_FILES);
    files
}

pub fn id_for(path: &Path) -> String {
    let mut hasher = DefaultHasher::new();
    path.to_string_lossy().to_lowercase().hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

fn extension(name: &str) -> String {
    name.rsplit_once('.').map(|(_, ext)| ext.to_ascii_lowercase()).unwrap_or_default()
}

/// A download a browser is still writing.
pub fn is_partial(name: &str) -> bool {
    PARTIAL.contains(&extension(name).as_str())
}

/// A rough kind for the launcher's icon.
pub fn kind_of(name: &str) -> &'static str {
    match extension(name).as_str() {
        "wav" | "mp3" | "flac" | "ogg" | "m4a" | "aif" | "aiff" | "opus" | "aac" | "mid" | "midi" => "audio",
        "zip" | "rar" | "7z" | "tar" | "gz" | "xz" => "archive",
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "svg" | "psd" | "ico" | "heic" | "avif" | "tif" | "tiff" => "image",
        "mp4" | "mkv" | "mov" | "webm" | "avi" => "video",
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "txt" | "md" | "csv" => "document",
        "flp" | "als" | "ptx" | "rpp" => "project",
        "exe" | "msi" | "msix" | "appx" => "program",
        _ => "file",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kinds_by_extension() {
        assert_eq!(kind_of("Vocal Stem.WAV"), "audio");
        assert_eq!(kind_of("stems.zip"), "archive");
        assert_eq!(kind_of("Her.flp"), "project");
        assert_eq!(kind_of("setup.exe"), "program");
        assert_eq!(kind_of("README"), "file");
    }

    #[test]
    fn unfinished_downloads_are_partial() {
        assert!(is_partial("song.wav.crdownload"));
        assert!(is_partial("big.zip.part"));
        assert!(!is_partial("song.wav"));
        assert!(!is_partial("partial"));
    }

    #[test]
    fn same_path_same_id_any_case() {
        assert_eq!(id_for(Path::new(r"C:\Users\a\Downloads\X.wav")), id_for(Path::new(r"c:\users\a\downloads\x.wav")));
        assert_eq!(id_for(Path::new(r"C:\x")).len(), 16);
    }
}
