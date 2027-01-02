"""Makes words.bin, the dictionary that src/lyrics/romaji.rs reads Japanese lyrics with.

    uv run pack.py <folder of mecab-ipadic>

mecab-ipadic is in https://github.com/taku910/mecab. What goes in of it: how each word is said, and how
well it goes with the one before it. See COPYING for its terms.

words.bin is one zlib stream. Numbers of two bytes are kept as all low bytes, then all high bytes.

    u32           words
    u16           classes: what a word is, from left-id.def
    u8  x classes how it is written next to others: JOINS below
    i16 x classes x classes   cost of class y after class x, / 16, minus that after class x - 1
    per word:  u8 bytes the same as in the word before it, u8 more bytes, those bytes
    u16 x words   class
    i16 x words   cost, / 16
    per word:  u8 letters (+ 128: then the kana at the end of the word itself), katakana - U+30A0
"""

import csv
import io
import pathlib
import struct
import sys
import zlib

SCALE = 16
# A word of its own, part of the one before it or after it, one that may be short ("teru" for "te iru") and
# then is part of the one before, and a word that nothing is part of ("de wa nai").
WORD, AFTER, BEFORE, SHORT, PARTICLE = range(5)

NOUN = 1285
# What songs are full of, and IPADIC lacks or says as nobody sings it.
NOUNS = {
    "ひとりぼっち": "ヒトリボッチ", "一人ぼっち": "ヒトリボッチ", "独りぼっち": "ヒトリボッチ", "一人": "ヒトリ", "独り": "ヒトリ",
    "二人": "フタリ", "二人ぼっち": "フタリボッチ", "貴女": "アナタ", "僕等": "ボクラ", "俺等": "オレラ", "二十歳": "ハタチ",
    "微笑み": "ホホエミ", "身体": "カラダ", "掌": "テノヒラ", "永久": "トワ", "花弁": "ハナビラ", "一番星": "イチバンボシ",
    "罰": "バツ", "一歩": "イッポ", "一本": "イッポン", "一匹": "イッピキ", "一回": "イッカイ",
    "一個": "イッコ", "一杯": "イッパイ", "百回": "ヒャッカイ",
}  # fmt: skip
# (written, said), and a word with the same endings: (its base, and the same two parts of that).
INFLECTED = [
    (("彷徨", "サマヨ"), ("惑う", "惑", "マド")),
    (("失く", "ナク"), ("無くす", "無く", "ナク")),
    (("煌", "キラメ"), ("輝く", "輝", "カガヤ")),
    (("愛おし", "イトオシ"), ("愛しい", "愛し", "イトシ")),
    (("碧", "アオ"), ("青い", "青", "アオ")),
    (("朱", "アカ"), ("青い", "青", "アオ")),
]
# One word there, two when it is sung: hontou wa.
TWO_WORDS = {"本当は", "罪と罰"}
# Cheaper than any other way to read it.
CHEAP = 4000

KATAKANA_BY_HIRAGANA = {code: code + 0x60 for code in range(0x3041, 0x3097)}


def katakana(text: str) -> str:
    return text.translate(KATAKANA_BY_HIRAGANA)


def is_kana(letter: str) -> bool:
    return "\u3041" <= letter <= "\u3096" or "\u30a1" <= letter <= "\u30fc"


def join(features: list[str]) -> int:
    kind, sub, _, _, conjugation, form, base = (features + ["*"] * 7)[:7]
    if kind == "接頭詞":
        return BEFORE
    if sub == "接尾":  # bokutachi, kiesou
        return AFTER
    if kind == "動詞" and sub == "非自立":
        return {"く": AFTER, "*": SHORT}.get(base, WORD)
    if kind == "助動詞":  # tabeta, kienai, but: kimi da, hana desu
        if (conjugation, form) == ("特殊・ダ", "連用形"):
            return PARTICLE
        alone = ("特殊・デス", "特殊・ダ", "特殊・ジャ", "特殊・ヤ", "五段・ラ行特殊", "五段・ラ行アル")
        return WORD if conjugation in alone or base == "らしい" else AFTER
    if kind == "助詞":  # aruite, areba, tobitsutsu
        joined = {"接続助詞": ("て", "で", "ば", "つつ", "ながら", "たって"), "並立助詞": ("たり", "だり")}
        return AFTER if base in joined.get(sub, ()) else WORD if base == "じゃ" else PARTICLE
    return WORD


def said(reading: str, pronunciation: str) -> str:
    """"wa" for the particle that is written "ha", but long vowels as they are written: "kyou"."""
    if len(reading) != len(pronunciation):
        return reading
    return "".join(written if spoken == "ー" else spoken for written, spoken in zip(reading, pronunciation))


def words(folder: pathlib.Path):
    best: dict[tuple[bytes, int, str], int] = {(word.encode(), NOUN, kana): CHEAP // 2 for word, kana in NOUNS.items()}
    for file in sorted(folder.glob("*.csv")):
        for row in csv.reader(io.StringIO(file.read_text("euc_jp"))):
            surface, left, right, cost, *features = row
            assert left == right
            if features[:3] == ["名詞", "固有名詞", "組織"] or len(features) < 9:
                continue  # companies, and symbols without a reading
            kana = said(features[7], features[8])
            if surface in TWO_WORDS or not all("\u30a1" <= letter <= "\u30fc" for letter in kana):
                continue
            key = (surface.encode(), int(left), kana)
            best[key] = min(int(cost), best.get(key, 1 << 30))
            for (written, sung), (base, stem, stem_kana) in INFLECTED:
                if features[6] == base and surface.startswith(stem) and kana.startswith(stem_kana):
                    key = ((written + surface[len(stem) :]).encode(), int(left), sung + kana[len(stem_kana) :])
                    best[key] = int(cost) - CHEAP
    for (surface, number, kana), cost in sorted(best.items()):
        yield surface, number, cost, kana


def connections(folder: pathlib.Path) -> list[list[int]]:
    first, *lines = (folder / "matrix.def").read_text().splitlines()
    size, _ = map(int, first.split())
    costs = [[0] * size for _ in range(size)]
    for line in filter(None, lines):
        before, after, cost = map(int, line.split())
        costs[before][after] = round(cost / SCALE)
    return costs


def planes(numbers: list[int]) -> bytes:
    halves = [number & 0xFFFF for number in numbers]
    return bytes(half & 0xFF for half in halves) + bytes(half >> 8 for half in halves)


def main() -> None:
    folder = pathlib.Path(sys.argv[1])
    classes = [line.split(" ", 1)[1].split(",") for line in (folder / "left-id.def").read_text("euc_jp").splitlines() if line]
    costs = connections(folder)
    assert len(costs) == len(classes)
    changes, last = [], [0] * len(classes)
    for row in costs:
        changes += [cost - before for cost, before in zip(row, last)]
        last = row

    surfaces, readings, numbers, prices, previous = bytearray(), bytearray(), [], [], b""
    for surface, number, cost, kana in words(folder):
        shared = 0
        while shared < min(len(previous), len(surface)) and previous[shared] == surface[shared]:
            shared += 1
        surfaces += bytes([shared, len(surface) - shared]) + surface[shared:]
        previous = surface
        numbers.append(number)
        prices.append(round(cost / SCALE))

        text = surface.decode()
        tail = len(text) - len(text.rstrip("".join(filter(is_kana, set(text)))))
        ending = katakana(text[len(text) - tail :])
        follows = tail > 0 and kana.endswith(ending)
        letters = kana[: len(kana) - tail] if follows else kana
        assert len(letters) < 128
        readings += bytes([len(letters) | (128 if follows else 0)]) + bytes(ord(letter) - 0x30A0 for letter in letters)

    parts = [
        struct.pack("<IH", len(numbers), len(classes)),
        bytes(map(join, classes)),
        planes(changes),
        surfaces,
        planes(numbers),
        planes(prices),
        readings,
    ]
    packed = zlib.compress(b"".join(parts), 9)
    (pathlib.Path(__file__).parent / "words.bin").write_bytes(packed)
    print(f"{len(numbers)} words, {len(packed) / 1e6:.2f} MB", [round(len(zlib.compress(bytes(part), 9)) / 1e6, 2) for part in parts])


main()
