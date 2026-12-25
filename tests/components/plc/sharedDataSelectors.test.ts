import { describe, it, expect } from 'vitest';
import { weakestQuestions } from '@/components/plc/sharedData/sharedDataSelectors';
import type { PlcAssessmentAggregate } from '@/types';

function makeAggregate(
  overrides: Partial<PlcAssessmentAggregate> = {}
): PlcAssessmentAggregate {
  return {
    assessmentId: 'sync-1',
    schemaVersion: 1,
    teacherCount: 2,
    studentCount: 40,
    teamAveragePercent: 72,
    perQuestion: [
      { questionId: 'q1', text: 'Easy', correctPercent: 92, points: 1 },
      { questionId: 'q2', text: 'Hard', correctPercent: 41, points: 1 },
      { questionId: 'q3', text: 'Medium', correctPercent: 68, points: 1 },
    ],
    contributorUids: ['uid-alice', 'uid-bob'],
    ranAt: 5_000_000,
    ...overrides,
  };
}

describe('weakestQuestions', () => {
  it('sorts ascending by correctPercent and limits', () => {
    const result = weakestQuestions(makeAggregate().perQuestion, 2);
    expect(result.map((q) => q.questionId)).toEqual(['q2', 'q3']);
  });

  it('breaks ties by questionId', () => {
    const result = weakestQuestions([
      { questionId: 'qb', text: 'B', correctPercent: 50, points: 1 },
      { questionId: 'qa', text: 'A', correctPercent: 50, points: 1 },
    ]);
    expect(result.map((q) => q.questionId)).toEqual(['qa', 'qb']);
  });

  it('does not mutate the input array', () => {
    const input = makeAggregate().perQuestion;
    const copy = [...input];
    weakestQuestions(input);
    expect(input).toEqual(copy);
  });

  it('excludes questions served to fewer than five students', () => {
    const result = weakestQuestions([
      {
        questionId: 'tiny',
        text: 'Tiny sample',
        correctPercent: 0,
        points: 1,
        servedCount: 4,
      },
      {
        questionId: 'enough',
        text: 'Enough data',
        correctPercent: 60,
        points: 1,
        servedCount: 5,
      },
    ]);
    expect(result.map((question) => question.questionId)).toEqual(['enough']);
  });
});
