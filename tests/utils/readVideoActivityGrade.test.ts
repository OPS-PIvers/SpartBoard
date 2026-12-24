import { describe, expect, it } from 'vitest';
import {
  applyVideoActivityGrades,
  readVideoActivityGrade as client,
} from '@/utils/readVideoActivityGrade';
import { readVideoActivityGrade as server } from '@/functions/src/readVideoActivityGrade';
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

const responses: Record<string, unknown>[] = [
  {},
  completed,
  { ...completed, completedAt: null },
  { ...completed, completedAttempts: 2 },
  { ...completed, score: 40 },
  { ...completed, score: 0, verdictsWithheld: false },
  { ...completed, completedAt: 60_000, turnIn: { at: 100, claimed: 100 } },
  { ...completed, completedAt: { toMillis: () => 100 } },
  { ...completed, completedAt: { toMillis: () => 60_000 } },
  { ...completed, grading: { q1: { ...mark, pointsAwarded: 1 } } },
  { ...completed, answers: [{ ...answers[0], answeredAt: 9 }] },
  {
    ...completed,
    answers: [
      { questionId: 'q1', answer: 'A', answeredAt: 1 },
      { questionId: 'q1', answer: 'B', answeredAt: 2 },
    ],
  },
];
const grades = [
  null,
  undefined,
  {},
  grade,
  { ...grade, attempt: 0 },
  { ...grade, updatedAt: 1, score: Number.NaN },
];

describe('readVideoActivityGrade', () => {
  it('reads the same on the client and the server', () => {
    for (const r of responses)
      for (const g of grades) expect(server(r, g)).toEqual(client(r, g));
  });

  it('gives a new-shape response the old-shape result', () => {
    expect(client(completed, grade)).toEqual({
      ...completed,
      score: 80,
      verdictsWithheld: true,
      grading: { q1: mark },
      answers: [{ ...answers[0], isCorrect: true }],
    });
  });

  it('leaves a response with no grade doc alone', () => {
    expect(client(completed, undefined)).toBe(completed);
  });

  it('loses to a later response write', () => {
    for (const later of [
      { ...completed, completedAttempts: 2 },
      { ...completed, completedAt: null },
      { ...completed, completedAt: 60_000 },
    ])
      expect(client(later, grade)).toBe(later);
    const regraded = { ...completed, score: 40, grading: { q1: mark } };
    expect(client(regraded, grade)).toBe(regraded);
  });

  it('checks freshness against completedAt, not an older turn-in stamp', () => {
    const resubmitted = {
      ...completed,
      completedAt: 60_000,
      turnIn: { at: 100, claimed: 100 },
    };
    const between = { ...grade, updatedAt: 200 };
    expect(client(resubmitted, between)).toBe(resubmitted);
    expect(server(resubmitted, between)).toBe(resubmitted);
  });

  it('accepts a Timestamp completedAt', () => {
    const stamped = { ...completed, completedAt: { toMillis: () => 100 } };
    expect(client(stamped, grade).score).toBe(80);
    expect(server(stamped, grade).score).toBe(80);
  });

  it('drops a mark made for an answer the student has since changed', () => {
    const changed = {
      ...completed,
      answers: [{ ...answers[0], answeredAt: 9 }],
    };
    expect(client(changed, { ...grade, score: undefined })).not.toHaveProperty(
      'grading'
    );
  });

  it('puts the verdict on the first answer to a question', () => {
    const twice = {
      ...completed,
      answers: [answers[0], { ...answers[0], answer: 'B' }],
    };
    expect(client(twice, grade).answers).toEqual([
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
