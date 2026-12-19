// alt+f: show the focused window alone, filling the screen below the Zebar bar.
// Run by GlazeWM: shell-exec --hide-window bun %GLAZEWM_CONFIG_PATH%\..\zoom.ts
// Press again (or alt+v) to send the window back to tiling.
//
// Why not GlazeWM's maximized fullscreen: it uses the Windows work area, and WinRust's
// bottom bar resets the work area to the whole screen, so a maximized window covers the bar.

const IPC_URL = 'ws://localhost:6123';

// Keep in step with glazewm/config.yaml (outer_gap) and the bar height in zebar/zpack.json.
const GAP = 8;
const TOP = 56; // 8px margin + 40px floating bar + 8px gap

type Rect = { x: number; y: number; width: number; height: number };
type Node = Rect & {
  id: string;
  type: string;
  scaleFactor?: number;
  state?: { type: string };
  children?: Node[];
};

function ipc(): Promise<(message: string) => Promise<any>> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(IPC_URL);
    const waiting = new Map<string, { done: (data: any) => void; fail: (error: Error) => void }>();

    socket.onmessage = (event) => {
      const reply = JSON.parse(String(event.data));
      if (reply.messageType !== 'client_response') return;
      const pending = waiting.get(reply.clientMessage);
      if (!pending) return;
      waiting.delete(reply.clientMessage);
      if (reply.error) pending.fail(new Error(reply.error));
      else pending.done(reply.data);
    };
    socket.onerror = () => reject(new Error('Cannot reach GlazeWM IPC.'));
    socket.onopen = () =>
      resolve(
        (message) =>
          new Promise((done, fail) => {
            waiting.set(message, { done, fail });
            socket.send(message);
          }),
      );
  });
}

function contains(node: Node, id: string): boolean {
  return node.id === id || (node.children ?? []).some((child) => contains(child, id));
}

// Never linger as a hidden process if GlazeWM does not answer.
setTimeout(() => process.exit(1), 3000);

const send = await ipc();
const { focused } = (await send('query focused')) as { focused: Node };

if (focused.type === 'window') {
  const run = (command: string) => send(`command --id ${focused.id} ${command}`);

  if (focused.state?.type === 'floating') {
    await run('set-tiling');
  } else {
    const { monitors } = (await send('query monitors')) as { monitors: Node[] };
    const monitor = monitors.find((m) => contains(m, focused.id)) ?? monitors[0];
    const scale = monitor.scaleFactor ?? 1;
    const px = (value: number) => Math.round(value * scale);

    await run('set-floating --centered=false');
    await run(
      `size --width ${monitor.width - px(GAP * 2)}px --height ${monitor.height - px(TOP + GAP)}px`,
    );
    await run(`position --x-pos ${monitor.x + px(GAP)} --y-pos ${monitor.y + px(TOP)}`);
  }
}

process.exit(0);
