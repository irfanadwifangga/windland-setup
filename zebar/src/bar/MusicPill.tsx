import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Music2, Pause } from 'lucide-react';
import type { MediaSession } from 'zebar';
import { useLang } from '../shared/i18n';
import { useAlbumArt } from '../shared/media';
import { bouncy } from '../shared/motion';
import { Pressable } from '../shared/Pressable';
import { hasSound, Spectrum } from '../shared/spectrum';

interface MusicPillProps {
  session: MediaSession | null;
  /** What the PC plays (useSpectrum). */
  bands: number[] | null;
  /** Something else says what plays: the music page, or the island when the track changes. */
  isAway: boolean;
  /** To the music page. */
  onOpen: () => void;
}

/** What plays, beside the clock: only its cover and how it sounds. Point at it for the title. */
export function MusicPill({ session, bands, isAway, onOpen }: MusicPillProps) {
  const art = useAlbumArt(session);
  const { t } = useLang();
  // Windows hears nothing of a player that goes past it (ASIO), so there is no place for it then.
  const [heard, setHeard] = useState<string | null>(null);
  const id = session?.sessionId ?? null;
  useEffect(() => {
    if (id && hasSound(bands)) setHeard(id);
  }, [id, bands]);
  return (
    <AnimatePresence>
      {session && !isAway && (
        <motion.div key="music" className="music-pill-slot" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} transition={bouncy}>
          <Pressable className={`music-pill ${session.isPlaying ? '' : 'music-pill-paused'}`} onClick={onOpen} aria-label={`${t('bar.nowPlaying')}: ${session.title ?? t('bar.unknownTrack')}`}>
            {art ? <img src={art} alt="" /> : <Music2 size={14} />}
            {(!session.isPlaying || heard === id) && (
              <span className="music-pill-sound">{session.isPlaying ? hasSound(bands) && <Spectrum bands={bands} count={4} className="chip-spectrum" /> : <Pause size={12} />}</span>
            )}
            <span className="music-pill-title">
              {session.title ?? t('bar.unknownTrack')}
              {session.artist && <small> · {session.artist}</small>}
            </span>
          </Pressable>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
