import { describe, expect, it } from 'vitest';
import {
  GRADE_STAMP_SLACK_MS,
  quizGradeApplies,
  quizGradeStamp,
  readQuizGrade,
} from './shared/readQuizGrade';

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
  submittedAt: 90,
  ...graded,
  answers: [
    { ...answers[0], isCorrect: true },
    { ...answers[1], isCorrect: false },
  ],
};
const newShape = {
  status: 'completed',
  completedAttempts: 1,
  submittedAt: 90,
  answers,
};
const gradeDoc = {
  ...graded,
  isCorrect: { q1: true, q2: false },
  attempt: 1,
  updatedAt: 100,
};

describe('readQuizGrade', () => {
  it('gives old-shape and new-shape responses the same grade', () => {
    expect(readQuizGrade(newShape, gradeDoc)).toEqual(oldShape);
    expect(readQuizGrade(oldShape, gradeDoc)).toBe(oldShape);
    expect(readQuizGrade(oldShape, null)).toBe(oldShape);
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
    expect(readQuizGrade(oldShape, differs)).toBe(oldShape);
    expect(readQuizGrade(unscored, differs)).toBe(unscored);
  });

  it('keeps the response after a reopen, a resubmit and one written grade', () => {
    const resubmitted = {
      status: 'completed',
      completedAttempts: 2,
      submittedAt: 300,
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
    expect(readQuizGrade(resubmitted, staleThenMerged)).toBe(resubmitted);
  });

  it('reads the response after a retake', () => {
    const retake = { ...newShape, completedAttempts: 2 };
    expect(readQuizGrade(retake, gradeDoc)).toBe(retake);
  });

  it('reads the response before it is submitted', () => {
    const open = { ...newShape, status: 'in-progress' };
    expect(readQuizGrade(open, gradeDoc)).toBe(open);
  });

  it('keeps the grade doc through later writes to the response alone', () => {
    const touched = {
      ...newShape,
      lastWriteAt: 500,
      classId: 'c2',
      turnIn: { state: 'late' },
      resultsOverride: { mode: 'shown', visibility: 'score-only' },
    };
    expect(readQuizGrade(touched, gradeDoc)).toEqual({
      ...oldShape,
      lastWriteAt: 500,
      classId: 'c2',
      turnIn: { state: 'late' },
      resultsOverride: { mode: 'shown', visibility: 'score-only' },
    });
  });

  it('reads the response when the grade doc predates this submission', () => {
    const resubmitted = {
      ...newShape,
      submittedAt: 100 + GRADE_STAMP_SLACK_MS + 1,
    };
    expect(readQuizGrade(resubmitted, gradeDoc)).toBe(resubmitted);
    expect(readQuizGrade(newShape, { ...gradeDoc, updatedAt: undefined })).toBe(
      newShape
    );
    const oddTime = { ...newShape, submittedAt: '90' };
    expect(readQuizGrade(oddTime, gradeDoc)).toBe(oddTime);
  });

  it('compares against the server turn-in stamp, not the student-written time', () => {
    const stamped: Record<string, unknown> = {
      ...newShape,
      turnIn: { at: 95, claimed: 90 },
    };
    expect(readQuizGrade(stamped, gradeDoc).score).toBe(50);
    const pushedForward: Record<string, unknown> = {
      ...stamped,
      submittedAt: 10_000_000,
    };
    expect(readQuizGrade(pushedForward, gradeDoc).score).toBe(50);
    const backdated = {
      ...newShape,
      submittedAt: 1,
      turnIn: { at: 100 + GRADE_STAMP_SLACK_MS + 1, claimed: 1 },
    };
    expect(readQuizGrade(backdated, gradeDoc)).toBe(backdated);
  });

  it('allows a grade written just before the turn-in stamp lands', () => {
    const justStamped: Record<string, unknown> = {
      ...newShape,
      turnIn: { at: 100 + GRADE_STAMP_SLACK_MS, claimed: 90 },
    };
    expect(readQuizGrade(justStamped, gradeDoc).score).toBe(50);
  });

  it('stamps a grade no earlier than the server turn-in time', () => {
    expect(quizGradeStamp({ submittedAt: 90 }, 50)).toBe(90);
    expect(quizGradeStamp({ submittedAt: 90 }, 120)).toBe(120);
    expect(
      quizGradeStamp({ submittedAt: 10_000, turnIn: { at: 95 } }, 50)
    ).toBe(95);
    expect(quizGradeStamp({}, 50)).toBe(50);
  });

  it('applies to a submission with no time recorded', () => {
    const untimed: Record<string, unknown> = {
      status: 'completed',
      completedAttempts: 1,
      answers,
    };
    expect(readQuizGrade(untimed, gradeDoc).score).toBe(50);
  });

  it('takes only the grading keys the response lacks', () => {
    const partial = {
      grading: { q2: { points: 9 }, q3: { points: 2 } },
      attempt: 1,
      updatedAt: 100,
    };
    expect(readQuizGrade(oldShape, partial)).toEqual({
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
      readQuizGrade(takes, { attempt: 1, isCorrect: { q1: true } }).answers
    ).toEqual([
      { questionId: 'q1', answer: 'B', takeIndex: 0 },
      { questionId: 'q1', answer: 'A', takeIndex: 1, isCorrect: true },
    ]);
  });

  it('counts a response with no attempt count as attempt 0', () => {
    const first = { status: 'completed' };
    expect(quizGradeApplies(first, { attempt: 0 })).toBe(true);
    expect(quizGradeApplies(first, {})).toBe(false);
  });
});
