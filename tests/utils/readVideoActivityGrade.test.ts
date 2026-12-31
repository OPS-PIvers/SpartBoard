import { describe, expect, it } from 'vitest';
import { applyVideoActivityGrades } from '@/utils/applyVideoActivityGrades';
import { readVideoActivityGrade } from '@/functions/src/shared/readVideoActivityGrade';
import type { VideoActivityResponse } from '@/types';

const mark = { pointsAwarded: 2, gradedBy: 't', gradedAt: 1, answeredAt: 1 };
const answers = [{ questionId: 'q1', answer: 'A', answeredAt: 1 }];
const completed = {
  studentUid: 'u1',
  completedAt: 100,
  completedAttempts: 1,
  score: null,
  answers,
};
const grade = {
  score: 80,
  isCorrect: { q1: true },
  grading: { q1: mark },
  verdictsWithheld: true,
  attempt: 1,
  updatedAt: 200,
};

describe('readVideoActivityGrade', () => {
  it('gives a new-shape response the old-shape result', () => {
    expect(readVideoActivityGrade(completed, grade)).toEqual({
      ...completed,
      score: 80,
      verdictsWithheld: true,
      grading: { q1: mark },
      answers: [{ ...answers[0], isCorrect: true }],
    });
  });

  it('leaves a response with no grade doc alone', () => {
    expect(readVideoActivityGrade(completed, undefined)).toBe(completed);
  });

  it('loses to a later response write', () => {
    for (const later of [
      { ...completed, completedAttempts: 2 },
      { ...completed, completedAt: null },
      { ...completed, completedAt: 60_000 },
    ])
      expect(readVideoActivityGrade(later, grade)).toBe(later);
    const regraded = { ...completed, score: 40, grading: { q1: mark } };
    expect(readVideoActivityGrade(regraded, grade)).toBe(regraded);
  });

  it('checks freshness against completedAt, not an older turn-in stamp', () => {
    const resubmitted = {
      ...completed,
      completedAt: 60_000,
      turnIn: { at: 100, claimed: 100 },
    };
    const between = { ...grade, updatedAt: 200 };
    expect(readVideoActivityGrade(resubmitted, between)).toBe(resubmitted);
  });

  it('accepts a Timestamp completedAt', () => {
    const stamped = { ...completed, completedAt: { toMillis: () => 100 } };
    expect(readVideoActivityGrade(stamped, grade).score).toBe(80);
  });

  it('drops a mark made for an answer the student has since changed', () => {
    const changed = {
      ...completed,
      answers: [{ ...answers[0], answeredAt: 9 }],
    };
    expect(
      readVideoActivityGrade(changed, { ...grade, score: undefined })
    ).not.toHaveProperty('grading');
  });

  it('puts the verdict on the first answer to a question', () => {
    const twice = {
      ...completed,
      answers: [answers[0], { ...answers[0], answer: 'B' }],
    };
    expect(readVideoActivityGrade(twice, grade).answers).toEqual([
      { ...answers[0], isCorrect: true },
      { ...answers[0], answer: 'B' },
    ]);
  });

  it('matches grade docs by response key', () => {
    const list = [
      { ...completed, _responseKey: 'pin-1-a' },
    ] as unknown as VideoActivityResponse[];
    expect(applyVideoActivityGrades(list, new Map([['u1', grade]]))).toBe(list);
    expect(
      applyVideoActivityGrades(list, new Map([['pin-1-a', grade]]))[0].score
    ).toBe(80);
  });
});
