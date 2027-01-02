import { describe, expect, test } from 'bun:test';
import { isOver, next, started, type ShareLine, type Sharing } from '../src/toast/sharing';
import { drawerPlace } from '../src/toast/place';

const ready: ShareLine = {
  ok: true,
  state: 'ready',
  files: [{ name: 'a.wav', size: 10, kind: 'audio' }, { name: 'b.jpg', size: 20, kind: 'image' }],
  addresses: [{ ip: '192.168.1.20', kind: 'wifi', url: 'http://192.168.1.20:50000/x' }],
};
const after = (sharing: Sharing, ...lines: ShareLine[]) => lines.reduce(next, sharing);
const states = ({ files }: Sharing) => files.map(file => file.state);

describe('sending to a phone', () => {
  const sending = after(started('send'), ready);

  test('starts with the files, all waiting, and the addresses', () => {
    expect(states(sending)).toEqual(['waiting', 'waiting']);
    expect(sending.addresses[0].kind).toBe('wifi');
    expect(sending.isOpen).toBe(false);
  });

  test('two files can be on their way at once', () => {
    const moving = after(sending, { ok: true, state: 'opened' }, { ok: true, state: 'moving', name: 'a.wav', done: 5, total: 10 }, { ok: true, state: 'moving', name: 'b.jpg', done: 2, total: 20 });
    expect(moving.isOpen).toBe(true);
    expect(moving.files.map(file => file.moved)).toEqual([5, 2]);
    expect(states(after(moving, { ok: true, state: 'done', name: 'b.jpg' }))).toEqual(['moving', 'done']);
  });

  test('a song that plays is not a file that has arrived, and one that has stays so', () => {
    const playing: ShareLine = { ok: true, state: 'playing', name: 'a.wav' };
    expect(states(after(sending, playing))).toEqual(['playing', 'waiting']);
    expect(states(after(sending, { ok: true, state: 'done', name: 'a.wav' }, playing))).toEqual(['done', 'waiting']);
  });

  test('only one song plays at a time', () => {
    const both = after(sending, { ok: true, state: 'playing', name: 'a.wav' }, { ok: true, state: 'playing', name: 'b.jpg' });
    expect(states(both)).toEqual(['waiting', 'playing']);
  });

  test('a picture does not say that the phone is there', () => {
    const shown = after(sending, { ok: true, state: 'picture', name: 'b.jpg', url: 'data:image/png;base64,AA' });
    expect(shown.files[1].picture).toBe('data:image/png;base64,AA');
    expect(shown.isOpen).toBe(false);
  });
});

describe('receiving from a phone', () => {
  const receiving = after(started('receive'), { ...ready, files: [] });

  test('files come in one after the other, with their id', () => {
    const received = after(receiving, { ok: true, state: 'done', name: 'one.jpg', id: '1' }, { ok: true, state: 'done', name: 'two.jpg', id: '2' });
    expect(received.files.map(file => file.id)).toEqual(['1', '2']);
  });

  test('one that got another name here is still the same file', () => {
    const received = after(receiving, { ok: true, state: 'moving', name: 'IMG.jpg', done: 3, total: 9 }, { ok: true, state: 'done', name: 'IMG (2).jpg', was: 'IMG.jpg', id: '1' });
    expect(received.files).toEqual([{ name: 'IMG (2).jpg', size: 9, kind: undefined, state: 'done', id: '1' }]);
  });

  test('one that stopped halfway can start again', () => {
    const failed = after(receiving, { ok: true, state: 'moving', name: 'big.mp4', done: 3, total: 9 }, { ok: true, state: 'failed', name: 'big.mp4' });
    expect(states(failed)).toEqual(['failed']);
    expect(states(after(failed, { ok: true, state: 'moving', name: 'big.mp4', done: 0, total: 9 }))).toEqual(['moving']);
  });
});

test('knows when it closes, and why it has', () => {
  const sending = after(started('send'), ready, { ok: true, state: 'clock', closes: 5000 });
  expect(sending.closes).toBe(5000);
  const ended = after(sending, { ok: true, state: 'closed', reason: 'idle' });
  expect(ended.ended).toBe('idle');
  expect(ended.closes).toBeNull();
  expect(after(sending, { ok: false, error: 'share-no-network' }).ended).toEqual({ error: 'share-no-network' });
});

test('says why it ended, unless the files have arrived', () => {
  const sending = after(started('send'), ready);
  const idle: ShareLine = { ok: true, state: 'closed', reason: 'idle' };
  expect(isOver(sending)).toBe(false);
  expect(isOver(after(sending, idle))).toBe(false);
  expect(isOver(after(sending, { ok: true, state: 'done', name: 'a.wav' }, idle))).toBe(true);
  expect(isOver(after(sending, { ok: true, state: 'done', name: 'a.wav' }, { ok: true, state: 'closed', reason: 'blocked' }))).toBe(false);
});

describe('where the toasts hang', () => {
  test('in the middle, also next to a panel that is far enough away', () => {
    expect(drawerPlace(400, null, 1920)).toEqual({ center: 960, isCovered: false });
    expect(drawerPlace(400, { left: 1532, right: 1912 }, 1920)).toEqual({ center: 960, isCovered: false });
  });

  test('they make way for a panel, with room for both curves', () => {
    expect(drawerPlace(400, { left: 1164, right: 1544 }, 1920)).toEqual({ center: 928, isCovered: false });
    expect(drawerPlace(680, { left: 1164, right: 1544 }, 1920)).toEqual({ center: 788, isCovered: false });
  });

  test('there is no room beside the dashboard', () => {
    expect(drawerPlace(680, { left: 580, right: 1340 }, 1920)).toEqual({ center: 960, isCovered: true });
    expect(drawerPlace(400, { left: 303, right: 1063 }, 1366)).toEqual({ center: 683, isCovered: true });
  });
});
