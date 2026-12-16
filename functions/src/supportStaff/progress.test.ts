import { describe, it, expect } from 'vitest';
import {
  activeAtOf,
  detailOf,
  progressOf,
  type SessionProgressInfo,
} from './progress';

const info = (
  over: Partial<SessionProgressInfo> = {}
): SessionProgressInfo => ({
  total: 10,
  cardIds: [],
  items: [],
  threshold: 3,
  flashcardKind: null,
  ...over,
});

describe('Caseload progress', () => {
  it('counts quiz answers against the questions the student was served', () => {
    expect(
      progressOf(
        'quiz',
        { answers: [{}, {}], servedQuestionIds: ['a', 'b', 'c'] },
        info()
      )
    ).toEqual({ unit: 'answered', done: 2, total: 3 });
    expect(progressOf('quiz', { answers: [{}] }, info())).toEqual({
      unit: 'answered',
      done: 1,
      total: 10,
    });
    expect(progressOf('quiz', null, info())).toBeNull();
  });

  it('counts mastered study cards by streak, as the Flashcards monitor does', () => {
    const p = progressOf(
      'flashcards',
      { cards: { a: { s: 3 }, b: { s: 1 }, c: { s: 2 } } },
      info({ cardIds: ['a', 'b', 'c', 'd'], flashcardKind: 'study' })
    );
    expect(p).toEqual({
      unit: 'mastered',
      done: 1,
      total: 4,
      buckets: { new: 1, learning: 1, familiar: 1, mastered: 1 },
    });
  });

  it('ignores a card subset on a study set', () => {
    expect(
      progressOf(
        'flashcards',
        { cards: { a: { s: 3 } }, cardSubset: ['a'] },
        info({ cardIds: ['a', 'b'], flashcardKind: 'study' })
      )
    ).toMatchObject({ done: 1, total: 2 });
  });

  it('counts answered Check cards, live and submitted', () => {
    const check = info({ cardIds: ['a', 'b', 'c'], flashcardKind: 'check' });
    expect(
      progressOf(
        'flashcards',
        {
          checkLog: {
            a: { response: 'x', done: false },
            b: { response: '', done: false },
          },
        },
        check
      )
    ).toEqual({ unit: 'answered', done: 1, total: 3 });
    expect(
      progressOf(
        'flashcards',
        { submittedAt: 5, answerLog: [{}, {}, {}], total: 3 },
        check
      )
    ).toEqual({ unit: 'answered', done: 3, total: 3 });
  });

  it('shows Guided Learning slides from the progress doc, and all slides once submitted', () => {
    expect(
      progressOf('guided-learning', null, info({ total: 12 }), {
        furthestStepIdx: 6,
      })
    ).toEqual({ unit: 'slides', done: 7, total: 12 });
    expect(
      progressOf('guided-learning', { completedAt: 9 }, info({ total: 12 }))
    ).toEqual({ unit: 'slides', done: 12, total: 12 });
    expect(progressOf('guided-learning', null, info())).toBeNull();
  });

  it('counts Video Activity answers and Writing words', () => {
    expect(
      progressOf('video-activity', { answers: [{}, {}] }, info({ total: 5 }))
    ).toEqual({ unit: 'answered', done: 2, total: 5 });
    expect(
      progressOf('writing', { summary: { wordCount: 212 } }, null)
    ).toEqual({ unit: 'words', done: 212, total: null });
    expect(progressOf('mini-app', { submittedAt: 1 }, null)).toBeNull();
  });

  it('takes the latest activity each kind records', () => {
    expect(
      activeAtOf('video-activity', {
        joinedAt: 10,
        answers: [{ answeredAt: 30 }, { answeredAt: 20 }],
      })
    ).toBe(30);
    expect(
      activeAtOf('quiz', {
        joinedAt: 10,
        lastWriteAt: { toMillis: () => 50 },
      })
    ).toBe(50);
    expect(
      activeAtOf('guided-learning', null, { updatedAt: { toMillis: () => 7 } })
    ).toBe(7);
    expect(activeAtOf('flashcards', null)).toBeNull();
  });

  it('lists one student item by item', () => {
    const items = [
      { id: 'a', label: 'Cell' },
      { id: 'b', label: 'Nucleus' },
      { id: 'c', label: 'Membrane' },
    ];
    expect(
      detailOf(
        'flashcards',
        { cards: { a: { s: 3 }, b: { s: 1 } } },
        info({ items, flashcardKind: 'study' })
      )?.map((i) => i.state)
    ).toEqual(['mastered', 'learning', 'new']);
    expect(
      detailOf(
        'flashcards',
        { cardSubset: ['b', 'c'], checkLog: { c: { done: true } } },
        info({ items, flashcardKind: 'check' })
      )
    ).toEqual([
      { label: 'Nucleus', state: 'open' },
      { label: 'Membrane', state: 'done' },
    ]);
    expect(
      detailOf('guided-learning', null, info({ items }), {
        furthestStepIdx: 1,
      })?.map((i) => i.state)
    ).toEqual(['done', 'done', 'open']);
    expect(
      detailOf(
        'video-activity',
        { answers: [{ questionId: 'b', answer: 'Yes', isCorrect: true }] },
        info({ items })
      )?.[1]
    ).toEqual({
      label: 'Nucleus',
      state: 'done',
      answer: 'Yes',
      correct: true,
    });
    expect(detailOf('quiz', {}, info({ items }))).toBeNull();
  });
});
