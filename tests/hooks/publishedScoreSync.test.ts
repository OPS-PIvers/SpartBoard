import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { deleteField } from 'firebase/firestore';
import {
  publishDrift,
  quizPublishedSource,
  syncPublishedQuizScores,
  syncPublishedResponses,
  usePublishedScoreSync,
} from '@/hooks/quizAssignments/publishedScoreSync';
import { videoActivityPublishedSource } from '@/hooks/videoActivityPublishedSync';
import { refreshScoreOnSubmitKey } from '@/hooks/quizAssignments/refreshScoreKey';
import { applyCurrentAnswerKeys } from '@/utils/quizAssignBankDraw';
import type {
  QuizData,
  QuizQuestion,
  QuizResponse,
  VideoActivityQuestion,
} from '@/types';

const store = new Map<string, object>();
const writes: { path: string; patch: Record<string, unknown> }[] = [];

const applyPatch = (path: string, patch: Record<string, unknown>) => {
  const next: Record<string, unknown> = { ...(store.get(path) ?? {}) };
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === 'object' && 'isEqual' in v) delete next[k];
    else next[k] = v;
  }
  store.set(path, next);
  writes.push({ path, patch });
};

vi.mock('firebase/firestore', async (importOriginal) => {
  const real = await importOriginal<typeof import('firebase/firestore')>();
  const join = (...parts: unknown[]) =>
    parts
      .map((p) => (typeof p === 'string' ? p : (p as { path: string }).path))
      .join('/');
  return {
    ...real,
    collection: vi.fn((_db: unknown, ...segs: string[]) => ({
      path: segs.join('/'),
    })),
    doc: vi.fn((parent: unknown, ...segs: string[]) => ({
      path:
        parent && typeof parent === 'object' && 'path' in parent
          ? join(parent, ...segs)
          : segs.join('/'),
    })),
    getDoc: vi.fn((ref: { path: string }) =>
      Promise.resolve({
        exists: () => store.has(ref.path),
        data: () => store.get(ref.path),
      })
    ),
    setDoc: vi.fn((ref: { path: string }, data: object) => {
      store.set(ref.path, data);
      return Promise.resolve();
    }),
    runTransaction: vi.fn(
      async (
        _db: unknown,
        fn: (tx: {
          get: (ref: { path: string }) => Promise<unknown>;
          update: (
            ref: { path: string },
            patch: Record<string, unknown>
          ) => void;
          set: (ref: { path: string }, data: Record<string, unknown>) => void;
        }) => Promise<unknown>
      ) =>
        fn({
          get: (ref) =>
            Promise.resolve({
              id: ref.path.split('/').pop(),
              data: () => store.get(ref.path),
            }),
          update: (ref, patch) => applyPatch(ref.path, patch),
          set: (ref, data) => store.set(ref.path, data),
        })
    ),
  };
});
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('@/utils/firestorePaging', () => ({
  readAllDocsPaged: vi.fn((coll: { path: string }) =>
    Promise.resolve(
      [...store.entries()]
        .filter(([path]) => path.startsWith(`${coll.path}/`))
        .filter(([path]) => !path.slice(coll.path.length + 1).includes('/'))
        .map(([path, data]) => ({
          id: path.split('/').pop(),
          ref: { path },
          data: () => data,
        }))
    )
  ),
}));
vi.mock('@/hooks/quizAssignments/refreshScoreKey', () => ({
  refreshScoreOnSubmitKey: vi.fn(() => Promise.resolve(false)),
}));

const mc = (over: Partial<QuizQuestion> = {}): QuizQuestion => ({
  id: 'q1',
  type: 'MC',
  text: 'Pick',
  correctAnswer: 'a',
  incorrectAnswers: ['b'],
  timeLimit: 0,
  points: 2,
  ...over,
});
const essay: QuizQuestion = {
  id: 'e1',
  type: 'free-response',
  text: 'Explain',
  correctAnswer: '',
  incorrectAnswers: [],
  timeLimit: 0,
  points: 4,
};
const quiz = (...questions: QuizQuestion[]): QuizData => ({
  id: 'quiz',
  title: 'T',
  questions,
  createdAt: 0,
  updatedAt: 0,
});

const T = 'teacher';
const A = 'a1';
const assignmentPath = `users/${T}/quiz_assignments/${A}`;
const responsePath = (key: string) => `quiz_sessions/${A}/responses/${key}`;
const publish = (level: string, extra: object = {}) => {
  store.set(assignmentPath, { scoreVisibility: level, ...extra });
  store.set(`quiz_sessions/${A}`, {
    scoreVisibility: level,
    status: 'active',
    attemptLimit: 1,
  });
};

const response = (over: Partial<QuizResponse> = {}): QuizResponse =>
  ({
    studentUid: 's1',
    status: 'completed',
    completedAttempts: 1,
    answers: [{ questionId: 'q1', answer: 'a', answeredAt: 1 }],
    ...over,
  }) as QuizResponse;

beforeEach(() => {
  store.clear();
  writes.length = 0;
  vi.mocked(refreshScoreOnSubmitKey).mockClear();
});

describe('publishDrift', () => {
  it('returns only the fields that changed', () => {
    expect(
      publishDrift(
        { score: 50, answers: [{ q: 1 }] },
        { score: 100, answers: [{ q: 1 }] }
      )
    ).toEqual({ score: 100 });
  });

  it('treats a delete as a change only when the field holds a value', () => {
    expect(publishDrift({}, { score: deleteField() })).toBeNull();
    expect(publishDrift({ score: null }, { score: deleteField() })).toBeNull();
    expect(
      publishDrift({ score: 80 }, { score: deleteField() })
    ).not.toBeNull();
  });

  it('ignores key order, as Firestore echoes maps alphabetized', () => {
    expect(
      publishDrift(
        { scorePoints: { possible: 2, earned: 1 } },
        {
          scorePoints: { earned: 1, possible: 2 },
        }
      )
    ).toBeNull();
  });
});

describe('syncPublishedQuizScores', () => {
  it('regrades a published score after a point change', async () => {
    publish('score-only');
    store.set(
      responsePath('s1'),
      response({
        answers: [{ questionId: 'q1', answer: 'a', answeredAt: 1 }],
        score: 100,
        scorePoints: { earned: 2, possible: 2, attempt: 1 },
      })
    );
    const changed = await syncPublishedQuizScores({
      userId: T,
      assignmentId: A,
      quizData: quiz(mc(), mc({ id: 'q2', points: 3 })),
    });
    expect(changed).toBe(1);
    expect(store.get(responsePath('s1'))).toMatchObject({
      score: 40,
      scorePoints: { earned: 2, possible: 5, attempt: 1 },
    });
    expect(refreshScoreOnSubmitKey).toHaveBeenCalledWith(
      T,
      A,
      expect.anything()
    );
  });

  it('writes the regraded score to the grade doc in the same transaction', async () => {
    publish('score-only');
    store.set(
      responsePath('s1'),
      response({
        answers: [{ questionId: 'q1', answer: 'a', answeredAt: 1 }],
        score: 100,
        scorePoints: { earned: 2, possible: 2, attempt: 1 },
        completedAttempts: 1,
      })
    );
    await syncPublishedQuizScores({
      userId: T,
      assignmentId: A,
      quizData: quiz(mc(), mc({ id: 'q2', points: 3 })),
    });
    expect(store.get(`quiz_sessions/${A}/grades/s1`)).toEqual({
      score: 40,
      scorePoints: { earned: 2, possible: 5, attempt: 1 },
      attempt: 1,
      updatedAt: expect.any(Number),
    });
  });

  it('publishes a score once the teacher grades the last written answer', async () => {
    publish('score-and-responses');
    store.set(
      responsePath('s1'),
      response({
        answers: [
          { questionId: 'q1', answer: 'a', answeredAt: 1 },
          { questionId: 'e1', answer: 'An essay', answeredAt: 2 },
        ],
        grading: { e1: { pointsAwarded: 3 } },
      } as unknown as Partial<QuizResponse>)
    );
    await syncPublishedQuizScores({
      userId: T,
      assignmentId: A,
      quizData: quiz(mc(), essay),
    });
    const saved = store.get(responsePath('s1')) as QuizResponse;
    expect(saved.score).toBe(83);
    expect(saved.scorePoints).toMatchObject({ earned: 5, possible: 6 });
    expect(saved.answers[0].isCorrect).toBe(true);
  });

  it('keeps an ungraded written answer out of the score', async () => {
    publish('score-only');
    store.set(
      responsePath('s1'),
      response({
        answers: [
          { questionId: 'q1', answer: 'a', answeredAt: 1 },
          { questionId: 'e1', answer: 'An essay', answeredAt: 2 },
        ],
        score: 33,
      })
    );
    await syncPublishedQuizScores({
      userId: T,
      assignmentId: A,
      quizData: quiz(mc(), essay),
    });
    expect(
      (store.get(responsePath('s1')) as QuizResponse | undefined)?.score
    ).toBeUndefined();
  });

  it('scores a reopened attempt once it is submitted again', async () => {
    publish('score-only');
    store.set(responsePath('s1'), response({ score: null }));
    await syncPublishedQuizScores({
      userId: T,
      assignmentId: A,
      quizData: quiz(mc()),
    });
    expect(
      (store.get(responsePath('s1')) as QuizResponse | undefined)?.score
    ).toBe(100);
  });

  it('leaves an open attempt to the student', async () => {
    publish('score-only');
    store.set(responsePath('s1'), response({ status: 'in-progress' }));
    await syncPublishedQuizScores({
      userId: T,
      assignmentId: A,
      quizData: quiz(mc()),
    });
    expect(writes).toHaveLength(0);
  });

  it('writes nothing to a response that is already current', async () => {
    publish('score-only');
    store.set(responsePath('s1'), response());
    await syncPublishedQuizScores({
      userId: T,
      assignmentId: A,
      quizData: quiz(mc()),
    });
    expect(writes).toHaveLength(1);
    writes.length = 0;
    expect(
      await syncPublishedQuizScores({
        userId: T,
        assignmentId: A,
        quizData: quiz(mc()),
      })
    ).toBe(0);
    expect(writes).toHaveLength(0);
  });

  it('stops when the session was unpublished after the patcher loaded', async () => {
    publish('score-only');
    store.set(`quiz_sessions/${A}`, {});
    store.set(responsePath('s1'), response());
    expect(
      await syncPublishedQuizScores({
        userId: T,
        assignmentId: A,
        quizData: quiz(mc()),
        responseKeys: ['s1'],
      })
    ).toBe(0);
    expect(writes).toHaveLength(0);
  });

  it('does nothing until scores are published', async () => {
    store.set(assignmentPath, {});
    store.set(responsePath('s1'), response({ score: 0 }));
    expect(
      await syncPublishedQuizScores({
        userId: T,
        assignmentId: A,
        quizData: quiz(mc()),
      })
    ).toBe(0);
    expect(writes).toHaveLength(0);
  });

  it('skips a frozen assignment whose current answer keys did not load', async () => {
    publish('score-only', { frozenDriveFileId: 'frozen' });
    store.set(responsePath('s1'), response({ score: 0 }));
    await syncPublishedQuizScores({
      userId: T,
      assignmentId: A,
      quizData: quiz(mc()),
    });
    expect(writes).toHaveLength(0);
    const keyed = applyCurrentAnswerKeys(quiz(mc()), quiz(mc()), new Map());
    await syncPublishedQuizScores({
      userId: T,
      assignmentId: A,
      quizData: keyed,
    });
    expect(
      (store.get(responsePath('s1')) as QuizResponse | undefined)?.score
    ).toBe(100);
  });
});

describe('videoActivityPublishedSource', () => {
  const short: VideoActivityQuestion = {
    id: 'v1',
    type: 'SA',
    text: 'Why?',
    correctAnswer: '',
    incorrectAnswers: [],
    timestamp: 5,
    timeLimit: 0,
    points: 2,
  } as unknown as VideoActivityQuestion;

  it('publishes a score once the teacher marks the short answer', async () => {
    store.set(`users/${T}/video_activity_assignments/${A}`, {
      scoreVisibility: 'score-only',
    });
    store.set(`video_activity_sessions/${A}`, {
      scoreVisibility: 'score-only',
    });
    store.set(`video_activity_sessions/${A}/responses/s1`, {
      studentUid: 's1',
      completedAt: 10,
      answers: [{ questionId: 'v1', answer: 'Because', answeredAt: 1 }],
      grading: { v1: { pointsAwarded: 1 } },
      score: null,
    });
    await syncPublishedResponses(
      A,
      videoActivityPublishedSource(T, A, [short])
    );
    expect(
      (
        store.get(`video_activity_sessions/${A}/responses/s1`) as
          { score?: number } | undefined
      )?.score
    ).toBe(50);
    expect(store.get(`video_activity_sessions/${A}/grades/s1`)).toEqual(
      expect.objectContaining({
        score: 50,
        attempt: 0,
        updatedAt: expect.any(Number) as number,
      })
    );
  });
});

describe('the answer key while attempts remain', () => {
  const answersLevel = 'score-responses-and-answers';
  const sync = () =>
    syncPublishedQuizScores({
      userId: T,
      assignmentId: A,
      quizData: quiz(mc()),
    });
  const session = (over: object) =>
    store.set(`quiz_sessions/${A}`, {
      scoreVisibility: answersLevel,
      status: 'active',
      attemptLimit: 2,
      ...over,
    });

  it('scores the student without the key and stores the key privately', async () => {
    publish(answersLevel);
    session({});
    store.set(responsePath('s1'), response());
    await sync();
    const saved = store.get(responsePath('s1')) as QuizResponse;
    expect(saved.score).toBe(100);
    expect(saved.answers[0].isCorrect).toBe(true);
    expect(saved).not.toHaveProperty('revealedAnswers');
    expect(store.get(`${assignmentPath}/key/published`)).toEqual({
      revealedAnswers: { q1: 'a' },
    });
  });

  it('leaves a key the server released alone', async () => {
    publish(answersLevel);
    session({ closeAt: 1 });
    store.set(responsePath('s1'), response({ revealedAnswers: { q1: 'a' } }));
    await sync();
    expect(store.get(responsePath('s1'))).toMatchObject({
      revealedAnswers: { q1: 'a' },
      score: 100,
    });
  });

  it('writes the key after the last attempt or once the run ends', async () => {
    publish(answersLevel);
    session({});
    store.set(responsePath('s1'), response({ completedAttempts: 2 }));
    await sync();
    expect(store.get(responsePath('s1'))).toMatchObject({
      revealedAnswers: { q1: 'a' },
    });
    session({ status: 'ended', attemptLimit: null });
    store.set(responsePath('s2'), response());
    await sync();
    expect(store.get(responsePath('s2'))).toMatchObject({
      revealedAnswers: { q1: 'a' },
    });
  });
});

describe('usePublishedScoreSync', () => {
  it('writes once for a changed response, then settles', async () => {
    vi.useFakeTimers();
    try {
      publish('score-only');
      store.set(responsePath('s1'), response());
      const source = quizPublishedSource(T, A, quiz(mc()));
      const live = () => [
        {
          ...(store.get(responsePath('s1')) as QuizResponse),
          _responseKey: 's1',
        },
      ];
      const { rerender } = renderHook(
        ({ responses }) =>
          usePublishedScoreSync<QuizResponse>({
            assignmentId: A,
            responses,
            loadSource: () => Promise.resolve(source),
            version: 1,
          }),
        { initialProps: { responses: live() } }
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(writes).toHaveLength(1);
      expect(
        (store.get(responsePath('s1')) as QuizResponse | undefined)?.score
      ).toBe(100);
      rerender({ responses: live() });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(writes).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never syncs with an older load while a new one is pending', async () => {
    vi.useFakeTimers();
    try {
      publish('score-only');
      store.set(responsePath('s1'), response({ score: 100 }));
      const source = quizPublishedSource(T, A, quiz(mc()));
      const load = vi
        .fn()
        .mockResolvedValueOnce(source)
        .mockReturnValue(new Promise(() => undefined));
      const { rerender } = renderHook(
        ({ version, responses }) =>
          usePublishedScoreSync<QuizResponse>({
            assignmentId: A,
            responses,
            loadSource: load,
            version,
          }),
        {
          initialProps: {
            version: 1,
            responses: [{ ...response({ score: 100 }), _responseKey: 's1' }],
          },
        }
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      writes.length = 0;
      store.set(responsePath('s1'), response({ score: 0 }));
      rerender({
        version: 2,
        responses: [{ ...response({ score: 0 }), _responseKey: 's1' }],
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(writes).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does nothing without a published assignment', async () => {
    vi.useFakeTimers();
    try {
      store.set(responsePath('s1'), response());
      const load = vi.fn();
      renderHook(() =>
        usePublishedScoreSync<QuizResponse>({
          assignmentId: undefined,
          responses: [{ ...response(), _responseKey: 's1' }],
          loadSource: load,
          version: 1,
        })
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(load).not.toHaveBeenCalled();
      expect(writes).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
