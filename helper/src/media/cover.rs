//! A cover for a music file on disk, for players that publish none to Windows (AIMP's media
//! plugin sends no picture): first a picture inside the file's tags (ID3 in MP3 and WAV, FLAC,
//! MP4...), else an image next to it in the album folder ("cover.jpg", "folder.jpg", ...).

use std::path::Path;

use lofty::config::ParseOptions;
use lofty::file::TaggedFileExt;
use lofty::picture::PictureType;
use lofty::probe::Probe;

/// Same cap as for Windows' thumbnails (media.rs): a bigger picture is not worth sending.
const MAX_BYTES: u64 = 5 * 1024 * 1024;

/// Picture bytes and their MIME type, or None.
pub fn for_file(path: &Path) -> Option<(Vec<u8>, String)> {
    embedded(path).or_else(|| in_folder(path))
}

fn embedded(path: &Path) -> Option<(Vec<u8>, String)> {
    let tagged = Probe::open(path).ok()?.options(ParseOptions::new().read_properties(false)).read().ok()?;
    let pictures: Vec<_> = tagged.tags().iter().flat_map(|tag| tag.pictures()).collect();
    // The front cover if the file says which one it is, else the first picture.
    let picture = pictures.iter().find(|p| p.pic_type() == PictureType::CoverFront).or(pictures.first())?;
    let data = picture.data();
    if data.is_empty() || data.len() as u64 > MAX_BYTES {
        return None;
    }
    let mime = picture.mime_type().map(|m| m.as_str().to_string()).filter(|m| m.starts_with("image/"));
    Some((data.to_vec(), mime.unwrap_or_else(|| sniff(data).to_string())))
}

/// Usual names for an album's cover, best first (compared without case or extension).
const NAMES: [&str; 6] = ["cover", "folder", "front", "album", "albumart", "albumartsmall"];

fn in_folder(path: &Path) -> Option<(Vec<u8>, String)> {
    let folder = path.parent()?;
    let mut best: Option<(usize, std::path::PathBuf)> = None;
    for entry in std::fs::read_dir(folder).ok()?.flatten() {
        let file = entry.path();
        let Some(rank) = cover_rank(&file) else { continue };
        if best.as_ref().is_none_or(|(best_rank, _)| rank < *best_rank) {
            best = Some((rank, file));
        }
    }
    let (_, file) = best?;
    if std::fs::metadata(&file).ok()?.len() > MAX_BYTES {
        return None;
    }
    let data = std::fs::read(&file).ok()?;
    let mime = sniff(&data);
    mime.starts_with("image/").then(|| (data, mime.to_string()))
}

/// Where a file name stands in NAMES (Windows Media Player's "AlbumArt_{...}_Large.jpg" counts
/// as "albumart"), or None when it is not a cover picture.
fn cover_rank(file: &Path) -> Option<usize> {
    let extension = file.extension()?.to_str()?.to_ascii_lowercase();
    if !matches!(extension.as_str(), "jpg" | "jpeg" | "png" | "webp") {
        return None;
    }
    let stem = file.file_stem()?.to_str()?.to_ascii_lowercase();
    let stem = if stem.starts_with("albumart_") { "albumart" } else { stem.as_str() };
    NAMES.iter().position(|name| *name == stem)
}

/// MIME type from the first bytes; "application/octet-stream" when it is no picture we know.
fn sniff(data: &[u8]) -> &'static str {
    match data {
        [0xFF, 0xD8, 0xFF, ..] => "image/jpeg",
        [0x89, b'P', b'N', b'G', ..] => "image/png",
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => "image/webp",
        [b'G', b'I', b'F', b'8', ..] => "image/gif",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranks_cover_file_names() {
        assert_eq!(cover_rank(Path::new(r"D:\Musik\Album\Cover.JPG")), Some(0));
        assert_eq!(cover_rank(Path::new(r"D:\Musik\Album\folder.png")), Some(1));
        assert_eq!(cover_rank(Path::new(r"D:\Musik\Album\AlbumArt_{ABC}_Large.jpg")), Some(4));
        assert_eq!(cover_rank(Path::new(r"D:\Musik\Album\cover.txt")), None);
        assert_eq!(cover_rank(Path::new(r"D:\Musik\Album\photo.jpg")), None);
    }

    #[test]
    fn sniffs_picture_types() {
        assert_eq!(sniff(&[0xFF, 0xD8, 0xFF, 0xE0]), "image/jpeg");
        assert_eq!(sniff(b"\x89PNG\r\n"), "image/png");
        assert_eq!(sniff(b"RIFF\0\0\0\0WEBPVP8 "), "image/webp");
        assert_eq!(sniff(b"hello"), "application/octet-stream");
    }

    #[test]
    fn finds_a_cover_in_the_album_folder() {
        let folder = std::env::temp_dir().join(format!("windland-cover-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("song.wav"), b"not really audio").unwrap();
        std::fs::write(folder.join("folder.jpg"), [0xFF, 0xD8, 0xFF, 0xE0, 1]).unwrap();
        std::fs::write(folder.join("Cover.png"), b"\x89PNG\r\n").unwrap();
        let (data, mime) = for_file(&folder.join("song.wav")).expect("a cover");
        assert_eq!((data.as_slice(), mime.as_str()), (b"\x89PNG\r\n".as_slice(), "image/png"));
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
