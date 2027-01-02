import { useState } from 'react';
import { motion } from 'motion/react';
import { Card } from '../../shared/Card';
import { Layers } from 'lucide-react';
import { AppIcon } from '../../shared/exeIcons';
import type { AppTime, AppTimeWeek } from '../../shared/appTime';
import { useLang } from '../../shared/i18n';
import { roll } from '../../shared/motion';

/** Apps with their own slice; the rest share one "other" slice. */
const SLICES = 4;
const DONUT = 112;
const STROKE = 14;

interface Slice {
  key: string;
  name: string;
  exe: string | null;
  seconds: number;
}

/**
 * Overview page, right column: today's time per app as a donut with the total inside, a short
 * summary next to it, and the apps below with bars in the donut's colours.
 */
export function AppTimeCard({ appTime }: { appTime: AppTime | null }) {
  const { t } = useLang();
  const [view, setView] = useState<'today' | 'week'>('today');
  const duration = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    return h > 0 ? t('focus.hm', { h, m }) : t('focus.m', { m });
  };
  const toggle = (
    <span className="apptime-toggle" role="tablist">
      {(['today', 'week'] as const).map(name => (
        <button key={name} role="tab" aria-selected={view === name} className={view === name ? 'apptime-toggle-on' : ''} onClick={() => setView(name)}>
          {view === name && <motion.span layoutId="apptime" className="apptime-toggle-pill" transition={roll} />}
          <span>{t(name === 'today' ? 'apptime.today' : 'apptime.week')}</span>
        </button>
      ))}
    </span>
  );
  if (view === 'week' && appTime?.week) {
    return (
      <Card title={t('apptime.weekTitle')} className="apptime-card" action={toggle}>
        <WeekView week={appTime.week} duration={duration} />
      </Card>
    );
  }

  const total = appTime?.total ?? 0;
  // Under a minute is noise (a quick click on the taskbar, a dialog).
  const apps = (appTime?.apps ?? []).filter(app => app.seconds >= 60);
  if (total < 60 || apps.length === 0) {
    return (
      <Card title={t('apptime.title')} className="apptime-card" action={appTime?.week ? toggle : undefined}>
        <p className="apptime-empty">{t('apptime.empty')}</p>
      </Card>
    );
  }

  const slices: Slice[] = apps.slice(0, SLICES).map(app => ({ key: app.exe, name: app.name, exe: app.exe, seconds: app.seconds }));
  const rest = total - slices.reduce((sum, slice) => sum + slice.seconds, 0);
  const others = Math.max(0, (appTime?.count ?? apps.length) - SLICES);
  if (rest >= 60) slices.push({ key: 'other', name: others > 0 ? t('apptime.otherCount', { n: others }) : t('apptime.other'), exe: null, seconds: rest });

  const top = slices[0];
  const share = (seconds: number) => Math.round((seconds / total) * 100);
  const started = appTime?.started ? new Date(appTime.started * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) : null;

  return (
    <Card title={t('apptime.title')} className="apptime-card" action={appTime?.week ? toggle : undefined}>
      <div className="apptime-top">
        <Donut slices={slices} total={total} label={duration(total)} caption={t('apptime.inUse')} />
        <dl className="apptime-summary">
          <div>
            <dt>{t('apptime.most')}</dt>
            <dd>
              {top.name} <span className="apptime-share">{share(top.seconds)}%</span>
            </dd>
          </div>
          {started && (
            <div>
              <dt>{t('apptime.started')}</dt>
              <dd>{started}</dd>
            </div>
          )}
          <div>
            <dt>{t('apptime.apps')}</dt>
            <dd>{appTime?.count ?? apps.length}</dd>
          </div>
        </dl>
      </div>

      <ol className="apptime-list">
        {slices.map((slice, index) => {
          return (
            <li key={slice.key}>
              <span className={`apptime-dot apptime-color-${index}`} />
              {slice.exe ? <AppIcon process={slice.exe} size={14} className="apptime-icon" /> : <Layers size={14} className="apptime-icon" aria-hidden />}
              <span className="apptime-name">{slice.name}</span>
              <span className="apptime-bar">
                <span className={`apptime-color-${index}`} style={{ width: `${Math.max(3, (slice.seconds / top.seconds) * 100)}%` }} />
              </span>
              <span className="apptime-time">{duration(slice.seconds)}</span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

/** Seven stacked bars (the week's top apps in the donut's colours, the rest in grey), a
 * short summary, and the top apps with their week totals. */
function WeekView({ week, duration }: { week: AppTimeWeek; duration: (seconds: number) => string }) {
  const { t, locale } = useLang();
  const max = Math.max(...week.days.map(day => day.total), 1);
  const used = week.days.filter(day => day.total >= 60);
  const busiest = used.reduce<(typeof week.days)[number] | null>((best, day) => (!best || day.total > best.total ? day : best), null);
  const weekday = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(locale, { weekday: 'short' });
  const top = week.apps[0]?.seconds ?? 1;
  return (
    <>
      <div className="apptime-week">
        {week.days.map((day, index) => (
          <div key={day.day} className={`apptime-week-day ${index === week.days.length - 1 ? 'apptime-week-today' : ''}`} title={`${weekday(day.day)} \u00b7 ${duration(day.total)}`}>
            <div className="apptime-week-bar" style={{ height: `${(day.total / max) * 100}%` }}>
              {day.split.map((seconds, slice) =>
                seconds > 0 ? (
                  <span
                    key={slice}
                    className={`apptime-color-${slice < week.apps.length ? slice : 4}`}
                    style={{ height: `${(seconds / Math.max(day.total, 1)) * 100}%` }}
                  />
                ) : null,
              )}
            </div>
            <span className="apptime-week-label">{weekday(day.day)}</span>
          </div>
        ))}
      </div>
      <dl className="apptime-summary apptime-week-summary">
        <div>
          <dt>{t('apptime.weekTotal')}</dt>
          <dd>{duration(week.total)}</dd>
        </div>
        <div>
          <dt>{t('apptime.perDay')}</dt>
          <dd>{duration(used.length ? week.total / used.length : 0)}</dd>
        </div>
        {busiest && (
          <div>
            <dt>{t('apptime.busiest')}</dt>
            <dd>{weekday(busiest.day)}</dd>
          </div>
        )}
      </dl>
      <ol className="apptime-list">
        {week.apps.map((app, index) => (
          <li key={app.exe}>
            <span className={`apptime-dot apptime-color-${index}`} />
            <AppIcon process={app.exe} size={14} className="apptime-icon" />
            <span className="apptime-name">{app.name}</span>
            <span className="apptime-bar">
              <span className={`apptime-color-${index}`} style={{ width: `${Math.max(3, (app.seconds / top) * 100)}%` }} />
            </span>
            <span className="apptime-time">{duration(app.seconds)}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

function Donut({ slices, total, label, caption }: { slices: Slice[]; total: number; label: string; caption: string }) {
  const radius = (DONUT - STROKE) / 2;
  const circumference = 2 * Math.PI * radius;
  // A small gap between slices, only when there is more than one.
  const gap = slices.length > 1 ? 2 : 0;
  let offset = 0;
  return (
    <div className="apptime-donut" style={{ width: DONUT, height: DONUT }}>
      <svg width={DONUT} height={DONUT} viewBox={`0 0 ${DONUT} ${DONUT}`} aria-hidden>
        <circle cx={DONUT / 2} cy={DONUT / 2} r={radius} className="apptime-donut-track" strokeWidth={STROKE} fill="none" />
        {slices.map((slice, index) => {
          const length = (slice.seconds / total) * circumference;
          const dash = Math.max(0, length - gap);
          const circle = (
            <circle
              key={slice.key}
              cx={DONUT / 2}
              cy={DONUT / 2}
              r={radius}
              fill="none"
              strokeWidth={STROKE}
              className={`apptime-stroke apptime-color-${index}`}
              strokeDasharray={`${dash} ${circumference - dash}`}
              strokeDashoffset={-offset}
              transform={`rotate(-90 ${DONUT / 2} ${DONUT / 2})`}
            />
          );
          offset += length;
          return circle;
        })}
      </svg>
      <div className="apptime-donut-text">
        <span className="apptime-donut-total">{label}</span>
        <span className="apptime-donut-caption">{caption}</span>
      </div>
    </div>
  );
}
