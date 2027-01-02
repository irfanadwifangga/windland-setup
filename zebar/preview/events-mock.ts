/**
 * Fake '@tauri-apps/api/event' for the preview: the pages talk to each other over a
 * BroadcastChannel, so the launcher in one tab reaches the toasts in another.
 */
type Listener = (event: { payload: unknown }) => void;

const channel = new BroadcastChannel('windland-preview');
const listeners = new Map<string, Set<Listener>>();
const deliver = ({ name, payload }: { name: string; payload: unknown }) => listeners.get(name)?.forEach(listener => listener({ payload }));
channel.onmessage = event => deliver(event.data);

export async function emit(name: string, payload?: unknown) {
  channel.postMessage({ name, payload });
  deliver({ name, payload });
}

export async function listen(name: string, listener: Listener) {
  const set = listeners.get(name) ?? new Set();
  listeners.set(name, set.add(listener));
  return () => set.delete(listener);
}
