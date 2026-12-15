import type { CoinSide } from '@/types';

export const COIN_FLIP_MS = 1400;
export const SPIN_MS = 3200;

export const SIDE_STYLE: Record<
  CoinSide,
  { face: string; rim: string; ink: string }
> = {
  heads: { face: '#f2c94c', rim: '#c99a1d', ink: '#5b4306' },
  tails: { face: '#d5dbe3', rim: '#97a3b3', ink: '#334155' },
};

/** Muted section colors, each paired with the label color that reads on it. */
export const SECTION_COLORS: ReadonlyArray<readonly [string, string]> = [
  ['#3b82f6', '#ffffff'],
  ['#f59e0b', '#1f2937'],
  ['#10b981', '#ffffff'],
  ['#ef4444', '#ffffff'],
  ['#38bdf8', '#0f172a'],
  ['#f97316', '#1f2937'],
  ['#14b8a6', '#ffffff'],
  ['#facc15', '#1f2937'],
  ['#6366f1', '#ffffff'],
  ['#84cc16', '#1f2937'],
  ['#ec4899', '#ffffff'],
  ['#64748b', '#ffffff'],
];
