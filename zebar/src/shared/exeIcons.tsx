import { useSyncExternalStore } from 'react';
import { appIcon } from './apps';
import { runScript } from './scripts';

/**
 * Real app icons by process name, from `windland icons`. Names asked for in the same moment go
 * to the helper together; an answer (an icon or null) is kept for the life of the widget, so
 * each app costs one call. Until then, and for apps without an icon, the generic icon shows.
 */
const icons = new Map<string, string | null>();
const waiting = new Set<string>();
const listeners = new Set<() => void>();
let timer: number | undefined;

const key = (process: string) => process.trim().toLowerCase().replace(/\.exe$/, '');
const VALID = /^[a-z0-9_-]([a-z0-9._ -]{0,58}[a-z0-9._-])?$/;

function request(name: string) {
  if (icons.has(name) || waiting.has(name) || !VALID.test(name)) return;
  waiting.add(name);
  timer ??= window.setTimeout(flush, 30);
}

async function flush() {
  timer = undefined;
  const names = [...waiting].slice(0, 30);
  names.forEach(name => waiting.delete(name));
  if (waiting.size) timer = window.setTimeout(flush, 30);
  try {
    const result = await runScript<{ ok: boolean; icons?: Record<string, string | null> }>('icons', names);
    for (const name of names) icons.set(name, result.ok ? (result.icons?.[name] ?? null) : null);
  } catch {
    for (const name of names) icons.set(name, null);
  }
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The icon's data URL, or undefined while it loads or when the app has none. */
export function useExeIcon(process: string | null | undefined): string | undefined {
  const name = process ? key(process) : '';
  const icon = useSyncExternalStore(subscribe, () => (name ? icons.get(name) : null));
  if (name && icon === undefined) request(name);
  return icon ?? undefined;
}

/** The app's own icon, or the generic one for its kind. */
export function AppIcon({ process, size, className }: { process: string; size: number; className?: string }) {
  const icon = useExeIcon(process);
  if (icon) return <img src={icon} alt="" width={size} height={size} className={`app-icon-img ${className ?? ''}`} draggable={false} />;
  const Icon = appIcon(process);
  return <Icon size={size} className={className} aria-hidden />;
}
