import type { GuidedLearningStep } from '@/types';

export function tourPlaytestKey(
  steps: readonly Pick<GuidedLearningStep, 'id' | 'tour'>[]
): string {
  const source = JSON.stringify(
    steps.map((s) => [
      s.id,
      s.tour?.anchor ?? null,
      s.tour?.action ?? null,
      s.tour?.value ?? null,
    ])
  );
  let hash = 0x811c9dc5;
  for (let i = 0; i < source.length; i++) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}
