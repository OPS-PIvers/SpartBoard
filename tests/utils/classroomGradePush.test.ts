import { describe, it, expect, vi } from 'vitest';
import type { QuizQuestion, QuizResponse } from '@/types';

const { getEarnedPointsMock } = vi.hoisted(() => ({
  getEarnedPointsMock: vi.fn(
    (...args: unknown[]) => (args[0] as { __earned: number }).__earned
  ),
}));
vi.mock('@/components/widgets/QuizWidget/utils/quizScoreboard', () => ({
  getEarnedPoints: getEarnedPointsMock,
  canScoreResponse: (r: unknown) =>
    (r as { __scoreable?: boolean }).__scoreable !== false,
  hasNothingScored: (r: unknown) =>
    (r as { __nothingScored?: boolean }).__nothingScored === true,
  isResponseAwaitingGrade: (r: unknown) =>
    (r as { __awaitingGrade?: boolean }).__awaitingGrade === true,
}));

import { buildQuizClassroomGradeEntries } from '@/utils/classroomGradePush';

const q = (points: number): QuizQuestion =>
  ({ id: `q${points}`, type: 'MC', points }) as unknown as QuizQuestion;

const resp = (
  studentUid: string,
  status: QuizResponse['status'],
  earned: number,
  scoreable = true,
  awaitingGrade = false
): QuizResponse =>
  ({
    studentUid,
    status,
    __earned: earned,
    __scoreable: scoreable,
    __awaitingGrade: awaitingGrade,
  }) as unknown as QuizResponse;

describe('buildQuizClassroomGradeEntries', () => {
  it('is an identity scale when the quiz total equals maxPoints', () => {
    const grades = buildQuizClassroomGradeEntries(
      [resp('u1', 'completed', 17)],
      [q(20)],
      20
    );
    expect(grades).toEqual([{ pseudonymUid: 'u1', pointsEarned: 17 }]);
  });

  it('sends no grade for a student with nothing scored', () => {
    const unscored = { ...resp('u1', 'completed', 0), __nothingScored: true };
    expect(buildQuizClassroomGradeEntries([unscored], [q(20)], 20)).toEqual([]);
  });

  it('rescales onto maxPoints when the quiz total drifts (edited after attach)', () => {
    const grades = buildQuizClassroomGradeEntries(
      [resp('u1', 'completed', 5)],
      [q(10)],
      20
    );
    expect(grades[0].pointsEarned).toBe(10);
  });

  it('keeps two decimals, and clamps to [0, maxPoints]', () => {
    expect(
      buildQuizClassroomGradeEntries([resp('u', 'completed', 1)], [q(3)], 10)[0]
        .pointsEarned
    ).toBe(3.33);
    expect(
      buildQuizClassroomGradeEntries(
        [resp('u', 'completed', 99)],
        [q(10)],
        10
      )[0].pointsEarned
    ).toBe(10);
  });

  it('treats a non-finite earned score as 0 (never propagates NaN)', () => {
    const grades = buildQuizClassroomGradeEntries(
      [resp('u', 'completed', Number.NaN)],
      [q(10)],
      10
    );
    expect(grades[0].pointsEarned).toBe(0);
    expect(Number.isNaN(grades[0].pointsEarned)).toBe(false);
  });

  it('returns 0 when the quiz total is 0 (no divide-by-zero)', () => {
    const grades = buildQuizClassroomGradeEntries(
      [resp('u', 'completed', 5)],
      [q(0)],
      10
    );
    expect(grades[0].pointsEarned).toBe(0);
  });

  it('includes only completed responses with a resolvable pseudonym', () => {
    const grades = buildQuizClassroomGradeEntries(
      [
        resp('u1', 'completed', 5),
        resp('u2', 'in-progress', 5),
        resp('', 'completed', 5),
      ],
      [q(10)],
      10
    );
    expect(grades).toEqual([{ pseudonymUid: 'u1', pointsEarned: 5 }]);
  });

  it('excludes a completed response that cannot be scored (no phantom 0 to the gradebook)', () => {
    const grades = buildQuizClassroomGradeEntries(
      [
        resp('u1', 'completed', 8),
        resp('drift', 'completed', 0, /* scoreable */ false),
      ],
      [q(10)],
      10
    );
    expect(grades).toEqual([{ pseudonymUid: 'u1', pointsEarned: 8 }]);
  });

  it('excludes a completed response still awaiting a teacher grade (the ungraded-essay-pushes-0 defect)', () => {
    const grades = buildQuizClassroomGradeEntries(
      [
        resp('graded', 'completed', 9),
        resp('ungraded-essay', 'completed', 2, true, true),
      ],
      [q(10)],
      10
    );
    expect(grades).toEqual([{ pseudonymUid: 'graded', pointsEarned: 9 }]);
  });

  it('excludes a response whose rubric is only partially scored (provisional, not final)', () => {
    const grades = buildQuizClassroomGradeEntries(
      [resp('partial-rubric', 'completed', 3, true, true)],
      [q(10)],
      10
    );
    expect(grades).toEqual([]);
  });

  it('scales on correctness points only — getEarnedPoints is called with NO session (excludes speed/streak bonuses)', () => {
    getEarnedPointsMock.mockClear();
    buildQuizClassroomGradeEntries([resp('u1', 'completed', 10)], [q(10)], 10);
    expect(getEarnedPointsMock).toHaveBeenCalledTimes(1);
    expect(getEarnedPointsMock.mock.calls[0][2]).toBeUndefined();
  });

  it('deduplicates questions by id before summing currentTotal (Drive-sync duplicate guard)', () => {
    const dupQuestion: QuizQuestion = {
      id: 'q-dup',
      type: 'MC',
      points: 10,
    } as unknown as QuizQuestion;
    const questions = [dupQuestion, dupQuestion];
    const response = resp('u1', 'completed', 10);
    const grades = buildQuizClassroomGradeEntries([response], questions, 10);
    expect(grades).toEqual([{ pseudonymUid: 'u1', pointsEarned: 10 }]);
  });

  it('leaves an excused question out of that student’s denominator', () => {
    const mcQuestion = {
      id: 'q1',
      type: 'MC',
      points: 1,
    } as unknown as QuizQuestion;
    const recordingQuestion = {
      id: 'r1',
      type: 'short-answer',
      points: 1,
      recording: {
        prepSeconds: 30,
        limitSeconds: 60,
        prepExpiry: 'armed',
        takeLimit: null,
      },
    } as unknown as QuizQuestion;
    const response = {
      ...resp('u1', 'completed', 1),
      answers: [],
      grading: { r1: { excused: true, pointsAwarded: 0 } },
    } as unknown as QuizResponse;
    const grades = buildQuizClassroomGradeEntries(
      [response],
      [mcQuestion, recordingQuestion],
      10
    );
    expect(grades).toEqual([{ pseudonymUid: 'u1', pointsEarned: 10 }]);
  });
});
