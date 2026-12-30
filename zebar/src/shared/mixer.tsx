import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown } from 'lucide-react';
import { Pressable } from './Pressable';
import { runScript } from './scripts';
import { appIcon } from './apps';
import { appLabel } from './appVolume';
import { useLang } from './i18n';

interface MixerApp {
  /** exe name, e.g. "Discord.exe" (what `windland volume app <app>` takes) */
  app: string;
  volume: number;
  muted: boolean;
}

interface ListResult {
  ok: boolean;
  apps?: MixerApp[];
}

/** Re-read while the panel is open: apps start and stop playing sound. */
const REFRESH_MS = 3000;
/** Pause between two drag updates: values that come in meanwhile are merged into one. */
const SEND_EVERY_MS = 40;
/** Open or folded, remembered between panel openings. */
const OPEN_KEY = 'windland:mixer:open';

/** "AIMP.exe", "AIMP" and "C:\...\aimp.exe" all become "aimp" (same rule as the helper's app_key). */
const appKey = (app: string) => (app.split(/[\\/!]/).pop() ?? app).toLowerCase().replace(/\.exe$/, '');

/**
 * The other apps with sound (`windland volume list`), as a folded section at the bottom of the
 * media card: one line with their icons, which opens into a slider per app. `exclude` is the app
 * the card already has a slider for. Hidden when no other app has sound.
 */
export function Mixer({ exclude = null }: { exclude?: string | null }) {
  const { t } = useLang();
  const [apps, setApps] = useState<MixerApp[] | null>(null);
  const [open, setOpen] = useState(() => localStorage.getItem(OPEN_KEY) === '1');
  // The app whose slider is being dragged: its row keeps the dragged value over a refresh.
  const dragging = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const result = await runScript<ListResult>('volume', ['list']);
      const fresh = result.ok && result.apps ? result.apps : [];
      setApps(current => fresh.map(row => (row.app === dragging.current ? (current?.find(c => c.app === row.app) ?? row) : row)));
    } catch {
      setApps([]);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), REFRESH_MS);
    return () => window.clearInterval(id);
  }, [refresh]);

  const change = useCallback((app: string, update: Partial<MixerApp>) => {
    setApps(current => current?.map(row => (row.app === app ? { ...row, ...update } : row)) ?? null);
  }, []);

  function toggle() {
    setOpen(value => {
      localStorage.setItem(OPEN_KEY, value ? '0' : '1');
      return !value;
    });
  }

  const shown = (apps ?? []).filter(row => !exclude || appKey(row.app) !== appKey(exclude));
  if (shown.length === 0) return null;

  return (
    <div className="mixer">
      <Pressable className="mixer-toggle" onClick={toggle} aria-expanded={open}>
        <span className="mixer-title">{t('media.mixer')}</span>
        {!open && (
          <span className="mixer-peek" aria-hidden>
            {shown.slice(0, 5).map(row => {
              const Icon = appIcon(row.app);
              return <Icon key={row.app} size={13} className={row.muted ? 'mixer-peek-muted' : ''} />;
            })}
          </span>
        )}
        <ChevronDown size={14} className={`mixer-chevron ${open ? 'mixer-chevron-open' : ''}`} aria-hidden />
      </Pressable>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="rows"
            className="mixer-rows"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
          >
            {shown.map(row => (
              <MixerRow key={row.app} row={row} onChange={change} dragging={dragging} />
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function MixerRow({
  row,
  onChange,
  dragging,
}: {
  row: MixerApp;
  onChange: (app: string, update: Partial<MixerApp>) => void;
  dragging: MutableRefObject<string | null>;
}) {
  const { t } = useLang();
  const pending = useRef<number | null>(null);
  const sending = useRef(false);
  const label = appLabel(row.app);
  const AppIcon = appIcon(row.app);
  const shownVolume = row.muted ? 0 : row.volume;

  function setVolume(volume: number) {
    dragging.current = row.app;
    // Moving up from 0 unmutes, like Windows' own slider.
    onChange(row.app, volume > 0 ? { volume, muted: false } : { volume });
    pending.current = volume;
    // One request at a time with the newest value (see useAppVolume); `set` also unmutes.
    if (sending.current) return;
    sending.current = true;
    void (async () => {
      try {
        while (pending.current !== null) {
          const value = pending.current;
          pending.current = null;
          await runScript('volume', ['app', row.app, 'set', String(value)]);
          await new Promise(resolve => window.setTimeout(resolve, SEND_EVERY_MS));
        }
      } catch {
        pending.current = null; // the next refresh shows what Windows has
      } finally {
        sending.current = false;
        dragging.current = null;
      }
    })();
  }

  async function toggleMute() {
    onChange(row.app, { muted: !row.muted });
    try {
      await runScript('volume', ['app', row.app, 'mute', row.muted ? 'off' : 'on']);
    } catch {
      // ignore: the next refresh corrects it
    }
  }

  // The app's icon is its mute button, like the speaker button on the media card.
  return (
    <div className={`mixer-row ${row.muted ? 'mixer-row-muted' : ''}`}>
      <Pressable
        scale
        className="mixer-icon"
        onClick={() => void toggleMute()}
        title={row.muted ? t('media.unmute') : t('media.mute')}
        aria-label={`${label}: ${row.muted ? t('media.unmute') : t('media.mute')}`}
      >
        <AppIcon size={14} />
      </Pressable>
      <span className="mixer-name">{label}</span>
      <input
        className="slider slider-thin"
        type="range"
        min={0}
        max={100}
        value={shownVolume}
        style={{ '--fill': `${shownVolume}%` } as React.CSSProperties}
        onChange={event => setVolume(Number(event.target.value))}
        aria-label={t('media.appVolume', { app: label })}
      />
      <span className="mixer-value">{shownVolume}</span>
    </div>
  );
}
