import { evaluate } from './expression';
import { formatNumber, readings } from './numbers';
import { convert } from './units';

/** What the launcher answers by itself while you type: a calculation or a conversion. */
export interface Answer {
  /** "36,000", "3.107 mi". */
  text: string;
  /** What it understood: "15% × 240,000", "5 km". */
  detail: string;
  /** The number alone, to paste: no thousands separators, no unit. */
  copy: string;
}

/** Decimals of a calculation. */
const DECIMALS = 6;

/**
 * Empty when the text is neither. "=" in front asks for a calculation, so a date or a single
 * number ("=1,5jt") gets an answer too. Two answers when a number can be read two ways.
 */
export function answers(text: string, locale: string): Answer[] {
  const asked = text.trimStart().startsWith('=');
  const typed = asked ? text.trimStart().slice(1) : text;
  const found: Answer[] = [];
  for (const decimal of readings(typed, locale)) {
    const result = evaluate(typed, decimal, value => formatNumber(value, locale, { decimals: DECIMALS }), asked);
    if (result) {
      found.push({
        text: formatNumber(result.value, locale, { decimals: DECIMALS }),
        detail: result.text,
        copy: formatNumber(result.value, locale, { decimals: DECIMALS, grouping: false }),
      });
      continue;
    }
    for (const { amount, from, value, to, decimals, step } of convert(typed, decimal) ?? []) {
      const show = (number: number, grouping = true) => formatNumber(number, locale, { decimals, grouping });
      const source = `${formatNumber(amount, locale, { decimals: DECIMALS })} ${from}`;
      const isBinary = /^[KMGT]iB$/.test(to) && /^[KMGT]B$/.test(from);
      found.push({
        text: `${show(value)} ${to}`,
        detail: step
          ? `${source} · 1 ${step.one} = ${show(step.count)} ${step.of}${step.windows ? ' (Windows)' : ''}`
          : isBinary
            ? `${source} · Windows: ${show(value)} ${to.replace('i', '')}`
            : source,
        copy: show(value, false),
      });
    }
  }
  return found.filter((answer, index) => found.findIndex(same => same.text === answer.text) === index);
}
