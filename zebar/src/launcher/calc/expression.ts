import { readNumber, type Decimal } from './numbers';

/** "1,5jt", "500rb", "250k": what Indonesians write for thousand, million and billion. */
const SUFFIXES: Record<string, number> = { k: 1e3, rb: 1e3, ribu: 1e3, jt: 1e6, juta: 1e6, miliar: 1e9, milyar: 1e9 };
const NUMBER = /^(?:rp\.?\s*)?(\d[\d.,]*|[.,]\d+)(?:\s*(ribu|rb|juta|jt|miliar|milyar|k)(?![a-z]))?/i;
const SIGNS: [RegExp, Operator][] = [
  [/^(?:\*\*|\^)/, '^'],
  [/^\+/, '+'],
  [/^[-−–]/, '-'],
  [/^(?:[*×·]|x(?![a-z]))/i, '*'],
  [/^[/÷]/, '/'],
  [/^mod(?![a-z])/i, 'mod'],
  [/^(?:dari|of)(?![a-z])/i, 'of'],
];
/** Dates are full of minus signs and slashes, but nobody wants 2026 - 12 - 31. */
const DATE = /^\s*(?:\d{4}-\d{1,2}(?:-\d{1,2})?|\d{1,2}([-/.])\d{1,2}\1\d{2,4})\s*$/;

type Operator = '+' | '-' | '*' | '/' | '^' | 'mod' | 'of';
type Token = { type: 'number'; value: number } | { type: 'operator'; sign: Operator } | { type: 'percent' } | { type: 'open' } | { type: 'close' };

/** A part of the expression: its value, and how it was read ("15% × 240,000"). */
interface Part {
  value: number;
  /** Exactly "15%": after a + or - it is taken of what came before. */
  percent?: number;
  text: string;
}

export interface Result {
  value: number;
  text: string;
}

function tokens(text: string, decimal: Decimal): Token[] | null {
  const list: Token[] = [];
  let at = 0;
  while (at < text.length) {
    const rest = text.slice(at);
    const space = rest.match(/^\s+/);
    if (space) {
      at += space[0].length;
      continue;
    }
    const number = rest.match(NUMBER);
    if (number) {
      const value = readNumber(number[1], decimal);
      if (value === null) return null;
      list.push({ type: 'number', value: value * (SUFFIXES[number[2]?.toLowerCase()] ?? 1) });
      at += number[0].length;
    } else if (rest[0] === '(' || rest[0] === ')') {
      list.push({ type: rest[0] === '(' ? 'open' : 'close' });
      at += 1;
    } else if (rest[0] === '%') {
      // "15%", "15% of 200" and "15% 200" are percent; "10%3" and "10 % 3" are the remainder.
      const numberNext = /^%\s*[\d.,(]/.test(rest);
      const percentOf = numberNext && /\S$/.test(text.slice(0, at)) && /^%\s/.test(rest);
      if (!numberNext || percentOf) list.push({ type: 'percent' });
      if (numberNext) list.push({ type: 'operator', sign: percentOf ? 'of' : 'mod' });
      at += 1;
    } else {
      const sign = SIGNS.find(([pattern]) => pattern.test(rest));
      if (!sign) return null;
      list.push({ type: 'operator', sign: sign[1] });
      at += rest.match(sign[0])![0].length;
    }
  }
  // Still typing: "240000 * 3 +" is "240000 * 3" for now.
  while (list.length > 0 && (list.at(-1)!.type === 'operator' || list.at(-1)!.type === 'open')) list.pop();
  return list;
}

/** Thrown inside `evaluate` only: the text is no calculation. */
class NoCalculation extends Error {}

/**
 * Works out "15% dari 240000", "200000 + 11%", "(2+3) x 4". Null when the text is no
 * calculation: words, a date, or a single number unless `single` allows it.
 */
export function evaluate(text: string, decimal: Decimal, show: (value: number) => string, single = false): Result | null {
  if (!single && DATE.test(text)) return null;
  const list = tokens(text, decimal);
  if (!list?.length) return null;
  let at = 0;
  let steps = 0;
  const next = () => list[at];
  const take = (...signs: Operator[]): Operator | null => {
    const token = next();
    if (token?.type !== 'operator' || !signs.includes(token.sign)) return null;
    at += 1;
    return token.sign;
  };

  // sum: product (+ or - product)*
  function sum(): Part {
    let left = product();
    for (let sign = take('+', '-'); sign; sign = take('+', '-')) {
      const right = product();
      const by = right.percent === undefined ? right.value : left.value * right.value;
      left = { value: sign === '+' ? left.value + by : left.value - by, text: `${left.text} ${sign === '+' ? '+' : '−'} ${right.text}` };
      steps += 1;
    }
    return left;
  }

  // product: signed (* / mod of signed)*, and "2(3+4)"
  function product(): Part {
    let left = signed();
    for (;;) {
      const sign = take('*', '/', 'mod', 'of') ?? (next()?.type === 'open' ? '*' : null);
      if (!sign) return left;
      if (sign === 'of' && left.percent === undefined) throw new NoCalculation(); // "5 dari 10" is not 50
      const right = signed();
      const value = sign === '/' ? left.value / right.value : sign === 'mod' ? left.value % right.value : left.value * right.value;
      left = { value, text: `${left.text} ${sign === '/' ? '÷' : sign === 'mod' ? 'mod' : '×'} ${right.text}` };
      steps += 1;
    }
  }

  function signed(): Part {
    const sign = take('+', '-');
    if (!sign) return power();
    const part = signed();
    return sign === '+' ? part : { value: -part.value, text: `−${part.text}` };
  }

  // power: 2^3^2 is 2^(3^2)
  function power(): Part {
    const base = percent();
    if (!take('^')) return base;
    const exponent = signed();
    steps += 1;
    return { value: base.value ** exponent.value, text: `${base.text}^${exponent.text}` };
  }

  function percent(): Part {
    const part = atom();
    if (next()?.type !== 'percent') return part;
    at += 1;
    return { value: part.value / 100, percent: part.value, text: `${part.text}%` };
  }

  function atom(): Part {
    const token = next();
    at += 1;
    if (token?.type === 'number') return { value: token.value, text: show(token.value) };
    if (token?.type !== 'open') throw new NoCalculation();
    const inside = sum();
    if (next()?.type === 'close') at += 1; // or the end: it is still being typed
    return { value: inside.value, text: `(${inside.text})` };
  }

  try {
    const result = sum();
    if (at < list.length || !Number.isFinite(result.value) || (steps === 0 && !single)) return null;
    return { value: result.value, text: result.text };
  } catch (error) {
    if (error instanceof NoCalculation) return null;
    throw error;
  }
}
