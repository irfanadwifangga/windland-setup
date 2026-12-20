import { useEffect, useState } from 'react';
import { runScript } from '../../shared/scripts';

interface KeyItem {
  keys: string[];
  commands: string[];
}

interface KeySection {
  title: string;
  items: KeyItem[];
}

type KeysResult = { ok: true; sections: KeySection[] } | { ok: false; error: string };

const DIRECTIONS: Record<string, string> = { left: 'kiri', right: 'kanan', up: 'atas', down: 'bawah' };

/** A plain-language label for a binding's commands; falls back to the raw command. */
function describe(commands: string[]): string {
  const [first = '', second] = commands;
  const n = first.match(/--workspace (\S+)/)?.[1] ?? '';
  const direction = DIRECTIONS[first.match(/--direction (\w+)/)?.[1] ?? ''];

  if (first.startsWith('move --workspace') && second?.startsWith('focus --workspace')) return `Pindah window ke workspace ${n} (ikut)`;
  if (first.startsWith('focus --workspace')) return `Ke workspace ${n}`;
  if (first.startsWith('move --workspace')) return `Pindah window ke workspace ${n}`;
  if (first.startsWith('focus --direction')) return `Fokus ke ${direction} (atau panah)`;
  if (first.startsWith('move --direction')) return `Pindah window ke ${direction} (atau panah)`;
  if (first.includes('zoom.ts')) return 'Zoom: window sendirian di bawah bar';
  if (first.startsWith('shell-exec')) {
    const program = first.replace(/^shell-exec\s+(--hide-window\s+)?/, '').split(/\s+/)[0];
    return program.startsWith('wezterm') ? 'Buka terminal (WezTerm)' : `Jalankan ${program}`;
  }
  const labels: Record<string, string> = {
    close: 'Tutup window',
    'toggle-floating': 'Floating / tiling',
    'toggle-fullscreen': 'Fullscreen asli (menutup bar)',
    'toggle-tiling-direction': 'Balik arah tiling',
    'toggle-minimized': 'Minimize',
    'wm-reload-config': 'Reload config + restart bar',
    'wm-redraw': 'Gambar ulang semua window',
    'wm-toggle-pause': 'Jeda / lanjut GlazeWM',
    'wm-exit': 'Keluar dari GlazeWM',
    'focus --next-active-workspace': 'Workspace aktif berikutnya',
    'focus --prev-active-workspace': 'Workspace aktif sebelumnya',
    'focus --recent-workspace': 'Workspace terakhir',
  };
  if (first.startsWith('wm-enable-binding-mode --name resize')) return 'Mode resize (h j k l, Esc untuk keluar)';
  if (first.startsWith('wm-enable-binding-mode --name cheatsheet')) return 'Cheatsheet ini';
  const base = Object.keys(labels).find(key => first === key || first.startsWith(`${key} `));
  return base ? labels[base] : commands.join(' + ');
}

/**
 * Rows like alt+1 … alt+9 that differ only by a number become one row "alt+1…9".
 * Only the first key of each binding is shown; the rest are alternatives (arrow keys), so the
 * direction rows say so in their label instead.
 */
function compact(items: KeyItem[]): { keys: string[]; label: string }[] {
  const rows: { keys: string[]; label: string; template?: string; from?: string; to?: string }[] = [];
  for (const item of items) {
    const label = describe(item.commands);
    const key = item.keys[0];
    const digit = key.match(/(\d)$/)?.[1];
    const template = digit ? `${key.slice(0, -1)}#|${label.replace(digit, '#')}` : undefined;
    const last = rows[rows.length - 1];
    if (template && last?.template === template && Number(digit) === Number(last.to) + 1) {
      last.to = digit;
      last.keys = [`${key.slice(0, -1)}${last.from}…${digit}`];
      last.label = label.replace(digit!, `${last.from}…${digit}`);
      continue;
    }
    rows.push({ keys: item.keys, label, template, from: digit, to: digit });
  }
  return rows;
}

/** Splits sections over `count` columns, in order, so the columns end up about equally tall. */
function balance(sections: KeySection[], count: number): KeySection[][] {
  const height = (section: KeySection) => compact(section.items).length + 2; // + title
  const total = sections.reduce((sum, section) => sum + height(section), 0);
  const columns: KeySection[][] = [[]];
  let filled = 0;
  for (const section of sections) {
    const target = (total / count) * columns.length;
    if (filled >= target - height(section) / 2 && columns.length < count && columns[columns.length - 1].length) columns.push([]);
    columns[columns.length - 1].push(section);
    filled += height(section);
  }
  return columns;
}

/**
 * The list is read ahead of time (when the bar starts) and kept here, so the pop-up opens
 * with its final size instead of growing from "Memuat…" while it animates.
 */
let cached: KeysResult | null = null;

async function loadKeys(): Promise<KeysResult> {
  try {
    cached = await runScript<KeysResult>('keys', ['list']);
  } catch (error) {
    cached ??= { ok: false, error: String(error) };
  }
  return cached;
}

/** Call once when the bar starts. */
export function preloadCheatsheet() {
  void loadKeys();
}

/** Keybindings read live from the GlazeWM config (scripts/keys.js). Opened with alt+/. */
export function Cheatsheet() {
  const [result, setResult] = useState<KeysResult | null>(cached);

  // Re-read after opening (the config may have changed); only re-render if it did.
  useEffect(() => {
    void loadKeys().then(next => setResult(current => (JSON.stringify(current) === JSON.stringify(next) ? current : next)));
  }, []);

  return (
    <>
      <div className="cheatsheet-head">
        <h2 className="card-title">Shortcut</h2>
        <span className="cheatsheet-hint">
          <Key k="esc" /> atau <Key k="alt+/" /> untuk tutup
        </span>
      </div>
      {!result && <p className="events-note">Memuat…</p>}
      {result && !result.ok && <p className="events-note">Config GlazeWM tidak terbaca ({result.error}).</p>}
      {result?.ok && (
        <div className="cheatsheet">
          {balance(result.sections.filter(section => !/^cheatsheet$/i.test(section.title)), 3).map((column, i) => (
            <div key={i} className="cheatsheet-column">
              {column.map(section => (
                <section key={section.title} className="cheatsheet-section">
                  <h3>{section.title.replace(/\s*\(.*\)$/, '')}</h3>
                  {compact(section.items).map(row => (
                    <div key={row.keys.join()} className="cheatsheet-row">
                      <span className="cheatsheet-keys">
                        <Key k={row.keys[0]} />
                      </span>
                      <span className="cheatsheet-label">{row.label}</span>
                    </div>
                  ))}
                </section>
              ))}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

const KEY_NAMES: Record<string, string> = {
  left: '←',
  right: '→',
  up: '↑',
  down: '↓',
  enter: '↵',
  oem_question: '/',
  escape: 'esc',
};

function Key({ k }: { k: string }) {
  const parts = k.split('+');
  return (
    <span className="kbd-combo">
      {parts.map((part, i) => (
        <span key={i} className="kbd-part">
          {i > 0 && <span className="kbd-plus">+</span>}
          <kbd className={part.length > 3 ? 'kbd-wide' : undefined}>{KEY_NAMES[part] ?? part}</kbd>
        </span>
      ))}
    </span>
  );
}
