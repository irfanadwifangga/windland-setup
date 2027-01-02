import { useEffect, useLayoutEffect, useRef, type ReactElement, type Ref } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, CloudUpload, FolderInput, LockKeyhole, RefreshCcwDot, TriangleAlert, type LucideIcon } from 'lucide-react';
import { fileIcon } from '../shared/fileKinds';
import { startFileTask, type FileAbout } from '../shared/files';
import { fileSize } from '../shared/fileSize';
import { toHex } from '../shared/hex';
import { useLang, type Key, type Translate } from '../shared/i18n';
import { pop, roll } from '../shared/motion';
import { runScript } from '../shared/scripts';
import { startShare } from '../shared/share';
import { IconSwap, SwapLine } from '../shared/Swap';
import { CardButton, CardClose } from './CardButton';
import { CopyLink } from './CopyLink';
import type { FileJob } from './fileJob';
import type { FileJobs } from './useFileJobs';
import './fileCard.css';

const PROBLEMS: Record<string, Key> = {
  'drive-missing': 'file.driveMissing',
  'drive-signed-out': 'file.driveSignedOut',
  'drive-nothing': 'file.nothing',
  'convert-missing': 'file.fileeMissing',
  'convert-nothing': 'file.nothing',
};
/** What is left and right of what it says, and of its buttons: the border, the padding, the icon, the cross (fileCard.css). */
const BESIDE_NOTE = 108;
const BESIDE_BUTTONS = 78;
const GAP = 12;
const MAX_WIDTH = 600;
/** When it is done, it leaves by itself. */
const DONE_MS = 60_000;

const ask = (script: 'result' | 'drive', ...args: string[]) => void runScript(script, args).catch(() => {});

interface FileCardProps {
  job: FileJob;
  jobs: FileJobs;
  /** The pointer is on it. */
  isHovered: boolean;
  /** How wide it has to be for what it says and its buttons to stand on one line each. */
  onWidth: (key: number, width: number) => void;
}

/** How long a text is on one line, in px, in the letters of this element. */
function lengthOf(text: string, element: HTMLElement) {
  const ruler = document.createElement('span');
  ruler.textContent = text;
  ruler.style.cssText = 'position: absolute; visibility: hidden; white-space: pre';
  element.append(ruler);
  const { width } = ruler.getBoundingClientRect();
  ruler.remove();
  return Math.ceil(width);
}

/** Files on their way to Google Drive, or to another format: how far they are, and then what you can do with them. */
export function FileCard({ job, jobs, isHovered, onWidth }: FileCardProps) {
  const { t } = useLang();
  const { now } = job;
  const isDone = now.step === 'sent' || now.step === 'put' || now.step === 'made';
  const { close } = jobs;
  useEffect(() => {
    if (!isDone || isHovered) return;
    const id = window.setTimeout(() => close(job), DONE_MS);
    return () => window.clearTimeout(id);
  }, [isDone, isHovered, job, close]);
  const { title, more = '', note, tone } = say(job, t);
  /** How far it is changes without rolling. */
  const said = now.step === 'converting' ? now.step : note;
  const look = lookOf(job, isDone, tone);
  const isBusy = now.step === 'starting' || now.step === 'putting' || now.step === 'copying' || now.step === 'uploading' || now.step === 'converting';
  const part = 'part' in now ? now.part : null;

  const buttons = buttonsFor(job, jobs, t);
  // One stands beside what it is about. More of them go below.
  const isBeside = buttons.length === 1;
  const noteRef = useRef<HTMLSpanElement>(null);
  const buttonsRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const buttons = buttonsRef.current;
    const beside = lengthOf(note, noteRef.current!) + BESIDE_NOTE;
    let width = beside;
    const tell = () => {
      // Not narrower when a button says something shorter for a moment.
      if (buttons) width = Math.max(width, Math.ceil(buttons.getBoundingClientRect().width) + (isBeside ? beside + GAP : BESIDE_BUTTONS));
      onWidth(job.key, Math.min(width, MAX_WIDTH));
    };
    tell();
    if (!buttons) return;
    const observer = new ResizeObserver(tell);
    observer.observe(buttons);
    return () => observer.disconnect();
  }, [job.key, now.step, said, isBeside, onWidth]);
  const row = buttons.length > 0 && <Buttons ref={buttonsRef} buttons={buttons} />;

  return (
    <div className="file-card">
      <div className="file-card-head">
        <span className={`toast-icon file-card-icon ${isDone ? 'file-card-done' : ''} ${tone === 'problem' ? 'toast-icon-problem' : ''}`}>
          {isDone && (
            <>
              <motion.span className="file-card-flood" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={pop} aria-hidden />
              <motion.span className="file-card-wave" initial={{ scale: 1, opacity: 0.55 }} animate={{ scale: 1.5, opacity: 0 }} transition={{ duration: 0.7, ease: 'easeOut', delay: 0.12 }} aria-hidden />
            </>
          )}
          <IconSwap id={look.id} move={look.move}>
            <look.Icon size={18} />
          </IconSwap>
        </span>
        <span className="toast-text" role="status">
          <strong className="toast-title" title={title + more}>
            <SwapLine id={title + more}>
              <span className="file-card-title">
                <span>{title}</span>
                {more}
              </span>
            </SwapLine>
          </strong>
          <span ref={noteRef} className="toast-message">
            <SwapLine id={said}>{note}</SwapLine>
          </span>
        </span>
        {isBeside && row}
        <CardClose onClick={() => close(job)} title={now.step === 'uploading' ? t('file.goesOn') : undefined} />
      </div>
      <AnimatePresence initial={false}>
        {isBusy && (
          <motion.span key="bar" className={`file-card-bar ${part === null ? 'file-card-busy' : ''}`} exit={{ height: 0, marginTop: 0, opacity: 0 }} transition={roll} aria-hidden>
            <span style={part === null ? undefined : { width: `${part * 100}%` }} />
          </motion.span>
        )}
      </AnimatePresence>
      {!isBeside && row}
    </div>
  );
}

interface Look {
  /** The same look keeps the same icon. */
  id: string;
  Icon: LucideIcon;
  /** See shared/moves.css. */
  move?: string;
}

function lookOf(job: FileJob, isDone: boolean, tone?: string): Look {
  if (tone === 'problem') return { id: 'problem', Icon: TriangleAlert, move: 'shake' };
  if (tone === 'locked') return { id: 'locked', Icon: LockKeyhole, move: 'shake' };
  if (isDone) return { id: 'done', Icon: Check, move: 'draw' };
  const { step } = job.now;
  if (job.kind === 'drive') return step === 'copying' || step === 'uploading' ? { id: 'up', Icon: CloudUpload, move: 'float' } : { id: 'drive', Icon: CloudUpload };
  if (step === 'converting') return { id: 'converting', Icon: RefreshCcwDot, move: 'spin' };
  if (step === 'putting') return { id: 'putting', Icon: FolderInput, move: 'into' };
  return { id: 'file', Icon: fileIcon(job.about[0]?.kind) };
}

/** What you can do now. They come in one after the other, and one that has done its work makes room. */
function Buttons({ ref, buttons }: { ref: Ref<HTMLDivElement>; buttons: ReactElement[] }) {
  return (
    <div ref={ref} className="file-card-buttons">
      <AnimatePresence mode="popLayout">
        {buttons.map((button, i) => (
          <motion.span
            key={button.key}
            layout="position"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0, transition: { ...pop, delay: 0.08 + i * 0.045 } }}
            exit={{ opacity: 0, scale: 0.8 }}
            transition={roll}
          >
            {button}
          </motion.span>
        ))}
      </AnimatePresence>
    </div>
  );
}

function buttonsFor(job: FileJob, jobs: FileJobs, t: Translate): ReactElement[] {
  const { now } = job;
  const button = (key: string, label: string, onClick: () => void, look?: 'main' | 'plain') => (
    <CardButton key={key} look={look} onClick={onClick}>
      {label}
    </CardButton>
  );
  switch (now.step) {
    case 'choose':
      return now.drives.map(({ id, name }) => button(id, name, () => jobs.choose(job, id)));
    case 'formats':
      return [
        ...now.formats.map(({ id, name }) => button(id, name === 'smaller' ? t('file.smaller') : name, () => jobs.convert(job, id))),
        button('more', t('file.allFormats'), () => {
          void runScript('convert', ['more', ...job.files]).catch(() => {});
          jobs.close(job);
        }, 'plain'),
      ];
    case 'sent':
      return [
        ...(now.isOpen === false ? [button('allow', t('file.allow'), () => ask('drive', 'share', now.id), 'main')] : []),
        <CopyLink key="copy" url={now.url} />,
        button('show', t('share.show'), () => ask('result', 'show', now.id)),
      ];
    case 'put':
      return [button('show', t('share.show'), () => ask('result', 'show', now.id))];
    case 'made': {
      const files = ['paths', toHex(now.made.map(file => file.path).join('\n'))];
      return [
        ...(now.made.length === 1 ? [button('open', t('file.open'), () => ask('result', 'open', now.made[0].id), 'main')] : []),
        button('show', t('share.show'), () => ask('result', 'show', now.made[0].id)),
        button('drive', 'Google Drive', () => startFileTask({ kind: 'drive', files, account: 'any' })),
        button('phone', t('drop.phone'), () => startShare('send', ...files)),
        button('other', t('drop.convert'), () => jobs.showFormats(job), 'plain'),
      ];
    }
    default:
      return [];
  }
}

interface Said {
  title: string;
  /** After the title, and never cut off: " and 10 more". */
  more?: string;
  note: string;
  tone?: 'problem' | 'locked';
}

function say({ about, now }: FileJob, t: Translate): Said {
  const named = (files: FileAbout[]) => ({ title: files[0]?.name ?? '', more: files.length > 1 ? t('launcher.sendMore', { name: '', n: files.length - 1 }) : '' });
  const them = named(about);
  const size = about.reduce((sum, file) => sum + file.size, 0);
  switch (now.step) {
    case 'starting':
      return { ...them, note: t('file.starting') };
    case 'picking':
      return { ...them, note: t('file.picking') };
    case 'putting':
      return { ...them, note: t('file.putting') };
    case 'put':
      return { ...them, note: t(now.isMoved ? 'file.movedTo' : 'file.copiedTo', { folder: now.folder }) };
    case 'choose':
      return { ...them, note: t('file.choose') };
    case 'copying':
      return { ...them, note: now.account ? t('file.copying', { account: now.account }) : 'Google Drive' };
    case 'uploading':
      return { ...them, note: t('file.uploading', { account: now.account ?? 'Google Drive' }) };
    case 'sent': {
      const link = t(now.isCopied ? 'file.copied' : 'file.ready');
      const access = now.isOpen === null ? '' : `. ${t(now.isOpen ? 'file.isOpen' : 'file.isLocked')}`;
      const gone = now.isMoved ? `. ${t('file.recycled')}` : '';
      return { title: now.name, note: link + access + gone, tone: now.isOpen === false ? 'locked' : undefined };
    }
    case 'formats':
      return { ...them, note: `${size > 0 ? `${fileSize(size)} · ` : ''}${t('file.into')}` };
    case 'converting':
      return { ...them, note: `${t('file.converting')} ${Math.round((now.part ?? 0) * 100)}%` };
    case 'made':
      return { ...named(now.made), note: t('file.became', { before: fileSize(now.before), after: fileSize(now.after) }) };
    case 'error':
      return { title: t(PROBLEMS[now.error] ?? 'file.error'), note: PROBLEMS[now.error] ? them.title + them.more : now.error, tone: 'problem' };
  }
}
