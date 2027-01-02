import { expect, test } from 'bun:test';
import { isNews, marks, stateName, stateTime, type ClaudeSession, type ClaudeState } from '../src/shared/sessions';

const NOW = Date.UTC(2027, 0, 2, 4);
const MINUTE = 60_000;

test('says what it waits for, when it knows', () => {
  expect(stateName({ state: 'waiting', why: 'permission prompt' })).toBe('sessions.permission');
  expect(stateName({ state: 'waiting', why: 'input needed' })).toBe('sessions.question');
  expect(stateName({ state: 'waiting', why: 'something new' })).toBe('sessions.waiting');
  expect(stateName({ state: 'waiting', why: null })).toBe('sessions.waiting');
  expect(stateName({ state: 'working', why: null })).toBe('sessions.working');
});

test('how long it has been like that', () => {
  expect(stateTime({ state: 'working', since: NOW - 72 * MINUTE - 20_000 }, NOW)).toBe('1h 12m');
  expect(stateTime({ state: 'waiting', since: NOW - 59_000 }, NOW)).toBe('');
  expect(stateTime({ state: 'done', since: NOW + MINUTE }, NOW)).toBe(''); // the clock was set back
  expect(stateTime({ state: 'working', since: null }, NOW)).toBe('');
  expect(stateTime({ state: 'ready', since: NOW - 9 * MINUTE }, NOW)).toBe('');
});

const session = (state: ClaudeState, since: number | null = NOW): ClaudeSession => ({ pid: 7, project: 'shop', name: null, state, why: null, since });

test('one that is done is news until you have seen it', () => {
  const seen = marks([session('done')]);
  expect(isNews(session('done'), [])).toBe(true);
  expect(isNews(session('done'), seen)).toBe(false);
  // Asked something else, it is back, and so is its next end.
  expect(isNews(session('working', NOW + MINUTE), seen)).toBe(true);
  expect(isNews(session('done', NOW + 2 * MINUTE), seen)).toBe(true);
});

test('one that works or waits stays, however often you look', () => {
  const busy = [session('working'), session('waiting')];
  expect(marks(busy)).toEqual([]);
  expect(busy.every(one => isNews(one, marks(busy)))).toBe(true);
});
