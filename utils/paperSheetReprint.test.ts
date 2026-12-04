import { describe, expect, it } from 'vitest';
import type { PaperBatch, QuizData, QuizQuestion, QuizResponse } from '@/types';
import { planPaperPages } from './paperPageMap';
import {
  bubbleRectAtOriginMm,
  bubbleRectMm,
  QUESTIONS_PER_PAGE,
} from './paperSheetLayout';
import { buildFilledSheetHtml } from './paperSheetPrint';
import { planSheetReprint, sheetFillFor } from './paperSheetReprint';

const mc = (id: string, correct: string, wrong: string[]): QuizQuestion => ({
  id,
  type: 'MC',
  text: id,
  correctAnswer: correct,
  incorrectAnswers: wrong,
  timeLimit: 0,
});

const quiz = (questions: QuizQuestion[]): QuizData => ({
  id: 'quiz',
  title: 'T',
  createdAt: 1,
  updatedAt: 1,
  questions,
});

const batch = (over: Partial<PaperBatch> = {}): PaperBatch => ({
  id: 'batch-1',
  quizId: 'quiz',
  rosterIds: [],
  questionCount: 3,
  choiceCount: 4,
  seats: {},
  spareSeats: [],
  pagesPerSheet: 1,
  createdAt: 1,
  ...over,
});

const response = (
  answers: { questionId: string; answer: string; unresponded?: string }[]
): QuizResponse =>
  ({
    studentUid: 'u',
    status: 'completed',
    paperBatchId: 'batch-1',
    paperSeat: 7,
    answers: answers.map((a) => ({ ...a, answeredAt: 1 })),
  }) as unknown as QuizResponse;

const questions = [
  mc('q1', 'Paris', ['Rome', 'Oslo', 'Bern']),
  { ...mc('w', '', []), type: 'free-response' } as QuizQuestion,
  mc('q2', 'Blue', ['Red', 'Green', 'Pink']),
  mc('q3', 'Two', ['One', 'Three', 'Four']),
];

describe('planSheetReprint', () => {
  it("finds the bubble on a stub sheet once the quiz is filled from the teacher's paper", () => {
    const filled = [
      {
        ...mc('q1', 'Rennin', ['Protease', 'Aribinose', 'mRNA']),
        optionOrder: [1, 2, 0, 3],
        paperOwnTest: true,
      },
    ];
    const stub = batch({
      questionCount: 1,
      choiceOrder: { q1: ['A', 'B', 'C', 'D'] },
    });
    const plan = planSheetReprint(
      response([{ questionId: 'q1', answer: 'Aribinose' }]),
      stub,
      quiz(filled)
    );
    expect(plan?.filled).toEqual([1]);
    expect(plan?.correct).toEqual([2]);
    const unrecorded = planSheetReprint(
      response([{ questionId: 'q1', answer: 'Aribinose' }]),
      batch({ questionCount: 1 }),
      quiz(filled)
    );
    expect(unrecorded?.filled).toEqual([1]);
    const beforeFill = planSheetReprint(
      response([{ questionId: 'q1', answer: 'B' }]),
      stub,
      quiz(filled)
    );
    expect(beforeFill?.filled).toEqual([1]);
  });

  it('maps each answer to its bubble through the shuffled batch order', () => {
    const plan = planSheetReprint(
      response([
        { questionId: 'q1', answer: 'Oslo' },
        { questionId: 'q2', answer: '', unresponded: 'paper-unclear' },
        { questionId: 'q3', answer: '', unresponded: 'passed' },
      ]),
      batch({
        choiceOrder: {
          q1: ['Rome', 'Paris', 'Oslo', 'Bern'],
          q2: ['Red', 'Blue', 'Green', 'Pink'],
          q3: ['One', 'Two', 'Three', 'Four'],
        },
      }),
      quiz(questions)
    );
    // The written question is not on the sheet, so rows are q1, q2, q3.
    expect(plan).toMatchObject({
      seat: 7,
      questionCount: 3,
      filled: [2, null, null],
      correct: [1, 1, 1],
      unclear: [false, true, false],
      pageCount: 1,
    });
  });

  it('finds the bubble of an answer scanned before the choice was reworded', () => {
    const own = {
      ...mc('q1', 'lower', ['same', 'higher']),
      optionOrder: [1, 0, 2],
      paperOwnTest: true,
    };
    const plan = planSheetReprint(
      response([{ questionId: 'q1', answer: 'a lower' }]),
      batch({ choiceOrder: { q1: ['same', 'a lower', 'higher'] } }),
      quiz([own])
    );
    expect(plan?.filled).toEqual([1]);
    expect(plan?.correct).toEqual([1]);
  });

  it('reads a stub batch, which printed bare letters', () => {
    const plan = planSheetReprint(
      response([{ questionId: 'q1', answer: 'C' }]),
      batch(),
      quiz([mc('q1', 'B', ['A', 'C', 'D'])])
    );
    expect(plan?.filled).toEqual([2]);
    expect(plan?.correct).toEqual([1]);
  });

  it('matches option text the way grading does and leaves no bubble for text it cannot place', () => {
    const plan = planSheetReprint(
      response([
        { questionId: 'q1', answer: ' paris ' },
        { questionId: 'q2', answer: 'Mauve' },
      ]),
      batch({
        choiceOrder: {
          q1: ['Rome', 'Paris', 'Oslo', 'Bern'],
          q2: ['Red', 'Blue', 'Green', 'Pink'],
        },
      }),
      quiz([questions[0], questions[2]])
    );
    expect(plan?.filled).toEqual([1, null]);
  });

  it('is null for online work', () => {
    const online = {
      ...response([]),
      paperBatchId: undefined,
    } as QuizResponse;
    expect(planSheetReprint(online, batch(), quiz(questions))).toBeNull();
  });

  it('keeps a long single-column sheet across its printed pages', () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      mc(`q${i}`, 'A', ['B', 'C'])
    );
    const plan = planSheetReprint(
      response([]),
      batch({ columnsPerPage: 1, pagesPerSheet: 2 }),
      quiz(many)
    );
    expect(plan).toMatchObject({ columnsPerPage: 1, pageCount: 2 });
  });

  it('carries the question text onto a reprint of a question-text sheet', () => {
    const order = { q1: ['Oslo', 'Paris', 'Rome', 'Bern'] };
    const plan = planSheetReprint(
      response([{ questionId: 'q1', answer: 'Paris' }]),
      batch({ sheetLayout: 'questions', choiceOrder: order }),
      quiz(questions)
    );
    if (!plan) throw new Error('expected a reprint plan');
    expect(plan.columnsPerPage).toBe('questions');
    expect(plan.questionTexts?.[0]).toEqual({
      text: 'q1',
      choices: order.q1,
    });
    const html = buildFilledSheetHtml(
      {
        seat: 7,
        student: null,
        displayName: 'Sam',
        className: '',
        isKeySheet: false,
      },
      {
        batchId: 'batch-1',
        quizTitle: 'T',
        questionCount: plan.questionCount,
        choiceCount: 4,
        columnsPerPage: plan.columnsPerPage,
        questionTexts: plan.questionTexts,
      },
      plan.pageCount,
      sheetFillFor(plan, { markAnswers: true, keyMode: 'all' })
    );
    expect(html).toContain('>Paris</div>');
  });
});

describe('sheetFillFor', () => {
  const plan = {
    batchId: 'b',
    seat: 1,
    questionCount: 4,
    choiceCount: 4,
    columnsPerPage: 2 as const,
    pageCount: 1,
    filled: [1, 2, null, null],
    correct: [1, 1, 1, 1],
    unclear: [false, false, true, false],
  };

  it('marks right and wrong in the margin and "?" on an unclear row', () => {
    expect(
      sheetFillFor(plan, { markAnswers: true, keyMode: 'off' }).marks
    ).toEqual(['correct', 'incorrect', 'unclear', 'incorrect']);
    expect(
      sheetFillFor(plan, { markAnswers: false, keyMode: 'off' }).marks
    ).toEqual([null, null, 'unclear', null]);
  });

  it('rings the key only as the key mode allows', () => {
    const key = (keyMode: 'off' | 'missed' | 'all') =>
      sheetFillFor(plan, { markAnswers: true, keyMode }).key;
    expect(key('off')).toEqual([null, null, null, null]);
    expect(key('missed')).toEqual([null, 1, null, null]);
    expect(key('all')).toEqual([1, 1, 1, 1]);
  });
});

describe('buildFilledSheetHtml', () => {
  const sheetHtml = (filled: (number | null)[], questionCount = 3) =>
    buildFilledSheetHtml(
      {
        seat: 7,
        student: null,
        displayName: 'Ada Lovelace',
        className: 'Period 1',
        isKeySheet: false,
      },
      {
        batchId: 'batch-1',
        quizTitle: 'Capitals',
        questionCount,
        choiceCount: 4,
      },
      Math.ceil(questionCount / QUESTIONS_PER_PAGE),
      {
        filled,
        key: filled.map(() => 1),
        marks: filled.map(() => 'incorrect'),
        score: 'Score: 1 / 3 (33%)',
      }
    );

  it('draws the filled bubble where the blank sheet put it', () => {
    const html = sheetHtml([2, null, 0]);
    const filled = [
      ...html.matchAll(
        /class="bub filled[^"]*" style="left:([\d.]+)mm;top:([\d.]+)mm/g
      ),
    ].map((m) => `${m[1]},${m[2]}`);
    const at = (row: number, choice: number) => {
      const r = bubbleRectMm(row, choice);
      return `${r.x.toFixed(3)},${r.y.toFixed(3)}`;
    };
    expect(filled).toEqual([at(0, 2), at(2, 0)]);
    expect(html.match(/class="bub[^"]*key/g)).toHaveLength(3);
    expect(html).toContain('Score: 1 / 3 (33%)');
  });

  it('carries no marker grid or registration squares, so it can never scan back in', () => {
    const html = sheetHtml([0, 1, 2]);
    expect(html).not.toContain('class="cell"');
    expect(html).not.toContain('class="reg"');
  });

  it('puts row 51 on the second page of a two-column sheet', () => {
    const filled = Array.from({ length: 51 }, (_, i) => (i === 50 ? 3 : null));
    const pages = sheetHtml(filled, 51).split('<div class="sheet">').slice(1);
    expect(pages).toHaveLength(2);
    expect(pages[0]).not.toContain('bub filled');
    const r = bubbleRectMm(0, 3);
    expect(pages[1]).toContain(
      `class="bub filled" style="left:${r.x.toFixed(3)}mm;top:${r.y.toFixed(3)}mm`
    );
  });
});

describe('reprint of a batch with written boxes (layoutVersion 2)', () => {
  const plan = planPaperPages({
    entries: [
      { kind: 'mc', questionId: 'q1', label: '1' },
      { kind: 'written', questionId: 'w', label: '2', size: 'M' },
      { kind: 'mc', questionId: 'q2', label: '3' },
      { kind: 'mc', questionId: 'q3', label: '4' },
    ],
    grid: 2,
    stems: true,
  });
  if (!plan.ok) throw new Error('plan refused');
  const v2 = batch({
    layoutVersion: 2,
    pageMaps: plan.pageMaps,
    pagesPerSheet: plan.pageMaps.length,
    choiceOrder: {
      q1: ['Rome', 'Paris', 'Oslo', 'Bern'],
      q2: ['Red', 'Blue', 'Green', 'Pink'],
      q3: ['One', 'Two', 'Three', 'Four'],
    },
  });

  it('places each filled bubble at its row on the map', () => {
    const reprint = planSheetReprint(
      response([
        { questionId: 'q1', answer: 'Oslo' },
        { questionId: 'q3', answer: 'Four' },
      ]),
      v2,
      quiz(questions)
    );
    if (!reprint) throw new Error('expected a reprint plan');
    expect(reprint).toMatchObject({
      questionCount: 3,
      filled: [2, null, 3],
      pageCount: 1,
      writtenTexts: { w: 'w' },
    });
    const html = buildFilledSheetHtml(
      {
        seat: 7,
        student: null,
        displayName: 'Sam',
        className: '',
        isKeySheet: false,
      },
      {
        batchId: 'batch-1',
        quizTitle: 'T',
        questionCount: reprint.questionCount,
        choiceCount: 4,
        columnsPerPage: reprint.columnsPerPage,
        pageMaps: reprint.pageMaps,
        writtenTexts: reprint.writtenTexts,
      },
      reprint.pageCount,
      sheetFillFor(reprint, { markAnswers: true, keyMode: 'off' })
    );
    const origins = plan.pageMaps[0].items.flatMap((i) =>
      i.kind === 'mc' ? [i.originMm] : []
    );
    const at = (row: number, choice: number) => {
      const r = bubbleRectAtOriginMm(origins[row], choice, 2);
      return `${r.x.toFixed(3)},${r.y.toFixed(3)}`;
    };
    const filled = [
      ...html.matchAll(
        /class="bub filled[^"]*" style="left:([\d.]+)mm;top:([\d.]+)mm/g
      ),
    ].map((m) => `${m[1]},${m[2]}`);
    expect(filled).toEqual([at(0, 2), at(2, 3)]);
    expect(html).toContain('wr-rule');
    expect(html).not.toContain('class="cell"');
  });

  it('letters the blanks of a multi-blank fill-in-the-blank stem', () => {
    const fib = {
      ...mc('w', 'a', []),
      type: 'FIB',
      text: 'The ___ and the ___ meet.',
    } as QuizQuestion;
    const reprint = planSheetReprint(
      response([{ questionId: 'q1', answer: 'Oslo' }]),
      v2,
      quiz([questions[0], fib, questions[2], questions[3]])
    );
    expect(reprint?.writtenTexts).toEqual({
      w: 'The ___ (a) and the ___ (b) meet.',
    });
  });

  const sheetFor = (
    written?: Parameters<typeof sheetFillFor>[1]['written']
  ) => {
    const reprint = planSheetReprint(
      response([{ questionId: 'q1', answer: 'Oslo' }]),
      v2,
      quiz(questions)
    );
    if (!reprint) throw new Error('expected a reprint plan');
    return buildFilledSheetHtml(
      {
        seat: 7,
        student: null,
        displayName: 'Sam',
        className: '',
        isKeySheet: false,
      },
      {
        batchId: 'batch-1',
        quizTitle: 'T',
        questionCount: reprint.questionCount,
        choiceCount: 4,
        columnsPerPage: reprint.columnsPerPage,
        pageMaps: reprint.pageMaps,
        writtenTexts: reprint.writtenTexts,
      },
      reprint.pageCount,
      sheetFillFor(reprint, {
        markAnswers: true,
        keyMode: 'off',
        ...(written ? { written } : {}),
      })
    );
  };

  it('draws the crop in the written box with points and the comment, and no rule lines', () => {
    const html = sheetFor({
      w: {
        crop: 'data:image/webp;base64,AAA',
        points: '3/4',
        comment: 'Cite the text.',
      },
    });
    const box = plan.pageMaps[0].items.find((i) => i.kind === 'written');
    if (box?.kind !== 'written') throw new Error('expected a written box');
    const div = document.createElement('div');
    div.innerHTML = html;
    const img = div.querySelector<HTMLImageElement>('img.wr-crop');
    expect(img?.getAttribute('src')).toBe('data:image/webp;base64,AAA');
    expect(img?.getAttribute('alt')).toBe('Handwritten answer, question 2');
    expect(parseFloat(img?.style.left ?? '')).toBeCloseTo(box.boxMm.x, 3);
    expect(parseFloat(img?.style.top ?? '')).toBeCloseTo(box.boxMm.y, 3);
    expect(div.querySelector('.wr-pts')?.textContent).toBe('3/4');
    expect(div.querySelector('.wr-comment')?.textContent).toBe(
      'Cite the text.'
    );
    expect(html).not.toContain('wr-rule');
    expect(html).not.toContain('class="cell"');
    expect(html).not.toContain('class="reg"');
  });

  it('prints a visible placeholder when the crop failed, and a loading one before it arrives', () => {
    expect(sheetFor({ w: { crop: null } })).toContain(
      'Handwriting unavailable'
    );
    expect(sheetFor({ w: {} })).toContain('Loading handwriting');
  });

  it('keeps the rule lines when the reprint carries no written fill', () => {
    const html = sheetFor();
    expect(html).toContain('wr-rule');
    expect(html).not.toContain('wr-crop');
  });
});
