/**
 * Windows notifications for the windland dashboard (experiment).
 *
 * The official API (UserNotificationListener) needs a packaged app identity, which Zebar
 * widgets and scripts do not have. Windows also keeps the notification center in a local
 * SQLite file the user can read:
 *   %LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db
 * Its layout is undocumented (tables Notification + NotificationHandler, as used by
 * forensic tools), so this script checks the columns first and reports
 * "unsupported-schema" instead of guessing if a Windows update changes them.
 *
 * Read-only: notifications cannot be dismissed or clicked from here.
 *
 * Usage:  bun scripts/notifications.js list    one JSON result, then exit
 *         bun scripts/notifications.js watch   one JSON result per line: now, then on every change
 * Output: { ok, notifications: [{ id, app, appId, title, body, time, launch }] }   newest first, max 20
 *
 * `watch` follows the database folder (fs.watch, plus a 5 s check as a fallback) so toasts
 * show up within a moment. It exits when its stdin closes or its parent process is gone, so
 * killing Zebar does not leave it running.
 *   appId:  the sender's AppUserModelID (open the app with shell:AppsFolder\<appId>)
 *   launch: a URI the toast opens when clicked, only for protocol toasts (e.g. https://…)
 */
import { Database } from 'bun:sqlite';
import { copyFileSync, existsSync, mkdtempSync, rmSync, watch } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const LIMIT = 20;
const localAppData = process.env.LOCALAPPDATA ?? '';
const dbPath = process.env.WINDLAND_WPN_DB ?? join(localAppData, 'Microsoft', 'Windows', 'Notifications', 'wpndatabase.db');

/** Windows FILETIME (100 ns ticks since 1601-01-01) -> Unix ms. */
const filetimeToMs = (ft: number | bigint) => Number(BigInt(ft) / 10000n) - 11644473600000;

interface Row {
  id: number;
  payload: Uint8Array | string | null;
  arrival: number | bigint | null;
  app: string | null;
}

type Result = { ok: true; notifications: unknown[] } | { ok: false; error: string };

function print(value: Result): never {
  process.stdout.write(JSON.stringify(value));
  process.exit(0);
}

/**
 * Opens the live database read-only. Windows keeps it open (WAL mode); if that blocks us,
 * read a private copy of db + wal + shm instead.
 */
function open(): { db: Database; cleanup: () => void } {
  try {
    const db = new Database(dbPath, { readonly: true });
    db.query('SELECT 1 FROM Notification LIMIT 1').get();
    return { db, cleanup: () => db.close() };
  } catch {
    const dir = mkdtempSync(join(tmpdir(), 'windland-wpn-'));
    const copy = join(dir, 'wpn.db');
    copyFileSync(dbPath, copy);
    for (const suffix of ['-wal', '-shm']) {
      if (existsSync(dbPath + suffix)) copyFileSync(dbPath + suffix, copy + suffix);
    }
    const db = new Database(copy, { readonly: true });
    return {
      db,
      cleanup: () => {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      },
    };
  }
}

function columns(db: Database, table: string): Set<string> {
  const rows = db.query(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return new Set(rows.map(r => r.name));
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decode(text: string) {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
      if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .trim();
}

function xmlOf(payload: Row['payload']): string {
  if (!payload) return '';
  return typeof payload === 'string' ? payload : new TextDecoder().decode(payload);
}

/**
 * The URI a toast opens when clicked, if it is a protocol toast (<toast activationType="protocol"
 * launch="https://…">). Other activation types need COM activation of the app, not possible here.
 */
function launchUriOf(xml: string): string | null {
  const toast = xml.match(/<toast\b[^>]*>/i)?.[0];
  if (!toast || !/activationType\s*=\s*"protocol"/i.test(toast)) return null;
  const launch = toast.match(/\blaunch\s*=\s*"([^"]*)"/i)?.[1];
  return launch ? decode(launch) : null;
}

/** Toast XML -> the <text> lines of its visual binding (first = title, rest = body). */
function textsOf(xml: string): string[] {
  const texts: string[] = [];
  for (const match of xml.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi)) {
    const value = decode(match[1]);
    if (value) texts.push(value);
  }
  return texts;
}

/** "MSTeams_8wekyb3d8bbwe!MSTeams" -> "MSTeams"; "Microsoft.Windows.Explorer" -> "Explorer". */
function appName(id: string | null): string {
  if (!id) return 'App';
  const known: Record<string, string> = {
    'microsoft.windows.explorer': 'File Explorer',
    'windows.systemtoast.securityandmaintenance': 'Keamanan Windows',
    chrome: 'Chrome',
  };
  const lower = id.toLowerCase();
  if (known[lower]) return known[lower];
  let name = id.split('!')[0].split('_')[0];
  if (name.includes('\\')) name = name.split('\\').pop()!.replace(/\.exe$/i, '');
  const parts = name.split('.');
  name = parts.length > 1 ? parts[parts.length - 1] : name;
  return name || id;
}

function read(): Result {
  if (!existsSync(dbPath)) return { ok: false, error: 'no-database' };

  const { db, cleanup } = open();
  try {
    const n = columns(db, 'Notification');
    const h = columns(db, 'NotificationHandler');
    const needed = ['Id', 'HandlerId', 'Type', 'Payload', 'ArrivalTime'];
    if (!needed.every(c => n.has(c)) || !h.has('RecordId') || !h.has('PrimaryId')) {
      return { ok: false, error: 'unsupported-schema' };
    }

    const rows = db
      .query(
        `SELECT n.Id AS id, n.Payload AS payload, n.ArrivalTime AS arrival, h.PrimaryId AS app
         FROM Notification n LEFT JOIN NotificationHandler h ON h.RecordId = n.HandlerId
         WHERE n.Type = 'toast'
         ORDER BY n.ArrivalTime DESC
         LIMIT ${LIMIT * 2}`,
      )
      .all() as Row[];

    const notifications = rows
      .map(row => {
        const xml = xmlOf(row.payload);
        const [title = '', ...body] = textsOf(xml);
        return {
          id: String(row.id),
          app: appName(row.app),
          appId: row.app,
          launch: launchUriOf(xml),
          title,
          body: body.join(' · '),
          time: row.arrival ? new Date(filetimeToMs(row.arrival)).toISOString() : null,
        };
      })
      .filter(item => item.title || item.body)
      .slice(0, LIMIT);

    return { ok: true, notifications };
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  } finally {
    cleanup();
  }
}

function watchForever() {
  let last = '';
  const emit = () => {
    const line = JSON.stringify(read());
    if (line === last) return;
    last = line;
    process.stdout.write(line + '\n');
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(emit, 250); // Windows writes db + wal in bursts
  };

  emit();
  try {
    watch(dirname(dbPath), soon);
  } catch {
    // no watcher: the interval below still catches changes
  }
  setInterval(emit, 5000);

  // Leave with Zebar: stdin closes when the parent goes away; the pid check covers the rest.
  process.stdin.on('end', () => process.exit(0));
  process.stdin.on('close', () => process.exit(0));
  process.stdin.resume();
  const parent = process.ppid;
  setInterval(() => {
    try {
      process.kill(parent, 0);
    } catch {
      process.exit(0);
    }
  }, 5000);
}

const action = process.argv[2];
if (action === 'watch') watchForever();
else if (action === 'list') print(read());
else print({ ok: false, error: 'unknown action' });
