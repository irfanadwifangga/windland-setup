import { useCallback, useEffect, useRef, useState } from 'react';
import { useLang } from '../shared/i18n';
import { spawnScript } from '../shared/scripts';
import { onShare } from '../shared/share';
import { shelfHasMore } from '../shared/shelf';
import { isOver, next, started, type ShareLine, type Sharing } from './sharing';

/**
 * Runs `windland share` for the launcher, one at a time. `sharing` is there from the moment the
 * QR code is ready until it is closed; closing it ends the helper, and with it the phone's page.
 */
export function useShare() {
  const { lang } = useLang();
  const langRef = useRef(lang);
  langRef.current = lang;
  const [sharing, setSharing] = useState<Sharing | null>(null);
  const helper = useRef<{ stop: () => void } | null>(null);
  const turn = useRef(0);

  const close = useCallback(() => {
    turn.current += 1;
    helper.current?.stop();
    helper.current = null;
    setSharing(null);
  }, []);

  useEffect(
    () =>
      onShare(async args => {
        close();
        const mine = turn.current;
        let latest = started(args[0] === 'receive' ? 'receive' : 'send');
        const onLine = (line: ShareLine) => {
          if (mine !== turn.current) return;
          latest = next(latest, line);
          if (line.ok && line.state === 'done' && latest.direction === 'receive') shelfHasMore();
          if (isOver(latest)) close();
          else setSharing(latest);
        };
        const fail = (error: string) => onLine({ ok: false, error });
        try {
          const child = await spawnScript<ShareLine>('share', [...args, langRef.current], onLine, () => {
            // It says why before it ends; without that, the code on the screen leads nowhere.
            if (!latest.ended) fail('windland share');
          });
          if (mine === turn.current) helper.current = child;
          else child.stop();
        } catch (error) {
          fail(String(error));
        }
      }),
    [close],
  );

  return { sharing, close };
}
