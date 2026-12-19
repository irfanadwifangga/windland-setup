import * as zebar from 'zebar';

/**
 * Runs one of the pack's helper scripts and parses its JSON output.
 *  - media:    scripts/media.ps1 via Windows PowerShell 5.1 (needs WinRT)
 *  - calendar, notifications: scripts/<name>.js via bun (bundled, no node_modules needed)
 * Allowed scripts and arguments are locked down in zpack.json (privileges.shellCommands).
 */
export async function runScript<T>(script: 'media' | 'calendar' | 'notifications', args: string[]): Promise<T> {
  const dir = scriptsDir();
  if (!dir) throw new Error('Not running inside Zebar');

  const result =
    script === 'media'
      ? await zebar.shellExec('powershell', [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          `${dir}\\media.ps1`,
          ...args,
        ])
      : await zebar.shellExec('bun', [`${dir}\\${script}.js`, ...args]);

  return JSON.parse(result.stdout.trim()) as T;
}

/** The pack's scripts/ folder, derived from this widget's own HTML path (…\dist\bar.html). */
function scriptsDir() {
  try {
    const htmlPath = zebar.currentWidget().htmlPath;
    return htmlPath.replace(/[\\/]dist[\\/][^\\/]+$/, '') + '\\scripts';
  } catch {
    return null;
  }
}

/** Opens the Windows notification center (Action Center). */
export function openNotificationCenter() {
  return zebar.shellExec('explorer', 'ms-actioncenter:');
}

/** Starts (or brings up) an app by its AppUserModelID, the way Start menu tiles do. */
export function openApp(appUserModelId: string) {
  return zebar.shellExec('explorer', `shell:AppsFolder\\${appUserModelId}`);
}

/**
 * Opens what a notification points at: its web link (web notifications) or else its app.
 * Returns false when there is nothing to open.
 */
export function openNotificationTarget(item: { launch: string | null; appId: string | null }) {
  const action = item.launch?.match(/^https?:\/\//i) ? openUrl(item.launch) : item.appId ? openApp(item.appId) : null;
  if (!action) return false;
  void action.catch(() => {});
  return true;
}

/** Opens a web link in the default browser. Only http(s) is allowed (see zpack.json). */
export function openUrl(url: string) {
  return zebar.shellExec('explorer', url);
}
