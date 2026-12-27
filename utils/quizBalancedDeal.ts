import type { QuizSessionBankSlot } from '@/types';
import { letterLabel } from '@/utils/letterLabel';

export const DEALT_HISTORY_CAP = 150;

export function isBalancedSlot(slot: QuizSessionBankSlot): boolean {
  return (
    slot.dealing === 'balanced' &&
    slot.count > 0 &&
    slot.poolQuestionIds.length > 0
  );
}

export function dealFromRotation(
  pool: readonly string[],
  count: number,
  dealt: number,
  seen: ReadonlySet<string>
): string[] {
  const n = pool.length;
  if (n === 0 || count < 1) return [];
  const start = (((Math.max(0, dealt) * count) % n) + n) % n;
  const turn = Array.from({ length: n }, (_, i) => pool[(start + i) % n]);
  const unseen = turn.filter((id) => !seen.has(id));
  const fill = turn.filter((id) => seen.has(id));
  return [...unseen, ...fill].slice(0, Math.min(count, n));
}

export function servedVersionLabels(
  slots: readonly QuizSessionBankSlot[] | undefined,
  servedQuestionIds: readonly string[] | undefined
): string[] {
  if (!slots || !servedQuestionIds || servedQuestionIds.length === 0) return [];
  const served = new Set(servedQuestionIds);
  const labels: string[] = [];
  for (const slot of slots) {
    if (!isBalancedSlot(slot)) continue;
    slot.poolQuestionIds.forEach((id, index) => {
      if (served.has(id)) labels.push(`Version ${letterLabel(index)}`);
    });
  }
  return labels;
}
