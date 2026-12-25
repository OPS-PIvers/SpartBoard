import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { QuizData, QuizPassage, QuizQuestion } from '@/types';
import { useQuizEditorState } from '@/components/widgets/QuizWidget/components/useQuizEditorState';
import { toPublicQuestion } from '@/hooks/quizSession/publicQuestion';
import {
  quizAssignBlocker,
  quizIncompleteReason,
} from '@/utils/activityCompleteness';
import { assertAskable, keepOrder } from '@/utils/quizSessionQuestions';

const sort = (patch: Partial<QuizQuestion> = {}): QuizQuestion => ({
  id: 's',
  timeLimit: 0,
  type: 'Categorize',
  text: 'Sort',
  categories: ['One', 'Two'],
  correctAnswer: 'a b:One|c:Two',
  incorrectAnswers: [],
  ...patch,
});

describe('categorize assign blockers', () => {
  it.each([
    { categories: ['Same', ' s ame'], correctAnswer: 'a:Same' },
    { correctAnswer: 'a b:One|AB:Two' },
  ])('stops every assign path on repeats', (patch) => {
    const questions = [sort(patch)];
    expect(quizAssignBlocker({ questions })).toMatch(/^question 1: give each/);
    expect(quizIncompleteReason({ title: 'T', questions })).toMatch(
      /^Question 1: give each/
    );
    expect(() => assertAskable(questions, false)).toThrow(/can't be assigned/);
    expect(() => assertAskable(questions, true)).not.toThrow();
  });

  it('keeps the card order of an untranslated session on sync', () => {
    const previous = toPublicQuestion(sort());
    const fresh = {
      ...previous,
      categoryCards: [...(previous.categoryCards ?? [])].reverse(),
    };
    expect(keepOrder(fresh, previous, new Set()).categoryCards).toEqual(
      previous.categoryCards
    );
  });
});

const passage: QuizPassage = {
  blocks: ['one', 'two', 'three', 'four'].map((text) => ({
    id: text,
    kind: 'paragraph' as const,
    text,
  })),
};

const mc = (id: string, patch: Partial<QuizQuestion> = {}): QuizQuestion => ({
  id,
  timeLimit: 0,
  type: 'MC',
  text: id,
  correctAnswer: 'a',
  incorrectAnswers: ['b'],
  ...patch,
});

const quiz: QuizData = {
  id: 'quiz',
  title: 'T',
  createdAt: 1,
  updatedAt: 1,
  stimuli: [{ id: 'p', type: 'text', url: '', label: 'P', passage }],
  questions: [
    mc('q1', {
      stimulusIds: ['p'],
      passageRef: { stimulusId: 'p', from: 2, to: 3 },
    }),
  ],
};

const setup = () => renderHook(() => useQuizEditorState({ quiz })).result;

describe('quoted paragraphs follow the passage', () => {
  const blocks = (...ids: string[]) => ({
    passage: {
      blocks: ids.map((id) => ({
        id,
        kind: 'paragraph' as const,
        text: id === 'blank' ? '' : id,
      })),
    },
  });
  const ref = (result: ReturnType<typeof setup>) =>
    result.current.questions[0].passageRef;

  it('remaps on insert, move and delete and clears when all are gone', () => {
    const result = setup();
    const edit = (...ids: string[]) =>
      act(() => result.current.updateStimulus('p', blocks(...ids)));
    edit('new', 'one', 'two', 'three', 'four');
    expect(ref(result)).toMatchObject({ from: 3, to: 4 });
    edit('two', 'three', 'new', 'one', 'four');
    expect(ref(result)).toMatchObject({ from: 1, to: 2 });
    edit('three', 'new', 'one', 'four');
    expect(ref(result)).toMatchObject({ from: 1, to: 1 });
    edit('new', 'one', 'four');
    expect(ref(result)).toBeUndefined();
  });

  it('keeps the quote while a quoted paragraph is retyped', () => {
    const result = setup();
    act(() =>
      result.current.updateQuestion('q1', {
        passageRef: { stimulusId: 'p', from: 2, to: 2 },
      })
    );
    const retype = (text: string) =>
      act(() =>
        result.current.updateStimulus('p', {
          passage: {
            blocks: passage.blocks.map((b) =>
              b.id === 'two' ? { ...b, kind: 'paragraph', text } : b
            ),
          },
        })
      );
    retype('');
    retype('again');
    expect(ref(result)).toMatchObject({ from: 2, to: 2 });
  });

  it('clears the quote on detach and on plain text', () => {
    const detached = setup();
    act(() => detached.current.toggleStimulusOnQuestion('p', 'q1'));
    expect(ref(detached)).toBeUndefined();
    const all = setup();
    act(() => all.current.setStimulusOnAllQuestions('p', false));
    expect(ref(all)).toBeUndefined();
    const plain = setup();
    act(() => plain.current.updateStimulus('p', { passage: undefined }));
    expect(ref(plain)).toBeUndefined();
  });
});

describe('part gates follow the first part', () => {
  const parts: QuizData = {
    ...quiz,
    questions: [
      mc('a', { partGroup: 'g' }),
      mc('b', { partGroup: 'g', needsPartA: true }),
      mc('c', { partGroup: 'g', needsPartA: true }),
    ],
  };
  const open = () =>
    renderHook(() => useQuizEditorState({ quiz: parts })).result;
  const gates = (result: ReturnType<typeof open>) =>
    result.current.questions.filter((q) => q.needsPartA);

  it.each(['delete', 'reorder', 'unlink'])('clears after a %s', (how) => {
    const result = open();
    act(() => {
      const [a, b, c] = result.current.questions;
      if (how === 'delete') result.current.deleteQuestion('a');
      else if (how === 'unlink') result.current.unlinkQuestionPart('a');
      else
        result.current.reorderEntries(
          [b, a, c].map((q) => ({ kind: 'question' as const, id: q.id }))
        );
    });
    expect(gates(result)).toEqual([]);
  });

  it('keeps them when the first part stays first', () => {
    const result = open();
    act(() => {
      const [a, b, c] = result.current.questions;
      result.current.reorderEntries(
        [a, c, b].map((q) => ({ kind: 'question' as const, id: q.id }))
      );
    });
    expect(gates(result)).toHaveLength(2);
  });
});

describe('keyless multiple choice', () => {
  it('keeps the blank choice a needs-answer question always had', () => {
    const q = mc('k', { correctAnswer: '', incorrectAnswers: ['x', 'y'] });
    expect(toPublicQuestion({ ...q, needsKey: true }).choices).toHaveLength(3);
    expect(toPublicQuestion(q).choices).toHaveLength(2);
  });
});
