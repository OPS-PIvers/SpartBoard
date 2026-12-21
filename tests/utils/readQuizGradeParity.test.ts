import { describe, expect, it } from 'vitest';
import { readQuizGrade as client } from '@/utils/readQuizGrade';
import { readQuizGrade as server } from '@/functions/src/readQuizGrade';

const responses = [
  {},
  { status: 'completed' },
  { status: 'completed', completedAttempts: 1, score: 40 },
  { status: 'in-progress', completedAttempts: 1, score: 40 },
  {
    status: 'completed',
    completedAttempts: 2,
    score: 80,
    scorePoints: { earned: 4, possible: 5, attempt: 2 },
    grading: { q1: { points: 1 } },
    answers: [
      { questionId: 'q1', answer: 'A', isCorrect: false },
      { questionId: 'q2', answer: 'B' },
      'junk',
    ],
  },
  {
    status: 'completed',
    completedAttempts: 2,
    answers: [
      { questionId: 'q1', answer: 'A', takeIndex: 1 },
      { questionId: 'q1', answer: 'B', takeIndex: 0 },
      { questionId: 'q2', answer: 'C', isCorrect: true },
    ],
  },
];

const grades = [
  null,
  undefined,
  {},
  { attempt: 1, score: 60, updatedAt: 10 },
  { attempt: 2, score: 60, updatedAt: 10, isCorrect: { q1: true, q3: 1 } },
  { attempt: 2, grading: { q2: { points: 0 } }, scorePoints: 'bad' },
  { attempt: 0, score: Number.NaN },
];

const times = [
  {},
  { responseAt: 10 },
  { responseAt: 20, gradeAt: 20 },
  { responseAt: 20, gradeAt: 5 },
];

describe('readQuizGrade parity', () => {
  it('client and server read the same grade', () => {
    for (const r of responses)
      for (const g of grades)
        for (const t of times) expect(server(r, g, t)).toEqual(client(r, g, t));
  });
});
