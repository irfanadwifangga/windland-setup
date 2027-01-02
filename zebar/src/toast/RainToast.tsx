import { useEffect } from 'react';
import { CloudRain } from 'lucide-react';
import { useLang } from '../shared/i18n';
import { Marquee } from '../shared/Marquee';
import { playNotificationSound, runScript } from '../shared/scripts';
import { isNews, type Rain } from './rain';

/** A warning is for hours, and BMKG lets everybody ask as often as once a second. */
const ASK_EVERY_MS = 5 * 60 * 1000;
/** Away from the keyboard for this long, you would not see it: once you are back, then. */
const AWAY_S = 2 * 60;
const TRY_AGAIN_MS = 30 * 1000;
/** Not together with everything else that starts with the bar. */
const FIRST_MS = 15 * 1000;
const SAID_KEY = 'windland:rain:said';

type Answer = { ok: boolean; place?: string | null; warning?: Rain | null };

/**
 * Warnings of heavy rain where you are, once each, with the sound. `push` says whether it showed:
 * in quiet mode, or while you are away, it waits as long as the rain does.
 */
export function useRain(push: (rain: Rain, place: string) => boolean) {
  const { lang } = useLang();
  useEffect(() => {
    let clock = 0;
    let nextAsk = 0;
    let answer: Answer = { ok: false };
    const look = async () => {
      if (Date.now() >= nextAsk) {
        nextAsk = Date.now() + ASK_EVERY_MS;
        answer = await runScript<Answer>('rain', ['now', lang]).catch(() => answer);
      }
      const { warning, place } = answer;
      const isWaiting = !!warning && !!place && isNews(warning, Number(localStorage.getItem(SAID_KEY)), Date.now());
      if (isWaiting && !(await isAway()) && push(warning, place)) {
        localStorage.setItem(SAID_KEY, String(warning.until));
        playNotificationSound();
      }
      clock = window.setTimeout(look, isWaiting ? TRY_AGAIN_MS : Math.max(TRY_AGAIN_MS, nextAsk - Date.now()));
    };
    clock = window.setTimeout(look, FIRST_MS);
    return () => window.clearTimeout(clock);
  }, [lang, push]);
}

async function isAway() {
  const idle = await runScript<{ idleSeconds?: number }>('idle', ['seconds']).catch(() => null);
  return (idle?.idleSeconds ?? 0) >= AWAY_S;
}

export function RainContent({ rain, place }: { rain: Rain; place: string }) {
  const { t, locale } = useLang();
  const clock = (at: number) => new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const until = clock(rain.until);
  return (
    <>
      <span className="toast-icon" data-move="rain">
        <CloudRain size={20} />
      </span>
      <span className="toast-text">
        <span className="toast-app">{place} · BMKG</span>
        <Marquee className="toast-title">{rain.event}</Marquee>
        <span className="toast-message">{rain.from > Date.now() ? t('toast.rainFrom', { from: clock(rain.from), until }) : t('toast.rainUntil', { until })}</span>
      </span>
    </>
  );
}
