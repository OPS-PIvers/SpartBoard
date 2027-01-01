import type { QuizQuestion } from '@/types';

const targetKey = (q: QuizQuestion): string =>
  (q.targets ?? [])
    .map((t) => t.id)
    .sort()
    .join(',');

export function markTargetEdits(
  before: readonly QuizQuestion[],
  after: QuizQuestion[]
): QuizQuestion[] {
  const previous = new Map(before.map((q) => [q.id, q]));
  return after.map((q) => {
    const old = previous.get(q.id);
    if (!old) return q;
    return old.targetsEdited || targetKey(old) !== targetKey(q)
      ? { ...q, targetsEdited: true }
      : q;
  });
}
