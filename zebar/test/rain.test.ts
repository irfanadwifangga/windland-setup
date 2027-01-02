import { expect, test } from 'bun:test';
import { isNews } from '../src/toast/rain';

const minute = 60_000;
const now = Date.parse('2027-01-02T14:00:00+07:00');
const rain = (from: number, until: number) => ({ id: 'a', event: 'Hujan Lebat', from: now + from * minute, until: now + until * minute, url: null });

test('each rain is news once', () => {
  const first = rain(20, 140);
  expect(isNews(first, 0, now)).toBe(true);
  expect(isNews(first, first.until, now)).toBe(false);
  expect(isNews(rain(30, 155), first.until, now)).toBe(false); // the same again, a bit longer
  expect(isNews(rain(60, 200), first.until, now)).toBe(true); // goes on for another hour
  expect(isNews(rain(600, 700), first.until, now)).toBe(true); // in the evening
});

test('rain that is over is no news', () => {
  expect(isNews(rain(-120, -1), 0, now)).toBe(false);
});
