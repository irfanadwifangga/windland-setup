import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { Volume1, Volume2, VolumeX } from 'lucide-react';
import { Card } from './Card';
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
/** Drag updates closer together than this are merged into one. */
const SEND_EVERY_MS = 80;

/**
 * Every app that has sound right now (`windland volume list`), each with its own slider, like
 * Windows' volume mixer. AIMP is in the list with its own volume (Windows' mixer cannot see it).
 * Hidden when no app has sound.
 */
export function MixerCard() {
  const { t } = useLang();
  const [apps, setApps] = useState<MixerApp[] | null>(null);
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

  if (!apps || apps.length === 0) return null;
  return (
    <Card title={t('media.mixer')} className="mixer-card">
      <div className="mixer">
        {apps.map(row => (
          <MixerRow key={row.app} row={row} onChange={change} dragging={dragging} />
        ))}
      </div>
    </Card>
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
  const timer = useRef<number | null>(null);
  const label = appLabel(row.app);
  const AppIcon = appIcon(row.app);
  const VolumeIcon = row.muted || row.volume === 0 ? VolumeX : row.volume < 50 ? Volume1 : Volume2;

  function setVolume(volume: number) {
    dragging.current = row.app;
    // Moving up from 0 unmutes, like Windows' own slider.
    onChange(row.app, volume > 0 ? { volume, muted: false } : { volume });
    pending.current = volume;
    if (timer.current !== null) return;
    timer.current = window.setTimeout(async () => {
      timer.current = null;
      const value = pending.current;
      pending.current = null;
      if (value === null) return;
      try {
        await runScript('volume', ['app', row.app, 'mute', value === 0 ? 'on' : 'off']);
        await runScript('volume', ['app', row.app, 'set', String(value)]);
      } catch {
        // the next refresh shows what Windows has
      } finally {
        if (pending.current === null) dragging.current = null;
      }
    }, SEND_EVERY_MS);
  }

  async function toggleMute() {
    onChange(row.app, { muted: !row.muted });
    try {
      await runScript('volume', ['app', row.app, 'mute', row.muted ? 'off' : 'on']);
    } catch {
      // ignore: the next refresh corrects it
    }
  }

  return (
    <div className="mixer-row" title={label}>
      <AppIcon size={16} className="mixer-app-icon" aria-hidden />
      <span className="mixer-name">{label}</span>
      <Pressable
        scale
        className={`mixer-mute ${row.muted ? 'mixer-mute-off' : ''}`}
        onClick={() => void toggleMute()}
        aria-label={row.muted ? t('media.unmute') : t('media.mute')}
      >
        <VolumeIcon size={15} />
      </Pressable>
      <input
        className="slider slider-thin"
        type="range"
        min={0}
        max={100}
        value={row.volume}
        style={{ '--fill': `${row.volume}%` } as React.CSSProperties}
        onChange={event => setVolume(Number(event.target.value))}
        aria-label={t('media.appVolume', { app: label })}
      />
      <span className="volume-value">{row.volume}</span>
    </div>
  );
}
