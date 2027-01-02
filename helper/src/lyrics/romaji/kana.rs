//! Kana in Latin letters, the Hepburn way but with long vowels as they are written: ガッコウ -> gakkou.

/// The sounds of one sign, by its katakana.
const SOUNDS: [(char, &str); 82] = [
    ('ア', "a"), ('イ', "i"), ('ウ', "u"), ('エ', "e"), ('オ', "o"),
    ('カ', "ka"), ('キ', "ki"), ('ク', "ku"), ('ケ', "ke"), ('コ', "ko"),
    ('ガ', "ga"), ('ギ', "gi"), ('グ', "gu"), ('ゲ', "ge"), ('ゴ', "go"),
    ('サ', "sa"), ('シ', "shi"), ('ス', "su"), ('セ', "se"), ('ソ', "so"),
    ('ザ', "za"), ('ジ', "ji"), ('ズ', "zu"), ('ゼ', "ze"), ('ゾ', "zo"),
    ('タ', "ta"), ('チ', "chi"), ('ツ', "tsu"), ('テ', "te"), ('ト', "to"),
    ('ダ', "da"), ('ヂ', "ji"), ('ヅ', "zu"), ('デ', "de"), ('ド', "do"),
    ('ナ', "na"), ('ニ', "ni"), ('ヌ', "nu"), ('ネ', "ne"), ('ノ', "no"),
    ('ハ', "ha"), ('ヒ', "hi"), ('フ', "fu"), ('ヘ', "he"), ('ホ', "ho"),
    ('バ', "ba"), ('ビ', "bi"), ('ブ', "bu"), ('ベ', "be"), ('ボ', "bo"),
    ('パ', "pa"), ('ピ', "pi"), ('プ', "pu"), ('ペ', "pe"), ('ポ', "po"),
    ('マ', "ma"), ('ミ', "mi"), ('ム', "mu"), ('メ', "me"), ('モ', "mo"),
    ('ヤ', "ya"), ('ユ', "yu"), ('ヨ', "yo"),
    ('ラ', "ra"), ('リ', "ri"), ('ル', "ru"), ('レ', "re"), ('ロ', "ro"),
    ('ワ', "wa"), ('ヰ', "i"), ('ヱ', "e"), ('ヲ', "o"), ('ヴ', "vu"),
    ('ァ', "a"), ('ィ', "i"), ('ゥ', "u"), ('ェ', "e"), ('ォ', "o"),
    ('ヵ', "ka"), ('ヶ', "ke"), ('ヮ', "wa"), ('ン', "n"),
];

/// Everything but kana stays as it is.
pub fn latin(text: &str) -> String {
    let letters: Vec<char> = text.chars().map(katakana).collect();
    let mut out = String::with_capacity(text.len());
    let mut is_doubled = false;
    for (i, &letter) in letters.iter().enumerate() {
        let next = letters.get(i + 1).copied();
        if matches!(letter, 'ャ' | 'ュ' | 'ョ' | 'ァ' | 'ィ' | 'ゥ' | 'ェ' | 'ォ') && i > 0 && soften(&mut out, letters[i - 1], letter) {
            continue;
        }
        let sound = match letter {
            'ッ' => {
                is_doubled = true;
                continue;
            }
            'ャ' => "ya",
            'ュ' => "yu",
            'ョ' => "yo",
            // kin'en is not ki-nen
            'ン' if next.is_some_and(|next| "アイウエオヤユヨ".contains(next)) => "n'",
            'ー' => match out.chars().last() {
                Some(vowel @ ('a' | 'i' | 'u' | 'e' | 'o')) => {
                    out.push(vowel);
                    continue;
                }
                _ => "-",
            },
            _ => match SOUNDS.iter().find(|(sign, _)| *sign == letter) {
                Some((_, sound)) => sound,
                None => {
                    out.push(letter);
                    is_doubled = false;
                    continue;
                }
            },
        };
        if std::mem::take(&mut is_doubled) {
            match sound.as_bytes()[0] {
                b'c' => out.push('t'), // icchi is written itchi
                b'a' | b'i' | b'u' | b'e' | b'o' | b'-' => {}
                first => out.push(first.into()),
            }
        }
        out.push_str(sound);
    }
    out
}

/// キ and a small ャ are one sound: `out` ends with "ki", which becomes "kya".
fn soften(out: &mut String, sign: char, small: char) -> bool {
    let vowel = match small {
        'ャ' | 'ァ' => 'a',
        'ュ' | 'ゥ' => 'u',
        'ョ' | 'ォ' => 'o',
        'ィ' => 'i',
        _ => 'e',
    };
    let is_y = matches!(small, 'ャ' | 'ュ' | 'ョ');
    // What is left of the first sign, and what goes between it and the vowel.
    let (cut, glide) = match sign {
        'シ' | 'ジ' | 'チ' | 'ヂ' => (1, ""),
        'キ' | 'ギ' | 'ニ' | 'ヒ' | 'ビ' | 'ピ' | 'ミ' | 'リ' => (1, "y"),
        'テ' | 'デ' | 'フ' | 'ヴ' if is_y => (1, "y"),
        'テ' | 'デ' | 'ト' | 'ド' | 'ツ' | 'フ' | 'ヴ' => (1, ""),
        'ク' | 'グ' if !is_y => (1, "w"),
        'ウ' if !is_y => (1, "w"),
        'イ' if small == 'ェ' => (1, "y"),
        _ => return false,
    };
    // オウ and then a small one: the "u" belongs to the "o" before it just as well.
    if out.len() < cut {
        return false;
    }
    out.truncate(out.len() - cut);
    out.push_str(glide);
    out.push(vowel);
    true
}

fn katakana(letter: char) -> char {
    match letter {
        'ぁ'..='ゖ' => char::from_u32(letter as u32 + 0x60).unwrap_or(letter),
        _ => letter,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_sounds() {
        for (kana, latin_letters) in [
            ("ガッコウ", "gakkou"),
            ("きょう", "kyou"),
            ("シャッチョ", "shatcho"),
            ("ラーメン", "raamen"),
            ("キンエン", "kin'en"),
            ("コンヤ", "kon'ya"),
            ("ファイティング", "faitingu"),
            ("ヴァイオリン", "vaiorin"),
            ("ウィンドウ", "windou"),
            ("チェリー", "cherii"),
            ("デュエット", "dyuetto"),
            ("トゥモロー", "tumoroo"),
            ("クォーター", "kwootaa"),
            ("あっ", "a"),
            ("ツヅク", "tsuzuku"),
            ("3ニン", "3nin"),
            ("Loveソング", "Lovesongu"),
            ("ワヲ", "wao"),
        ] {
            assert_eq!(latin(kana), latin_letters, "{kana}");
        }
    }
}
