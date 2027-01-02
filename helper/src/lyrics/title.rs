//! What a song may be called, out of what a player says it plays. A music app has the name and
//! the artist; a video has one long title with both in any order, and much that is neither:
//! "【Cover】 Artist - Song (Official Video) / covered by Somebody".

use std::sync::LazyLock;

use regex::Regex;

/// What is about the recording or the video and not the song, at the start of a part ...
static STARTS_EXTRA: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
        r#"(?i)^(?:official\b|cover(?:ed)?\s+(?:by|version)|cover(?:ed)?$|lyrics?\b|lirik\b|music\s+video|video\s*(?:clip|klip)"#,
        r#"|m/?v\b|karaoke|off\s?vocal|instrumental|feat\b|ft\b|prod\b|visuali[sz]er|(?:\d{4}\s+)?remaster(?:ed)?\b"#,
        r#"|live\s+(?:at|in|from|on|version|session)\b|(?:acoustic|akustik)(?:\s+version)?$|radio\s+edit|single\s+version"#,
        r#"|from\s+["']|sped\s+up|slowed|hd$|hq$|4k$|歌ってみた|カバー|公式|歌詞|弾いてみた)"#,
    ))
    .unwrap()
});
/// ... and after the name. These are more: a name can begin with some of them ("Live Forever").
static AFTER_NAME: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
        r"(?i)\b(?:official|cover(?:ed)?|cov|lyrics?|lirik|music\s+video|video\s*(?:clip|klip)|m/?v|audio|karaoke|off\s?vocal",
        r"|instrumental|feat|ft|prod|visuali[sz]er|remaster(?:ed)?|master(?:ing|ed)|mix(?:ed|ing)?|remix",
        r"|live\s+(?:at|in|from|on|version|session)|acoustic|akustik|version|versi|ver|hd|hq|4k|teaser)\b",
        r"|歌ってみた|カバー|公式|歌詞|弾いてみた",
    ))
    .unwrap()
});
static BRACKETS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\([^()]*\)|\[[^\[\]]*\]|【[^】]*】|\{[^{}]*\}|<[^<>]*>|〈[^〉]*〉|《[^》]*》").unwrap());
/// Japanese videos have the name of the song in these.
static CORNERS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[「『]([^「『」』]+)[」』]").unwrap());
static BETWEEN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s+[-/~•·]+\s+|\s*\|\s*").unwrap());
static TRACK_NUMBER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\d{1,3}\.\s+").unwrap());
static FILE_TYPE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)\.(?:wav|mp3|flac|m4a|ogg|opus|aac|wma|aiff?|mp4|mkv|webm)\s*$").unwrap());
/// What a channel adds to the artist's name.
static CHANNEL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?:\s+-\s+topic|\s*vevo|\s+official(?:\s+\w+)?|\s+channel|\s+ch\.?|\s*公式(?:チャンネル)?|\s*チャンネル)$").unwrap()
});

const MAX_PARTS: usize = 4;
const MAX_QUERIES: usize = 4;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Wanted {
    /// Parts of the title that may be the song or its artist, in the order they came in.
    pub parts: Vec<String>,
    /// What the player calls the artist: on a video site, the channel.
    pub artist: String,
}

pub fn wanted(title: &str, artist: &str) -> Wanted {
    let title = FILE_TYPE.replace(&simple(title), "").into_owned();
    let mut parts = parts_of(&without_brackets(&title));
    if parts.is_empty() {
        // All of it was in brackets, or sounds like something extra: then that is the name.
        parts = parts_of(&BRACKETS.replace_all(&title, |found: &regex::Captures| format!(" - {} - ", inside(&found[0]))));
    }
    if parts.is_empty() {
        parts = Some(trimmed(&title)).filter(|title| !title.is_empty()).into_iter().collect();
    }
    let mut artist = trimmed(&simple(artist));
    // "... official YouTube channel" has more than one.
    while CHANNEL.is_match(&artist) {
        artist = trimmed(&CHANNEL.replace(&artist, ""));
    }
    Wanted { parts, artist }
}

impl Wanted {
    /// What to search for, the most exact first.
    pub fn queries(&self) -> Vec<String> {
        let mut queries = Vec::new();
        match self.parts.as_slice() {
            [] => {}
            [only] if self.artist.is_empty() => queries.push(only.clone()),
            [only] => queries.extend([format!("{only} {}", self.artist), only.clone()]),
            [first, second, ..] => {
                queries.push(format!("{first} {second}"));
                queries.extend(self.parts.iter().cloned());
            }
        }
        queries.truncate(MAX_QUERIES);
        queries
    }
}

/// Every name that a title of LRCLIB may go by: "Aoiharu (アオイハル)" has two.
pub fn names(title: &str) -> Vec<String> {
    let title = simple(title);
    let mut names = parts_of(&without_brackets(&title));
    names.extend(BRACKETS.find_iter(&title).flat_map(|found| parts_of(inside(found.as_str()))));
    names
}

fn inside(brackets: &str) -> &str {
    let mut chars = brackets.chars();
    chars.next();
    chars.next_back();
    chars.as_str()
}

fn without_brackets(title: &str) -> String {
    let mut title = title.to_string();
    // From the inside out, for brackets in brackets.
    while BRACKETS.is_match(&title) {
        title = BRACKETS.replace_all(&title, " ").into_owned();
    }
    title
}

fn parts_of(title: &str) -> Vec<String> {
    let in_corners = CORNERS.captures(title).map(|found| found[1].to_string());
    let rest = CORNERS.replace_all(title, " - ");
    let mut parts: Vec<String> = Vec::new();
    for part in in_corners.as_deref().into_iter().chain(BETWEEN.split(&rest)) {
        let part = trimmed(&TRACK_NUMBER.replace(part.trim(), ""));
        if STARTS_EXTRA.is_match(&part) {
            continue;
        }
        let end = AFTER_NAME.find_iter(&part).map(|found| found.start()).find(|start| *start > 0);
        let name = trimmed(&part[..end.unwrap_or(part.len())]);
        if !name.is_empty() && !parts.contains(&name) {
            parts.push(name);
        }
    }
    // The number of a track on its album; alone it may be the name.
    if parts.len() > 1 && parts[0].len() <= 3 && parts[0].bytes().all(|byte| byte.is_ascii_digit()) {
        parts.remove(0);
    }
    parts.truncate(MAX_PARTS);
    parts
}

fn trimmed(text: &str) -> String {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    text.trim_matches(|c: char| c == ' ' || "-/|~•·,:;&\"'([{".contains(c)).to_string()
}

/// Wide and typographic signs as the plain ones.
pub fn simple(text: &str) -> String {
    let mut simple = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '／' => simple.push_str(" / "),
            '｜' => simple.push_str(" | "),
            '\u{3000}' => simple.push(' '),
            '\u{ff01}'..='\u{ff5e}' => simple.extend(char::from_u32(c as u32 - 0xfee0)),
            '\u{2010}'..='\u{2015}' | '\u{2212}' => simple.push('-'),
            '‘' | '’' => simple.push('\''),
            '“' | '”' => simple.push('"'),
            '〜' => simple.push('~'),
            c => simple.push(c),
        }
    }
    simple
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parts(title: &str) -> Vec<String> {
        wanted(title, "Some Channel").parts
    }

    #[test]
    fn a_music_app_says_it_plainly() {
        let song = wanted("Night Drive", "Sample Artist");
        assert_eq!(song.parts, ["Night Drive"]);
        assert_eq!(song.queries()[0], "Night Drive Sample Artist");
    }

    #[test]
    fn covers_name_the_song_and_who_made_it_first() {
        assert_eq!(parts("SAMPLE SONG - SOMEONE / Cover by First Singer & Second Singer"), ["SAMPLE SONG", "SOMEONE"]);
        assert_eq!(parts("【Cover】 Misekai - Aoiharu (Versi Indonesia)"), ["Misekai", "Aoiharu"]);
        assert_eq!(parts("アオイハル / ミセカイ 【歌ってみた】"), ["アオイハル", "ミセカイ"]);
        assert_eq!(parts("アオイハル／ミセカイ covered by Somebody"), ["アオイハル", "ミセカイ"]);
        assert_eq!(parts("Hati-Hati di Jalan - Tulus (Cover Akustik by Somebody)"), ["Hati-Hati di Jalan", "Tulus"]);
        assert_eq!(parts("Bertaut - Nadin Amizah Cover by Somebody"), ["Bertaut", "Nadin Amizah"]);
    }

    #[test]
    fn videos_say_what_kind_of_video_they_are() {
        assert_eq!(parts("Tulus - Hati-Hati di Jalan (Official Lyric Video)"), ["Tulus", "Hati-Hati di Jalan"]);
        assert_eq!(parts("King Gnu - SPECIALZ [Official Video]"), ["King Gnu", "SPECIALZ"]);
        assert_eq!(parts("Hindia - Evaluasi | Official Music Video"), ["Hindia", "Evaluasi"]);
        assert_eq!(parts("Sample Artist - Night Drive Official Lyric Video HD"), ["Sample Artist", "Night Drive"]);
        assert_eq!(parts("Ado - 新時代 (ウタ from ONE PIECE FILM RED)"), ["Ado", "新時代"]);
        assert_eq!(parts("Sample Artist - Night Drive ft. Somebody Else"), ["Sample Artist", "Night Drive"]);
    }

    #[test]
    fn a_title_in_corner_brackets_comes_first() {
        assert_eq!(parts("YOASOBI「アイドル」 Official Music Video"), ["アイドル", "YOASOBI"]);
        assert_eq!(parts("【歌ってみた】『夜に駆ける』/ YOASOBI"), ["夜に駆ける", "YOASOBI"]);
    }

    #[test]
    fn words_that_can_be_part_of_a_name_stay() {
        assert_eq!(parts("Oasis - Live Forever"), ["Oasis", "Live Forever"]);
        assert_eq!(parts("7 Years"), ["7 Years"]);
        assert_eq!(parts("AC/DC - Thunderstruck"), ["AC/DC", "Thunderstruck"]);
        assert_eq!(parts("blink-182 - All the Small Things"), ["blink-182", "All the Small Things"]);
        assert_eq!(parts("Official髭男dism - Pretender [Official Video]"), ["Official髭男dism", "Pretender"]);
    }

    #[test]
    fn a_file_without_tags() {
        assert_eq!(parts("01. Night Drive"), ["Night Drive"]);
        assert_eq!(parts("03 - Sample Artist - Night Drive"), ["Sample Artist", "Night Drive"]);
        assert_eq!(parts("ミセカイ - アオイハル - Aoiharu Mastering 2"), ["ミセカイ", "アオイハル", "Aoiharu"]);
        assert_eq!(parts("Night Drive (mix v3).wav"), ["Night Drive"]);
        assert_eq!(parts("Sample Artist - Night Drive.flac"), ["Sample Artist", "Night Drive"]);
    }

    #[test]
    fn something_is_left_to_search_for() {
        assert_eq!(parts("【夜に駆ける】"), ["夜に駆ける"]);
        assert_eq!(parts("Official"), ["Official"]);
        assert_eq!(parts("Cover Me"), ["Cover Me"]);
        assert!(parts("   ").is_empty());
        assert!(wanted("", "").queries().is_empty());
    }

    #[test]
    fn a_channel_is_not_always_the_artist() {
        let queries = wanted("夜に駆ける 【Cover】", "Somebody Ch.").queries();
        assert_eq!(queries, ["夜に駆ける Somebody", "夜に駆ける"]);
        assert_eq!(wanted("Night Drive", "Sample Artist - Topic").artist, "Sample Artist");
        assert_eq!(wanted("Night Drive", "SampleArtistVEVO").artist, "SampleArtist");
        assert_eq!(wanted("Night Drive", "Sample Artist official YouTube channel").artist, "Sample Artist");
    }

    #[test]
    fn asks_for_the_most_exact_first_and_not_too_often() {
        let queries = wanted("Misekai - Aoiharu - Something", "Somebody").queries();
        assert_eq!(queries[0], "Misekai Aoiharu");
        assert!(queries.len() <= 4, "{queries:?}");
        assert!(queries.contains(&"Aoiharu".to_string()));
    }
}
