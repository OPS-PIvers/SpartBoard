import { describe, expect, it, vi } from 'vitest';
import type { GuidedLearningResponse, QuizResponse } from '@/types';

vi.mock('@/config/firebase', () => ({ db: {} }));

import {
  wellFormedGlAnswers,
  wellFormedGlResponse,
} from '@/utils/guidedLearningResponseShape';
import { wellFormedQuizResponse } from '@/utils/quizResponseShape';
import { gradeGuidedLearningResponseForPublish } from '@/utils/studentResultsPublish';
import { selectRepresentativeAnswers } from '@/utils/answerTakeOrdering';

const glResponse = (answers: unknown, extra: Record<string, unknown> = {}) =>
  ({
    sessionId: 'g1',
    studentAnonymousId: 'u1',
    answers,
    startedAt: 1,
    completedAt: 2,
    score: null,
    ...extra,
  }) as unknown as GuidedLearningResponse;

describe('Guided Learning response shape (eGoZa)', () => {
  it('keeps well-formed answers and skips null, primitive and keyless entries', () => {
    expect(
      wellFormedGlAnswers([
        null,
        7,
        'x',
        { answer: 'A' },
        { stepId: 's1', answer: { bad: true } },
        { stepId: 's2', answer: 'A', isCorrect: 'yes' },
        { stepId: 's3', answer: ['A', 'B'], isCorrect: true },
      ])
    ).toEqual([
      { stepId: 's2', answer: 'A', isCorrect: null },
      { stepId: 's3', answer: ['A', 'B'], isCorrect: true },
    ]);
    expect(wellFormedGlAnswers(undefined)).toEqual([]);
    expect(wellFormedGlAnswers({ 0: 'x' })).toEqual([]);
  });

  it('drops a non-string period', () => {
    const r = wellFormedGlResponse(glResponse([], { classPeriod: { x: 1 } }));
    expect(r.classPeriod).toBeUndefined();
    expect(
      wellFormedGlResponse(glResponse([], { classPeriod: 'P1' })).classPeriod
    ).toBe('P1');
  });

  it('grades for publish without throwing on a malformed response', () => {
    expect(() =>
      gradeGuidedLearningResponseForPublish(
        glResponse([null, { stepId: 's1', answer: 'A' }]),
        new Map(),
        1
      )
    ).not.toThrow();
    expect(
      gradeGuidedLearningResponseForPublish(glResponse(undefined), new Map(), 1)
    ).toEqual({ score: 0, answers: [] });
  });
});

describe('quiz response shape (eGoZa)', () => {
  const quizResponse = (extra: Record<string, unknown>) =>
    ({
      studentUid: 'u1',
      status: 'completed',
      score: null,
      answers: [],
      ...extra,
    }) as unknown as QuizResponse;

  it('skips null answer entries so take ordering cannot throw', () => {
    const r = wellFormedQuizResponse(
      quizResponse({
        answers: [null, { questionId: 'q1', answer: 'A', answeredAt: 1 }],
      })
    );
    expect(r.answers).toEqual([
      { questionId: 'q1', answer: 'A', answeredAt: 1 },
    ]);
    expect(() => selectRepresentativeAnswers(r.answers)).not.toThrow();
  });

  it('drops a map-valued period and keeps a string one', () => {
    expect(
      wellFormedQuizResponse(quizResponse({ classPeriod: { x: 1 } }))
        .classPeriod
    ).toBeUndefined();
    expect(
      wellFormedQuizResponse(quizResponse({ classPeriod: 'P2' })).classPeriod
    ).toBe('P2');
  });
});
