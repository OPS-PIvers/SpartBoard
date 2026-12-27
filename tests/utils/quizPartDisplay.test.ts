import { describe, expect, it } from 'vitest';
import type { QuizData, QuizQuestion, QuizResponse } from '@/types';
import { toPublicQuestion } from '@/hooks/quizSession/publicQuestion';
import { buildResultsSheetData } from '@/utils/assignmentExportShared';
import { buildPaperTestHtml } from '@/utils/paperTestPrint';
import { paperPrintWords } from '@/utils/paperPrintWords';
import { nextGameQuestion } from '@/utils/quizGame';
import { quizExportItems } from '@/utils/quizExport';
import { makeQuestionGradeFn } from '@/utils/quizQuestionStats';
import {
  printedSelectCount,
  selectCountAfterEdit,
  selectLimit,
} from '@/utils/quizSelectCount';
import { computeStudentDrilldown } from '@/utils/quizStudentDrilldown';

const questions: QuizQuestion[] = [
  {
    id: 'a',
    type: 'MC',
    text: 'Main idea?',
    timeLimit: 0,
    correctAnswer: 'Right',
    incorrectAnswers: ['Wrong'],
    partGroup: 'g',
  },
  {
    id: 'b',
    type: 'MA',
    text: 'Details?',
    timeLimit: 0,
    points: 2,
    correctAnswer: 'x|y',
    incorrectAnswers: ['z'],
    selectCount: 2,
    partGroup: 'g',
    needsPartA: true,
  },
];

const response = (
  partA: string,
  extra: Partial<QuizResponse> = {}
): QuizResponse => ({
  studentUid: 's1',
  joinedAt: 1,
  status: 'completed',
  score: 0,
  submittedAt: 2,
  answers: [
    { questionId: 'a', answer: partA, answeredAt: 1 },
    { questionId: 'b', answer: 'x|y', answeredAt: 1 },
  ],
  ...extra,
});

const drill = (r: QuizResponse) =>
  computeStudentDrilldown(questions, r, makeQuestionGradeFn({ questions }))
    .lines;

describe('selectCount', () => {
  it('counts only as a whole number the options allow', () => {
    for (const selectCount of [0, 4, 1.5, -1])
      expect(selectLimit({ type: 'MA', selectCount }, 3)).toBeNull();
    expect(selectLimit({ type: 'MC', selectCount: 1 }, 3)).toBeNull();
    expect(selectLimit({ type: 'MA', selectCount: 3 }, 3)).toBe(3);
  });

  it('is published for choose all questions only when valid', () => {
    expect(toPublicQuestion(questions[1]).selectCount).toBe(2);
    expect(
      toPublicQuestion({ ...questions[1], selectCount: 9 })
    ).not.toHaveProperty('selectCount');
    expect(
      toPublicQuestion({ ...questions[0], selectCount: 1 })
    ).not.toHaveProperty('selectCount');
  });

  it('follows the number of correct options and never goes below it', () => {
    expect(selectCountAfterEdit(2, 2, 3, 5)).toBe(3);
    expect(selectCountAfterEdit(4, 2, 3, 5)).toBe(4);
    expect(selectCountAfterEdit(4, 2, 2, 3)).toBe(3);
  });
});

describe('part labels and gate notes', () => {
  it('marks a part closed by Part A in the drill-down', () => {
    const [a, b] = drill(response('Wrong'));
    expect(a).toMatchObject({ partLabel: 'Part A', number: 1 });
    expect(a.partGateClosed).toBeUndefined();
    expect(b).toMatchObject({
      partLabel: 'Part B',
      number: 2,
      pointsEarned: 0,
      partGateClosed: true,
    });
  });

  it('shows no note when Part A is right or the teacher set the points', () => {
    expect(drill(response('Right'))[1].partGateClosed).toBeUndefined();
    const overridden = drill(
      response('Wrong', {
        grading: { b: { pointsAwarded: 2, override: true } },
      } as unknown as Partial<QuizResponse>)
    )[1];
    expect(overridden.pointsEarned).toBe(2);
    expect(overridden.partGateClosed).toBeUndefined();
  });

  it('shows no part label when only one part was served', () => {
    const [only] = drill(response('Wrong', { servedQuestionIds: ['b'] }));
    expect(only.partLabel).toBeUndefined();
    expect(only.partGateClosed).toBeUndefined();
  });

  it('labels parts in the export', () => {
    const { headers } = buildResultsSheetData(
      [],
      questions,
      () => ({ isCorrect: false, pointsEarned: 0, pointsMax: 1 }) as never
    );
    expect(headers).toContain('Q1 Part A (1pt): Main idea?');
    expect(headers).toContain('Q2 Part B (2pt): Details?');
  });
});

describe('printed parts', () => {
  it('prints the part and the number to select', () => {
    const html = buildPaperTestHtml({
      quizTitle: 'Quiz',
      questions: [
        {
          row: 2,
          text: 'Details?',
          choices: ['x', 'y', 'z'],
          group: 'all',
          part: 'B',
          ...printedSelectCount(questions[1]),
        },
      ],
    });
    expect(html).toContain('Part B');
    expect(html).toContain('Select 2.');
    expect(html).not.toContain('Select all that apply.');
    expect(paperPrintWords('es').part('B')).toBe('Parte B');
  });

  it('labels parts in the printed and exported quiz', () => {
    const quiz: QuizData = {
      id: 'q',
      title: 'Quiz',
      questions,
      createdAt: 0,
      updatedAt: 0,
    };
    const items = quizExportItems(quiz).flatMap((i) =>
      i.kind === 'question' ? [i.question] : []
    );
    expect(items.map((q) => q.partLabel)).toEqual(['Part A', 'Part B']);
    expect(items[1].instruction).toBe('Select 2.');
  });
});

describe('game repeats', () => {
  it('keeps Part A right before Part B', () => {
    const order = ['q1', 'a', 'b', 'q2', 'q3'];
    const seen = Object.fromEntries(order.map((id) => [id, true]));
    for (let i = 0; i < 30; i += 1) {
      const step = nextGameQuestion(
        order,
        { firstTry: seen, lastCorrect: seen, last: null },
        [],
        0,
        `s${i}`,
        new Map([
          ['a', 'g'],
          ['b', 'g'],
        ])
      );
      const played = [step.questionId, ...step.queue];
      expect(played.indexOf('b')).toBe(played.indexOf('a') + 1);
    }
  });
});
