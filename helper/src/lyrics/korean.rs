//! Korean in Latin letters, to sing along with: 밤길을 걸어요 -> bamgireul georeoyo.
//!
//! Hangul is written by its sounds, so this needs no dictionary, only the rules for what the end of a
//! syllable does to the next one. The letters are those of South Korea's own system (Revised
//! Romanization, https://korean.go.kr/front_eng/roman/roman_01.do). In one thing it follows the
//! singer and not the map: an h that melts into the consonant before it is gone everywhere (생각해
//! -> saenggakae), not only in verbs. What nobody can see in the text: some words get an extra n
//! between their parts, and the like. The usual ones from songs are in `EXTRA`.

/// Consonants at the start of a syllable, in the order that Unicode has them in.
const STARTS: [char; 19] = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const VOWELS: [&str; 21] =
    ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i"];
/// And at its end, where there can be two.
const ENDS: [&str; 28] = [
    "", "ㄱ", "ㄲ", "ㄱㅅ", "ㄴ", "ㄴㅈ", "ㄴㅎ", "ㄷ", "ㄹ", "ㄹㄱ", "ㄹㅁ", "ㄹㅂ", "ㄹㅅ", "ㄹㅌ", "ㄹㅍ", "ㄹㅎ", "ㅁ", "ㅂ", "ㅂㅅ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅊ",
    "ㅋ", "ㅌ", "ㅍ", "ㅎ",
];
/// As they are said, where the rules below would say something else.
const EXTRA: [(&str, &str); 7] = [
    ("한여름", "한녀름"),
    ("늦여름", "는녀름"),
    ("옛이야기", "옌니야기"),
    ("웬일", "웬닐"),
    ("못잊", "몬닞"),
    ("첫인", "처딘"),
    ("싫증", "실증"),
];

const FIRST: char = '가';
const LAST: char = '힣';

pub fn is_korean(text: &str) -> bool {
    text.chars().any(|letter| (FIRST..=LAST).contains(&letter))
}

/// Everything but Hangul stays as it is.
pub fn latin(line: &str) -> String {
    let line = EXTRA.iter().fold(line.to_string(), |line, (word, said)| line.replace(word, said));
    let mut out = String::with_capacity(line.len());
    let mut letters = line.chars().peekable();
    // How a syllable starts, when the one before it has a say in that.
    let mut start = None;
    while let Some(letter) = letters.next() {
        let Some(syllable) = Syllable::of(letter) else {
            out.push(letter);
            continue;
        };
        out.push_str(start.take().unwrap_or_else(|| start_sound(syllable.start)));
        out.push_str(VOWELS[syllable.vowel]);
        let Some(next) = letters.peek().copied().and_then(Syllable::of) else {
            out.push_str(syllable.end_alone().map_or("", end_sound));
            continue;
        };
        let (end, begins) = meet(syllable, next);
        out.push_str(end.map_or("", end_sound));
        start = Some(if (end, begins) == (Some('ㄹ'), 'ㄹ') { "l" } else { start_sound(begins) });
    }
    out
}

#[derive(Clone, Copy)]
struct Syllable {
    letter: char,
    start: char,
    vowel: usize,
    /// What it ends on: one consonant, or two, (ㄹ, ㄱ) in 읽.
    end: Option<(Option<char>, char)>,
}

impl Syllable {
    fn of(letter: char) -> Option<Self> {
        let number = (FIRST..=LAST).contains(&letter).then(|| letter as usize - FIRST as usize)?;
        let mut ends = ENDS[number % 28].chars().rev();
        let end = ends.next().map(|last| (ends.next(), last));
        Some(Self { letter, start: STARTS[number / 588], vowel: number / 28 % 21, end })
    }

    /// With nothing behind it only seven ends are left.
    fn end_alone(self) -> Option<char> {
        Some(match self.end? {
            (Some('ㄹ'), 'ㄱ') | (_, 'ㄲ' | 'ㅋ') | (Some('ㄱ'), _) => 'ㄱ',
            (Some('ㄹ'), 'ㅍ') | (Some('ㅂ'), _) | (None, 'ㅍ') => 'ㅂ',
            (Some('ㄹ'), 'ㅁ') => 'ㅁ',
            _ if self.letter == '밟' => 'ㅂ',
            (Some(first), _) => first,
            (None, 'ㅅ' | 'ㅆ' | 'ㅈ' | 'ㅊ' | 'ㅌ' | 'ㅎ') => 'ㄷ',
            (None, last) => last,
        })
    }

    /// Said with an i: before it a d or a t turns into a j or a ch.
    fn has_i(self) -> bool {
        matches!(VOWELS[self.vowel], "i" | "yeo")
    }
}

/// What is heard where two syllables meet: the end of the one, and the start of the other.
fn meet(syllable: Syllable, next: Syllable) -> (Option<char>, char) {
    let (Some((first, last)), Some(alone)) = (syllable.end, syllable.end_alone()) else { return (None, next.start) };
    // A leaf gets an n in front (꽃잎: kkonnip, 풀잎: pullip).
    let start = if next.letter == '잎' { 'ㄴ' } else { next.start };
    match (last, start) {
        ('ㅇ', 'ㅇ') => (Some('ㅇ'), 'ㅇ'),
        // "Without" is a word of its own: what is before it ends first (맛없다: madeopda).
        (_, 'ㅇ') if next.letter == '없' => (None, alone),
        // Nothing starts the next one, so the last consonant does.
        ('ㅎ', 'ㅇ') => (None, first.unwrap_or('ㅇ')),
        ('ㄷ', 'ㅇ') if next.has_i() => (first, 'ㅈ'),
        ('ㅌ', 'ㅇ') if next.has_i() => (first, 'ㅊ'),
        (_, 'ㅇ') => (first, last),
        // An h and a consonant are one, or only the consonant is heard.
        ('ㅎ', 'ㄱ') => (first, 'ㅋ'),
        ('ㅎ', 'ㄷ') => (first, 'ㅌ'),
        ('ㅎ', 'ㅈ') => (first, 'ㅊ'),
        ('ㅎ', 'ㄴ') if first.is_none() => (Some('ㄴ'), 'ㄴ'),
        ('ㅎ', start) if start != 'ㄴ' => (first, start),
        ('ㄱ', 'ㅎ') => (first, 'ㅋ'),
        ('ㅂ', 'ㅎ') => (first, 'ㅍ'),
        ('ㅈ', 'ㅎ') => (first, 'ㅊ'),
        ('ㄷ', 'ㅎ') if next.has_i() => (None, 'ㅊ'),
        (_, 'ㅎ') => match alone {
            'ㄱ' => (None, 'ㅋ'),
            'ㄷ' => (None, 'ㅌ'),
            'ㅂ' => (None, 'ㅍ'),
            _ => (Some(alone), 'ㅎ'),
        },
        // 읽고 is ilgo, but 흙과 heukgwa.
        ('ㄱ', 'ㄱ') if first.is_some() && !matches!(syllable.letter, '닭' | '흙') => (first, 'ㄱ'),
        (_, start) => {
            let (end, start) = match (alone, start) {
                ('ㄱ', 'ㄴ' | 'ㅁ') => ('ㅇ', start),
                ('ㄷ', 'ㄴ' | 'ㅁ') => ('ㄴ', start),
                ('ㅂ', 'ㄴ' | 'ㅁ') => ('ㅁ', start),
                ('ㄱ', 'ㄹ') => ('ㅇ', 'ㄴ'),
                ('ㄷ', 'ㄹ') => ('ㄴ', 'ㄴ'),
                ('ㅂ', 'ㄹ') => ('ㅁ', 'ㄴ'),
                ('ㅁ' | 'ㅇ', 'ㄹ') => (alone, 'ㄴ'),
                ('ㄴ', 'ㄹ') | ('ㄹ', 'ㄴ') => ('ㄹ', 'ㄹ'),
                unchanged => unchanged,
            };
            (Some(end), start)
        }
    }
}

fn start_sound(consonant: char) -> &'static str {
    match consonant {
        'ㄱ' => "g",
        'ㄲ' => "kk",
        'ㄴ' => "n",
        'ㄷ' => "d",
        'ㄸ' => "tt",
        'ㄹ' => "r",
        'ㅁ' => "m",
        'ㅂ' => "b",
        'ㅃ' => "pp",
        'ㅅ' => "s",
        'ㅆ' => "ss",
        'ㅈ' => "j",
        'ㅉ' => "jj",
        'ㅊ' => "ch",
        'ㅋ' => "k",
        'ㅌ' => "t",
        'ㅍ' => "p",
        'ㅎ' => "h",
        _ => "",
    }
}

fn end_sound(consonant: char) -> &'static str {
    match consonant {
        'ㄱ' => "k",
        'ㄴ' => "n",
        'ㄷ' => "t",
        'ㄹ' => "l",
        'ㅁ' => "m",
        'ㅂ' => "p",
        _ => "ng",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn check(examples: &[(&str, &str)]) {
        for (korean, read) in examples {
            assert_eq!(latin(korean), *read, "{korean}");
        }
    }

    /// The examples in the official rules, without their capitals, and without 신문로 (sinmunno): only
    /// who knows the word knows that its 로 is a part of its own.
    #[test]
    fn follows_the_official_examples() {
        check(&[("구미", "gumi"), ("영동", "yeongdong"), ("백암", "baegam"), ("옥천", "okcheon"), ("합덕", "hapdeok"), ("호법", "hobeop")]);
        check(&[("월곶", "wolgot"), ("벚꽃", "beotkkot"), ("한밭", "hanbat"), ("구리", "guri"), ("설악", "seorak"), ("칠곡", "chilgok")]);
        check(&[("임실", "imsil"), ("울릉", "ulleung"), ("대관령", "daegwallyeong")]);
        check(&[("백마", "baengma"), ("종로", "jongno"), ("왕십리", "wangsimni"), ("별내", "byeollae"), ("신라", "silla")]);
        check(&[("속리산", "songnisan"), ("탑리", "tamni")]);
        check(&[("해돋이", "haedoji"), ("같이", "gachi"), ("굳히다", "guchida"), ("맞히다", "machida")]);
        check(&[("좋고", "joko"), ("놓다", "nota"), ("잡혀", "japyeo"), ("낳지", "nachi")]);
        check(&[("압구정", "apgujeong"), ("낙동강", "nakdonggang"), ("죽변", "jukbyeon"), ("낙성대", "nakseongdae"), ("합정", "hapjeong")]);
        check(&[("팔당", "paldang"), ("샛별", "saetbyeol"), ("울산", "ulsan")]);
    }

    #[test]
    fn two_consonants_at_the_end() {
        check(&[("읽어", "ilgeo"), ("읽다", "ikda"), ("읽고", "ilgo"), ("읽는", "ingneun"), ("밝혀", "balkyeo"), ("흙과", "heukgwa")]);
        check(&[("앉아", "anja"), ("앉는", "anneun"), ("앉혀", "anchyeo"), ("많아", "mana"), ("많고", "manko"), ("않는", "anneun"), ("않습니다", "anseumnida")]);
        check(&[("싫어", "sireo"), ("싫다", "silta"), ("잃는", "illeun"), ("넓은", "neolbeun"), ("넓다", "neolda"), ("밟고", "bapgo"), ("밟아", "balba")]);
        check(&[("없어", "eopseo"), ("없다", "eopda"), ("없는", "eomneun"), ("값이", "gapsi"), ("값", "gap"), ("넋이", "neoksi"), ("삶", "sam"), ("삶은", "salmeun")]);
    }

    #[test]
    fn an_h_melts_or_is_not_heard() {
        check(&[("좋아", "joa"), ("좋은", "joeun"), ("놓는", "nonneun"), ("좋습니다", "joseumnida"), ("그렇게", "geureoke"), ("놓친", "nochin")]);
        check(&[("생각해", "saenggakae"), ("축하해", "chukahae"), ("못해", "motae"), ("입학", "ipak"), ("꽃향기", "kkotyanggi"), ("닫혀", "dachyeo")]);
        check(&[("전화", "jeonhwa"), ("말해", "malhae"), ("영혼", "yeonghon"), ("은하", "eunha")]);
    }

    #[test]
    fn words_with_something_between_their_parts() {
        check(&[("꽃잎", "kkonnip"), ("풀잎", "pullip"), ("나뭇잎이", "namunnipi"), ("단풍잎", "danpungnip"), ("잎", "ip"), ("이 잎", "i ip")]);
        check(&[("한여름", "hannyeoreum"), ("옛이야기", "yenniyagi"), ("웬일이야", "wenniriya"), ("못잊어", "monnijeo"), ("첫인사", "cheodinsa")]);
        check(&[("맛없어", "madeopseo"), ("멋있어", "meosisseo"), ("말없이", "mareopsi"), ("싫증", "siljeung"), ("이별일까", "ibyeorilkka")]);
    }

    #[test]
    fn reads_sentences() {
        check(&[
            ("밤길을 걸어요", "bamgireul georeoyo"),
            ("괜찮아, 많이 먹었어!", "gwaenchana, mani meogeosseo!"),
            ("책을 읽는 사람이 앉아 있습니다", "chaegeul ingneun sarami anja itseumnida"),
            ("어떻게 그래?", "eotteoke geurae?"),
            ("끝없이 넓은 하늘", "kkeudeopsi neolbeun haneul"),
            ("맛없는 밥만 먹네", "madeomneun bamman meongne"),
            ("꽃잎이 날리는 한여름", "kkonnipi nallineun hannyeoreum"),
            ("원래 연락은 잘 몰라", "wollae yeollageun jal molla"),
            ("옛날 일은 잊고 앞만 봐", "yennal ireun itgo amman bwa"),
            ("강아지의 밖에", "gangajiui bakke"),
            ("Hello 친구야, 3번 출구로 나와", "Hello chinguya, 3beon chulguro nawa"),
        ]);
    }

    #[test]
    fn knows_korean_by_its_letters() {
        assert!(is_korean("Oh 그래"));
        assert!(!is_korean("夜空に") && !is_korean("我爱你") && !is_korean("Love"));
        assert_eq!(latin("♪ Don't look back"), "♪ Don't look back");
    }
}
