import { describe, expect, it } from 'vitest';
import type {
  ClassRoster,
  PaperBatch,
  PaperPageMap,
  QuizData,
  QuizQuestion,
  QuizResponse,
} from '@/types';
import {
  paintSyntheticSheet,
  type SyntheticMark,
  type SyntheticWriting,
} from '@/tests/testHelpers/paperSheetRaster';
import {
  analyzePaperQuiz as serverAnalyze,
  hasChoiceBlanks,
  planPaperBatch as serverPlan,
  planPaperPages as serverPages,
} from '@/functions/src/paperBatchPlan';
import { assemblePaperScan } from '@/utils/paperImportAssemble';
import { buildImportPayload } from '@/utils/paperImportPlan';
import {
  answerOfBubbles,
  bubblesOfAnswer,
  paperBubbleEdit,
} from '@/utils/paperBubbleEdit';
import { planSheetReprint } from '@/utils/paperSheetReprint';
import { paperBatchTag } from '@/utils/paperSheetMarker';
import { paperGroupRowOptions } from '@/utils/paperSheetPlan';
import { readPaperPage } from '@/utils/paperSheetReader';
import { FIB_BLANK_SEP } from '@/utils/quizFibBlanks';

const base = { timeLimit: 0, incorrectAnswers: [] };
const QUESTIONS: QuizQuestion[] = [
  {
    ...base,
    id: 'm1',
    type: 'MC',
    text: 'Capital of France?',
    correctAnswer: 'Paris',
    incorrectAnswers: ['Lyon', 'Nice'],
  },
  {
    ...base,
    id: 'd1',
    type: 'FIB',
    text: 'Ice ____ when ____.',
    correctAnswer: `melts${FIB_BLANK_SEP}heated`,
    blankType: 'dropdown',
    blankChoices: [
      { choices: ['melts', 'freezes'] },
      { choices: ['heated', 'cooled', 'shaken'] },
    ],
  },
  {
    ...base,
    id: 'w1',
    type: 'FIB',
    text: 'Steam ____.',
    correctAnswer: 'rises',
    blankType: 'drag',
    wordBank: ['sinks', 'rises', 'melts'],
  },
];
const QUIZ: QuizData = {
  id: 'quiz-1',
  title: 'Water',
  questions: QUESTIONS,
  createdAt: 0,
  updatedAt: 0,
};
const ROSTER: ClassRoster = {
  id: 'r1',
  name: 'Period 1',
  driveFileId: 'drive-r1',
  studentCount: 1,
  createdAt: 1,
  students: [{ id: 's1', firstName: 'Ada', lastName: 'Byron', pin: '07' }],
};

const PRINTED_BEFORE: PaperPageMap[] = [
  {
    page: 1,
    grid: 2,
    items: [
      {
        kind: 'mc',
        questionId: 'm1',
        sheetRow: 0,
        label: '1',
        originMm: { x: 24, y: 58 },
      },
      {
        kind: 'written',
        questionId: 'd1',
        label: '2',
        headerMm: { x: 24, y: 74, w: 157, h: 13 },
        boxMm: { x: 35, y: 87, w: 146, h: 16 },
        lines: 2,
        blanks: 2,
      },
      {
        kind: 'written',
        questionId: 'w1',
        label: '3',
        headerMm: { x: 24, y: 114, w: 157, h: 13 },
        boxMm: { x: 35, y: 127, w: 146, h: 8 },
        lines: 1,
        blanks: 1,
      },
    ],
  },
];

const OPTIONS = { written: true, fib: true, groups: true };

function teammateBatch(
  blanks: boolean,
  printed: QuizQuestion[] = QUESTIONS
): PaperBatch {
  const analysis = serverAnalyze(printed, { ...OPTIONS, blanks });
  const pages = serverPages({
    entries: analysis.entries,
    grid: 2,
    stems: true,
  });
  if (!pages.ok) throw new Error('expected a layout');
  const bubbled = [...analysis.rows, ...analysis.groups].map(
    (r) => r.questionId
  );
  return serverPlan({
    batchId: 'batch-1',
    quizId: QUIZ.id,
    selections: [
      {
        roster: { id: ROSTER.id, name: ROSTER.name },
        students: [{ id: 's1', firstName: 'Ada', lastName: 'Byron' }],
      },
    ],
    questionCount: bubbled.length,
    choiceCount: analysis.sheetChoiceCount,
    spareCount: 0,
    includeKeySheet: false,
    questions: printed.filter((q) => bubbled.includes(q.id)),
    pageMaps: pages.pageMaps,
    ...(blanks && printed.some(hasChoiceBlanks)
      ? { blankChoices: true as const }
      : {}),
    createdAt: 1,
  }).batch;
}

function scan(
  batch: PaperBatch,
  marks: SyntheticMark[],
  writing: SyntheticWriting[] = [],
  quiz: QuizData = QUIZ
) {
  const maps = batch.pageMaps ?? [];
  const read = readPaperPage(
    paintSyntheticSheet({
      marker: {
        batchTag: paperBatchTag(batch.id),
        seat: 1,
        page: 1,
        isKeySheet: false,
        readByMap: true,
      },
      questionCount: batch.questionCount,
      choiceCount: batch.choiceCount,
      pageMap: maps[0],
      marks,
      writing,
      printedLetters: true,
    }),
    {
      questionCount: batch.questionCount,
      choiceCount: batch.choiceCount,
      columnsPerPage: 2,
      pageMaps: maps,
    }
  );
  const { sheets } = assemblePaperScan(batch, [{ scanIndex: 0, read }]);
  return buildImportPayload({
    batch,
    quiz,
    rosters: [ROSTER],
    sheets,
    spareAssignments: {},
    scan: { uid: 'teacher', scanId: 'scan-1' },
  }).payload[0];
}

const parisAt = (batch: PaperBatch): number =>
  (batch.choiceOrder?.m1 ?? []).indexOf('Paris');

describe('teammate copies with drop-down and word bank blanks', () => {
  it('plans the same write-in lines as before when bubbles are not asked for', () => {
    const batch = teammateBatch(false);
    expect(batch.pageMaps).toEqual(PRINTED_BEFORE);
    expect(batch.blankChoices).toBeUndefined();
    expect(Object.keys(batch.choiceOrder ?? {})).toEqual(['m1']);
  });

  it('scans a sheet printed before bubbles as handwriting', () => {
    const batch = { ...teammateBatch(false), pageMaps: PRINTED_BEFORE };
    const sheet = scan(
      batch,
      [{ row: 0, choice: parisAt(batch) }],
      [{ questionId: 'd1' }]
    );
    expect(sheet.answers).toEqual([{ questionId: 'm1', answer: 'Paris' }]);
    expect(sheet.written?.map((w) => [w.questionId, w.state])).toEqual([
      ['d1', 'ink'],
      ['w1', 'blank'],
    ]);
  });

  it('scans bubbled blanks back as the answer key text', () => {
    const batch = teammateBatch(true);
    expect(batch.blankChoices).toBe(true);
    const bank = batch.choiceOrder?.w1 ?? [];
    const lists = batch.choiceOrder?.d1 ?? [];
    expect(paperGroupRowOptions(lists, 1, [2, 3])).toEqual([
      'heated',
      'cooled',
      'shaken',
    ]);
    const sheet = scan(batch, [
      { row: 0, choice: parisAt(batch) },
      { row: 1, choice: 0 },
      { row: 2, choice: 0 },
      { row: 3, choice: bank.indexOf('rises') },
    ]);
    expect(sheet.answers).toEqual([
      { questionId: 'm1', answer: 'Paris' },
      { questionId: 'd1', answer: QUESTIONS[1].correctAnswer },
      { questionId: 'w1', answer: 'rises' },
    ]);
    expect(sheet.written).toEqual([]);
  });

  it('keeps an unbubbled blank empty so the next one stays in place', () => {
    const batch = teammateBatch(true);
    const sheet = scan(batch, [{ row: 2, choice: 1 }]);
    expect(sheet.answers[1]).toEqual({
      questionId: 'd1',
      answer: `${FIB_BLANK_SEP}cooled`,
    });
  });
});

const withLists = (...lists: string[][]): QuizQuestion[] =>
  QUESTIONS.map((q) =>
    q.id === 'd1'
      ? { ...q, blankChoices: lists.map((choices) => ({ choices })) }
      : q
  );
const quizWith = (questions: QuizQuestion[]): QuizData => ({
  ...QUIZ,
  questions,
});
const KEY_MARKS: SyntheticMark[] = [
  { row: 1, choice: 0 },
  { row: 2, choice: 0 },
];

describe('a quiz that no longer matches the printed sheet', () => {
  it.each([
    [
      'a longer first list',
      [
        ['melts', 'freezes', 'boils'],
        ['heated', 'cooled', 'shaken'],
      ],
    ],
    [
      'a choice moved between lists',
      [
        ['melts', 'freezes', 'heated'],
        ['cooled', 'shaken'],
      ],
    ],
    ['an emptied list', [['melts', 'freezes'], []]],
  ])('reads the words printed on the sheet after %s', (_name, lists) => {
    const edited = quizWith(withLists(...lists));
    const batch = teammateBatch(true);
    const sheet = scan(batch, KEY_MARKS, [], edited);
    expect(sheet.answers[1]).toEqual({
      questionId: 'd1',
      answer: QUESTIONS[1].correctAnswer,
    });

    const edit = paperBubbleEdit(edited, batch, 1, 'd1');
    if (!edit) throw new Error('expected bubble rows');
    expect(answerOfBubbles(edit, [[0], [1]])).toBe(
      `melts${FIB_BLANK_SEP}cooled`
    );
    expect(bubblesOfAnswer(edit, `freezes${FIB_BLANK_SEP}shaken`)).toEqual([
      [1],
      [2],
    ]);

    const reprint = planSheetReprint(
      {
        paperBatchId: batch.id,
        paperSeat: 1,
        answers: [
          { questionId: 'd1', answer: `freezes${FIB_BLANK_SEP}shaken` },
        ],
      } as unknown as QuizResponse,
      batch,
      edited
    );
    expect(reprint?.filled.slice(1, 3)).toEqual([1, 2]);
    expect(reprint?.groupTexts?.d1.partChoices).toEqual([2, 3]);
  });

  it('reads a word bank row from the whole printed bank after the bank grows', () => {
    const edited = quizWith(
      QUESTIONS.map((q) =>
        q.id === 'w1'
          ? { ...q, wordBank: ['a', 'b', ...(q.wordBank ?? [])] }
          : q
      )
    );
    const batch = teammateBatch(true);
    const rises = (batch.choiceOrder?.w1 ?? []).indexOf('rises');
    const sheet = scan(batch, [{ row: 3, choice: rises }], [], edited);
    expect(sheet.answers[2]).toEqual({ questionId: 'w1', answer: 'rises' });
  });

  it('reads a teammate sheet printed from the shared quiz when their copy is behind', () => {
    const shared = withLists(
      ['boils', 'melts', 'freezes'],
      ['heated', 'cooled', 'shaken']
    );
    const batch = teammateBatch(true, shared);
    const sheet = scan(
      batch,
      [
        { row: 1, choice: 1 },
        { row: 2, choice: 0 },
      ],
      [],
      QUIZ
    );
    expect(sheet.answers[1]).toEqual({
      questionId: 'd1',
      answer: QUESTIONS[1].correctAnswer,
    });
  });
});
