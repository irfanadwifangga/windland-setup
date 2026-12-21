// alt+shift+v: tile every floating window on the focused workspace (zoomed with alt+f, floated
// with alt+v, or opened floating), except apps that float because of a window rule (WezTerm,
// Steam, ... see window_rules in config.yaml). Press again to put them back as they were.
// Run by GlazeWM: shell-exec --hide-window bun %GLAZEWM_CONFIG_PATH%\..\retile.ts
// Run by hand (`bun retile.ts`) to see what it does.
import { connect, windowsIn, type Node, type Rect } from './ipc';
import { floatsByRule, loadFloatingRules } from './rules';
import { RETILED_FILE, ZOOM_FILE, readJson, writeJson, type Zoomed } from './state';

/** What the last press tiled, so the next press can float it again. */
type Retiled = Record<string, { rect: Rect; zoom?: Zoomed[string] }>;

const send = await connect();
const { workspaces } = (await send('query workspaces')) as { workspaces: (Node & { hasFocus?: boolean })[] };
const workspace = workspaces.find((w) => w.hasFocus) ?? workspaces[0];
const windows = workspace ? windowsIn(workspace) : [];
const rules = loadFloatingRules();
const zoomed = readJson<Zoomed>(ZOOM_FILE, {});
const label = (win: Node) => `${win.processName ?? '?'} (${win.id.slice(0, 8)})`;
const command = (win: Node, cmd: string) =>
  send(`command --id ${win.id} ${cmd}`).catch((error: Error) => console.log(`  ${label(win)}: ${cmd} failed: ${error.message}`));

const floating = windows.filter((win) => win.state?.type === 'floating');
const toTile = floating.filter((win) => !floatsByRule(win, rules));
for (const win of floating) if (!toTile.includes(win)) console.log(`keep floating (rule)  ${label(win)}`);

if (toTile.length > 0) {
  const retiled: Retiled = {};
  for (const win of toTile) {
    console.log(`tile  ${label(win)}`);
    retiled[win.id] = { rect: { x: win.x, y: win.y, width: win.width, height: win.height }, zoom: zoomed[win.id] };
    delete zoomed[win.id];
    await command(win, 'set-tiling');
  }
  writeJson(RETILED_FILE, retiled);
  writeJson(ZOOM_FILE, zoomed);
} else {
  // Nothing left to tile: undo the last press for windows on this workspace that are still tiled.
  const retiled = readJson<Retiled>(RETILED_FILE, {});
  for (const win of windows) {
    const saved = retiled[win.id];
    if (!saved || win.state?.type !== 'tiling') continue;
    console.log(`float again  ${label(win)}`);
    const r = saved.rect;
    await command(win, 'set-floating --centered=false');
    await command(win, `size --width ${r.width}px --height ${r.height}px`);
    await command(win, `position --x-pos ${r.x} --y-pos ${r.y}`);
    if (saved.zoom) zoomed[win.id] = saved.zoom; // alt+f on it still undoes the zoom
    delete retiled[win.id];
  }
  writeJson(RETILED_FILE, retiled);
  writeJson(ZOOM_FILE, zoomed);
}

process.exit(0);
