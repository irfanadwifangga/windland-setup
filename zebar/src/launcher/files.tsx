import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fileIcon } from '../shared/fileKinds';
import { fileSize } from '../shared/fileSize';
import { runScript } from '../shared/scripts';
import { startShare } from '../shared/share';
import type { Key, Translate } from '../shared/i18n';
import { type ExtraMode, type ExtraRow } from './extras';
import { toHex } from '../shared/hex';
import type { Filter } from './filters';
import { mayHavePicture } from './pictures';
import { match } from './search';

/**
 * Files and folders on every drive, from the index of Arke, the file manager
 * (`windland launcher files`, helper/src/files.rs):
 *   ".pdf report"  files with that extension (without a word: newest first)
 *   "/music"       folders
 *   "report"       both, listed under the launcher's other results
 */
const EXTENSION = /^\s*\.([^\s.\\/]*)(?:\s+([\s\S]*))?$/;
const FOLDER = /^\s*\/\s*([\s\S]*)$/;
/** A plain text shorter than this matches half the disk. */
const MIN_LETTERS = 3;
const MIN_FOLDER_LETTERS = 2;
const MAX_UNDER_RESULTS = 5;
/** Every search starts two short processes: wait for a pause in the typing. */
const DEBOUNCE_MS = 90;
/** The most zpack.json lets through. */
const MAX_HEX = 600;
/** When Arke cannot start, typing on must not try again on every key. */
const START_AGAIN_MS = 60_000;

interface FileEntry {
  id: string;
  name: string;
  where: string;
  kind: string;
  size: number | null;
}

interface FilesResult {
  ok: boolean;
  files?: FileEntry[];
  error?: string;
}

/** The last answer, and the text it is for: the helper needs both to open a file from it. */
interface Found {
  text: string;
  files: FileEntry[];
  error: string | null;
}

const NOTHING: Found = { text: '', files: [], error: null };

const PROBLEMS: Record<string, Key> = {
  'arke-missing': 'launcher.arkeMissing',
  'arke-too-old': 'launcher.arkeTooOld',
  'arke-not-ready': 'launcher.arkeNotReady',
};

interface Wanted {
  kind: 'extension' | 'folder' | 'any';
  extension: string;
  words: string;
}

function parse(query: string): Wanted {
  const extension = query.match(EXTENSION);
  if (extension) return { kind: 'extension', extension: extension[1].toLowerCase(), words: (extension[2] ?? '').trim() };
  const folder = query.match(FOLDER);
  if (folder) return { kind: 'folder', extension: '', words: folder[1].trim() };
  return { kind: 'any', extension: '', words: query.trim() };
}

function isReady({ kind, extension, words }: Wanted) {
  if (kind === 'extension') return extension.length > 0;
  return words.length >= (kind === 'folder' ? MIN_FOLDER_LETTERS : MIN_LETTERS);
}

/**
 * Whether a file from the last answer also belongs to a newer text. Those stay on screen until
 * the new answer is there, so the list does not blink on every key.
 */
function fits(file: FileEntry, { kind, extension, words }: Wanted) {
  if (kind === 'folder' && file.kind !== 'folder') return false;
  if (kind === 'extension' && !extension.split(/[;,]/).some(ext => ext && file.name.toLowerCase().endsWith(`.${ext}`))) return false;
  return match(file.name, words) !== null;
}

export interface FileSearch {
  /** ".pdf ..." and "/...": the launcher shows only this list. */
  mode: ExtraMode | null;
  /** The files to show under the other results of a plain text. */
  rows: ExtraRow[];
  /** The answer for what is typed now is still on its way. */
  searching: boolean;
  /** What to say when nothing at all was found. */
  empty: string;
  hints: ExtraMode['hints'];
  pictures: ExtraMode['pictures'];
}

interface Context {
  t: Translate;
  close: (refocus: boolean) => void;
  /**
   * The launcher's filter. "files": show all that were found, and say what to type. "tools":
   * ".pdf ..." and "/..." only, as a plain text looks for a tool there.
   */
  filter: Filter;
}

export function useFiles(query: string, enabled: boolean, { t, close, filter }: Context): FileSearch {
  const [found, setFound] = useState<Found>(NOTHING);
  const [starting, setStarting] = useState(false);
  // Goes up when Arke has started: search again for what is typed by then.
  const [round, setRound] = useState(0);
  const lastStart = useRef(0);

  const typed = query.trim();
  const wanted = useMemo(() => parse(typed), [typed]);
  const isAsked = enabled && !(filter === 'tools' && wanted.kind === 'any');
  const text = isAsked && isReady(wanted) && toHex(typed).length <= MAX_HEX ? typed : '';
  const onlyFiles = filter === 'files';
  const current = useRef(text);
  current.current = text;

  const startArke = useCallback(async () => {
    lastStart.current = Date.now();
    setStarting(true);
    try {
      await runScript('launcher', ['file', 'start']); // waits until it answers
    } catch {
      // the search below says what is wrong
    }
    setStarting(false);
    setFound(NOTHING);
    setRound(count => count + 1);
  }, []);

  useEffect(() => {
    if (!text) return;
    const id = window.setTimeout(async () => {
      // No answer at all is an error like any other: `searching` has to end.
      const result = await runScript<FilesResult>('launcher', ['files', toHex(text)]).catch((): FilesResult => ({ ok: false }));
      if (current.current !== text) return; // a newer text is being searched already
      setFound({ text, files: result.files ?? [], error: result.ok ? null : (result.error ?? '') });
      if (result.error === 'arke-not-ready' && Date.now() - lastStart.current > START_AGAIN_MS) void startArke();
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [text, round, startArke]);

  return useMemo<FileSearch>(() => {
    const answered = found.text === text;
    const files = !text ? [] : answered ? found.files : found.files.filter(file => fits(file, wanted));
    const rows = files.map<ExtraRow>(file => {
      const Icon = fileIcon(file.kind);
      const pick = (action: 'open' | 'show') => () => {
        close(false);
        void runScript('launcher', ['file', action, toHex(found.text), file.id]).catch(() => {});
      };
      return {
        kind: 'extra',
        key: `file:${file.id}`,
        title: file.name,
        hits: match(file.name, wanted.words)?.hits,
        keywords: '',
        icon: <Icon size={18} />,
        files: [file],
        subtitle: file.size === null ? file.where : t('launcher.kindFile', { where: file.where, size: fileSize(file.size) }),
        action: t('launcher.open'),
        run: pick('open'),
        alt: pick('show'),
        send:
          file.kind === 'folder'
            ? undefined
            : () => {
                close(true);
                startShare('send', 'file', toHex(found.text), file.id);
              },
      };
    });

    const empty = () => {
      if (!enabled) return t('launcher.empty'); // another list, like the clipboard history
      if (!text && onlyFiles && wanted.kind === 'any') return t('launcher.filesType');
      if (!text) return t(wanted.kind === 'any' ? 'launcher.empty' : wanted.kind === 'folder' ? 'launcher.foldersHint' : 'launcher.filesHint');
      if (starting) return t('launcher.arkeStarting');
      if (!answered) return t('launcher.loading');
      // Arke is optional: without it, speak up only to someone who is looking for a file.
      if (found.error === 'arke-missing' && wanted.kind === 'any' && !onlyFiles) return t('launcher.empty');
      if (found.error !== null) return found.error in PROBLEMS ? t(PROBLEMS[found.error]) : t('launcher.filesFailed', { reason: found.error });
      return t(wanted.kind === 'any' ? 'launcher.empty' : wanted.kind === 'folder' ? 'launcher.noFolders' : 'launcher.noFiles');
    };
    const title = () => {
      if (wanted.kind === 'folder') return t('launcher.folders');
      return wanted.extension && !wanted.words ? t('launcher.filesNewest', { ext: wanted.extension }) : t('launcher.files');
    };
    const hints = [{ keys: ['⇧', '↵'], label: t('launcher.showInFolder') }];
    // Of the last answer also while the next one is on its way, so the list keeps its width.
    const pictures = files.some(mayHavePicture) ? [`files ${toHex(found.text)}`] : undefined;
    return {
      mode: enabled && wanted.kind !== 'any' ? { title: title(), rows, empty: empty(), hints, pictures } : null,
      rows: wanted.kind === 'any' ? rows.slice(0, onlyFiles ? undefined : MAX_UNDER_RESULTS) : [],
      searching: text !== '' && !answered,
      empty: empty(),
      hints,
      pictures: onlyFiles ? pictures : undefined,
    };
  }, [text, enabled, wanted, found, starting, t, close, onlyFiles]);
}
