import { runScript } from './scripts';

/** Keybindings read live from the GlazeWM config (`windland keys list`), by section. */
export interface KeyItem {
  keys: string[];
  commands: string[];
}

export interface KeySection {
  title: string;
  items: KeyItem[];
}

export type KeysResult = { ok: true; sections: KeySection[] } | { ok: false; error: string };

/** The last answer, for a view that must open at its final size. */
let cached: KeysResult | null = null;
export const cachedKeys = () => cached;

export async function loadKeys(): Promise<KeysResult> {
  try {
    cached = await runScript<KeysResult>('keys', ['list']);
  } catch (error) {
    cached ??= { ok: false, error: String(error) };
  }
  return cached;
}

const KEY_NAMES: Record<string, string> = {
  left: '←',
  right: '→',
  up: '↑',
  down: '↓',
  enter: '↵',
  oem_question: '/',
  escape: 'esc',
};

/** "alt+oem_question" -> ["alt", "/"]: what is printed on the keys. */
export const keyNames = (binding: string) => binding.split('+').map(part => KEY_NAMES[part] ?? part);
