import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { CloudUpload, Copy, Files, FolderInput, Inbox, RefreshCcwDot, Smartphone, type LucideIcon } from 'lucide-react';
import { fileIcon } from '../../shared/fileKinds';
import { startFileTask, type Drive, type FileAbout } from '../../shared/files';
import { fileSize } from '../../shared/fileSize';
import { toHex } from '../../shared/hex';
import { useLang, type Translate } from '../../shared/i18n';
import { bouncy } from '../../shared/motion';
import { runScript } from '../../shared/scripts';
import { startShare } from '../../shared/share';
import type { Shelf } from '../../shared/shelf';
import { BAR_HEIGHT, focusWindow, onFileDrag } from '../panelWindow';
import type { usePanels } from '../usePanels';

/** `windland picked ...` (helper/src/picked.rs) */
interface About {
  files: FileAbout[];
  count: number;
  /** The accounts that are known; null without the Google Drive app. */
  drives: Drive[] | null;
  /** What Filee makes of these files, and whether it is there at all. */
  formats: string[];
  hasFilee: boolean;
}

interface Tile {
  key: string;
  icon: LucideIcon;
  /** How the icon moves while you point at it (shared/moves.css). */
  move: string;
  title: string;
  note?: string;
  isOff?: boolean;
  /** They show below it once it is pointed at. */
  choices?: Tile[];
  /** Missing when one of its choices has to be picked. */
  run?: (files: string[]) => void;
}

const TILE = 132;
const GAP = 10;
/** Padding and border of the panel on both sides. */
const CHROME = 34;
/** Left the bar for this long, or held over nothing of ours: you want to go somewhere else. */
const LEAVE_MS = 250;
const ELSEWHERE_MS = 700;
/** Choices make way for others only after a moment: you may cross a tile on your way to one. */
const SWITCH_MS = 160;
/** The panel makes way first, so that the card comes out in the middle. */
const HAND_OVER_MS = 60;

const keyAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]')?.dataset.drop ?? null;

/** `keep`: puts them on the shelf; missing when they come from there. */
function tilesFor(about: About | null, t: Translate, keep?: (files: string[]) => void): Tile[] {
  const isFolders = about !== null && about.files.length > 0 && about.files.every(file => file.kind === 'folder');
  const drive = (account: string, title: string, note?: string): Tile => ({
    key: `drive-${account}`,
    icon: CloudUpload,
    move: 'float',
    title,
    note,
    run: files => startFileTask({ kind: 'drive', files, account }),
  });
  const put = (how: 'copy' | 'move', icon: LucideIcon): Tile => ({
    key: how,
    icon,
    move: how === 'copy' ? 'copy' : 'into',
    title: t(`drop.${how}`),
    note: t(`drop.${how}Note`),
    run: files => startFileTask({ kind: 'put', files, how }),
  });
  const drives = about?.drives ?? [];
  const tiles: Tile[] = [];
  if (keep) tiles.push({ key: 'shelf', icon: Inbox, move: 'land', title: t('drop.shelf'), note: t('drop.shelfNote'), run: keep });
  if (drives.length > 1) {
    const choices = drives.map(({ id, name }) => drive(id, name));
    tiles.push({ key: 'drive', icon: CloudUpload, move: 'float', title: 'Google Drive', note: t('drop.accounts', { n: drives.length }), choices });
  } else if (!about || about.drives) {
    tiles.push(drive('any', 'Google Drive', t('drop.driveNote')));
  }
  tiles.push({ key: 'folder', icon: FolderInput, move: 'into', title: t('drop.folder'), note: t('drop.folderNote'), choices: [put('copy', Copy), put('move', FolderInput)] });
  tiles.push({
    key: 'phone',
    icon: Smartphone,
    move: 'buzz',
    title: t('drop.phone'),
    note: t(isFolders ? 'drop.noFolders' : 'drop.phoneNote'),
    isOff: isFolders,
    run: files => startShare('send', ...files),
  });
  if (!about || about.hasFilee) {
    const formats = about?.formats ?? [];
    tiles.push({
      key: 'convert',
      icon: RefreshCcwDot,
      move: 'turn',
      title: t('drop.convert'),
      note: about === null ? '' : isFolders ? t('drop.noFolders') : formats.slice(0, 3).join(', ') || t('drop.filee'),
      isOff: isFolders,
      run: files => (formats.length > 0 ? startFileTask({ kind: 'convert', files }) : void runScript('convert', ['more', ...files]).catch(() => {})),
    });
  }
  return tiles;
}

/**
 * Files dragged over the bar open a panel below the clock, with what can be done with them. Let go
 * over one of those, or anywhere else on the bar and click one afterwards. Some have choices, which
 * show below them. Files from the shelf only open it when you bring them to the bar.
 */
export function useDrop(panels: ReturnType<typeof usePanels>, shelf: Shelf) {
  const { t } = useLang();
  const [paths, setPaths] = useState<string[]>([]);
  const [about, setAbout] = useState<About | null>(null);
  const [active, setActive] = useState<string | null>(null);
  /** The tile whose choices show. */
  const [opened, setOpened] = useState<string | null>(null);
  const [isHeld, setHeld] = useState(false);
  const isOpen = panels.open?.id === 'drop';
  const tiles = tilesFor(about, t, shelf.carried.length > 0 ? undefined : files => void shelf.add(files, paths.length));
  const leaving = useRef(0);
  const elsewhere = useRef(0);
  const asked = useRef(0);
  const pointed = useRef<string | null>(null);
  const switching = useRef(0);

  function openChoices(tile: Tile, delay: number) {
    window.clearTimeout(switching.current);
    switching.current = window.setTimeout(() => setOpened(tile.choices ? tile.key : null), delay);
  }

  function point(key: string | null) {
    if (key === pointed.current) return;
    pointed.current = key;
    setActive(key);
    window.clearTimeout(switching.current);
    const tile = tiles.find(tile => tile.key === key);
    if (tile) openChoices(tile, opened ? SWITCH_MS : 0);
  }

  function use(tile: Tile) {
    const { run } = tile;
    if (tile.isOff) return;
    if (!run) return openChoices(tile, 0);
    panels.close();
    window.setTimeout(() => run(['paths', toHex(paths.join('\n'))]), HAND_OVER_MS);
  }

  function come(paths: string[]) {
    setPaths(paths);
    setAbout(null);
    point(null);
    setOpened(null);
    setHeld(false);
    if (!isOpen) panels.openAt('drop', window.innerWidth / 2);
    const mine = ++asked.current;
    void runScript<About & { ok: boolean }>('picked', ['paths', toHex(paths.join('\n'))]).then(
      answer => answer.ok && mine === asked.current && setAbout(answer),
      () => {},
    );
  }

  const now = useRef({ tiles, use, point, come, panels, shelf });
  now.current = { tiles, use, point, come, panels, shelf };
  /** From the shelf, and not at the bar yet. */
  const passing = useRef<string[] | null>(null);
  useEffect(
    () =>
      onFileDrag(drag => {
        window.clearTimeout(leaving.current);
        const { tiles, use, point, come, panels, shelf } = now.current;
        const isFromShelf = shelf.isCarrying();
        if (drag.type === 'enter') {
          passing.current = isFromShelf ? drag.paths : null;
          if (!isFromShelf) come(drag.paths);
          return;
        }
        if (passing.current) {
          if (drag.type === 'over' && drag.y < BAR_HEIGHT) {
            come(passing.current);
            passing.current = null;
          } else if (drag.type === 'drop') {
            shelf.putBack();
          }
          return;
        }
        if (drag.type === 'leave') {
          window.clearTimeout(elsewhere.current);
          elsewhere.current = 0;
          leaving.current = window.setTimeout(panels.close, LEAVE_MS);
          return;
        }
        const key = keyAt(drag.x, drag.y);
        point(key);
        const isOurs = document.elementFromPoint(drag.x, drag.y)?.closest('.bar, .dropdown') != null;
        if (isOurs || drag.type === 'drop') {
          window.clearTimeout(elsewhere.current);
          elsewhere.current = 0;
        } else if (!elsewhere.current) {
          elsewhere.current = window.setTimeout(panels.close, ELSEWHERE_MS);
        }
        if (drag.type === 'drop') {
          const tile = tiles.flatMap(tile => [tile, ...(tile.choices ?? [])]).find(tile => tile.key === key);
          if (tile) use(tile);
          if (tile?.run && !tile.isOff) return;
          if (isFromShelf) shelf.putBack();
          if (!isOurs) return panels.close();
          setHeld(true);
          void focusWindow();
        }
      }),
    [],
  );

  return {
    width: tiles.length * TILE + (tiles.length - 1) * GAP + CHROME,
    panel: isOpen && <DropPanel about={about} paths={paths} tiles={tiles} active={active} opened={opened} isHeld={isHeld} onPoint={point} onPick={use} />,
  };
}

interface DropPanelProps {
  about: About | null;
  paths: string[];
  tiles: Tile[];
  /** The one that is pointed at. */
  active: string | null;
  opened: string | null;
  isHeld: boolean;
  onPoint: (key: string | null) => void;
  onPick: (tile: Tile) => void;
}

function DropPanel({ about, paths, tiles, active, opened, isHeld, onPoint, onPick }: DropPanelProps) {
  const { t } = useLang();
  const first = paths[0]?.split(/[\\/]/).pop() ?? '';
  const size = about?.files.reduce((sum, file) => sum + file.size, 0) ?? 0;
  const Icon = paths.length > 1 ? Files : fileIcon(about?.files[0]?.kind);
  const choices = tiles.find(tile => tile.key === opened)?.choices;
  const place = (tile: Tile, isChoice = false) => {
    const isActive = tile.key === active && !tile.isOff;
    return (
      <motion.button
        key={tile.key}
        data-drop={tile.key}
        className={`drop-tile ${isChoice ? 'drop-choice' : ''} ${isActive ? 'drop-tile-active' : ''} ${tile.key === opened ? 'drop-tile-open' : ''}`}
        disabled={tile.isOff}
        animate={{ scale: !isActive ? 1 : isChoice ? 1.03 : 1.06 }}
        transition={bouncy}
        onPointerEnter={() => onPoint(tile.key)}
        onPointerLeave={() => onPoint(null)}
        onClick={() => onPick(tile)}
      >
        {!isChoice && (
          <i data-move={isActive ? tile.move : undefined}>
            <tile.icon size={26} strokeWidth={1.75} />
          </i>
        )}
        <span title={tile.title}>{tile.title}</span>
        {tile.note && <small title={tile.note}>{tile.note}</small>}
      </motion.button>
    );
  };
  return (
    <div className="drop">
      <div className="drop-head">
        <Icon size={18} />
        <strong title={first}>{paths.length > 1 ? t('launcher.sendMore', { name: first, n: paths.length - 1 }) : first}</strong>
        <small>{isHeld ? t('drop.pick') : size > 0 && fileSize(size)}</small>
      </div>
      <div className="drop-tiles">{tiles.map(tile => place(tile))}</div>
      {choices && (
        // Faded in: the window has to grow for them first.
        <motion.div key={opened} className="drop-tiles drop-choices" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.16, delay: 0.04 }}>
          {choices.map(choice => place(choice, true))}
        </motion.div>
      )}
    </div>
  );
}
