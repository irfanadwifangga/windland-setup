import type { Drive, FileAbout, Files, FileTask } from '../shared/files';

/** What a file card shows, worked out from the lines of `windland drive`, `put` and `convert`. */

export type DriveLine =
  | { ok: false; error: string }
  | { ok: true; state: 'files'; files: FileAbout[] }
  | { ok: true; state: 'starting' | 'picking' | 'cancelled' | 'putting' | 'open' }
  | { ok: true; state: 'choose'; drives: Drive[] }
  | { ok: true; state: 'copying'; part: number; account: string }
  | { ok: true; state: 'uploading'; account: string }
  | { ok: true; state: 'done'; id: string; name: string; url: string; copied: boolean; open: boolean | null; moved?: boolean }
  | { ok: true; state: 'put'; id: string; folder: string; moved: boolean };

/** A file that Filee made. */
export interface Made extends FileAbout {
  id: string;
  path: string;
}

export interface Format {
  /** Filee's name for it ("to-mp3"). */
  id: string;
  name: string;
}

export type ConvertLine =
  | { ok: false; error: string }
  | { ok: true; state: 'converting'; part: number }
  | { ok: true; state: 'done'; files: Made[]; before: number; after: number };

type Step =
  | { step: 'starting' | 'picking' | 'putting' }
  | { step: 'choose'; drives: Drive[] }
  /** `part`: from 0 to 1; null when nobody can tell. */
  | { step: 'copying' | 'uploading' | 'converting'; part: number | null; account?: string }
  | { step: 'sent'; id: string; name: string; url: string; isCopied: boolean; isOpen: boolean | null; isMoved: boolean }
  | { step: 'put'; id: string; folder: string; isMoved: boolean }
  | { step: 'formats'; formats: Format[] }
  | { step: 'made'; made: Made[]; before: number; after: number }
  | { step: 'error'; error: string };

export interface FileJob {
  key: number;
  kind: FileTask['kind'];
  /** What it is about, for the helper. */
  files: Files;
  about: FileAbout[];
  now: Step;
  /** Closed while it still uploads (it comes back with the link), or no folder was chosen for it. */
  isHidden: boolean;
}

export const startJob = (key: number, task: FileTask): FileJob => ({
  key,
  kind: task.kind,
  files: task.files,
  about: [],
  now: task.kind === 'drive' ? { step: 'copying', part: null } : task.kind === 'put' ? { step: 'picking' } : { step: 'formats', formats: [] },
  isHidden: false,
});

export function onDriveLine(job: FileJob, line: DriveLine): FileJob {
  if (!line.ok) return { ...job, now: { step: 'error', error: line.error }, isHidden: false };
  switch (line.state) {
    case 'files':
      return { ...job, about: line.files };
    case 'starting':
    case 'picking':
    case 'putting':
      return { ...job, now: { step: line.state } };
    case 'cancelled':
      return { ...job, isHidden: true };
    case 'choose':
      return { ...job, now: { step: 'choose', drives: line.drives } };
    case 'copying':
      return { ...job, now: { step: 'copying', part: line.part, account: line.account } };
    case 'uploading':
      return { ...job, now: { step: 'uploading', part: null, account: line.account } };
    case 'done':
      return { ...job, now: { step: 'sent', id: line.id, name: line.name, url: line.url, isCopied: line.copied, isOpen: line.open, isMoved: line.moved === true }, isHidden: false };
    case 'put':
      return { ...job, now: { step: 'put', id: line.id, folder: line.folder, isMoved: line.moved } };
    case 'open':
      return job.now.step === 'sent' ? { ...job, now: { ...job.now, isOpen: true } } : job;
  }
}

export function onConvertLine(job: FileJob, line: ConvertLine): FileJob {
  if (!line.ok) return { ...job, now: { step: 'error', error: line.error } };
  if (line.state === 'converting') return { ...job, now: { step: 'converting', part: line.part } };
  return { ...job, now: { step: 'made', made: line.files, before: line.before, after: line.after } };
}
