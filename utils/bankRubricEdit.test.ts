import { describe, expect, it } from 'vitest';
import type { QuizBankSlot, QuizData, QuizQuestion, Rubric } from '@/types';
import { withCurrentKeys } from '@/functions/src/quizKeyFixes';
import {
  applyRubricEditToBank,
  drawnQuestionsWithRubric,
  writableSlotBanks,
} from '@/utils/bankRubricEdit';
import { applyCurrentAnswerKeys } from '@/utils/quizAssignBankDraw';

const rubric = (points: number, over: Partial<Rubric> = {}): Rubric => ({
  id: 'r1',
  title: 'Essay',
  createdAt: 1,
  updatedAt: 1,
  criteria: [
    {
      id: 'c1',
      name: 'Ideas',
      levels: [
        { id: 'l0', label: 'None', points: 0 },
        { id: 'l1', label: 'Full', points },
      ],
    },
  ],
  ...over,
});
const essay = (
  id: string,
  snapshot: Rubric | undefined,
  over: Partial<QuizQuestion> = {}
): QuizQuestion => ({
  id,
  type: 'free-response',
  text: `Text ${id}`,
  timeLimit: 0,
  correctAnswer: '',
  incorrectAnswers: [],
  points: 4,
  ...(snapshot ? { rubricId: 'r1', rubricSnapshot: snapshot } : {}),
  ...over,
});
const slot = (over: Partial<QuizBankSlot> = {}): QuizBankSlot => ({
  id: 's1',
  bankId: 'b1',
  bankTitle: 'Bank',
  mode: 'random',
  count: 1,
  ...over,
});

const before = rubric(4);
const after = rubric(8, { updatedAt: 9 });
const drawn = drawnQuestionsWithRubric(
  { questions: [essay('q1', before)] },
  { questions: [] },
  after
);

describe('applyRubricEditToBank', () => {
  it('updates the rubric and points and keeps newer wording on the question', () => {
    const bank = [
      essay('q1', before, { text: 'Reworded', points: 4 }),
      essay('q2', before),
    ];
    const out = applyRubricEditToBank(bank, drawn, after, [8]);
    expect(out.changed).toBe(true);
    expect(out.questions[0]).toEqual({
      ...bank[0],
      rubricSnapshot: after,
      points: 8,
    });
    expect(out.questions[1]).toBe(bank[1]);
  });

  it('keeps a rubric edited in the bank after the draw', () => {
    const bank = [essay('q1', rubric(6), { points: 6 })];
    expect(applyRubricEditToBank(bank, drawn, after, [8])).toEqual({
      questions: bank,
      changed: false,
      keptIds: ['q1'],
    });
  });

  it.each([
    ['deleted', []],
    ['retyped', [essay('q1', before, { type: 'MC' })]],
    ['given another rubric', [essay('q1', { ...before, id: 'r2' })]],
    ['left without a rubric', [essay('q1', undefined)]],
    ['already up to date', [essay('q1', after, { points: 8 })]],
  ])('leaves the bank alone when the question was %s', (_name, bank) => {
    expect(applyRubricEditToBank(bank, drawn, after, [8])).toEqual({
      questions: bank,
      changed: false,
      keptIds: [],
    });
  });

  it.each([
    ['a slot worth the old total', [4]],
    ['one of several slots worth another total', [8, 4]],
  ])(
    'keeps the old rubric when a new total would not match %s',
    (_n, points) => {
      const bank = [essay('q1', before)];
      expect(applyRubricEditToBank(bank, drawn, after, points)).toEqual({
        questions: bank,
        changed: false,
        keptIds: ['q1'],
      });
    }
  );

  it('saves an edit that keeps the total whatever the slot is worth', () => {
    const reworded = rubric(4, { title: 'Essay v2' });
    const out = applyRubricEditToBank(
      [essay('q1', before)],
      drawn,
      reworded,
      [1]
    );
    expect(out.questions[0]).toMatchObject({
      rubricSnapshot: reworded,
      points: 4,
    });
  });

  it('keeps the bank question when only one of its versions would change total', () => {
    const bank = [
      essay('q1', before, { modifiedRubricSnapshot: { ...before, id: 'r2' } }),
    ];
    expect(applyRubricEditToBank(bank, drawn, after, [8]).keptIds).toEqual([
      'q1',
    ]);
  });
});

describe('drawnQuestionsWithRubric', () => {
  it('leaves out the quiz’s own questions and questions with another rubric', () => {
    const out = drawnQuestionsWithRubric(
      {
        questions: [
          essay('own', before),
          essay('q1', before),
          essay('q2', { ...before, id: 'r2' }),
        ],
      },
      { questions: [essay('own', before)] },
      after
    );
    expect(out).toEqual([
      { id: 'q1', type: 'free-response', replaced: [before] },
    ]);
  });
});

describe('writableSlotBanks', () => {
  const own = [{ id: 'b1' }, { id: 'b2', sync: { groupId: 'g2' } }];
  const ids = (...slots: QuizBankSlot[]) =>
    writableSlotBanks({ bankSlots: slots }, own, 't1');

  it('finds the teacher’s own banks once each, by bank or shared group', () => {
    expect(
      ids(
        slot(),
        slot({ id: 's2', points: 3 }),
        slot({ id: 's3', bankId: 'g2', syncGroupId: 'g2', syncOwnerUid: 't1' })
      )
    ).toEqual([
      { id: 'b1', slotPoints: [1, 3] },
      { id: 'b2', slotPoints: [1] },
    ]);
  });

  it.each([
    ['another teacher’s bank', slot({ bankId: 'g9', syncGroupId: 'g9' })],
    [
      'a bank pinned to another owner',
      slot({ syncGroupId: 'g9', syncOwnerUid: 't2' }),
    ],
    ['a district bank', slot({ districtItemId: 'd1', syncGroupId: 'g2' })],
    ['a deleted bank', slot({ bankId: 'gone' })],
    ['hand-picked questions', slot({ mode: 'selected' })],
  ])('skips %s', (_name, s) => {
    expect(ids(s)).toEqual([]);
  });
});

describe('a bank rubric edit and assignments already given', () => {
  it('leaves the answer key of every existing assignment as it was', () => {
    const library: QuizData = {
      id: 'other',
      title: 'Other quiz',
      questions: [],
      bankSlots: [slot()],
      createdAt: 1,
      updatedAt: 1,
    };
    const frozen: QuizData = {
      ...library,
      bankSlots: undefined,
      questions: [essay('q1', before)],
    };
    const old = [essay('q1', before)];
    const edited = applyRubricEditToBank(old, drawn, after, [8]).questions;
    const client = (questions: QuizQuestion[]) =>
      applyCurrentAnswerKeys(frozen, library, new Map([['b1', { questions }]]))
        .questions;
    const server = (questions: QuizQuestion[]) =>
      withCurrentKeys(
        frozen.questions,
        library as unknown as Record<string, unknown>,
        new Map([
          [
            'b1',
            {
              questions: questions as unknown as Record<string, unknown>[],
            },
          ],
        ]),
        false
      );
    expect(edited).not.toEqual(old);
    expect(client(edited)).toEqual(client(old));
    expect(client(edited)[0]).toMatchObject({
      points: 4,
      rubricSnapshot: before,
    });
    expect(server(edited)).toEqual(server(old));
  });
});
