import type { Rubric, RubricCriterion, RubricLevel } from '@/types';

const newLevel = (points: number): RubricLevel => ({
  id: crypto.randomUUID(),
  label: '',
  points,
});

const newCriterion = (): RubricCriterion => ({
  id: crypto.randomUUID(),
  name: '',
  levels: [newLevel(0), newLevel(1)],
});

export const blankRubric = (): Rubric => {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    title: '',
    criteria: [newCriterion()],
    createdAt: now,
    updatedAt: now,
  };
};
