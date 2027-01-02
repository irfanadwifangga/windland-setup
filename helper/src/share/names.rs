//! File names that come from a phone, made safe for Windows.

/// Counting the extension. Windows allows 255, and "name (2).ext.part" has to fit too.
pub const MAX_CHARS: usize = 150;
const MAX_EXTENSION: usize = 20;
/// Names of devices, with any extension: writing to them goes somewhere else than into a file.
const DEVICES: [&str; 4] = ["con", "prn", "aux", "nul"];

/// The last part of the path that was sent, with everything Windows cannot have in a name
/// (and characters that only hide or turn around the others) replaced by "_".
pub fn clean(name: &str) -> String {
    let last = name.rsplit(['/', '\\']).next().unwrap_or_default();
    let safe: String = last.chars().map(|c| if is_unsafe(c) { '_' } else { c }).collect();
    let safe = safe.trim_start().trim_end_matches([' ', '.']);
    if safe.is_empty() {
        return "file".into();
    }
    let short = shorten(safe);
    if is_device(&short) { format!("_{short}") } else { short }
}

fn is_unsafe(c: char) -> bool {
    let is_hidden = matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}');
    c.is_control() || is_hidden || r#"<>:"/\|?*"#.contains(c)
}

fn is_device(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or_default().trim_end().to_lowercase();
    let port = stem.strip_prefix("com").or_else(|| stem.strip_prefix("lpt"));
    DEVICES.contains(&stem.as_str()) || port.is_some_and(|number| matches!(number, "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "0" | "¹" | "²" | "³"))
}

/// ("IMG_1", ".jpg"); a dot at the start begins a name, not an extension.
fn split(name: &str) -> (&str, &str) {
    match name.rfind('.') {
        Some(at) if at > 0 => name.split_at(at),
        _ => (name, ""),
    }
}

fn shorten(name: &str) -> String {
    let count = name.chars().count();
    if count <= MAX_CHARS {
        return name.into();
    }
    let (stem, extension) = split(name);
    let extension = if extension.chars().count() <= MAX_EXTENSION { extension } else { "" };
    let stem = if extension.is_empty() { name } else { stem };
    stem.chars().take(MAX_CHARS - extension.chars().count()).chain(extension.chars()).collect()
}

/// The name itself for 1, then "name (2).ext", "name (3).ext", ...
pub fn numbered(name: &str, n: u32) -> String {
    if n < 2 {
        return name.into();
    }
    let (stem, extension) = split(name);
    format!("{stem} ({n}){extension}")
}

/// A place for it in this folder that nothing has yet: "mix.wav", or else "mix (2).wav".
pub fn free(folder: &std::path::Path, name: &str) -> std::path::PathBuf {
    (1..).map(|n| folder.join(numbered(name, n))).find(|path| !path.exists()).unwrap_or_else(|| folder.join(name))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_ordinary_names() {
        for name in ["IMG_2041.jpg", "Rekaman suara (2).m4a", "ミセカイ.mp3", ".gitignore", "no extension"] {
            assert_eq!(clean(name), name);
        }
    }

    #[test]
    fn a_name_never_leaves_the_folder() {
        assert_eq!(clean("../../Startup/evil.bat"), "evil.bat");
        assert_eq!(clean(r"C:\Windows\System32\evil.dll"), "evil.dll");
        assert_eq!(clean(".."), "file");
        assert_eq!(clean("a/.."), "file");
        assert_eq!(clean(""), "file");
        assert_eq!(clean("photo.jpg:hidden.exe"), "photo.jpg_hidden.exe"); // an NTFS stream
    }

    #[test]
    fn names_windows_cannot_have() {
        assert_eq!(clean("what? <now>|\"*.txt"), "what_ _now____.txt");
        assert_eq!(clean("tab\tnew\nline.txt"), "tab_new_line.txt");
        assert_eq!(clean("dots and spaces. . "), "dots and spaces");
        assert_eq!(clean("  a.txt"), "a.txt");
        for device in ["CON", "nul.txt", "Com1.log", "LPT9", "com¹", "aux.tar.gz", "CON .txt"] {
            assert!(clean(device).starts_with('_'), "{device}");
        }
        assert_eq!(clean("console.log"), "console.log");
        // Turned around by a hidden character, "exe.gnp" reads like a picture.
        assert_eq!(clean("photo\u{202e}gnp.exe"), "photo_gnp.exe");
    }

    #[test]
    fn long_names_keep_their_extension() {
        let name = clean(&format!("{}.jpeg", "é".repeat(300)));
        assert_eq!(name.chars().count(), MAX_CHARS);
        assert!(name.ends_with("é.jpeg"));
        assert_eq!(clean(&format!("a.{}", "x".repeat(300))).chars().count(), MAX_CHARS);
    }

    #[test]
    fn the_next_free_name() {
        assert_eq!(numbered("image.jpg", 1), "image.jpg");
        assert_eq!(numbered("image.jpg", 2), "image (2).jpg");
        assert_eq!(numbered("archive.tar.gz", 3), "archive.tar (3).gz");
        assert_eq!(numbered("README", 2), "README (2)");
        assert_eq!(numbered(".gitignore", 2), ".gitignore (2)");
    }
}
