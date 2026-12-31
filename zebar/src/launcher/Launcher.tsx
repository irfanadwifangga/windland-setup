import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AudioLines,
  ClipboardList,
  ClipboardX,
  CornerDownLeft,
  FileSearch,
  FolderGit2,
  History,
  KeyRound,
  Keyboard,
  LayoutGrid,
  Maximize2,
  Moon,
  Download,
  Gauge,
  OctagonX,
  PackageCheck,
  Globe,
  GitBranch,
  Server,
  Timer,
  Volume2,
  Pipette,
  Plug,
  RefreshCw,
  Save,
  Search,
  StickyNote,
  Trash2,
  Type,
  type LucideIcon,
} from 'lucide-react';
import * as zebar from 'zebar';
import type { Window } from 'glazewm';
import { useProviders } from '../shared/useProviders';
import { appIcon, windowsIn } from '../shared/apps';
import { runScript } from '../shared/scripts';
import { useLang, type Key } from '../shared/i18n';
import { snappy } from '../shared/motion';
import { GOOD_FIT, highlight, rank, type Ranked } from './search';
import { AppIcon } from '../shared/exeIcons';
import { ago, useExtraModes, type ExtraRow } from './extras';
import { useFiles } from './files';
import { onBlur, placeLauncher, takeFocus } from './launcherWindow';

/** GlazeWM binding mode that Alt+Space turns on; the launcher turns it off at once. */
const MODE = 'launcher';
const MAX_RESULTS = 9;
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
}

interface ClipsResult {
  ok: boolean;
  clips?: ClipEntry[];
}

const MAX_CLIPS = 30;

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
  | { kind: 'command'; key: string; title: string; keywords: string; command: Command };

interface Command {
  id: string;
  label: Key;
  words: string;
  icon: LucideIcon;
  /** Set: the command only types this into the search box, to open one of the lists. */
  query?: string;
  /** Runs after the launcher has closed and the previous window has the focus again. */
  run: (glazewm: (command: string) => void) => void;
}

const windland = (...args: string[]) => void zebar.shellExec('windland', args).catch(() => {});

const COMMANDS: Command[] = [
  { id: 'quiet', label: 'launcher.cmd.quiet', words: 'quiet tenang dnd focus mute', icon: Moon, run: () => windland('quiet', 'toggle') },
  { id: 'zoom', label: 'launcher.cmd.zoom', words: 'zoom maximize besar fullscreen', icon: Maximize2, run: () => windland('zoom') },
  { id: 'retile', label: 'launcher.cmd.retile', words: 'retile tile rapikan float', icon: LayoutGrid, run: () => windland('retile') },
  { id: 'layout-save', label: 'launcher.cmd.layoutSave', words: 'layout save simpan', icon: Save, run: () => windland('layout', 'save') },
  { id: 'layout-restore', label: 'launcher.cmd.layoutRestore', words: 'layout restore pulihkan balikin', icon: History, run: () => windland('layout', 'restore') },
  // Types the "." of ".pdf report" (see files.tsx).
  { id: 'files', label: 'launcher.cmd.files', words: 'file files folder cari find search dokumen document extension ekstensi pdf arke explorer', icon: FileSearch, query: '.', run: () => {} },
  // These type a word that opens one of the launcher's lists (see extras.tsx).
  { id: 'timer', label: 'launcher.cmd.timer', words: 'timer alarm countdown pengingat reminder', icon: Timer, query: 'timer ', run: () => {} },
  { id: 'downloads', label: 'launcher.cmd.downloads', words: 'download downloads unduhan dl file terbaru', icon: Download, query: 'dl ', run: () => {} },
  { id: 'kill', label: 'launcher.cmd.kill', words: 'kill tutup paksa force close hang macet not responding', icon: OctagonX, query: 'kill ', run: () => {} },
  { id: 'output', label: 'launcher.cmd.output', words: 'output audio speaker headphone sound suara device', icon: Volume2, query: 'output ', run: () => {} },
  { id: 'updates', label: 'launcher.cmd.updates', words: 'update upgrade winget versi baru app install', icon: PackageCheck, query: 'update ', run: () => {} },
  { id: 'repos', label: 'launcher.cmd.repos', words: 'git repo push commit belum github status unpushed', icon: GitBranch, query: 'git ', run: () => {} },
  { id: 'dev', label: 'launcher.cmd.dev', words: 'dev server localhost vite next bun port jalan running', icon: Server, query: 'dev ', run: () => {} },
  { id: 'web', label: 'launcher.cmd.web', words: 'google search cari web youtube yt github gh npm browser', icon: Globe, query: 'g ', run: () => {} },
  { id: 'ci', label: 'launcher.cmd.ci', words: 'ci github actions build workflow status', icon: Gauge, query: 'ci ', run: () => {} },
  // Both open a list inside the launcher (handled in pick).
  { id: 'notes', label: 'launcher.cmd.notes', words: 'note notes catatan catat memo quick', icon: StickyNote, run: () => {} },
  // After the launcher has faded out, so the picker's copy of the screen does not show it.
  { id: 'color', label: 'launcher.cmd.color', words: 'color colour warna picker pipet eyedropper hex', icon: Pipette, run: () => window.setTimeout(() => windland('pick', 'color'), 200) },
  // Lists ports in use inside the launcher (handled in pick).
  { id: 'ports', label: 'launcher.cmd.ports', words: 'port ports kill matiin listen server dev localhost', icon: Plug, run: () => {} },
  // Opens the clipboard list inside the launcher (handled in pick), so it has no run of its own.
  { id: 'clipboard', label: 'launcher.cmd.clipboard', words: 'clipboard clip paste tempel copy riwayat history', icon: ClipboardList, run: () => {} },
  { id: 'clipboard-clear', label: 'launcher.cmd.clipboardClear', words: 'clipboard clear hapus bersihkan riwayat', icon: ClipboardX, run: () => windland('launcher', 'clips', 'clear') },
  { id: 'cheatsheet', label: 'launcher.cmd.cheatsheet', words: 'shortcut keys keybindings cheatsheet', icon: Keyboard, run: glazewm => glazewm('wm-enable-binding-mode --name cheatsheet') },
  { id: 'reload', label: 'launcher.cmd.reload', words: 'reload restart muat ulang glazewm zebar bar', icon: RefreshCw, run: glazewm => glazewm('wm-reload-config') },
];

/** Usage keys only allow a few characters (see `windland launcher used`). */
const usageName = (text: string) => text.replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 80) || 'x';
const loose = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
/** No row at all, or one that is only similar to the text (see GOOD_FIT). */
const onlySimilar = (row: Ranked<Item> | undefined) => !row || (row.fit !== undefined && row.fit < GOOD_FIT);

export function Launcher() {
  const { t } = useLang();
  const output = useProviders(providers);
  const glazewm = output.glazewm;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const [apps, setApps] = useState<AppEntry[]>([]);
  const [usage, setUsage] = useState<Record<string, number>>({});
  const [projects, setProjects] = useState<ProjectEntry[]>([]);
  const [clips, setClips] = useState<ClipEntry[]>([]);
  // 'clips': the list shows the clipboard history only.
  const [mode, setMode] = useState<'all' | 'clips'>('all');
  const [ports, setPorts] = useState<PortEntry[]>([]);
  // One line about the last kill (done, or why not).
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const portQuery = query.match(PORT_QUERY);
  const portMode = mode === 'all' && portQuery !== null;
  const [notes, setNotes] = useState<NoteEntry[]>([]);
  const noteQuery = portMode ? null : query.match(NOTE_QUERY);
  const noteMode = mode === 'all' && noteQuery !== null;
  const noteText = noteQuery?.[1].trim() ?? '';
  const notify = useCallback((text: string, ok: boolean) => setNotice({ text, ok }), []);
  const inputRef = useRef<HTMLInputElement>(null);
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

  useEffect(() => {
    void placeLauncher(false);
    void loadApps();
    void loadProjects();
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
      setMode('all');
      if (refocus && previous.current) runGlaze(`focus --container-id ${previous.current}`);
      // Let the card fade out before the window leaves the screen.
      window.setTimeout(() => {
        if (!openRef.current) void placeLauncher(false);
      }, 140);
    },
    [runGlaze],
  );

  const { locale } = useLang();
  const lists = useExtraModes(query, mode === 'all' && !portMode && !noteMode, { t, locale, close, setQuery, notify });
  const files = useFiles(query, mode === 'all' && !portMode && !noteMode && !lists, { t, close });
  const extra = files.mode ?? lists;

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
    if (mode === 'clips') {
      return clips.map<Item>(clip => ({
        kind: 'clip',
        key: `clip:${clip.id}`,
        title: clip.preview,
        keywords: clip.secret ? 'secret password key token rahasia' : '',
        clip,
      }));
    }
    const iconFor = (process: string) => apps.find(app => loose(app.name).startsWith(loose(process)) && loose(process).length > 2)?.icon ?? null;
    return [
      ...COMMANDS.map<Item>(command => ({ kind: 'command', key: `cmd:${command.id}`, title: t(command.label), keywords: `windland ${command.words}`, command })),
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
  }, [apps, projects, windows, clips, mode, portMode, portQuery?.[1], ports, noteMode, noteText, notes, extra, t]);

  // Empty query: what was used most lately, the newest projects, then the open windows.
  // Otherwise: best matches.
  const sections = useMemo<{ title: string | null; rows: Ranked<Item>[] }[]>(() => {
    if (portMode) {
      return [{ title: t('launcher.ports'), rows: items.map(item => ({ item, score: 0, hits: [] })) }];
    }
    if (extra) return [{ title: extra.title, rows: extra.rows.map(item => ({ item, score: 0, hits: item.hits ?? [] })) }];
    if (noteMode) {
      return [{ title: t('launcher.notes'), rows: items.map(item => ({ item, score: 0, hits: [] })) }];
    }
    if (mode === 'clips') {
      const rows = query.trim()
        ? rank(items, query, {}, MAX_CLIPS)
        : items.slice(0, MAX_CLIPS).map(item => ({ item, score: 0, hits: [] }));
      return [{ title: t('launcher.clips'), rows }];
    }
    if (query.trim()) {
      const best = rank(items, query, usage, MAX_RESULTS);
      // A recent project is a file or folder too (same id): list it once.
      const listed = new Set(best.map(row => row.item.key.replace(/^proj:/, 'file:')));
      const found = files.rows.filter(row => !listed.has(row.key)).map(item => ({ item, score: 0, hits: item.hits ?? [] }));
      if (found.length === 0) return [{ title: null, rows: best }];
      // Files have the words in their name, so what is only similar goes below them.
      const good = best.filter(row => (row.fit ?? 0) >= GOOD_FIT);
      return [
        { title: null, rows: good },
        { title: t('launcher.files'), rows: found },
        { title: t('launcher.similar'), rows: best.filter(row => !good.includes(row)) },
      ].filter(section => section.rows.length > 0);
    }
    const recent = items
      .filter(item => item.kind !== 'window' && item.kind !== 'project' && (usage[item.key] ?? 0) > 0)
      .sort((a, b) => (usage[b.key] ?? 0) - (usage[a.key] ?? 0))
      .slice(0, MAX_RECENT)
      .map(item => ({ item, score: 0, hits: [] }));
    // The helper sends them newest first: last save or last commit.
    const latest = items
      .filter(item => item.kind === 'project')
      .slice(0, MAX_PROJECTS)
      .map(item => ({ item, score: 0, hits: [] }));
    const open = items
      .filter(item => item.kind === 'window')
      .slice(0, MAX_WINDOWS)
      .map(item => ({ item, score: 0, hits: [] }));
    return [
      { title: t('launcher.recent'), rows: recent },
      { title: t('launcher.projects'), rows: latest },
      { title: t('launcher.windows'), rows: open },
    ].filter(section => section.rows.length > 0);
  }, [items, query, usage, mode, portMode, noteMode, extra, files.rows, t]);

  const rows = useMemo(() => sections.flatMap(section => section.rows), [sections]);

  // Enter that came before the files did (see onKeyDown). Typing on or closing drops it.
  const early = useRef<{ shift: boolean } | null>(null);
  useEffect(() => {
    setSelected(0);
    early.current = null;
  }, [query]);
  useEffect(() => {
    if (!early.current || files.searching) return;
    const { shift } = early.current;
    early.current = null;
    if (!onlySimilar(rows[0])) enter(rows[0], shift);
  }, [files.searching, rows]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${selected}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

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
      case 'command':
        if (item.command.query) {
          setQuery(item.command.query);
          setSelected(0);
          void runScript('launcher', ['used', item.key]).catch(() => {});
          break;
        }
        if (item.command.id === 'notes') {
          setQuery('note ');
          setSelected(0);
          void runScript('launcher', ['used', item.key]).catch(() => {});
          break;
        }
        if (item.command.id === 'ports') {
          setQuery('port ');
          setSelected(0);
          void runScript('launcher', ['used', item.key]).catch(() => {});
          break;
        }
        if (item.command.id === 'clipboard') {
          setMode('clips');
          setQuery('');
          setSelected(0);
          void loadClips();
          void runScript('launcher', ['used', item.key]).catch(() => {});
          break;
        }
        close(true);
        void runScript('launcher', ['used', item.key]).catch(() => {});
        // After GlazeWM has given the focus back: zoom and retile act on the focused window.
        window.setTimeout(() => item.command.run(runGlaze), 120);
        break;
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

  /** Enter on a row; with shift its other action, when it has one. */
  function enter(row: Ranked<Item> | undefined, shift: boolean) {
    if (!row) return;
    if (shift && row.item.kind === 'extra') (row.item.alt ?? row.item.run)();
    else pick(row.item);
  }

  const picked = rows[selected]?.item;
  // Files under the results of a plain text bring their own keys.
  const hints = extra?.hints ?? (picked?.kind === 'extra' ? files.hints : []);

  function onKeyDown(event: KeyboardEvent) {
    const move = (by: number) => {
      event.preventDefault();
      if (rows.length) setSelected(index => (index + by + rows.length) % rows.length);
    };
    if (event.key === 'ArrowDown' || (event.ctrlKey && event.key === 'n')) move(1);
    else if (event.key === 'ArrowUp' || (event.ctrlKey && event.key === 'p')) move(-1);
    else if (event.key === 'Tab') move(event.shiftKey ? -1 : 1);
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
      if (files.searching && selected === 0 && onlySimilar(rows[0])) early.current = { shift: event.shiftKey };
      else enter(rows[selected], event.shiftKey);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (query) setQuery('');
      else if (mode === 'clips') setMode('all');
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
                  setQuery(event.target.value);
                  setNotice(null);
                }}
                placeholder={mode === 'clips' ? t('launcher.clipsPlaceholder') : t('launcher.placeholder')}
                spellCheck={false}
                autoFocus
                aria-label={t('launcher.placeholder')}
              />
              <kbd className="launcher-kbd">esc</kbd>
            </div>
            <div className="launcher-list" ref={listRef} role="listbox">
              {notice && <div className={`launcher-notice ${notice.ok ? '' : 'launcher-notice-error'}`}>{notice.text}</div>}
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
                        selected={i === selected}
                        onHover={() => setSelected(i)}
                        onPick={() => pick(row.item)}
                        onDelete={
                          row.item.kind === 'note'
                            ? (note => () => deleteNote(note))(row.item.note)
                            : row.item.kind === 'extra'
                              ? row.item.remove
                              : undefined
                        }
                      />
                    );
                  })}
                </div>
              ))}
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
              <span className="launcher-foot-brand">Windland</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Row({
  row,
  index,
  selected,
  onHover,
  onPick,
  onDelete,
}: {
  row: Ranked<Item>;
  index: number;
  selected: boolean;
  onHover: () => void;
  onPick: () => void;
  /** Notes only: a delete button on the selected row. */
  onDelete?: () => void;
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
    icon = item.icon;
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
    const Icon = item.clip.secret ? KeyRound : Type;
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
    action = t('launcher.run');
  }
  return (
    <div
      className={`launcher-row ${selected ? 'launcher-row-selected' : ''}`}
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
        <span className="launcher-sub">{subtitle}</span>
      </span>
      {selected && onDelete && (
        <button
          className="launcher-row-delete"
          onClick={event => {
            event.stopPropagation();
            onDelete();
          }}
          aria-label={t('launcher.deleteNote')}
          title={t('launcher.deleteNote')}
        >
          <Trash2 size={13} />
        </button>
      )}
      {selected && action && (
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
