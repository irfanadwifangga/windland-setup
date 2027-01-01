import * as zebar from 'zebar';

/**
 * Every helper the bar needs is one program: `windland`, the Rust helper in helper/
 * (installed into ~/.cargo/bin by scripts/install.ps1, or `cargo install --path helper`).
 * It prints one JSON result per call. Allowed subcommands and arguments are locked down in
 * zpack.json (privileges.shellCommands), so keep the two in step.
 */
type Script = 'media' | 'calendar' | 'notifications' | 'keys' | 'idle' | 'volume' | 'quiet' | 'launcher' | 'game' | 'audio' | 'apptime' | 'clipboard' | 'icons' | 'timer' | 'bar';

const RETRY_MS = 100;
const MAX_RETRIES = 50;

/**
 * Zebar opens a widget's page just before it puts the widget on its list, and runs no programs
 * for a widget that is not on it. A page that is quick to load asks too early, and a watch that
 * never started would stay silent until the next reload: so ask again for a few seconds.
 */
async function onceListed<T>(run: () => Promise<T>): Promise<T> {
  for (let retries = 0; ; retries++) {
    try {
      return await run();
    } catch (error) {
      if (retries === MAX_RETRIES || !/Widget with ID .+ not found/.test(String(error))) throw error;
      await new Promise(resolve => window.setTimeout(resolve, RETRY_MS));
    }
  }
}

export async function runScript<T>(script: Script, args: string[]): Promise<T> {
  const result = await onceListed(() => zebar.shellExec('windland', [script, ...args]));
  return JSON.parse(result.stdout.trim()) as T;
}

/** Plays the Windows notification sound (`windland sound notification`); errors are ignored. */
export function playNotificationSound() {
  void zebar.shellExec('windland', ['sound', 'notification']).catch(() => {});
}

/**
 * Starts a long-running helper and hands each JSON line it prints to `onResult`.
 * `windland notifications watch` prints the list whenever it changes, `windland media watch`
 * prints the timeline or the cover whenever Windows reports a change, `windland quiet watch`
 * prints the quiet-mode switch whenever it changes, `windland game watch` runs game mode and
 * prints the game whenever it starts or ends.
 * Returns a stop function. Told to stop, a helper may still print for about a second; those
 * lines are dropped. It also exits by itself when Zebar goes away.
 */
export async function watchScript<T>(
  script: 'notifications' | 'media' | 'quiet' | 'game' | 'audio' | 'apptime' | 'clipboard' | 'timer',
  onResult: (result: T) => void,
  extra: string[] = [],
) {
  const child = await onceListed(() => zebar.shellSpawn('windland', [script, 'watch', ...extra]));
  let stopped = false;
  child.onStdout(line => {
    const text = String(line).trim();
    if (stopped || !text) return;
    try {
      onResult(JSON.parse(text) as T);
    } catch {
      // a partial or non-JSON line: skip it
    }
  });
  return () => {
    stopped = true;
    return child.kill();
  };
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

/**
 * Opens a web link in your browser. `windland browser` finds it itself: after a debloat the
 * Windows https association can point at a removed Edge (see helper/src/browser.rs).
 * Only http(s) is allowed (see zpack.json).
 */
export function openUrl(url: string) {
  return zebar.shellExec('windland', ['browser', url]);
}
