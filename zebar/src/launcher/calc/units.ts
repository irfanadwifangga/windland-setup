import { readNumber, type Decimal } from './numbers';

type Kind = 'length' | 'weight' | 'temperature' | 'volume' | 'speed' | 'time' | 'storage' | 'bandwidth' | 'css';

interface Unit {
  kind: Kind;
  label: string;
  /** How many of the kind's base unit (meter, gram, byte, ...) one of these is. */
  size: number;
  /** Temperatures do not share their zero: added after multiplying, to get kelvin. */
  offset?: number;
  names: string;
  /** What it becomes when no other unit is named. Time has none: "10 min" says enough already. */
  usual?: string;
  /** Storage named in steps of 1000, which Windows counts in steps of 1024: how many steps. */
  steps?: number;
}

/** The most decimals worth showing. */
const DECIMALS: Record<Kind, number> = { length: 3, weight: 3, temperature: 1, volume: 3, speed: 2, time: 2, storage: 2, bandwidth: 2, css: 4 };

const UNITS: Unit[] = [
  { kind: 'length', label: 'mm', size: 0.001, names: 'mm', usual: 'in' },
  { kind: 'length', label: 'cm', size: 0.01, names: 'cm', usual: 'in' },
  { kind: 'length', label: 'm', size: 1, names: 'm meter meters metre metres', usual: 'ft' },
  { kind: 'length', label: 'km', size: 1000, names: 'km', usual: 'mi' },
  { kind: 'length', label: 'in', size: 0.0254, names: 'in inch inches inci "', usual: 'cm' },
  { kind: 'length', label: 'ft', size: 0.3048, names: "ft feet foot kaki '", usual: 'm' },
  { kind: 'length', label: 'yd', size: 0.9144, names: 'yd yard yards', usual: 'm' },
  { kind: 'length', label: 'mi', size: 1609.344, names: 'mi mile miles mil', usual: 'km' },

  { kind: 'weight', label: 'mg', size: 0.001, names: 'mg', usual: 'g' },
  { kind: 'weight', label: 'g', size: 1, names: 'g gr gram grams', usual: 'oz' },
  { kind: 'weight', label: 'ons', size: 100, names: 'ons', usual: 'g' }, // Indonesian: 100 g, not an ounce
  { kind: 'weight', label: 'kg', size: 1000, names: 'kg kilo', usual: 'lb' },
  { kind: 'weight', label: 't', size: 1e6, names: 't ton tons tonne', usual: 'kg' },
  { kind: 'weight', label: 'oz', size: 28.349523125, names: 'oz ounce ounces', usual: 'g' },
  { kind: 'weight', label: 'lb', size: 453.59237, names: 'lb lbs pound pounds pon', usual: 'kg' },

  { kind: 'temperature', label: '°C', size: 1, offset: 273.15, names: 'c °c celsius', usual: '°F' },
  { kind: 'temperature', label: '°F', size: 5 / 9, offset: 273.15 - 160 / 9, names: 'f °f fahrenheit', usual: '°C' },
  { kind: 'temperature', label: 'K', size: 1, offset: 0, names: 'k kelvin', usual: '°C' },

  { kind: 'volume', label: 'ml', size: 1, names: 'ml', usual: 'fl oz' },
  { kind: 'volume', label: 'l', size: 1000, names: 'l liter liters litre litres', usual: 'gal' },
  { kind: 'volume', label: 'fl oz', size: 29.5735295625, names: 'floz', usual: 'ml' },
  { kind: 'volume', label: 'cup', size: 236.5882365, names: 'cup cups', usual: 'ml' },
  { kind: 'volume', label: 'tbsp', size: 14.78676478125, names: 'tbsp', usual: 'ml' },
  { kind: 'volume', label: 'tsp', size: 4.92892159375, names: 'tsp', usual: 'ml' },
  { kind: 'volume', label: 'gal', size: 3785.411784, names: 'gal gallon gallons', usual: 'l' },

  { kind: 'speed', label: 'km/h', size: 1 / 3.6, names: 'km/h kmh kph km/jam', usual: 'mph' },
  { kind: 'speed', label: 'mph', size: 0.44704, names: 'mph', usual: 'km/h' },
  { kind: 'speed', label: 'm/s', size: 1, names: 'm/s mps', usual: 'km/h' },
  { kind: 'speed', label: 'kn', size: 1852 / 3600, names: 'kn knot knots', usual: 'km/h' },

  { kind: 'time', label: 'ms', size: 0.001, names: 'ms' },
  { kind: 'time', label: 's', size: 1, names: 's sec secs second seconds dtk detik' },
  { kind: 'time', label: 'min', size: 60, names: 'min mins minute minutes mnt menit' },
  { kind: 'time', label: 'h', size: 3600, names: 'h hr hrs hour hours jam' },
  { kind: 'time', label: 'd', size: 86_400, names: 'd day days hari' },
  { kind: 'time', label: 'w', size: 604_800, names: 'w week weeks minggu' },

  { kind: 'storage', label: 'B', size: 1, names: 'b byte bytes', steps: 0 },
  { kind: 'storage', label: 'KB', size: 1e3, names: 'kb', usual: 'KiB', steps: 1 },
  { kind: 'storage', label: 'MB', size: 1e6, names: 'mb', usual: 'MiB', steps: 2 },
  { kind: 'storage', label: 'GB', size: 1e9, names: 'gb', usual: 'GiB', steps: 3 },
  { kind: 'storage', label: 'TB', size: 1e12, names: 'tb', usual: 'TiB', steps: 4 },
  { kind: 'storage', label: 'KiB', size: 1024, names: 'kib', usual: 'KB' },
  { kind: 'storage', label: 'MiB', size: 1024 ** 2, names: 'mib', usual: 'MB' },
  { kind: 'storage', label: 'GiB', size: 1024 ** 3, names: 'gib', usual: 'GB' },
  { kind: 'storage', label: 'TiB', size: 1024 ** 4, names: 'tib', usual: 'TB' },

  { kind: 'bandwidth', label: 'Kbps', size: 1e3, names: 'kbps', usual: 'KB/s' },
  { kind: 'bandwidth', label: 'Mbps', size: 1e6, names: 'mbps mbit mbit/s', usual: 'MB/s' },
  { kind: 'bandwidth', label: 'Gbps', size: 1e9, names: 'gbps gbit gbit/s', usual: 'MB/s' },
  { kind: 'bandwidth', label: 'KB/s', size: 8e3, names: 'kb/s', usual: 'Kbps' },
  { kind: 'bandwidth', label: 'MB/s', size: 8e6, names: 'mb/s', usual: 'Mbps' },
  { kind: 'bandwidth', label: 'GB/s', size: 8e9, names: 'gb/s', usual: 'Gbps' },

  { kind: 'css', label: 'px', size: 1, names: 'px', usual: 'rem' },
  { kind: 'css', label: 'rem', size: 16, names: 'rem', usual: 'px' },
  { kind: 'css', label: 'pt', size: 4 / 3, names: 'pt', usual: 'px' },
];

const BY_NAME = new Map(UNITS.flatMap(unit => unit.names.split(' ').map(name => [name, unit] as const)));
const byLabel = (label: string) => UNITS.find(unit => unit.label === label)!;

const AMOUNT = /^\s*([-−]?)\s*(\d[\d.,]*|[.,]\d+)\s*(\S.*)$/;
const BETWEEN = new Set(['to', 'ke', 'in', 'jadi', 'dalam']);

export interface Conversion {
  amount: number;
  from: string;
  value: number;
  to: string;
  decimals: number;
  /** Storage counts in steps of 1000, or 1024 like Windows: "1 GB" and "1,024 MB". */
  step?: { one: string; count: number; of: string; windows: boolean };
}

/** "5 km mi", "72f to c", "24px": the units named, or the usual other one. Null: no units in it. */
export function convert(text: string, decimal: Decimal): Conversion[] | null {
  const typed = text.match(AMOUNT);
  if (!typed) return null;
  const size = readNumber(typed[2], decimal);
  if (size === null) return null;
  const amount = typed[1] ? -size : size;
  const words = typed[3]
    .toLowerCase()
    .replace(/->|→|=/g, ' to ')
    .trim()
    .split(/\s+/);
  const from = BY_NAME.get(words[0]);
  // "5 ft in m" has a word between the units; in "5 cm in" that word is the unit.
  const named = words.length === 3 && BETWEEN.has(words[1]) ? words[2] : words.length === 2 ? words[1] : null;
  if (!from || words.length > 3 || (words.length === 3 && named === null)) return null;
  const stillTyping = named !== null && BETWEEN.has(named) && !BY_NAME.has(named); // "5 km to"
  const to = named === null || stillTyping ? (from.usual ? byLabel(from.usual) : undefined) : BY_NAME.get(named);
  if (!to || to.kind !== from.kind || to === from) return null;

  const base = { amount, from: from.label, to: to.label, decimals: DECIMALS[from.kind] };
  if (from.steps !== undefined && to.steps !== undefined) {
    const steps = from.steps - to.steps;
    const [big, small] = steps > 0 ? [from, to] : [to, from];
    return [1000, 1024].map(step => ({
      ...base,
      value: amount * step ** steps,
      step: { one: big.label, count: step ** Math.abs(steps), of: small.label, windows: step === 1024 },
    }));
  }
  const inBase = amount * from.size + (from.offset ?? 0);
  return [{ ...base, value: (inBase - (to.offset ?? 0)) / to.size }];
}
