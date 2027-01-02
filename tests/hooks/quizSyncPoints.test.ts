import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { QuizData, QuizQuestion, WrittenAnswerGrade } from '@/types';

type Doc = Record<string, unknown>;

const { store, failOnce, FakeFieldPath, pull, recompute } = vi.hoisted(() => ({
  recompute: vi.fn<(...args: unknown[]) => Promise<void>>(),
  store: new Map<string, Record<string, unknown>>(),
  failOnce: new Set<string>(),
  pull: vi.fn<() => Promise<unknown>>(),
  FakeFieldPath: class {
    segments: string[];
    constructor(...segments: string[]) {
      this.segments = segments;
    }
  },
}));

vi.mock('@/config/firebase', () => ({
  db: {},
  auth: {},
  functions: {},
  isAuthBypass: false,
}));
vi.mock('@/utils/rescoreQuizAttempts', () => ({
  recomputeQuizAttemptScores: recompute,
}));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('@/hooks/useSyncedQuizGroups', () => ({
  callJoinSyncedQuizGroup: vi.fn(),
  callLeaveSyncedQuizGroup: vi.fn(),
  createSyncedQuizGroup: vi.fn(),
  isSyncedQuizGroupParticipant: vi.fn(),
  pullSyncedQuizContent: pull,
}));
vi.mock('firebase/firestore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('firebase/firestore')>();
  const DELETE = { op: 'delete' };
  const ref = (base: unknown, ...segments: string[]) => {
    const path = [
      ...(typeof base === 'object' && base && 'path' in base
        ? [(base as { path: string }).path]
        : []),
      ...segments,
    ].join('/');
    return { path, id: path.split('/').pop() };
  };
  const resolve = (old: unknown, value: unknown) => {
    const op = (value as { op?: string; items?: unknown[] } | null)?.op;
    return op === 'union'
      ? [
          ...new Map(
            [
              ...(Array.isArray(old) ? (old as unknown[]) : []),
              ...(value as { items: unknown[] }).items,
            ].map((item) => [JSON.stringify(item), item])
          ).values(),
        ]
      : value;
  };
  const put = (target: Doc, [key, ...rest]: string[], value: unknown) => {
    if (rest.length > 0) {
      const child = { ...(target[key] as Doc | undefined) };
      target[key] = child;
      put(child, rest, value);
    } else if (value === DELETE) delete target[key];
    else target[key] = resolve(target[key], value);
  };
  const merge = (target: Doc, value: Doc): Doc => {
    const out = { ...target };
    for (const [k, v] of Object.entries(value)) {
      const plain =
        typeof v === 'object' &&
        v !== null &&
        !Array.isArray(v) &&
        !('op' in v);
      if (plain) out[k] = merge((out[k] as Doc | undefined) ?? {}, v as Doc);
      else put(out, [k], v);
    }
    return out;
  };
  const snap = (path: string) => ({
    id: path.split('/').pop(),
    ref: ref({ path }),
    exists: () => store.has(path),
    data: () => store.get(path),
  });
  const writer = () => {
    const ops: Array<() => void> = [];
    const touched: string[] = [];
    return {
      update: (r: { path: string }, ...args: unknown[]) => {
        touched.push(r.path);
        ops.push(() => {
          if (!store.has(r.path)) throw new Error(`NOT_FOUND: ${r.path}`);
          const next = { ...store.get(r.path) };
          const pairs =
            args.length === 1
              ? Object.entries(args[0] as Doc)
              : args.flatMap((f, i) =>
                  i % 2 === 0 ? [[f, args[i + 1]] as const] : []
                );
          for (const [f, v] of pairs)
            put(
              next,
              f instanceof FakeFieldPath ? f.segments : String(f).split('.'),
              v
            );
          store.set(r.path, next);
        });
      },
      set: (r: { path: string }, data: Doc, opts?: { merge?: boolean }) => {
        touched.push(r.path);
        ops.push(() =>
          store.set(
            r.path,
            merge(opts?.merge ? (store.get(r.path) ?? {}) : {}, data)
          )
        );
      },
      delete: (r: { path: string }) => {
        ops.push(() => store.delete(r.path));
      },
      commit: () => {
        for (const path of touched)
          if (failOnce.delete(path))
            return Promise.reject(new Error('offline'));
        for (const op of ops) op();
        return Promise.resolve();
      },
    };
  };
  return {
    ...actual,
    doc: ref,
    collection: ref,
    FieldPath: FakeFieldPath,
    deleteField: () => DELETE,
    arrayUnion: (...items: unknown[]) => ({ op: 'union', items }),
    where: (field: string, _op: string, value: unknown) => ({ field, value }),
    orderBy: () => ({}),
    query: (c: object, ...filters: unknown[]) => ({ ...c, filters }),
    onSnapshot: () => () => undefined,
    getDoc: (r: { path: string }) => Promise.resolve(snap(r.path)),
    getDocs: (c: {
      path: string;
      filters?: Array<{ field: string; value: unknown }>;
    }) =>
      Promise.resolve({
        docs: [...store.keys()]
          .filter(
            (p) =>
              p.startsWith(`${c.path}/`) &&
              !p.slice(c.path.length + 1).includes('/')
          )
          .map(snap)
          .filter((d) =>
            (c.filters ?? []).every((f) => d.data()?.[f.field] === f.value)
          ),
      }),
    writeBatch: writer,
    runTransaction: async (_db: unknown, fn: (tx: unknown) => unknown) => {
      const w = writer();
      const out = await fn({
        get: (r: { path: string }) => Promise.resolve(snap(r.path)),
        ...w,
      });
      await w.commit();
      return out;
    },
  };
});

import { useQuizAssignments } from '@/hooks/useQuizAssignments';
import { refreshAssignmentRubric } from '@/hooks/quizRubricRefresh';
import {
  assignedPoints,
  planSyncedPoints,
  scaleGradeToSyncedPoints,
} from '@/hooks/quizAssignments/syncPoints';
import {
  keyFixOptionsFor,
  loadAssignmentAnswerKeyQuiz,
} from '@/utils/quizAssignBankDraw';

const ASSIGNMENT = 'users/t1/quiz_assignments/a1';
const SESSION = 'quiz_sessions/a1';

const essay = (points: number): QuizQuestion => ({
  id: 'w1',
  type: 'free-response',
  text: 'Explain.',
  timeLimit: 0,
  correctAnswer: '',
  incorrectAnswers: [],
  points,
});
const pick: QuizQuestion = {
  id: 'm1',
  type: 'MC',
  text: 'Pick',
  timeLimit: 0,
  correctAnswer: 'a',
  incorrectAnswers: ['b'],
};

const version = (v: number, points: number) =>
  pull.mockResolvedValue({
    title: 'Essay',
    questions: [essay(points), pick],
    version: v,
  });

const grade = (over: Partial<WrittenAnswerGrade> = {}): WrittenAnswerGrade => ({
  pointsAwarded: 3,
  pointsMax: 4,
  gradedBy: 't1',
  gradedAt: 1,
  ...over,
});

const respond = (id: string, w1: WrittenAnswerGrade, extra: Doc = {}) =>
  store.set(`${SESSION}/responses/${id}`, {
    studentUid: id,
    status: 'completed',
    preSyncVersion: 0,
    answers: [
      { questionId: 'w1', answer: 'Because', answeredAt: 1 },
      { questionId: 'm1', answer: 'a', answeredAt: 1 },
    ],
    grading: { w1 },
    ...extra,
  });

const responseOf = (id: string) =>
  store.get(`${SESSION}/responses/${id}`) as {
    grading: Record<string, WrittenAnswerGrade>;
    score?: number;
    scorePoints?: { earned: number; possible: number };
  };
const gradeOf = (id: string) => responseOf(id).grading.w1;
const assignment = () =>
  store.get(ASSIGNMENT) as {
    sync: { syncedVersion: number };
    pendingSyncVersion?: number;
    pendingSyncFrom?: unknown[];
    syncedPoints?: Record<string, { from: number[]; to: number }>;
  };

const sync = async () => {
  const { result } = renderHook(() => useQuizAssignments('t1'));
  await act(async () => {
    await result.current.syncAssignmentToLatest('a1');
  });
};

beforeEach(() => {
  store.clear();
  failOnce.clear();
  recompute.mockReset().mockResolvedValue(undefined);
  store.set(ASSIGNMENT, {
    id: 'a1',
    quizId: 'quiz1',
    teacherUid: 't1',
    status: 'active',
    sessionMode: 'student',
    sessionOptions: {},
    sync: { groupId: 'g1', syncedVersion: 1 },
  });
  store.set(SESSION, {
    teacherUid: 't1',
    assignmentId: 'a1',
    sessionMode: 'student',
    publicQuestions: [
      { id: 'w1', type: 'free-response', text: 'Explain.', points: 4 },
      { id: 'm1', type: 'MC', text: 'Pick', choices: ['a', 'b'] },
    ],
  });
  version(2, 10);
});

describe('syncing a quiz whose question points changed', () => {
  it('scales a typed grade and keeps its exact source', async () => {
    respond('s1', grade());
    await sync();
    expect(gradeOf('s1')).toEqual(
      grade({
        pointsAwarded: 7.5,
        pointsMax: 10,
        scaledFrom: { points: 3, max: 4 },
      })
    );
    expect(assignment().sync.syncedVersion).toBe(2);
    expect(assignment().pendingSyncVersion).toBeUndefined();
    expect(assignment().syncedPoints).toEqual({
      w1: { from: [4, 10], to: 10 },
      m1: { from: [1], to: 1 },
    });
  });

  it('scales a paper grade and its paper score together', async () => {
    const paperScore = {
      scanId: 'x',
      score: 3,
      max: 4,
      bubbled: { points: 3, max: 4 },
    };
    respond('s1', grade({ paperScore }));
    await sync();
    expect(gradeOf('s1')).toMatchObject({
      pointsAwarded: 7.5,
      pointsMax: 10,
      scaledFrom: { points: 3, max: 4 },
      paperScore: { ...paperScore, score: 7.5, max: 10 },
    });
  });

  it("scales a teacher's own score apart from the paper score beside it", async () => {
    respond(
      's1',
      grade({
        pointsAwarded: 2,
        paperScore: {
          scanId: 'x',
          score: 3,
          max: 4,
          bubbled: { points: 3, max: 4 },
        },
      })
    );
    await sync();
    expect(gradeOf('s1')).toMatchObject({
      pointsAwarded: 5,
      scaledFrom: { points: 2, max: 4 },
      paperScore: { score: 7.5, max: 10 },
    });
  });

  it('scales the added-note slot of a question too', async () => {
    respond('s1', grade(), {
      grading: { w1: grade(), 'w1::addendum': grade({ pointsAwarded: 1 }) },
    });
    await sync();
    expect(responseOf('s1').grading['w1::addendum']).toMatchObject({
      pointsAwarded: 2.5,
      pointsMax: 10,
    });
  });

  it('leaves excused grades and grades with no recorded maximum alone', async () => {
    const excused = grade({ excused: true });
    const unknown = { pointsAwarded: 3, gradedBy: 't1', gradedAt: 1 };
    const other = grade({ pointsMax: 6 });
    respond('s1', excused);
    respond('s2', unknown, { score: 80 });
    respond('s3', other);
    await sync();
    expect(gradeOf('s1')).toEqual(excused);
    expect(gradeOf('s2')).toEqual(unknown);
    expect(responseOf('s2').score).toBe(80);
    expect(gradeOf('s3')).toEqual(other);
  });

  it('updates a published result and its grade doc', async () => {
    store.set(SESSION, {
      ...store.get(SESSION),
      scoreVisibility: 'score-and-responses',
    });
    respond('s1', grade(), {
      score: 80,
      scorePoints: { earned: 4, possible: 5, attempt: 1 },
      completedAttempts: 1,
    });
    await sync();
    expect(responseOf('s1')).toMatchObject({
      score: 77,
      scorePoints: { earned: 8.5, possible: 11, attempt: 1 },
    });
    expect(store.get(`${SESSION}/grades/s1`)).toMatchObject({
      score: 77,
      scorePoints: { earned: 8.5, possible: 11 },
      grading: { w1: { pointsAwarded: 7.5, pointsMax: 10 } },
    });
  });

  const published = (earned: number, possible: number) => ({
    score: Math.round((earned / possible) * 100),
    scorePoints: { earned, possible, attempt: 1 },
    completedAttempts: 1,
  });
  const totalOf = (id: string) => {
    const { score, scorePoints } = responseOf(id);
    return [scorePoints?.earned, scorePoints?.possible, score];
  };
  const m1 = { questionId: 'm1', answer: 'a', answeredAt: 1 };

  it('puts every published classmate on the new total', async () => {
    respond('graded', grade(), published(4, 5));
    const excused = grade({ pointsAwarded: 0, excused: true });
    respond('excused', excused, published(1, 5));
    store.set(`${SESSION}/responses/blank`, {
      studentUid: 'blank',
      status: 'completed',
      answers: [m1],
      ...published(1, 5),
    });
    respond('unpublished', grade({ excused: true }));
    await sync();
    expect(totalOf('graded')).toEqual([8.5, 11, 77]);
    expect(totalOf('blank')).toEqual([1, 11, 9]);
    expect(totalOf('excused')).toEqual([1, 11, 9]);
    expect(gradeOf('excused')).toEqual(excused);
    expect(responseOf('unpublished').score).toBeUndefined();
    expect(store.get(`${SESSION}/grades/blank`)).toMatchObject({ score: 9 });
  });

  const assignedOutOf = (m1Points: number) =>
    store.set(ASSIGNMENT, {
      ...store.get(ASSIGNMENT),
      ...assignedPoints([essay(4), { ...pick, points: m1Points }]),
    });

  it('does not take an auto-graded question for changed when its old points are unknown', async () => {
    respond('s1', grade(), published(9, 10));
    autoGraded(2, 6);
    await sync();
    expect(totalOf('s1')).toEqual([9, 10, 90]);
    expect(assignment().syncedPoints?.m1).toEqual({ from: [6], to: 6 });
    autoGraded(3, 2);
    await sync();
    expect(totalOf('s1')).toEqual([5, 6, 83]);
  });

  const autoGraded = (v: number, points: number, text = 'Pick') =>
    pull.mockResolvedValue({
      title: 'Essay',
      questions: [essay(4), { ...pick, points, text }],
      version: v,
    });

  it('updates published scores when only an auto-graded question moved', async () => {
    respond('s1', grade(), published(4, 5));
    assignedOutOf(1);
    autoGraded(2, 6);
    await sync();
    expect(totalOf('s1')).toEqual([9, 10, 90]);
    expect(gradeOf('s1')).toEqual(grade());
  });

  it('leaves published scores alone on a later sync that moves no points', async () => {
    assignedOutOf(1);
    autoGraded(2, 6);
    await sync();
    respond('s1', grade(), published(1, 5));
    autoGraded(3, 6, 'Pick one');
    await sync();
    expect(totalOf('s1')).toEqual([1, 5, 20]);
    expect(assignment().sync.syncedVersion).toBe(3);
  });

  it('finishes published scores on a retry', async () => {
    respond('s1', grade(), { ...published(4, 5), preSyncVersion: 1 });
    assignedOutOf(1);
    autoGraded(2, 6);
    failOnce.add(`${SESSION}/responses/s1`);
    await expect(sync()).rejects.toThrow('offline');
    expect(totalOf('s1')).toEqual([4, 5, 80]);
    await sync();
    expect(totalOf('s1')).toEqual([9, 10, 90]);
  });

  it('keeps a published score that mixes a scaled grade and one with no maximum', async () => {
    const second = { ...essay(10), id: 'w2' };
    pull.mockResolvedValue({
      title: 'Essay',
      questions: [essay(10), second, pick],
      version: 2,
    });
    store.set(SESSION, {
      ...store.get(SESSION),
      scoreVisibility: 'score-and-responses',
      publicQuestions: [
        { id: 'w1', type: 'free-response', points: 4 },
        { id: 'w2', type: 'free-response', points: 4 },
        { id: 'm1', type: 'MC' },
      ],
    });
    const unknown = { pointsAwarded: 4, gradedBy: 't1', gradedAt: 1 };
    respond('s1', grade(), {
      answers: [
        { questionId: 'w1', answer: 'x', answeredAt: 1 },
        { questionId: 'w2', answer: 'y', answeredAt: 1 },
        m1,
      ],
      grading: { w1: grade({ pointsAwarded: 4 }), w2: unknown },
      ...published(9, 9),
    });
    await sync();
    expect(totalOf('s1')).toEqual([9, 9, 100]);
    expect(responseOf('s1').grading).toMatchObject({
      w1: { pointsAwarded: 10, pointsMax: 10 },
      w2: unknown,
    });
    expect(store.get(`${SESSION}/grades/s1`)).toMatchObject({
      score: 100,
      scorePoints: { earned: 9, possible: 9 },
      grading: { w1: { pointsAwarded: 10 } },
    });
  });

  it('still updates a published score beside a comment that scores nothing', async () => {
    respond('s1', grade(), {
      ...published(4, 5),
      grading: {
        w1: grade(),
        m1: {
          pointsAwarded: 0,
          overallComment: 'Nice',
          gradedBy: 't1',
          gradedAt: 1,
        },
      },
    });
    assignedOutOf(1);
    pull.mockResolvedValue({
      title: 'Essay',
      questions: [essay(10), { ...pick, points: 2 }],
      version: 2,
    });
    await sync();
    expect(totalOf('s1')).toEqual([9.5, 12, 79]);
  });

  describe('only the points may move a published score', () => {
    const extra: QuizQuestion = { ...pick, id: 'm2', text: 'New', points: 5 };
    const syncTo = async (v: number, questions: QuizQuestion[]) => {
      pull.mockResolvedValue({ title: 'Essay', questions, version: v });
      await sync();
    };
    const w1Only = { questionId: 'w1', answer: 'Because', answeredAt: 1 };

    it('leaves out a question added in the same sync', async () => {
      respond('s1', grade(), published(4, 5));
      await syncTo(2, [extra, essay(10), pick]);
      expect(totalOf('s1')).toEqual([8.5, 11, 77]);
      expect(assignment().syncedPoints).toMatchObject({
        m2: { from: [5], to: 5, added: true },
      });
    });

    it('leaves out a question added by an earlier sync, before or after a response to it', async () => {
      respond('before', grade(), published(4, 5));
      await syncTo(2, [essay(4), pick, extra]);
      respond('after', grade(), {
        ...published(4, 5),
        answers: [w1Only, m1, { questionId: 'm2', answer: 'a', answeredAt: 1 }],
      });
      await syncTo(3, [essay(10), pick, extra]);
      expect(totalOf('before')).toEqual([8.5, 11, 77]);
      expect(totalOf('after')).toEqual([8.5, 11, 77]);
    });

    it('keeps published scores when a question was removed, now or earlier', async () => {
      respond('s1', grade(), published(4, 5));
      await syncTo(2, [essay(10)]);
      expect(totalOf('s1')).toEqual([4, 5, 80]);
      expect(gradeOf('s1')).toMatchObject({ pointsAwarded: 7.5 });
      await syncTo(3, [essay(8)]);
      expect(totalOf('s1')).toEqual([4, 5, 80]);
      expect(gradeOf('s1')).toMatchObject({ pointsAwarded: 6 });
    });

    it('moves the same score when questions are reordered', async () => {
      respond('s1', grade(), published(4, 5));
      await syncTo(2, [pick, essay(10)]);
      expect(totalOf('s1')).toEqual([8.5, 11, 77]);
    });

    it('keeps a published score an answer key change would also move', async () => {
      respond('right', grade(), published(4, 5));
      await syncTo(2, [
        essay(10),
        { ...pick, correctAnswer: 'b', incorrectAnswers: ['a'] },
      ]);
      expect(totalOf('right')).toEqual([4, 5, 80]);
    });

    it('counts only the chosen questions of an answer 1 of 2 section', async () => {
      store.set(SESSION, {
        ...store.get(SESSION),
        publicQuestions: [
          { id: 'w1', type: 'free-response', points: 4 },
          { id: 'w2', type: 'free-response', points: 4 },
          { id: 'm1', type: 'MC' },
        ],
        sections: [
          {
            id: 's',
            title: 'Pick one',
            questionIds: ['w1', 'w2'],
            chooseCount: 1,
          },
        ],
      });
      respond('s1', grade(), published(4, 5));
      await syncTo(2, [essay(10), { ...essay(10), id: 'w2' }, pick]);
      expect(totalOf('s1')).toEqual([8.5, 11, 77]);
    });

    it('moves a score held without its points', async () => {
      respond('s1', grade(), { score: 80, completedAttempts: 1 });
      await sync();
      expect(responseOf('s1').score).toBe(77);
    });

    it('does not reveal anything new with the score', async () => {
      store.set(SESSION, {
        ...store.get(SESSION),
        scoreVisibility: 'score-responses-and-answers',
      });
      respond('s1', grade(), {
        ...published(4, 5),
        revealedAnswers: { m1: 'a' },
      });
      await syncTo(2, [essay(10), pick, extra]);
      expect(totalOf('s1')).toEqual([8.5, 11, 77]);
      expect(responseOf('s1')).toMatchObject({ revealedAnswers: { m1: 'a' } });
    });

    const fib: QuizQuestion = { ...pick, type: 'FIB', incorrectAnswers: [] };
    const override = {
      pointsAwarded: 1,
      override: true,
      gradedBy: 't1',
      gradedAt: 1,
    };

    it.each([
      ['a recorded maximum', { ...override, pointsMax: 1 }],
      ['no recorded maximum', override],
    ])(
      'keeps a score with a full-credit override whose old points are unknown, %s',
      async (_name, m1Grade) => {
        respond('s1', grade(), {
          ...published(4, 5),
          grading: { w1: grade(), m1: m1Grade },
        });
        await syncTo(2, [essay(10), { ...fib, points: 6 }]);
        expect(totalOf('s1')).toEqual([4, 5, 80]);
        expect(responseOf('s1').grading).toMatchObject({
          w1: { pointsAwarded: 7.5 },
          m1: m1Grade,
        });
      }
    );

    it('still moves a score with no recorded maximum on a question that kept its points', async () => {
      respond('s1', grade(), {
        ...published(4, 5),
        grading: { w1: grade(), m1: override },
      });
      await syncTo(2, [essay(10), fib]);
      expect(totalOf('s1')).toEqual([8.5, 11, 77]);
    });

    it.each([
      ['added', [pick, extra]],
      ['removed', []],
    ])(
      'scales earlier attempts but not their scores once a question was %s',
      async (_name, rest) => {
        respond('s1', grade(), { completedAttempts: 2 });
        store.set(`${SESSION}/responses/s1/attempts/1`, {
          n: 1,
          closed: true,
          score: 80,
          grading: { w1: grade() },
        });
        const kept = () => store.get(`${SESSION}/responses/s1/attempts/1`);
        await syncTo(2, [essay(10), ...rest]);
        expect(kept()).toMatchObject({
          score: 80,
          grading: { w1: { pointsAwarded: 7.5, pointsMax: 10 } },
        });
        await syncTo(3, [essay(8), ...rest]);
        expect(kept()).toMatchObject({
          score: 80,
          grading: { w1: { pointsAwarded: 6, pointsMax: 8 } },
        });
        expect(recompute).not.toHaveBeenCalled();
      }
    );

    it('does not call work done after the new questions arrived pre-sync on a retry', async () => {
      respond('before', grade(), published(4, 5));
      const tagOf = (id: string) =>
        (responseOf(id) as { preSyncVersion?: number }).preSyncVersion;
      respond('offline', grade(), { ...published(4, 5), preSyncVersion: 1 });
      failOnce.add(`${SESSION}/responses/offline`);
      await expect(sync()).rejects.toThrow('offline');
      respond('after', grade());
      await sync();
      expect([tagOf('before'), tagOf('after')]).toEqual([1, 0]);
      version(3, 5);
      await sync();
      expect([tagOf('before'), tagOf('after')]).toEqual([1, 2]);
      expect(assignment()).not.toHaveProperty('pendingSyncTagged');
    });

    it('finishes a second sync of another question that failed partway', async () => {
      assignedOutOf(1);
      respond('s1', grade(), published(4, 5));
      await sync();
      expect(totalOf('s1')).toEqual([8.5, 11, 77]);
      failOnce.add(`${SESSION}/responses/s1`);
      const second = [essay(10), { ...pick, points: 6 }];
      await expect(syncTo(3, second)).rejects.toThrow('offline');
      expect(totalOf('s1')).toEqual([8.5, 11, 77]);
      expect(assignment().pendingSyncFrom).toEqual([{ w1: 10, m1: 1 }]);
      await sync();
      expect(totalOf('s1')).toEqual([13.5, 16, 84]);
      expect(assignment().sync.syncedVersion).toBe(3);
      expect(assignment().pendingSyncFrom).toBeUndefined();
      expect(assignment().pendingSyncVersion).toBeUndefined();
    });

    it('remembers a removed question on a retry and on later syncs', async () => {
      respond('s1', grade(), { ...published(4, 5), completedAttempts: 2 });
      const copy = { n: 1, closed: true, grading: { w1: grade() } };
      store.set(`${SESSION}/responses/s1/attempts/1`, copy);
      failOnce.add(`${SESSION}/responses/s1`);
      await expect(syncTo(2, [essay(10)])).rejects.toThrow('offline');
      await sync();
      await syncTo(3, [essay(8)]);
      expect(totalOf('s1')).toEqual([4, 5, 80]);
      expect(gradeOf('s1')).toMatchObject({ pointsAwarded: 6 });
      expect(recompute).not.toHaveBeenCalled();
      expect(store.get(`${SESSION}/responses/s1/attempts/1`)).toMatchObject({
        grading: { w1: { pointsAwarded: 6, pointsMax: 8 } },
      });
    });

    it('moves no published score twice when the points change again before a retry', async () => {
      respond('s1', grade(), published(4, 5));
      respond('s2', grade(), { ...published(4, 5), preSyncVersion: 1 });
      failOnce.add(`${SESSION}/responses/s2`);
      await expect(sync()).rejects.toThrow('offline');
      version(3, 5);
      await sync();
      expect(totalOf('s1')).toEqual([4.75, 6, 79]);
      expect(totalOf('s2')).toEqual([4.75, 6, 79]);
    });
  });

  describe('earlier attempt scores', () => {
    const attempt = (student: string, w1: unknown) =>
      store.set(`${SESSION}/responses/${student}/attempts/1`, {
        n: 1,
        closed: true,
        grading: { w1 },
      });
    const unknown = { pointsAwarded: 3, gradedBy: 't1', gradedAt: 1 };

    it('asks the server to rescore them for the changed questions', async () => {
      respond('s1', grade(), { completedAttempts: 2 });
      attempt('s1', grade());
      await sync();
      expect(recompute).toHaveBeenCalledWith('a1', ['w1']);
      version(3, 10);
      await sync();
      expect(recompute).toHaveBeenCalledTimes(1);
    });

    it('does not when a grade has no recorded maximum', async () => {
      respond('s1', grade(), { completedAttempts: 2 });
      store.set(`${SESSION}/responses/s1/attempts/1`, {
        n: 1,
        closed: true,
        grading: { w1: unknown, 'w1::addendum': grade() },
      });
      await sync();
      expect(recompute).not.toHaveBeenCalled();
      expect(store.get(`${SESSION}/responses/s1/attempts/1`)).toMatchObject({
        grading: { w1: unknown, 'w1::addendum': grade() },
      });
    });

    it('does not when an override may sit on points no one recorded', async () => {
      respond('s1', grade(), {
        completedAttempts: 2,
        grading: {
          w1: grade(),
          m1: { pointsAwarded: 1, override: true, gradedBy: 't', gradedAt: 1 },
        },
      });
      attempt('s1', grade());
      await sync();
      expect(recompute).not.toHaveBeenCalled();
      version(3, 8);
      await sync();
      expect(recompute).toHaveBeenCalledWith('a1', ['w1']);
    });

    it("does not when a classmate's grade has no recorded maximum", async () => {
      respond('s1', grade(), { completedAttempts: 2 });
      attempt('s1', grade());
      respond('s2', unknown);
      await sync();
      expect(recompute).not.toHaveBeenCalled();
    });

    it('finishes the sync when the server cannot rescore one', async () => {
      respond('s1', grade(), { completedAttempts: 2 });
      recompute.mockRejectedValue(new Error('no key'));
      await sync();
      expect(assignment().sync.syncedVersion).toBe(2);
    });
  });

  it('scales closed earlier attempts only', async () => {
    respond('s1', grade(), { completedAttempts: 3 });
    const copy = (n: number, closed: boolean) =>
      store.set(`${SESSION}/responses/s1/attempts/${n}`, {
        n,
        closed,
        grading: { w1: grade({ pointsAwarded: 1 }) },
      });
    copy(1, true);
    copy(2, false);
    await sync();
    const attempt = (n: number) =>
      (
        store.get(`${SESSION}/responses/s1/attempts/${n}`) as {
          grading: Record<string, WrittenAnswerGrade>;
        }
      ).grading.w1.pointsAwarded;
    expect(attempt(1)).toBe(2.5);
    expect(attempt(2)).toBe(1);
  });

  it('finishes on a retry without scaling twice', async () => {
    respond('s1', grade());
    respond('s2', grade({ pointsAwarded: 1 }));
    failOnce.add(`${SESSION}/responses/s2`);
    store.set(`${SESSION}/responses/s2`, {
      ...store.get(`${SESSION}/responses/s2`),
      preSyncVersion: 1,
    });
    await expect(sync()).rejects.toThrow('offline');
    expect(gradeOf('s1').pointsAwarded).toBe(7.5);
    expect(gradeOf('s2').pointsAwarded).toBe(1);
    expect(assignment().sync.syncedVersion).toBe(1);

    await sync();
    expect(gradeOf('s1').pointsAwarded).toBe(7.5);
    expect(gradeOf('s2').pointsAwarded).toBe(2.5);
    expect(assignment().sync.syncedVersion).toBe(2);
  });

  it('scales every grade when the quiz changes again before the retry', async () => {
    respond('s1', grade());
    respond('s2', grade(), { preSyncVersion: 1 });
    failOnce.add(`${SESSION}/responses/s2`);
    await expect(sync()).rejects.toThrow('offline');
    version(3, 5);
    await sync();
    for (const id of ['s1', 's2'])
      expect(gradeOf(id)).toMatchObject({ pointsAwarded: 3.75, pointsMax: 5 });
  });

  it('returns the exact score when the points go back', async () => {
    respond('s1', grade({ pointsAwarded: 1, pointsMax: 3 }));
    store.set(SESSION, {
      ...store.get(SESSION),
      publicQuestions: [{ id: 'w1', type: 'free-response', points: 3 }],
    });
    await sync();
    version(3, 3);
    await sync();
    expect(gradeOf('s1')).toEqual(grade({ pointsAwarded: 1, pointsMax: 3 }));
  });

  it('picks up a grade saved on the old points at the next sync', async () => {
    await sync();
    respond('s1', grade());
    version(3, 10);
    await sync();
    expect(gradeOf('s1').pointsAwarded).toBe(7.5);
  });

  it('gives the same grades when two tabs sync at once', async () => {
    respond('s1', grade());
    const { result } = renderHook(() => useQuizAssignments('t1'));
    await act(async () => {
      await Promise.all([
        result.current.syncAssignmentToLatest('a1'),
        result.current.syncAssignmentToLatest('a1'),
      ]);
    });
    expect(gradeOf('s1').pointsAwarded).toBe(7.5);
    expect(assignment().sync.syncedVersion).toBe(2);
  });

  it('only records the points when none changed', async () => {
    respond('s1', grade());
    version(2, 4);
    await sync();
    expect(gradeOf('s1')).toEqual(grade());
    expect(assignment().syncedPoints).toEqual({
      w1: { from: [4], to: 4 },
      m1: { from: [1], to: 1 },
    });
    expect(assignment().pendingSyncVersion).toBeUndefined();
    expect(assignment().sync.syncedVersion).toBe(2);
  });
});

describe('planSyncedPoints', () => {
  const type = 'free-response' as const;

  it('treats a written question served without points as worth one', () => {
    expect(
      planSyncedPoints(
        new Map([['q', { type }]]),
        [
          { id: 'q', type },
          { id: 'new', type, points: 5 },
        ],
        undefined
      ).moved
    ).toBe(false);
  });

  it('remembers the last real points through a spell at zero', () => {
    const atZero = planSyncedPoints(
      new Map([['q', { type, points: 4 }]]),
      [{ id: 'q', type, points: 0 }],
      undefined
    ).points;
    expect(atZero.q.to).toBe(0);
    expect(scaleGradeToSyncedPoints(grade(), atZero.q)).toBeNull();
    const back = planSyncedPoints(
      new Map([['q', { type }]]),
      [{ id: 'q', type, points: 8 }],
      atZero
    ).points;
    expect(scaleGradeToSyncedPoints(grade(), back.q)).toMatchObject({
      pointsAwarded: 6,
      pointsMax: 8,
    });
  });
});

describe('the quiz a synced assignment is graded with', () => {
  const quizOf = (q: QuizQuestion): QuizData => ({
    id: 'quiz1',
    title: 'Essay',
    createdAt: 0,
    updatedAt: 0,
    questions: [q],
  });
  const load = (
    library: QuizQuestion,
    frozen?: QuizQuestion,
    syncedPoints = { w1: { from: [4, 10], to: 10 } }
  ) =>
    loadAssignmentAnswerKeyQuiz(
      'lib',
      frozen ? 'frozen' : undefined,
      {
        loadQuizData: (id) =>
          Promise.resolve(quizOf(id === 'frozen' && frozen ? frozen : library)),
        loadBankContentsForQuiz: () => Promise.resolve(new Map()),
      },
      keyFixOptionsFor({
        syncedPoints,
        ...(frozen ? { frozenDriveFileId: 'frozen' } : {}),
      })
    );

  it('uses the synced points while the library copy is behind', async () => {
    expect((await load(essay(4))).questions[0].points).toBe(10);
    expect((await load(essay(4), essay(4))).questions[0].points).toBe(10);
  });

  it('uses the synced points for a question reworded since it was assigned', async () => {
    const reworded = { ...essay(10), text: 'Explain why.' };
    expect((await load(reworded, essay(4))).questions[0].points).toBe(10);
  });

  it('keeps newer library points', async () => {
    expect((await load(essay(12), essay(4))).questions[0].points).toBe(12);
  });

  it('makes an old rubric total the synced points', async () => {
    const rubric = {
      id: 'r1',
      title: '',
      createdAt: 0,
      updatedAt: 0,
      criteria: [
        { id: 'c', name: '', levels: [{ id: 'l', label: '', points: 4 }] },
      ],
    };
    const shown = await load({ ...essay(4), rubricSnapshot: rubric });
    expect(shown.questions[0].rubricSnapshot?.totalPoints).toBe(10);
  });

  it('forgets the synced points once a rubric edit sets new ones', async () => {
    const rubric = (points: number) => ({
      id: 'r1',
      title: '',
      createdAt: 0,
      updatedAt: 0,
      criteria: [
        { id: 'c', name: '', levels: [{ id: 'l', label: '', points }] },
      ],
    });
    store.set(ASSIGNMENT, {
      ...store.get(ASSIGNMENT),
      syncedPoints: { w1: { from: [4, 10], to: 10 } },
    });
    store.set(SESSION, {
      ...store.get(SESSION),
      publicQuestions: [
        {
          id: 'w1',
          type: 'free-response',
          points: 10,
          rubricSnapshot: rubric(10),
        },
      ],
    });
    await refreshAssignmentRubric({ sessionId: 'a1', rubric: rubric(4) });
    expect(assignment().syncedPoints).toEqual({});
  });
});
