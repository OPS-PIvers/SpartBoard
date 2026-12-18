import type { StudentOverride } from '@/types';

export function applyTimeMultiplier(
  ms: number,
  multiplier: StudentOverride['timeMultiplier']
): number {
  if (multiplier === 'unlimited') return Infinity;
  if (multiplier === 1.5 || multiplier === 2) return ms * multiplier;
  return ms;
}
