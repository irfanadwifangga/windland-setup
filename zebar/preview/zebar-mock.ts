/**
 * Fake 'zebar' module for previewing widgets in a normal browser (bun run preview).
 * Production builds never include this file.
 */
type Listener = (output: Record<string, unknown>) => void;

// Fake GlazeWM state: workspaces with windows.
const layout: Record<string, [string, string][]> = {
  '1': [['chrome', 'GitHub - glzr-io/zebar: Customizable desktop widgets'], ['Code', 'Sidebar.tsx - windland-setup - Visual Studio Code']],
  '2': [['WindowsTerminal', 'pwsh - windland-setup'], ['Notion', 'Windows Ricing (Windland)']],
  '3': [['Spotify', 'Spotify Premium'], ['Discord', '#general - Discord']],
  '4': [['Claude', 'Claude']],
};
let focusedId = '2-0';
let playing = true;
let volume = 42;
let muted = false;

function windowsOf(name: string) {
  return (layout[name] ?? []).map(([processName, title], i) => ({
    id: `${name}-${i}`,
    type: 'window',
    processName,
    title,
    hasFocus: `${name}-${i}` === focusedId,
  }));
}

function workspaceList() {
  const focusedWs = focusedId.split('-')[0];
  return Object.keys(layout).map(name => ({
    id: `ws-${name}`,
    name,
    displayName: null,
    hasFocus: name === focusedWs,
    isDisplayed: name === focusedWs,
    children: windowsOf(name),
  }));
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
        case 'glazewm': {
          const workspaces = workspaceList();
          const focused = workspaces.flatMap(w => w.children).find(w => w.hasFocus) ?? workspaces[0];
          outputMap[key] = {
            currentWorkspaces: workspaces,
            allWorkspaces: workspaces,
            focusedContainer: focused,
            bindingModes: [],
            isPaused: false,
            runCommand: (cmd: string) => {
              const ws = cmd.match(/focus --workspace (\S+)/);
              if (ws) focusedId = `${ws[1]}-0`;
              const win = cmd.match(/focus --container-id (\S+)/);
              if (win) focusedId = win[1];
              emit();
            },
          };
          break;
        }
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
export async function shellExec(_program: string, args: string[] | string) {
  args = args as string[];
  if (args[args.length - 1] === 'art') {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff7eb3"/><stop offset="1" stop-color="#5b3cc4"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><circle cx="50" cy="50" r="22" fill="none" stroke="#fff" stroke-width="4" opacity=".8"/></svg>`;
    const dataUrl = `data:image/svg+xml;base64,${btoa(svg)}`;
    return { code: 0, signal: null, stderr: '', stdout: JSON.stringify({ ok: true, title: 'Night Drive', dataUrl }) };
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
