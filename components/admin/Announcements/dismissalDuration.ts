export type DismissalUnit = 'seconds' | 'minutes';

// Largest dismissal duration the form accepts: one day, in the chosen unit.
export const maxDismissalDuration = (unit: DismissalUnit): number =>
  unit === 'minutes' ? 1440 : 86400;

// Re-expresses a duration in another unit so the same time is kept.
export function convertDismissalDuration(
  value: number,
  from: DismissalUnit,
  to: DismissalUnit
): number {
  if (from === to) return value;
  const converted = to === 'minutes' ? Math.round(value / 60) : value * 60;
  return Math.min(maxDismissalDuration(to), Math.max(1, converted));
}
