export type DismissalUnit = 'seconds' | 'minutes';

export const maxDismissalDuration = (unit: DismissalUnit): number =>
  unit === 'minutes' ? 1440 : 86400;

export function convertDismissalDuration(
  value: number,
  from: DismissalUnit,
  to: DismissalUnit
): number {
  if (from === to) return value;
  const converted = to === 'minutes' ? Math.round(value / 60) : value * 60;
  return Math.min(maxDismissalDuration(to), Math.max(1, converted));
}
