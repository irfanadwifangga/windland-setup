import { CalendarDays, Hourglass, RefreshCw, Sparkles } from 'lucide-react';
import { atMoment, elapsed, runsOut, tightest, type ClaudeUsage, type Limit } from './claudeUsage';
import { formatDuration } from './duration';
import { useLang, type Translate } from './i18n';
import { Steady } from './Metrics';
import './claudeLimits.css';

/** From here on a limit is red. */
const HIGH = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export const limitName = ({ kind, model }: Limit, t: Translate) =>
  kind === 'session' ? t('claude.session') : model ? t('claude.weekOf', { model }) : t('claude.week');

/** "07.40", or "Kam 00.00" when that is more than a day away. */
function moment(at: number, now: number, locale: string) {
  const date = new Date(at);
  const time = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return at - now < DAY_MS ? time : `${date.toLocaleDateString(locale, { weekday: 'short' })} ${time}`;
}

/** "Reset 07.40, 1h 55m lagi" */
export function resetText({ resets }: Limit, now: number, t: Translate, locale: string) {
  if (resets === null) return '';
  const time = moment(resets, now, locale);
  const left = resets - now;
  return left < DAY_MS ? t('claude.resetIn', { time, left: formatDuration(Math.max(1, Math.round(left / 60_000)) * 60) }) : t('claude.reset', { time });
}

/** In the bar: the limit you will run into first. */
export function ClaudeStat({ usage }: { usage: ClaudeUsage }) {
  const { t, locale } = useLang();
  const now = Date.now();
  const limit = tightest(usage.limits.map(limit => atMoment(limit, now)));
  if (!limit || limit.used === 0) return null;
  return (
    <span className={`stat ${limit.used >= HIGH ? 'stat-high' : ''}`} title={`Claude · ${limitName(limit, t)} · ${resetText(limit, now, t, locale)}`}>
      <Sparkles size={14} />
      <Steady widest="100%">{limit.used}%</Steady>
    </span>
  );
}

/**
 * In the system panel: every limit of the Claude plan. The mark on a meter is how much of its time
 * has gone: as long as the color stays left of it, the limit lasts.
 */
export function ClaudeLimits({ usage, onRefresh }: { usage: ClaudeUsage; onRefresh: () => void }) {
  const { t, locale } = useLang();
  const now = Date.now();
  const { limits, at, isAsking, error } = usage;
  if (error === 'claude-missing' || (limits.length === 0 && !isAsking && error === null)) return null;
  const problem = error === null ? null : error === 'claude-no-limits' ? t('claude.none') : t('claude.failed');

  return (
    <div className="drives">
      <div className="claude-head">
        <h3 className="drives-title">Claude</h3>
        <button className={`claude-refresh ${isAsking ? 'claude-asking' : ''}`} onClick={onRefresh} disabled={isAsking} title={t('claude.refresh')} aria-label={t('claude.refresh')}>
          {at !== null && moment(at, at, locale)}
          <RefreshCw size={12} />
        </button>
      </div>
      {limits.map(limit => (
        <Meter key={`${limit.kind} ${limit.model}`} limit={atMoment(limit, now)} now={now} />
      ))}
      {limits.length === 0 && isAsking && <p className="claude-note">{t('claude.asking')}</p>}
      {problem && (
        <p className="claude-note" title={error ?? undefined}>
          {problem}
        </p>
      )}
    </div>
  );
}

function Meter({ limit, now }: { limit: Limit; now: number }) {
  const { t, locale } = useLang();
  const Icon = limit.kind === 'session' ? Hourglass : CalendarDays;
  const gone = elapsed(limit, now);
  const end = runsOut(limit, now);
  return (
    <div className={`drive ${limit.used >= HIGH ? 'drive-full' : ''}`}>
      <div className="drive-head">
        <Icon size={14} />
        <span className="drive-name">{limitName(limit, t)}</span>
        <span className="drive-free">
          <strong>{limit.used}%</strong> {t('claude.used')}
        </span>
      </div>
      <span className="drive-meter" title={t('claude.mark')}>
        <span className="drive-meter-fill" style={{ width: `${limit.used}%` }} />
        {gone !== null && <span className="claude-time" style={{ left: `${gone * 100}%` }} />}
      </span>
      {limit.resets !== null && (
        <p className="claude-note">
          {resetText(limit, now, t, locale)}
          {end !== null && ` · ${t('claude.runsOut', { time: moment(end, now, locale) })}`}
        </p>
      )}
    </div>
  );
}
