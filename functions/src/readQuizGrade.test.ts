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
const together = { responseAt: 100, gradeAt: 100 };

describe('readQuizGrade', () => {
  it('gives old-shape and new-shape responses the same grade', () => {
    expect(readQuizGrade(newShape, gradeDoc, together)).toEqual(oldShape);
    expect(readQuizGrade(oldShape, gradeDoc, together)).toBe(oldShape);
    expect(readQuizGrade(oldShape, null, together)).toBe(oldShape);
  });

  it('reads a response that holds its own grade exactly as it is', () => {
    const differs = {
      ...gradeDoc,
      score: 90,
      scorePoints: { earned: 9, possible: 10, attempt: 1 },
      grading: { q2: { points: 5 } },
      isCorrect: { q1: false, q2: true },
    };
    const unscored = { ...oldShape, score: null };
    expect(readQuizGrade(oldShape, differs, together)).toBe(oldShape);
    expect(readQuizGrade(unscored, differs, together)).toBe(unscored);
  });

  it('keeps the response after a reopen, a resubmit and one written grade', () => {
    const resubmitted = {
      status: 'completed',
      completedAttempts: 2,
      score: null,
      answers,
      grading: { q2: { points: 1 } },
    };
    const staleThenMerged = {
      score: 40,
      isCorrect: { q1: false, q2: false },
      grading: { q2: { points: 1 } },
      attempt: 2,
      updatedAt: 300,
    };
    expect(
      readQuizGrade(resubmitted, staleThenMerged, {
        responseAt: 300,
        gradeAt: 300,
      })
    ).toBe(resubmitted);
  });

  it('reads the response after a retake', () => {
    const retake = { ...newShape, completedAttempts: 2 };
    expect(readQuizGrade(retake, gradeDoc, together)).toBe(retake);
  });

  it('reads the response before it is submitted', () => {
    const open = { ...newShape, status: 'in-progress' };
    expect(readQuizGrade(open, gradeDoc, together)).toBe(open);
  });

  it('reads the response when the grade doc is older or its time is unknown', () => {
    expect(
      readQuizGrade(newShape, gradeDoc, { responseAt: 200, gradeAt: 150 })
    ).toBe(newShape);
    expect(readQuizGrade(newShape, gradeDoc, { responseAt: 200 })).toBe(
      newShape
    );
    expect(readQuizGrade(newShape, gradeDoc, { gradeAt: 200 })).toBe(newShape);
    expect(readQuizGrade(newShape, gradeDoc)).toBe(newShape);
  });

  it('takes only the grading keys the response lacks', () => {
    const partial = {
      grading: { q2: { points: 9 }, q3: { points: 2 } },
      attempt: 1,
    };
    expect(readQuizGrade(oldShape, partial, together)).toEqual({
      ...oldShape,
      grading: { q2: { points: 0 }, q3: { points: 2 } },
    });
  });

  it('marks only the latest take of a repeated question', () => {
    const takes = {
      status: 'completed',
      completedAttempts: 1,
      answers: [
        { questionId: 'q1', answer: 'B', takeIndex: 0 },
        { questionId: 'q1', answer: 'A', takeIndex: 1 },
      ],
    };
    expect(
      readQuizGrade(takes, { attempt: 1, isCorrect: { q1: true } }, together)
        .answers
    ).toEqual([
      { questionId: 'q1', answer: 'B', takeIndex: 0 },
      { questionId: 'q1', answer: 'A', takeIndex: 1, isCorrect: true },
    ]);
  });

  it('counts a response with no attempt count as attempt 0', () => {
    const first = { status: 'completed' };
    expect(quizGradeApplies(first, { attempt: 0 }, together)).toBe(true);
    expect(quizGradeApplies(first, {}, together)).toBe(false);
  });
});
