import { useEffect, useState, type ReactNode } from 'react';
import { Check, CloudUpload, LockKeyhole, TriangleAlert, X } from 'lucide-react';
import { fileIcon } from '../shared/fileKinds';
import { startFileTask } from '../shared/files';
import { fileSize } from '../shared/fileSize';
import { toHex } from '../shared/hex';
import { useLang, type Key, type Translate } from '../shared/i18n';
import { runScript } from '../shared/scripts';
import { startShare } from '../shared/share';
import type { FileJob } from './fileJob';
import type { FileJobs } from './useFileJobs';
import './fileCard.css';

export const FILE_WIDTH = 600;

const PROBLEMS: Record<string, Key> = {
  'drive-missing': 'file.driveMissing',
  'drive-signed-out': 'file.driveSignedOut',
  'drive-nothing': 'file.nothing',
  'convert-missing': 'file.fileeMissing',
  'convert-nothing': 'file.nothing',
};
/** As small as the other toasts, unless there is much to choose from. */
export const isSmall = (job: FileJob) => job.kind !== 'convert' && job.now.step !== 'choose';
/** How long a button says that the link is copied. */
const COPIED_MS = 1800;
/** When it is done, it leaves by itself. */
const DONE_MS = 60_000;

const ask = (script: 'result' | 'drive', ...args: string[]) => void runScript(script, args).catch(() => {});

interface FileCardProps {
  job: FileJob;
  jobs: FileJobs;
  /** The pointer is on it. */
  isHovered: boolean;
}

/** Files on their way to Google Drive, or to another format: how far they are, and then what you can do with them. */
export function FileCard({ job, jobs, isHovered }: FileCardProps) {
  const { t } = useLang();
  const { now } = job;
  const isDone = now.step === 'sent' || now.step === 'put' || now.step === 'made';
  const { close } = jobs;
  useEffect(() => {
    if (!isDone || isHovered) return;
    const id = window.setTimeout(() => close(job), DONE_MS);
    return () => window.clearTimeout(id);
  }, [isDone, isHovered, job, close]);

  const { title, note, tone } = say(job, t);
  const Icon = tone === 'problem' ? TriangleAlert : tone === 'locked' ? LockKeyhole : isDone ? Check : job.kind === 'drive' ? CloudUpload : fileIcon(job.about[0]?.kind);
  const hasBar = now.step === 'starting' || now.step === 'putting' || now.step === 'copying' || now.step === 'uploading' || now.step === 'converting';
  const part = 'part' in now ? now.part : null;
  const small = isSmall(job);

  return (
    <div className={`file-card ${small ? 'file-card-small' : ''}`}>
      <div className="file-card-head">
        <span className={`file-card-icon ${isDone ? 'file-card-done' : ''} ${tone === 'problem' ? 'file-card-problem' : ''}`}>
          <Icon size={small ? 18 : 20} />
        </span>
        <span className="file-card-text" role="status">
          <strong title={title}>{title}</strong>
          <small>{note}</small>
        </span>
        <button className="file-card-close" onClick={() => close(job)} aria-label={t('share.close')} title={now.step === 'uploading' ? t('file.goesOn') : undefined}>
          <X size={16} />
        </button>
      </div>
      {hasBar && (
        <span className={`file-card-bar ${part === null ? 'file-card-busy' : ''}`} aria-hidden>
          <span style={part === null ? undefined : { width: `${part * 100}%` }} />
        </span>
      )}
      <Buttons job={job} jobs={jobs} t={t} />
    </div>
  );
}

/** Says for a moment whether it worked. */
function CopyLink({ url, t }: { url: string; t: Translate }) {
  const [result, setResult] = useState<'done' | 'failed' | null>(null);
  useEffect(() => {
    if (!result) return;
    const id = window.setTimeout(() => setResult(null), COPIED_MS);
    return () => window.clearTimeout(id);
  }, [result]);
  const copy = () =>
    void runScript<{ ok: boolean }>('launcher', ['copy-text', toHex(url)]).then(
      ({ ok }) => setResult(ok ? 'done' : 'failed'),
      () => setResult('failed'),
    );
  return (
    <button className={`file-card-button ${result === 'done' ? 'file-card-copied' : ''}`} onClick={copy} aria-live="polite">
      {result === 'done' && <Check size={14} strokeWidth={2.5} />}
      {t(result === 'done' ? 'file.justCopied' : result === 'failed' ? 'file.error' : 'file.copyLink')}
    </button>
  );
}

function Buttons({ job, jobs, t }: { job: FileJob; jobs: FileJobs; t: Translate }) {
  const { now } = job;
  const row = (children: ReactNode) => <div className="file-card-buttons">{children}</div>;
  const button = (key: string, label: string, onClick: () => void, look: '' | 'main' | 'plain' = '') => (
    <button key={key} className={`file-card-button ${look && `file-card-${look}`}`} onClick={onClick}>
      {label}
    </button>
  );
  if (now.step === 'choose') return row(now.drives.map(({ id, name }) => button(id, name, () => jobs.choose(job, id))));
  if (now.step === 'formats') {
    return row([
      ...now.formats.map(({ id, name }) => button(id, name === 'smaller' ? t('file.smaller') : name, () => jobs.convert(job, id))),
      button('more', t('file.allFormats'), () => {
        void runScript('convert', ['more', ...job.files]).catch(() => {});
        jobs.close(job);
      }, 'plain'),
    ]);
  }
  if (now.step === 'sent') {
    return row([
      now.isOpen === false && button('allow', t('file.allow'), () => ask('drive', 'share', now.id), 'main'),
      <CopyLink key="copy" url={now.url} t={t} />,
      button('show', t('share.show'), () => ask('result', 'show', now.id)),
    ]);
  }
  if (now.step === 'put') return row([button('show', t('share.show'), () => ask('result', 'show', now.id))]);
  if (now.step === 'made') {
    const files = ['paths', toHex(now.made.map(file => file.path).join('\n'))];
    return row([
      now.made.length === 1 && button('open', t('file.open'), () => ask('result', 'open', now.made[0].id), 'main'),
      button('show', t('share.show'), () => ask('result', 'show', now.made[0].id)),
      button('drive', 'Google Drive', () => startFileTask({ kind: 'drive', files, account: 'any' })),
      button('phone', t('drop.phone'), () => startShare('send', ...files)),
      button('other', t('drop.convert'), () => jobs.showFormats(job), 'plain'),
    ]);
  }
  return null;
}

function say({ about, now }: FileJob, t: Translate): { title: string; note: string; tone?: 'problem' | 'locked' } {
  const more = (names: string[]) => (names.length > 1 ? t('launcher.sendMore', { name: names[0], n: names.length - 1 }) : (names[0] ?? ''));
  const title = more(about.map(file => file.name));
  const size = about.reduce((sum, file) => sum + file.size, 0);
  switch (now.step) {
    case 'starting':
      return { title, note: t('file.starting') };
    case 'picking':
      return { title, note: t('file.picking') };
    case 'putting':
      return { title, note: t('file.putting') };
    case 'put':
      return { title, note: t(now.isMoved ? 'file.movedTo' : 'file.copiedTo', { folder: now.folder }) };
    case 'choose':
      return { title, note: t('file.choose') };
    case 'copying':
      return { title, note: now.account ? t('file.copying', { account: now.account }) : 'Google Drive' };
    case 'uploading':
      return { title, note: t('file.uploading', { account: now.account ?? 'Google Drive' }) };
    case 'sent': {
      const link = t(now.isCopied ? 'file.copied' : 'file.ready');
      const access = now.isOpen === null ? '' : `. ${t(now.isOpen ? 'file.isOpen' : 'file.isLocked')}`;
      const gone = now.isMoved ? `. ${t('file.recycled')}` : '';
      return { title: now.name, note: link + access + gone, tone: now.isOpen === false ? 'locked' : undefined };
    }
    case 'formats':
      return { title, note: `${size > 0 ? `${fileSize(size)} · ` : ''}${t('file.into')}` };
    case 'converting':
      return { title, note: `${t('file.converting')} ${Math.round((now.part ?? 0) * 100)}%` };
    case 'made':
      return { title: more(now.made.map(file => file.name)), note: t('file.became', { before: fileSize(now.before), after: fileSize(now.after) }) };
    case 'error':
      return { title: PROBLEMS[now.error] ? t(PROBLEMS[now.error]) : t('file.error'), note: PROBLEMS[now.error] ? title : now.error, tone: 'problem' };
  }
}
