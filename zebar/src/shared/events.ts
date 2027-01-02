import { useEffect, useState } from 'react';

type Bus = typeof import('@tauri-apps/api/event');

/** Tauri's event bus, which reaches every widget of this pack. The preview has its own (preview/events-mock.ts). */
export async function events() {
  try {
    return await import('@tauri-apps/api/event');
  } catch {
    return null;
  }
}

/** Runs `start` with the bus; what it returns is called at the end. */
export function withBus(start: (bus: Bus) => Promise<() => void>) {
  let stop: (() => void) | undefined;
  let cancelled = false;
  void events()
    .then(bus => (bus ? start(bus) : undefined))
    .then(end => (cancelled ? end?.() : (stop = end)))
    .catch(() => {}); // no event bus
  return () => {
    cancelled = true;
    stop?.();
  };
}

/** Tells the other widgets `value` whenever it changes, and when one that started later asks (useShared). */
export function useBroadcast<T>(name: string, value: T) {
  const text = JSON.stringify(value);
  useEffect(() => {
    const say = (bus: Bus) => bus.emit(name, JSON.parse(text)).catch(() => {});
    return withBus(async bus => {
      await say(bus);
      return bus.listen(`${name}-request`, () => void say(bus));
    });
  }, [name, text]);
}

/** What another widget says with useBroadcast, or `initial` as long as it says nothing. */
export function useShared<T>(name: string, initial: T): T {
  const [value, setValue] = useState(initial);
  useEffect(
    () =>
      withBus(async bus => {
        const stop = await bus.listen<T>(name, event => setValue(event.payload));
        await bus.emit(`${name}-request`);
        return stop;
      }),
    [name],
  );
  return value;
}
