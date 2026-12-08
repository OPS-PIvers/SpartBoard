// Numbers, chart colors and day ranges shared by every Analytics tab.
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
