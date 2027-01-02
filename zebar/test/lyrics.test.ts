import { describe, expect, test } from 'bun:test';
import { songLength, type SongLength } from '../src/shared/lyrics/songLength';
import { adjusted, lineAt, speedNear, toLyrics, toSong, withIntro, type Anchor } from '../src/shared/lyrics/timing';

const line = (at: number) => ({ at, text: `line at ${at}` });

describe('the line that is sung', () => {
  const lines = [line(10), line(14), line(20)];
  test('is the last one that has started', () => {
    expect([0, 9.9, 10, 13.9, 14, 99].map(at => lineAt(lines, at))).toEqual([-1, -1, 0, 0, 1, 2]);
  });
  test('without lines there is none', () => expect(lineAt([], 5)).toBe(-1));
  test('a long intro is a line too, to count down to the first words', () => {
    expect(withIntro(lines)[0]).toEqual({ at: 0, text: '' });
    for (const soon of [[line(2)], [{ at: 0, text: '' }, line(12)], [{ at: 9, text: '' }, line(12)], []]) expect(withIntro(soon)).toBe(soon);
  });
});

describe('a song that runs like the original', () => {
  test('needs nothing', () => expect(toLyrics(42, [])).toBe(42));
});

describe('a cover that starts later', () => {
  const anchors = adjusted([], { song: 32, line: 30 });
  test('one click moves all lines', () => {
    expect(toLyrics(32, anchors)).toBe(30);
    expect(toLyrics(100, anchors)).toBe(98);
    expect(toLyrics(5, anchors)).toBe(3);
  });
  test('a click close by corrects the first', () => {
    const again = adjusted(anchors, { song: 40, line: 37 });
    expect(again).toEqual([{ song: 40, line: 37 }]);
  });
});

describe('a cover at another tempo', () => {
  // The cover is slower: 100 seconds of it are 80 of the original.
  const anchors = adjusted(adjusted([], { song: 20, line: 16 }), { song: 120, line: 96 });
  test('a second click tells the tempo', () => {
    expect(speedNear(120, anchors)).toBeCloseTo(0.8);
    expect(toLyrics(70, anchors)).toBeCloseTo(56);
    expect(toLyrics(220, anchors)).toBeCloseTo(176);
    expect(toLyrics(0, anchors)).toBeCloseTo(0);
  });
  test('clicks that are a little late are not a tempo', () => {
    const late = adjusted(adjusted([], { song: 20, line: 20.3 }), { song: 60, line: 60 });
    expect(speedNear(60, late)).toBe(1);
    expect(toLyrics(200, late)).toBeCloseTo(200);
  });
});

describe('a cover with a longer solo', () => {
  // 16 seconds more between 30 and 120, then it goes on as the original does.
  const anchors = [
    { song: 30, line: 30 },
    { song: 120, line: 104 },
    { song: 160, line: 144 },
  ].reduce(adjusted, [] as Anchor[]);
  test('goes on at the speed after it', () => {
    expect(anchors.length).toBe(3);
    expect(toLyrics(200, anchors)).toBeCloseTo(184);
  });
});

describe('clicks that contradict each other', () => {
  test('the newest one counts', () => {
    expect(adjusted([{ song: 50, line: 100 }], { song: 90, line: 60 })).toEqual([{ song: 90, line: 60 }]);
    // Four times as fast is no tempo.
    expect(adjusted([{ song: 50, line: 20 }], { song: 80, line: 140 })).toEqual([{ song: 80, line: 140 }]);
  });
});

test('there and back again', () => {
  const sets: Anchor[][] = [[], [{ song: 32, line: 30 }], [{ song: 20, line: 16 }, { song: 120, line: 96 }], [{ song: 30, line: 30 }, { song: 120, line: 104 }, { song: 160, line: 144 }]];
  for (const anchors of sets) for (const at of [0, 15, 30, 75.5, 120, 200]) expect(toSong(toLyrics(at, anchors), anchors)).toBeCloseTo(at, 6);
});

describe('the length to look a song up with', () => {
  const song = { title: 'Night Drive', artist: 'Sample Artist' };
  const after = (...durations: number[]) => durations.reduce<SongLength | null>((last, duration) => songLength(last, { ...song, duration }), null)!.seconds;

  test('may come a moment after the title', () => {
    expect(after(0, 211.6)).toBe(212);
    expect(after(187.2, 0, 211.6)).toBe(212);
  });

  test('of a live stream does not keep changing', () => {
    expect(after(...Array.from({ length: 60 }, (_, second) => 100 + second))).toBe(102);
  });

  test('is not known for what is too long to be a song', () => {
    expect(after(4294967295)).toBe(0);
    expect(after(Infinity)).toBe(0);
    expect(after(NaN)).toBe(0);
    expect(after(3 * 60 * 60)).toBe(0);
  });

  test('starts over with the next song', () => {
    const stream = Array.from({ length: 9 }, (_, second) => second).reduce<SongLength | null>((last, duration) => songLength(last, { ...song, duration }), null);
    expect(songLength(stream, { title: 'Next', artist: '', duration: 180 }).seconds).toBe(180);
  });
});
