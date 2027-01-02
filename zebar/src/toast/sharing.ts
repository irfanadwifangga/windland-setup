/** What the sharing card shows, worked out from the lines of `windland share` (helper/src/share.rs). */

export interface SharedFile {
  name: string;
  size: number;
  /** What sort of file it is (shared/fileKinds.ts). */
  kind?: string;
  state: 'waiting' | 'moving' | 'playing' | 'done' | 'failed';
  /** Bytes that have gone over, while it moves. */
  moved?: number;
  /** Its id in Downloads, once it has come in. */
  id?: string;
  /** What it looks like, as a data: address. */
  picture?: string;
}

export interface ShareAddress {
  ip: string;
  kind: 'hotspot' | 'wifi' | 'ethernet';
  url: string;
}

export type ShareLine =
  | { ok: false; error: string }
  | { ok: true; state: 'ready'; files: { name: string; size: number; kind?: string }[]; addresses: ShareAddress[] }
  | { ok: true; state: 'opened' }
  | { ok: true; state: 'playing' | 'failed'; name: string }
  | { ok: true; state: 'moving'; name: string; done: number; total: number; kind?: string }
  | { ok: true; state: 'done'; name: string; was?: string; id?: string; kind?: string }
  | { ok: true; state: 'picture'; name: string; url: string }
  | { ok: true; state: 'clock'; closes: number | null }
  | { ok: true; state: 'closed'; reason: 'stopped' | 'idle' | 'blocked' };

export interface Sharing {
  direction: 'send' | 'receive';
  /** To send, or what has come in so far (the newest last). */
  files: SharedFile[];
  /** One for each network that a phone may be on, the likeliest first. */
  addresses: ShareAddress[];
  /** A phone has the page open. */
  isOpen: boolean;
  /** When it closes by itself (Unix ms); null while files move. */
  closes: number | null;
  ended: 'stopped' | 'idle' | 'blocked' | { error: string } | null;
}

/** It has ended and there is nothing left to say: you closed it, or the files have arrived and nobody came for more. */
export const isOver = ({ ended, files }: Sharing) => ended === 'stopped' || (ended === 'idle' && files.some(file => file.state === 'done'));

export function started(direction: Sharing['direction']): Sharing {
  return { direction, files: [], addresses: [], isOpen: false, closes: null, ended: null };
}

/** The phone is busy with the file `name`, which is new when it is one that comes in. */
function touch(sharing: Sharing, name: string, change: Partial<SharedFile>): Sharing {
  const isKnown = sharing.files.some(file => file.name === name);
  const files = isKnown ? sharing.files : [...sharing.files, { name, size: 0, state: 'waiting' as const }];
  return { ...sharing, isOpen: true, files: files.map(file => (file.name === name ? { ...file, ...change } : file)) };
}

export function next(sharing: Sharing, line: ShareLine): Sharing {
  if (!line.ok) return { ...sharing, closes: null, ended: { error: line.error } };
  switch (line.state) {
    case 'ready':
      return { ...sharing, files: line.files.map(file => ({ ...file, state: 'waiting' })), addresses: line.addresses };
    case 'opened':
      return { ...sharing, isOpen: true };
    case 'moving':
      return touch(sharing, line.name, { state: 'moving', moved: line.done, size: line.total, ...(line.kind && { kind: line.kind }) });
    case 'playing': {
      const files = sharing.files.map(file => (file.state === 'playing' ? { ...file, state: 'waiting' as const } : file));
      const isHere = files.some(file => file.name === line.name && file.state === 'done');
      return isHere ? { ...sharing, files } : touch({ ...sharing, files }, line.name, { state: 'playing' });
    }
    case 'failed':
      return touch(sharing, line.name, { state: 'failed' });
    case 'done': {
      const arrived = touch(sharing, line.was ?? line.name, { name: line.name, state: 'done' });
      return {
        ...arrived,
        files: arrived.files.map(file => {
          if (file.name !== line.name) return file;
          const { moved: _, ...rest } = file;
          return { ...rest, id: line.id, kind: line.kind ?? file.kind };
        }),
      };
    }
    case 'picture':
      return { ...sharing, files: sharing.files.map(file => (file.name === line.name ? { ...file, picture: line.url } : file)) };
    case 'clock':
      return { ...sharing, closes: line.closes };
    case 'closed':
      return { ...sharing, closes: null, ended: line.reason };
  }
}
