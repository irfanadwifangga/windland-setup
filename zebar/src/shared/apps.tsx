import {
  AppWindow,
  Code,
  Folder,
  Gamepad2,
  Globe,
  Mail,
  MessageCircle,
  Music,
  NotebookText,
  Sparkles,
  Terminal,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { SplitContainer, Window } from 'glazewm';

/** Process name (lowercase, no .exe) -> icon. Unknown apps get a generic window icon. */
const ICONS: Record<string, LucideIcon> = {
  chrome: Globe,
  msedge: Globe,
  firefox: Globe,
  brave: Globe,
  opera: Globe,
  zen: Globe,
  vivaldi: Globe,
  code: Code,
  cursor: Code,
  windsurf: Code,
  zed: Code,
  rider64: Code,
  devenv: Code,
  windowsterminal: Terminal,
  'wezterm-gui': Terminal,
  alacritty: Terminal,
  pwsh: Terminal,
  powershell: Terminal,
  cmd: Terminal,
  explorer: Folder,
  discord: MessageCircle,
  whatsapp: MessageCircle,
  telegram: MessageCircle,
  spotify: Music,
  notion: NotebookText,
  obsidian: NotebookText,
  'ms-teams': Users,
  teams: Users,
  olk: Mail,
  outlook: Mail,
  steam: Gamepad2,
  claude: Sparkles,
};

export function appIcon(processName: string): LucideIcon {
  return ICONS[processName.toLowerCase().replace(/\.exe$/, '')] ?? AppWindow;
}

/** All windows inside a workspace or split container, in tree order. */
export function windowsIn(container: { children: (SplitContainer | Window)[] }): Window[] {
  return container.children.flatMap(child => ('title' in child ? [child] : windowsIn(child)));
}
