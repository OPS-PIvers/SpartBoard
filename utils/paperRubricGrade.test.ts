import { describe, expect, it } from 'vitest';
import type { Rubric } from '@/types';
import {
  paperRubricScores,
  resolvePaperRubric,
  rubricMatchesPaper,
} from './paperRubricGrade';

const rubric: Rubric = {
  id: 'r1',
  title: 'Essay',
  createdAt: 0,
  updatedAt: 0,
  criteria: [
    {
      id: 'c1',
      name: 'Claim',
      levels: [
        { id: 'c1a', label: 'Beginning', points: 1 },
        { id: 'c1b', label: 'Proficient', points: 3 },
      ],
    },
    {
      id: 'c2',
      name: 'Evidence',
      levels: [
        { id: 'c2a', label: 'Beginning', points: 1 },
        { id: 'c2b', label: 'Proficient', points: 3 },
      ],
    },
  ],
};

const paper = {
  scanId: 'scan1',
  levels: [
    { criterionId: 'c2', levelId: 'c2a' },
    { criterionId: 'c1', levelId: 'c1b' },
  ],
};

describe('rubricMatchesPaper', () => {
  it('matches the same levels in any order', () => {
    expect(
      rubricMatchesPaper(
        [
          { criterionId: 'c1', levelId: 'c1b', points: 3, note: 'Good' },
          { criterionId: 'c2', levelId: 'c2a', points: 1 },
        ],
        paper
      )
    ).toBe(true);
  });

  it('is an override when a level differs', () => {
    expect(
      rubricMatchesPaper(
        [
          { criterionId: 'c1', levelId: 'c1a', points: 1 },
          { criterionId: 'c2', levelId: 'c2a', points: 1 },
        ],
        paper
      )
    ).toBe(false);
  });

  it('is an override when a bubbled category is cleared', () => {
    expect(
      rubricMatchesPaper(
        [{ criterionId: 'c2', levelId: 'c2a', points: 1 }],
        paper
      )
    ).toBe(false);
    expect(rubricMatchesPaper(undefined, paper)).toBe(false);
  });

  it('leaves categories blank on paper to the teacher', () => {
    const one = { scanId: 's', levels: [paper.levels[0]] };
    expect(
      rubricMatchesPaper(
        [
          { criterionId: 'c1', levelId: 'c1b', points: 3 },
          { criterionId: 'c2', levelId: 'c2a', points: 1 },
        ],
        one
      )
    ).toBe(true);
  });
});

describe('resolvePaperRubric', () => {
  it('keeps only levels the rubric still has', () => {
    expect(
      resolvePaperRubric(rubric, {
        scanId: 's',
        levels: [
          { criterionId: 'c1', levelId: 'gone' },
          { criterionId: 'c2', levelId: 'c2b' },
          { criterionId: 'x', levelId: 'c2b' },
        ],
      })
    ).toEqual({ scanId: 's', levels: [{ criterionId: 'c2', levelId: 'c2b' }] });
  });

  it('is undefined when nothing resolves', () => {
    expect(
      resolvePaperRubric(rubric, {
        scanId: 's',
        levels: [{ criterionId: 'c1', levelId: 'gone' }],
      })
    ).toBeUndefined();
    expect(resolvePaperRubric(undefined, paper)).toBeUndefined();
  });
});

describe('paperRubricScores', () => {
  it('returns the bubbled levels in rubric order with their points', () => {
    expect(paperRubricScores(rubric, paper)).toEqual([
      { criterionId: 'c1', levelId: 'c1b', points: 3 },
      { criterionId: 'c2', levelId: 'c2a', points: 1 },
    ]);
  });

  it("puts bubbled categories back and keeps the teacher's other levels and notes", () => {
    expect(
      paperRubricScores(
        rubric,
        { scanId: 's', levels: [{ criterionId: 'c2', levelId: 'c2b' }] },
        [
          { criterionId: 'c1', levelId: 'c1a', points: 1 },
          { criterionId: 'c2', levelId: 'c2a', points: 1, note: 'Cite more' },
        ]
      )
    ).toEqual([
      { criterionId: 'c1', levelId: 'c1a', points: 1 },
      { criterionId: 'c2', levelId: 'c2b', points: 3, note: 'Cite more' },
    ]);
  });
});
