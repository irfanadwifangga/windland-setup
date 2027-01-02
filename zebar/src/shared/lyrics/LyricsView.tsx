import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { formatTime } from '../duration';
import { useLang, type Key } from '../i18n';
import { lineAt, speedNear, toLyrics, toSong, withIntro, type Anchor } from './timing';
import type { Lyrics, Match, Song } from './useLyrics';
import './lyrics.css';

/** What the lyrics need to know about the song that plays. */
export interface Playback {
  playing: boolean;
  rate: number;
  canSeek: boolean;
  /** The position at this moment, in seconds. */
  exact: () => number;
  seek: (seconds: number) => void;
}

/** A line lights up this much before it is sung, so you can read along. */
const AHEAD_S = 0.2;
/** You click this much after the line has started. */
const REACTION_S = 0.25;
/** After scrolling yourself it stays there this long. */
const STAYS_MS = 4000;
/** Lengths that differ by more are another recording. */
const OTHER_LENGTH_S = 3;
const SEARCH_AFTER_MS = 600;
/** Named when it was only for Japanese. */
const LATIN_KEY = 'windland:lyrics:romaji';
const PROBLEMS: Record<string, Key> = { 'lyrics-offline': 'lyrics.offline', 'lyrics-busy': 'lyrics.busy' };

/**
 * The lyrics of what plays, line by line (from LRCLIB). A click on a line goes there. For a cover
 * that runs differently, "adjust" turns the clicks into "this line is sung now" (see timing.ts).
 * `onClose`: there are none, and you are done looking for them.
 */
export function LyricsView({ song, lyrics, playback, onClose }: { song: Song; lyrics: Lyrics; playback: Playback; onClose: () => void }) {
  const { t } = useLang();
  const [mode, setMode] = useState<'follow' | 'adjust' | 'pick'>('follow');
  const [wantsLatin, setWantsLatin] = useState(() => localStorage.getItem(LATIN_KEY) !== '0');
  const { match, anchors } = lyrics;
  useEffect(() => setMode('follow'), [song.title, song.artist]);

  if (lyrics.isLoading) return <p className="lyrics lyrics-message">{t('lyrics.loading')}</p>;
  if (lyrics.error !== null) {
    return (
      <div className="lyrics lyrics-message">
        <p>{t(PROBLEMS[lyrics.error] ?? 'lyrics.error', { reason: lyrics.error })}</p>
        <button className="lyrics-button" onClick={lyrics.retry}>
          {t('lyrics.retry')}
        </button>
      </div>
    );
  }
  if (!match || mode === 'pick') return <Picker lyrics={lyrics} onDone={() => (match ? setMode('follow') : onClose())} />;

  const hasLatin = match.lines.some(line => line.latin);
  function toggleLatin() {
    localStorage.setItem(LATIN_KEY, wantsLatin ? '0' : '1');
    setWantsLatin(!wantsLatin);
  }

  const isOtherLength = lyrics.seconds > 0 && Math.abs(match.duration - lyrics.seconds) > OTHER_LENGTH_S;
  const speed = speedNear(playback.exact(), anchors);
  const hint = !match.synced
    ? t('lyrics.untimed')
    : mode === 'adjust'
      ? anchors.length === 0
        ? t('lyrics.adjustHint')
        : speed === 1
          ? t('lyrics.adjusted')
          : t('lyrics.tempo', { percent: Math.round(speed * 100) })
      : isOtherLength && anchors.length === 0
        ? t('lyrics.otherLength', { time: formatTime(match.duration) })
        : null;

  return (
    <div className="lyrics">
      <Lines key={match.id} match={match} anchors={anchors} {...playback} showsLatin={hasLatin && wantsLatin} onAdjust={mode === 'adjust' ? lyrics.adjust : null} />
      <div className="lyrics-foot">
        <span className="lyrics-about">
          <span className="lyrics-name" title={`${match.title} · ${match.artist}`}>
            {t(match.sure ? 'lyrics.name' : 'lyrics.maybe', { title: match.title, artist: match.artist })}
          </span>
          {hint && <span className="lyrics-hint">{hint}</span>}
        </span>
        {mode === 'follow' && hasLatin && (
          <button className="lyrics-button" aria-pressed={wantsLatin} onClick={toggleLatin} title={t('lyrics.latinHint')}>
            {t('lyrics.latin')}
          </button>
        )}
        {mode === 'adjust' && anchors.length > 0 && (
          <button className="lyrics-button" onClick={lyrics.reset}>
            {t('lyrics.reset')}
          </button>
        )}
        {match.synced && (
          <button className="lyrics-button" aria-pressed={mode === 'adjust'} onClick={() => setMode(mode === 'adjust' ? 'follow' : 'adjust')}>
            {t(mode === 'adjust' ? 'lyrics.done' : 'lyrics.adjust')}
          </button>
        )}
        {mode === 'follow' && (
          <button className="lyrics-button" onClick={() => setMode('pick')}>
            {t('lyrics.change')}
          </button>
        )}
      </div>
    </div>
  );
}

interface LinesProps extends Playback {
  match: Match;
  anchors: Anchor[];
  /** Large, with the Japanese or Korean under it. */
  showsLatin: boolean;
  /** Takes the clicks while the lyrics are being adjusted. */
  onAdjust: ((anchor: Anchor) => void) | null;
}

/** On its own, because the card around it is drawn again with every move of the visualizer. */
const Lines = memo(function Lines({ match, anchors, showsLatin, onAdjust, playing, rate, canSeek, exact, seek }: LinesProps) {
  const { t } = useLang();
  const { synced } = match;
  const lines = useMemo(() => (synced ? withIntro(match.lines) : match.lines), [match.lines, synced]);
  const [now, setNow] = useState(-1);
  const list = useRef<HTMLDivElement>(null);
  const scrolledAt = useRef(0);

  // Wakes up when the next line starts, and once a second in case the song jumped.
  useEffect(() => {
    if (!synced) return;
    let timer = 0;
    const look = () => {
      const position = exact() + AHEAD_S;
      const index = lineAt(lines, toLyrics(position, anchors));
      setNow(index);
      const next = lines[index + 1];
      const wait = playing && next ? ((toSong(next.at, anchors) - position) / (rate || 1)) * 1000 : 1000;
      timer = window.setTimeout(look, Math.min(1000, Math.max(30, wait + 5)));
    };
    look();
    return () => window.clearTimeout(timer);
  }, [lines, synced, anchors, playing, rate, exact]);

  // The line that is sung stays in the middle, unless you look for another one.
  const isFirst = useRef(true);
  useEffect(() => {
    const box = list.current;
    const line = box?.children[Math.max(0, now)] as HTMLElement | undefined;
    if (!box || !line || !synced || Date.now() - scrolledAt.current < STAYS_MS) return;
    box.scrollTo({ top: line.offsetTop - (box.clientHeight - line.offsetHeight) / 2, behavior: isFirst.current ? 'instant' : 'smooth' });
    isFirst.current = false;
  }, [now, synced, showsLatin]);

  const onLine = (index: number) => {
    if (onAdjust) onAdjust({ song: exact() - REACTION_S, line: lines[index].at });
    else if (canSeek) seek(Math.max(0, toSong(lines[index].at, anchors)));
    scrolledAt.current = 0;
  };
  const isClickable = synced && (onAdjust !== null || canSeek);

  return (
    <div ref={list} className={`lyrics-lines ${onAdjust ? 'lyrics-adjusting' : ''} ${synced ? '' : 'lyrics-plain'}`} onWheel={() => (scrolledAt.current = Date.now())}>
      {lines.map((line, index) => (
        <button
          key={index}
          className={`lyrics-line ${!synced ? '' : index === now ? 'lyrics-line-now' : index < now ? 'lyrics-line-past' : ''}`}
          disabled={!isClickable}
          onClick={() => onLine(index)}
          aria-current={synced && index === now}
          title={isClickable && !onAdjust ? t('lyrics.jump') : undefined}
        >
          {synced && !line.text ? (
            index === now && lines[index + 1] ? <CountIn from={line.at} to={lines[index + 1].at} position={() => toLyrics(exact(), anchors)} /> : '♪'
          ) : showsLatin && line.latin ? (
            <>
              {line.latin}
              <small>{line.text}</small>
            </>
          ) : (
            line.text || '\u00a0'
          )}
        </button>
      ))}
    </div>
  );
});

const DOTS = [0, 1, 2];
const COUNT_EVERY_MS = 100;

/** Three dots that fill up until somebody sings again. All times in seconds of the original. */
function CountIn({ from, to, position }: { from: number; to: number; position: () => number }) {
  const [part, setPart] = useState(0);
  const now = useRef(position);
  now.current = position;
  useEffect(() => {
    const look = () => setPart((now.current() - from) / (to - from));
    look();
    const id = window.setInterval(look, COUNT_EVERY_MS);
    return () => window.clearInterval(id);
  }, [from, to]);
  return (
    <span className="lyrics-count" role="img" aria-label="♪">
      {DOTS.map(dot => (
        <i key={dot} style={{ opacity: 0.25 + 0.75 * Math.min(1, Math.max(0, part * DOTS.length - dot)) }} />
      ))}
    </span>
  );
}

/** Other lyrics for this song: what was found with its title, or with what you type. */
function Picker({ lyrics, onDone }: { lyrics: Lyrics; onDone: () => void }) {
  const { t } = useLang();
  const [text, setText] = useState('');
  const [found, setFound] = useState<{ text: string; matches: Match[]; error: string | null } | null>(null);
  const typed = text.trim();
  const { search } = lyrics;

  useEffect(() => {
    if (typed.length < 3) return setFound(null);
    let current = true;
    const id = window.setTimeout(async () => {
      const answer = await search(typed);
      if (current) setFound({ text: typed, matches: answer.matches ?? [], error: answer.ok ? null : (answer.error ?? '') });
    }, SEARCH_AFTER_MS);
    return () => {
      current = false;
      window.clearTimeout(id);
    };
  }, [typed]); // eslint-disable-line react-hooks/exhaustive-deps

  const isSearching = typed.length >= 3 && found?.text !== typed;
  const shown = typed.length >= 3 ? (found?.matches ?? []) : lyrics.matches;
  const nothing = isSearching
    ? t('lyrics.loading')
    : found?.error
      ? t(PROBLEMS[found.error] ?? 'lyrics.error', { reason: found.error })
      : t(typed.length >= 3 ? 'lyrics.noneTyped' : 'lyrics.none');

  return (
    <div className="lyrics">
      <label className="lyrics-search">
        <Search size={14} aria-hidden />
        <input
          value={text}
          onChange={event => setText(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Escape') return;
            event.stopPropagation(); // back, and the panel stays
            onDone();
          }}
          placeholder={t('lyrics.search')}
          spellCheck={false}
          autoFocus
        />
      </label>
      <div className="lyrics-found">
        {shown.length === 0 && <p className="lyrics-message">{nothing}</p>}
        {shown.map(match => (
          <button
            key={match.id}
            className="lyrics-match"
            aria-current={match.id === lyrics.match?.id}
            onClick={() => {
              lyrics.pick(match, shown, typed.length >= 3 ? typed : undefined);
              if (lyrics.match) onDone();
            }}
          >
            <span className="lyrics-match-text">
              <span className="lyrics-match-title">{match.title}</span>
              <span className="lyrics-hint">
                {match.artist} · {formatTime(match.duration)}
                {!match.synced && ` · ${t('lyrics.withoutTimes')}`}
              </span>
            </span>
            {match.id === lyrics.match?.id && <Check size={14} aria-hidden />}
          </button>
        ))}
      </div>
      <div className="lyrics-foot">
        <span className="lyrics-about">
          <span className="lyrics-hint">{lyrics.seconds > 0 ? t('lyrics.length', { time: formatTime(lyrics.seconds) }) : t('lyrics.source')}</span>
        </span>
        <button className="lyrics-button" onClick={onDone}>
          {t('lyrics.back')}
        </button>
      </div>
    </div>
  );
}
