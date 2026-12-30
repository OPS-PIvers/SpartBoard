export const ANALYTICS_NUMBER = new Intl.NumberFormat();

export const chartTheme = {
  grid: '#e2e8f0',
  axisText: '#64748b',
};

export const ANALYTICS_DAY_RANGES = [
  { days: 7, label: '7d' },
  { days: 30, label: '30d' },
  { days: 90, label: '90d' },
] as const;
export type AnalyticsDayRange = (typeof ANALYTICS_DAY_RANGES)[number]['days'];

export const INK = {
  navy: '#2d3f89',
  mid: '#6b80cf',
  pale: '#a9b6e6',
  muted: '#94a3b8',
} as const;

export const HEAD_CELL =
  'px-3 py-2.5 text-xs font-semibold text-slate-600 align-bottom';
export const BODY_CELL = 'px-3 py-2.5 text-sm text-slate-700 tabular-nums';

export const centralDay = (ms: number): string =>
  new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
