import { useEffect, useState } from 'react';
import { watchScript } from './scripts';

/** One app's time today, from `windland apptime watch`. */
export interface AppTimeEntry {
  /** Exe file name in lower case ("fl64.exe"). */
  exe: string;
  /** The exe's description ("FL Studio"), or its name without .exe. */
  name: string;
  seconds: number;
}

/** The last seven days, from the same watch. */
export interface AppTimeWeek {
  /** Oldest first, today last; days without use have total 0. */
  days: { day: string; total: number; split: number[] }[];
  /** The week's top apps; each day's split has one number per app, then the rest. */
  apps: { exe: string; name: string; seconds: number }[];
  total: number;
}

export interface AppTime {
  day: string;
  /** Seconds of use today, all apps together. */
  total: number;
  /** Most time first, at most eight. */
  apps: AppTimeEntry[];
  /** Apps used a minute or more today, all of them. */
  count: number;
  /** Unix seconds when today's use began, 0 when unknown. */
  started: number;
  week: AppTimeWeek | null;
}

/**
 * Time per app today. The watch runs in the bar so it counts all day, also while the
 * dashboard is closed; it reports once a minute. Only keyboard or mouse time counts.
 */
export function useAppTime(): AppTime | null {
  const [appTime, setAppTime] = useState<AppTime | null>(null);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    watchScript<{ ok: boolean } & Partial<AppTime>>('apptime', result => {
      if (result.ok && result.day) setAppTime({ day: result.day, total: result.total ?? 0, apps: result.apps ?? [], count: result.count ?? 0, started: result.started ?? 0, week: result.week ?? null });
    })
      .then(kill => (cancelled ? kill() : (stop = kill)))
      .catch(() => {});
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
  return appTime;
}
