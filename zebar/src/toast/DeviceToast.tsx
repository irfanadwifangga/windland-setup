import { useEffect } from 'react';
import { Headphones, HardDrive, PlugZap, Speaker, Unplug, Usb, Wifi, WifiOff, type LucideIcon } from 'lucide-react';
import { formatDuration } from '../shared/duration';
import { fileSize } from '../shared/fileSize';
import { useLang, type Translate } from '../shared/i18n';
import { Marquee } from '../shared/Marquee';
import { runScript, watchScript } from '../shared/scripts';
import { CardButton } from './CardButton';

/** One line of `windland devices watch` (helper/src/devices.rs). */
export type DeviceNews =
  /** `away`: for how many seconds it was gone. */
  | { kind: 'internet'; isOn: boolean; away: number }
  | { kind: 'sound'; name: string }
  | { kind: 'drive'; isHere: boolean; letter: string; name: string; free: number; size: number }
  | { kind: 'charger'; isIn: boolean; percent: number };

/** The internet, the sound output, drives and the charger, as they change. Windows makes the sounds for those itself. */
export function useDeviceNews(push: (news: DeviceNews) => void) {
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    void watchScript<{ ok: boolean } & (DeviceNews | { kind: 'watching' })>('devices', news => {
      if (news.ok && news.kind !== 'watching') push(news);
    })
      .then(kill => (cancelled ? kill() : (stop = kill)))
      .catch(error => console.warn('[windland] device watcher failed', error));
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [push]);
}

/** The same thing again takes the place of what was said about it. */
export const deviceKey = (news: DeviceNews) => `device-${news.kind === 'drive' ? news.letter : news.kind}`;

interface Saying {
  Icon: LucideIcon;
  /** See shared/moves.css. */
  move: string;
  /** It is gone. */
  isOff?: boolean;
  about: string;
  title: string;
  note?: string;
}

function say(news: DeviceNews, t: Translate): Saying {
  switch (news.kind) {
    case 'internet':
      return news.isOn
        ? { Icon: Wifi, move: 'signal', about: 'Internet', title: t('toast.online'), note: t('toast.onlineAfter', { time: formatDuration(news.away) }) }
        : { Icon: WifiOff, move: 'cut', isOff: true, about: 'Internet', title: t('toast.offline'), note: t('toast.offlineNote') };
    case 'sound':
      return { Icon: /head|ear|buds|airpods/i.test(news.name) ? Headphones : Speaker, move: 'beat', about: t('toast.soundFrom'), title: news.name };
    case 'charger':
      return { Icon: news.isIn ? PlugZap : Unplug, move: news.isIn ? 'plug' : 'unplug', isOff: !news.isIn, about: t('toast.charger'), title: t(news.isIn ? 'toast.chargerIn' : 'toast.chargerOut'), note: t('toast.battery', { percent: news.percent }) };
    case 'drive':
      return {
        Icon: news.isHere ? Usb : HardDrive,
        move: news.isHere ? 'plug' : 'shake',
        isOff: !news.isHere,
        about: `Drive ${news.letter}:`,
        title: news.name || t('toast.driveNoName'),
        note: news.isHere ? t('toast.driveFree', { free: fileSize(news.free), size: fileSize(news.size) }) : t('toast.driveGone'),
      };
  }
}

export function DeviceContent({ news, onDone }: { news: DeviceNews; onDone: () => void }) {
  const { t } = useLang();
  const { Icon, move, isOff, about, title, note } = say(news, t);
  function open(letter: string) {
    void runScript('devices', ['open', letter]).catch(() => {});
    onDone();
  }
  return (
    <div className="toast-body toast-still">
      <span className={`toast-icon ${isOff ? 'toast-icon-off' : ''}`} data-move={move}>
        <Icon size={18} />
      </span>
      <span className="toast-text">
        <span className="toast-app">{about}</span>
        <Marquee className="toast-title">{title}</Marquee>
        {note && <span className="toast-message">{note}</span>}
        {news.kind === 'drive' && news.isHere && (
          <span className="toast-actions">
            <CardButton look="main" onClick={() => open(news.letter)}>
              {t('file.open')}
            </CardButton>
          </span>
        )}
      </span>
    </div>
  );
}
