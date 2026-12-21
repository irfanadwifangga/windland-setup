// Small JSON files under %LOCALAPPDATA%\windland, shared by the scripts in this folder.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Rect } from './ipc';

const DIR = join(process.env.LOCALAPPDATA ?? process.env.TMPDIR ?? '/tmp', 'windland');

/** Zoomed windows (alt+f) and where they came from, so they can be put back. */
export type Zoomed = Record<string, { from: 'tiling' | 'floating'; rect: Rect }>;
export const ZOOM_FILE = join(DIR, 'zoom.json');

/** Windows the last alt+shift+v tiled (retile.ts), so the next press can float them again. */
export const RETILED_FILE = join(DIR, 'retiled.json');

export function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(file: string, value: unknown) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value));
}

/** Window ids are random and closed windows are never reported, so keep only the newest few. */
export const KEEP = 50;
