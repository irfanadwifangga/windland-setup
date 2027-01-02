//! Small pictures of photos, videos and PDFs, the ones Explorer shows, to tell files apart.
//!
//!   windland launcher pictures files <hex text>    of what the launcher found for this text
//!   windland launcher pictures downloads           of the newest downloads
//!   windland launcher pictures copied              of the files copied in Explorer
//!   windland launcher pictures shelf               of the files on the shelf of the bar
//!     one line each, as soon as it is there: { ok, id, url: "data:image/png;base64,..." }
//!
//! The widgets cannot read files themselves. They get pictures only of files they have listed anyway.

use std::path::{Path, PathBuf};

use base64::Engine;
use serde_json::json;

use crate::{downloads, files, launcher, lifetime, output, share, shelf};

/// Of the longest side, in pixels: as big as the launcher shows one.
const SIZE: i32 = 224;
/// More than the launcher shows at once.
const MAX: usize = 24;
const KINDS: [&str; 20] = [
    "jpg", "jpeg", "png", "gif", "webp", "avif", "heic", "bmp", "tif", "tiff", "ico", "jfif", // pictures
    "mp4", "m4v", "mov", "mkv", "webm", "avi", "wmv", // videos
    "pdf",
];

pub fn run(args: &[&str]) {
    let wanted: Result<Vec<(String, PathBuf)>, String> = match args {
        ["files", hex] => files::all_listed(hex),
        ["downloads"] => Ok(downloads::all_listed()),
        ["copied"] => Ok(share::copied().into_iter().map(|path| (launcher::app_id(&path.to_string_lossy()), path)).collect()),
        ["shelf"] => Ok(shelf::files().into_iter().map(|path| (shelf::id_of(&path), path)).collect()),
        _ => return output::print_error("usage: windland launcher pictures files <hex text>|downloads|copied|shelf"),
    };
    let wanted = match wanted {
        Ok(wanted) => wanted,
        Err(error) => return output::print_error(&error),
    };
    for (id, path) in wanted.into_iter().filter(|(_, path)| has_one(path)).take(MAX) {
        let Some(url) = of(&path) else { continue };
        if !lifetime::print_line(&json!({ "ok": true, "id": id, "url": url }).to_string()) {
            return; // the launcher is no longer interested
        }
    }
}

/// Whether Windows may have a picture of it; for others it would only draw the program's icon.
pub fn has_one(path: &Path) -> bool {
    path.extension().is_some_and(|extension| KINDS.contains(&extension.to_string_lossy().to_lowercase().as_str()))
}

/// As a data: address, or None when Windows cannot make one.
pub fn of(path: &Path) -> Option<String> {
    let png = launcher::shell::picture_of(&path.to_string_lossy(), SIZE)?;
    Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn photos_videos_and_pdfs_have_one() {
        for name in [r"D:\a\IMG_1.JPG", "clip.mp4", "report.pdf", "shot.HEIC"] {
            assert!(has_one(Path::new(name)), "{name}");
        }
        for name in ["mix.wav", "archive.zip", "jpg", ".png", "notes.txt"] {
            assert!(!has_one(Path::new(name)), "{name}");
        }
    }
}
