import { describe, expect, it } from 'vitest';
import { quizGradeApplies, readQuizGrade } from './readQuizGrade';

const answers = [
  { questionId: 'q1', answer: 'A' },
  { questionId: 'q2', answer: 'B' },
];
const graded = {
  score: 50,
  scorePoints: { earned: 1, possible: 2, attempt: 1 },
  grading: { q2: { points: 0 } },
};
const oldShape = {
  status: 'completed',
  completedAttempts: 1,
  ...graded,
  answers: [
    { ...answers[0], isCorrect: true },
    { ...answers[1], isCorrect: false },
  ],
};
const newShape = { status: 'completed', completedAttempts: 1, answers };
const gradeDoc = {
  ...graded,
  isCorrect: { q1: true, q2: false },
  attempt: 1,
  updatedAt: 100,
};

describe('readQuizGrade', () => {
  it('gives old-shape and new-shape responses the same grade', () => {
    expect(readQuizGrade(newShape, gradeDoc)).toEqual(oldShape);
    expect(readQuizGrade(oldShape, gradeDoc)).toEqual(oldShape);
    expect(readQuizGrade(oldShape, null)).toEqual(oldShape);
  });

  it('reads the response after a retake', () => {
    const retake = { ...oldShape, completedAttempts: 2, score: 75 };
    expect(readQuizGrade(retake, gradeDoc)).toBe(retake);
  });

  it('reads the response before it is submitted', () => {
    const open = { ...oldShape, status: 'in-progress', score: null };
    expect(readQuizGrade(open, gradeDoc)).toBe(open);
  });

  it('lets a later regrade on the response win over a stale grade doc', () => {
    const regraded = { ...oldShape, score: 90 };
    expect(
      readQuizGrade(regraded, gradeDoc, { responseAt: 200, gradeAt: 150 })
    ).toBe(regraded);
    expect(readQuizGrade(regraded, gradeDoc, { responseAt: 200 })).toBe(
      regraded
    );
    expect(
      readQuizGrade(regraded, gradeDoc, { responseAt: 200, gradeAt: 200 })
    ).toMatchObject({ score: 50 });
  });

  it('falls back to the response for each key the grade doc lacks', () => {
    const partial = { grading: { q3: { points: 2 } }, attempt: 1 };
    expect(readQuizGrade(oldShape, partial)).toEqual({
      ...oldShape,
      grading: { q2: { points: 0 }, q3: { points: 2 } },
    });
  });

  it('counts a response with no attempt count as attempt 0', () => {
    const first = { status: 'completed', score: 10 };
    expect(quizGradeApplies(first, { attempt: 0, score: 20 })).toBe(true);
    expect(quizGradeApplies(first, { score: 20 })).toBe(false);
  });
});
