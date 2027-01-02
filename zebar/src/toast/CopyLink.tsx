import { useEffect, useState, type MouseEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check } from 'lucide-react';
import { toHex } from '../shared/hex';
import { useLang } from '../shared/i18n';
import { runScript } from '../shared/scripts';
import { Swap } from '../shared/Swap';
import { CardButton } from './CardButton';

/** How long it says that the link is copied. */
const COPIED_MS = 1800;
const FLOOD = { initial: { scale: 0 }, animate: { scale: 1 }, transition: { duration: 0.5, ease: [0.3, 0, 0.1, 1] as const } };

/** Copies a link, and says for a moment whether that worked: the color runs in from where you clicked, and the words roll over. */
export function CopyLink({ url }: { url: string }) {
  const { t } = useLang();
  const [result, setResult] = useState<'done' | 'failed' | null>(null);
  const [from, setFrom] = useState({ left: 0, top: 0 });
  useEffect(() => {
    if (!result) return;
    const id = window.setTimeout(() => setResult(null), COPIED_MS);
    return () => window.clearTimeout(id);
  }, [result]);

  function copy(event: MouseEvent<HTMLButtonElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    // A key has no place: then from the middle.
    setFrom(event.detail > 0 ? { left: event.clientX - box.left, top: event.clientY - box.top } : { left: box.width / 2, top: box.height / 2 });
    void runScript<{ ok: boolean }>('launcher', ['copy-text', toHex(url)]).then(
      ({ ok }) => setResult(ok ? 'done' : 'failed'),
      () => setResult('failed'),
    );
  }

  return (
    <CardButton className={result === 'done' ? 'card-button-done' : ''} onClick={copy} aria-live="polite">
      <AnimatePresence>
        {result === 'done' && (
          <motion.span key="flood" className="card-button-flood" exit={{ opacity: 0 }} transition={{ duration: 0.3 }} aria-hidden>
            <motion.span style={from} {...FLOOD} />
          </motion.span>
        )}
      </AnimatePresence>
      <Swap id={result ?? 'link'}>
        {result === 'done' && (
          <span className="card-button-check" data-move="draw">
            <Check size={14} strokeWidth={2.5} />
          </span>
        )}
        {t(result === 'done' ? 'file.justCopied' : result === 'failed' ? 'file.error' : 'file.copyLink')}
      </Swap>
    </CardButton>
  );
}
