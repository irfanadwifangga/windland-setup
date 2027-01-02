import { Archive, AudioLines, File, FileText, Film, Folder, Image, Package, type LucideIcon } from 'lucide-react';

/** By what the helper says a file is (`kind_of` in helper/src/downloads.rs). */
const ICONS: Record<string, LucideIcon> = {
  audio: AudioLines,
  archive: Archive,
  image: Image,
  video: Film,
  document: FileText,
  project: AudioLines,
  program: Package,
  folder: Folder,
};

export const fileIcon = (kind: string | undefined): LucideIcon => ICONS[kind ?? ''] ?? File;
