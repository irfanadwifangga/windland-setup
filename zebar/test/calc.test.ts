import { describe, expect, test } from 'bun:test';
import { answers } from '../src/launcher/calc/answers';
import { readNumber } from '../src/launcher/calc/numbers';
import { noteLengths } from '../src/launcher/calc/tempo';

/** What the rows say, in the order they are shown. */
const titles = (text: string, locale = 'en-GB') => answers(text, locale).map(answer => answer.text);
const copies = (text: string, locale = 'en-GB') => answers(text, locale).map(answer => answer.copy);
const details = (text: string, locale = 'en-GB') => answers(text, locale).map(answer => answer.detail);

describe('reading a number', () => {
  test('a decimal sign and thousands, whichever is which', () => {
    expect(readNumber('1500', '.')).toBe(1500);
    expect(readNumber('1.5', ',')).toBe(1.5); // one reading only, so the language does not matter
    expect(readNumber('1,5', '.')).toBe(1.5);
    expect(readNumber('1.500.000', '.')).toBe(1_500_000);
    expect(readNumber('1,500.50', ',')).toBe(1500.5);
    expect(readNumber('1.500,50', '.')).toBe(1500.5);
    expect(readNumber('0.125', ',')).toBe(0.125);
    expect(readNumber('.5', ',')).toBe(0.5);
  });

  test('three digits after one sign can be either', () => {
    expect(readNumber('1.234', '.')).toBe(1.234);
    expect(readNumber('1.234', ',')).toBe(1234);
    expect(readNumber('1,234', '.')).toBe(1234);
  });

  test('a sign that was only just typed', () => {
    expect(readNumber('240.', '.')).toBe(240);
  });

  test('versions, codes and phone numbers are not numbers', () => {
    for (const text of ['1.2.3', '1.50.000', '007', '0812', '1,,2', '', '.']) expect(readNumber(text, '.')).toBeNull();
  });
});

describe('calculating', () => {
  test('the order of operations', () => {
    expect(titles('2+3*4')).toEqual(['14']);
    expect(titles('(2+3)*4')).toEqual(['20']);
    expect(titles('2^3^2')).toEqual(['512']);
    expect(titles('-2^2 + 10')).toEqual(['6']);
    expect(titles('100/8')).toEqual(['12.5']);
    expect(titles('2(3+4)')).toEqual(['14']);
  });

  test('the signs people type', () => {
    expect(titles('1920x1080')).toEqual(['2,073,600']);
    expect(titles('6 × 7')).toEqual(['42']);
    expect(titles('84 ÷ 2')).toEqual(['42']);
    expect(titles('50 − 8')).toEqual(['42']);
  });

  test('percent of something, added and taken off', () => {
    expect(titles('15% dari 240000')).toEqual(['36,000']);
    expect(titles('15% of 240000')).toEqual(['36,000']);
    expect(titles('15% 240000')).toEqual(['36,000']);
    expect(titles('15 % dari 240000')).toEqual(['36,000']);
    expect(titles('200000 + 11%')).toEqual(['222,000']);
    expect(titles('200000 - 10%')).toEqual(['180,000']);
    expect(titles('200000 + 50000 + 10%')).toEqual(['275,000']);
    expect(titles('200 * 15%')).toEqual(['30']);
  });

  test('% between two numbers is the remainder', () => {
    expect(titles('10%3')).toEqual(['1']);
    expect(titles('10 % 3')).toEqual(['1']);
  });

  test('thousand and million, written short', () => {
    expect(titles('1,5jt * 2')).toEqual(['3,000,000']);
    expect(titles('500rb + 250k')).toEqual(['750,000']);
    expect(titles('2 juta / 4')).toEqual(['500,000']);
    expect(titles('Rp 25.000 x 3', 'id-ID')[0]).toBe('75.000');
  });

  test('no rounding noise', () => {
    expect(titles('0.1+0.2')).toEqual(['0.3']);
    expect(titles('1/3')).toEqual(['0.333333']);
    expect(titles('1/3*3')).toEqual(['1']);
  });

  test('240.000 is a round number first, in any language', () => {
    expect(titles('15% dari 240.000')).toEqual(['36,000', '36']);
    expect(titles('15% dari 240.000', 'id-ID')).toEqual(['36.000', '36']);
    expect(details('15% dari 240.000')).toEqual(['15% × 240,000', '15% × 240']);
  });

  test('1.234 follows the language first', () => {
    expect(titles('1.234 * 2')).toEqual(['2.468', '2,468']);
    expect(titles('1.234 * 2', 'id-ID')).toEqual(['2.468', '2,468']);
    expect(copies('1.234 * 2')).toEqual(['2.468', '2468']);
    expect(copies('1.234 * 2', 'id-ID')).toEqual(['2468', '2,468']);
  });

  test('copies the number without thousands separators', () => {
    expect(copies('240000*3')).toEqual(['720000']);
    expect(copies('5/2', 'id-ID')).toEqual(['2,5']);
  });

  test('keeps the answer while the next part is being typed', () => {
    expect(titles('240000*3 +')).toEqual(['720,000']);
    expect(titles('(2+3')).toEqual(['5']);
    expect(titles('15% dari')).toEqual([]);
  });

  test('ordinary text is not a calculation', () => {
    for (const text of ['', '2048', 'zoom', '7-zip', 'c++', '1.2.3', '2026-12-31', '31/12/2026', '0812-3456-7890', '15%', '-5', '5/0', '2 apps', '3 + x', '5 dari 10', '()']) {
      expect(titles(text)).toEqual([]);
    }
  });

  test('= asks for a calculation, also for a single number', () => {
    expect(titles('= 2026-12-31')).toEqual(['1,983']);
    expect(titles('=1,5jt')).toEqual(['1,500,000']);
    expect(titles('=')).toEqual([]);
  });

  test('numbers too big to be exact say so', () => {
    expect(titles('2^64')).toEqual(['1.844674e+19']);
  });
});

describe('converting units', () => {
  test('from one unit to another, with or without a word between', () => {
    expect(titles('5 km mi')).toEqual(['3.107 mi']);
    expect(titles('5km to mi')).toEqual(['3.107 mi']);
    expect(titles('5 km ke mil')).toEqual(['3.107 mi']);
    expect(titles('5 km = m')).toEqual(['5,000 m']);
    expect(titles('5 ft in m')).toEqual(['1.524 m']);
    expect(titles('5 cm in')).toEqual(['1.969 in']);
  });

  test('a unit alone goes to its usual other one', () => {
    expect(titles('10 kg')).toEqual(['22.046 lb']);
    expect(titles('24px')).toEqual(['1.5 rem']);
    expect(titles('1.0625 rem')).toEqual(['17 px']);
    expect(titles('17px')).toEqual(['1.0625 rem']);
    expect(titles('2 ons')).toEqual(['200 g']);
  });

  test('temperature has an offset, also below zero', () => {
    expect(titles('72 f c')).toEqual(['22.2 °C']);
    expect(titles('100c')).toEqual(['212 °F']);
    expect(titles('-40 c f')).toEqual(['-40 °F']);
    expect(titles('0 k c')).toEqual(['-273.2 °C']);
    expect(titles('32.1 f c')).toEqual(['0.1 °C']);
  });

  test('storage: 1000 or 1024', () => {
    expect(titles('1.5 gb mb')).toEqual(['1,500 MB', '1,536 MB']);
    expect(details('1.5 gb mb')).toEqual(['1.5 GB · 1 GB = 1,000 MB', '1.5 GB · 1 GB = 1,024 MB (Windows)']);
    expect(titles('256 gb')).toEqual(['238.42 GiB']);
    expect(details('256 gb')).toEqual(['256 GB · Windows: 238.42 GB']);
    expect(details('500 gb tb')).toEqual(['500 GB · 1 TB = 1,000 GB', '500 GB · 1 TB = 1,024 GB (Windows)']);
  });

  test('internet speed is in bits, downloads are in bytes', () => {
    expect(titles('100 mbps')).toEqual(['12.5 MB/s']);
    expect(titles('12.5 mb/s')).toEqual(['100 Mbps']);
  });

  test('time only when the other unit is named', () => {
    expect(titles('90 menit jam')).toEqual(['1.5 h']);
    expect(titles('2 day h')).toEqual(['48 h']);
    expect(titles('10 min')).toEqual([]);
  });

  test('small results keep their digits', () => {
    expect(titles('1 mm in')).toEqual(['0.03937 in']);
  });

  test('copies the number alone', () => {
    expect(copies('24px')).toEqual(['1.5']);
    expect(copies('5000 m km', 'id-ID')).toEqual(['5']);
    expect(copies('5 km m')).toEqual(['5000']);
  });

  test('240.000 m is read both ways too', () => {
    expect(titles('240.000 m km')).toEqual(['240 km', '0.24 km']);
  });

  test('things that only look like a unit', () => {
    for (const text of ['7zip', '4k video', '3d viewer', '2 in 1', '1 password', '5 km kg', '5 km x', '2048 x']) expect(titles(text)).toEqual([]);
  });
});

describe('note lengths from a tempo', () => {
  test('every note at 120 bpm', () => {
    const found = noteLengths('120 bpm', '.');
    expect(found?.map(row => [row.note, row.kind, row.ms])).toEqual([
      ['1/1', 'straight', 2000],
      ['1/2', 'straight', 1000],
      ['1/4', 'straight', 500],
      ['1/8', 'straight', 250],
      ['1/16', 'straight', 125],
      ['1/32', 'straight', 62.5],
      ['1/64', 'straight', 31.25],
    ]);
    expect(found?.[2]).toMatchObject({ dotted: 750, triplet: 333.33 });
  });

  test('one note: straight, dotted and triplet', () => {
    const rows = (text: string) => noteLengths(text, '.')?.map(row => [row.note, row.kind, row.ms]);
    expect(rows('120 bpm 1/8')).toEqual([
      ['1/8', 'straight', 250],
      ['1/8', 'dotted', 375],
      ['1/8', 'triplet', 166.67],
    ]);
    expect(rows('bpm 128 1/4')?.[0]).toEqual(['1/4', 'straight', 468.75]);
    expect(rows('92,5bpm 1/4')?.[0]).toEqual(['1/4', 'straight', 648.65]);
    // Still typing "1/16": what it can become.
    expect(rows('120 bpm 1/1')?.map(row => row[0])).toEqual(['1/1', '1/1', '1/1']);
    expect(rows('120 bpm 1/')?.length).toBe(7);
  });

  test('not a tempo', () => {
    for (const text of ['bpm', '0 bpm', '5000 bpm', '120 bpm loop', 'bpm counter', '120']) expect(noteLengths(text, '.')).toBeNull();
  });
});
