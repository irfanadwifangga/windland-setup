import { useEffect, useState } from 'react';
import { runScript } from '../../shared/scripts';
import { hasKey, useLang, type Key, type Translate } from '../../shared/i18n';

interface KeyItem {
  keys: string[];
  commands: string[];
}

interface KeySection {
  title: string;
  items: KeyItem[];
}

type KeysResult = { ok: true; sections: KeySection[] } | { ok: false; error: string };

const DIRECTIONS: Record<string, Key> = { left: 'keys.dir.left', right: 'keys.dir.right', up: 'keys.dir.up', down: 'keys.dir.down' };

const LABELS: Record<string, Key> = {
  close: 'keys.close-window',
  'toggle-floating': 'keys.toggleFloating',
  'toggle-fullscreen': 'keys.fullscreen',
  'toggle-tiling-direction': 'keys.tilingDirection',
  'toggle-minimized': 'keys.minimize',
  'wm-reload-config': 'keys.reload',
  'wm-redraw': 'keys.redraw',
  'wm-toggle-pause': 'keys.pause',
  'wm-exit': 'keys.exit',
  'focus --next-active-workspace': 'keys.nextWorkspace',
  'focus --prev-active-workspace': 'keys.prevWorkspace',
  'focus --recent-workspace': 'keys.recentWorkspace',
};

/** A plain-language label for a binding's commands; falls back to the raw command. */
function describe(commands: string[], t: Translate): string {
  const [first = '', second] = commands;
  const n = first.match(/--workspace (\S+)/)?.[1] ?? '';
  const dirKey = DIRECTIONS[first.match(/--direction (\w+)/)?.[1] ?? ''];
  const dir = dirKey ? t(dirKey) : '';

  if (first.startsWith('move --workspace') && second?.startsWith('focus --workspace')) return t('keys.moveFollow', { n });
  if (first.startsWith('focus --workspace')) return t('keys.goWorkspace', { n });
  if (first.startsWith('move --workspace')) return t('keys.moveWorkspace', { n });
  if (first.startsWith('focus --direction')) return t('keys.focusDir', { dir });
  if (first.startsWith('move --direction')) return t('keys.moveDir', { dir });
  if (/windland zoom$/.test(first)) return t('keys.zoom');
  if (/windland retile$/.test(first)) return t('keys.retile');
  if (/windland quiet toggle$/.test(first)) return t('keys.quiet');
  if (/windland pick color$/.test(first)) return t('keys.colorPicker');
  if (/binding-mode --name launcher$/.test(first)) return t('keys.launcher');
  if (first.startsWith('shell-exec')) {
    const program = first.replace(/^shell-exec\s+(--hide-window\s+)?/, '').split(/\s+/)[0];
    return program.startsWith('wezterm') ? t('keys.terminal') : t('keys.run', { program });
  }
  if (first.startsWith('wm-enable-binding-mode --name resize')) return t('keys.resize');
  if (first.startsWith('wm-enable-binding-mode --name cheatsheet')) return t('keys.cheatsheet');
  const base = Object.keys(LABELS).find(key => first === key || first.startsWith(`${key} `));
  return base ? t(LABELS[base]) : commands.join(' + ');
}

/** Section title from the config comment, translated when it is one of ours. */
function sectionTitle(title: string, t: Translate) {
  const plain = title.replace(/\s*\(.*\)$/, '');
  const key = `keys.section.${plain}`;
  return hasKey(key) ? t(key as Key) : plain;
}

/**
 * Rows like alt+1 … alt+9 that differ only by a number become one row "alt+1…9".
 * Only the first key of each binding is shown; the rest are alternatives (arrow keys), so the
 * direction rows say so in their label instead.
 */
function compact(items: KeyItem[], t: Translate): { keys: string[]; label: string }[] {
  const rows: { keys: string[]; label: string; template?: string; from?: string; to?: string }[] = [];
  for (const item of items) {
    const label = describe(item.commands, t);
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
function balance(sections: KeySection[], count: number, t: Translate): KeySection[][] {
  const height = (section: KeySection) => compact(section.items, t).length + 2; // + title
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
  const { t } = useLang();
  const [result, setResult] = useState<KeysResult | null>(cached);

  // Re-read after opening (the config may have changed); only re-render if it did.
  useEffect(() => {
    void loadKeys().then(next => setResult(current => (JSON.stringify(current) === JSON.stringify(next) ? current : next)));
  }, []);

  return (
    <>
      <div className="cheatsheet-head">
        <h2 className="card-title">{t('keys.title')}</h2>
        <span className="cheatsheet-hint">
          <KeyCap k="esc" /> {t('keys.or')} <KeyCap k="alt+/" /> {t('keys.close')}
        </span>
      </div>
      {!result && <p className="events-note">{t('keys.loading')}</p>}
      {result && !result.ok && <p className="events-note">{t('keys.unreadable', { error: result.error })}</p>}
      {result?.ok && (
        <div className="cheatsheet">
          {balance(result.sections.filter(section => !/^cheatsheet$/i.test(section.title)), 3, t).map((column, i) => (
            <div key={i} className="cheatsheet-column">
              {column.map(section => (
                <section key={section.title} className="cheatsheet-section">
                  <h3>{sectionTitle(section.title, t)}</h3>
                  {compact(section.items, t).map(row => (
                    <div key={row.keys.join()} className="cheatsheet-row">
                      <span className="cheatsheet-keys">
                        <KeyCap k={row.keys[0]} />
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

function KeyCap({ k }: { k: string }) {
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
