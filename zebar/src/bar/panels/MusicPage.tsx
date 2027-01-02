import { useEffect, useState } from 'react';
import { MicVocal, Music2 } from 'lucide-react';
import type { MediaOutput } from 'zebar';
import { useLang } from '../../shared/i18n';
import { LyricsView } from '../../shared/lyrics/LyricsView';
import { useLyrics } from '../../shared/lyrics/useLyrics';
import { Controls, MediaSwitch, Track, usePlayer, VolumeCard, type Player, type PlayerProps } from '../../shared/player';
import { Pressable } from '../../shared/Pressable';

/**
 * What the music page looks like. A song has its lyrics beside the player. For a video, or a mix of
 * your own, there are none: only the player is left, and the page gets narrow. The bar has this
 * state, because it gives the panel its width.
 */
export function useMusicLook() {
  // The last one stays while the next title is looked up.
  const [hasLyrics, setHasLyrics] = useState(true);
  const [isLooking, setLooking] = useState(false);
  return {
    isPlain: !hasLyrics && !isLooking,
    setHasLyrics,
    /** You asked for the lyrics, so their side is there even if none were found. */
    setLooking,
  };
}

export type MusicLook = ReturnType<typeof useMusicLook>;

interface MusicPageProps extends PlayerProps {
  /** You look at it; it is not only on its way. */
  isHere: boolean;
  look: MusicLook;
}

/** The player, and the lyrics in large print to sing along with. */
export function MusicPage({ isHere, look, ...props }: MusicPageProps) {
  const { t } = useLang();
  const player = usePlayer(props);
  if (!player) {
    return (
      <div className="music-nothing">
        <Music2 size={36} strokeWidth={1.5} aria-hidden />
        <p>{t('media.nothing')}</p>
        <VolumeCard audio={props.audio} />
      </div>
    );
  }
  return <Playing player={player} media={props.media} isHere={isHere} look={look} />;
}

function Playing({ player, media, isHere, look }: { player: Player; media: MediaOutput | null | undefined; isHere: boolean; look: MusicLook }) {
  const { t } = useLang();
  const { session, timeline } = player;
  const { isPlain, setHasLyrics, setLooking } = look;
  const song = { title: session.title ?? '', artist: session.artist ?? '', duration: timeline.duration };
  const canHaveLyrics = song.title !== '';
  const lyrics = useLyrics(song, isHere && canHaveLyrics);

  const isKnown = !canHaveLyrics || !lyrics.isLoading;
  const hasLyrics = lyrics.match !== null;
  useEffect(() => {
    if (isKnown) setHasLyrics(hasLyrics);
  }, [isKnown, hasLyrics, setHasLyrics]);
  // For this song only.
  useEffect(() => () => setLooking(false), [song.title, song.artist, setLooking]);

  return (
    <div className={`music-page ${isPlain ? 'music-page-plain' : ''}`}>
      <section className="music-player">
        <div className="card-title-row">
          <h2 className="card-title">{t('media.nowPlaying')}</h2>
          <MediaSwitch media={media} />
        </div>
        <Track player={player} />
        <Controls player={player}>
          {isPlain && canHaveLyrics && (
            <Pressable className="media-lyrics" onClick={() => setLooking(true)} aria-label={t('lyrics.look')} title={t('lyrics.look')}>
              <MicVocal size={16} />
            </Pressable>
          )}
        </Controls>
      </section>
      {!isPlain && (
        <section className="card music-lyrics" aria-label={t('lyrics.title')}>
          {isHere && canHaveLyrics && (
            <LyricsView
              song={song}
              lyrics={lyrics}
              playback={{ playing: session.isPlaying, rate: timeline.rate, canSeek: timeline.canSeek, exact: timeline.exact, seek: timeline.seek }}
              onClose={() => setLooking(false)}
            />
          )}
        </section>
      )}
    </div>
  );
}
