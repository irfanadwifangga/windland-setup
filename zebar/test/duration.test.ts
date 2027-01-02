import { describe, expect, test } from 'bun:test';
import { formatTime, parseTimer } from '../src/shared/duration';

/** 2 January 2027, 14:30:15. */
const now = new Date(2027, 0, 2, 14, 30, 15);
const HOUR = 3600;

describe('a timer by length', () => {
  test('units, and a bare number is minutes', () => {
    expect(parseTimer('10m cek render', now)).toEqual({ seconds: 600, label: 'cek render' });
    expect(parseTimer('1h30m', now)).toEqual({ seconds: 5400, label: '' });
    expect(parseTimer('2 jam rapat', now)).toEqual({ seconds: 2 * HOUR, label: 'rapat' });
    expect(parseTimer('25', now)).toEqual({ seconds: 1500, label: '' });
  });
});

describe('a timer by the clock', () => {
  test('later today, with : or . between', () => {
    expect(parseTimer('16:00 rapat', now)).toEqual({ seconds: 1.5 * HOUR - 15, label: 'rapat', clock: '16:00', tomorrow: false });
    expect(parseTimer('16.00', now)).toMatchObject({ seconds: 1.5 * HOUR - 15, label: '', clock: '16:00' });
  });

  test('a time that has passed is tomorrow', () => {
    expect(parseTimer('9:05 standup', now)).toEqual({ seconds: 18 * HOUR + 34 * 60 + 45, label: 'standup', clock: '09:05', tomorrow: true });
    expect(parseTimer('14:30', now)).toMatchObject({ seconds: 24 * HOUR - 15, tomorrow: true }); // 15 seconds ago
    expect(parseTimer('00:00', now)).toMatchObject({ seconds: 9 * HOUR + 29 * 60 + 45, clock: '00:00', tomorrow: true });
  });

  test('never longer than a timer can run', () => {
    expect(parseTimer('14:30', new Date(2027, 0, 2, 14, 30, 0))).toMatchObject({ seconds: 24 * HOUR });
  });

  test('whole hours need a word', () => {
    expect(parseTimer('jam 16 rapat', now)).toMatchObject({ clock: '16:00', label: 'rapat' });
    expect(parseTimer('at 15:45', now)).toMatchObject({ clock: '15:45', label: '' });
    expect(parseTimer('4pm call', now)).toMatchObject({ clock: '16:00', label: 'call' });
    expect(parseTimer('4:30 PM', now)).toMatchObject({ clock: '16:30', label: '' });
    expect(parseTimer('12am', now)).toMatchObject({ clock: '00:00' });
    expect(parseTimer('12 pm', now)).toMatchObject({ clock: '12:00', tomorrow: true });
  });

  test('no such time', () => {
    for (const text of ['25:00', '16:60', '16:5', '13pm', '0am', 'jam', 'jam 24', '']) expect(parseTimer(text, now)).toBeNull();
  });
});

describe('how long a song is', () => {
  test('never has 60 seconds', () => expect([0, 65, 179.7, 239.99].map(formatTime)).toEqual(['0:00', '1:05', '2:59', '3:59']));
  test('has hours when it needs them', () => expect(formatTime(3700)).toBe('1:01:40'));
});
