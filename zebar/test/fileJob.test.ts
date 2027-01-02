import { describe, expect, test } from 'bun:test';
import { onConvertLine, onDriveLine, startJob, type DriveLine } from '../src/toast/fileJob';

const mix = { name: 'mix.wav', size: 48_000_000, kind: 'audio' };
const drive = (...lines: DriveLine[]) => lines.reduce(onDriveLine, startJob(1, { kind: 'drive', files: ['copied'], account: 'any' }));
const done: DriveLine = { ok: true, state: 'done', id: 'a1', name: 'mix.wav', url: 'https://drive.google.com/file/d/x/view', copied: true, open: false };

describe('to Google Drive', () => {
  test('from the first line to the link', () => {
    expect(drive().now).toEqual({ step: 'copying', part: null });
    expect(drive({ ok: true, state: 'files', files: [mix] }, { ok: true, state: 'starting' })).toMatchObject({ about: [mix], now: { step: 'starting' } });
    expect(drive({ ok: true, state: 'copying', part: 0.4, account: 'me' }).now).toEqual({ step: 'copying', part: 0.4, account: 'me' });
    expect(drive({ ok: true, state: 'uploading', account: 'me' }).now).toEqual({ step: 'uploading', part: null, account: 'me' });
    expect(drive(done).now).toMatchObject({ step: 'sent', isCopied: true, isOpen: false });
  });

  test('others can open it after all', () => {
    expect(drive(done, { ok: true, state: 'open' }).now).toMatchObject({ step: 'sent', isOpen: true });
    expect(drive({ ok: true, state: 'open' }).now.step).toBe('copying'); // nothing to open yet
    expect(drive({ ok: true, state: 'picking' }).now.step).toBe('picking');
    expect(drive({ ok: true, state: 'picking' }, { ok: true, state: 'cancelled' }).isHidden).toBe(true);
  });

  test('a closed card comes back with the link, or with what went wrong', () => {
    const hidden = { ...drive({ ok: true, state: 'uploading', account: 'me' }), isHidden: true };
    expect(onDriveLine(hidden, done).isHidden).toBe(false);
    expect(onDriveLine(hidden, { ok: false, error: 'full' })).toMatchObject({ isHidden: false, now: { step: 'error', error: 'full' } });
  });
});

test('another format', () => {
  const job = startJob(2, { kind: 'convert', files: ['copied'] });
  expect(job.now).toEqual({ step: 'formats', formats: [] });
  expect(onConvertLine(job, { ok: true, state: 'converting', part: 0.5 }).now).toEqual({ step: 'converting', part: 0.5 });
  const made = [{ id: 'b2', path: 'D:\\mix.mp3', name: 'mix.mp3', size: 9_000_000, kind: 'audio' }];
  expect(onConvertLine(job, { ok: true, state: 'done', files: made, before: 48, after: 9 }).now).toEqual({ step: 'made', made, before: 48, after: 9 });
});
