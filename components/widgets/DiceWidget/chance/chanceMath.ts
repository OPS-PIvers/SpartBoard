import type { CoinSide, DiceConfig, DiceMode, DiceTally } from '@/types';

export const DIE_SIDES = [4, 6, 8, 10, 12, 20] as const;
export const MAX_ITEMS = 6;
export const MIN_SECTIONS = 2;
export const MAX_SECTIONS = 12;
export const NUMBER_MIN_DEFAULT = 1;
export const NUMBER_MAX_DEFAULT = 100;

export const randInt = (min: number, max: number): number =>
  Math.floor(Math.random() * (max - min + 1)) + min;

const clampInt = (
  n: number | undefined,
  min: number,
  max: number,
  d: number
) =>
  typeof n === 'number' && Number.isFinite(n)
    ? Math.min(max, Math.max(min, Math.round(n)))
    : d;

export interface ChanceSetup {
  mode: DiceMode;
  count: number;
  sides: number;
  sections: number;
  min: number;
  max: number;
}

export const readSetup = (config: DiceConfig): ChanceSetup => {
  const mode = config.mode ?? 'dice';
  const sides = (DIE_SIDES as readonly number[]).includes(config.sides ?? 6)
    ? (config.sides ?? 6)
    : 6;
  const a = clampInt(config.numberMin, -9999, 9999, NUMBER_MIN_DEFAULT);
  const b = clampInt(config.numberMax, -9999, 9999, NUMBER_MAX_DEFAULT);
  const sections = clampInt(
    config.spinnerSections,
    MIN_SECTIONS,
    MAX_SECTIONS,
    6
  );
  const count =
    mode === 'coin'
      ? clampInt(config.coinCount, 1, MAX_ITEMS, 1)
      : mode === 'number'
        ? clampInt(config.numberCount, 1, MAX_ITEMS, 1)
        : mode === 'spinner'
          ? sections
          : clampInt(config.count, 1, MAX_ITEMS, 1);
  return {
    mode,
    count,
    sides,
    sections,
    min: Math.min(a, b),
    max: Math.max(a, b),
  };
};

/** Config key the face stepper writes in each mode, with its bounds. */
export const countField = (
  mode: DiceMode
): { key: keyof DiceConfig; min: number; max: number } => {
  if (mode === 'coin') return { key: 'coinCount', min: 1, max: MAX_ITEMS };
  if (mode === 'number') return { key: 'numberCount', min: 1, max: MAX_ITEMS };
  if (mode === 'spinner')
    return { key: 'spinnerSections', min: MIN_SECTIONS, max: MAX_SECTIONS };
  return { key: 'count', min: 1, max: MAX_ITEMS };
};

/** Identifies a setup so a tally resets when dice, coins or sections change. */
export const tallyKey = (s: ChanceSetup): string | null => {
  if (s.mode === 'dice') return `dice:${s.count}d${s.sides}`;
  if (s.mode === 'coin') return 'coin';
  if (s.mode === 'spinner') return `spinner:${s.sections}`;
  return null;
};

/** Every outcome the tally shows a bar for, in order. */
export const tallyOutcomes = (s: ChanceSetup): string[] => {
  if (s.mode === 'coin') return ['heads', 'tails'];
  if (s.mode === 'spinner')
    return Array.from({ length: s.sections }, (_, i) => String(i + 1));
  if (s.mode === 'dice') {
    const lo = s.count;
    const hi = s.count * s.sides;
    return Array.from({ length: hi - lo + 1 }, (_, i) => String(lo + i));
  }
  return [];
};

/** Dice count their total, coins count each side, spinners their section. */
export const tallyHits = (
  mode: DiceMode,
  result: number[] | CoinSide[] | number
): string[] => {
  if (mode === 'coin') return (result as CoinSide[]).map(String);
  if (mode === 'spinner') return [String(result)];
  if (mode === 'dice') {
    const values = result as number[];
    return [String(values.reduce((a, b) => a + b, 0))];
  }
  return [];
};

export const addToTally = (
  tally: DiceTally | undefined,
  key: string,
  hits: string[]
): DiceTally => {
  const counts = tally?.key === key ? { ...tally.counts } : {};
  for (const h of hits) counts[h] = (counts[h] ?? 0) + 1;
  return { key, counts };
};

export interface GridFit {
  cols: number;
  rows: number;
  size: number;
}

/** Largest square item size that fits `n` items in a w x h box. */
export const fitGrid = (
  n: number,
  w: number,
  h: number,
  gap: number
): GridFit => {
  let best: GridFit = { cols: n, rows: 1, size: 0 };
  // Balanced rows only, so 6 dice never sit as 5 + 1.
  for (let rows = 1; rows <= n; rows++) {
    const cols = Math.ceil(n / rows);
    if (Math.ceil(n / cols) !== rows) continue;
    const size = Math.min(
      (w - gap * (cols - 1)) / cols,
      (h - gap * (rows - 1)) / rows
    );
    if (size > best.size) best = { cols, rows, size };
  }
  return { ...best, size: Math.max(0, Math.floor(best.size)) };
};

/** Wheel rotation (deg) that puts section `n` (1-based) under the top pointer. */
export const restingRotation = (n: number, sections: number): number => {
  const step = 360 / sections;
  return (((-(n - 0.5) * step) % 360) + 360) % 360;
};

/** Next rotation: whole turns past `from`, landing inside section `n`. */
export const spinRotation = (
  from: number,
  n: number,
  sections: number,
  turns: number,
  jitter: number
): number => {
  const step = 360 / sections;
  const target = restingRotation(n, sections) + jitter * step * 0.35;
  const delta = (((target - from) % 360) + 360) % 360;
  return from + turns * 360 + delta;
};
