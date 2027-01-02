import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type {
  QuizAssignment,
  QuizData,
  QuizMetadata,
  QuizQuestion,
  QuizResponse,
  WrittenAnswerGrade,
} from '@/types';

type Doc = Record<string, unknown>;

const { store, failOnce, FakeFieldPath, pull } = vi.hoisted(() => ({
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
  const DELETE = actual.deleteField();
  const ref = (base: unknown, ...segments: string[]) => {
    const path = [
      ...(typeof base === 'object' && base && 'path' in base
        ? [(base as { path: string }).path]
        : []),
      ...segments,
    ].join('/');
    return { path, id: path.split('/').pop() };
  };
  const put = (target: Doc, [key, ...rest]: string[], value: unknown) => {
    if (rest.length > 0) {
      const child = { ...(target[key] as Doc | undefined) };
      target[key] = child;
      put(child, rest, value);
    } else if (value === DELETE) delete target[key];
    else target[key] = value;
  };
  const merge = (target: Doc, value: Doc): Doc => {
    const out = { ...target };
    for (const [k, v] of Object.entries(value)) {
      const plain =
        typeof v === 'object' &&
        v !== null &&
        !Array.isArray(v) &&
        !('op' in v) &&
        !('isEqual' in v);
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
    setDoc: vi.fn((r: { path: string }, data: Doc) => {
      store.set(r.path, data);
      return Promise.resolve();
    }),
    updateDoc: async (r: { path: string }, data: Doc) => {
      const w = writer();
      w.update(r, data);
      await w.commit();
    },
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

import { createElement, type ReactNode } from 'react';
import { setDoc } from 'firebase/firestore';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import { useQuizAssignments } from '@/hooks/useQuizAssignments';
import { useQuizSyncActions } from '@/hooks/useQuizSyncActions';
import { useQuizPublishedSync } from '@/components/widgets/QuizWidget/controller/useQuizPublishedSync';
import { refreshAssignmentRubric } from '@/hooks/quizRubricRefresh';
import {
  assignmentFrozenFileId,
  keyFixOptionsFor,
  loadAssignmentAnswerKeyQuiz,
} from '@/utils/quizAssignBankDraw';

const ASSIGNMENT = 'users/t1/quiz_assignments/a1';
const SESSION = 'quiz_sessions/a1';
const KEY = `${ASSIGNMENT}/key/answers`;
const files = new Map<string, QuizData>();
const metas = [
  { id: 'quiz1', driveFileId: 'library', sync: { groupId: 'g1' } },
] as unknown as QuizMetadata[];

const essay = (points: number, extra: Partial<QuizQuestion> = {}) =>
  ({
    id: 'w1',
    type: 'free-response',
    text: 'Explain.',
    timeLimit: 0,
    correctAnswer: '',
    incorrectAnswers: [],
    points,
    ...extra,
  }) as QuizQuestion;
const pick = (points = 1, extra: Partial<QuizQuestion> = {}) =>
  ({
    id: 'm1',
    type: 'MC',
    text: 'Pick',
    timeLimit: 0,
    correctAnswer: 'a',
    incorrectAnswers: ['b'],
    points,
    ...extra,
  }) as QuizQuestion;

const saveFile = (id: string, questions: QuizQuestion[], updatedAt = 1) =>
  files.set(id, { id: 'quiz1', title: '', createdAt: 0, updatedAt, questions });
const group = (version: number, questions: QuizQuestion[]) =>
  pull.mockResolvedValue({ title: 'Essay', questions, version });

const grade = (over: Partial<WrittenAnswerGrade> = {}): WrittenAnswerGrade => ({
  pointsAwarded: 3,
  pointsMax: 4,
  gradedBy: 't1',
  gradedAt: 1,
  ...over,
});

const respond = (id: string, w1: WrittenAnswerGrade | null, extra: Doc = {}) =>
  store.set(`${SESSION}/responses/${id}`, {
    studentUid: id,
    status: 'completed',
    preSyncVersion: 0,
    completedAttempts: 1,
    answers: [
      ...(w1 ? [{ questionId: 'w1', answer: 'Because', answeredAt: 1 }] : []),
      { questionId: 'm1', answer: 'a', answeredAt: 1 },
    ],
    ...(w1 ? { grading: { w1 } } : {}),
    ...extra,
  });
const published = (earned: number, possible: number) => ({
  score: Math.round((earned / possible) * 100),
  scorePoints: { earned, possible, attempt: 1 },
});

const responseOf = (id: string) =>
  store.get(`${SESSION}/responses/${id}`) as unknown as QuizResponse;
const gradeOf = (id: string) => responseOf(id).grading?.w1;
const totalOf = (id: string) => {
  const { score, scorePoints } = responseOf(id);
  return [scorePoints?.earned, scorePoints?.possible, score];
};
const assignment = () =>
  store.get(ASSIGNMENT) as unknown as QuizAssignment & {
    sync: { syncedVersion: number };
  };

const loadKeyQuizFor = (a: QuizAssignment) =>
  loadAssignmentAnswerKeyQuiz(
    'library',
    assignmentFrozenFileId(a),
    {
      loadQuizData: (id) => {
        const file = files.get(id);
        return file ? Promise.resolve(file) : Promise.reject(new Error(id));
      },
      loadBankContentsForQuiz: () => Promise.resolve(new Map()),
    },
    keyFixOptionsFor(a)
  );

const addToast = vi.fn();
function useSyncing(opened: boolean) {
  const { refreshPublishedScores } = useQuizPublishedSync({
    user: { uid: 't1' } as never,
    config: (opened ? { activeAssignmentId: 'a1' } : {}) as never,
    quizzes: metas,
    assignments: [assignment()],
    editingQuiz: null,
    responses: [...store.entries()]
      .filter(([p]) => /^quiz_sessions\/a1\/responses\/[^/]+$/.test(p))
      .map(([p, data]) => ({
        ...data,
        _responseKey: p.split('/').pop(),
      })) as never,
    loadKeyQuizFor,
  });
  const { syncAssignmentToLatest } = useQuizAssignments('t1');
  return useQuizSyncActions({
    quizzes: metas,
    isDistrictCopy: () => false,
    addToast,
    showConfirm: vi.fn(),
    pullSyncedQuiz: vi.fn(),
    detachSyncedQuiz: vi.fn(),
    previewSyncRemovals: () =>
      Promise.resolve({ removed: [], responseCount: 0 }),
    syncAssignmentToLatest,
    refreshPublishedScores,
  });
}

const sync = async () => {
  addToast.mockClear();
  const { result, unmount } = renderHook(() => useSyncing(false));
  await act(() => result.current.onSyncAssignment(assignment()));
  unmount();
  return (addToast.mock.calls[0] as [string, string])[1];
};

beforeEach(() => {
  vi.useRealTimers();
  store.clear();
  failOnce.clear();
  files.clear();
  saveFile('library', [essay(4), pick()]);
  saveFile('frozen', [essay(4), pick()]);
  store.set(ASSIGNMENT, {
    id: 'a1',
    quizId: 'quiz1',
    teacherUid: 't1',
    status: 'active',
    sessionMode: 'student',
    sessionOptions: {},
    scoreVisibility: 'score-and-responses',
    frozenDriveFileId: 'frozen',
    sync: { groupId: 'g1', syncedVersion: 1 },
  });
  store.set(SESSION, {
    teacherUid: 't1',
    assignmentId: 'a1',
    sessionMode: 'student',
    scoreVisibility: 'score-and-responses',
    publicQuestions: [
      { id: 'w1', type: 'free-response', text: 'Explain.', points: 4 },
      { id: 'm1', type: 'MC', text: 'Pick', choices: ['a', 'b'] },
    ],
  });
  group(2, [essay(10), pick()]);
});

describe('grades when a sync changes points', () => {
  it('scales a typed grade, its added note and its grade doc', async () => {
    respond('s1', grade(), {
      grading: { w1: grade(), 'w1::addendum': grade({ pointsAwarded: 1 }) },
    });
    expect(await sync()).toBe('success');
    expect(gradeOf('s1')).toEqual(
      grade({
        pointsAwarded: 7.5,
        pointsMax: 10,
        scaledFrom: { points: 3, max: 4 },
      })
    );
    expect(responseOf('s1').grading?.['w1::addendum']).toMatchObject({
      pointsAwarded: 2.5,
      pointsMax: 10,
    });
    expect(store.get(`${SESSION}/grades/s1`)).toMatchObject({
      grading: { w1: { pointsAwarded: 7.5, pointsMax: 10 } },
    });
    expect(assignment().sync.syncedVersion).toBe(2);
    expect(assignment().syncedPoints).toMatchObject({
      version: 2,
      points: { w1: 10, m1: 1 },
    });
  });

  it.each([
    [3, 7.5],
    [2, 5],
  ])('scales a paper score beside a grade of %s', async (points, scaled) => {
    const paperScore = {
      scanId: 'x',
      score: 3,
      max: 4,
      bubbled: { points: 3, max: 4 },
    };
    respond('s1', grade({ pointsAwarded: points, paperScore }));
    await sync();
    expect(gradeOf('s1')).toMatchObject({
      pointsAwarded: scaled,
      paperScore: { ...paperScore, score: 7.5, max: 10 },
    });
  });

  it('leaves excused grades and grades with no recorded maximum alone', async () => {
    const excused = grade({ pointsAwarded: 0, excused: true });
    const unknown = { pointsAwarded: 3, gradedBy: 't1', gradedAt: 1 };
    respond('s1', excused);
    respond('s2', unknown);
    await sync();
    expect(gradeOf('s1')).toEqual(excused);
    expect(gradeOf('s2')).toEqual(unknown);
  });

  it('scales closed earlier attempts only', async () => {
    respond('s1', grade(), { completedAttempts: 3 });
    for (const n of [1, 2])
      store.set(`${SESSION}/responses/s1/attempts/${n}`, {
        n,
        closed: n === 1,
        score: 80,
        grading: { w1: grade() },
      });
    await sync();
    const copy = (n: number) =>
      store.get(`${SESSION}/responses/s1/attempts/${n}`);
    expect(copy(1)).toMatchObject({
      score: 80,
      grading: { w1: { pointsAwarded: 7.5, pointsMax: 10 } },
    });
    expect(copy(2)).toMatchObject({ grading: { w1: grade() } });
  });

  it('returns the exact score when the points go back', async () => {
    respond('s1', grade({ pointsAwarded: 1, pointsMax: 3 }));
    await sync();
    group(3, [essay(3), pick()]);
    await sync();
    expect(gradeOf('s1')).toEqual(grade({ pointsAwarded: 1, pointsMax: 3 }));
  });

  it('finishes on a retry without scaling twice or relabelling new work', async () => {
    respond('s1', grade(), published(4, 5));
    respond('s2', grade(), { ...published(4, 5), preSyncVersion: 1 });
    failOnce.add(`${SESSION}/responses/s2`);
    expect(await sync()).toBe('error');
    expect(assignment().sync.syncedVersion).toBe(1);
    respond('late', grade({ pointsAwarded: 5, pointsMax: 10 }));
    expect(await sync()).toBe('success');
    for (const id of ['s1', 's2']) {
      expect(gradeOf(id)?.pointsAwarded).toBe(7.5);
      expect(totalOf(id)).toEqual([8.5, 11, 77]);
    }
    expect(responseOf('late').preSyncVersion).toBe(0);
    expect(responseOf('s1').preSyncVersion).toBe(1);
    expect(assignment().sync.syncedVersion).toBe(2);
  });

  it('scales every grade when the quiz changes again before the retry', async () => {
    respond('s1', grade());
    respond('s2', grade(), { preSyncVersion: 1 });
    failOnce.add(`${SESSION}/responses/s2`);
    await sync();
    group(3, [essay(5), pick()]);
    await sync();
    for (const id of ['s1', 's2'])
      expect(gradeOf(id)).toMatchObject({ pointsAwarded: 3.75, pointsMax: 5 });
  });
});

describe('published scores after a sync', () => {
  const classOf = () => {
    respond('graded', grade(), published(4, 5));
    respond('blank', null, published(1, 5));
    respond('excused', grade({ pointsAwarded: 0, excused: true }), {
      ...published(1, 5),
    });
  };

  it('puts every classmate on the new total', async () => {
    classOf();
    await sync();
    expect(totalOf('graded')).toEqual([8.5, 11, 77]);
    expect(totalOf('blank')).toEqual([1, 11, 9]);
    expect(totalOf('excused')).toEqual([1, 11, 9]);
    expect(store.get(`${SESSION}/grades/blank`)).toMatchObject({ score: 9 });
  });

  it('follows an auto-graded question', async () => {
    classOf();
    group(2, [essay(4), pick(6)]);
    await sync();
    expect(totalOf('graded')).toEqual([9, 10, 90]);
    expect(totalOf('blank')).toEqual([6, 10, 60]);
  });

  it.each([
    ['added', [essay(10), pick(), pick(5, { id: 'm2', text: 'New' })]],
    ['removed', [essay(10)]],
    ['moved', [pick(), essay(10)]],
    ['reworded', [essay(10, { text: 'Explain why.' }), pick()]],
  ])(
    'counts the questions the class was given when one was %s',
    async (_name, questions) => {
      classOf();
      group(2, questions);
      await sync();
      expect(totalOf('graded')).toEqual([8.5, 11, 77]);
      expect(totalOf('blank')).toEqual([1, 11, 9]);
    }
  );

  it('keeps a score that counts a grade with no recorded maximum', async () => {
    respond(
      's1',
      { pointsAwarded: 4, gradedBy: 't1', gradedAt: 1 },
      {
        ...published(5, 5),
      }
    );
    await sync();
    expect(totalOf('s1')).toEqual([5, 5, 100]);
  });

  it('follows a corrected answer for a scanned grade whose question kept its points', async () => {
    respond(
      's1',
      { pointsAwarded: 4, gradedBy: 't1', gradedAt: 1 },
      published(5, 5)
    );
    group(2, [essay(4, { text: 'Explain it.' }), pick()]);
    saveFile('library', [
      essay(4),
      pick(1, { correctAnswer: 'b', incorrectAnswers: ['a'] }),
    ]);
    await sync();
    expect(totalOf('s1')).toEqual([4, 5, 80]);
  });

  it('keeps refreshing a hand-marked choice with no maximum after a wording change', async () => {
    respond('s1', grade(), {
      ...published(4, 5),
      grading: {
        w1: grade(),
        m1: { pointsAwarded: 1, override: true, gradedBy: 't1', gradedAt: 1 },
      },
    });
    group(2, [essay(4, { text: 'Explain it.' }), pick()]);
    await sync();
    expect(assignment().syncedPoints?.moved).toEqual([]);
    respond('s1', null, {
      ...responseOf('s1'),
      grading: { ...responseOf('s1').grading, w1: grade({ pointsAwarded: 4 }) },
    });
    vi.useFakeTimers();
    const { rerender } = renderHook(() => useSyncing(true));
    for (let i = 0; i < 3; i++) {
      rerender();
      await act(() => vi.advanceTimersByTimeAsync(2000));
    }
    expect(totalOf('s1')).toEqual([5, 5, 100]);
  });

  it('knows from the score key which choice questions changed points', async () => {
    store.set(KEY, { questions: [{ id: 'm1', type: 'MC', points: 1 }] });
    group(2, [essay(4), pick(6)]);
    await sync();
    expect(assignment().syncedPoints?.moved).toEqual(['m1']);
  });

  it.each([false, true])(
    'keep the corrected answer the sync put on the score key (results open: %s)',
    async (opened) => {
      vi.useFakeTimers();
      classOf();
      store.set(KEY, {
        questions: [
          { id: 'm1', type: 'MC', points: 1, correctAnswer: 'a' },
          { id: 'w1', type: 'free-response', points: 4 },
        ],
      });
      group(2, [
        essay(10),
        pick(1, { correctAnswer: 'b', incorrectAnswers: ['a'] }),
      ]);
      const wrapper = ({ children }: { children: ReactNode }) =>
        createElement(
          AuthContext.Provider,
          {
            value: {
              canAccessFeature: (id: string) => id === 'quiz-score-on-submit',
            } as unknown as AuthContextType,
          },
          children
        );
      const { result, rerender } = renderHook(() => useSyncing(opened), {
        wrapper,
      });
      await act(() => vi.advanceTimersByTimeAsync(2000));
      vi.mocked(setDoc).mockClear();
      await act(() => result.current.onSyncAssignment(assignment()));
      for (let i = 0; i < 3; i++) {
        rerender();
        await act(() => vi.advanceTimersByTimeAsync(2000));
      }
      expect(setDoc).not.toHaveBeenCalled();
      expect(store.get(KEY)?.questions).toContainEqual(
        expect.objectContaining({ id: 'm1', correctAnswer: 'b' })
      );
      expect(totalOf('graded')[1]).toBe(11);
    }
  );

  it('keeps the points of a question a later sync removes', async () => {
    classOf();
    await sync();
    group(3, [pick()]);
    await sync();
    expect(assignment().syncedPoints?.points).toEqual({ w1: 10, m1: 1 });
    expect(gradeOf('graded')).toMatchObject({
      pointsAwarded: 7.5,
      pointsMax: 10,
    });
    expect(totalOf('graded')).toEqual([8.5, 11, 77]);
    expect(totalOf('blank')).toEqual([1, 11, 9]);
  });

  it('leaves published scores alone when no points moved', async () => {
    classOf();
    group(2, [essay(4, { text: 'Explain it.' }), pick()]);
    await sync();
    expect(totalOf('graded')).toEqual([4, 5, 80]);
    expect(totalOf('blank')).toEqual([1, 5, 20]);
  });

  it.each([
    [10, 1, [8.5, 11, 77]],
    [2, 1, [2.5, 3, 83]],
    [4, 6, [9, 10, 90]],
  ])(
    'stay right while the results stay open across a sync to %s and %s points',
    async (to, pickPoints, expected) => {
      vi.useFakeTimers();
      respond('s1', grade(), published(4, 5));
      group(2, [essay(to), pick(pickPoints)]);
      const { result, rerender } = renderHook(() => useSyncing(true));
      const settle = async () => {
        for (let i = 0; i < 4; i++) {
          rerender();
          await act(() => vi.advanceTimersByTimeAsync(2000));
        }
      };
      await settle();
      expect(totalOf('s1')).toEqual([4, 5, 80]);
      await act(() => result.current.onSyncAssignment(assignment()));
      await settle();
      expect(totalOf('s1')).toEqual(expected);
      expect(gradeOf('s1')?.pointsMax).toBe(to);
    }
  );

  it('never publishes a grade out of points the open page did not load', async () => {
    vi.useFakeTimers();
    respond('s1', grade(), published(4, 5));
    const stale = assignment();
    const open = renderHook(
      ({ responses }) =>
        useQuizPublishedSync({
          user: { uid: 't1' } as never,
          config: { activeAssignmentId: 'a1' } as never,
          quizzes: metas,
          assignments: [stale],
          editingQuiz: null,
          responses: responses as never,
          loadKeyQuizFor,
        }),
      { initialProps: { responses: [] as unknown[] } }
    );
    await act(() => vi.advanceTimersByTimeAsync(2000));
    respond(
      's1',
      grade({ pointsAwarded: 7.5, pointsMax: 10 }),
      published(8.5, 11)
    );
    respond('blank', null, published(1, 11));
    store.set(ASSIGNMENT, {
      ...store.get(ASSIGNMENT),
      syncedPoints: { version: 2, at: 2, points: { w1: 10, m1: 1 } },
    });
    open.rerender({
      responses: ['s1', 'blank'].map((id) => ({
        ...responseOf(id),
        _responseKey: id,
      })),
    });
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(totalOf('s1')).toEqual([8.5, 11, 77]);
    expect(totalOf('blank')).toEqual([1, 11, 9]);
  });

  it('still refreshes a class that was never synced after an edit to the points', async () => {
    vi.useFakeTimers();
    respond('s1', grade(), published(4, 5));
    respond('blank', null, published(1, 5));
    saveFile('library', [essay(10), pick()], 2);
    const { rerender } = renderHook(() => useSyncing(true));
    for (let i = 0; i < 3; i++) {
      rerender();
      await act(() => vi.advanceTimersByTimeAsync(2000));
    }
    expect(totalOf('s1')).toEqual([4, 11, 36]);
    expect(totalOf('blank')).toEqual([1, 11, 9]);
  });
});

describe('the points a synced assignment is graded out of', () => {
  const pointsNow = async () =>
    (await loadKeyQuizFor(assignment())).questions[0].points;

  it('are the synced ones until the library quiz is saved again', async () => {
    await sync();
    expect(await pointsNow()).toBe(10);
    saveFile('library', [essay(4), pick()], Date.now() + 1000);
    expect(await pointsNow()).toBe(4);
    saveFile('library', [essay(12), pick()], Date.now() + 1000);
    expect(await pointsNow()).toBe(12);
  });

  it('stay the synced ones when a rubric edit saves the assigned copy again', async () => {
    group(2, [essay(10, { text: 'Explain why.' }), pick()]);
    await sync();
    saveFile('library', [essay(10, { text: 'Explain why.' }), pick()]);
    saveFile('frozen', [essay(4), pick()], Date.now() + 1000);
    expect(await pointsNow()).toBe(10);
  });

  it('are not the recorded ones after a newer sync that did not record any', async () => {
    await sync();
    store.set(ASSIGNMENT, {
      ...store.get(ASSIGNMENT),
      sync: { groupId: 'g1', syncedVersion: 3 },
    });
    expect(await pointsNow()).toBe(4);
  });

  it('fit an old rubric total, and follow a rubric edit', async () => {
    const rubric = (points: number) => ({
      id: 'r1',
      title: '',
      createdAt: 0,
      updatedAt: 0,
      criteria: [
        { id: 'c', name: '', levels: [{ id: 'l', label: '', points }] },
      ],
    });
    saveFile('frozen', [essay(4, { rubricSnapshot: rubric(4) }), pick()]);
    group(2, [essay(10, { rubricSnapshot: rubric(10) }), pick()]);
    await sync();
    const shown = (await loadKeyQuizFor(assignment())).questions[0];
    expect(shown.rubricSnapshot?.totalPoints).toBe(10);
    await refreshAssignmentRubric({ sessionId: 'a1', rubric: rubric(8) });
    expect(assignment().syncedPoints?.points).toEqual({ w1: 8, m1: 1 });
  });
});
