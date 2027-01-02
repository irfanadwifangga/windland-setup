/**
 * Sample answers of the `windland` helper for the browser preview (bun run preview), so every
 * panel, the launcher and its lists show something. All names and numbers are made up; the
 * README screenshots come from here, so nothing in this file may come from a real PC.
 */

const now = () => Math.floor(Date.now() / 1000);
const COLORS = ['#cba6f7', '#89b4fa', '#a6e3a1', '#fab387', '#f38ba8', '#94e2d5', '#f9e2af', '#b4befe'];

/** A round icon with a letter, as a data URL, the same for the same name. */
export function mockIcon(name: string) {
  const clean = name.replace(/\.exe$/i, '');
  const color = COLORS[[...clean].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % COLORS.length];
  const letter = (clean[0] ?? '?').toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${color}"/><text x="16" y="22" font-family="Segoe UI, sans-serif" font-size="17" font-weight="700" text-anchor="middle" fill="#1e1e2e">${letter}</text></svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}

function dayKey(offset: number) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** `windland apptime watch`: today and the last seven days. */
export function mockAppTime() {
  const apps = [
    { exe: 'code.exe', name: 'Visual Studio Code', seconds: 7260 },
    { exe: 'brave.exe', name: 'Brave', seconds: 4380 },
    { exe: 'fl64.exe', name: 'FL Studio', seconds: 3720 },
    { exe: 'discord.exe', name: 'Discord', seconds: 1860 },
    { exe: 'wezterm-gui.exe', name: 'WezTerm', seconds: 1440 },
    { exe: 'notion.exe', name: 'Notion', seconds: 780 },
    { exe: 'spotify.exe', name: 'Spotify', seconds: 420 },
  ];
  const total = apps.reduce((sum, app) => sum + app.seconds, 0) + 300;
  const started = new Date();
  started.setHours(8, 40, 0, 0);
  // Top four of the week, then the rest; oldest day first.
  const splits = [
    [9800, 5200, 1200, 2100, 2400],
    [11200, 4100, 0, 1800, 3100],
    [6200, 3900, 7400, 2600, 1500],
    [0, 2500, 9100, 3300, 900],
    [8800, 6100, 2300, 1400, 2700],
    [3100, 2200, 0, 4100, 600],
    [7260, 4380, 3720, 1860, 2700],
  ];
  const weekApps = [
    { exe: 'code.exe', name: 'Visual Studio Code', seconds: 0 },
    { exe: 'brave.exe', name: 'Brave', seconds: 0 },
    { exe: 'fl64.exe', name: 'FL Studio', seconds: 0 },
    { exe: 'discord.exe', name: 'Discord', seconds: 0 },
  ];
  splits.forEach(split => weekApps.forEach((app, i) => (app.seconds += split[i])));
  const days = splits.map((split, i) => ({ day: dayKey(i - 6), total: split.reduce((a, b) => a + b, 0), split }));
  return {
    ok: true,
    day: dayKey(0),
    total,
    apps: apps.slice(0, 8),
    count: 9,
    started: Math.floor(started.getTime() / 1000),
    week: { days, apps: weekApps, total: days.reduce((sum, day) => sum + day.total, 0) },
  };
}

// The first two are recent projects too: the same id, as in the helper.
const FILES = [
  { id: 'r2', name: 'Night Drive (mix v3).flp', where: 'F:\\Mixing\\Night Drive', kind: 'project', size: 2_410_000 },
  { id: 'r4', name: 'Cover song demo.flp', where: 'F:\\WIP\\Cover song demo', kind: 'project', size: 1_180_000 },
  { name: 'Podcast intro.flp', where: 'F:\\WIP', kind: 'project', size: 640_000 },
  { name: 'report-2026-final.pdf', where: '~\\Documents\\Reports', kind: 'document', size: 1_840_000 },
  { name: 'Q3 report (signed).pdf', where: '~\\Downloads', kind: 'document', size: 512_000 },
  { name: 'mixing-report.pdf', where: 'D:\\…\\Clients\\2026\\Album', kind: 'document', size: 96_000 },
  { name: 'invoice-template.pdf', where: '~\\Downloads', kind: 'document', size: 184_000 },
  { name: 'report-draft.docx', where: '~\\Documents\\Reports', kind: 'document', size: 96_000 },
  { name: 'Reports', where: '~\\Documents', kind: 'folder', size: null },
  { name: 'Mixing', where: 'F:\\', kind: 'folder', size: null },
  { name: 'Mix references', where: 'D:\\…\\Clients\\2026\\Album', kind: 'folder', size: null },
  { name: 'Band photo 01.jpg', where: '~\\Pictures\\Shoot', kind: 'image', size: 4_800_000 },
  { name: 'Band photo 02.jpg', where: '~\\Pictures\\Shoot', kind: 'image', size: 5_100_000 },
  { name: 'Band photo 03 (crop for the cover).jpg', where: '~\\Pictures\\Shoot', kind: 'image', size: 1_200_000 },
  { name: 'Studio photo.png', where: 'D:\\…\\Clients\\2026\\Album', kind: 'image', size: 2_700_000 },
  { name: 'photo release form.docx', where: '~\\Documents', kind: 'document', size: 48_000 },
].map((file, i) => ({ id: (0xf11e0 + i).toString(16).padStart(16, '0'), ...file }));

/** `windland launcher files <hex text>`: ".flp", ".pdf report", "/mix" or a name. */
function mockFiles(hex: string) {
  const bytes = (hex.match(/../g) ?? []).map(pair => parseInt(pair, 16));
  const text = new TextDecoder().decode(new Uint8Array(bytes)).toLowerCase();
  const [, extension, words] = text.match(/^\.(\S+)\s*(.*)$/) ?? [null, '', text.replace(/^\//, '')];
  return FILES.filter(file => file.name.toLowerCase().includes(words.trim()))
    .filter(file => !extension || file.name.endsWith(`.${extension}`))
    .filter(file => !text.startsWith('/') || file.kind === 'folder');
}

const DOWNLOADS = [
  { id: 'd1', name: 'drum-samples-vol2.zip', kind: 'archive', size: 48_200_000, minutes: 4 },
  { id: 'd2', name: 'vocal-take-03.wav', kind: 'audio', size: 31_700_000, minutes: 40 },
  { id: 'd3', name: 'invoice-template.pdf', kind: 'document', size: 184_000, minutes: 60 * 3 },
  { id: 'd4', name: 'wallpaper-mountains.png', kind: 'image', size: 4_100_000, minutes: 60 * 27 },
];

/** Ids of the pinned clipboard texts. */
let mockPins = ['c5'];

/** `windland launcher ...`: the launcher's lists. */
function launcher(args: string[]): object {
  const ago = (minutes: number) => now() - minutes * 60;
  switch (args[0]) {
    case 'apps': {
      const names = ['Brave', 'Visual Studio Code', 'FL Studio 2025', 'Discord', 'WezTerm', 'Notion', 'Spotify', 'Steam', 'OBS Studio', 'Zed', 'Calculator', 'File Explorer', 'Settings'];
      return { ok: true, apps: names.map((name, i) => ({ id: `app${i}`, name, icon: mockIcon(name) })), usage: { 'app:app1': 40, 'app:app0': 32, 'app:app2': 20 } };
    }
    case 'recent':
      return {
        ok: true,
        projects: [
          { id: 'r1', kind: 'repo', name: 'portfolio-site', where: 'web', modified: ago(35), editor: 'zed' },
          { id: 'r2', kind: 'flp', name: 'Night Drive (mix v3)', where: 'Mixing', modified: ago(90), editor: '' },
          { id: 'r3', kind: 'repo', name: 'rust-playground', where: 'learning', modified: ago(60 * 5), editor: 'code' },
          { id: 'r4', kind: 'flp', name: 'Cover song demo', where: 'WIP', modified: ago(60 * 26), editor: '' },
        ],
      };
    case 'clips':
      return {
        ok: true,
        clips: [
          { id: 'c1', preview: 'bun run build && bun run preview', secret: false, at: ago(2) },
          { id: 'c2', preview: '•••• 7f3c', secret: true, at: ago(9) },
          { id: 'c3', preview: '#CBA6F7', secret: false, at: ago(25) },
          { id: 'c4', preview: 'https://example.com/docs/getting-started', secret: false, at: ago(70) },
          { id: 'c5', preview: 'Example Street 12, Jakarta', secret: false, at: ago(60 * 24 * 9) },
        ]
          .map(clip => ({ ...clip, pinned: mockPins.includes(clip.id) }))
          .sort((a, b) => Number(b.pinned) - Number(a.pinned)),
      };
    case 'clip':
      if (args[1] === 'newest') return { ok: true, text: 'https://example.com/docs/getting-started' };
      if (args[2] === 'c2') return { ok: false, error: 'clip-secret' };
      mockPins = args[1] === 'pin' ? [...mockPins, args[2]] : mockPins.filter(id => id !== args[2]);
      return { ok: true };
    case 'copied':
      return { ok: true, files: COPIED };
    case 'lan':
      return {
        ok: true,
        reach: { 3000: 'network', 5173: 'this-pc' }[args[1]] ?? 'nobody',
        addresses: [
          { ip: '192.168.137.1', kind: 'hotspot' },
          { ip: '192.168.1.20', kind: 'ethernet' },
        ],
      };
    case 'ports':
      return {
        ok: true,
        ports: [
          { port: 3000, pid: 4120, process: 'bun.exe', address: '0.0.0.0' },
          { port: 5173, pid: 5532, process: 'node.exe', address: '127.0.0.1' },
          { port: 8080, pid: 6610, process: 'java.exe', address: '0.0.0.0' },
        ],
      };
    case 'notes':
      return {
        ok: true,
        notes: [
          { id: 'n1', text: 'Buy a spare XLR cable', at: ago(15) },
          { id: 'n2', text: 'Vocal chain: EQ, comp, de-esser, then reverb send', at: ago(60 * 3) },
          { id: 'n3', text: 'Try the 7-day view on the Today card', at: ago(60 * 20) },
        ],
      };
    case 'timers':
      return { ok: true, timers: [{ id: 't1', label: 'Check the render', ends: Date.now() + 7 * 60_000 + 12_000, seconds: 600 }] };
    case 'sent':
      return args[1] ? { ok: true } : { ok: true, files: SENT.map(({ minutes, ...file }) => ({ ...file, at: ago(minutes) })) };
    case 'downloads':
      return { ok: true, files: DOWNLOADS.map(({ minutes, ...file }) => ({ ...file, modified: ago(minutes) })) };
    case 'files':
      return { ok: true, files: mockFiles(args[1] ?? '') };
    case 'running':
      return {
        ok: true,
        apps: [
          { name: 'Discord.exe', count: 6, windowed: true },
          { name: 'brave.exe', count: 14, windowed: true },
          { name: 'Spotify.exe', count: 5, windowed: true },
          { name: 'FL64.exe', count: 1, windowed: true },
        ],
      };
    case 'outputs':
      return {
        ok: true,
        devices: [
          { id: 'o1', name: 'Speakers (USB Audio Interface)', default: true },
          { id: 'o2', name: 'Headphones (Realtek Audio)', default: false },
          { id: 'o3', name: 'Monitor (NVIDIA High Definition Audio)', default: false },
        ],
      };
    case 'ci':
      return {
        ok: true,
        runs: [
          { id: '1', repo: 'you/portfolio-site', workflow: 'CI', title: 'Add a contact form', branch: 'main', state: 'success', at: ago(12) },
          { id: '2', repo: 'you/rust-playground', workflow: 'test', title: 'Parse config files', branch: 'config', state: 'running', at: ago(3) },
          { id: '3', repo: 'you/notes-app', workflow: 'build', title: 'Dark mode toggle', branch: 'main', state: 'failure', at: ago(60 * 5) },
        ],
      };
    case 'updates':
      return {
        ok: true,
        updates: [
          { id: 'Git.Git', name: 'Git', version: '2.47.1', available: '2.48.0' },
          { id: 'OBSProject.OBSStudio', name: 'OBS Studio', version: '31.0.0', available: '31.1.2' },
          { id: 'astral-sh.uv', name: 'uv', version: '0.11.2', available: '0.14.0' },
          { id: 'sharkdp.bat', name: 'bat', version: '0.24.0', available: '0.25.0' },
        ],
      };
    case 'repos':
      return {
        ok: true,
        checked: 24,
        repos: [
          { id: 'g1', name: 'portfolio-site', where: 'web', branch: 'main', changed: 3, untracked: 1, ahead: 0, behind: 0, unpublished: false, modified: ago(20) },
          { id: 'g2', name: 'notes-app', where: 'web', branch: 'feature/dark-mode', changed: 0, untracked: 0, ahead: 0, behind: 0, unpublished: true, modified: ago(60 * 2) },
          { id: 'g3', name: 'rust-playground', where: 'learning', branch: 'main', changed: 0, untracked: 0, ahead: 2, behind: 1, unpublished: false, modified: ago(60 * 7) },
        ],
      };
    case 'dev':
      return {
        ok: true,
        servers: [
          { pid: 4120, port: 3000, process: 'bun.exe', name: 'portfolio-site', where: 'web' },
          { pid: 5532, port: 5173, process: 'node.exe', name: 'notes-app', where: 'web' },
        ],
      };
    default:
      return { ok: true };
  }
}

/** A drawn landscape in place of a photo, the same for the same name. */
function mockPicture(name: string) {
  const hue = [...name].reduce((sum, ch) => sum + ch.charCodeAt(0) * 7, 0) % 360;
  const color = (turn: number, light: number) => `hsl(${(hue + turn) % 360} 55% ${light}%)`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="224" height="149" viewBox="0 0 224 149"><rect width="224" height="149" fill="${color(0, 72)}"/><circle cx="160" cy="48" r="20" fill="${color(40, 88)}"/><path d="M0 110L52 52L96 104L134 66L224 128V149H0Z" fill="${color(20, 42)}"/><path d="M0 130L70 100L150 134L224 112V149H0Z" fill="${color(30, 24)}"/></svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}

const isPicture = (name: string) => /\.(png|jpg|mp4)$/.test(name);

/** The lines of `windland launcher pictures files <hex text>|downloads|copied|shelf`. */
export function mockPictures([list, hex = '']: string[]): object[] {
  const files: { id: string; name: string }[] = list === 'downloads' ? DOWNLOADS : list === 'copied' ? COPIED : list === 'shelf' ? shelf : mockFiles(hex);
  return files.filter(file => isPicture(file.name)).map(({ id, name }) => ({ ok: true, id, url: mockPicture(name) }));
}

/** What lies on the shelf. `__mockShelf([...])` puts other files on it, `shelf list` tells. */
const SHELF = [
  { id: '00000000000000f1', name: 'Night Drive (mix v3).wav', size: 31_700_000, kind: 'audio' },
  { id: '00000000000000f2', name: 'cover.jpg', size: 412_000, kind: 'image' },
  { id: '00000000000000f3', name: 'Invoice 014.pdf', size: 94_000, kind: 'document' },
  { id: '00000000000000f4', name: 'Stems.zip', size: 412_000_000, kind: 'archive' },
];
let shelf: typeof SHELF = [];
if (typeof window !== 'undefined') (window as any).__mockShelf = (files = SHELF) => (shelf = files);

function mockShelf([action, ...ids]: string[]) {
  if (action === 'add') shelf = [SHELF.find(file => !shelf.includes(file)) ?? SHELF[0], ...shelf];
  if (action === 'remove') shelf = shelf.filter(file => !ids.includes(file.id));
  return { ok: true, files: shelf };
}

const COPIED = [
  { id: 'e1', name: 'Night Drive (mix v3).wav', size: 31_700_000, kind: 'audio' },
  { id: 'e2', name: 'cover.jpg', size: 412_000, kind: 'image' },
  { id: 'e3', name: 'Studio day.jpg', size: 3_900_000, kind: 'image' },
];

/** The first lines of `windland share ...`. The address leads nowhere. */
export function mockShare(args: string[]): object[] {
  const files = args[0] === 'receive' ? [] : args[1] === 'copied' ? COPIED : COPIED.slice(0, 1);
  const url = (ip: string, port: number) => `http://${ip}:${port}/Sample-0nly-n0t-a-real1`;
  const addresses = [
    { ip: '192.168.137.1', kind: 'hotspot', url: url('192.168.137.1', 52814) },
    { ip: '192.168.1.20', kind: 'ethernet', url: url('192.168.1.20', 52815) },
  ];
  return [
    { ok: true, state: 'ready', files, addresses },
    { ok: true, state: 'clock', closes: Date.now() + 5 * 60_000 },
    ...files.filter(file => isPicture(file.name)).map(({ name }) => ({ ok: true, state: 'picture', name, url: mockPicture(name) })),
  ];
}

/** Written for this preview: no real song has these lines. Empty ones are pauses. */
const LYRICS = `The garage door hums, the engine wakes
Coffee in the holder, one foot on the brakes
Left at the lights where the bakery sleeps
The city has secrets the highway keeps

Night drive, no map on the dash
Tunnels like drumbeats, lamps in a flash
Night drive, and I sing out of key
Forty more exits till you and till me

Gas station neon, a moth and a fan
Nineteen new messages, none of them planned
The bass from the back seat is louder than rain
I missed the first exit, I'll miss it again

Night drive, no map on the dash
Tunnels like drumbeats, lamps in a flash
Night drive, and I sing out of key
Ten more small exits till you and till me

The engine ticks slower, the porch light is on`.split('\n');

/** Also written for this preview, with what helper/src/lyrics/romaji.rs makes of it. */
const JAPANESE: [string, string][] = [
  ['夜の道を走る', 'yoru no michi o hashiru'],
  ['窓を開けて風を入れる', 'mado o akete kaze o ireru'],
  ['遠くの街が光ってる', 'tooku no machi ga hikatteru'],
  ['君の歌が聞こえる', 'kimi no uta ga kikoeru'],
  ['', ''],
  ['地図はもういらない', 'chizu wa mou iranai'],
  ['Night drive', ''],
  ['朝が来るまで歌おう', 'asa ga kuru made utaou'],
  ['僕らの声が届くまで', 'bokura no koe ga todoku made'],
  ['', ''],
  ['コーヒーはもう冷めたけど', 'koohii wa mou sameta kedo'],
  ['隣で君が笑ってる', 'tonari de kimi ga waratteru'],
  ['この道がどこへ続いても', 'kono michi ga doko e tsuzuite mo'],
  ['ずっと歌っていられる', 'zutto utatte irareru'],
];

/** And with what helper/src/lyrics/korean.rs makes of it. */
const KOREAN: [string, string][] = [
  ['밤길을 천천히 달려요', 'bamgireul cheoncheonhi dallyeoyo'],
  ['창문을 열고 바람을 맞아', 'changmuneul yeolgo barameul maja'],
  ['멀리 도시가 반짝이네', 'meolli dosiga banjjagine'],
  ['', ''],
  ['지도는 이제 없어도 괜찮아', 'jidoneun ije eopseodo gwaenchana'],
  ['Night drive', ''],
  ['커피는 벌써 식었지만', 'keopineun beolsseo sigeotjiman'],
  ['옆에서 네가 웃고 있잖아', 'yeopeseo nega utgo itjana'],
  ['아침까지 같이 노래해', 'achimkkaji gachi noraehae'],
];

/** `windland lyrics ...`. A title with a hashtag is a video: it has none. */
function mockLyrics(args: string[]): object {
  const bytes = (args[1].match(/../g) ?? []).map(pair => parseInt(pair, 16));
  const text = new TextDecoder().decode(new Uint8Array(bytes)).toLowerCase();
  if (text.includes('#')) return { ok: true, matches: [] };
  const [title, foreign] = /[ぁ-ヺ]/.test(text) ? ['夜のドライブ', JAPANESE] : /[가-힣]/.test(text) ? ['밤길', KOREAN] : ['Night Drive', null];
  const lines = foreign
    ? foreign.map(([text, latin], i) => ({ at: 12 + i * 7.5, text, latin: latin || undefined }))
    : LYRICS.map((text, i) => ({ at: 9 + i * 8.5, text }));
  const match = { title, artist: 'Sample Artist', duration: 212, sure: true, synced: true, lines };
  return {
    ok: true,
    matches: [
      { ...match, id: 1 },
      { ...match, id: 2, title: 'Night Drive (Acoustic)', duration: 236 },
      { ...match, id: 3, artist: 'Another Band', sure: false, synced: false, lines: lines.map(line => ({ ...line, at: 0 })) },
    ],
  };
}

const SENT = [
  { id: 'f1', name: 'Night Drive (mix v3).wav', kind: 'audio', place: 'Mixing › Ada › Night Drive', account: 'studio@example.com', minutes: 12 },
  { id: 'f2', name: 'Paper Boats (vocal up).mp3', kind: 'audio', place: 'Mixing › Bram', account: 'studio@example.com', minutes: 190 },
  { id: 'f3', name: 'Night Drive stems', kind: 'folder', place: 'Mixing › Ada', account: 'studio@example.com', minutes: 1500 },
  { id: 'f4', name: 'contract.pdf', kind: 'document', place: '', account: 'sample@example.com', minutes: 4400 },
];
export const MOCK_FILES = [{ name: 'Night Drive (mix v3).wav', size: 50_540_000, kind: 'audio' }];
const MOCK_DRIVES = [
  { id: '0AAsample1', name: 'sample@example.com' },
  { id: '0AAsample2', name: 'studio@example.com' },
];

/** A session that will not last, and a week that will. */
function mockLimits() {
  const [hour, day] = [3_600_000, 86_400_000];
  return [
    { kind: 'session', model: null, used: 68, resets: Date.now() + 2.25 * hour, length: 5 * 3600 },
    { kind: 'week', model: null, used: 41, resets: Date.now() + 3.4 * day, length: 7 * 86_400 },
  ];
}

/** `__mockRain()` within 15 seconds after the toasts start: BMKG warns of rain from ten minutes from now on. */
let isRaining = false;
if (typeof window !== 'undefined') (window as any).__mockRain = () => (isRaining = true);

function mockRain(lang: string) {
  const minute = 60_000;
  const warning = { id: 'sample', event: lang === 'id' ? 'Hujan Lebat disertai Petir' : 'Thunderstorm', from: Date.now() + 10 * minute, until: Date.now() + 130 * minute, url: null };
  return { ok: true, place: 'Menteng', warning: isRaining ? warning : null };
}

/** Every `windland ...` call the preview answers; null for the ones zebar-mock.ts handles. */
export function mockWindland(args: string[]): object | null {
  switch (args[0]) {
    case 'launcher':
      return launcher(args.slice(1));
    case 'shelf':
      return mockShelf(args.slice(1));
    case 'icons':
      return { ok: true, icons: Object.fromEntries(args.slice(1).map(name => [name, mockIcon(name)])) };
    case 'volume':
      if (args[1] === 'list') {
        return { ok: true, apps: [{ app: 'Spotify.exe', volume: 64, muted: false }, { app: 'Discord.exe', volume: 80, muted: false }, { app: 'Brave', volume: 45, muted: true }] };
      }
      return { ok: true, app: args[2] ?? 'Spotify.exe', volume: 64, muted: false };
    case 'quiet':
      return { ok: true, manual: false };
    case 'game':
      return { ok: true, game: null, front: false };
    case 'lyrics':
      return mockLyrics(args.slice(1));
    case 'picked':
      return { ok: true, files: MOCK_FILES, count: 1, drives: MOCK_DRIVES, formats: ['MP3', 'MP3 128k', 'M4A'], hasFilee: true };
    case 'convert':
      return { ok: true, files: MOCK_FILES, formats: [['to-mp3', 'MP3'], ['mp3-128', 'MP3 128k'], ['to-m4a', 'M4A'], ['to-flac', 'FLAC'], ['to-ogg', 'OGG'], ['to-opus', 'OPUS']].map(([id, name]) => ({ id, name })) };
    case 'result':
    case 'drive':
      return { ok: true };
    case 'claude':
      return { ok: true, at: Date.now(), limits: mockLimits() };
    case 'rain':
      return mockRain(args[2]);
    case 'timer':
    case 'browser':
    case 'pick':
    case 'power':
      return { ok: true };
    case 'media':
      return args[1] === 'follow' ? { ok: true } : null;
    default:
      return null;
  }
}

/** One line of `windland audio watch`: bands that move like music. */
export function mockBands(count = 24) {
  const t = Date.now() / 1000;
  return Array.from({ length: count }, (_, i) => {
    const base = 0.75 - (i / count) * 0.45;
    const wave = 0.22 * Math.sin(t * 3 + i * 0.7) + 0.12 * Math.sin(t * 7.3 + i * 1.9);
    return Math.round(Math.max(0.05, Math.min(1, base + wave)) * 100) / 100;
  });
}
