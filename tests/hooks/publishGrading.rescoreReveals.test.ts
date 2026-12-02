// A rescore reveals only what the teacher published, never verdicts or key fields a student planted (security PD2S, TkJFTZ).
import { describe, it, expect, vi } from 'vitest';
import type { QuizData, QuizResponse } from '@/types';

vi.mock('firebase/firestore', () => ({
  deleteField: () => '__delete__',
}));

import {
  buildResponseGradingContext,
  gradeResponseForPublish,
  refreshedKeyFields,
  rescoreReveals,
  verdictsPatch,
} from '@/hooks/quizAssignments/publishGrading';
import { wellFormedAnswers } from '@/utils/quizResponseShape';

const quiz = {
  id: 'quiz',
  title: 'Q',
  questions: [
    {
      id: 'q0',
      timeLimit: 0,
      text: 'q0',
      type: 'MC',
      correctAnswer: 'a',
      incorrectAnswers: ['x', 'y'],
      explanation: 'why',
    },
  ],
  createdAt: 0,
  updatedAt: 0,
} as unknown as QuizData;

const planted = (extra: Partial<QuizResponse> = {}) =>
  ({
    studentUid: 's1',
    status: 'completed',
    score: 0,
    answers: [
      { questionId: 'q0', answer: 'x', answeredAt: 1, isCorrect: true },
    ],
    revealedAnswers: { q0: '?' },
    revealedExplanations: { q0: '?' },
    ...extra,
  }) as unknown as QuizResponse;

describe('rescoreReveals', () => {
  it('shows nothing a hidden class publish never granted, whatever the response holds', () => {
    expect(
      rescoreReveals(planted(), { scoreVisibility: 'score-only' }, 1)
    ).toEqual({
      verdicts: false,
      classKey: false,
    });
    expect(
      rescoreReveals(planted(), { scoreVisibility: undefined }, 1)
    ).toEqual({
      verdicts: false,
      classKey: false,
    });
  });

  it('withholds everything on an open attempt even when the class sees the key', () => {
    expect(
      rescoreReveals(
        planted({ status: 'joined' }),
        { scoreVisibility: 'score-responses-and-answers' },
        1
      )
    ).toEqual({ verdicts: false, classKey: false });
  });

  it('follows the class publish and a shown per-student override', () => {
    expect(
      rescoreReveals(planted(), { scoreVisibility: 'score-and-responses' }, 1)
    ).toEqual({
      verdicts: true,
      classKey: false,
    });
    expect(
      rescoreReveals(
        planted(),
        { scoreVisibility: 'score-responses-and-answers' },
        1
      )
    ).toEqual({ verdicts: true, classKey: true });
    expect(
      rescoreReveals(
        planted({
          resultsOverride: {
            mode: 'shown',
            visibility: 'score-and-responses',
            publishedAt: 1,
          },
        } as never),
        { scoreVisibility: 'none' },
        1
      ).verdicts
    ).toBe(true);
  });

  it('keeps right/wrong the server showed on submit before any publish', () => {
    const onSubmit = { showScoreOnSubmit: true, showRightWrongOnSubmit: true };
    expect(rescoreReveals(planted(), onSubmit, 1)).toEqual({
      verdicts: true,
      classKey: false,
    });
    expect(
      rescoreReveals(planted(), { showScoreOnSubmit: true }, 1).verdicts
    ).toBe(false);
    expect(rescoreReveals(planted({ score: null }), onSubmit, 1).verdicts).toBe(
      false
    );
  });
});

describe('rescore writes', () => {
  const ctx = buildResponseGradingContext(quiz, undefined);

  it('strips planted verdicts and leaves a planted key alone when nothing is published', () => {
    const data = planted();
    const graded = gradeResponseForPublish(data, ctx, 'k');
    const shown = rescoreReveals(data, { scoreVisibility: 'score-only' }, 1);
    expect(verdictsPatch(data, graded, shown.verdicts)).toEqual([
      { questionId: 'q0', answer: 'x', answeredAt: 1 },
    ]);
    expect(
      refreshedKeyFields(data, graded, quiz, 'k', ctx, shown.classKey)
    ).toEqual({});
  });

  it('writes real verdicts where the teacher shows them', () => {
    const data = planted();
    const graded = gradeResponseForPublish(data, ctx, 'k');
    expect(verdictsPatch(data, graded, true)?.[0]?.isCorrect).toBe(false);
  });

  it('writes no answers when the response holds no verdicts', () => {
    const data = planted({
      answers: [{ questionId: 'q0', answer: 'a', answeredAt: 1 }],
    });
    expect(
      verdictsPatch(data, gradeResponseForPublish(data, ctx, 'k'), true)
    ).toBeNull();
  });
});

describe('malformed answers', () => {
  it('keeps only entries with a string question id and answer', () => {
    const good = { questionId: 'q0', answer: 'a', answeredAt: 1 };
    expect(wellFormedAnswers('nope')).toEqual([]);
    expect(wellFormedAnswers(undefined)).toEqual([]);
    expect(
      wellFormedAnswers([null, 3, { questionId: 'q0' }, { answer: 'a' }, good])
    ).toEqual([good]);
  });

  it('grades a response whose answers hold junk instead of throwing', () => {
    const ctx = buildResponseGradingContext(quiz, undefined);
    const data = planted({
      answers: [null, { questionId: 'q0', answer: 'a', answeredAt: 1 }],
    } as never);
    expect(gradeResponseForPublish(data, ctx, 'k').score).toBe(100);
  });
});
