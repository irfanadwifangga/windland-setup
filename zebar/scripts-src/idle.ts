/**
 * Seconds since the last keyboard or mouse input (Windows GetLastInputInfo), for the
 * eye-break reminder: time away from the screen counts as a break.
 *
 * Usage:  bun scripts/idle.js seconds
 * Output: { ok, idleSeconds }
 */
import { dlopen, FFIType, ptr } from 'bun:ffi';

function print(value: unknown): never {
  process.stdout.write(JSON.stringify(value));
  process.exit(0);
}

if (process.argv[2] !== 'seconds') print({ ok: false, error: 'unknown action' });

try {
  const user32 = dlopen('user32.dll', { GetLastInputInfo: { args: [FFIType.ptr], returns: FFIType.bool } });
  const kernel32 = dlopen('kernel32.dll', { GetTickCount: { args: [], returns: FFIType.u32 } });

  // LASTINPUTINFO { UINT cbSize; DWORD dwTime; }
  const info = new Uint32Array([8, 0]);
  if (!user32.symbols.GetLastInputInfo(ptr(info))) print({ ok: false, error: 'GetLastInputInfo failed' });
  const now = kernel32.symbols.GetTickCount();
  const idleMs = (now - info[1]) >>> 0; // both wrap every ~49 days
  print({ ok: true, idleSeconds: Math.floor(idleMs / 1000) });
} catch (error) {
  print({ ok: false, error: (error as Error).message });
}
