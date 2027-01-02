import { describe, expect, test } from 'bun:test';
import { atMoment, elapsed, runsOut, tightest, warnings, type Limit } from '../src/shared/claudeUsage';

const HOUR = 3_600_000;
const resets = Date.UTC(2027, 0, 2, 0, 40);
const session = (used: number, more: Partial<Limit> = {}): Limit => ({ kind: 'session', model: null, used, resets, length: 5 * 3600, ...more });
const week = (used: number): Limit => ({ kind: 'week', model: null, used, resets: resets + 100 * HOUR, length: 7 * 86_400 });

describe('where a limit stands', () => {
  test('once it has started over, nothing is used', () => {
    expect(atMoment(session(60), resets - 1)).toMatchObject({ used: 60, resets });
    expect(atMoment(session(60), resets)).toMatchObject({ used: 0, resets: null });
  });

  test('how far its time has gone', () => {
    expect(elapsed(session(60), resets - 2 * HOUR)).toBeCloseTo(0.6);
    expect(elapsed(session(60), resets - 9 * HOUR)).toBe(0); // the clocks differ
    expect(elapsed(session(0, { resets: null }), resets)).toBeNull();
  });

  test('the fullest one counts', () => {
    expect(tightest([session(20), week(70)])).toMatchObject({ kind: 'week' });
    expect(tightest([session(70), week(70)])).toMatchObject({ kind: 'session' });
    expect(tightest([])).toBeNull();
  });
});

describe('when it runs out', () => {
  test('at this pace, before it starts over', () => {
    // 80% in the first 2.5 hours: 100% after 3 hours and 7.5 minutes.
    expect(runsOut(session(80), resets - 2.5 * HOUR)).toBe(resets - 5 * HOUR + 3.125 * HOUR);
  });

  test('not when there is enough, or just enough', () => {
    expect(runsOut(session(40), resets - 2.5 * HOUR)).toBeNull();
    expect(runsOut(session(51), resets - 2.5 * HOUR)).toBeNull(); // 6 minutes before the end
  });

  test('not when it is too early to tell, or already over', () => {
    expect(runsOut(session(9), resets - 4.8 * HOUR)).toBeNull();
    expect(runsOut(session(30), resets - 4.9 * HOUR)).toBeNull();
    expect(runsOut(session(100), resets - 2 * HOUR)).toBeNull();
  });
});

describe('warnings', () => {
  test('at 80 and at 95 percent, once each', () => {
    const first = warnings([session(79), week(10)], {});
    expect(first.now).toEqual([]);
    const second = warnings([session(82), week(10)], first.said);
    expect(second.now).toEqual([session(82)]);
    expect(warnings([session(90)], second.said).now).toEqual([]);
    const third = warnings([session(96)], second.said);
    expect(third.now).toEqual([session(96)]);
    expect(warnings([session(100)], third.said).now).toEqual([]);
  });

  test('again in the next session', () => {
    const { said } = warnings([session(96)], {});
    expect(warnings([session(85, { resets: resets + 5 * HOUR })], said).now).toHaveLength(1);
  });

  test('forgets the sessions that are over', () => {
    const { said } = warnings([session(96), week(81)], {});
    expect(Object.keys(said)).toHaveLength(2);
    expect(Object.keys(warnings([session(3, { resets: resets + 5 * HOUR }), week(81)], said).said)).toHaveLength(1);
  });

  test('a limit that has not begun has nothing to say', () => {
    expect(warnings([session(0, { resets: null })], {})).toEqual({ now: [], said: {} });
  });
});
