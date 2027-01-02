// The cheatsheet's sections, as `windland keys list` printed them for glazewm/config.yaml.
// After changing keybindings: windland keys list > preview/keys.json (as UTF-8).
import keys from './keys.json';
import { mockAppTime, mockBands, mockPictures, mockShare, mockWindland, MOCK_FILES } from './mock-helper';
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
  '5': [['explorer', 'Downloads'], ['steam', 'Steam']],
  '6': [['obsidian', 'Daily note - Obsidian']],
};
let focusedId = '2-0';
let playing = true;
let volume = 42;
/** Preview: `__mockCheatsheet()` toggles GlazeWM's "cheatsheet" binding mode (alt+/). */
let mockModes: string[] = [];
(window as any).__mockCheatsheet = () => {
  mockModes = mockModes.includes('cheatsheet') ? [] : ['cheatsheet'];
  (window as any).__mockEmit?.();
};
/** Preview: `__mockLauncher()` opens the launcher (launcher.html), like Alt+Space. */
(window as any).__mockLauncher = () => {
  mockModes = ['launcher'];
  (window as any).__mockEmit?.();
};
const mockTrack = { title: 'Night Drive', artist: 'Sample Artist' };
let sayCover = () => {};
/**
 * Preview: `__mockNextTrack()` switches to another song; `__mockNextTrack('Cache #nextjs', 'Sample Channel')` to a video.
 * Its cover comes a moment later, like in a browser.
 */
(window as any).__mockNextTrack = (title = 'Menteri Durmagati', artist = 'Kajawi', coverMs = 800) => {
  Object.assign(mockTrack, { title, artist });
  setTimeout(() => sayCover(), coverMs);
};
let muted = false;

function windowsOf(name: string) {
  return (layout[name] ?? []).map(([processName, title], i) => ({
    id: `${name}-${i}`,
    type: 'window',
    processName,
    title,
    hasFocus: `${name}-${i}` === focusedId,
    state: { type: name === '5' && i === 1 ? 'minimized' : 'tiling' },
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
            bindingModes: mockModes.map(name => ({ name })),
            isPaused: false,
            runCommand: (cmd: string) => {
              if (cmd.startsWith('wm-disable-binding-mode')) {
                mockModes = [];
                setTimeout(() => (window as any).__mockEmit?.());
              }
              const ws = cmd.match(/focus --workspace (\S+)/);
              if (ws) focusedId = `${ws[1]}-0`;
              const win = cmd.match(/focus --container-id (\S+)/);
              if (win) focusedId = win[1];
              emit();
              return Promise.resolve();
            },
          };
          break;
        }
        case 'media': {
          const session = {
            sessionId: 'Spotify.exe',
            title: mockTrack.title,
            artist: mockTrack.artist,
            position: 74,
            endTime: 212,
            isPlaying: playing,
          };
          outputMap[key] = {
            currentSession: session,
            allSessions: [session],
            togglePlayPause: () => ((playing = !playing), emit()),
            next: () => {},
            previous: () => {},
          };
          break;
        }
        case 'audio':
          outputMap[key] = {
            defaultPlaybackDevice: { deviceId: 'mock', name: 'Speakers (Realtek Audio)', volume, isMuted: muted },
            setVolume: async (v: number) => ((volume = v), emit()),
            setMute: async (m: boolean) => ((muted = m), emit()),
          };
          break;
        case 'cpu':
          outputMap[key] = { usage: 20 + Math.random() * 30, physicalCoreCount: 6, logicalCoreCount: 12, frequency: 3900 };
          break;
        case 'audio_placeholder':
          break;
        case 'memory':
          outputMap[key] = { usage: 80 + Math.random() * 8, usedMemory: 13.1 * 1024 ** 3, totalMemory: 15.4 * 1024 ** 3 };
          break;
        case 'ip':
          outputMap[key] = { address: '0.0.0.0', approxCity: 'Jakarta', approxCountry: 'ID', approxLatitude: -6.2, approxLongitude: 106.8 };
          break;
        case 'weather':
          outputMap[key] = { status: 'cloudy_day', celsiusTemp: 27.4, isDaytime: true, windSpeed: 9 };
          break;
        case 'network':
          outputMap[key] = {
            defaultGateway: { ssid: 'Rumah-5G' },
            traffic: {
              received: { bytes: 1_250_000 + Math.random() * 400_000 },
              transmitted: { bytes: 38_000 + Math.random() * 9_000 },
            },
          };
          break;
        case 'disk':
          outputMap[key] = {
            disks: [
              { name: 'Windows', fileSystem: 'NTFS', mountPoint: 'C:\\', totalSpace: { bytes: 305.6 * 1024 ** 3 }, availableSpace: { bytes: 79.7 * 1024 ** 3 }, isRemovable: false, driveType: 'SSD' },
              { name: 'Data', fileSystem: 'NTFS', mountPoint: 'D:\\', totalSpace: { bytes: 931 * 1024 ** 3 }, availableSpace: { bytes: 48 * 1024 ** 3 }, isRemovable: false, driveType: 'HDD' },
              { name: 'Media Storage', fileSystem: 'NTFS', mountPoint: 'E:\\', totalSpace: { bytes: 1863 * 1024 ** 3 }, availableSpace: { bytes: 712 * 1024 ** 3 }, isRemovable: false, driveType: 'HDD' },
              // Google Drive: the size of C:, where it keeps its files.
              { name: 'sample@example.com - Goog', fileSystem: 'FAT32', mountPoint: 'G:\\', totalSpace: { bytes: 305.6 * 1024 ** 3 }, availableSpace: { bytes: 75 * 1024 ** 3 }, isRemovable: false, driveType: 'Unknown' },
            ],
          };
          break;
        case 'battery':
          // `__mockBattery = { chargePercent: 99, state: 'full' }`, and then `__mockEmit()`.
          outputMap[key] = { chargePercent: 64, isCharging: false, state: 'discharging', timeTillEmpty: 7_800_000, timeTillFull: null, ...(window as any).__mockBattery };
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
  (window as any).__mockEmit = () => (build(), emit());
  (window as any).__mockVolume = (v: number) => ((volume = v), emit());
  return { outputMap, onOutput: (l: Listener) => listeners.push(l) };
}

export function startWidgetPreset(widget: string) {
  console.log(`[mock] start widget ${widget} (open /${widget}.html to preview it)`);
  return Promise.resolve();
}

// Fake media.ps1: the song is already 1:40 in when the sidebar opens.
let mockPosition = 100;
let mockAt = Date.now();
/**
 * Preview helpers: `__mockNotify()` adds a fresh notification, `__mockClaude('waiting')` (or 'done')
 * one about a Claude Code session, `__mockVolume(40)` changes the volume.
 */
const extraNotifications: object[] = [];
(window as any).__mockClaude = (claude = 'waiting', body = '') => {
  extraNotifications.unshift({ id: `c${Date.now()}`, app: 'Claude Code', appId: null, launch: null, title: 'portfolio-site', body, time: new Date().toISOString(), claude });
  void (window as any).__mockWatchEmit?.();
};
(window as any).__mockNotify = () => {
  extraNotifications.unshift({ id: `n${Date.now()}`, app: 'WhatsApp', appId: 'WhatsApp', launch: null, title: 'Alex', body: 'Sent you the files, could you check them before Monday?', time: new Date().toISOString() });
  void (window as any).__mockWatchEmit?.();
};

export async function shellExec(_program: string, args: string[] | string) {
  args = args as string[];
  if (_program === 'windland' && args[0] === 'keys') {
    return { code: 0, signal: null, stderr: '', stdout: JSON.stringify(keys) };
  }
  if (_program === 'windland' && args[0] === 'idle') {
    return { code: 0, signal: null, stderr: '', stdout: JSON.stringify({ ok: true, idleSeconds: 5 }) };
  }
  if (_program === 'windland' && args[0] === 'sound') {
    console.log('[mock] notification sound');
    return { code: 0, signal: null, stderr: '', stdout: '' };
  }
  if (_program === 'windland' && args[0] === 'notifications') {
    const ago = (m: number) => new Date(Date.now() - m * 60000).toISOString();
    const notifications = [
      { id: '1', app: 'MSTeams', appId: 'MSTeams_8wekyb3d8bbwe!MSTeams', launch: null, title: 'Project team', body: 'Meeting at 10, bring your laptop', time: ago(5) },
      { id: '2', app: 'Chrome', appId: 'Chrome', launch: 'https://youtube.com', title: 'YouTube', body: 'New video from a channel you follow', time: ago(62) },
      { id: '3', app: 'Discord', appId: 'com.squirrel.Discord.Discord', launch: null, title: '#general', body: 'sam: game night later?', time: ago(180) },
      { id: '4', app: 'Outlook', appId: null, launch: null, title: 'December invoice', body: "This month's invoice is attached", time: ago(60 * 26) },
    ];
    return { code: 0, signal: null, stderr: '', stdout: JSON.stringify({ ok: true, notifications: [...extraNotifications, ...notifications] }) };
  }
  if (_program === 'windland' && args[0] === 'calendar') {
    const at = (dayOffset: number, h: number, m = 0) => {
      const d = new Date();
      d.setDate(d.getDate() + dayOffset);
      d.setHours(h, m, 0, 0);
      return d.toISOString();
    };
    const date = (dayOffset: number) => {
      const d = new Date();
      d.setDate(d.getDate() + dayOffset);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    const events = [
      { id: 'a', title: 'Review PR Windland', start: at(0, 10), end: at(0, 23, 30), allDay: false, location: null, calendar: 'Personal' },
      { id: 'b', title: 'Family dinner at the new place downtown (bring the cake)', start: at(0, 19), end: at(0, 21), allDay: false, location: 'Home', calendar: 'Personal' },
      { id: 'c', title: 'Christmas holiday', start: date(6), end: date(7), allDay: true, location: null, calendar: 'Holidays' },
      { id: 'd', title: 'Daily standup', start: at(2, 9), end: at(2, 9, 15), allDay: false, location: 'Teams', calendar: 'Work' },
      { id: 'e', title: 'Sprint planning', start: at(2, 13), end: at(2, 14), allDay: false, location: 'Teams', calendar: 'Work' },
      { id: 'f', title: 'Gym', start: at(2, 17), end: at(2, 18), allDay: false, location: null, calendar: 'Personal' },
      { id: 'g', title: 'Day off', start: date(2), end: date(3), allDay: true, location: null, calendar: 'Holidays' },
      { id: 'h', title: "Friend's birthday", start: date(2), end: date(3), allDay: true, location: null, calendar: 'Family' },
      { id: 'i', title: 'Movie night', start: at(2, 20), end: at(2, 22), allDay: false, location: null, calendar: 'Family' },
    ];
    return { code: 0, signal: null, stderr: '', stdout: JSON.stringify({ ok: true, events }) };
  }
  if (args[args.length - 1] === 'art' && mockTrack.title.includes('#')) {
    // As small as a browser hands it over.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="150" height="84" viewBox="0 0 150 84"><rect width="150" height="84" fill="#101418"/><rect x="45" y="17" width="60" height="50" rx="8" fill="none" stroke="#7cc4ff" stroke-width="2"/><path d="M66 32l22 10-22 10z" fill="#e9f4ff"/></svg>`;
    return { code: 0, signal: null, stderr: '', stdout: JSON.stringify({ ok: true, ...mockTrack, dataUrl: `data:image/svg+xml;base64,${btoa(svg)}` }) };
  }
  if (args[args.length - 1] === 'art') {
    const [from, to] = mockTrack.title === 'Night Drive' ? ['#ff7eb3', '#5b3cc4'] : ['#2dd4bf', '#1d4ed8'];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><circle cx="50" cy="50" r="22" fill="none" stroke="#fff" stroke-width="4" opacity=".8"/></svg>`;
    const dataUrl = `data:image/svg+xml;base64,${btoa(svg)}`;
    return { code: 0, signal: null, stderr: '', stdout: JSON.stringify({ ok: true, ...mockTrack, dataUrl }) };
  }
  if (_program === 'windland') {
    const answer = mockWindland(args);
    if (answer) return { code: 0, signal: null, stderr: '', stdout: JSON.stringify(answer) };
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
    htmlPath: 'C:\\windland\\zebar\\dist\\bar.html',
    close: async () => console.log('[mock] widget closed'),
    tauriWindow: {
      setFocus: async () => {},
      onFocusChanged: () => Promise.reject(new Error('preview')),
      // `__mockDrag({ type: 'enter', paths: [...], position: { x, y } })`, then 'over', 'drop' or 'leave'.
      onDragDropEvent: async (handler: (event: { payload: object }) => void) => {
        (window as any).__mockDrag = (payload: object) => handler({ payload });
        return () => {};
      },
    },
  };
}

/** Preview: `windland notifications watch` prints the list now and again after `__mockNotify()`. */
export async function shellSpawn(_program: string, args: string[]) {
  const listeners: ((line: string) => void)[] = [];
  if (args[0] === 'share') {
    // `__mockPhone({ ok: true, state: 'opened' })` is what the phone does next (helper/src/share.rs).
    const print = (line: object) => listeners.forEach(l => l(JSON.stringify(line)));
    (window as any).__mockPhone = print;
    setTimeout(() => mockShare(args.slice(1)).forEach(print), 60);
    return { processId: 4, onStdout: (l: (line: string) => void) => listeners.push(l), onStderr: () => {}, onExit: () => {}, write: () => {}, kill: () => {} };
  }
  if (args[0] === 'shelf') {
    // `__mockCarry('dropped')` (or 'back') is where the files that hang on the mouse end.
    let end = () => {};
    const print = (state: string) => listeners.forEach(l => l(JSON.stringify({ ok: true, state })));
    (window as any).__mockCarry = (state: string) => (print(state), end());
    setTimeout(() => print('carried'), 60);
    return { processId: 7, onStdout: (l: (line: string) => void) => listeners.push(l), onStderr: () => {}, onExit: (l: () => void) => (end = l), write: () => {}, kill: () => {} };
  }
  if (['drive', 'put', 'convert'].includes(args[0])) {
    // `__mockFile({ ok: true, state: 'uploading', account: '...' })` is what happens next.
    const print = (line: object) => listeners.forEach(l => l(JSON.stringify(line)));
    (window as any).__mockFile = print;
    if (args[0] !== 'convert') setTimeout(() => print({ ok: true, state: 'files', files: MOCK_FILES }), 40);
    return { processId: 6, onStdout: (l: (line: string) => void) => listeners.push(l), onStderr: () => {}, onExit: () => {}, write: () => {}, kill: () => {} };
  }
  if (args[0] === 'launcher') {
    setTimeout(() => mockPictures(args.slice(2)).forEach(line => listeners.forEach(l => l(JSON.stringify(line)))), 120);
    return { processId: 5, onStdout: (l: (line: string) => void) => listeners.push(l), onStderr: () => {}, onExit: () => {}, write: () => {}, kill: () => {} };
  }
  if (args[0] === 'media') {
    // `windland media watch`: where it is in the track, and the cover of every track.
    const say = async (type: string, question: string) => {
      const answer = JSON.parse((await shellExec('windland', ['media', question])).stdout);
      listeners.forEach(l => l(JSON.stringify({ type, ...answer })));
    };
    sayCover = () => void say('art', 'art');
    setTimeout(() => void say('timeline', 'timeline').then(sayCover), 300);
    return { processId: 2, onStdout: (l: (line: string) => void) => listeners.push(l), onStderr: () => {}, onExit: () => {}, write: () => {}, kill: () => {} };
  }
  if (args[0] === 'claude') {
    // `__mockSessions([...])`: what `windland claude watch` prints next (helper/src/claude/sessions.rs).
    const say = (sessions: object[]) => listeners.forEach(l => l(JSON.stringify({ ok: true, sessions })));
    (window as any).__mockSessions = say;
    const ago = (minutes: number) => Date.now() - minutes * 60_000;
    setTimeout(() => {
      say([
        { pid: 3104, project: 'notes-api', name: 'Add rate limits', state: 'waiting', why: 'permission prompt', since: ago(3) },
        { pid: 2210, project: 'portfolio-site', name: 'Fix the contact form', state: 'working', why: null, since: ago(12) },
        { pid: 1844, project: 'dotfiles', name: null, state: 'done', why: null, since: ago(41) },
      ]);
    }, 250);
    return { processId: 8, onStdout: (l: (line: string) => void) => listeners.push(l), onStderr: () => {}, onExit: () => {}, write: () => {}, kill: () => {} };
  }
  if (args[0] === 'devices') {
    // `__mockDevice({ kind: 'internet', isOn: false, away: 0 })` is the next line (helper/src/devices.rs).
    (window as any).__mockDevice = (news: object) => listeners.forEach(l => l(JSON.stringify({ ok: true, ...news })));
    return { processId: 7, onStdout: (l: (line: string) => void) => listeners.push(l), onStderr: () => {}, onExit: () => {}, write: () => {}, kill: () => {} };
  }
  // Watches with one fixed answer (apptime, quiet, game, clipboard, timer) or a stream (audio).
  const fixed: Record<string, () => object> = {
    apptime: mockAppTime,
    quiet: () => ({ ok: true, manual: false }),
    game: () => ({ ok: true, game: null, front: false }),
    clipboard: () => ({ ok: true }),
    windows: () => ({ ok: true }),
    timer: () => ({ ok: true, timers: [] }),
  };
  if (fixed[args[0]] || args[0] === 'audio') {
    const stream = args[0] === 'audio';
    let timer = 0;
    setTimeout(() => {
      const send = () => listeners.forEach(l => l(JSON.stringify(stream ? { ok: true, bands: mockBands() } : fixed[args[0]]())));
      send();
      if (stream) timer = window.setInterval(send, 60);
    }, 200);
    return { processId: 3, onStdout: (l: (line: string) => void) => listeners.push(l), onStderr: () => {}, onExit: () => {}, write: () => {}, kill: () => window.clearInterval(timer) };
  }
  const emit = async () => {
    const { stdout } = await shellExec('windland', ['notifications', 'list']);
    listeners.forEach(l => l(stdout));
  };
  (window as any).__mockWatchEmit = emit;
  setTimeout(emit, 300);
  return {
    processId: 1,
    onStdout: (l: (line: string) => void) => listeners.push(l),
    onStderr: () => {},
    onExit: () => {},
    write: () => {},
    kill: () => {},
  };
}
