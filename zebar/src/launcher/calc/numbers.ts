/** The sign before the decimals: "1.5" or "1,5". The other one groups thousands. */
export type Decimal = '.' | ',';

const other = (sign: Decimal): Decimal => (sign === '.' ? ',' : '.');

/** "1.234" and "1,234": one sign with exactly three digits after it can be read both ways. */
const EITHER_WAY = /^[1-9]\d{0,2}([.,])\d{3}$/;

/**
 * "1.500.000", "1,5", ".5". `decimal` only matters for a number that can be read both ways.
 * Null for what is no number: "1.2.3", and "0812" (a code, or the start of a phone number).
 */
export function readNumber(text: string, decimal: Decimal): number | null {
  const typed = text.replace(/(\d)[.,]$/, '$1'); // the sign was typed, its digits are still to come
  if (!/^(\d[\d.,]*|[.,]\d+)$/.test(typed) || /^0\d/.test(typed)) return null;
  const signs = typed.replace(/\d/g, '');
  const last = signs.at(-1) as Decimal | undefined;
  if (!last) return Number(typed);

  const either = typed.match(EITHER_WAY);
  const split = either ? decimal : signs.length === 1 || signs.indexOf(last) === signs.length - 1 ? last : other(last);
  const [whole, decimals = '', ...rest] = typed.split(split);
  if (rest.length > 0) return null;
  const grouped = whole.split(other(split));
  const isGrouped = grouped.length === 1 || (/^\d{1,3}$/.test(grouped[0]) && grouped.slice(1).every(group => /^\d{3}$/.test(group)));
  if (!isGrouped || /[.,]/.test(decimals)) return null;
  return Number(`${grouped.join('') || '0'}.${decimals || '0'}`);
}

/**
 * The ways to read the numbers in a text, the likely one first. "240.000" is 240 thousand in
 * any language (nobody types zeros after the decimal sign); otherwise the language decides.
 */
export function readings(text: string, locale: string): Decimal[] {
  const round = text.match(/(?<![\d.,])[1-9]\d{0,2}([.,])\d\d0(?![\d.,])/);
  const first = round ? other(round[1] as Decimal) : decimalOf(locale);
  return [first, other(first)];
}

function decimalOf(locale: string): Decimal {
  return (1.5).toLocaleString(locale).includes(',') ? ',' : '.';
}

/** Past this a number has more digits than JavaScript keeps. */
const EXACT = 1e15;

interface Format {
  /** The most decimals. A number below 1 may have more, so that its digits show: 0.03937. */
  decimals: number;
  grouping?: boolean;
}

/** "36,000" or "36.000", without the noise of 0.1 + 0.2. */
export function formatNumber(value: number, locale: string, { decimals, grouping = true }: Format): string {
  if (Math.abs(value) >= EXACT) return Number(value.toPrecision(7)).toExponential();
  const clean = Number(value.toPrecision(12)) || 0; // never "-0"
  const isSmall = Math.abs(clean) < 1 && decimals > 1;
  const digits = isSmall ? { maximumSignificantDigits: Math.max(decimals, 4) } : { maximumFractionDigits: decimals };
  return clean.toLocaleString(locale, { ...digits, useGrouping: grouping });
}
