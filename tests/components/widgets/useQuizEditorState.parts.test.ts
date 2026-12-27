import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { QuizData, QuizOrderEntry, QuizQuestion } from '@/types';
import { useQuizEditorState } from '@/components/widgets/QuizWidget/components/useQuizEditorState';
import { questionTypeChangeUpdates } from '@/components/widgets/QuizWidget/components/questionFieldUpdates';
import { copyBankQuestions } from '@/utils/questionBanks';

const question = (
  id: string,
  extra: Partial<QuizQuestion> = {}
): QuizQuestion => ({
  id,
  timeLimit: 0,
  text: id,
  type: 'MC',
  correctAnswer: 'a',
  incorrectAnswers: ['b'],
  ...extra,
});

const quiz = (questions: QuizQuestion[]): QuizData => ({
  id: 'quiz-1',
  title: 'Quiz',
  questions,
  createdAt: 1,
  updatedAt: 1,
});

const linked = () => [
  question('q1'),
  question('a', { partGroup: 'g' }),
  question('b', { partGroup: 'g', needsPartA: true }),
  question('q2'),
];

const setup = (questions = linked()) =>
  renderHook(() => useQuizEditorState({ quiz: quiz(questions) })).result;

const ids = (r: ReturnType<typeof setup>) =>
  r.current.questions.map((q) => q.id);
const byId = (r: ReturnType<typeof setup>, id: string) =>
  r.current.questions.find((q) => q.id === id);

const move = (r: ReturnType<typeof setup>, id: string, to: number) => {
  const entry: QuizOrderEntry = { kind: 'question', id };
  const rest = r.current.order.filter((e) => e.id !== id);
  act(() =>
    r.current.reorderEntries(
      [...rest.slice(0, to), entry, ...rest.slice(to)],
      id
    )
  );
};

describe('useQuizEditorState parts', () => {
  it('adds linked parts right after the question, up to four', () => {
    const r = setup([question('q1', { stimulusIds: ['s1'] }), question('q2')]);
    act(() => r.current.addPart('q1'));
    expect(ids(r)[0]).toBe('q1');
    expect(ids(r)[2]).toBe('q2');
    const [first, second] = r.current.questions;
    expect(first.partGroup).toBeTruthy();
    expect(second).toMatchObject({
      partGroup: first.partGroup,
      stimulusIds: ['s1'],
    });
    expect(second.needsPartA).toBeUndefined();
    act(() => r.current.addPart('q1'));
    act(() => r.current.addPart('q1'));
    expect(r.current.questions).toHaveLength(5);
    act(() => r.current.addPart('q1'));
    expect(r.current.questions).toHaveLength(5);
    expect(ids(r)[4]).toBe('q2');
  });

  it('moves the whole item when a part is dragged away', () => {
    const r = setup();
    move(r, 'b', 0);
    expect(ids(r)).toEqual(['a', 'b', 'q1', 'q2']);
  });

  it('swaps parts dragged inside the item', () => {
    const r = setup();
    move(r, 'b', 1);
    expect(ids(r)).toEqual(['q1', 'b', 'a', 'q2']);
  });

  it('never lets another question land between parts', () => {
    const r = setup();
    move(r, 'q1', 1);
    expect(ids(r)).toEqual(['a', 'b', 'q1', 'q2']);
    move(r, 'q2', 1);
    expect(ids(r).indexOf('b')).toBe(ids(r).indexOf('a') + 1);
  });

  it('puts a new section before Part A, never inside the item', () => {
    const r = setup();
    act(() => r.current.setSelectedId('b'));
    act(() => r.current.addSection());
    expect(r.current.order.map((e) => e.kind)).toEqual([
      'question',
      'section',
      'question',
      'question',
      'question',
    ]);
  });

  it('moves the item, not half of it, when a section lands between parts', () => {
    const r = setup();
    act(() => r.current.setSelectedId('q1'));
    act(() => r.current.addSection());
    const section = r.current.order[0];
    const rest = r.current.order.slice(1);
    act(() =>
      r.current.reorderEntries(
        [...rest.slice(0, 2), section, ...rest.slice(2)],
        section.id
      )
    );
    const order = r.current.order.map((e) => e.id);
    expect(order.indexOf('b')).toBe(order.indexOf('a') + 1);
  });

  it('frees the last question left when a part is deleted', () => {
    const r = setup();
    act(() => r.current.deleteQuestion('a'));
    expect(byId(r, 'b')).not.toHaveProperty('partGroup');
    expect(byId(r, 'b')).not.toHaveProperty('needsPartA');
  });

  it('unlinks one part and frees a group of one', () => {
    const r = setup();
    act(() => r.current.unlinkQuestionPart('b'));
    expect(ids(r)).toEqual(['q1', 'a', 'b', 'q2']);
    expect(byId(r, 'a')?.partGroup).toBeUndefined();
    expect(byId(r, 'b')?.partGroup).toBeUndefined();
    expect(byId(r, 'b')?.needsPartA).toBeUndefined();
  });

  it('duplicates a part as a separate question after the item', () => {
    const r = setup();
    act(() => r.current.duplicateQuestion('a'));
    expect(ids(r).slice(0, 3)).toEqual(['q1', 'a', 'b']);
    expect(r.current.questions[3].text).toBe('a');
    expect(r.current.questions[3].partGroup).toBeUndefined();
  });

  it('drops part fields when questions go to a bank', () => {
    const copies = copyBankQuestions(
      { id: 'bk', title: 'Bank', questions: linked() },
      ['a', 'b']
    );
    expect(copies.questions).toHaveLength(2);
    for (const q of copies.questions) {
      expect(q).not.toHaveProperty('partGroup');
      expect(q).not.toHaveProperty('needsPartA');
    }
  });
});

describe('type changes', () => {
  const change = (q: QuizQuestion, to: QuizQuestion['type']) => ({
    ...q,
    ...questionTypeChangeUpdates(q, to, { mediaResponseAllowed: false }),
  });

  it('clears the fields the new type cannot use', () => {
    const part = question('b', { partGroup: 'g', needsPartA: true });
    expect(change(part, 'free-response')).toMatchObject({
      partGroup: 'g',
      needsPartA: undefined,
    });
    expect(change(part, 'Ordering').needsPartA).toBe(true);
    expect(
      change(
        question('o', { type: 'Ordering', orderingCredit: 'position' }),
        'MC'
      ).orderingCredit
    ).toBeUndefined();
    expect(
      change(question('m', { type: 'MA', selectCount: 2 }), 'Matching')
        .selectCount
    ).toBeUndefined();
  });
});
