import { describe, it, expect } from 'vitest';
import { projectRubricForStudents } from '@/hooks/useQuizSession';
import { rubricConverts, rubricScale } from '@/utils/rubricPoints';
import type { Rubric } from '@/types';

const guideRubric: Rubric = {
  id: 'r1',
  title: 'Essay',
  createdAt: 1,
  updatedAt: 1,
  totalPoints: 10,
  scale: [0, 50, 100],
  criteria: [
    {
      id: 'c1',
      name: 'Claim',
      description: 'Teacher guidelines',
      guide: { examples: ['A strong claim'] },
      levels: [
        { id: 'l0', label: '0', points: 0 },
        { id: 'l1', label: '1', points: 1 },
        { id: 'l2', label: '2', points: 2 },
      ],
    },
  ],
};

describe('projectRubricForStudents with the rubric hidden', () => {
  it('keeps Total points and the Scale but no guidelines or examples', () => {
    const shown = projectRubricForStudents(guideRubric, true);
    expect(shown.totalPoints).toBe(10);
    expect(rubricConverts(shown)).toBe(rubricConverts(guideRubric));
    expect(rubricScale(shown)).toEqual(rubricScale(guideRubric));
    expect(shown.criteria[0].description).toBeUndefined();
    expect(shown.criteria[0].guide?.examples).toBeUndefined();
  });

  it('adds nothing to a rubric without Total points or a Scale', () => {
    const plain: Rubric = {
      ...guideRubric,
      totalPoints: undefined,
      scale: undefined,
      criteria: guideRubric.criteria.map(({ guide: _g, ...c }) => c),
    };
    delete plain.totalPoints;
    delete plain.scale;
    const shown = projectRubricForStudents(plain, true);
    expect('totalPoints' in shown).toBe(false);
    expect('scale' in shown).toBe(false);
    expect('guide' in shown.criteria[0]).toBe(false);
  });
});
