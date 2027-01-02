import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  CircleCheck,
  CircleDashed,
  CircleMinus,
  CircleX,
  GitBranch,
  LoaderCircle,
  Speaker,
  Search,
  PackageCheck,
  PackagePlus,
  Server,
  Timer,
  Volume2,
  type LucideIcon,
} from 'lucide-react';
import { fileIcon } from '../shared/fileKinds';
import { fileSize } from '../shared/fileSize';
import { toHex } from '../shared/hex';
import { runScript } from '../shared/scripts';
import { formatDuration, formatLeft, parseTimer } from '../shared/duration';
import { startShare } from '../shared/share';
import type { Key, Translate } from '../shared/i18n';
import { AppIcon } from '../shared/exeIcons';
import { useConfirm } from './confirm';
import { mayHavePicture, type RowFile } from './pictures';

/**
 * A row of one of the launcher's extra lists (timers, downloads, running apps, sound outputs,
 * CI). Each list prepares its rows itself, so the launcher only draws them.
 */
export interface ExtraRow {
  kind: 'extra';
  key: string;
  title: string;
  /** Matched characters of the title, for highlighting. */
  hits?: number[];
  keywords: string;
  icon: ReactNode;
  /** Extra class on the icon (CI colors). */
  tone?: string;
  subtitle: string;
  action: string;
  /** Shown big above the list while this row is selected (a QR code). */
  preview?: ReactNode;
  /** The files it stands for: what they look like shows in the row, and beside the list (Look.tsx). */
  files?: RowFile[];
  /** Enter. */
  run: () => void;
  /** shift+enter. */
  alt?: () => void;
  /** ctrl+enter or the phone button: sends the file to a phone. */
  send?: () => void;
  /** shift+del or the trash button. */
  remove?: () => void;
}

export interface ExtraMode {
  title: string;
  rows: ExtraRow[];
  empty: string;
  /** Footer hints besides move / pick. */
  hints: { keys: string[]; label: string }[];
  /** A list of files: which pictures to ask for (usePictures). */
  pictures?: string[];
}

interface Context {
  t: Translate;
  locale: string;
  close: (refocus: boolean) => void;
  setQuery: (query: string) => void;
  notify: (text: string, ok: boolean) => void;
}

const TIMER = /^\s*timer\s([\s\S]*)$/i;
const DOWNLOADS = /^\s*(?:dl|downloads?|unduhan)(?:\s+([\s\S]*))?$/i;
const SENT = /^\s*(?:sent|kiriman|terkirim)(?:\s+([\s\S]*))?$/i;
const KILL = /^\s*(?:kill|tutup)\s([\s\S]*)$/i;
const OUTPUT = /^\s*(?:output|speaker)(?:\s+([\s\S]*))?$/i;
const CI = /^\s*(?:ci|actions)(?:\s+([\s\S]*))?$/i;
const UPDATES = /^\s*(?:update|updates|upgrade|winget)(?:\s+([\s\S]*))?$/i;
const REPOS = /^\s*(?:git|repos?|push)(?:\s+([\s\S]*))?$/i;
const DEV = /^\s*(?:dev|servers?)(?:\s+([\s\S]*))?$/i;
/** "g ...", "yt ...", "gh ...", "npm ...": a search on that site. */
const WEB: [RegExp, string, string][] = [
  [/^\s*g\s+([\s\S]+)$/i, 'google', 'Google'],
  [/^\s*yt\s+([\s\S]+)$/i, 'youtube', 'YouTube'],
  [/^\s*gh\s+([\s\S]+)$/i, 'github', 'GitHub'],
  [/^\s*npm\s+([\s\S]+)$/i, 'npm', 'npm'],
];
type ModeName = 'timer' | 'downloads' | 'sent' | 'kill' | 'output' | 'ci' | 'updates' | 'repos' | 'dev' | 'web';

export function modeOf(query: string): { name: ModeName; text: string; engine?: [string, string] } | null {
  for (const [pattern, engine, label] of WEB) {
    const match = query.match(pattern);
    if (match) return { name: 'web', text: match[1].trim(), engine: [engine, label] };
  }
  const tests: [ModeName, RegExp][] = [
    ['timer', TIMER],
    ['downloads', DOWNLOADS],
    ['sent', SENT],
    ['kill', KILL],
    ['output', OUTPUT],
    ['ci', CI],
    ['updates', UPDATES],
    ['repos', REPOS],
    ['dev', DEV],
  ];
  for (const [name, pattern] of tests) {
    const match = query.match(pattern);
    if (match) return { name, text: (match[1] ?? '').trim() };
  }
  return null;
}

interface TimerEntry {
  id: string;
  label: string;
  ends: number;
  seconds: number;
}
export interface DownloadEntry {
  id: string;
  name: string;
  kind: string;
  size: number;
  modified: number;
}
/** `windland launcher sent` */
interface SentEntry {
  id: string;
  name: string;
  kind: string;
  /** Its folders in Google Drive. */
  place: string;
  account: string;
  at: number;
}
interface RunningEntry {
  name: string;
  count: number;
  windowed: boolean;
}
interface OutputEntry {
  id: string;
  name: string;
  default: boolean;
}
interface CiEntry {
  id: string;
  repo: string;
  workflow: string;
  title: string;
  branch: string;
  state: string;
  at: number;
}

interface UpdateEntry {
  id: string;
  name: string;
  version: string;
  available: string;
}

interface RepoEntry {
  id: string;
  name: string;
  where: string;
  branch: string;
  changed: number;
  untracked: number;
  ahead: number;
  behind: number;
  unpublished: boolean;
}

interface DevEntry {
  pid: number;
  port: number;
  process: string;
  name: string;
  where: string;
}

interface Lists {
  updates: UpdateEntry[];
  repos: RepoEntry[];
  dev: DevEntry[];
  timers: TimerEntry[];
  downloads: DownloadEntry[];
  sent: SentEntry[];
  running: RunningEntry[];
  outputs: OutputEntry[];
  ci: CiEntry[];
}

const EMPTY: Lists = { updates: [], repos: [], dev: [], timers: [], downloads: [], sent: [], running: [], outputs: [], ci: [] };
/** Puts a text of the launcher's own on the clipboard, for you to paste. */
export const copyText = (text: string) => void runScript('launcher', ['copy-text', toHex(text)]).catch(() => {});
const plain = (text: string) => text.toLowerCase();
/** How long the launcher says that something worked before it closes. */
const SAID_MS = 750;

/** "2 min ago" from unix seconds. */
export function ago(at: number, t: Translate) {
  const seconds = Math.max(0, Date.now() / 1000 - at);
  if (seconds < 60) return t('launcher.agoNow');
  if (seconds < 3600) return t('launcher.agoMin', { n: Math.floor(seconds / 60) });
  if (seconds < 86_400) return t('launcher.agoHour', { n: Math.floor(seconds / 3600) });
  const days = Math.floor(seconds / 86_400);
  return t(days === 1 ? 'launcher.agoOneDay' : 'launcher.agoDay', { n: days });
}

const CI_ICONS: Record<string, LucideIcon> = {
  success: CircleCheck,
  failure: CircleX,
  cancelled: CircleMinus,
  running: LoaderCircle,
  queued: CircleDashed,
};

/** The extra list the query asks for, or null when it asks for none. */
export function useExtraModes(query: string, enabled: boolean, context: Context): ExtraMode | null {
  const { t, locale, close, setQuery, notify } = context;
  const mode = enabled ? modeOf(query) : null;
  const [lists, setLists] = useState<Lists>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(Date.now());
  const isConfirmed = useConfirm();

  const load = useCallback(async (name: ModeName) => {
    if (name === 'web') return;
    const calls: Record<Exclude<ModeName, 'web'>, [string[], keyof Lists, string]> = {
      updates: [['updates'], 'updates', 'updates'],
      repos: [['repos'], 'repos', 'repos'],
      dev: [['dev'], 'dev', 'servers'],
      timer: [['timers'], 'timers', 'timers'],
      downloads: [['downloads'], 'downloads', 'files'],
      sent: [['sent'], 'sent', 'files'],
      kill: [['running'], 'running', 'apps'],
      output: [['outputs'], 'outputs', 'devices'],
      ci: [['ci'], 'ci', 'runs'],
    };
    const [args, list, field] = calls[name];
    try {
      const result = await runScript<Record<string, unknown>>('launcher', args);
      if (result.ok) setLists(current => ({ ...current, [list]: (result[field] as never[]) ?? [] }));
    } catch {
      // keep the last list
    }
  }, []);

  // A fresh list each time the launcher switches to one.
  const name = mode?.name ?? null;
  useEffect(() => {
    if (!name) return;
    setLoading(true);
    void load(name).finally(() => setLoading(false));
  }, [name, load]);

  // Timers count down while they are shown.
  useEffect(() => {
    if (name !== 'timer') return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [name]);

  return useMemo<ExtraMode | null>(() => {
    if (!mode) return null;
    const text = mode.text;
    const find = plain(text);
    const after = <T,>(task: Promise<T>, done: (value: T) => void) => void task.then(done).catch(() => {});

    switch (mode.name) {
      case 'web': {
        const [engine, label] = mode.engine ?? ['google', 'Google'];
        const rows: ExtraRow[] = text
          ? [
              {
                kind: 'extra',
                key: `web:${engine}`,
                title: text,
                keywords: '',
                icon: <Search size={18} />,
                subtitle: t('launcher.searchOn', { site: label }),
                action: t('launcher.open'),
                run: () => {
                  close(false);
                  void runScript('launcher', ['web', engine, toHex(text)]).catch(() => {});
                },
              },
            ]
          : [];
        return { title: t('launcher.web'), rows, empty: t('launcher.empty'), hints: [] };
      }

      case 'updates': {
        const all: ExtraRow = {
          kind: 'extra',
          key: 'update-all',
          title: t('launcher.updateAll', { n: lists.updates.length }),
          keywords: '',
          icon: <PackageCheck size={18} />,
          subtitle: t('launcher.updateInTerminal'),
          action: t('launcher.update'),
          run: () => {
            close(false);
            void runScript('launcher', ['update-all']).catch(() => {});
          },
        };
        const rows = lists.updates
          .filter(update => !find || plain(`${update.name} ${update.id}`).includes(find))
          .map<ExtraRow>(update => ({
            kind: 'extra',
            key: `update:${update.id}`,
            title: update.name,
            keywords: '',
            icon: <PackagePlus size={18} />,
            subtitle: t('launcher.kindUpdate', { from: update.version, to: update.available, id: update.id }),
            action: t('launcher.update'),
            run: () => {
              close(false);
              void runScript('launcher', ['update', update.id]).catch(() => {});
            },
          }));
        return {
          title: t('launcher.updates'),
          rows: rows.length > 1 && !find ? [all, ...rows] : rows,
          empty: loading ? t('launcher.updatesLoading') : t('launcher.noUpdates'),
          hints: [],
        };
      }

      case 'repos': {
        const rows = lists.repos
          .filter(repo => !find || plain(`${repo.name} ${repo.where} ${repo.branch}`).includes(find))
          .map<ExtraRow>(repo => {
            const parts = [repo.branch];
            if (repo.changed) parts.push(t('launcher.repoChanged', { n: repo.changed }));
            if (repo.untracked) parts.push(t('launcher.repoUntracked', { n: repo.untracked }));
            if (repo.ahead) parts.push(t('launcher.repoAhead', { n: repo.ahead }));
            if (repo.unpublished) parts.push(t('launcher.repoUnpublished'));
            if (repo.behind) parts.push(t('launcher.repoBehind', { n: repo.behind }));
            return {
              kind: 'extra',
              key: `repo:${repo.id}`,
              title: repo.name,
              keywords: '',
              icon: <GitBranch size={18} />,
              tone: repo.changed || repo.untracked ? 'launcher-repo-dirty' : 'launcher-repo-ahead',
              subtitle: `${parts.join(' · ')} · ${repo.where}`,
              action: t('launcher.openTerminal'),
              run: () => {
                close(false);
                void runScript('launcher', ['repo', 'term', repo.id]).catch(() => {});
              },
              alt: () => {
                close(false);
                void runScript('launcher', ['repo', 'edit', repo.id]).catch(() => {});
              },
            };
          });
        return {
          title: t('launcher.repos'),
          rows,
          empty: loading ? t('launcher.reposLoading') : t('launcher.noRepos'),
          hints: [{ keys: ['⇧', '↵'], label: t('launcher.openEditor') }],
        };
      }

      case 'dev': {
        const rows = lists.dev
          .filter(server => !find || plain(`${server.name} ${server.port} ${server.process}`).includes(find))
          .map<ExtraRow>(server => ({
            kind: 'extra',
            key: `dev:${server.pid}:${server.port}`,
            title: server.name,
            keywords: '',
            icon: <Server size={18} />,
            subtitle: t('launcher.kindDev', { port: server.port, process: server.process.replace(/\.exe$/i, ''), where: server.where }),
            action: t('launcher.open'),
            run: () => {
              close(false);
              void runScript('launcher', ['dev', 'open', String(server.pid), String(server.port)]).catch(() => {});
            },
            // See qr.tsx.
            alt: () => setQuery(`qr :${server.port}`),
          }));
        return {
          title: t('launcher.devServers'),
          rows,
          empty: loading ? t('launcher.loading') : t('launcher.noDev'),
          hints: [{ keys: ['⇧', '↵'], label: t('launcher.openOnPhone') }],
        };
      }

      case 'timer': {
        const parsed = parseTimer(text, new Date(now));
        const rows: ExtraRow[] = [];
        if (parsed) {
          const length = parsed.clock ?? formatDuration(parsed.seconds);
          // Until a time on the clock, in whole minutes.
          const left = formatDuration(Math.ceil(parsed.seconds / 60) * 60);
          rows.push({
            kind: 'extra',
            key: 'timer-new',
            title: parsed.label ? `${length} · ${parsed.label}` : length,
            keywords: '',
            icon: <Timer size={18} />,
            subtitle: parsed.clock ? t(parsed.tomorrow ? 'launcher.timerTomorrow' : 'launcher.timerToday', { left }) : t('launcher.timerNew'),
            action: t('launcher.startTimer'),
            run: () => {
              // Counted from this moment; the list's own clock is up to a second behind.
              const { seconds, clock, label } = parseTimer(text) ?? parsed;
              const name = [clock, label].filter(Boolean).join(' ');
              const args = ['timer', 'add', String(seconds), ...(name ? [toHex(name)] : [])];
              after(runScript<{ ok: boolean; timer?: TimerEntry; error?: string }>('launcher', args), () => {
                const ends = new Date(Date.now() + seconds * 1000);
                setQuery('timer ');
                notify(t('launcher.timerStarted', { time: ends.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) }), true);
                void load('timer');
              });
            },
          });
        }
        for (const timer of lists.timers) {
          rows.push({
            kind: 'extra',
            key: `timer:${timer.id}`,
            title: timer.label || t('launcher.timerUnnamed'),
            keywords: '',
            icon: <Timer size={18} />,
            subtitle: t('launcher.timerLeft', { left: formatLeft((timer.ends - now) / 1000), total: formatDuration(timer.seconds) }),
            action: '',
            run: () => {},
            remove: () =>
              after(runScript('launcher', ['timer', 'del', timer.id]), () => {
                notify(t('launcher.timerCancelled'), true);
                void load('timer');
              }),
          });
        }
        return {
          title: t('launcher.timers'),
          rows,
          empty: t('launcher.timerHint'),
          hints: lists.timers.length ? [{ keys: ['⇧', 'del'], label: t('launcher.cancel') }] : [],
        };
      }

      case 'downloads': {
        const rows = lists.downloads
          .filter(file => !find || plain(file.name).includes(find))
          .map<ExtraRow>(file => {
            const Icon = fileIcon(file.kind);
            return {
              kind: 'extra',
              key: `dl:${file.id}`,
              title: file.name,
              keywords: '',
              icon: <Icon size={18} />,
              files: [file],
              subtitle: file.kind === 'folder' ? t('launcher.kindDownloadFolder', { ago: ago(file.modified, t) }) : t('launcher.kindDownload', { size: fileSize(file.size), ago: ago(file.modified, t) }),
              action: t('launcher.open'),
              run: () => {
                close(false);
                void runScript('launcher', ['download', 'open', file.id]).catch(() => {});
              },
              alt: () => {
                close(false);
                void runScript('launcher', ['download', 'show', file.id]).catch(() => {});
              },
              send:
                file.kind === 'folder'
                  ? undefined
                  : () => {
                      close(true);
                      startShare('send', 'download', file.id);
                    },
            };
          });
        return {
          title: t('launcher.downloads'),
          rows,
          empty: loading ? t('launcher.loading') : t('launcher.noDownloads'),
          hints: [{ keys: ['⇧', '↵'], label: t('launcher.showInFolder') }],
          pictures: lists.downloads.some(mayHavePicture) ? ['downloads'] : undefined,
        };
      }

      case 'sent': {
        const act = (action: string, id: string) => runScript<{ ok: boolean; error?: string }>('launcher', ['sent', action, id]);
        const rows = lists.sent
          .filter(file => !find || plain(`${file.name} ${file.place}`).includes(find))
          .map<ExtraRow>(file => {
            const Icon = fileIcon(file.kind);
            return {
              kind: 'extra',
              key: `sent:${file.id}`,
              title: file.name,
              keywords: '',
              icon: <Icon size={18} />,
              subtitle: [file.place || file.account.split('@')[0], ago(file.at, t)].join(' · '),
              action: t('file.copyLink'),
              run: () =>
                after(act('copy', file.id), ({ ok }) => {
                  notify(t(ok ? 'launcher.linkCopied' : 'file.error'), ok);
                  // Long enough to see that it worked.
                  if (ok) window.setTimeout(() => close(true), SAID_MS);
                }),
              alt: () =>
                after(act('show', file.id), ({ ok }) => {
                  if (ok) close(false);
                  else notify(t('launcher.sentGone'), false);
                }),
              remove: () => after(act('forget', file.id), () => void load('sent')),
            };
          });
        return {
          title: t('launcher.sentTitle'),
          rows,
          empty: loading ? t('launcher.loading') : t(find ? 'launcher.sentNone' : 'launcher.sentEmpty'),
          hints: [{ keys: ['⇧', '↵'], label: t('launcher.showInFolder') }],
        };
      }
      case 'kill': {
        const rows = lists.running
          .filter(app => (find ? plain(app.name.replace(/\.exe$/i, '')).includes(find) : app.windowed))
          .slice(0, 30)
          .map<ExtraRow>(app => {
            const label = app.name.replace(/\.exe$/i, '');
            return {
              kind: 'extra',
              key: `kill:${app.name}`,
              title: label,
              keywords: '',
              icon: <AppIcon process={app.name} size={22} />,
              subtitle: t(app.windowed ? 'launcher.kindRunningWindow' : 'launcher.kindRunning', { count: app.count }),
              action: t('launcher.forceClose'),
              run: () => {
                // Two Enters: a typo should not close the wrong app.
                if (!isConfirmed(app.name)) return notify(t('launcher.killConfirm', { name: label }), false);
                after(runScript<{ ok: boolean; error?: string }>('launcher', ['killapp', app.name]), result => {
                  const outcome = result as { ok: boolean; error?: string };
                  notify(outcome.ok ? t('launcher.killedApp', { name: label }) : t('launcher.killAppFailed', { name: label, reason: outcome.error ?? '' }), outcome.ok);
                  void load('kill');
                });
              },
            };
          });
        return { title: t('launcher.running'), rows, empty: loading ? t('launcher.loading') : t('launcher.noRunning'), hints: [] };
      }

      case 'output': {
        const rows = lists.outputs
          .filter(device => !find || plain(device.name).includes(find))
          .map<ExtraRow>(device => ({
            kind: 'extra',
            key: `out:${device.id}`,
            title: device.name,
            keywords: '',
            icon: device.default ? <Volume2 size={18} /> : <Speaker size={18} />,
            tone: device.default ? 'launcher-icon-current' : undefined,
            subtitle: device.default ? t('launcher.outputCurrent') : t('launcher.outputOther'),
            action: device.default ? '' : t('launcher.use'),
            run: () => {
              if (device.default) return;
              after(runScript<{ ok: boolean; error?: string }>('launcher', ['output', device.id]), result => {
                const outcome = result as { ok: boolean; error?: string };
                notify(outcome.ok ? t('launcher.outputSet', { name: device.name }) : t('launcher.outputFailed', { reason: outcome.error ?? '' }), outcome.ok);
                void load('output');
              });
            },
          }));
        return { title: t('launcher.outputs'), rows, empty: loading ? t('launcher.loading') : t('launcher.empty'), hints: [] };
      }

      case 'ci': {
        const rows = lists.ci
          .filter(run => !find || plain(`${run.repo} ${run.title} ${run.branch}`).includes(find))
          .map<ExtraRow>(run => {
            const Icon = CI_ICONS[run.state] ?? CircleMinus;
            return {
              kind: 'extra',
              key: `ci:${run.id}`,
              title: run.title || run.workflow,
              keywords: '',
              icon: <Icon size={18} />,
              tone: `launcher-ci-${run.state}`,
              subtitle: t('launcher.kindCi', {
                repo: run.repo.split('/')[1] ?? run.repo,
                branch: run.branch,
                state: t(`launcher.ciState.${run.state}` as Key),
                ago: ago(run.at, t),
              }),
              action: t('launcher.openGithub'),
              run: () => {
                close(false);
                void runScript('launcher', ['ci', 'open', run.id]).catch(() => {});
              },
            };
          });
        return { title: t('launcher.ci'), rows, empty: loading ? t('launcher.ciLoading') : t('launcher.noCi'), hints: [] };
      }
    }
  }, [mode?.name, mode?.text, mode?.engine?.[0], lists, loading, now, t, locale, close, setQuery, notify, isConfirmed, load]); // eslint-disable-line react-hooks/exhaustive-deps
}
