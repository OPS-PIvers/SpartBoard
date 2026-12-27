import { describe, expect, it } from 'vitest';
import {
  quizGradeStamp as clientStamp,
  readQuizGrade as client,
} from '@/utils/readQuizGrade';
import {
  quizGradeStamp as serverStamp,
  readQuizGrade as server,
} from '@/functions/src/readQuizGrade';

const responses = [
  {},
  { status: 'completed' },
  { status: 'completed', completedAttempts: 1, score: 40 },
  { status: 'completed', completedAttempts: 1, submittedAt: 15 },
  { status: 'completed', completedAttempts: 2, submittedAt: 'x' },
  {
    status: 'completed',
    completedAttempts: 1,
    submittedAt: 5,
    turnIn: { at: 30_000, claimed: 5 },
  },
  { status: 'completed', completedAttempts: 1, turnIn: { at: 'bad' } },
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
  { attempt: 1, score: 70, updatedAt: 20 },
  { attempt: 2, score: 60, updatedAt: 10, isCorrect: { q1: true, q3: 1 } },
  { attempt: 2, grading: { q2: { points: 0 } }, scorePoints: 'bad' },
  { attempt: 0, score: Number.NaN },
];

describe('readQuizGrade parity', () => {
  it('client and server read the same grade', () => {
    for (const r of responses)
      for (const g of grades) expect(server(r, g)).toEqual(client(r, g));
    for (const r of responses)
      expect(serverStamp(r, 20)).toBe(clientStamp(r, 20));
  });
});
