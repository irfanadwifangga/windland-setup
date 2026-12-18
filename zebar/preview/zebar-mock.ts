/**
 * Fake 'zebar' module for previewing widgets in a normal browser (bun run preview).
 * Production builds never include this file.
 */
type Listener = (output: Record<string, unknown>) => void;

const workspaces = ['1', '2', '3', '4', '5'];
let focused = '2';
let playing = true;
let volume = 42;
let muted = false;

function workspaceList() {
  return workspaces.map(name => ({ name, displayName: null, hasFocus: name === focused, isDisplayed: name === focused }));
}

export function createProviderGroup(config: Record<string, { type: string; formatting?: string }>) {
  const listeners: Listener[] = [];
  const outputMap: Record<string, unknown> = {};
  const emit = () => {
    build();
    listeners.forEach(l => l(outputMap));
  };

  function build() {
    const now = new Date();
    for (const [key, cfg] of Object.entries(config)) {
      switch (cfg.type) {
        case 'glazewm':
          outputMap[key] = {
            currentWorkspaces: workspaceList(),
            bindingModes: [],
            isPaused: false,
            runCommand: (cmd: string) => {
              const match = cmd.match(/focus --workspace (\S+)/);
              if (match) focused = match[1];
              emit();
            },
          };
          break;
        case 'media':
          outputMap[key] = {
            currentSession: {
              sessionId: 'mock',
              title: 'Night Drive',
              artist: 'Sample Artist',
              position: 74,
              endTime: 212,
              isPlaying: playing,
            },
            togglePlayPause: () => ((playing = !playing), emit()),
            next: () => {},
            previous: () => {},
          };
          break;
        case 'audio':
          outputMap[key] = {
            defaultPlaybackDevice: { deviceId: 'mock', name: 'Speakers (Realtek Audio)', volume, isMuted: muted },
            setVolume: async (v: number) => ((volume = v), emit()),
            setMute: async (m: boolean) => ((muted = m), emit()),
          };
          break;
        case 'cpu':
          outputMap[key] = { usage: 20 + Math.random() * 30 };
          break;
        case 'memory':
          outputMap[key] = { usage: 87 };
          break;
        case 'network':
          outputMap[key] = { defaultGateway: { ssid: 'Rumah-5G' } };
          break;
        case 'battery':
          outputMap[key] = { chargePercent: 64, isCharging: false };
          break;
        case 'date':
          outputMap[key] = {
            formatted: cfg.formatting === 'HH:mm'
              ? now.toTimeString().slice(0, 5)
              : now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' }),
          };
          break;
      }
    }
  }

  build();
  setInterval(emit, 2000);
  return { outputMap, onOutput: (l: Listener) => listeners.push(l) };
}

export function startWidgetPreset(widget: string) {
  window.open(`./${widget}.html`, '_blank');
  return Promise.resolve();
}

// Fake media.ps1: the song is already 1:40 in when the sidebar opens.
let mockPosition = 100;
let mockAt = Date.now();
const quick = { wifi: { present: true, on: true }, bluetooth: { present: true, on: false }, dark: true };
export async function shellExec(program: string, args: string[] | string) {
  if (program === 'explorer') {
    console.log('[mock] open', args);
    return { code: 1, signal: null, stderr: '', stdout: '' };
  }
  args = args as string[];
  if (args.some(a => a.endsWith('quick.ps1'))) {
    await new Promise(r => setTimeout(r, 600)); // PowerShell is slow to start
    const [key, state] = args.slice(-2);
    if (key === 'wifi' || key === 'bluetooth') quick[key].on = state === 'on';
    if (key === 'dark') quick.dark = state === 'on';
    return { code: 0, signal: null, stderr: '', stdout: JSON.stringify({ ok: true, ...quick }) };
  }
  const action = args[args.length - 1] === 'timeline' ? 'timeline' : 'seek';
  if (action === 'seek') {
    mockPosition = Number(args[args.length - 1]);
    mockAt = Date.now();
    return { code: 0, signal: null, stderr: '', stdout: '{"ok":true}' };
  }
  const position = mockPosition + (playing ? (Date.now() - mockAt) / 1000 : 0);
  const stdout = JSON.stringify({ ok: true, position, duration: 212, playing, rate: 1, canSeek: true });
  return { code: 0, signal: null, stderr: '', stdout };
}

export function currentWidget() {
  return {
    htmlPath: 'D:\\Project\\side-project\\windland-setup\\zebar\\dist\\sidebar.html',
    close: async () => console.log('[mock] widget closed'),
    tauriWindow: {
      setFocus: async () => {},
      onFocusChanged: () => Promise.reject(new Error('preview')),
    },
  };
}
