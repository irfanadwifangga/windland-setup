import {
  ArrowLeftRight,
  Calculator,
  ClipboardList,
  ClipboardX,
  Download,
  FileDown,
  FileSearch,
  Gauge,
  GitBranch,
  Globe,
  History,
  Keyboard,
  LayoutGrid,
  Link,
  Lock,
  Maximize2,
  Moon,
  MoonStar,
  Music,
  OctagonX,
  PackageCheck,
  Pipette,
  Plug,
  Power,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  Smartphone,
  StickyNote,
  Timer,
  Volume2,
  type LucideIcon,
} from 'lucide-react';
import * as zebar from 'zebar';
import type { Key, Lang } from '../shared/i18n';
import { startShare } from '../shared/share';
import type { Filter } from './filters';

/** Something the launcher does itself. Has one of `query`, `fill`, `filter` and `run`. */
export interface Command {
  id: string;
  label: Key;
  words: string;
  icon: LucideIcon;
  /** What you can type instead of picking it, shown next to its name. */
  says?: string[] | Record<Lang, string[]>;
  /** Types this into the search box, to open one of the lists. */
  query?: string | Record<Lang, string>;
  /** Types its first example, with this part selected: type your own over it. */
  fill?: 'all' | 'number';
  /** Goes to this filter. */
  filter?: Filter;
  /** Runs after the launcher has closed and the previous window has the focus again. */
  run?: (glazewm: (command: string) => void) => void;
  /** How the GlazeWM command ends that does the same: its shortcut is shown next to the name. */
  binding?: string;
  /** Windows' own shortcut for it. */
  shortcut?: string;
  /** See Rankable in search.ts. */
  risky?: boolean;
  /** Takes Enter twice; this is said after the first. */
  confirm?: Key;
}

const windland = (...args: string[]) => void zebar.shellExec('windland', args).catch(() => {});

/** In the order of the Tools list. */
export const COMMANDS: Command[] = [
  // These answer plain text too (see answers.tsx). No title that starts with "calc": that is the Calculator app.
  { id: 'calc', label: 'launcher.cmd.calc', words: 'calculator kalkulator hitung persen percent sum math', icon: Calculator, says: { en: ['15% of 240000', '200000 + 11%'], id: ['15% dari 240000', '200000 + 11%'] }, fill: 'all' },
  { id: 'units', label: 'launcher.cmd.units', words: 'convert konversi unit satuan gb mb tb km mile kg lb celsius px rem ukuran', icon: ArrowLeftRight, says: { en: ['1.5 gb mb', '5 km mi', '24px'], id: ['1,5 gb mb', '5 km mi', '24px'] }, fill: 'number' },
  { id: 'bpm', label: 'launcher.cmd.bpm', words: 'bpm tempo delay reverb ms milidetik not note', icon: Music, says: ['120 bpm', '120 bpm 1/8'], fill: 'number' },
  // These open one of the launcher's lists (see extras.tsx, files.tsx and qr.tsx).
  { id: 'timer', label: 'launcher.cmd.timer', words: 'timer alarm countdown pengingat reminder jam', icon: Timer, says: { en: ['timer 10m', 'timer 16:00 call'], id: ['timer 10m', 'timer 16:00 rapat'] }, query: 'timer ' },
  { id: 'notes', label: 'launcher.cmd.notes', words: 'note notes catatan catat memo quick', icon: StickyNote, says: { en: ['note buy strings'], id: ['note beli senar'] }, query: 'note ' },
  { id: 'qr', label: 'launcher.cmd.qr', words: 'qr code kode phone hp scan link teks text', icon: QrCode, says: ['qr', 'qr :3000'], query: 'qr ' },
  { id: 'send', label: 'launcher.cmd.send', words: 'send kirim file phone hp share transfer airdrop', icon: Smartphone, says: { en: ['send', 'send mix'], id: ['kirim', 'kirim mix'] }, query: { en: 'send ', id: 'kirim ' } },
  { id: 'sent', label: 'launcher.cmd.sent', words: 'sent terkirim kiriman riwayat history link google drive client klien', icon: Link, says: { en: ['sent', 'sent mix'], id: ['kiriman', 'kiriman mix'] }, query: { en: 'sent ', id: 'kiriman ' } },
  { id: 'files', label: 'launcher.cmd.files', words: 'file files folder cari find search dokumen document extension ekstensi pdf arke explorer', icon: FileSearch, says: { en: ['.pdf report', '/music'], id: ['.pdf laporan', '/musik'] }, query: '.' },
  { id: 'web', label: 'launcher.cmd.web', words: 'google search cari web youtube yt github gh npm browser', icon: Globe, says: ['g …', 'yt …', 'gh …', 'npm …'], query: 'g ' },
  { id: 'dev', label: 'launcher.cmd.dev', words: 'dev server localhost vite next bun port jalan running', icon: Server, says: ['dev'], query: 'dev ' },
  { id: 'repos', label: 'launcher.cmd.repos', words: 'git repo push commit belum github status unpushed', icon: GitBranch, says: ['git'], query: 'git ' },
  { id: 'ci', label: 'launcher.cmd.ci', words: 'ci github actions build workflow status', icon: Gauge, says: ['ci'], query: 'ci ' },
  { id: 'ports', label: 'launcher.cmd.ports', words: 'port ports kill matiin listen server dev localhost', icon: Plug, says: ['port', ':3000'], query: 'port ' },
  { id: 'downloads', label: 'launcher.cmd.downloads', words: 'download downloads unduhan dl file terbaru', icon: Download, says: ['dl'], query: 'dl ' },
  { id: 'kill', label: 'launcher.cmd.kill', words: 'kill tutup paksa force close hang macet not responding', icon: OctagonX, says: ['kill discord'], query: 'kill ' },
  { id: 'output', label: 'launcher.cmd.output', words: 'output audio speaker headphone sound suara device', icon: Volume2, says: ['output'], query: 'output ' },
  { id: 'updates', label: 'launcher.cmd.updates', words: 'update upgrade winget versi baru app install', icon: PackageCheck, says: ['update'], query: 'update ' },

  { id: 'clipboard', label: 'launcher.cmd.clipboard', words: 'clipboard clip paste tempel copy riwayat history', icon: ClipboardList, filter: 'clips' },
  { id: 'clipboard-clear', label: 'launcher.cmd.clipboardClear', words: 'clipboard clear hapus bersihkan riwayat', icon: ClipboardX, risky: true, run: () => windland('launcher', 'clips', 'clear') },
  // After the launcher has faded out, so the picker's copy of the screen does not show it.
  { id: 'color', label: 'launcher.cmd.color', words: 'color colour warna picker pipet eyedropper hex', icon: Pipette, binding: 'windland pick color', run: () => window.setTimeout(() => windland('pick', 'color'), 200) },
  // The toast widget shows the QR code (see shared/share.ts).
  { id: 'receive', label: 'launcher.cmd.receive', words: 'receive terima file phone hp upload foto photo airdrop', icon: FileDown, run: () => startShare('receive') },
  { id: 'quiet', label: 'launcher.cmd.quiet', words: 'quiet tenang dnd focus mute', icon: Moon, binding: 'windland quiet toggle', run: () => windland('quiet', 'toggle') },
  { id: 'zoom', label: 'launcher.cmd.zoom', words: 'zoom maximize besar kecil full small fullscreen', icon: Maximize2, binding: 'windland zoom', run: () => windland('zoom') },
  { id: 'retile', label: 'launcher.cmd.retile', words: 'retile tile rapikan float', icon: LayoutGrid, binding: 'windland retile', run: () => windland('retile') },
  { id: 'layout-save', label: 'launcher.cmd.layoutSave', words: 'layout save simpan', icon: Save, run: () => windland('layout', 'save') },
  { id: 'layout-restore', label: 'launcher.cmd.layoutRestore', words: 'layout restore pulihkan balikin', icon: History, run: () => windland('layout', 'restore') },
  { id: 'cheatsheet', label: 'launcher.cmd.cheatsheet', words: 'shortcut keys keybindings cheatsheet', icon: Keyboard, binding: 'wm-enable-binding-mode --name cheatsheet', run: glazewm => glazewm('wm-enable-binding-mode --name cheatsheet') },
  { id: 'reload', label: 'launcher.cmd.reload', words: 'reload restart muat ulang glazewm zebar bar', icon: RefreshCw, binding: 'wm-reload-config', run: glazewm => glazewm('wm-reload-config') },
  { id: 'lock', label: 'launcher.cmd.lock', words: 'lock kunci layar screen', icon: Lock, shortcut: 'win+l', run: () => windland('power', 'lock') },
  { id: 'sleep', label: 'launcher.cmd.sleep', words: 'sleep tidur suspend standby', icon: MoonStar, risky: true, run: () => windland('power', 'sleep') },
  { id: 'restart', label: 'launcher.cmd.restart', words: 'restart reboot mulai ulang', icon: RotateCcw, risky: true, confirm: 'launcher.restartAgain', run: () => windland('power', 'restart') },
  { id: 'shutdown', label: 'launcher.cmd.shutdown', words: 'shutdown shut down power off matikan mati', icon: Power, risky: true, confirm: 'launcher.shutdownAgain', run: () => windland('power', 'shutdown') },
];

export function examples({ says = [] }: Command, lang: Lang): string[] {
  return Array.isArray(says) ? says : says[lang];
}

export function queryOf({ query }: Command, lang: Lang): string | undefined {
  return typeof query === 'object' ? query[lang] : query;
}
