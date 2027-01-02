import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeftRight, Music2, Pause, Play, SkipBack, SkipForward, Volume1, Volume2, VolumeX } from 'lucide-react';
import type { AudioOutput, MediaOutput, MediaSession } from 'zebar';
import { Pressable } from './Pressable';
import { bouncy, emphasisScale, roll } from './motion';
import { formatTime } from './duration';
import { runScript } from './scripts';
import { followApp, shownSession, useAlbumArt, useFollowedApp } from './media';
import { useMediaWatch } from './mediaWatch';
import { appLabel, useAppVolume } from './appVolume';
import { Marquee } from './Marquee';
import { useExeIcon } from './exeIcons';
import { Mixer } from './mixer';
import { Spectrum } from './spectrum';
import { useLang } from './i18n';
import { IconSwap } from './Swap';

/*
 * Media player pieces for the dashboard's music page: cover, live seek bar and volume.
 * Live position comes from `windland media watch` (polling `windland media timeline` if the
 * watch is unavailable); seeking goes through `windland media seek` (see useTimeline).
 */

function VolumeControl({ audio }: { audio: AudioOutput | null | undefined }) {
  const { t } = useLang();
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

  return (
    <div className="volume">
      <div className="volume-row">
        <Pressable
          scale
          className={`round-button ${device.isMuted ? 'round-button-off' : ''}`}
          onClick={() => {
            if (device.isMuted && volume === 0) void audio.setVolume(20);
            requestedMute.current = null;
            void audio.setMute(!device.isMuted);
          }}
          aria-label={device.isMuted ? t('media.unmute') : t('media.mute')}
        >
          <VolumeIcon volume={volume} isSilent={device.isMuted || volume === 0} />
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
          aria-label={t('media.volume')}
        />
        <span className="volume-value">{volume}</span>
      </div>
      <div className="card-sub">{device.name}</div>
    </div>
  );
}

const VOLUME_ICONS = { silent: VolumeX, low: Volume1, high: Volume2 };

function VolumeIcon({ volume, isSilent }: { volume: number; isSilent: boolean }) {
  const level = isSilent ? 'silent' : volume < 50 ? 'low' : 'high';
  const Icon = VOLUME_ICONS[level];
  return (
    <IconSwap id={level}>
      <Icon size={18} />
    </IconSwap>
  );
}

/**
 * Volume of the playing app only (AIMP, Spotify, a browser), so the music can be turned down
 * without turning down Discord or a game. Same look as the device slider.
 */
function AppVolumeControl({ app }: { app: ReturnType<typeof useAppVolume> }) {
  const { t } = useLang();
  const state = app.state;
  if (!state) return null;
  const volume = state.volume;
  return (
    <div className="volume">
      <div className="volume-row">
        <Pressable
          scale
          className={`round-button ${state.muted ? 'round-button-off' : ''}`}
          onClick={() => void app.toggleMute()}
          aria-label={state.muted ? t('media.unmute') : t('media.mute')}
        >
          <VolumeIcon volume={volume} isSilent={state.muted || volume === 0} />
        </Pressable>
        <input
          className="slider"
          type="range"
          min={0}
          max={100}
          value={volume}
          style={{ '--fill': `${volume}%` } as React.CSSProperties}
          onChange={event => app.setVolume(Number(event.target.value))}
          aria-label={t('media.appVolume', { app: appLabel(state.app) })}
        />
        <span className="volume-value">{volume}</span>
      </div>
      <div className="card-sub">{t('media.appVolume', { app: appLabel(state.app) })}</div>
    </div>
  );
}

export function VolumeCard({ audio }: { audio: AudioOutput | null | undefined }) {
  if (!audio?.defaultPlaybackDevice) return null;
  return (
    <section className="card">
      <VolumeControl audio={audio} />
      <Mixer />
    </section>
  );
}

/** Several apps with media (AIMP and a browser tab): shows the next one. */
export function MediaSwitch({ media }: { media: MediaOutput | null | undefined }) {
  const { t } = useLang();
  const session = shownSession(media, useFollowedApp());
  const sessions = media?.allSessions ?? [];
  if (!session || sessions.length < 2) return null;
  const next = sessions[(sessions.findIndex(item => item.sessionId === session.sessionId) + 1) % sessions.length];
  return (
    <Pressable className="card-action media-switch" onClick={() => followApp(next.sessionId)} title={t('media.switchApp', { app: appLabel(next.sessionId) })}>
      <ArrowLeftRight size={12} /> {appLabel(next.sessionId)}
    </Pressable>
  );
}

export interface PlayerProps {
  media: MediaOutput | null | undefined;
  audio: AudioOutput | null | undefined;
  /** What the PC plays (useSpectrum), drawn under the title while the music plays. */
  bands?: number[] | null;
}

/** What plays; null when nothing does. */
export function usePlayer({ media, audio, bands = null }: PlayerProps) {
  const session = shownSession(media, useFollowedApp());
  const timeline = useTimeline(session);
  const art = useAlbumArt(session);
  // The slider follows the playing app; without one Windows can see, the speakers' volume.
  const appVolume = useAppVolume(session ? `${session.sessionId}|${session.title}` : null);
  return media && session ? { media, audio, bands, session, timeline, art, appVolume } : null;
}

export type Player = NonNullable<ReturnType<typeof usePlayer>>;

/** The cover, blurred, behind the player. */
export function Backdrop({ art }: { art: string | null }) {
  return (
    <AnimatePresence>
      {art && (
        <motion.img key={art.slice(-32)} src={art} alt="" className="media-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 0.32 }} exit={{ opacity: 0 }} />
      )}
    </AnimatePresence>
  );
}

/** The cover, with the title beside or under it. */
export function Track({ player: { art, bands, session } }: { player: Player }) {
  const { t } = useLang();
  // A file without a cover or an artist (a mix you just exported) shows the player instead.
  const appIcon = useExeIcon(appLabel(session.sessionId));
  return (
    <div className="media-head">
      <div className="media-art">
        <AnimatePresence mode="wait">
          {art ? (
            <motion.img key={art.slice(-32)} src={art} alt="" initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={bouncy} />
          ) : (
            <motion.span key="placeholder" className="media-art-placeholder" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              {appIcon ? <img src={appIcon} alt="" className="media-art-app" /> : <Music2 size={24} />}
            </motion.span>
          )}
        </AnimatePresence>
      </div>
      <div className="media-meta">
        <Marquee className="media-title">{session.title ?? t('bar.unknownTrack')}</Marquee>
        <Marquee className="card-sub">{session.artist || appLabel(session.sessionId)}</Marquee>
        <Spectrum bands={session.isPlaying ? bands : null} count={24} isPlaying={session.isPlaying ?? false} className="media-spectrum" />
      </div>
    </div>
  );
}

/** Seek bar, buttons, and the volume of this app and the others. `children`: more buttons. */
export function Controls({ player: { media, audio, session, timeline, appVolume }, children }: { player: Player; children?: ReactNode }) {
  const { t } = useLang();
  return (
    <>
      {timeline.duration > 0 && <SeekBar timeline={timeline} />}
      <div className="media-controls">
        <SkipButton to="previous" onClick={() => media.previous({ sessionId: session.sessionId })} />
        <Pressable className="round-button round-button-big" scale={emphasisScale} onClick={() => media.togglePlayPause({ sessionId: session.sessionId })} aria-label={session.isPlaying ? t('media.pause') : t('media.play')}>
          <IconSwap id={session.isPlaying ? 'pause' : 'play'}>{session.isPlaying ? <Pause size={22} /> : <Play size={22} />}</IconSwap>
        </Pressable>
        <SkipButton to="next" onClick={() => media.next({ sessionId: session.sessionId })} />
        {children}
      </div>
      <div className="media-volume">{appVolume.state ? <AppVolumeControl app={appVolume} /> : <VolumeControl audio={audio} />}</div>
      <Mixer exclude={appVolume.state?.app ?? null} />
    </>
  );
}

/** Its icon goes out where it points to, and comes in on the other side. */
function SkipButton({ to, onClick }: { to: 'previous' | 'next'; onClick: () => void }) {
  const { t } = useLang();
  const [clicks, setClicks] = useState(0);
  const Icon = to === 'next' ? SkipForward : SkipBack;
  const way = to === 'next' ? 22 : -22;
  function skip() {
    setClicks(clicks + 1);
    onClick();
  }
  return (
    <Pressable className="round-button skip-button" scale onClick={skip} aria-label={t(`media.${to}`)}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={clicks} initial={{ x: -way, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: way, opacity: 0 }} transition={roll}>
          <Icon size={18} />
        </motion.span>
      </AnimatePresence>
    </Pressable>
  );
}

function SeekBar({ timeline }: { timeline: Timeline }) {
  const { t } = useLang();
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
        aria-label={t('media.position')}
        title={timeline.canSeek ? undefined : t('media.noSeek')}
      />
      <div className="seek-times">
        <span>{formatTime(shown)}</span>
        <span>{formatTime(timeline.duration)}</span>
      </div>
    </div>
  );
}

type Session = MediaSession;

interface Timeline {
  /** Live position in seconds, ticked locally between helper reads. */
  position: number;
  /** The same, worked out at the moment it is called. */
  exact: () => number;
  duration: number;
  /** 1 is normal speed. */
  rate: number;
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

/** How often to re-read the real position when the media watch is not running. */
const TIMELINE_REFRESH_MS = 5000;

/**
 * Real playback position. Windows only reports "position at last update", and browsers
 * rarely update it, so the provider value can be minutes old. `windland media timeline` reads the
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

  // Pushed by `windland media watch` on every change; polling below only runs without it.
  const watch = useMediaWatch();
  const watchLive = !watch.failed && watch.timeline !== null;
  useEffect(() => {
    const line = watch.timeline;
    if (!line?.ok || line.duration === undefined) return;
    setAnchor({ position: line.position ?? 0, at: line.at, duration: line.duration, rate: line.rate ?? 1, canSeek: line.canSeek ?? false });
    setNow(Date.now());
  }, [watch.timeline]);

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
        console.warn('[windland] media helper unavailable, using provider timeline', error);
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

  // Without the watch: re-read on song change, play/pause, and periodically.
  useEffect(() => {
    if (!watchLive) void refresh();
  }, [refresh, sessionKey, playing, watchLive]);

  useEffect(() => {
    if (!sessionKey || watchLive) return;
    const id = window.setInterval(() => void refresh(), TIMELINE_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [refresh, sessionKey, watchLive]);

  // Smooth local ticking between reads.
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [playing]);

  const positionAt = useCallback(
    (moment: number) => {
      const elapsed = playing ? ((moment - anchor.at) / 1000) * anchor.rate : 0;
      return Math.min(anchor.duration, Math.max(0, anchor.position + elapsed));
    },
    [anchor, playing],
  );
  const exact = useCallback(() => positionAt(Date.now()), [positionAt]);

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

  return { position: positionAt(now), exact, duration: anchor.duration, rate: anchor.rate, canSeek: anchor.canSeek, seek };
}
