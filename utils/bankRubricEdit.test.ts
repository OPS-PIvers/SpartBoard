import { describe, expect, it } from 'vitest';
import type { QuizBankSlot, QuizData, QuizQuestion, Rubric } from '@/types';
import { withCurrentKeys } from '@/functions/src/quizKeyFixes';
import {
  applyRubricEditToBank,
  drawnQuestionsWithRubric,
  writableSlotBankIds,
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
const after = rubric(4, { title: 'Essay v2', updatedAt: 9 });
const drawn = drawnQuestionsWithRubric(
  { questions: [essay('q1', before)] },
  { questions: [] },
  after
);

describe('applyRubricEditToBank', () => {
  it('updates the rubric and keeps newer wording on the question', () => {
    const bank = [
      essay('q1', before, { text: 'Reworded' }),
      essay('q2', before),
    ];
    const out = applyRubricEditToBank(bank, drawn, after);
    expect(out.changed).toBe(true);
    expect(out.questions[0]).toEqual({
      ...bank[0],
      rubricSnapshot: after,
    });
    expect(out.questions[1]).toBe(bank[1]);
  });

  it('keeps a rubric edited in the bank after the draw', () => {
    const bank = [essay('q1', rubric(4, { title: 'Edited in the bank' }))];
    expect(applyRubricEditToBank(bank, drawn, after)).toEqual({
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
    ['already up to date', [essay('q1', after)]],
  ])('leaves the bank alone when the question was %s', (_name, bank) => {
    expect(applyRubricEditToBank(bank, drawn, after)).toEqual({
      questions: bank,
      changed: false,
      keptIds: [],
    });
  });

  it('keeps the bank rubric when the edit changes its total', () => {
    const bank = [essay('q1', before)];
    expect(applyRubricEditToBank(bank, drawn, rubric(8))).toEqual({
      questions: bank,
      changed: false,
      keptIds: ['q1'],
    });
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

describe('writableSlotBankIds', () => {
  const own = [{ id: 'b1' }, { id: 'b2', sync: { groupId: 'g2' } }];
  const ids = (...slots: QuizBankSlot[]) =>
    writableSlotBankIds({ bankSlots: slots }, own, 't1');

  it('finds the teacher’s own banks once each, by bank or shared group', () => {
    expect(
      ids(
        slot(),
        slot({ id: 's2' }),
        slot({ id: 's3', bankId: 'g2', syncGroupId: 'g2', syncOwnerUid: 't1' })
      )
    ).toEqual(['b1', 'b2']);
  });

  it('still finds own banks while the bank list has not loaded', () => {
    const slots = [
      slot(),
      slot({ id: 's2', bankId: 'b2', syncGroupId: 'g2', syncOwnerUid: 't1' }),
    ];
    expect(writableSlotBankIds({ bankSlots: slots }, [], 't1')).toEqual([
      'b1',
      'b2',
    ]);
  });

  it.each([
    ['another teacher’s bank', slot({ bankId: 'g9', syncGroupId: 'g9' })],
    [
      'a bank pinned to another owner',
      slot({ syncGroupId: 'g9', syncOwnerUid: 't2' }),
    ],
    ['a district bank', slot({ districtItemId: 'd1', syncGroupId: 'g2' })],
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
    const edited = applyRubricEditToBank(old, drawn, after).questions;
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
