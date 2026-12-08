import { describe, expect, it } from 'vitest';
import type { ClassRoster, PaperBatch, QuizData, QuizQuestion } from '@/types';
import type { AssembledSheet, SheetAnswer } from './paperImportAssemble';
import {
  answerTextFor,
  printedOptionsFor,
  applyKeyToQuiz,
  isRewordOnly,
  buildImportPayload,
  keySheetChoices,
  paperImportRequestFields,
  sheetRowQuestionIds,
} from './paperImportPlan';
import { buildPaperStubQuiz, paperChoiceOrder } from './paperSheetPlan';

const mc = (id: string, correct: string, wrong: string[]): QuizQuestion => ({
  id,
  timeLimit: 0,
  text: id,
  type: 'MC',
  correctAnswer: correct,
  incorrectAnswers: wrong,
});

const authored: QuizData = {
  id: 'quiz-1',
  title: 'Unit 3',
  questions: [
    mc('q1', 'Paris', ['Lyon', 'Nice']),
    {
      id: 'fr',
      timeLimit: 0,
      text: 'essay',
      type: 'free-response',
      correctAnswer: '',
      incorrectAnswers: [],
    },
    mc('q2', 'True', ['False']),
  ],
  createdAt: 0,
  updatedAt: 0,
};

const batch: PaperBatch = {
  id: 'b1',
  quizId: 'quiz-1',
  rosterIds: ['r1'],
  questionCount: 2,
  choiceCount: 3,
  seats: { 1: { rosterId: 'r1', studentId: 's1' } },
  spareSeats: [2],
  keySheetSeat: 3,
  pagesPerSheet: 1,
  choiceOrder: { q1: ['Nice', 'Paris', 'Lyon'], q2: ['True', 'False'] },
  createdAt: 0,
};

describe('printedOptionsFor on a responses-only stack', () => {
  const q = {
    ...mc('q1', 'hypotonic', ['isotonic', 'hypertonic']),
    optionOrder: [1, 0, 2],
  };
  const shuffled = ['hypertonic', 'hypotonic', 'isotonic'];

  it('reads an older stack through the editor order the students lettered from', () => {
    const batch = { answersOnly: true as const, choiceOrder: { q1: shuffled } };
    expect(printedOptionsFor(batch, q, 'q1')).toEqual([
      'isotonic',
      'hypotonic',
      'hypertonic',
    ]);
    expect(answerTextFor(batch, q, 'q1', 0)).toBe('isotonic');
  });

  it('keeps the recorded order when an option was reworded after printing', () => {
    const batch = { answersOnly: true as const, choiceOrder: { q1: shuffled } };
    const reworded = { ...q, correctAnswer: 'hypotonic (less salt)' };
    expect(printedOptionsFor(batch, reworded, 'q1')).toEqual(shuffled);
  });

  it('keeps the recorded order on a stack that printed editor letters or its options', () => {
    const recorded = { choiceOrder: { q1: shuffled } };
    expect(printedOptionsFor(recorded, q, 'q1')).toEqual(shuffled);
    expect(
      printedOptionsFor(
        { ...recorded, answersOnly: true, editorLetters: true },
        q,
        'q1'
      )
    ).toEqual(shuffled);
  });
});

describe('printedOptionsFor after a teacher rewords their own paper', () => {
  const ownTest = (correct: string, wrong: string[], order: number[]) =>
    ({
      id: 'q1',
      type: 'MC',
      text: 'Q',
      timeLimit: 0,
      correctAnswer: correct,
      incorrectAnswers: wrong,
      optionOrder: order,
      paperOwnTest: true,
    }) as unknown as QuizQuestion;
  const printed = {
    choiceOrder: {
      q1: ['the same activity', 'a lower activity', 'a higher activity'],
    },
  };

  it('reads new scans with the current wording at the printed letter', () => {
    const q = ownTest(
      'lower activity',
      ['the same activity', 'higher activity'],
      [1, 0, 2]
    );
    expect(printedOptionsFor(printed, q, 'q1')).toEqual([
      'the same activity',
      'lower activity',
      'higher activity',
    ]);
  });

  it('keeps the printed order when choices moved to other letters', () => {
    const q = ownTest(
      'a lower activity',
      ['a higher activity', 'the same activity'],
      [1, 0, 2]
    );
    expect(printedOptionsFor(printed, q, 'q1')).toEqual(printed.choiceOrder.q1);
  });

  it('keeps the printed order when the choice count changed', () => {
    const q = ownTest('lower activity', ['the same activity'], [1, 0]);
    expect(printedOptionsFor(printed, q, 'q1')).toEqual(printed.choiceOrder.q1);
  });
});

describe('isRewordOnly', () => {
  it('accepts wording changes that keep each choice at its letter', () => {
    expect(
      isRewordOnly(
        ['the same activity', 'a lower activity', 'a higher activity'],
        ['the same activity', 'lower activity', 'higher activity']
      )
    ).toBe(true);
  });

  it('accepts any new wording over a letter stub', () => {
    expect(isRewordOnly(['A', 'B'], ['one', 'two'])).toBe(true);
  });
  it('accepts short or templated choices the similarity cannot separate', () => {
    expect(isRewordOnly(['2', '4'], ['3', '5'])).toBe(true);
    expect(isRewordOnly(['12 cm', '15 cm'], ['13 cm', '16 cm'])).toBe(true);
  });
  it('accepts every number changing when a choice is one character', () => {
    expect(isRewordOnly(['2', '4', '8', '16'], ['3', '6', '12', '24'])).toBe(
      true
    );
  });
  it('rejects a long choice that moved past a one-character choice', () => {
    expect(
      isRewordOnly(
        ['7', 'The mitochondria', 'nucleus', 'ribosome'],
        ['The mitochondria.', '8', 'nucleus', 'ribosome']
      )
    ).toBe(false);
  });
  it('accepts any new wording over a letter stub in any order', () => {
    expect(isRewordOnly(['B', 'A', 'C'], ['one', 'two', 'three'])).toBe(true);
  });
  it('accepts genuine rewrites that share no wording', () => {
    expect(
      isRewordOnly(['increase', 'decrease'], ['goes up', 'goes down'])
    ).toBe(true);
    expect(isRewordOnly(['True', 'False'], ['Correct', 'Incorrect'])).toBe(
      true
    );
    expect(isRewordOnly(['Yes', 'No'], ['Agree', 'Disagree'])).toBe(true);
    expect(
      isRewordOnly(
        ['mitosis', 'meiosis', 'binary fission'],
        ['two identical cells', 'four unique cells', 'splitting in half']
      )
    ).toBe(true);
    expect(
      isRewordOnly(
        ['It speeds up', 'It slows down', 'It stays the same'],
        ['Faster', 'Slower', 'No change']
      )
    ).toBe(true);
  });
  it('accepts a single changed choice', () => {
    expect(
      isRewordOnly(['10 cm', '15 cm', '20 cm'], ['10 cm', '15 cm', '25 cm'])
    ).toBe(true);
  });
  it('accepts a typo fix, a plural and a tie the word count could not break', () => {
    expect(isRewordOnly(['Pariss', 'Lyon'], ['Paris', 'Lyon'])).toBe(true);
    expect(isRewordOnly(['cat', 'dog'], ['cats', 'dogs'])).toBe(true);
    expect(
      isRewordOnly(
        ['a lower activity', 'a higher activity', 'the same'],
        ['a low activity level', 'a high activity level', 'the same']
      )
    ).toBe(true);
  });
  it('accepts a reworded CJK choice', () => {
    expect(isRewordOnly(['猫です', '犬です'], ['猫ですよ', '犬ですよ'])).toBe(
      true
    );
  });
  it('rejects a swap combined with a reword', () => {
    expect(isRewordOnly(['A1', 'B1', 'C'], ['B2', 'A2', 'C'])).toBe(false);
    expect(
      isRewordOnly(
        ['Paris is big', 'Lyon is small'],
        ['Lyon is quite small', 'Paris is quite big']
      )
    ).toBe(false);
  });

  it('rejects other swaps combined with a reword', () => {
    expect(isRewordOnly(['Paris', 'Lyon'], ['Lyon city', 'Paris city'])).toBe(
      false
    );
    expect(
      isRewordOnly(
        ['All of the above', 'None of the above'],
        ['None of the above choices', 'All of the above choices']
      )
    ).toBe(false);
  });
  it('rejects a count change and text that moved to another letter', () => {
    expect(isRewordOnly(['x', 'y'], ['x'])).toBe(false);
    expect(isRewordOnly(['x', 'y'], ['y', 'x'])).toBe(false);
  });
});

const rosters: ClassRoster[] = [
  {
    id: 'r1',
    name: 'Period 1',
    driveFileId: 'f',
    studentCount: 2,
    createdAt: 0,
    students: [
      { id: 's1', firstName: 'Sam', lastName: 'A', pin: '0001' },
      { id: 's2', firstName: 'Jo', lastName: 'B', pin: '0002' },
    ],
  },
];

const answer = (
  question: number,
  choice: number | null,
  doubt?: SheetAnswer['doubt']
): SheetAnswer => ({
  question,
  choice,
  ...(doubt ? { doubt } : {}),
  fills: [],
  crop: { x: 0, y: 0, w: 1, h: 1 },
  scanIndex: 0,
});

const sheet = (
  seat: number,
  answers: SheetAnswer[],
  over: Partial<AssembledSheet> = {}
): AssembledSheet => ({
  seat,
  kind: batch.seats[seat]
    ? 'student'
    : batch.keySheetSeat === seat
      ? 'key'
      : 'spare',
  student: batch.seats[seat] ?? null,
  answers,
  pagesSeen: [1],
  missingPages: [],
  isBlank: answers.every((a) => a.choice === null && !a.doubt),
  flags: [],
  ...over,
});

describe('answerTextFor', () => {
  it('maps a bubble through the printed order, or to the letter for a stub', () => {
    expect(answerTextFor(batch, undefined, 'q1', 1)).toBe('Paris');
    expect(
      answerTextFor({ ...batch, choiceOrder: undefined }, undefined, 'q1', 1)
    ).toBe('B');
  });

  it("reads a stub sheet through the options filled in from the teacher's paper", () => {
    const filled: QuizQuestion = {
      ...mc('q1', 'Rennin', ['Protease', 'Aribinose', 'mRNA']),
      optionOrder: [1, 2, 0, 3],
      paperOwnTest: true,
    };
    const stubBatch = {
      choiceOrder: { q1: ['A', 'B', 'C', 'D'] },
    };
    expect(answerTextFor(stubBatch, filled, 'q1', 2)).toBe('Rennin');
    expect(answerTextFor({}, filled, 'q1', 0)).toBe('Protease');
    const keyed = applyKeyToQuiz(
      { ...authored, questions: [filled] },
      { ...batch, choiceOrder: undefined },
      { q1: 1 },
      5
    );
    expect(keyed.questions[0].correctAnswer).toBe('Aribinose');
    expect(paperChoiceOrder(keyed.questions[0])).toEqual([
      'Protease',
      'Aribinose',
      'Rennin',
      'mRNA',
    ]);
  });

  it('keeps bare letters for a stub filled before its paper order was kept', () => {
    const oldFill = mc('q1', 'Rennin', ['Protease', 'Aribinose', 'mRNA']);
    const stubBatch = { choiceOrder: { q1: ['A', 'B', 'C', 'D'] } };
    expect(answerTextFor(stubBatch, oldFill, 'q1', 0)).toBe('A');
    const editorFill = { ...oldFill, optionOrder: [1, 0, 2, 3] };
    expect(answerTextFor(stubBatch, editorFill, 'q1', 0)).toBe('Protease');
  });
});

describe('buildImportPayload', () => {
  it('sends pin and period, one answer per sheet row, mapped through the printed order', () => {
    const { payload, skipped } = buildImportPayload({
      batch,
      quiz: authored,
      rosters,
      sheets: [sheet(1, [answer(0, 2), answer(1, null)])],
      spareAssignments: {},
    });
    expect(skipped).toEqual([]);
    expect(payload).toEqual([
      {
        seat: 1,
        rosterId: 'r1',
        pin: '0001',
        classPeriod: 'Period 1',
        answers: [
          { questionId: 'q1', answer: 'Lyon' },
          { questionId: 'q2', answer: '', unresponded: 'passed' },
        ],
      },
    ]);
  });

  it('marks a doubtful row unclear and a missing page passed', () => {
    const { payload } = buildImportPayload({
      batch,
      quiz: authored,
      rosters,
      sheets: [sheet(1, [answer(0, null, 'multiple')], { missingPages: [2] })],
      spareAssignments: {},
    });
    expect(payload[0].answers).toEqual([
      { questionId: 'q1', answer: '', unresponded: 'paper-unclear' },
      { questionId: 'q2', answer: '', unresponded: 'passed' },
    ]);
  });

  it('leaves rows on a skipped page out, so a rescan keeps their earlier answers', () => {
    const { payload } = buildImportPayload({
      batch,
      quiz: authored,
      rosters,
      sheets: [sheet(1, [answer(0, 2)], { skippedRows: [1] })],
      spareAssignments: {},
    });
    expect(payload[0].answers).toEqual([{ questionId: 'q1', answer: 'Lyon' }]);
  });

  it('skips blank sheets, unassigned spares and the key, and imports an assigned spare', () => {
    const { payload, skipped } = buildImportPayload({
      batch,
      quiz: authored,
      rosters,
      sheets: [
        sheet(1, [answer(0, null), answer(1, null)]),
        sheet(2, [answer(0, 0)]),
        sheet(3, [answer(0, 1)]),
      ],
      spareAssignments: {},
    });
    expect(payload).toEqual([]);
    expect(skipped).toEqual([
      { seat: 1, reason: 'blank' },
      { seat: 2, reason: 'unassigned-spare' },
    ]);

    const assigned = buildImportPayload({
      batch,
      quiz: authored,
      rosters,
      sheets: [sheet(2, [answer(0, 0)])],
      spareAssignments: { 2: { rosterId: 'r1', studentId: 's2' } },
    });
    expect(assigned.payload[0]).toMatchObject({ seat: 2, pin: '0002' });
  });

  it('skips a seat whose student is no longer on the roster', () => {
    const { skipped } = buildImportPayload({
      batch: { ...batch, seats: { 1: { rosterId: 'r1', studentId: 'gone' } } },
      quiz: authored,
      rosters,
      sheets: [
        sheet(1, [answer(0, 0)], {
          student: { rosterId: 'r1', studentId: 'gone' },
        }),
      ],
      spareAssignments: {},
    });
    expect(skipped).toEqual([{ seat: 1, reason: 'student-not-found' }]);
  });
});

describe('key sheet', () => {
  it('reads the key by sheet row and writes it into a stub', () => {
    const stub = buildPaperStubQuiz({
      quizId: 'stub',
      title: 'Paper',
      questionCount: 2,
      choiceCount: 4,
      createdAt: 0,
      newQuestionId: (() => {
        let n = 0;
        return () => `s${(n += 1)}`;
      })(),
    });
    const stubBatch: PaperBatch = {
      ...batch,
      choiceOrder: undefined,
      keySheetSeat: 3,
    };
    const key = keySheetChoices(
      sheet(3, [answer(0, 2), answer(1, null, 'unclear')]),
      stub
    );
    expect(key).toEqual({ s1: 2, s2: null });
    const keyed = applyKeyToQuiz(stub, stubBatch, { s1: 2, s2: 0 }, 99);
    expect(keyed.questions[0]).toMatchObject({
      correctAnswer: 'C',
      incorrectAnswers: ['A', 'B', 'D'],
    });
    expect(keyed.questions[1]).toMatchObject({ correctAnswer: 'A' });
    expect(keyed.updatedAt).toBe(99);
  });

  it('leaves a question alone when its key is blank, and maps an authored key through the order', () => {
    const keyed = applyKeyToQuiz(authored, batch, { q1: 0, q2: null }, 5);
    expect(keyed.questions[0]).toMatchObject({
      correctAnswer: 'Nice',
      incorrectAnswers: ['Paris', 'Lyon'],
    });
    expect(keyed.questions[2]).toEqual(authored.questions[2]);
  });

  it('keeps the quiz wording when the printed text was edited since', () => {
    const edited = {
      ...mc('q1', 'Paris, France', ['Lyon', 'Nice']),
      optionOrder: [2, 0, 1],
    };
    const keyed = applyKeyToQuiz(
      { ...authored, questions: [edited] },
      { ...batch, choiceOrder: { q1: ['Nice', 'Paris', 'Lyon'] } },
      { q1: 1 },
      5
    );
    expect(keyed.questions[0].correctAnswer).toBe('Paris, France');
    expect(keyed.questions[0].incorrectAnswers).toEqual(['Nice', 'Lyon']);
    const unarranged = mc('q1', 'Paris, France', ['Nice', 'Lyon']);
    const same = applyKeyToQuiz(
      { ...authored, questions: [unarranged] },
      { ...batch, choiceOrder: { q1: ['Nice', 'Paris', 'Lyon'] } },
      { q1: 1 },
      5
    );
    expect(same.questions[0]).toEqual(unarranged);
    const moved = mc('q1', 'Lyon', ['Nice', 'Rome']);
    const skipped = applyKeyToQuiz(
      { ...authored, questions: [moved] },
      { ...batch, choiceOrder: { q1: ['Nice', 'Paris', 'Lyon'] } },
      { q1: 1 },
      5
    );
    expect(skipped.questions[0]).toEqual(moved);
  });

  it("keeps a reprint lettered like the teacher's own paper after a key sheet", () => {
    const own: QuizData = {
      ...authored,
      questions: [
        { ...mc('q1', '', ['Lyon', 'Nice', 'Paris']), paperOwnTest: true },
      ],
    };
    const ownBatch: PaperBatch = {
      ...batch,
      choiceOrder: { q1: ['Lyon', 'Nice', 'Paris'] },
    };
    const keyed = applyKeyToQuiz(own, ownBatch, { q1: 2 }, 5);
    expect(keyed.questions[0].correctAnswer).toBe('Paris');
    expect(paperChoiceOrder(keyed.questions[0])).toEqual([
      'Lyon',
      'Nice',
      'Paris',
    ]);
  });
});

describe('page-map batches (layoutVersion 2)', () => {
  // The printed map, not the live quiz, decides row order: q2 printed first.
  const v2: PaperBatch = {
    ...batch,
    layoutVersion: 2,
    pageMaps: [
      {
        page: 1,
        grid: 2,
        items: [
          {
            kind: 'mc',
            questionId: 'q2',
            sheetRow: 0,
            label: '1',
            originMm: { x: 24, y: 58 },
          },
          {
            kind: 'written',
            questionId: 'fr',
            label: '2',
            headerMm: { x: 24, y: 66, w: 154, h: 13 },
            boxMm: { x: 38, y: 79, w: 140, h: 48 },
            lines: 6,
          },
          {
            kind: 'mc',
            questionId: 'q1',
            sheetRow: 1,
            label: '3',
            originMm: { x: 24, y: 130 },
          },
        ],
      },
    ],
  };
  const writtenSheet = (state: 'ink' | 'blank') =>
    sheet(1, [answer(0, 0), answer(1, 1)], {
      written: [
        {
          questionId: 'fr',
          label: '2',
          page: 1,
          state,
          inkMm2: state === 'ink' ? 30 : 0,
          scanIndex: 0,
        },
      ],
      isBlank: false,
    });

  it('takes row ids from the maps', () => {
    expect(sheetRowQuestionIds(authored, v2)).toEqual(['q2', 'q1']);
    expect(sheetRowQuestionIds(authored, batch)).toEqual(['q1', 'q2']);
    expect(sheetRowQuestionIds(authored)).toEqual(['q1', 'q2']);
  });

  it('sends each box with its crop path, blank ones included, and keeps written questions out of answers', () => {
    for (const state of ['ink', 'blank'] as const) {
      const { payload } = buildImportPayload({
        batch: v2,
        quiz: authored,
        rosters,
        sheets: [writtenSheet(state)],
        spareAssignments: {},
        scan: { uid: 'teacher-1', scanId: 'scan-9' },
      });
      expect(payload[0].answers).toEqual([
        { questionId: 'q2', answer: 'True' },
        { questionId: 'q1', answer: 'Paris' },
      ]);
      expect(payload[0].written).toEqual([
        {
          questionId: 'fr',
          page: 1,
          state,
          storagePath: 'paper_written_crops/teacher-1/scan-9/1/fr.webp',
        },
      ]);
    }
  });

  it('sends a settled bubbled score and holds back one still in doubt', () => {
    const withScore = (
      extra: Partial<
        NonNullable<ReturnType<typeof writtenSheet>['written']>[number]
      >
    ) => {
      const base = writtenSheet('ink');
      return {
        ...base,
        written: base.written?.map((w) => ({
          ...w,
          scoreRow: true as const,
          ...extra,
        })),
      };
    };
    const send = (sheetIn: ReturnType<typeof withScore>) =>
      buildImportPayload({
        batch: v2,
        quiz: authored,
        rosters,
        sheets: [sheetIn],
        spareAssignments: {},
        scan: { uid: 'teacher-1', scanId: 'scan-9' },
      }).payload[0].written?.[0];
    expect(send(withScore({ score: 2.5 }))).toMatchObject({ score: 2.5 });
    expect(send(withScore({ score: 0 }))).toMatchObject({ score: 0 });
    expect(send(withScore({ scoreDoubt: 'multiple' }))).not.toHaveProperty(
      'score'
    );
    expect(send(withScore({}))).not.toHaveProperty('score');
  });

  it('leaves written out when no scan is named, as a review summary does', () => {
    const { payload } = buildImportPayload({
      batch: v2,
      quiz: authored,
      rosters,
      sheets: [writtenSheet('ink')],
      spareAssignments: {},
    });
    expect(payload[0]).not.toHaveProperty('written');
  });

  it('reads the key sheet through the maps', () => {
    expect(
      keySheetChoices(sheet(3, [answer(0, 0), answer(1, 1)]), authored, v2)
    ).toEqual({ q2: 0, q1: 1 });
  });

  it('adds layoutVersion and scanId to the request only for a page-map batch', () => {
    expect(paperImportRequestFields(v2, 'scan-9')).toEqual({
      layoutVersion: 2,
      scanId: 'scan-9',
    });
    expect(paperImportRequestFields(batch, 'scan-9')).toEqual({});
  });
});
