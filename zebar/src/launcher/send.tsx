import { useEffect, useMemo, useState } from 'react';
import { Files } from 'lucide-react';
import { fileIcon } from '../shared/fileKinds';
import { fileSize } from '../shared/fileSize';
import { runScript } from '../shared/scripts';
import { startShare } from '../shared/share';
import type { Translate } from '../shared/i18n';
import { ago, type DownloadEntry, type ExtraMode, type ExtraRow } from './extras';
import type { FileSearch } from './files';
import { mayHavePicture, type RowFile } from './pictures';

/**
 * "send ..." or "kirim ...": a file to your phone (see shared/share.ts). Without a word, what you
 * copied in Explorer and the newest downloads; with one, every file it fits.
 */
const SEND = /^\s*(?:send|kirim)\s([\s\S]*)$/i;
const MAX_DOWNLOADS = 8;
/** Next to the files that were found. */
const MAX_FITTING_DOWNLOADS = 3;

/** What to look for, or null when the query is something else. */
export const sendWords = (query: string) => query.match(SEND)?.[1].trim() ?? null;

/** `windland launcher copied` */
interface CopiedFile extends RowFile {
  size: number;
}

interface Offers {
  copied: CopiedFile[];
  downloads: DownloadEntry[];
}

export function useSend(words: string | null, found: FileSearch, { t, close }: { t: Translate; close: (refocus: boolean) => void }): ExtraMode | null {
  const [offers, setOffers] = useState<Offers | null>(null);

  // Asked for again each time: something else may have been copied or downloaded since.
  const isOpen = words !== null;
  useEffect(() => {
    if (!isOpen) return;
    let current = true;
    setOffers(null);
    const ask = <T,>(what: string) => runScript<{ files?: T[] }>('launcher', [what]).then(answer => answer.files ?? [], () => []);
    void Promise.all([ask<CopiedFile>('copied'), ask<DownloadEntry>('downloads')]).then(([copied, downloads]) => {
      if (current) setOffers({ copied, downloads });
    });
    return () => {
      current = false;
    };
  }, [isOpen]);

  return useMemo<ExtraMode | null>(() => {
    if (words === null) return null;
    const row = (key: string, title: string, subtitle: string, files: RowFile[], icon: ExtraRow['icon'], args: string[]): ExtraRow => ({
      kind: 'extra',
      key: `send:${key}`,
      title,
      keywords: '',
      icon,
      files,
      subtitle,
      action: t('launcher.send'),
      run: () => {
        close(true);
        startShare('send', ...args);
      },
    });

    const rows: ExtraRow[] = [];
    const { copied = [], downloads = [] } = offers ?? {};
    if (!words && copied.length > 0) {
      const title = copied.length === 1 ? copied[0].name : t('launcher.sendMore', { name: copied[0].name, n: copied.length - 1 });
      const total = copied.reduce((sum, file) => sum + file.size, 0);
      rows.push(row('copied', title, t('launcher.sendCopied', { size: fileSize(total) }), copied, <Files size={18} />, ['copied']));
    }
    const fitting = downloads
      .filter(file => file.kind !== 'folder' && file.name.toLowerCase().includes(words.toLowerCase()))
      .slice(0, words ? MAX_FITTING_DOWNLOADS : MAX_DOWNLOADS);
    for (const file of fitting) {
      const Icon = fileIcon(file.kind);
      rows.push(row(`dl:${file.id}`, file.name, t('launcher.sendDownload', { size: fileSize(file.size), ago: ago(file.modified, t) }), [file], <Icon size={18} />, ['download', file.id]));
    }
    // The file search finds downloads too: list them once.
    const listed = new Set(fitting.map(file => file.name));
    for (const file of found.mode?.rows ?? found.rows) {
      if (file.send && !listed.has(file.title)) rows.push({ ...file, key: `send:${file.key}`, action: t('launcher.send'), run: file.send, alt: undefined, send: undefined });
    }

    const isLoading = !offers || found.searching;
    const pictures = [
      ...(!words && copied.some(mayHavePicture) ? ['copied'] : []),
      ...(fitting.some(mayHavePicture) ? ['downloads'] : []),
      ...((found.mode ?? found).pictures ?? []),
    ];
    return {
      title: t('launcher.sendTitle'),
      rows,
      empty: isLoading ? t('launcher.loading') : words ? found.empty : t('launcher.sendHint'),
      hints: [],
      pictures,
    };
  }, [words, offers, found, t, close]);
}
