import type { Rubric, WrittenAnswerAnnotation } from '@/types';

export type RubricStrandTag = NonNullable<
  WrittenAnswerAnnotation['rubricCriteria']
>[number];

export function toggleStrandTag(
  current: RubricStrandTag[] | undefined,
  criterionId: string,
  rubric: Rubric
): RubricStrandTag[] | undefined {
  const existing = current ?? [];
  const isOn = existing.some((t) => t.criterionId === criterionId);
  if (isOn) {
    const next = existing.filter((t) => t.criterionId !== criterionId);
    return next.length > 0 ? next : undefined;
  }
  const criterion = rubric.criteria.find((c) => c.id === criterionId);
  if (!criterion) return current;
  const rubricOrder = new Map(rubric.criteria.map((c, i) => [c.id, i]));
  return [...existing, { criterionId, name: criterion.name }].sort((a, b) => {
    const ai = rubricOrder.get(a.criterionId) ?? Number.MAX_SAFE_INTEGER;
    const bi = rubricOrder.get(b.criterionId) ?? Number.MAX_SAFE_INTEGER;
    return ai - bi;
  });
}

export function strandLabel(
  tag: RubricStrandTag,
  rubric: Rubric | undefined
): string {
  return (
    rubric?.criteria.find((c) => c.id === tag.criterionId)?.name ?? tag.name
  );
}

export function orphanedStrandTags(
  tags: RubricStrandTag[] | undefined,
  rubric: Rubric
): RubricStrandTag[] {
  const known = new Set(rubric.criteria.map((c) => c.id));
  return (tags ?? []).filter((t) => !known.has(t.criterionId));
}
