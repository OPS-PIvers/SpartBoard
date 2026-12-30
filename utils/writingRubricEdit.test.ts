import { describe, expect, it } from 'vitest';
import type { Rubric } from '@/types';
import { writingRescoreCount } from './writingRubricEdit';

const rubric = (top: number): Rubric => ({
  id: 'r1',
  title: 'R',
  createdAt: 1,
  updatedAt: 1,
  criteria: [
    {
      id: 'c1',
      name: 'Ideas',
      levels: [
        { id: 'l1', label: 'Low', points: 1 },
        { id: 'l2', label: 'High', points: top },
      ],
    },
  ],
});
const scored = (levelId: string, points: number) => ({
  feedback: {
    pointsAwarded: points,
    rubricScores: [{ criterionId: 'c1', levelId, points }],
  },
});

describe('writingRescoreCount', () => {
  it('counts students with a saved score at a changed level', () => {
    const drafts = new Map([
      ['u1', [scored('l2', 3), scored('l1', 1)]],
      ['u2', [scored('l1', 1)]],
      ['u3', [{}]],
    ]);
    expect(writingRescoreCount(rubric(3), rubric(4), drafts)).toBe(1);
    expect(writingRescoreCount(rubric(3), rubric(3), drafts)).toBe(0);
  });

  it('counts a typed score when the total points change', () => {
    const typed = (points: number) => ({
      feedback: { pointsAwarded: points },
      grade: { maxPoints: 3 },
    });
    const drafts = new Map([
      ['u1', [typed(2)]],
      ['u2', [typed(0)]],
    ]);
    const after = { ...rubric(3), totalPoints: 20 };
    expect(writingRescoreCount(rubric(3), after, drafts)).toBe(1);
    expect(writingRescoreCount(rubric(3), rubric(3), drafts)).toBe(0);
  });
});
