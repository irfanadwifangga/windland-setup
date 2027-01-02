//! The words and how they go together: assets/japanese/words.bin, described in pack.py there.

use std::io::Read;

const PACKED: &[u8] = include_bytes!("../../../assets/japanese/words.bin");
/// Costs are IPADIC's, divided by this.
pub const SCALE: i32 = 16;
/// The class of the start and the end of a text.
pub const EDGE: u16 = 0;

/// How a word is written next to others.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Join {
    Word,
    /// Part of the word before it.
    After,
    /// Part of the word after it.
    Before,
    /// Part of the word before when it is short for more: "teru" for "te iru".
    Short,
    /// A word of its own, that what follows is never a part of.
    Particle,
}

/// A word's place in the dictionary.
#[derive(Debug, Clone, Copy)]
pub struct Listed(usize);

pub struct Dictionary {
    joins: Vec<Join>,
    /// Class by class: the cost of the second one after the first.
    after: Vec<i16>,
    /// All words in order, one behind the other, and where each starts.
    texts: Vec<u8>,
    starts: Vec<u32>,
    classes: Vec<u16>,
    costs: Vec<i16>,
    readings: Vec<u8>,
    reading_starts: Vec<u32>,
}

impl Dictionary {
    pub fn open() -> Self {
        let mut data = Vec::with_capacity(8 << 20);
        flate2::read::ZlibDecoder::new(PACKED).read_to_end(&mut data).expect("the dictionary is part of this program");
        let mut data = Data(&data);
        let words = u32::from_le_bytes(data.take(4).try_into().unwrap()) as usize;
        let size = usize::from(u16::from_le_bytes(data.take(2).try_into().unwrap()));
        let joins = data.take(size).iter().map(|join| [Join::Word, Join::After, Join::Before, Join::Short, Join::Particle][usize::from(*join)]).collect();

        // Each row says what is different from the one above.
        let mut after = data.numbers(size * size);
        for i in size..after.len() {
            after[i] = after[i].wrapping_add(after[i - size]);
        }

        let (mut texts, mut starts) = (Vec::new(), Vec::with_capacity(words + 1));
        let mut last = 0;
        for _ in 0..words {
            let &[shared, more] = data.take(2) else { unreachable!() };
            let start = texts.len();
            starts.push(start as u32);
            texts.extend_from_within(last..last + usize::from(shared));
            texts.extend_from_slice(data.take(more.into()));
            last = start;
        }
        starts.push(texts.len() as u32);

        let classes = data.numbers(words).into_iter().map(|class| class as u16).collect();
        let costs = data.numbers(words);
        let readings = data.0.to_vec();
        let mut reading_starts = Vec::with_capacity(words);
        let mut at = 0;
        for _ in 0..words {
            reading_starts.push(at as u32);
            at += 1 + usize::from(readings[at] & 127);
        }
        Self { joins, after, texts, starts, classes, costs, readings, reading_starts }
    }

    pub fn join(&self, class: u16) -> Join {
        self.joins[usize::from(class)]
    }

    pub fn after(&self, before: u16, class: u16) -> i32 {
        self.after[usize::from(before) * self.joins.len() + usize::from(class)].into()
    }

    fn text(&self, word: usize) -> &[u8] {
        &self.texts[self.starts[word] as usize..self.starts[word + 1] as usize]
    }

    /// Every word that `text` starts with: its part of the text, class and cost.
    pub fn each_word<'a>(&self, text: &'a str, mut found: impl FnMut(&'a str, u16, i32, Listed)) {
        // The words that start with what was looked at so far.
        let (mut from, mut to) = (0, self.classes.len());
        for (at, letter) in text.char_indices() {
            let start = &text.as_bytes()[..at + letter.len_utf8()];
            let first = |is_after: &dyn Fn(&[u8]) -> bool| {
                let (mut low, mut high) = (from, to);
                while low < high {
                    let middle = low.midpoint(high);
                    if is_after(self.text(middle)) { high = middle } else { low = middle + 1 }
                }
                low
            };
            (from, to) = (first(&|word| word >= start), first(&|word| word > start && !word.starts_with(start)));
            for word in (from..to).take_while(|&word| self.text(word).len() == start.len()) {
                found(&text[..start.len()], self.classes[word], self.costs[word].into(), Listed(word));
            }
            if from == to {
                break;
            }
        }
    }

    /// How it is said, in katakana. `text`: the word itself.
    pub fn add_reading(&self, Listed(word): Listed, text: &str, to: &mut String) {
        let start = self.reading_starts[word] as usize;
        let count = self.readings[start];
        let letters = &self.readings[start + 1..][..usize::from(count & 127)];
        to.extend(letters.iter().filter_map(|&letter| char::from_u32(0x30A0 + u32::from(letter))));
        if count & 128 != 0 {
            let kanji = text.trim_end_matches(|letter| matches!(letter, 'ぁ'..='ゖ' | 'ァ'..='ー'));
            to.push_str(&text[kanji.len()..]);
        }
    }
}

struct Data<'a>(&'a [u8]);

impl<'a> Data<'a> {
    fn take(&mut self, count: usize) -> &'a [u8] {
        let (taken, rest) = self.0.split_at(count);
        self.0 = rest;
        taken
    }

    /// All low bytes, then all high bytes.
    fn numbers(&mut self, count: usize) -> Vec<i16> {
        let (low, high) = (self.take(count), self.take(count));
        low.iter().zip(high).map(|(&low, &high)| i16::from_le_bytes([low, high])).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_every_word_at_the_start_of_a_text() {
        let dictionary = Dictionary::open();
        let mut found = Vec::new();
        dictionary.each_word("食べる人", |text, _, _, listed| {
            let mut reading = String::new();
            dictionary.add_reading(listed, text, &mut reading);
            found.push(format!("{text} {reading}"));
        });
        assert!(found.contains(&"食べる タべる".to_string()) && found.contains(&"食べ タべ".to_string()), "{found:?}");
        dictionary.each_word("\u{10ffff}", |_, _, _, _| panic!("there is no such word"));
    }
}
