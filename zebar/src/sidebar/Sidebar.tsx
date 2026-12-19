import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BatteryCharging,
  BatteryFull,
  Cpu,
  Music2,
  MemoryStick,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import * as zebar from 'zebar';
import { useProviders } from '../shared/useProviders';
import { Pressable } from '../shared/Pressable';
import { bouncy, emphasisScale, enterOffset, snappy } from '../shared/motion';
import { Triangles } from './Triangles';
import { runScript } from '../shared/scripts';
import { useAlbumArt } from '../shared/media';
import { WorkspaceOverview } from './WorkspaceOverview';
import { Card, cardVariants } from './Card';

const providers = zebar.createProviderGroup({
  audio: { type: 'audio' },
  media: { type: 'media' },
  cpu: { type: 'cpu' },
  memory: { type: 'memory' },
  battery: { type: 'battery' },
  glazewm: { type: 'glazewm' },
  date: { type: 'date', formatting: 'cccc, d LLLL', locale: 'id' },
  clock: { type: 'date', formatting: 'HH:mm' },
});

type Output = typeof providers.outputMap;

const panelVariants = {
  hidden: { x: enterOffset * 2.5, opacity: 0, scale: 0.98 },
  shown: { x: 0, opacity: 1, scale: 1, transition: { ...snappy, staggerChildren: 0.05, delayChildren: 0.04 } },
};


export function Sidebar() {
  const output = useProviders(providers);
  const [open, setOpen] = useState(true);
  const close = useCallback(() => setOpen(false), []);
  useCloseTriggers(close);

  return (
    <AnimatePresence onExitComplete={closeWindow}>
      {open && (
        <motion.aside
          key="panel"
          className="panel"
          variants={panelVariants}
          initial="hidden"
          animate="shown"
          exit={{ x: enterOffset * 2.5, opacity: 0, scale: 0.98, transition: { duration: 0.18, ease: 'easeIn' } }}
        >
          <Triangles />

          <motion.header className="panel-header" variants={cardVariants}>
            <div>
              <div className="panel-time">{output.clock?.formatted}</div>
              <div className="panel-date">{output.date?.formatted}</div>
            </div>
            <Pressable className="icon-button" onClick={close} aria-label="Close sidebar">
              <X size={18} />
            </Pressable>
          </motion.header>

          {output.glazewm && <WorkspaceOverview glazewm={output.glazewm} onFocus={close} />}
          <VolumeCard audio={output.audio} />
          <MediaCard media={output.media} />
          <SystemCard output={output} />
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

function closeWindow() {
  try {
    void zebar.currentWidget().close();
  } catch {
    // Browser preview.
  }
}

/** How long after opening a lost focus is treated as stolen (re-grab) instead of "clicked outside". */
const FOCUS_GRACE_MS = 600;

/**
 * Close on Esc, and when the user clicks outside (window loses focus).
 *
 * When opened from a hotkey, Windows/GlazeWM often hand focus back to the previous
 * window a moment later. Without the grace period that blur would close the sidebar
 * before it is even visible, so early blurs re-focus the sidebar instead.
 */
function useCloseTriggers(close: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);

    const openedAt = performance.now();
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    let tauriWindow: ReturnType<typeof zebar.currentWidget>['tauriWindow'] | undefined;
    try {
      tauriWindow = zebar.currentWidget().tauriWindow;
    } catch {
      // Not running inside Zebar (browser preview): Esc and the X button still work.
    }

    if (tauriWindow) {
      const win = tauriWindow;
      void win.setFocus().catch(() => {});
      win
        .onFocusChanged(({ payload: focused }) => {
          if (focused) return;
          if (performance.now() - openedAt < FOCUS_GRACE_MS) void win.setFocus().catch(() => {});
          else close();
        })
        .then(fn => (cancelled ? fn() : (unlisten = fn)))
        .catch(() => {});
    }

    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKey);
      unlisten?.();
    };
  }, [close]);
}


function VolumeCard({ audio }: { audio: Output['audio'] }) {
  const device = audio?.defaultPlaybackDevice;
  // Local value while dragging so the slider does not jump back between provider updates.
  const [dragValue, setDragValue] = useState<number | null>(null);
  // Last mute state we asked for; the provider can lag behind during a fast drag.
  const requestedMute = useRef<boolean | null>(null);
  if (!audio || !device) return null;
  const isMuted = requestedMute.current ?? device.isMuted;

  const volume = dragValue ?? Math.round(device.volume);

  // Same as the Windows volume flyout: 0 means muted, moving up from 0 unmutes.
  // Level 0 alone is not always silent (some USB interfaces stay faintly audible).
  function setVolume(value: number) {
    setDragValue(value);
    void audio!.setVolume(value);
    const shouldMute = value === 0;
    if (shouldMute !== isMuted) {
      requestedMute.current = shouldMute;
      void audio!.setMute(shouldMute);
    }
  }

  // Re-send the final value: rapid drag updates can arrive out of order.
  function commit() {
    if (dragValue !== null) setVolume(dragValue);
    setDragValue(null);
    requestedMute.current = null;
  }
  const Icon = device.isMuted || volume === 0 ? VolumeX : volume < 50 ? Volume1 : Volume2;

  return (
    <Card title="Volume">
      <div className="volume-row">
        <Pressable
          className={`round-button ${device.isMuted ? 'round-button-off' : ''}`}
          onClick={() => {
            if (device.isMuted && volume === 0) void audio.setVolume(20);
            requestedMute.current = null;
            void audio.setMute(!device.isMuted);
          }}
          aria-label={device.isMuted ? 'Unmute' : 'Mute'}
        >
          <Icon size={18} />
        </Pressable>
        <input
          className="slider"
          type="range"
          min={0}
          max={100}
          value={volume}
          style={{ '--fill': `${volume}%` } as React.CSSProperties}
          onChange={event => setVolume(Number(event.target.value))}
          onPointerUp={commit}
          onKeyUp={commit}
          aria-label="Volume"
        />
        <span className="volume-value">{volume}</span>
      </div>
      <div className="card-sub">{device.name}</div>
    </Card>
  );
}

function MediaCard({ media }: { media: Output['media'] }) {
  const session = media?.currentSession ?? null;
  const timeline = useTimeline(session);
  const art = useAlbumArt(session);
  if (!media || !session) return null;

  return (
    <Card
      title="Now playing"
      className="media-card"
      background={
        <AnimatePresence>
          {art && (
            <motion.img key={art.slice(-32)} src={art} alt="" className="media-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 0.32 }} exit={{ opacity: 0 }} />
          )}
        </AnimatePresence>
      }
    >
      <div className="media-head">
        <div className="media-art">
          <AnimatePresence mode="wait">
            {art ? (
              <motion.img key={art.slice(-32)} src={art} alt="" initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={bouncy} />
            ) : (
              <motion.span key="placeholder" className="media-art-placeholder" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <Music2 size={24} />
              </motion.span>
            )}
          </AnimatePresence>
        </div>
        <div className="media-meta">
          <div className="media-title">{session.title ?? 'Unknown'}</div>
          <div className="card-sub">{session.artist ?? '\u00a0'}</div>
        </div>
      </div>
      {timeline.duration > 0 && <SeekBar timeline={timeline} />}
      <div className="media-controls">
        <Pressable className="round-button" onClick={() => media.previous()} aria-label="Previous">
          <SkipBack size={18} />
        </Pressable>
        <Pressable className="round-button round-button-big" hover={emphasisScale} onClick={() => media.togglePlayPause()} aria-label={session.isPlaying ? 'Pause' : 'Play'}>
          {session.isPlaying ? <Pause size={22} /> : <Play size={22} />}
        </Pressable>
        <Pressable className="round-button" onClick={() => media.next()} aria-label="Next">
          <SkipForward size={18} />
        </Pressable>
      </div>
    </Card>
  );
}

function SeekBar({ timeline }: { timeline: Timeline }) {
  const [dragValue, setDragValue] = useState<number | null>(null);
  const shown = dragValue ?? timeline.position;
  const fill = `${(shown / timeline.duration) * 100}%`;

  function commit() {
    if (dragValue !== null) timeline.seek(dragValue);
    setDragValue(null);
  }

  return (
    <div className="seek">
      <input
        className="slider slider-thin"
        type="range"
        min={0}
        max={Math.floor(timeline.duration)}
        step={1}
        value={Math.floor(shown)}
        disabled={!timeline.canSeek}
        style={{ '--fill': fill } as React.CSSProperties}
        onChange={event => setDragValue(Number(event.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        aria-label="Playback position"
        title={timeline.canSeek ? undefined : 'This player does not allow seeking'}
      />
      <div className="seek-times">
        <span>{formatTime(shown)}</span>
        <span>{formatTime(timeline.duration)}</span>
      </div>
    </div>
  );
}

function formatTime(totalSeconds: number) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

type Session = NonNullable<NonNullable<Output['media']>['currentSession']>;

interface Timeline {
  /** Live position in seconds, ticked locally between helper reads. */
  position: number;
  duration: number;
  canSeek: boolean;
  seek: (seconds: number) => void;
}

interface HelperTimeline {
  ok: boolean;
  position?: number;
  duration?: number;
  playing?: boolean;
  rate?: number;
  canSeek?: boolean;
}

/** How often to re-read the real position while the sidebar is open. */
const TIMELINE_REFRESH_MS = 5000;

/**
 * Real playback position. Windows only reports "position at last update", and browsers
 * rarely update it, so the provider value can be minutes old. media.ps1 reads the
 * update timestamp and returns the live position; between reads we tick locally.
 * Falls back to the provider's numbers if the helper is unavailable.
 */
function useTimeline(session: Session | null): Timeline {
  const [anchor, setAnchor] = useState({ position: 0, at: Date.now(), duration: 0, rate: 1, canSeek: false });
  const [now, setNow] = useState(() => Date.now());
  const busy = useRef(false);
  const helperWorks = useRef(true);
  // Latest session for the fallback path, without re-running the helper on every provider tick.
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const sessionKey = session ? `${session.sessionId}|${session.title}` : '';
  const playing = session?.isPlaying ?? false;

  const refresh = useCallback(async () => {
    const session = sessionRef.current;
    if (!session || busy.current) return;
    if (helperWorks.current) {
      busy.current = true;
      try {
        const data = await runScript<HelperTimeline>('media', ['timeline']);
        if (data.ok && data.duration !== undefined) {
          setAnchor({
            position: data.position ?? 0,
            at: Date.now(),
            duration: data.duration,
            rate: data.rate ?? 1,
            canSeek: data.canSeek ?? false,
          });
          return;
        }
      } catch (error) {
        helperWorks.current = false;
        console.warn('[windland] media.ps1 unavailable, using provider timeline', error);
      } finally {
        busy.current = false;
      }
    }
    // Fallback: provider data (may lag behind on browsers).
    setAnchor({
      position: Math.max(0, session.position - session.startTime),
      at: Date.now(),
      duration: Math.max(0, session.endTime - session.startTime),
      rate: 1,
      canSeek: false,
    });
  }, []);

  // Re-read on song change, play/pause, and periodically.
  useEffect(() => {
    void refresh();
  }, [refresh, sessionKey, playing]);

  useEffect(() => {
    if (!sessionKey) return;
    const id = window.setInterval(() => void refresh(), TIMELINE_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [refresh, sessionKey]);

  // Smooth local ticking between reads.
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [playing]);

  const elapsed = playing ? ((now - anchor.at) / 1000) * anchor.rate : 0;
  const position = Math.min(anchor.duration, Math.max(0, anchor.position + elapsed));

  const seek = useCallback(
    (seconds: number) => {
      // Optimistic: jump the UI now, confirm with a fresh read afterwards.
      setAnchor(current => ({ ...current, position: seconds, at: Date.now() }));
      setNow(Date.now());
      void runScript('media', ['seek', seconds.toFixed(1)])
        .catch(error => console.warn('[windland] seek failed', error))
        .finally(() => window.setTimeout(() => void refresh(), 400));
    },
    [refresh],
  );

  return { position, duration: anchor.duration, canSeek: anchor.canSeek, seek };
}

function SystemCard({ output }: { output: Output }) {
  return (
    <Card title="System">
      {output.cpu && <Meter icon={<Cpu size={16} />} label="CPU" value={output.cpu.usage} />}
      {output.memory && <Meter icon={<MemoryStick size={16} />} label="RAM" value={output.memory.usage} />}
      {output.battery && (
        <Meter
          icon={output.battery.isCharging ? <BatteryCharging size={16} /> : <BatteryFull size={16} />}
          label="Battery"
          value={output.battery.chargePercent}
          invert
        />
      )}
    </Card>
  );
}

/** A bar that springs to its value. `invert` marks low values (battery) as the warning state. */
function Meter({ icon, label, value, invert = false }: { icon: ReactNode; label: string; value: number; invert?: boolean }) {
  const warn = invert ? value <= 20 : value > 85;
  return (
    <div className="meter">
      <span className="meter-icon">{icon}</span>
      <span className="meter-label">{label}</span>
      <div className="meter-track">
        <motion.div className={`meter-fill ${warn ? 'meter-fill-warn' : ''}`} animate={{ width: `${value}%` }} transition={bouncy} />
      </div>
      <span className="meter-value">{Math.round(value)}%</span>
    </div>
  );
}
