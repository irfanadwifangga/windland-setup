//! Japanese in Latin letters, to sing along with: 僕の歌 -> boku no uta.
//!
//! Kanji do not tell how they are said, so this needs a dictionary (assets/japanese/, made from
//! IPADIC). A line can be cut into its words in many ways; the right one is the cheapest, counting
//! for each word how rare it is and how well it goes with the one before. That is how MeCab, which
//! the dictionary is from, does it too. What nobody can see in the text: a singer may say 宇宙 as
//! "sora" where everybody else says "uchuu".

use dictionary::{Dictionary, Join, Listed};

mod dictionary;
mod kana;

/// Any kana. Chinese is written with the same signs but has none, and it is said differently.
pub fn is_japanese(text: &str) -> bool {
    text.chars().any(|letter| matches!(letter, 'ぁ'..='ゖ' | 'ァ'..='ヺ'))
}

pub struct Reader(Dictionary);

/// A piece of a line.
#[derive(Clone, Copy)]
struct Piece<'a> {
    text: &'a str,
    class: u16,
    /// Without one it is written as it is: kana, another script, digits.
    listed: Option<Listed>,
}

impl Reader {
    /// Takes about a tenth of a second.
    pub fn open() -> Self {
        Self(Dictionary::open())
    }

    /// None for a line in another language.
    pub fn read(&self, line: &str) -> Option<String> {
        if !line.chars().any(is_japanese_sign) {
            return None;
        }
        let line: String = line.chars().map(plain).collect();
        let mut out = Out::default();
        let mut rest = line.as_str();
        while let Some(first) = rest.chars().next() {
            let sort = Sort::of(first);
            let end = rest.find(|letter| !matches!((sort, Sort::of(letter)), (Sort::Words, Sort::Words))).unwrap_or(rest.len());
            let (run, next) = rest.split_at(if sort == Sort::Words { end } else { first.len_utf8() });
            match sort {
                Sort::Words => self.words(run, &mut out),
                Sort::Space => out.is_spaced = true,
                Sort::Opens => out.open(mark(first)),
                Sort::Mark => out.close(mark(first)),
            }
            // A Latin text keeps the spaces that it has, and gets none.
            out.is_glued |= sort != Sort::Space && !next.starts_with(char::is_whitespace) && is_latin_end(run) && next.starts_with(is_latin);
            rest = next;
        }
        Some(out.text)
    }

    /// Writes the words of `run`, which has no spaces or marks in it.
    fn words(&self, run: &str, out: &mut Out) {
        let mut word = String::new();
        let mut before: Option<(Piece, Join)> = None;
        for piece in self.cut(run) {
            let join = self.0.join(piece.class);
            let is_part = before.is_some_and(|(before, joined)| match (before.text, piece.text) {
                _ if joined == Join::Before => true,
                (_, "ん") | ("で", "も") => true, // ikunda, demo
                ("ん", _) => piece.text.starts_with(['だ', 'で', 'じ']),
                ("誰" | "だれ" | "何" | "なに" | "何処" | "どこ" | "何時" | "いつ" | "どれ", "か") => true,
                _ => match join {
                    Join::After => joined != Join::Particle,
                    Join::Short => ["て", "で", "ち", "じ", "と", "ど", "すぎ", "過ぎ"].iter().any(|start| piece.text.starts_with(start)),
                    _ => false,
                },
            });
            if !is_part {
                out.word(&kana::latin(&word));
                word.clear();
            }
            match piece.listed {
                Some(listed) => self.0.add_reading(listed, piece.text, &mut word),
                None => word.push_str(piece.text),
            }
            before = Some((piece, join));
        }
        out.word(&kana::latin(&word));
    }

    /// The cheapest way through the line. Each step is a piece, and knows the step before it.
    fn cut<'a>(&self, run: &'a str) -> Vec<Piece<'a>> {
        struct Step<'a> {
            piece: Piece<'a>,
            cost: i32,
            before: usize,
        }
        let mut steps = vec![Step { piece: Piece { text: "", class: dictionary::EDGE, listed: None }, cost: 0, before: 0 }];
        // The steps that end at each byte.
        let mut ending: Vec<Vec<usize>> = vec![Vec::new(); run.len() + 1];
        ending[0].push(0);

        let cheapest = |steps: &[Step], at: &[usize], class: u16| {
            at.iter().map(|&step| (steps[step].cost + self.0.after(steps[step].piece.class, class), step)).min()
        };
        for (from, _) in run.char_indices() {
            if ending[from].is_empty() {
                continue;
            }
            let rest = &run[from..];
            let mut pieces: Vec<(Piece, i32)> = Vec::new();
            self.0.each_word(rest, |text, class, cost, listed| pieces.push((Piece { text, class, listed: Some(listed) }, cost)));
            for (text, class, cost) in unknown(rest, pieces.is_empty()) {
                pieces.push((Piece { text, class, listed: None }, cost));
            }
            for (piece, own) in pieces {
                let Some((cost, before)) = cheapest(&steps, &ending[from], piece.class) else { continue };
                ending[from + piece.text.len()].push(steps.len());
                steps.push(Step { piece, cost: cost + own, before });
            }
        }

        let mut pieces = Vec::new();
        let mut at = cheapest(&steps, &ending[run.len()], dictionary::EDGE).map_or(0, |(_, step)| step);
        while at != 0 {
            pieces.push(steps[at].piece);
            at = steps[at].before;
        }
        pieces.reverse();
        pieces
    }
}

/// What a text may start with that is not in the dictionary: how long, its class, its cost. As in
/// IPADIC's unk.def: a noun, and digits a number.
fn unknown(text: &str, is_last_resort: bool) -> Vec<(&str, u16, i32)> {
    const NOUN: u16 = 1285;
    const NUMBER: u16 = 1295;
    let first = text.chars().next().unwrap_or_default();
    let while_same = |same: fn(char) -> bool| &text[..text.find(|letter| !same(letter)).unwrap_or(text.len())];
    let one = &text[..first.len_utf8()];
    match first {
        _ if first.is_ascii_digit() => vec![(while_same(|letter| letter.is_ascii_digit()), NUMBER, 0)],
        _ if is_latin(first) => vec![(while_same(is_latin), NOUN, 0)],
        _ if is_katakana(first) => vec![(while_same(is_katakana), NOUN, 9461 / dictionary::SCALE)],
        _ if is_last_resort => vec![(one, NOUN, 12000 / dictionary::SCALE)],
        _ => Vec::new(),
    }
}

fn is_katakana(letter: char) -> bool {
    matches!(letter, 'ァ'..='ヺ' | 'ー')
}

/// Kana and kanji.
fn is_japanese_sign(letter: char) -> bool {
    matches!(letter, '\u{2e80}'..='\u{9fff}' | '\u{f900}'..='\u{faff}')
}

/// Of any other script.
fn is_latin(letter: char) -> bool {
    letter == '\'' || (letter.is_alphabetic() && !is_japanese_sign(letter))
}

fn is_latin_end(text: &str) -> bool {
    text.ends_with(is_latin)
}

/// The full-width forms of ordinary letters and signs.
fn plain(letter: char) -> char {
    match letter {
        '！'..='～' => char::from_u32(letter as u32 - 0xFEE0).unwrap_or(letter),
        '’' => '\'',
        _ => letter,
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Sort {
    Words,
    Space,
    Opens,
    Mark,
}

impl Sort {
    fn of(letter: char) -> Self {
        match letter {
            _ if letter.is_whitespace() || letter == '・' => Self::Space,
            '「' | '『' | '(' | '[' | '“' | '【' | '〈' | '《' => Self::Opens,
            '々' | '〆' | 'ー' | '\'' => Self::Words,
            _ if letter.is_alphanumeric() => Self::Words,
            _ => Self::Mark,
        }
    }
}

fn mark(letter: char) -> char {
    match letter {
        '「' | '」' | '『' | '』' | '“' | '”' => '"',
        '【' | '〈' | '《' => '[',
        '】' | '〉' | '》' => ']',
        '、' => ',',
        '。' => '.',
        '〜' => '~',
        _ => letter,
    }
}

#[derive(Default)]
struct Out {
    text: String,
    /// What comes next stands right behind it.
    is_glued: bool,
    /// There is a space in the line itself.
    is_spaced: bool,
}

impl Out {
    fn word(&mut self, word: &str) {
        if word.is_empty() {
            return;
        }
        self.space();
        self.text.push_str(word);
    }

    fn open(&mut self, mark: char) {
        self.space();
        self.text.push(mark);
        self.is_glued = true;
    }

    fn close(&mut self, mark: char) {
        if std::mem::take(&mut self.is_spaced) && !matches!(mark, ',' | '.' | '!' | '?' | '~' | ')' | '"') {
            self.space();
        }
        self.text.push(mark);
        self.is_glued = false;
    }

    fn space(&mut self) {
        self.is_spaced = false;
        if !self.text.is_empty() && !std::mem::take(&mut self.is_glued) {
            self.text.push(' ');
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_sentences() {
        let reader = Reader::open();
        for (text, read) in [
            ("僕の魔法は消えない", "boku no mahou wa kienai"),
            ("今日も君と歩いている", "kyou mo kimi to aruite iru"),
            ("夜空に星が降る", "yozora ni hoshi ga furu"),
            ("学校へ行こう", "gakkou e ikou"),
            ("ずっと愛してる", "zutto aishiteru"),
            ("手紙を書いた", "tegami o kaita"),
            ("ラーメンを食べちゃった", "raamen o tabechatta"),
            ("もう戻れないと思ったんだ", "mou modorenai to omottanda"),
            ("それは夢じゃない", "sore wa yume janai"),
            ("嘘ではないのに", "uso de wa nai noni"),
            ("私たちの未来", "watashitachi no mirai"),
            ("会いたくて泣きそう", "aitakute nakisou"),
            ("こんにちは、世界!", "konnichiwa, sekai!"),
            ("「ありがとう」って言えばよかった", "\"arigatou\" tte ieba yokatta"),
            ("3人で見た空", "3nin de mita sora"),
            ("Babyは Hello World を歌う", "Baby wa Hello World o utau"),
            ("サヨナラ　ドキドキしてた", "sayonara dokidoki shiteta"),
            ("行っちゃったね", "itchatta ne"),
            ("朝 - 夜", "asa - yoru"),
            ("二人はいつかどこかでも会える", "futari wa itsuka dokoka demo aeru"),
            ("彷徨っていた、広すぎる街", "samayotte ita, hirosugiru machi"),
            ("本当は罪と罰", "hontou wa tsumi to batsu"),
        ] {
            assert_eq!(reader.read(text).as_deref(), Some(read), "{text}");
        }
    }

    #[test]
    fn leaves_other_languages_alone() {
        let reader = Reader::open();
        for text in ["Don't look back (oh, oh)", "", "♪", "Ça va, mon ami?", "100% - 5/10"] {
            assert_eq!(reader.read(text), None);
        }
    }

    #[test]
    fn knows_japanese_by_its_kana() {
        assert!(is_japanese("夜空に") && is_japanese("ラブ"));
        assert!(!is_japanese("我爱你") && !is_japanese("사랑해") && !is_japanese("Love"));
    }
}
