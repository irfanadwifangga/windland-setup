import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Check, TriangleAlert } from 'lucide-react';
import { formatTime } from '../shared/duration';
import { fileIcon } from '../shared/fileKinds';
import { fileSize } from '../shared/fileSize';
import { ProgressRing } from '../shared/ProgressRing';
import { pop } from '../shared/motion';
import { QrPicture } from '../shared/QrPicture';
import { runScript } from '../shared/scripts';
import { Segmented } from '../shared/Segmented';
import { useLang, type Key, type Translate } from '../shared/i18n';
import { IconSwap, SwapLine } from '../shared/Swap';
import { CardButton, CardClose } from './CardButton';
import type { SharedFile, ShareAddress, Sharing } from './sharing';
import './share.css';

/** Width of the card, and of the toasts below it: three networks, or the status and a button, fit on one line. */
export const SHARE_WIDTH = 560;
const CODE_WIDTH = 190;

const NETWORKS: Record<ShareAddress['kind'], Key> = { hotspot: 'share.hotspot', wifi: 'share.wifi', ethernet: 'share.ethernet' };
const PROBLEMS: Record<string, Key> = {
  'share-no-network': 'share.noNetwork',
  'share-folder': 'share.folder',
  'share-nothing-copied': 'share.nothingCopied',
};
/** The helper closes after this long without use (share.rs); the ring is full then. */
const IDLE_S = 5 * 60;
/** Nobody has scanned the code for this long: say what may be wrong. */
const HELP_AFTER_MS = 20_000;
/** How long it still says why it ended. */
const ENDED_MS = 10_000;
const NETWORK_KEY = 'windland:share:network';

/** The kind of network that was picked last; the phone is usually on the same one. */
function lastNetwork() {
  try {
    return localStorage.getItem(NETWORK_KEY);
  } catch {
    return null;
  }
}

/** Seconds until `closes` (Unix ms), or null when it is not counting down. */
function useSecondsLeft(closes: number | null) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (closes === null) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [closes]);
  return closes === null ? null : Math.max(0, (closes - now) / 1000);
}

/**
 * Files to a phone, or from it: the QR code, and beside it each file and how far it is. Stays until
 * you close it or the helper does.
 */
export function ShareCard({ sharing, onClose }: { sharing: Sharing; onClose: () => void }) {
  const { t } = useLang();
  const { addresses, direction, ended, files, isOpen } = sharing;
  const [network, setNetwork] = useState(lastNetwork);
  const address = addresses.find(({ kind }) => kind === network) ?? addresses[0];
  const secondsLeft = useSecondsLeft(sharing.closes);
  const showsCode = address !== undefined && !ended;

  const [isSlow, setSlow] = useState(false);
  useEffect(() => {
    if (isOpen) return;
    const id = window.setTimeout(() => setSlow(true), HELP_AFTER_MS);
    return () => window.clearTimeout(id);
  }, [isOpen]);

  useEffect(() => {
    if (!ended) return;
    const id = window.setTimeout(onClose, ENDED_MS);
    return () => window.clearTimeout(id);
  }, [ended, onClose]);

  function pick(kind: ShareAddress['kind']) {
    setNetwork(kind);
    try {
      localStorage.setItem(NETWORK_KEY, kind);
    } catch {
      // only for this time
    }
  }

  const status = describe(sharing, isSlow, t);
  const arrived = direction === 'receive' ? files.findLast(file => file.id)?.id : undefined;
  /** It was in Downloads, but you have moved it since. */
  const [movedOn, setMovedOn] = useState<string>();
  async function show(id: string) {
    const answer = await runScript<{ ok: boolean }>('launcher', ['download', 'show', id]).catch(() => null);
    if (!answer?.ok) setMovedOn(id);
  }
  const total = files.reduce((sum, file) => sum + file.size, 0);

  return (
    <div className="share">
      {showsCode && <QrPicture text={address.url} label={t('share.scan')} size={CODE_WIDTH} className={isOpen ? 'share-qr-used' : ''} />}
      <div className="share-side">
        <header className="share-head">
          <strong className="toast-title">{t(direction === 'send' ? 'share.send' : 'share.receive')}</strong>
          {secondsLeft !== null && (
            <span className="share-clock" title={t('share.closesItself')}>
              {formatTime(secondsLeft)}
              <ProgressRing progress={Math.min(1, secondsLeft / IDLE_S)} />
            </span>
          )}
        </header>
        <p className="share-total">{files.length > 0 ? t(files.length === 1 ? 'share.totalOne' : 'share.total', { n: files.length, size: fileSize(total) }) : t('share.toDownloads')}</p>

        {files.length > 0 && (
          <ul className="share-files">
            {files.map(file => (
              <FileRow key={file.name} file={file} />
            ))}
          </ul>
        )}

        {showsCode && !isOpen && addresses.length > 1 && (
          <div className="share-networks">
            {t('share.network')}
            <Segmented small label={t('share.network')} options={addresses.map(({ kind, ip }) => ({ id: kind, label: t(NETWORKS[kind]), title: ip }))} picked={address.kind} onPick={pick} />
          </div>
        )}

        <footer className="share-foot">
          <span className={`share-status share-status-${status.tone}`} role="status">
            <IconSwap id={status.tone} move={status.tone === 'problem' ? 'shake' : undefined}>
              {status.tone === 'problem' ? <TriangleAlert size={14} /> : <i aria-hidden />}
            </IconSwap>
            <span className="share-status-text">
              <strong>
                <SwapLine id={status.title}>{status.title}</SwapLine>
              </strong>
              {status.hint && <small>{status.hint}</small>}
            </span>
          </span>
          {arrived && arrived !== movedOn && (
            <motion.span initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} transition={pop}>
              <CardButton onClick={() => void show(arrived)}>{t('share.show')}</CardButton>
            </motion.span>
          )}
        </footer>
      </div>
      <CardClose onClick={onClose} />
    </div>
  );
}

function FileRow({ file }: { file: SharedFile }) {
  const { t } = useLang();
  const { name, size, state, moved = 0, picture, kind } = file;
  const Icon = fileIcon(kind);
  const part = size > 0 ? moved / size : 0;
  return (
    <li className={`share-file share-file-${state}`}>
      <span className="share-file-picture">{picture ? <img src={picture} alt="" /> : <Icon size={14} />}</span>
      <span className="share-file-name" title={name}>
        {name}
      </span>
      <span className="share-file-state" data-move={state === 'done' ? 'draw' : undefined}>
        {state === 'moving' ? (
          `${Math.floor(part * 100)}%`
        ) : state === 'done' ? (
          <Check size={14} aria-label={t('share.arrived')} />
        ) : state === 'playing' ? (
          t('share.playing')
        ) : state === 'failed' ? (
          t('share.failed')
        ) : (
          fileSize(size)
        )}
      </span>
      {state === 'moving' && <span className="share-progress" style={{ width: `${part * 100}%` }} aria-hidden />}
    </li>
  );
}

interface Status {
  tone: 'waiting' | 'open' | 'problem';
  title: string;
  hint?: string;
}

function describe({ direction, files, isOpen, ended }: Sharing, isSlow: boolean, t: Translate): Status {
  if (ended && typeof ended === 'object') {
    const known = PROBLEMS[ended.error];
    return { tone: 'problem', title: known ? t(known) : t('share.error', { reason: ended.error }) };
  }
  if (ended === 'blocked') return { tone: 'problem', title: t('share.blocked') };
  if (ended) return { tone: 'waiting', title: t('share.idle') };
  if (!isOpen) return { tone: 'waiting', title: t('share.scan'), hint: isSlow ? t('share.help') : undefined };

  const title = t('share.isOpen');
  const arrived = files.filter(file => file.state === 'done').length;
  if (direction === 'receive') return { tone: 'open', title, hint: arrived > 0 ? t('share.received', { n: arrived }) : t('share.pickToSend') };
  if (arrived === 0) return { tone: 'open', title, hint: t('share.pickToSave') };
  return { tone: 'open', title, hint: arrived < files.length ? t('share.sentSome', { n: arrived, total: files.length }) : t('share.sent') };
}
