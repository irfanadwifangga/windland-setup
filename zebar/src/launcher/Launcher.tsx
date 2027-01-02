import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AudioLines, Check, CornerDownLeft, FolderGit2, KeyRound, Pin, PinOff, Search, Smartphone, StickyNote, Trash2, TriangleAlert, Type, type LucideIcon } from 'lucide-react';
import * as zebar from 'zebar';
import type { Window } from 'glazewm';
import { useProviders } from '../shared/useProviders';
import { appIcon, windowsIn } from '../shared/apps';
import { runScript } from '../shared/scripts';
import { useLang, type Key } from '../shared/i18n';
import { keyNames, loadKeys, type KeyItem } from '../shared/keys';
import { roll, snappy } from '../shared/motion';
import { GOOD_FIT, highlight, rank, type Ranked } from './search';
import { AppIcon } from '../shared/exeIcons';
import { SwapLine } from '../shared/Swap';
import { useAnswers } from './answers';
import { COMMANDS, examples, queryOf, type Command } from './commands';
import { useConfirm } from './confirm';
import { Filters, nextFilter, type Filter } from './filters';
import { ago, useExtraModes, type ExtraRow } from './extras';
import { useFiles } from './files';
import { Look } from './Look';
import { isPicture, usePictures, type Pictures } from './pictures';
import { useQr } from './qr';
import { sendWords, useSend } from './send';
import { onBlur, placeLauncher, takeFocus } from './launcherWindow';

/** GlazeWM binding mode that Alt+Space turns on; the launcher turns it off at once. */
const MODE = 'launcher';
const MAX_RESULTS = 9;
/** With a filter on: everything of that kind, within reason. */
const MAX_FILTERED = 50;
const MAX_RECENT = 6;
const MAX_WINDOWS = 5;
const MAX_PROJECTS = 4;

const providers = zebar.createProviderGroup({ glazewm: { type: 'glazewm' } });

interface AppEntry {
  id: string;
  name: string;
  icon: string | null;
}

interface AppsResult {
  ok: boolean;
  apps?: AppEntry[];
  usage?: Record<string, number>;
}

interface ProjectEntry {
  id: string;
  kind: 'flp' | 'repo';
  name: string;
  where: string;
  modified: number;
  editor: string;
}

interface RecentResult {
  ok: boolean;
  projects?: ProjectEntry[];
}

const EDITORS: Record<string, string> = { zed: 'Zed', code: 'VS Code' };

/** A clipboard history item: only a preview; a secret's text stays in the helper. */
interface ClipEntry {
  id: string;
  preview: string;
  secret: boolean;
  at: number;
  /** Kept until it is unpinned; the helper sends these first. */
  pinned?: boolean;
}

interface ClipsResult {
  ok: boolean;
  clips?: ClipEntry[];
}

/** Pinned ones not counted. */
const MAX_CLIPS = 30;
/** Why the helper did not pin a text. */
const PIN_PROBLEMS: Record<string, Key> = {
  'clip-secret': 'launcher.pinSecret',
  'clip-pins-full': 'launcher.pinFull',
  'clip-gone': 'launcher.pinGone',
};

/** A process listening on a TCP port (`windland launcher ports`). */
interface PortEntry {
  port: number;
  pid: number;
  process: string;
  address: string;
}

interface PortsResult {
  ok: boolean;
  ports?: PortEntry[];
}

interface KillResult {
  ok: boolean;
  process?: string;
  error?: string;
}

/** A quick note (`windland launcher notes`). */
interface NoteEntry {
  id: string;
  text: string;
  at: number;
}

interface NotesResult {
  ok: boolean;
  notes?: NoteEntry[];
}

/** "note ..." or "catat ...": a new note, and the saved ones that match. "note" alone still finds Notepad. */
const NOTE_QUERY = /^\s*(?:note|catat)\s([\s\S]*)$/i;
/** The helper takes the text as hex, at most 4000 bytes (see zpack.json). */
const MAX_NOTE_BYTES = 4000;
const toHex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');

/** "port", "port 30", ":3000": the launcher lists ports, filtered by the digits typed. */
const PORT_QUERY = /^\s*(?:port|:)\s*(\d{0,5})\s*$/i;

type Item =
  | { kind: 'app'; key: string; title: string; keywords?: string; app: AppEntry }
  | { kind: 'project'; key: string; title: string; keywords: string; project: ProjectEntry }
  | { kind: 'clip'; key: string; title: string; keywords: string; clip: ClipEntry }
  | { kind: 'port'; key: string; title: string; keywords: string; entry: PortEntry }
  | { kind: 'note-new'; key: string; title: string; keywords: string }
  | { kind: 'note'; key: string; title: string; keywords: string; note: NoteEntry }
  | ExtraRow
  | { kind: 'window'; key: string; title: string; keywords: string; window: Window; workspace: string; icon: string | null }
  | { kind: 'command'; key: string; title: string; keywords: string; risky?: boolean; command: Command };

/** The filters that list one kind of thing. */
const FILTER_KINDS: Partial<Record<Filter, Item['kind']>> = { apps: 'app', files: 'project', windows: 'window', tools: 'command' };
const PLACEHOLDERS: Record<Filter, Key> = {
  all: 'launcher.placeholder',
  apps: 'launcher.appsPlaceholder',
  files: 'launcher.filesPlaceholder',
  windows: 'launcher.windowsPlaceholder',
  clips: 'launcher.clipsPlaceholder',
  tools: 'launcher.toolsPlaceholder',
};

/** The key held down with Enter. */
type How = 'plain' | 'shift' | 'ctrl';

/** Usage keys only allow a few characters (see `windland launcher used`). */
const usageName = (text: string) => text.replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 80) || 'x';
const loose = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
/** No row at all, or one that is only similar to the text (see GOOD_FIT). */
const onlySimilar = (row: Ranked<Item> | undefined) => !row || (row.fit !== undefined && row.fit < GOOD_FIT);
const unranked = (item: Item): Ranked<Item> => ({ item, score: 0, hits: [] });

export function Launcher() {
  const { t, lang, locale } = useLang();
  const output = useProviders(providers);
  const glazewm = output.glazewm;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const [apps, setApps] = useState<AppEntry[]>([]);
  const [usage, setUsage] = useState<Record<string, number>>({});
  const [projects, setProjects] = useState<ProjectEntry[]>([]);
  const [clips, setClips] = useState<ClipEntry[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [ports, setPorts] = useState<PortEntry[]>([]);
  // One line about the last kill (done, or why not).
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);
  // Words that open a list of their own ("timer", "port 3000") work here only: in "Apps" they are a name.
  const takesWords = filter === 'all' || filter === 'tools';
  const portQuery = query.match(PORT_QUERY);
  const portMode = takesWords && portQuery !== null;
  const [notes, setNotes] = useState<NoteEntry[]>([]);
  const noteQuery = portMode ? null : query.match(NOTE_QUERY);
  const noteMode = takesWords && noteQuery !== null;
  const noteText = noteQuery?.[1].trim() ?? '';
  const notify = useCallback((text: string, ok: boolean) => setNotice({ text, ok }), []);
  const isConfirmed = useConfirm();
  const inputRef = useRef<HTMLInputElement>(null);
  /** How much of the next text in the search box to select, from its start. */
  const select = useRef(0);
  useLayoutEffect(() => {
    if (select.current > 0) inputRef.current?.setSelectionRange(0, select.current);
    select.current = 0;
  }, [query]);
  const listRef = useRef<HTMLDivElement>(null);
  // The window that had the focus before Alt+Space: it gets it back on Esc.
  const previous = useRef<string | null>(null);
  const openRef = useRef(false);

  const loadApps = useCallback(async () => {
    try {
      const result = await runScript<AppsResult>('launcher', ['apps']);
      if (result.ok) {
        setApps(result.apps ?? []);
        setUsage(result.usage ?? {});
      }
    } catch {
      // keep the last list
    }
  }, []);

  const loadClips = useCallback(async () => {
    try {
      const result = await runScript<ClipsResult>('launcher', ['clips']);
      if (result.ok) setClips(result.clips ?? []);
    } catch {
      // keep the last list
    }
  }, []);

  const loadPorts = useCallback(async () => {
    try {
      const result = await runScript<PortsResult>('launcher', ['ports']);
      if (result.ok) setPorts(result.ports ?? []);
    } catch {
      // keep the last list
    }
  }, []);

  useEffect(() => {
    if (filter === 'clips') void loadClips();
  }, [filter, loadClips]);

  // Fresh list each time the launcher switches to ports.
  useEffect(() => {
    if (portMode) void loadPorts();
  }, [portMode, loadPorts]);

  const loadNotes = useCallback(async () => {
    try {
      const result = await runScript<NotesResult>('launcher', ['notes']);
      if (result.ok) setNotes(result.notes ?? []);
    } catch {
      // keep the last list
    }
  }, []);

  useEffect(() => {
    if (noteMode) void loadNotes();
  }, [noteMode, loadNotes]);

  const loadProjects = useCallback(async () => {
    try {
      const result = await runScript<RecentResult>('launcher', ['recent']);
      if (result.ok) setProjects(result.projects ?? []);
    } catch {
      // keep the last list
    }
  }, []);

  // For the shortcuts next to the commands. A change to the config restarts the launcher anyway.
  const [bindings, setBindings] = useState<KeyItem[]>([]);

  useEffect(() => {
    void placeLauncher(false);
    void loadApps();
    void loadProjects();
    void loadKeys().then(result => result.ok && setBindings(result.sections.flatMap(section => section.items)));
  }, [loadApps, loadProjects]);

  const runGlaze = useCallback(
    (command: string) => {
      void glazewm?.runCommand(command).catch(() => {});
    },
    [glazewm],
  );

  const close = useCallback(
    (refocus: boolean) => {
      if (!openRef.current) return;
      openRef.current = false;
      setOpen(false);
      setQuery('');
      setSelected(0);
      setFilter('all');
      setNotice(null);
      if (refocus && previous.current) runGlaze(`focus --container-id ${previous.current}`);
      // Let the card fade out before the window leaves the screen.
      window.setTimeout(() => {
        if (!openRef.current) void placeLauncher(false);
      }, 140);
    },
    [runGlaze],
  );

  const isFree = takesWords && !portMode && !noteMode;
  const toSend = isFree ? sendWords(query) : null;
  const lists = useExtraModes(query, isFree && toSend === null, { t, locale, close, setQuery, notify });
  const qr = useQr(query, isFree && toSend === null && !lists, { t, close });
  const answers = useAnswers(query, isFree && toSend === null && !lists && !qr, { t, locale, close });
  const files = useFiles(toSend ?? query, filter === 'files' || (isFree && !lists && !qr && !answers.mode), { t, close, filter: toSend === null ? filter : 'files' });
  const send = useSend(toSend, files, { t, close });
  const extra = send ?? lists ?? qr ?? answers.mode ?? files.mode;
  const wantedPictures = extra ? extra.pictures : files.pictures;
  const pictures = usePictures(wantedPictures ?? [], open);

  const show = useCallback(async () => {
    const focused = glazewm?.focusedContainer;
    previous.current = focused && focused.type === 'window' ? focused.id : null;
    openRef.current = true;
    setOpen(true);
    await placeLauncher(true);
    await takeFocus();
    inputRef.current?.focus();
    void loadApps(); // new apps, fresh usage
    void loadProjects(); // a project saved since the last time
  }, [glazewm, loadApps, loadProjects]);

  // Alt+Space turns on the "launcher" binding mode: toggle, then turn the mode off again.
  const modeOn = !!glazewm?.bindingModes.some(mode => mode.name === MODE);
  useEffect(() => {
    if (!modeOn) return;
    runGlaze(`wm-disable-binding-mode --name ${MODE}`);
    if (openRef.current) close(true);
    else void show();
  }, [modeOn]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => onBlur(() => close(false)), [close]);

  // What can be searched: commands, open windows, apps.
  const windows = useMemo(() => {
    const list: { window: Window; workspace: string }[] = [];
    for (const workspace of glazewm?.allWorkspaces ?? []) {
      for (const window of windowsIn(workspace)) list.push({ window, workspace: workspace.displayName ?? workspace.name });
    }
    return list;
  }, [glazewm?.allWorkspaces]);

  const items = useMemo<Item[]>(() => {
    if (portMode) {
      const digits = portQuery?.[1] ?? '';
      return ports
        .filter(entry => String(entry.port).startsWith(digits))
        .map<Item>(entry => ({
          kind: 'port',
          key: `port:${entry.port}:${entry.pid}`,
          title: `:${entry.port}  ${entry.process}`,
          keywords: '',
          entry,
        }));
    }
    if (extra) return extra.rows;
    if (noteMode) {
      const find = noteText.toLowerCase();
      const saved = notes
        .filter(note => !find || note.text.toLowerCase().includes(find))
        .map<Item>(note => ({ kind: 'note', key: `note:${note.id}`, title: note.text, keywords: '', note }));
      return noteText ? [{ kind: 'note-new', key: 'note-new', title: noteText, keywords: '' }, ...saved] : saved;
    }
    if (filter === 'clips') {
      return clips.map<Item>(clip => ({
        kind: 'clip',
        key: `clip:${clip.id}`,
        title: clip.preview,
        keywords: clip.secret ? 'secret password key token rahasia' : '',
        clip,
      }));
    }
    const iconFor = (process: string) => apps.find(app => loose(app.name).startsWith(loose(process)) && loose(process).length > 2)?.icon ?? null;
    const everything = [
      ...COMMANDS.map<Item>(command => ({ kind: 'command', key: `cmd:${command.id}`, title: t(command.label), keywords: `windland ${command.words}`, risky: command.risky, command })),
      ...windows.map<Item>(({ window, workspace }) => ({
        kind: 'window',
        key: `win:${usageName(window.processName ?? '')}`,
        title: window.title || window.processName || '?',
        keywords: `${window.processName ?? ''} ${workspace}`,
        window,
        workspace,
        icon: iconFor(window.processName ?? ''),
      })),
      ...projects.map<Item>(project => ({
        kind: 'project',
        key: `proj:${project.id}`,
        title: project.name,
        keywords: `${project.where} ${project.kind === 'flp' ? 'fl studio flp project lagu song mix' : `repo git code project ${project.editor}`}`,
        project,
      })),
      ...apps.map<Item>(app => ({ kind: 'app', key: `app:${app.id}`, title: app.name, app })),
    ];
    const kind = FILTER_KINDS[filter];
    return kind ? everything.filter(item => item.kind === kind) : everything;
  }, [apps, projects, windows, clips, filter, portMode, portQuery?.[1], ports, noteMode, noteText, notes, extra, t]);

  // What the list shows, by heading.
  const sections = useMemo<{ title: string | null; rows: Ranked<Item>[] }[]>(() => {
    if (portMode) return [{ title: t('launcher.ports'), rows: items.map(unranked) }];
    if (extra) return [{ title: extra.title, rows: extra.rows.map(item => ({ ...unranked(item), hits: item.hits ?? [] })) }];
    if (noteMode) return [{ title: t('launcher.notes'), rows: items.map(unranked) }];
    const filled = (list: { title: string | null; rows: Ranked<Item>[] }[]) => list.filter(section => section.rows.length > 0);

    if (query.trim()) {
      if (filter === 'clips') return [{ title: t('launcher.clips'), rows: rank(items, query, {}, MAX_CLIPS) }];
      const best = rank(items, query, usage, filter === 'all' ? MAX_RESULTS : MAX_FILTERED);
      // A recent project is a file or folder too (same id): list it once.
      const listed = new Set(best.map(row => row.item.key.replace(/^proj:/, 'file:')));
      const found = files.rows.filter(row => !listed.has(row.key)).map(item => ({ ...unranked(item), hits: item.hits ?? [] }));
      const answered = answers.rows.map(unranked);
      if (found.length === 0 && answered.length === 0) return [{ title: null, rows: best }];
      // Files have the words in their name, so what is only similar goes below them.
      const good = best.filter(row => (row.fit ?? 0) >= GOOD_FIT);
      const others = answered.length > 0 ? t('launcher.otherResults') : null;
      return filled([
        { title: answers.title, rows: answered },
        { title: filter === 'files' ? t('launcher.projects') : others, rows: good },
        { title: t('launcher.files'), rows: found },
        { title: t('launcher.similar'), rows: best.filter(row => !good.includes(row)) },
      ]);
    }

    // Nothing typed: what was used most lately, the newest projects, then the open windows.
    // With a filter on, everything of that kind.
    const used = items
      .filter(item => item.kind !== 'window' && item.kind !== 'project' && !(item.kind === 'command' && item.risky) && (usage[item.key] ?? 0) > 0)
      .sort((a, b) => (usage[b.key] ?? 0) - (usage[a.key] ?? 0))
      .slice(0, MAX_RECENT);
    const only = (kind: Item['kind']) => items.filter(item => item.kind === kind);
    switch (filter) {
      case 'apps':
        return filled([
          { title: t('launcher.recent'), rows: used.map(unranked) },
          { title: t('launcher.allApps'), rows: items.filter(item => !used.includes(item)).sort((a, b) => a.title.localeCompare(b.title)).map(unranked) },
        ]);
      case 'files':
        return filled([{ title: t('launcher.projects'), rows: items.map(unranked) }]);
      case 'windows':
        return filled([{ title: t('launcher.windows'), rows: items.map(unranked) }]);
      case 'tools': {
        const isTyped = (item: Item) => item.kind === 'command' && item.command.says !== undefined;
        return [
          { title: t('launcher.toolsTyped'), rows: items.filter(isTyped).map(unranked) },
          { title: t('launcher.toolsOther'), rows: items.filter(item => !isTyped(item)).map(unranked) },
        ];
      }
      case 'clips': {
        const isPinned = (item: Item) => item.kind === 'clip' && item.clip.pinned === true;
        return filled([
          { title: t('launcher.pinned'), rows: items.filter(isPinned).map(unranked) },
          { title: t('launcher.clips'), rows: items.filter(item => !isPinned(item)).slice(0, MAX_CLIPS).map(unranked) },
        ]);
      }
      case 'all':
        return filled([
          { title: t('launcher.recent'), rows: used.map(unranked) },
          // The helper sends them newest first: last save or last commit.
          { title: t('launcher.projects'), rows: only('project').slice(0, MAX_PROJECTS).map(unranked) },
          { title: t('launcher.windows'), rows: only('window').slice(0, MAX_WINDOWS).map(unranked) },
        ]);
    }
  }, [items, query, usage, filter, portMode, noteMode, extra, answers, files.rows, t]);

  const rows = useMemo(() => sections.flatMap(section => section.rows), [sections]);

  // A text that was just pinned moves to another place: the selection goes with it.
  const follow = useRef<string | null>(null);
  useEffect(() => {
    const index = rows.findIndex(row => row.item.key === follow.current);
    follow.current = null;
    if (index !== -1) setSelected(index);
  }, [clips]); // eslint-disable-line react-hooks/exhaustive-deps

  // Enter that came before the files did (see onKeyDown). Typing on or closing drops it.
  const early = useRef<{ how: How } | null>(null);
  useEffect(() => {
    setSelected(0);
    early.current = null;
  }, [query, filter]);
  useEffect(() => {
    if (!early.current || files.searching) return;
    const { how } = early.current;
    early.current = null;
    if (!onlySimilar(rows[0])) enter(rows[0], how);
  }, [files.searching, rows]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // All the way up for the first row: its heading is above it.
    if (selected === 0) listRef.current?.scrollTo({ top: 0 });
    else listRef.current?.querySelector<HTMLElement>(`[data-index="${selected}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selected, query, filter, notice]); // a notice makes the list shorter

  function pick(item: Item) {
    switch (item.kind) {
      case 'app':
        close(false);
        void runScript('launcher', ['run', item.app.id]).catch(() => {});
        break;
      case 'port': {
        const { pid, port, process } = item.entry;
        void runScript<KillResult>('launcher', ['kill', String(pid), String(port)])
          .then(result => {
            setNotice(
              result.ok
                ? { text: t('launcher.killed', { process: result.process ?? process, port }), ok: true }
                : { text: t('launcher.killFailed', { process, reason: result.error ?? '' }), ok: false },
            );
            void loadPorts();
          })
          .catch(() => setNotice({ text: t('launcher.killFailed', { process, reason: '' }), ok: false }));
        break;
      }
      case 'note-new': {
        const bytes = new TextEncoder().encode(item.title);
        if (bytes.length > MAX_NOTE_BYTES) {
          setNotice({ text: t('launcher.noteTooLong'), ok: false });
          break;
        }
        void runScript<NotesResult>('launcher', ['note', 'add', toHex(bytes)])
          .then(() => {
            setQuery('note ');
            setNotice({ text: t('launcher.noteSaved'), ok: true });
            void loadNotes();
          })
          .catch(() => {});
        break;
      }
      case 'extra':
        item.run();
        break;
      case 'note':
        close(true);
        // Only on the clipboard, like the clipboard history.
        void runScript('launcher', ['note', 'copy', item.note.id]).catch(() => {});
        break;
      case 'clip': {
        const id = item.clip.id;
        close(true);
        // Only back on the clipboard: paste it yourself where you want it.
        void runScript('launcher', ['copy', id]).catch(() => {});
        break;
      }
      case 'project':
        close(false);
        void runScript('launcher', ['open', item.project.id]).catch(() => {});
        break;
      case 'window':
        close(false);
        runGlaze(`focus --container-id ${item.window.id}`);
        void runScript('launcher', ['used', item.key]).catch(() => {});
        break;
      case 'command': {
        const { command } = item;
        if (command.confirm && !isConfirmed(item.key)) {
          setNotice({ text: t(command.confirm), ok: false });
          break;
        }
        void runScript('launcher', ['used', item.key]).catch(() => {});
        const [example = ''] = examples(command, lang);
        const query = queryOf(command, lang);
        if (command.fill) {
          setQuery(example);
          // Selected, to type your own over it: all of it, or only the number.
          select.current = command.fill === 'all' ? example.length : (example.match(/^[\d.,]+/)?.[0].length ?? 0);
        } else if (query) {
          setQuery(query);
        } else if (command.filter) {
          setQuery('');
          setFilter(command.filter);
        } else {
          close(true);
          // After GlazeWM has given the focus back: zoom and retile act on the focused window.
          window.setTimeout(() => command.run?.(runGlaze), 120);
        }
        break;
      }
    }
  }

  function deleteNote(note: NoteEntry) {
    void runScript('launcher', ['note', 'del', note.id])
      .then(() => {
        setNotice({ text: t('launcher.noteDeleted'), ok: true });
        void loadNotes();
      })
      .catch(() => {});
  }

  function togglePin(clip: ClipEntry) {
    void runScript<{ ok: boolean; error?: string }>('launcher', ['clip', clip.pinned ? 'unpin' : 'pin', clip.id])
      .then(result => {
        if (result.ok) follow.current = `clip:${clip.id}`;
        setNotice(result.ok ? null : { text: t(PIN_PROBLEMS[result.error ?? ''] ?? 'launcher.pinGone'), ok: false });
        void loadClips();
      })
      .catch(() => {});
  }

  /** Enter on a row; with shift or ctrl its other actions, when it has them. */
  function enter(row: Ranked<Item> | undefined, how: How) {
    if (!row) return;
    const { item } = row;
    if (item.kind === 'extra') ({ plain: item.run, shift: item.alt ?? item.run, ctrl: item.send ?? item.run })[how]();
    else if (how === 'shift' && item.kind === 'clip') togglePin(item.clip);
    else pick(item);
  }

  /** The small button on the selected row. */
  function rowButton(item: Item): RowButton | undefined {
    if (item.kind === 'note') return { icon: Trash2, label: t('launcher.deleteNote'), isDelete: true, run: () => deleteNote(item.note) };
    if (item.kind === 'extra' && item.remove) return { icon: Trash2, label: t('launcher.deleteNote'), isDelete: true, run: item.remove };
    if (item.kind === 'extra' && item.send) return { icon: Smartphone, label: t('launcher.sendToPhone'), run: item.send };
    if (item.kind === 'clip' && !item.clip.secret) {
      const isPinned = item.clip.pinned === true;
      return { icon: isPinned ? PinOff : Pin, label: t(isPinned ? 'launcher.unpin' : 'launcher.pin'), run: () => togglePin(item.clip) };
    }
    return undefined;
  }

  const picked = rows[selected]?.item;
  // The selected file beside the list, where there are pictures to tell them apart by. Always when
  // something is sent, so the list keeps its width while you type.
  const showsLook =
    wantedPictures !== undefined &&
    rows.length > 0 &&
    (toSend !== null || rows.some(({ item }) => item.kind === 'extra' && item.files?.some(file => isPicture(file) || pictures[file.id])));
  const pinHints =
    picked?.kind === 'clip' && !picked.clip.secret ? [{ keys: ['⇧', '↵'], label: t(picked.clip.pinned ? 'launcher.unpin' : 'launcher.pin') }] : [];
  // Files under the results of a plain text bring their own keys.
  const sendHints = picked?.kind === 'extra' && picked.send ? [{ keys: ['ctrl', '↵'], label: t('launcher.sendToPhone') }] : [];
  const hints = [...(extra?.hints ?? (picked?.kind === 'extra' && picked.alt ? files.hints : pinHints)), ...sendHints];

  function onKeyDown(event: KeyboardEvent) {
    const move = (by: number) => {
      event.preventDefault();
      if (rows.length) setSelected(index => (index + by + rows.length) % rows.length);
    };
    if (event.key === 'ArrowDown' || (event.ctrlKey && event.key === 'n')) move(1);
    else if (event.key === 'ArrowUp' || (event.ctrlKey && event.key === 'p')) move(-1);
    else if (event.key === 'Tab') {
      event.preventDefault();
      setFilter(current => nextFilter(current, event.shiftKey ? -1 : 1));
    }
    else if (event.key === 'Delete' && event.shiftKey && noteMode) {
      // Never the text in the search box: in notes, shift+del is for the selected note only.
      event.preventDefault();
      const item = rows[selected]?.item;
      if (item?.kind === 'note') deleteNote(item.note);
      else if (notes.length > 0) setNotice({ text: t('launcher.notePickFirst'), ok: false });
    } else if (event.key === 'Delete' && event.shiftKey && extra) {
      event.preventDefault();
      const item = rows[selected]?.item;
      if (item?.kind === 'extra') item.remove?.();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      // Still looking for files, and what is on top only looks a bit like the text: the first
      // file is what you mean, so wait for it instead of opening something else.
      const how = event.ctrlKey ? 'ctrl' : event.shiftKey ? 'shift' : 'plain';
      if (files.searching && selected === 0 && onlySimilar(rows[0])) early.current = { how };
      else enter(rows[selected], how);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (query) setQuery('');
      else if (filter !== 'all') setFilter('all');
      else close(true);
    }
  }

  let index = -1;
  return (
    <div className="launcher-root" onMouseDown={event => event.target === event.currentTarget && close(true)}>
      <AnimatePresence>
        {open && (
          <motion.div
            className="launcher"
            initial={{ opacity: 0, scale: 0.97, y: -10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -6, transition: { duration: 0.12 } }}
            transition={snappy}
            onKeyDown={onKeyDown}
          >
            <div className="launcher-search">
              <Search size={18} className="launcher-search-icon" aria-hidden />
              <input
                ref={inputRef}
                className="launcher-input"
                value={query}
                onChange={event => {
                  const text = event.target.value;
                  // "?" asks what there is.
                  if (text === '?') setFilter('tools');
                  setQuery(text === '?' ? '' : text);
                  setNotice(null);
                }}
                placeholder={t(PLACEHOLDERS[filter])}
                spellCheck={false}
                autoFocus
                aria-label={t('launcher.placeholder')}
              />
              <kbd className="launcher-kbd">esc</kbd>
            </div>
            <Filters filter={filter} onPick={setFilter} />
            {/* Above the list, not in it: there it would scroll out of sight. */}
            {notice && <Notice {...notice} />}
            <div className="launcher-body">
              <div className="launcher-list" ref={listRef} role="listbox">
                {picked?.kind === 'extra' && picked.preview}
                {rows.length === 0 && (
                  <div className="launcher-empty">
                    {extra ? extra.empty : portMode ? t('launcher.noPorts') : noteMode ? t('launcher.noNotes') : query ? files.empty : t('launcher.start')}
                  </div>
                )}
                {sections.map(section => (
                  <div key={section.title ?? 'results'} className="launcher-section">
                    {section.title && section.rows.length > 0 && <div className="launcher-section-title">{section.title}</div>}
                    {section.rows.map(row => {
                      index += 1;
                      const i = index;
                      return (
                        <Row
                          key={row.item.key + (row.item.kind === 'window' ? row.item.window.id : '')}
                          row={row}
                          index={i}
                          pictures={pictures}
                          selected={i === selected}
                          onHover={() => setSelected(i)}
                          onPick={() => pick(row.item)}
                          button={i === selected ? rowButton(row.item) : undefined}
                          hint={row.item.kind === 'command' ? <CommandHint command={row.item.command} bindings={bindings} all={filter === 'tools'} /> : undefined}
                          oneLine={filter === 'tools' && row.item.kind === 'command'}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
              {showsLook && <Look row={picked?.kind === 'extra' ? picked : undefined} pictures={pictures} />}
            </div>
            <div className="launcher-foot">
              <span>
                <kbd>↑</kbd>
                <kbd>↓</kbd> {t('launcher.move')}
              </span>
              <span>
                <kbd>↵</kbd> {t('launcher.pick')}
              </span>
              {hints.map(hint => (
                <span key={hint.label}>
                  {hint.keys.map(key => (
                    <kbd key={key}>{key}</kbd>
                  ))}{' '}
                  {hint.label}
                </span>
              ))}
              {noteMode && (
                <span>
                  <kbd>⇧</kbd>
                  <kbd>del</kbd> {t('launcher.delete')}
                </span>
              )}
              {filter === 'all' && !query && (
                <span>
                  <kbd>?</kbd> {t('launcher.allTools')}
                </span>
              )}
              <span className="launcher-foot-brand">Windland</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Says above the list what happened: its place opens up, and then the sign for it moves. */
function Notice({ text, ok }: { text: string; ok: boolean }) {
  const Icon = ok ? Check : TriangleAlert;
  return (
    <motion.div className="launcher-notice-slot" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} transition={roll}>
      <div className={`launcher-notice ${ok ? '' : 'launcher-notice-error'}`} role="status">
        <span key={text} data-move={ok ? 'draw' : 'shake'} aria-hidden>
          <Icon size={14} strokeWidth={2.5} />
        </span>
        <SwapLine id={text}>{text}</SwapLine>
      </div>
    </motion.div>
  );
}

/** A second thing to do with a row, for the mouse: delete a note, pin a copied text. */
interface RowButton {
  icon: LucideIcon;
  label: string;
  isDelete?: boolean;
  run: () => void;
}

/** What to type for a command, or its shortcut. The Tools list shows every example, other lists the first. */
function CommandHint({ command, bindings, all }: { command: Command; bindings: KeyItem[]; all: boolean }) {
  const { lang } = useLang();
  const shortcut = command.shortcut ?? (command.binding && bindings.find(item => item.commands[0]?.endsWith(command.binding!))?.keys[0]);
  return (
    <span className="launcher-hint">
      {examples(command, lang)
        .slice(0, all ? undefined : 1)
        .map(example => (
          <span key={example} className="launcher-say">
            {example}
          </span>
        ))}
      {shortcut && keyNames(shortcut).map(name => <kbd key={name}>{name}</kbd>)}
    </span>
  );
}

function Row({
  row,
  index,
  pictures,
  selected,
  onHover,
  onPick,
  button,
  hint,
  oneLine = false,
}: {
  row: Ranked<Item>;
  index: number;
  pictures: Pictures;
  selected: boolean;
  onHover: () => void;
  onPick: () => void;
  button?: RowButton;
  /** Shown at the end of the row. */
  hint?: ReactNode;
  /** The title and the hint only. */
  oneLine?: boolean;
}) {
  const { t } = useLang();
  const { item } = row;
  let icon: ReactNode;
  let subtitle: string;
  let action: string;
  if (item.kind === 'app') {
    icon = item.app.icon ? <img src={item.app.icon} alt="" /> : <FallbackIcon process={item.title} />;
    subtitle = t('launcher.kindApp');
    action = t('launcher.open');
  } else if (item.kind === 'port') {
    icon = <AppIcon process={item.entry.process} size={22} />;
    subtitle = t('launcher.kindPort', { pid: item.entry.pid, address: item.entry.address });
    action = t('launcher.kill');
  } else if (item.kind === 'extra') {
    const pictured = item.files?.find(file => pictures[file.id]);
    icon = pictured ? <img className="launcher-thumb" src={pictures[pictured.id]} alt="" /> : item.icon;
    subtitle = item.subtitle;
    action = item.action;
  } else if (item.kind === 'note-new') {
    icon = <StickyNote size={18} />;
    subtitle = t('launcher.noteNew');
    action = t('launcher.save');
  } else if (item.kind === 'note') {
    icon = <StickyNote size={18} />;
    subtitle = t('launcher.kindNote', { ago: ago(item.note.at, t) });
    action = t('launcher.copy');
  } else if (item.kind === 'clip') {
    const Icon = item.clip.secret ? KeyRound : item.clip.pinned ? Pin : Type;
    icon = <Icon size={18} />;
    subtitle = item.clip.secret ? t('launcher.kindSecret', { ago: ago(item.clip.at, t) }) : t('launcher.kindClip', { ago: ago(item.clip.at, t) });
    action = t('launcher.copy');
  } else if (item.kind === 'project') {
    const Icon = item.project.kind === 'flp' ? AudioLines : FolderGit2;
    icon = <Icon size={18} />;
    subtitle =
      item.project.kind === 'flp'
        ? t('launcher.kindFlp', { where: item.project.where })
        : t('launcher.kindRepo', { where: item.project.where, editor: EDITORS[item.project.editor] ?? item.project.editor });
    action = t('launcher.open');
  } else if (item.kind === 'window') {
    icon = item.icon ? <img src={item.icon} alt="" /> : <FallbackIcon process={item.window.processName ?? ''} />;
    subtitle = t('launcher.kindWindow', { app: item.window.processName ?? '?', workspace: item.workspace });
    action = t('launcher.switch');
  } else {
    const Icon = item.command.icon;
    icon = <Icon size={18} />;
    subtitle = 'Windland';
    action = t(item.command.run ? 'launcher.run' : 'launcher.open');
  }
  return (
    <div
      className={`launcher-row ${oneLine ? 'launcher-row-short' : ''} ${selected ? 'launcher-row-selected' : ''}`}
      data-index={index}
      role="option"
      aria-selected={selected}
      onMouseMove={onHover}
      onClick={onPick}
    >
      <span className={`launcher-icon launcher-icon-${item.kind} ${item.kind === 'extra' ? (item.tone ?? '') : ''}`}>{icon}</span>
      <span className="launcher-text">
        <span className="launcher-title">
          {highlight(item.title, row.hits).map((run, i) => (run.hit ? <mark key={i}>{run.text}</mark> : <span key={i}>{run.text}</span>))}
        </span>
        {!oneLine && <span className="launcher-sub">{subtitle}</span>}
      </span>
      {hint}
      {button && (
        <button
          className={`launcher-row-button ${button.isDelete ? 'launcher-row-delete' : ''}`}
          onClick={event => {
            event.stopPropagation();
            button.run();
          }}
          aria-label={button.label}
          title={button.label}
        >
          <button.icon size={13} />
        </button>
      )}
      {selected && action && !oneLine && (
        <span className="launcher-action">
          {action} <CornerDownLeft size={12} aria-hidden />
        </span>
      )}
    </div>
  );
}


function FallbackIcon({ process }: { process: string }) {
  const Icon = appIcon(process);
  return <Icon size={18} />;
}
