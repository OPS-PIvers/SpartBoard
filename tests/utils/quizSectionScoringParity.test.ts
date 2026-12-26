// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  QuizData,
  QuizQuestion,
  QuizResponse,
  QuizSessionSection,
} from '@/types';
import {
  getEarnedPoints,
  getResponseScoreBreakdown,
  isResponseAwaitingGrade,
  selectPushableResponses,
} from '@/components/widgets/QuizWidget/utils/quizScoreboard';
import {
  buildResponseGradingContext,
  gradeResponseForPublish,
} from '@/hooks/quizAssignments/publishGrading';
import { withNotChosen } from '@/utils/quizSections';
import { quizLiveRaw } from '@/utils/gradebook/liveRawScores';
import { buildQuizClassroomGradeEntries } from '@/utils/classroomGradePush';
import { classAverage } from '@/utils/reviewResults';
import { quizMaxPoints } from '@/utils/quizMaxPoints';
import { computeStudentDrilldown } from '@/utils/quizStudentDrilldown';

interface TotalCase {
  name: string;
  questions: QuizQuestion[];
  answers: QuizResponse['answers'];
  servedQuestionIds?: string[];
  sections?: QuizSessionSection[];
  countedChoices?: Record<string, string[]>;
  manualGrades?: Record<string, { pointsAwarded: number; override?: true }>;
  paperWrittenQuestionIds?: string[];
  expect: {
    earned: number;
    max: number;
    gradedMax: number;
    awaiting: boolean;
    noKey: boolean;
  };
}

const cases = (
  JSON.parse(
    readFileSync(
      resolve(__dirname, '../../functions/src/quizResponseTotal.cases.json'),
      'utf8'
    )
  ) as TotalCase[]
)
  .filter(
    (c) =>
      !!c.sections?.some((s) => s.notScored) ||
      c.questions.some((q) => q.teacherScored)
  )
  .map((c) => ({
    ...c,
    questions: c.questions.map((q) => ({ ...q, timeLimit: 0, text: q.id })),
  }));

const responseOf = (
  c: TotalCase,
  status: QuizResponse['status'] = 'completed'
): QuizResponse => {
  const base = {
    studentUid: 's1',
    status,
    completedAttempts: 0,
    submittedAt: 1,
    answers: c.answers,
    ...(c.servedQuestionIds ? { servedQuestionIds: c.servedQuestionIds } : {}),
    ...(c.countedChoices
      ? { countedChoices: { attempt: 0, bySection: c.countedChoices } }
      : {}),
    grading: c.manualGrades ?? {},
  } as unknown as QuizResponse;
  return withNotChosen([base], c.sections)[0];
};

const pctOf = (c: TotalCase): number | null =>
  c.expect.awaiting || c.expect.max === 0
    ? null
    : Math.round((c.expect.earned / c.expect.max) * 100);

describe('client totals agree with the shared section cases', () => {
  it('covers not-scored sections, awards and teacher-scored questions', () => {
    expect(cases.length).toBeGreaterThanOrEqual(14);
  });

  it.each(cases)('scoreboard: $name', (c) => {
    const r = responseOf(c);
    const breakdown = getResponseScoreBreakdown(r, c.questions);
    expect(getEarnedPoints(r, c.questions)).toBe(c.expect.earned);
    expect(isResponseAwaitingGrade(r, c.questions)).toBe(c.expect.awaiting);
    if (!c.expect.awaiting) expect(breakdown.percent).toBe(pctOf(c));
  });

  it.each(cases)('gradebook: $name', (c) => {
    const raw = quizLiveRaw(responseOf(c), c.questions);
    const unscored = c.expect.max === 0;
    expect(raw.max).toBe(unscored ? null : c.expect.max);
    expect(raw.points).toBe(
      c.expect.awaiting || unscored ? null : c.expect.earned
    );
    expect(raw.state).toBe(c.expect.awaiting ? 'awaiting-grade' : 'scored');
  });

  it.each(cases)('grade push: $name', (c) => {
    const [entry] = buildQuizClassroomGradeEntries(
      [responseOf(c)],
      c.questions,
      c.expect.max
    );
    expect(entry?.pointsEarned).toBe(
      c.expect.awaiting || c.expect.max === 0 ? undefined : c.expect.earned
    );
  });

  it.each(cases)('published: $name', (c) => {
    const quiz = {
      id: 'q',
      title: 'Q',
      questions: c.questions,
    } as unknown as QuizData;
    const graded = gradeResponseForPublish(
      responseOf(c),
      {
        ...buildResponseGradingContext(quiz, { answerPoints: true }),
        sections: c.sections,
      },
      's1'
    );
    if (!c.expect.awaiting) expect(graded.score).toBe(pctOf(c));
    const unscored = new Set(
      (c.sections ?? []).flatMap((s) => (s.notScored ? s.questionIds : []))
    );
    for (const a of graded.answers)
      if (unscored.has(a.questionId)) {
        expect(a.isCorrect).toBeUndefined();
        expect(a.earnedPoints).toBeUndefined();
      }
  });

  it.each(cases)('student drill-down: $name', (c) => {
    const drill = computeStudentDrilldown(c.questions, responseOf(c));
    expect(drill.pointsEarned).toBe(c.expect.earned);
    expect(drill.pointsMax).toBe(c.expect.max);
  });

  it('leaves an unscored quiz out of averages and grade pushes', () => {
    const c = cases.find((x) => x.name.startsWith('a quiz with only'));
    if (!c) throw new Error('missing case');
    const r = responseOf(c);
    expect(classAverage([r], c.questions, null, null)).toEqual({
      average: null,
      provisional: false,
      skipped: 0,
    });
    expect(selectPushableResponses([r], c.questions)).toEqual([]);
    expect(quizMaxPoints(c.questions, c.sections)).toBe(0);
  });

  it('gives no award before the student submits', () => {
    const c = cases.find((x) => x.name.startsWith('points for everyone who'));
    if (!c) throw new Error('missing case');
    const r = responseOf(c, 'in-progress');
    expect(getEarnedPoints(r, c.questions)).toBe(0);
  });
});
