import { useMemo } from 'react';
import { Calculator } from 'lucide-react';
import type { useLang } from '../shared/i18n';
import { answers, type Answer } from './calc/answers';
import { formatNumber, readings } from './calc/numbers';
import { noteLengths, type NoteLength } from './calc/tempo';
import { copyText, type ExtraMode, type ExtraRow } from './extras';

type Translate = ReturnType<typeof useLang>['t'];

/** Milliseconds, as precise as a delay or a reverb takes them. */
const MS_DECIMALS = 2;

interface Context {
  t: Translate;
  locale: string;
  close: (refocus: boolean) => void;
}

export interface Answers {
  /** "= ...": the launcher shows only this list. */
  mode: ExtraMode | null;
  /** The rows to show above the other results of a plain text, and what to call them. */
  title: string;
  rows: ExtraRow[];
}

/**
 * What the launcher works out by itself (see calc/): "15% of 240000", "5 km mi", "120 bpm".
 * The answer is there while you type; Enter copies it.
 */
export function useAnswers(query: string, enabled: boolean, { t, locale, close }: Context): Answers {
  return useMemo<Answers>(() => {
    const text = enabled ? query.trim() : '';
    const copies = (value: string) => () => {
      close(true);
      copyText(value);
    };

    const notes = readings(text, locale)
      .map(decimal => noteLengths(text, decimal))
      .find(found => found !== null);
    if (notes) {
      const show = (ms: number, grouping = true) => formatNumber(ms, locale, { decimals: MS_DECIMALS, grouping });
      const rows = notes.map<ExtraRow>(length => ({
        kind: 'extra',
        key: `note:${length.note}:${length.kind}`,
        title: `${show(length.ms)} ms`,
        keywords: '',
        icon: <span className="launcher-note-length">{length.note}</span>,
        subtitle: describe(length, notes.length === 3, show, t),
        action: t('launcher.copy'),
        run: copies(show(length.ms, false)),
      }));
      return { mode: null, title: t('launcher.tempo'), rows };
    }

    const title = t('launcher.answer');
    const rows = answers(text, locale).map<ExtraRow>((answer: Answer) => ({
      kind: 'extra',
      key: `answer:${answer.text}`,
      title: answer.text,
      keywords: '',
      icon: <Calculator size={18} />,
      subtitle: answer.detail,
      action: t('launcher.copy'),
      run: copies(answer.copy),
    }));
    return { mode: text.startsWith('=') ? { title, rows, empty: t('launcher.calcHint'), hints: [] } : null, title, rows };
  }, [query, enabled, t, locale, close]);
}

/** A note of the whole list tells its dotted and triplet length too; picked out, they have rows of their own. */
function describe({ note, kind, dotted, triplet }: NoteLength, isPicked: boolean, show: (ms: number) => string, t: Translate) {
  if (isPicked) return t(kind === 'dotted' ? 'launcher.noteDotted' : kind === 'triplet' ? 'launcher.noteTriplet' : 'launcher.noteStraight');
  const others = t('launcher.noteOthers', { dotted: show(dotted), triplet: show(triplet) });
  return note === '1/1' ? `${t('launcher.noteBar')} · ${others}` : others;
}
