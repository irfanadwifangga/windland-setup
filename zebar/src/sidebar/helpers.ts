import * as zebar from 'zebar';

/**
 * Runs one of the pack's PowerShell helpers (zebar/scripts/*.ps1) and parses its JSON.
 * Allowed scripts and arguments are locked down in zpack.json (privileges.shellCommands).
 */
export async function runScript<T>(script: 'media' | 'quick', args: string[]): Promise<T> {
  const path = scriptPath(script);
  if (!path) throw new Error('Not running inside Zebar');
  const result = await zebar.shellExec('powershell', [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    path,
    ...args,
  ]);
  return JSON.parse(result.stdout.trim()) as T;
}

/** scripts/<name>.ps1 next to dist/, derived from this widget's own HTML path. */
function scriptPath(name: string) {
  try {
    const htmlPath = zebar.currentWidget().htmlPath;
    return htmlPath.replace(/[\\/]dist[\\/][^\\/]+$/, '') + `\\scripts\\${name}.ps1`;
  } catch {
    return null;
  }
}

/** Opens a Windows Settings page, e.g. openSettings('notifications'). */
export function openSettings(page: string) {
  return zebar.shellExec('explorer', `ms-settings:${page}`);
}
