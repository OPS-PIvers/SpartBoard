import { describe, it, expect, vi } from 'vitest';
import type { QuizData, QuizResponse } from '@/types';

vi.mock('firebase/firestore', () => ({
  deleteField: () => '__delete__',
}));

import {
  buildResponseGradingContext,
  classPublishPatch,
  gradeResponseForPublish,
  hasStudentsWithAttemptsLeft,
  holdsAnswerKey,
  refreshedKeyFields,
} from '@/hooks/quizAssignments/publishGrading';

const q = (id: string, answer: string) => ({
  id,
  timeLimit: 0,
  text: id,
  type: 'MC' as const,
  correctAnswer: answer,
  incorrectAnswers: ['x', 'y'],
  explanation: `why ${id}`,
});
const quiz = {
  id: 'quiz',
  title: 'Q',
  questions: [q('q0', 'a'), q('q1', 'b'), q('q2', 'c')],
  createdAt: 0,
  updatedAt: 0,
} as unknown as QuizData;

const response = (extra: Partial<QuizResponse> = {}) =>
  ({
    studentUid: 's1',
    status: 'completed',
    answers: [{ questionId: 'q0', answer: 'a', answeredAt: 1 }],
    ...extra,
  }) as unknown as QuizResponse;

const opts = {
  visibility: 'score-responses-and-answers' as const,
  now: 1,
  session: { attemptLimit: 1, status: 'active' as const },
  answerKey: { q0: 'a', q1: 'b', q2: 'c' },
  rubricExamples: null,
  explanations: null,
  rubrics: null,
};

describe('answer key limited to served questions', () => {
  it('keeps only the snapshot questions on a class publish', () => {
    const data = response({ servedQuestionIds: ['q0', 'q2'] });
    const ctx = buildResponseGradingContext(quiz, undefined);
    const patch = classPublishPatch(
      data,
      gradeResponseForPublish(data, ctx, 'k'),
      opts
    );
    expect(patch.revealedAnswers).toEqual({ q0: 'a', q2: 'c' });
  });

  it('falls back to the override subset when there is no snapshot', () => {
    const data = response();
    const ctx = buildResponseGradingContext(quiz, {
      overridesByStudentUid: { s1: { questionIds: ['q1'] } },
    });
    const patch = classPublishPatch(
      data,
      gradeResponseForPublish(data, ctx, 'k'),
      opts
    );
    expect(patch.revealedAnswers).toEqual({ q1: 'b' });
  });

  it('gives a plain quiz the full key', () => {
    const data = response();
    const ctx = buildResponseGradingContext(quiz, undefined);
    const patch = classPublishPatch(
      data,
      gradeResponseForPublish(data, ctx, 'k'),
      opts
    );
    expect(patch.revealedAnswers).toEqual(opts.answerKey);
  });

  it('gives a bank-draw response with no snapshot no key, without changing its score', () => {
    const data = response();
    const plain = gradeResponseForPublish(
      data,
      buildResponseGradingContext(quiz, undefined),
      'k'
    );
    const ctx = buildResponseGradingContext(quiz, {
      quizDriveFileId: 'resolved',
      resolvedDriveFileId: 'resolved',
    });
    const graded = gradeResponseForPublish(data, ctx, 'k');
    expect(graded.score).toBe(plain.score);
    expect(classPublishPatch(data, graded, opts).revealedAnswers).toBe(
      '__delete__'
    );
  });

  it('gives a quiz frozen at assign without banks the full key', () => {
    const data = response();
    const ctx = buildResponseGradingContext(quiz, {
      frozenDriveFileId: 'frozen',
    });
    const patch = classPublishPatch(
      data,
      gradeResponseForPublish(data, ctx, 'k'),
      opts
    );
    expect(patch.revealedAnswers).toEqual(opts.answerKey);
  });

  it('keeps the key for a served choose-N question that does not count, without scoring it', () => {
    const data = response({
      servedQuestionIds: ['q0', 'q1', 'q2'],
      completedAttempts: 1,
      answers: [
        { questionId: 'q0', answer: 'a', answeredAt: 1 },
        { questionId: 'q1', answer: 'b', answeredAt: 2 },
        { questionId: 'q2', answer: 'c', answeredAt: 3 },
      ],
    });
    const ctx = {
      ...buildResponseGradingContext(quiz, undefined),
      sections: [
        {
          id: 's1',
          title: 'Pick one',
          chooseCount: 1,
          questionIds: ['q1', 'q2'],
        },
      ],
    };
    const graded = gradeResponseForPublish(data, ctx, 'k');
    expect(graded.points).toEqual({ earned: 2, possible: 2, attempt: 1 });
    expect(classPublishPatch(data, graded, opts).revealedAnswers).toEqual(
      opts.answerKey
    );
  });

  it('refreshes a key already on the response, and its override copy, to the new counted set', () => {
    const data = response({
      servedQuestionIds: ['q0', 'q1'],
      revealedAnswers: { q0: 'a' },
      resultsOverride: {
        mode: 'shown',
        visibility: 'score-responses-and-answers',
        publishedAt: 1,
        revealedAnswers: { q0: 'a' },
      },
    } as never);
    const ctx = buildResponseGradingContext(quiz, undefined);
    const fields = refreshedKeyFields(
      data,
      gradeResponseForPublish(data, ctx, 'k'),
      quiz,
      'k',
      ctx,
      true
    );
    expect(fields).toEqual({
      revealedAnswers: { q0: 'a', q1: 'b' },
      'resultsOverride.revealedAnswers': { q0: 'a', q1: 'b' },
    });
  });

  it('writes nothing when the response holds no key', () => {
    const data = response();
    const ctx = buildResponseGradingContext(quiz, undefined);
    expect(
      refreshedKeyFields(
        data,
        gradeResponseForPublish(data, ctx, 'k'),
        quiz,
        'k',
        ctx,
        true
      )
    ).toEqual({});
  });
});

describe('answer key held while attempts remain', () => {
  const publish = (
    session: Parameters<typeof holdsAnswerKey>[0],
    extra: Partial<QuizResponse> = {}
  ) => {
    const data = response({ completedAttempts: 1, ...extra });
    const ctx = buildResponseGradingContext(quiz, undefined);
    return classPublishPatch(data, gradeResponseForPublish(data, ctx, 'k'), {
      ...opts,
      explanations: { q0: { explanation: 'why q0' } },
      session,
    });
  };

  it('publishes the score and verdicts without the key', () => {
    const patch = publish({ attemptLimit: 2, status: 'active' });
    expect(patch.revealedAnswers).toBe('__delete__');
    expect(patch.revealedExplanations).toBe('__delete__');
    expect(patch.score).toBe(33);
    expect(patch.answers[0].isCorrect).toBe(true);
  });

  it.each([
    ['unlimited attempts', { attemptLimit: null, status: 'active' }, 5],
    ['a paused run', { attemptLimit: 2, status: 'paused' }, 1],
    [
      'a run that ended a moment ago',
      { attemptLimit: 2, status: 'ended', endedAt: Date.now() },
      1,
    ],
  ] as const)('holds the key for %s', (_name, session, completedAttempts) => {
    expect(publish(session, { completedAttempts }).revealedAnswers).toBe(
      '__delete__'
    );
  });

  it.each([
    ['the last attempt is used', { attemptLimit: 2, status: 'active' }, 2, 0],
    [
      'a dropped blank attempt used the last slot',
      { attemptLimit: 2, status: 'active' },
      1,
      1,
    ],
    [
      'the run ended',
      { attemptLimit: null, status: 'ended', endedAt: Date.now() - 120_000 },
      1,
      0,
    ],
    [
      'the run ended with no time saved',
      { attemptLimit: null, status: 'ended', endedAt: null },
      1,
      0,
    ],
    [
      'the last attempt is used as the run ends',
      { attemptLimit: 1, status: 'ended', endedAt: Date.now() },
      1,
      0,
    ],
  ] as const)(
    'gives the key when %s',
    (_name, session, completedAttempts, discardedAttempts) => {
      expect(
        publish(session, { completedAttempts, discardedAttempts })
          .revealedAnswers
      ).toEqual(opts.answerKey);
    }
  );
});

describe('hasStudentsWithAttemptsLeft', () => {
  const used = (completedAttempts: number) => ({ completedAttempts });

  it.each([
    ['one of two students has an attempt', 2, [used(2), used(1)], true],
    ['every student used every attempt', 2, [used(2), used(2)], false],
    ['attempts are unlimited', null, [used(9)], true],
    ['nobody has started', 2, [], true],
    ['nobody has started a single attempt quiz', 1, [], false],
    ['a single attempt quiz is in progress', 1, [used(0)], false],
  ])('when %s', (_name, attemptLimit, responses, expected) => {
    expect(
      hasStudentsWithAttemptsLeft({ attemptLimit, status: 'active' }, responses)
    ).toBe(expected);
  });

  it('is false once the quiz ends, even inside the closing grace', () => {
    expect(
      hasStudentsWithAttemptsLeft(
        { attemptLimit: null, status: 'ended', endedAt: Date.now() },
        [used(1)]
      )
    ).toBe(false);
  });
});
