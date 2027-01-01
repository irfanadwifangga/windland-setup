import { useEffect, useMemo, useState } from 'react';
import { QrCode } from 'lucide-react';
import { encode } from 'uqr';
import { runScript } from '../shared/scripts';
import { useLang, type Key } from '../shared/i18n';
import { copyText, type ExtraMode, type ExtraRow } from './extras';

type Translate = ReturnType<typeof useLang>['t'];

/**
 * A QR code to open something on the phone:
 *   "qr https://..."  the text or link you type
 *   "qr", "qr code"   what was copied last
 *   "qr :3000"        a dev server of this PC, one row per network it is on
 */
const QR = /^\s*qr(?:\s?code)?(?:\s+([\s\S]*))?$/i;
const PORT = /^:(\d{1,5})$/;
/** With more, the squares get too small for a phone's camera (also the most zpack.json lets through). */
const MAX_BYTES = 500;

/** `windland launcher clip newest` */
interface Copied {
  ok: boolean;
  text?: string;
  /** It looks like a password or a code: the helper keeps its text to itself. */
  secret?: boolean;
}

/** `windland launcher lan <port>` */
interface Lan {
  ok: boolean;
  addresses?: { ip: string; kind: 'hotspot' | 'wifi' | 'ethernet' }[];
  reach?: 'network' | 'this-pc' | 'nobody';
}

const NETWORKS: Record<string, Key> = {
  hotspot: 'launcher.qrHotspot',
  wifi: 'launcher.qrWifi',
  ethernet: 'launcher.qrEthernet',
};

export function useQr(query: string, enabled: boolean, { t, close }: { t: Translate; close: (refocus: boolean) => void }): ExtraMode | null {
  const typed = enabled ? query.match(QR) : null;
  const text = typed ? (typed[1] ?? '').trim() : null;
  const port = text?.match(PORT)?.[1] ?? null;
  const [copied, setCopied] = useState<Copied | null>(null);
  const [lan, setLan] = useState<{ port: string; answer: Lan } | null>(null);

  // Asked for again each time: something else may have been copied since.
  const wantsCopied = text === '';
  useEffect(() => {
    if (!wantsCopied) return;
    let current = true;
    setCopied(null);
    runScript<Copied>('launcher', ['clip', 'newest'])
      .catch((): Copied => ({ ok: false }))
      .then(answer => current && setCopied(answer));
    return () => {
      current = false;
    };
  }, [wantsCopied]);

  useEffect(() => {
    if (!port) return;
    let current = true;
    runScript<Lan>('launcher', ['lan', port])
      .catch((): Lan => ({ ok: false }))
      .then(answer => current && setLan({ port, answer }));
    return () => {
      current = false;
    };
  }, [port]);

  return useMemo<ExtraMode | null>(() => {
    if (text === null) return null;
    // No title: the code above the rows says what they are.
    const mode = (rows: ExtraRow[], empty = ''): ExtraMode => ({ title: '', rows, empty, hints: [] });
    const row = (content: string, subtitle: string, isCopied = false): ExtraRow => ({
      kind: 'extra',
      key: `qr:${content}`,
      title: content,
      keywords: '',
      icon: <QrCode size={18} />,
      subtitle,
      preview: <QrPicture text={content} />,
      // What is on the clipboard already needs no copying.
      action: t(isCopied ? 'launcher.done' : 'launcher.copy'),
      run: () => {
        close(true);
        if (!isCopied) copyText(content);
      },
    });
    const isTooLong = (content: string) => new TextEncoder().encode(content).length > MAX_BYTES;

    if (port) {
      if (lan?.port !== port) return mode([], t('launcher.loading'));
      const { addresses = [], reach } = lan.answer;
      if (reach === 'nobody') return mode([], t('launcher.qrNobody', { port }));
      if (reach === 'this-pc') return mode([], t('launcher.qrThisPc', { port }));
      return mode(
        addresses.map(({ ip, kind }) => row(`http://${ip}:${port}`, t(NETWORKS[kind]))),
        t('launcher.qrNoNetwork'),
      );
    }
    if (text) return isTooLong(text) ? mode([], t('launcher.qrTooLong')) : mode([row(text, t('launcher.qrScan'))]);
    if (!copied) return mode([], t('launcher.loading'));
    if (copied.secret) return mode([], t('launcher.qrSecret'));
    if (!copied.text) return mode([], t('launcher.qrHint'));
    return isTooLong(copied.text) ? mode([], t('launcher.qrTooLong')) : mode([row(copied.text, t('launcher.qrCopied'), true)]);
  }, [text, port, copied, lan, t, close]);
}

/** Empty squares around the code: scanners need four. */
const BORDER = 4;
/** About this wide, in pixels. */
const WIDTH = 232;
const MIN_SQUARE = 3;

function QrPicture({ text }: { text: string }) {
  const { t } = useLang();
  const { path, squares } = useMemo(() => {
    const { data, size } = encode(text, { border: 0, boostEcc: true });
    // One strip for each run of dark squares.
    const strips = data.flatMap((row, y) =>
      row.flatMap((dark, x) => {
        if (!dark || row[x - 1]) return [];
        const end = row.indexOf(false, x);
        return `M${x} ${y}h${(end === -1 ? size : end) - x}v1H${x}z`;
      }),
    );
    return { path: strips.join(''), squares: size + 2 * BORDER };
  }, [text]);
  // Whole pixels for each square, so they all come out even and sharp.
  const width = squares * Math.max(MIN_SQUARE, Math.floor(WIDTH / squares));
  return (
    <svg
      className="launcher-qr"
      width={width}
      height={width}
      viewBox={`${-BORDER} ${-BORDER} ${squares} ${squares}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={t('launcher.qr')}
    >
      <path d={path} />
    </svg>
  );
}
