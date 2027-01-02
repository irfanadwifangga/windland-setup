import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Coffee, Flag, Minus, Pause, Play, Plus, RotateCcw, SkipForward, Timer } from 'lucide-react';
import { Card } from '../../shared/Card';
import { useLang, type Key } from '../../shared/i18n';
import { Pressable } from '../../shared/Pressable';
import { ProgressRing } from '../../shared/ProgressRing';
import { IconSwap } from '../../shared/Swap';
import {
  BREAK_MINUTES,
  CYCLE_LENGTH,
  activeTool,
  elapsed,
  formatClock,
  formatStopwatch,
  phaseMinutes,
  progress,
  remaining,
  type Run,
  type Tool,
  type Timers,
} from '../../shared/timer';

const TABS: { id: Tool; label: Key }[] = [
  { id: 'pomodoro', label: 'focus.pomodoro' },
  { id: 'countdown', label: 'focus.timer' },
  { id: 'stopwatch', label: 'focus.stopwatch' },
];
const FOCUS_PRESETS = [15, 25, 50];
const TIMER_PRESETS = [1, 5, 10, 15, 30, 60];

/** Dashboard page 3: Pomodoro, a countdown timer and a stopwatch, each pausable. */
export function FocusPage({ timers }: { timers: Timers }) {
  const { t } = useLang();
  // Open on the tool the bar chip shows, Pomodoro otherwise.
  const [tab, setTab] = useState<Tool>(() => activeTool(timers)?.tool ?? 'pomodoro');

  return (
    <Card title={t('focus.title')} className="focus-card">
      <div className="segmented" role="tablist">
        {TABS.map(({ id, label }) => (
          <button key={id} role="tab" aria-selected={tab === id} className={`segment ${tab === id ? 'segment-active' : ''}`} onClick={() => setTab(id)}>
            {tab === id && <motion.span layoutId="segment-pill" className="segment-pill" />}
            <span className="segment-label">
              {t(label)}
              {timers[id].run && <span className={`segment-dot ${timers[id].run?.runningSince ? '' : 'segment-dot-paused'}`} />}
            </span>
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={tab}
          className="focus-body"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
        >
          {tab === 'pomodoro' && <PomodoroTab timers={timers} />}
          {tab === 'countdown' && <CountdownTab timers={timers} />}
          {tab === 'stopwatch' && <StopwatchTab timers={timers} />}
        </motion.div>
      </AnimatePresence>
    </Card>
  );
}

function PomodoroTab({ timers }: { timers: Timers }) {
  const { t } = useLang();
  const { pomodoro: p, now, sessions } = timers;
  const isBreak = p.phase !== 'focus';
  const shown = p.run ? remaining(p.run, now) : phaseMinutes(p) * 60_000;

  return (
    <>
      <Dial
        progress={progress(p.run, now)}
        tone={isBreak ? 'break' : 'focus'}
        time={formatClock(shown)}
        caption={
          isBreak ? (
            <>
              <Coffee size={12} /> {p.phase === 'longBreak' ? t('focus.longBreak') : t('focus.break')}
            </>
          ) : (
            <>
              <Timer size={12} /> {t('focus.focus')}
            </>
          )
        }
        paused={Boolean(p.run && !p.run.runningSince)}
      />

      <div className="cycle-dots" aria-label={t('focus.cycle', { done: p.cycle, total: CYCLE_LENGTH })}>
        {Array.from({ length: CYCLE_LENGTH }, (_, i) => (
          <span key={i} className={`cycle-dot ${i < p.cycle ? 'cycle-dot-done' : ''}`} />
        ))}
      </div>

      <Controls run={p.run} onStart={p.start} onPause={p.pause} onResume={p.resume} onReset={p.reset} resetLabel={t('focus.restart')}>
        <Pressable className="focus-icon-button" onClick={p.skip} title={isBreak ? t('focus.skipBreak') : t('focus.skipToBreak')} aria-label={t('focus.skip')}>
          <SkipForward size={15} />
        </Pressable>
      </Controls>

      <div className="focus-options">
        <span className="focus-options-label">{t('focus.length')}</span>
        {FOCUS_PRESETS.map(minutes => (
          <button
            key={minutes}
            className={`focus-chip ${p.focusMinutes === minutes ? 'focus-chip-active' : ''}`}
            onClick={() => p.setFocusMinutes(minutes)}
            disabled={Boolean(p.run) && p.phase === 'focus'}
          >
            {minutes}
          </button>
        ))}
      </div>

      <p className="focus-note">
        {sessions > 0 && t('focus.sessionsToday', { count: sessions })}
        {t('focus.note', { short: BREAK_MINUTES.break, cycle: CYCLE_LENGTH, long: BREAK_MINUTES.longBreak })}
      </p>
    </>
  );
}

function CountdownTab({ timers }: { timers: Timers }) {
  const { t } = useLang();
  const { countdown: c, now } = timers;
  const shown = c.run ? remaining(c.run, now) : c.minutes * 60_000;
  const idle = !c.run;

  return (
    <>
      <Dial
        progress={progress(c.run, now)}
        tone="timer"
        time={formatClock(shown)}
        caption={
          idle ? (
            <span className="dial-adjust">
              <Pressable className="dial-adjust-button" onClick={() => c.setMinutes(c.minutes - 1)} aria-label={t('focus.minus')}>
                <Minus size={12} />
              </Pressable>
              {t('focus.minutes', { n: c.minutes })}
              <Pressable className="dial-adjust-button" onClick={() => c.setMinutes(c.minutes + 1)} aria-label={t('focus.plus')}>
                <Plus size={12} />
              </Pressable>
            </span>
          ) : (
            <>{t('focus.timerOf', { n: c.minutes })}</>
          )
        }
        paused={Boolean(c.run && !c.run.runningSince)}
      />

      <Controls run={c.run} onStart={c.start} onPause={c.pause} onResume={c.resume} onReset={c.reset} resetLabel={t('focus.cancel')} />

      <div className="focus-options">
        {TIMER_PRESETS.map(minutes => (
          <button
            key={minutes}
            className={`focus-chip ${c.minutes === minutes ? 'focus-chip-active' : ''}`}
            onClick={() => c.setMinutes(minutes)}
            disabled={!idle}
          >
            {minutes < 60 ? `${minutes}m` : t('focus.oneHour')}
          </button>
        ))}
      </div>
    </>
  );
}

function StopwatchTab({ timers }: { timers: Timers }) {
  const { t } = useLang();
  const { stopwatch: w, now } = timers;
  const total = elapsed(w.run, now);
  // Lap times: each lap minus the one before it (laps are stored newest first).
  const laps = w.laps.map((at, i) => ({ at, split: at - (w.laps[i + 1] ?? 0), n: w.laps.length - i }));

  return (
    <>
      <Dial progress={(total % 60_000) / 60_000} tone="timer" time={formatStopwatch(total)} caption={t('focus.stopwatch')} paused={Boolean(w.run && !w.run.runningSince)} />

      <Controls run={w.run} onStart={w.start} onPause={w.pause} onResume={w.resume} onReset={w.reset} resetLabel={t('focus.reset')}>
        <Pressable className="focus-icon-button" onClick={w.lap} disabled={!w.run?.runningSince} title={t('focus.lap')} aria-label={t('focus.lap')}>
          <Flag size={15} />
        </Pressable>
      </Controls>

      {laps.length > 0 && (
        <ol className="laps">
          {laps.map(lap => (
            <li key={lap.n}>
              <span>{t('focus.lapN', { n: lap.n })}</span>
              <span>+{formatStopwatch(lap.split)}</span>
              <span>{formatStopwatch(lap.at)}</span>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

function Dial({ progress, tone, time, caption, paused }: { progress: number; tone: 'focus' | 'break' | 'timer'; time: string; caption: ReactNode; paused: boolean }) {
  const { t } = useLang();
  return (
    <div className={`focus-dial focus-dial-${tone} ${paused ? 'focus-dial-paused' : ''}`}>
      <ProgressRing progress={progress} size={168} stroke={6} />
      <div className="focus-dial-text">
        <span className="focus-dial-time">{time}</span>
        <span className="focus-dial-mode">{paused ? t('focus.paused') : caption}</span>
      </div>
    </div>
  );
}

/** Start, or Pause/Resume + reset once something runs. `children` are extra buttons (skip, lap). */
function Controls({
  run,
  onStart,
  onPause,
  onResume,
  onReset,
  resetLabel,
  children,
}: {
  run: Run | null;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onReset: () => void;
  resetLabel: string;
  children?: ReactNode;
}) {
  const { t } = useLang();
  const running = Boolean(run?.runningSince);
  const [resets, setResets] = useState(0);
  function reset() {
    setResets(resets + 1);
    onReset();
  }
  return (
    <div className="focus-actions">
      <Pressable className="focus-icon-button" onClick={reset} disabled={!run} title={resetLabel} aria-label={resetLabel}>
        <span key={resets} className="focus-reset" data-move={resets > 0 ? 'turn' : undefined}>
          <RotateCcw size={15} />
        </span>
      </Pressable>
      <Pressable
        className="focus-main-button"
        onClick={!run ? onStart : running ? onPause : onResume}
        aria-label={!run ? t('focus.start') : running ? t('focus.pause') : t('focus.resume')}
      >
        <IconSwap id={running ? 'pause' : 'play'}>{running ? <Pause size={20} /> : <Play size={20} />}</IconSwap>
      </Pressable>
      {children ?? <span className="focus-icon-spacer" />}
    </div>
  );
}
