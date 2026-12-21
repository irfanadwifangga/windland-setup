// alt+f: show the focused window alone, filling the screen below the Zebar bar.
// Run by GlazeWM: shell-exec --hide-window bun %GLAZEWM_CONFIG_PATH%\..\zoom.ts
// Press again to undo: a window zoomed from tiling goes back to tiling, one zoomed from
// floating (launchers, PC Manager, ...) goes back to its old floating size and place.
// alt+shift+v (retile.ts) undoes all zooms at once.
//
// Why not GlazeWM's maximized fullscreen: it uses the Windows work area, and WinRust's
// bottom bar resets the work area to the whole screen, so a maximized window covers the bar.
import { connect, contains, type Node } from './ipc';
import { KEEP, ZOOM_FILE, readJson, writeJson, type Zoomed } from './state';

// Keep in step with glazewm/config.yaml (outer_gap) and the bar height in zebar/zpack.json.
const GAP = 8;
const TOP = 56; // 8px margin + 40px floating bar + 8px gap

const send = await connect();
const { focused } = (await send('query focused')) as { focused: Node };

if (focused.type === 'window') {
  const run = (command: string) => send(`command --id ${focused.id} ${command}`);
  const state = readJson<Zoomed>(ZOOM_FILE, {});
  const zoomed = state[focused.id];
  const isFloating = focused.state?.type === 'floating';

  if (zoomed && isFloating) {
    // Undo.
    if (zoomed.from === 'tiling') {
      await run('set-tiling');
    } else {
      const r = zoomed.rect;
      await run(`size --width ${r.width}px --height ${r.height}px`);
      await run(`position --x-pos ${r.x} --y-pos ${r.y}`);
    }
    delete state[focused.id];
  } else {
    const { monitors } = (await send('query monitors')) as { monitors: Node[] };
    const monitor = monitors.find((m) => contains(m, focused.id)) ?? monitors[0];
    const scale = monitor.scaleFactor ?? 1;
    const px = (value: number) => Math.round(value * scale);

    state[focused.id] = {
      from: isFloating ? 'floating' : 'tiling',
      rect: { x: focused.x, y: focused.y, width: focused.width, height: focused.height },
    };
    if (!isFloating) await run('set-floating --centered=false');
    await run(`size --width ${monitor.width - px(GAP * 2)}px --height ${monitor.height - px(TOP + GAP)}px`);
    await run(`position --x-pos ${monitor.x + px(GAP)} --y-pos ${monitor.y + px(TOP)}`);
  }

  const ids = Object.keys(state);
  if (ids.length > KEEP) for (const id of ids.slice(0, ids.length - KEEP)) delete state[id];
  writeJson(ZOOM_FILE, state);
}

process.exit(0);
