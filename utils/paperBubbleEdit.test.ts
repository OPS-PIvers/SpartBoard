import { describe, expect, it } from 'vitest';
import type { PaperBatch, QuizData } from '@/types';
import { planPaperPages } from './paperPageMap';
import {
  answerOfBubbles,
  bubblesOfAnswer,
  paperBubbleEdit,
} from './paperBubbleEdit';

const question = (id: string, type: 'MC' | 'MA', correct: string) => ({
  id,
  timeLimit: 0,
  text: `Question ${id}`,
  type,
  correctAnswer: correct,
  incorrectAnswers: ['Rome', 'Oslo', 'Bern'],
});

const batch = (over: Partial<PaperBatch>): PaperBatch => ({
  id: 'b',
  quizId: 'q',
  rosterIds: [],
  questionCount: 1,
  choiceCount: 4,
  seats: {},
  spareSeats: [],
  pagesPerSheet: 1,
  createdAt: 0,
  choiceOrder: { m1: ['Paris', 'Rome', 'Oslo', 'Bern'] },
  ...over,
});

describe('paperBubbleEdit', () => {
  it("reads and rewrites a bubble-only sheet's single row", () => {
    const quiz = {
      id: 'q',
      title: 'T',
      questions: [question('m1', 'MC', 'Paris')],
    } as unknown as QuizData;
    const edit = paperBubbleEdit(quiz, batch({}), 1, 'm1');
    if (!edit) throw new Error('no edit');
    expect(edit.rows).toEqual([
      { label: '1', letters: ['A', 'B', 'C', 'D'], multi: false, part: 0 },
    ]);
    expect(bubblesOfAnswer(edit, 'Rome')).toEqual([[1]]);
    expect(bubblesOfAnswer(edit, '')).toEqual([[]]);
    expect(answerOfBubbles(edit, [[2]])).toBe('Oslo');
    expect(answerOfBubbles(edit, [[]])).toBe('');
  });

  it('toggles choose-all marks on a page-map sheet', () => {
    const quiz = {
      id: 'q',
      title: 'T',
      questions: [question('a1', 'MA', 'Paris|Oslo')],
    } as unknown as QuizData;
    const planned = planPaperPages({
      entries: [
        {
          kind: 'mc',
          questionId: 'a1',
          label: '1',
          group: 'all',
          parts: 1,
          choices: 4,
        },
      ],
      grid: 2,
      stems: false,
    });
    if (!planned.ok) throw new Error('plan refused');
    const edit = paperBubbleEdit(
      quiz,
      batch({
        layoutVersion: 2,
        pageMaps: planned.pageMaps,
        choiceOrder: { a1: ['Paris', 'Rome', 'Oslo', 'Bern'] },
      }),
      1,
      'a1'
    );
    if (!edit) throw new Error('no edit');
    expect(edit.rows[0].multi).toBe(true);
    expect(bubblesOfAnswer(edit, 'Paris|Oslo')).toEqual([[0, 2]]);
    expect(answerOfBubbles(edit, [[3, 0]])).toBe('Paris|Bern');
  });

  it('returns null for a question the sheet never printed', () => {
    const quiz = {
      id: 'q',
      title: 'T',
      questions: [question('m1', 'MC', 'Paris')],
    } as unknown as QuizData;
    expect(paperBubbleEdit(quiz, batch({}), 1, 'zz')).toBeNull();
  });
});
