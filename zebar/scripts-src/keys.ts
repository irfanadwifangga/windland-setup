/**
 * Keybindings from the GlazeWM config, for the bar's cheatsheet (alt+/).
 *
 * Usage:  bun scripts/keys.js list
 * Output: { ok, sections: [{ title, items: [{ keys: string[], commands: string[] }] }] }
 *
 * Reads %GLAZEWM_CONFIG_PATH% (falls back to ~/.glzr/glazewm/config.yaml) and walks the
 * top-level `keybindings:` block line by line. Section titles come from the config's own
 * `# --- Name ---` comments, which a YAML parser would drop.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parse } from './keysParse';

function print(value: unknown): never {
  process.stdout.write(JSON.stringify(value));
  process.exit(0);
}

const path = process.env.WINDLAND_GLAZEWM_CONFIG ?? process.env.GLAZEWM_CONFIG_PATH ?? join(homedir(), '.glzr', 'glazewm', 'config.yaml');
if (process.argv[2] !== 'list') print({ ok: false, error: 'unknown action' });
if (!existsSync(path)) print({ ok: false, error: 'no-config' });
try {
  print({ ok: true, sections: parse(readFileSync(path, 'utf8')) });
} catch (error) {
  print({ ok: false, error: (error as Error).message });
}
