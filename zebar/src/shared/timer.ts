import { useCallback, useEffect, useState } from 'react';

/**
 * Focus tools: a Pomodoro cycle, a countdown timer and a stopwatch. Each keeps running on
 * its own and can be paused. State lives in localStorage, so a Zebar restart resumes it.
 *
 * Time is kept as "accumulated + running since": pausing folds the running part into
 * `accumulatedMs` and clears `runningSince`.
 */
export interface Run {
  durationMs: number; // 0 for the stopwatch
  accumulatedMs: number;
  runningSince: number | null;
}

export type Phase = 'focus' | 'break' | 'longBreak';

export interface PomodoroState {
  run: Run | null;
  phase: Phase;
  focusMinutes: number;
  /** Focus periods finished in the current cycle of four (long break after the 4th). */
  cycle: number;
}

export interface CountdownState {
  run: Run | null;
  minutes: number;
}

export interface StopwatchState {
  run: Run | null;
  laps: number[];
}

export type Tool = 'pomodoro' | 'countdown' | 'stopwatch';

/** Shown in the island for a few seconds when something ends. */
export interface TimerDone {
  /** Translated where it is shown (see i18n.tsx). */
  key: 'focus.doneTimer' | 'focus.doneFocus' | 'focus.doneBreak';
  minutes?: number;
  at: number;
}

interface Saved {
  pomodoro: PomodoroState;
  countdown: CountdownState;
  stopwatch: StopwatchState;
}

const KEY = 'windland:timers';
const SESSIONS_KEY = 'windland:timer:today';
export const BREAK_MINUTES = { break: 5, longBreak: 15 } as const;
export const CYCLE_LENGTH = 4;
const DONE_MS = 8000;

const DEFAULTS: Saved = {
  pomodoro: { run: null, phase: 'focus', focusMinutes: 25, cycle: 0 },
  countdown: { run: null, minutes: 10 },
  stopwatch: { run: null, laps: [] },
};

export function elapsed(run: Run | null, now: number) {
  if (!run) return 0;
  return run.accumulatedMs + (run.runningSince ? now - run.runningSince : 0);
}

export function remaining(run: Run | null, now: number) {
  return run ? Math.max(0, run.durationMs - elapsed(run, now)) : 0;
}

export function progress(run: Run | null, now: number) {
  return run && run.durationMs > 0 ? Math.min(1, elapsed(run, now) / run.durationMs) : 0;
}

const startRun = (durationMs: number, now: number): Run => ({ durationMs, accumulatedMs: 0, runningSince: now });
const pauseRun = (run: Run, now: number): Run => ({ ...run, accumulatedMs: elapsed(run, now), runningSince: null });
const resumeRun = (run: Run, now: number): Run => ({ ...run, runningSince: now });

export function phaseMinutes(state: PomodoroState) {
  return state.phase === 'focus' ? state.focusMinutes : BREAK_MINUTES[state.phase];
}

function load(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null;
    return { ...DEFAULTS, ...saved };
  } catch {
    return DEFAULTS;
  }
}

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function loadSessions(): number {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSIONS_KEY) ?? 'null') as { day: string; count: number } | null;
    return saved?.day === todayKey() ? saved.count : 0;
  } catch {
    return 0;
  }
}

export function useTimers() {
  const [state, setState] = useState<Saved>(load);
  const [sessions, setSessions] = useState(loadSessions);
  const [done, setDone] = useState<TimerDone | null>(null);
  const [now, setNow] = useState(Date.now());

  const update = useCallback((change: (current: Saved) => Saved) => {
    setState(current => {
      const next = change(current);
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // storage unavailable: only a restart loses the timers
      }
      return next;
    });
    setNow(Date.now());
  }, []);

  // "Done" shows in the island for a few seconds.
  useEffect(() => {
    if (!done) return;
    const id = window.setTimeout(() => setDone(null), DONE_MS);
    return () => window.clearTimeout(id);
  }, [done]);

  const anyRunning = Boolean(state.pomodoro.run?.runningSince || state.countdown.run?.runningSince || state.stopwatch.run?.runningSince);

  // Tick (fast enough for the stopwatch's tenths) and finish periods that ran out.
  useEffect(() => {
    if (!anyRunning) return;
    const id = window.setInterval(() => {
      const at = Date.now();
      setNow(at);
      const { pomodoro, countdown } = state;
      // Stop this interval when something finishes; the state change starts a fresh one.
      if (pomodoro.run?.runningSince && remaining(pomodoro.run, at) === 0) {
        window.clearInterval(id);
        finishPhase(at);
      }
      if (countdown.run?.runningSince && remaining(countdown.run, at) === 0) {
        window.clearInterval(id);
        chime();
        setDone({ key: 'focus.doneTimer', minutes: countdown.minutes, at });
        update(s => ({ ...s, countdown: { ...s.countdown, run: null } }));
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [anyRunning, state]);

  /** Focus → (long) break, which starts by itself; break → back to focus, waiting for Start. */
  function finishPhase(at: number, skipped = false) {
    const p = state.pomodoro;
    if (!skipped) chime();
    if (p.phase === 'focus') {
      if (!skipped) {
        const count = loadSessions() + 1;
        try {
          localStorage.setItem(SESSIONS_KEY, JSON.stringify({ day: todayKey(), count }));
        } catch {
          // ignore
        }
        setSessions(count);
      }
      const cycle = p.cycle + 1;
      const phase: Phase = cycle >= CYCLE_LENGTH ? 'longBreak' : 'break';
      if (!skipped) setDone({ key: 'focus.doneFocus', minutes: BREAK_MINUTES[phase], at });
      update(s => ({ ...s, pomodoro: { ...s.pomodoro, phase, cycle, run: startRun(BREAK_MINUTES[phase] * 60_000, at) } }));
    } else {
      if (!skipped) setDone({ key: 'focus.doneBreak', at });
      update(s => ({
        ...s,
        pomodoro: { ...s.pomodoro, phase: 'focus', cycle: s.pomodoro.phase === 'longBreak' ? 0 : s.pomodoro.cycle, run: null },
      }));
    }
  }

  const pomodoro = {
    ...state.pomodoro,
    start: () =>
      update(s => ({ ...s, pomodoro: { ...s.pomodoro, run: startRun(phaseMinutes(s.pomodoro) * 60_000, Date.now()) } })),
    pause: () => update(s => ({ ...s, pomodoro: { ...s.pomodoro, run: s.pomodoro.run && pauseRun(s.pomodoro.run, Date.now()) } })),
    resume: () => update(s => ({ ...s, pomodoro: { ...s.pomodoro, run: s.pomodoro.run && resumeRun(s.pomodoro.run, Date.now()) } })),
    /** Back to the start of a fresh focus period, cycle kept. */
    reset: () => update(s => ({ ...s, pomodoro: { ...s.pomodoro, phase: 'focus', run: null } })),
    skip: () => finishPhase(Date.now(), true),
    setFocusMinutes: (minutes: number) => update(s => ({ ...s, pomodoro: { ...s.pomodoro, focusMinutes: minutes } })),
  };

  const countdown = {
    ...state.countdown,
    start: () => update(s => ({ ...s, countdown: { ...s.countdown, run: startRun(s.countdown.minutes * 60_000, Date.now()) } })),
    pause: () => update(s => ({ ...s, countdown: { ...s.countdown, run: s.countdown.run && pauseRun(s.countdown.run, Date.now()) } })),
    resume: () => update(s => ({ ...s, countdown: { ...s.countdown, run: s.countdown.run && resumeRun(s.countdown.run, Date.now()) } })),
    reset: () => update(s => ({ ...s, countdown: { ...s.countdown, run: null } })),
    setMinutes: (minutes: number) =>
      update(s => ({ ...s, countdown: { ...s.countdown, minutes: Math.min(180, Math.max(1, minutes)) } })),
  };

  const stopwatch = {
    ...state.stopwatch,
    start: () => update(s => ({ ...s, stopwatch: { run: startRun(0, Date.now()), laps: [] } })),
    pause: () => update(s => ({ ...s, stopwatch: { ...s.stopwatch, run: s.stopwatch.run && pauseRun(s.stopwatch.run, Date.now()) } })),
    resume: () => update(s => ({ ...s, stopwatch: { ...s.stopwatch, run: s.stopwatch.run && resumeRun(s.stopwatch.run, Date.now()) } })),
    reset: () => update(s => ({ ...s, stopwatch: { run: null, laps: [] } })),
    lap: () =>
      update(s => ({ ...s, stopwatch: { ...s.stopwatch, laps: [elapsed(s.stopwatch.run, Date.now()), ...s.stopwatch.laps].slice(0, 50) } })),
  };

  return { now, pomodoro, countdown, stopwatch, sessions, done };
}

export type Timers = ReturnType<typeof useTimers>;

/** What the bar chip shows: a running tool first, else a paused one (Pomodoro > timer > stopwatch). */
export function activeTool(timers: Timers): { tool: Tool; run: Run; label: string } | null {
  const { now } = timers;
  const tools: Tool[] = ['pomodoro', 'countdown', 'stopwatch'];
  const withRun = tools.filter(tool => timers[tool].run);
  const tool = withRun.find(t => timers[t].run?.runningSince) ?? withRun[0];
  if (!tool) return null;
  const run = timers[tool].run!;
  return { tool, run, label: formatClock(tool === 'stopwatch' ? elapsed(run, now) : remaining(run, now), tool !== 'stopwatch') };
}

/** "24:59", or "1:02:03" past an hour. Rounds up, so a countdown never shows 0:00 early. */
export function formatClock(ms: number, roundUp = true) {
  const total = roundUp ? Math.ceil(ms / 1000) : Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** Stopwatch: "1:23.4" */
export function formatStopwatch(ms: number) {
  return `${formatClock(ms, false)}.${Math.floor((ms % 1000) / 100)}`;
}

/** Two soft notes, made on the spot (no sound file to ship). */
function chime() {
  try {
    const audio = new AudioContext();
    [660, 880].forEach((frequency, index) => {
      const at = audio.currentTime + index * 0.18;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sine';
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.2, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.6);
      osc.connect(gain).connect(audio.destination);
      osc.start(at);
      osc.stop(at + 0.65);
    });
    window.setTimeout(() => void audio.close(), 1500);
  } catch {
    // no audio: the island still shows it
  }
}
