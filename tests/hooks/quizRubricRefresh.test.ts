import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  QuizAssignment,
  QuizData,
  QuizPublicQuestion,
  QuizResponse,
  Rubric,
  WrittenAnswerGrade,
} from '@/types';
import {
  computeAssessmentAggregate,
  resolveGroupQuestions,
} from '@/functions/src/plcAssessmentMath';
import { keyQuestions } from '@/functions/src/gradebook/gradeRowMath';

const { store, failRefreshFor, FakeFieldPath, applyUpdate } = vi.hoisted(() => {
  const store = new Map<string, Record<string, unknown>>();
  const failRefreshFor = new Set<string>();

  class FakeFieldPath {
    segments: string[];
    constructor(...segments: string[]) {
      this.segments = segments;
    }
  }

  const setPath = (
    target: Record<string, unknown>,
    segments: string[],
    value: unknown
  ) => {
    let at = target;
    for (const s of segments.slice(0, -1)) {
      at[s] = { ...(at[s] as Record<string, unknown> | undefined) };
      at = at[s] as Record<string, unknown>;
    }
    at[segments[segments.length - 1]] = value;
  };

  const applyUpdate = (path: string, args: unknown[]) => {
    const next = { ...store.get(path) };
    const pairs: Array<[string[], unknown]> = [];
    if (args.length === 1) {
      for (const [k, v] of Object.entries(args[0] as Record<string, unknown>))
        pairs.push([k.split('.'), v]);
    } else {
      for (let i = 0; i < args.length; i += 2) {
        const f = args[i];
        pairs.push([
          f instanceof FakeFieldPath ? f.segments : String(f).split('.'),
          args[i + 1],
        ]);
      }
    }
    if (!store.has(path)) throw new Error(`NOT_FOUND: ${path}`);
    for (const [segments, value] of pairs) {
      if ((value as { _methodName?: string })?._methodName === 'deleteField') {
        let at = next as Record<string, unknown>;
        for (const k of segments.slice(0, -1))
          at = at[k] = { ...(at[k] as object) };
        delete at[segments[segments.length - 1]];
      } else setPath(next, segments, value);
    }
    store.set(path, next);
  };

  return { store, failRefreshFor, FakeFieldPath, applyUpdate };
});

vi.mock('@/config/firebase', () => ({ db: {}, auth: {}, functions: {} }));
const recomputeScores = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => unknown>()
);
vi.mock('@/utils/rescoreQuizAttempts', () => ({
  recomputeQuizAttemptScores: recomputeScores,
}));
vi.mock('firebase/firestore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('firebase/firestore')>();
  const ref = (base: unknown, ...segments: string[]) => ({
    path: [
      ...(typeof base === 'object' && base && 'path' in base
        ? [(base as { path: string }).path]
        : []),
      ...segments,
    ].join('/'),
  });
  const snap = (path: string) => ({
    id: path.split('/').pop(),
    ref: { path },
    exists: () => store.has(path),
    data: () => store.get(path),
  });
  return {
    ...actual,
    doc: ref,
    collection: ref,
    FieldPath: FakeFieldPath,
    getDoc: (r: { path: string }) => Promise.resolve(snap(r.path)),
    getDocs: (c: { path: string }) =>
      Promise.resolve({
        docs: [...store.keys()]
          .filter(
            (p) =>
              p.startsWith(`${c.path}/`) &&
              !p.slice(c.path.length + 1).includes('/')
          )
          .map(snap),
      }),
    runTransaction: async (
      _db: unknown,
      fn: (tx: unknown) => Promise<void>
    ) => {
      const pending: Array<[string, unknown[]]> = [];
      const sets: Array<[string, Record<string, unknown>]> = [];
      const reads: string[] = [];
      await fn({
        get: (r: { path: string }) => {
          reads.push(r.path);
          return Promise.resolve(snap(r.path));
        },
        update: (r: { path: string }, ...args: unknown[]) =>
          pending.push([r.path, args]),
        set: (r: { path: string }, data: Record<string, unknown>) =>
          sets.push([r.path, data]),
      });
      const session = reads[0]?.match(/^quiz_sessions\/([^/]+)$/)?.[1];
      if (session && failRefreshFor.has(session)) throw new Error('offline');
      if (reads[0] && failRefreshFor.has(reads[0])) throw new Error('offline');
      for (const [path, args] of pending) applyUpdate(path, args);
      for (const [path, data] of sets) store.set(path, data);
    },
  };
});

import {
  applyRubricEditToPublicQuestions,
  attachRubricToPublicQuestions,
  attachRubricToSession,
  countRubricRecalculations,
  refreshAssignmentRubric,
  refreshRubricForSession,
  refreshRubricPeers,
  rubricPeerRecalculations,
  writeRubricToFrozenCopy,
} from '@/hooks/quizRubricRefresh';
import {
  buildGradeFromDraft,
  type GradeDraft,
  type GradeDraftContext,
} from '@/utils/gradeDraft';
import {
  keyFixOptionsFor,
  loadAssignmentAnswerKeyQuiz,
} from '@/utils/quizAssignBankDraw';
import { resetDriveRequestStateForTests } from '@/utils/driveRequest';
import { QuizDriveService } from '@/utils/quizDriveService';
import { mergeScoreOnSubmitKey } from '@/utils/quizScoreOnSubmit';
import {
  applyRubricEdit,
  attachRubricToQuestion,
  fitRubricToPoints,
  RubricAlreadyAttachedError,
  RubricSavedError,
  saveRubricThenRescore,
} from '@/utils/rubricPoints';

const rubric = (top: number, examples = false): Rubric => ({
  id: 'r1',
  title: 'Essay',
  createdAt: 0,
  updatedAt: 0,
  criteria: [
    {
      id: 'c1',
      name: 'Claim',
      ...(examples ? { guide: { examples: ['secret'] } } : {}),
      levels: [
        { id: 'l1', label: 'Low', points: 1 },
        { id: 'l2', label: 'High', points: top },
      ],
    },
    {
      id: 'c2',
      name: 'Evidence',
      levels: [{ id: 'l3', label: 'Full', points: 2 }],
    },
  ],
});

const paperOutOf = (score: number, max: number) => ({
  scanId: 'x',
  score,
  max,
  bubbled: { points: score, max },
});

const served = (): QuizPublicQuestion[] =>
  [
    {
      id: 'w1',
      type: 'free-response',
      text: 'Explain.',
      timeLimit: 0,
      points: 4,
      rubricSnapshot: rubric(2),
      rubricHidden: true,
      localized: { es: { text: 'Explica.', rubricSnapshot: rubric(2) } },
    },
    { id: 'm1', type: 'MC', text: 'Pick', timeLimit: 0, choices: ['a', 'b'] },
  ] as unknown as QuizPublicQuestion[];

const quizWith = (): QuizData =>
  ({
    id: 'quiz1',
    title: 'Essay quiz',
    createdAt: 0,
    updatedAt: 0,
    questions: [
      {
        id: 'w1',
        type: 'free-response',
        text: 'Explain.',
        timeLimit: 0,
        correctAnswer: '',
        incorrectAnswers: [],
        points: 4,
        rubricId: 'r1',
        rubricSnapshot: rubric(2),
      },
      {
        id: 'm1',
        type: 'MC',
        text: 'Pick',
        timeLimit: 0,
        correctAnswer: 'a',
        incorrectAnswers: ['b'],
      },
    ],
  }) as unknown as QuizData;

const edited = (top: number): QuizData => {
  const q = quizWith();
  return {
    ...q,
    questions: applyRubricEdit(q.questions, rubric(top)).questions,
  };
};

const KEY = (a: string) => `users/t1/quiz_assignments/${a}/key/answers`;

const seedSession = (id: string, extra: Record<string, unknown> = {}) => {
  store.set(`quiz_sessions/${id}`, {
    teacherUid: 't1',
    assignmentId: id,
    publicQuestions: served(),
    ...extra,
  });
  store.set(`users/t1/quiz_assignments/${id}`, {});
  store.set(KEY(id), {
    questions: [
      { id: 'w1', type: 'free-response', points: 4, correctAnswer: '' },
      {
        id: 'm1',
        type: 'MC',
        points: 1,
        correctAnswer: 'a',
        incorrectAnswers: ['b'],
      },
    ],
  });
  store.set(`quiz_sessions/${id}/responses/s1`, {
    studentUid: 's1',
    status: 'completed',
    answers: [
      { questionId: 'w1', answer: 'Because', answeredAt: 1 },
      { questionId: 'm1', answer: 'a', answeredAt: 1 },
    ],
    score: 100,
    scorePoints: { earned: 5, possible: 5, attempt: 1 },
    grading: {
      w1: {
        pointsAwarded: 4,
        rubricScores: [
          { criterionId: 'c1', levelId: 'l2', points: 2 },
          { criterionId: 'c2', levelId: 'l3', points: 2 },
        ],
      },
    },
  });
};

const response = (id: string) =>
  store.get(`quiz_sessions/${id}/responses/s1`) as {
    score: number;
    scorePoints: { earned: number; possible: number };
    grading: { w1: { pointsAwarded: number } };
  };

const points = (id: string) =>
  (store.get(`quiz_sessions/${id}`)?.publicQuestions as QuizPublicQuestion[])[0]
    .points;

beforeEach(() => {
  store.clear();
  failRefreshFor.clear();
});

describe('applyRubricEditToPublicQuestions', () => {
  it('moves a served question to the new total without leaking examples', () => {
    const { questions, repointedIds } = applyRubricEditToPublicQuestions(
      served(),
      rubric(5, true)
    );
    expect(repointedIds).toEqual(['w1']);
    expect(questions[0].points).toBe(7);
    expect(JSON.stringify(questions[0].rubricSnapshot)).not.toContain('secret');
  });

  it('gives a translated rubric the new level points and keeps its wording', () => {
    const { questions } = applyRubricEditToPublicQuestions(served(), rubric(5));
    const es = questions[0].localized?.es;
    expect(es?.text).toBe('Explica.');
    expect(es?.rubricSnapshot?.criteria[0].levels[1].points).toBe(5);
  });

  it('leaves questions without the rubric untouched', () => {
    const input = served();
    const { questions } = applyRubricEditToPublicQuestions(input, rubric(5));
    expect(questions[1]).toBe(input[1]);
  });
});

describe('refreshAssignmentRubric', () => {
  it('updates the session publicQuestions and the server key points', async () => {
    seedSession('a1');
    await refreshAssignmentRubric({ sessionId: 'a1', rubric: rubric(5) });
    const session = store.get('quiz_sessions/a1');
    expect((session?.publicQuestions as QuizPublicQuestion[])[0].points).toBe(
      7
    );
    expect(typeof session?.rubricRefreshedAt).toBe('number');
    expect(store.get(KEY('a1'))?.questions).toEqual([
      { id: 'w1', type: 'free-response', points: 7, correctAnswer: '' },
      {
        id: 'm1',
        type: 'MC',
        points: 1,
        correctAnswer: 'a',
        incorrectAnswers: ['b'],
      },
    ]);
  });

  it('writes the content doc of a per-period session and touches the session doc', async () => {
    store.set('quiz_sessions/a1', {
      teacherUid: 't1',
      questionsInContent: true,
      publicQuestions: [],
    });
    store.set('quiz_sessions/a1/content/questions', {
      publicQuestions: served(),
    });
    await refreshAssignmentRubric({ sessionId: 'a1', rubric: rubric(3) });
    const content = store.get('quiz_sessions/a1/content/questions');
    expect((content?.publicQuestions as QuizPublicQuestion[])[0].points).toBe(
      5
    );
    expect(store.get('quiz_sessions/a1')?.publicQuestions).toEqual([]);
    expect(typeof store.get('quiz_sessions/a1')?.rubricRefreshedAt).toBe(
      'number'
    );
  });

  it('writes nothing when no served question carries the rubric', async () => {
    store.set('quiz_sessions/a1', {
      teacherUid: 't1',
      publicQuestions: [served()[1]],
    });
    await refreshAssignmentRubric({ sessionId: 'a1', rubric: rubric(5) });
    expect(store.get('quiz_sessions/a1')?.rubricRefreshedAt).toBeUndefined();
  });
});

describe('refreshRubricForSession', () => {
  it('rescores level grades and the published score against the new total', async () => {
    seedSession('a1');
    await refreshRubricForSession({
      sessionId: 'a1',
      rubric: rubric(5),
      before: rubric(2),
      quiz: edited(5),
    });
    expect(response('a1').grading.w1.pointsAwarded).toBe(7);
    expect(response('a1').scorePoints).toMatchObject({
      earned: 8,
      possible: 8,
    });
    expect(response('a1').score).toBe(100);
  });

  it('writes the rescored grade to the grade doc beside the response', async () => {
    seedSession('a1', { scoreVisibility: 'score-and-responses' });
    await refreshRubricForSession({
      sessionId: 'a1',
      rubric: rubric(5),
      before: rubric(2),
      quiz: edited(5),
    });
    const r = store.get('quiz_sessions/a1/responses/s1') as Record<
      string,
      unknown
    >;
    expect(store.get('quiz_sessions/a1/grades/s1')).toEqual({
      score: r.score,
      scorePoints: r.scorePoints,
      grading: r.grading,
      attempt: 0,
      updatedAt: expect.any(Number),
    });
  });

  it('keeps grading off the grade doc while the class sees only scores', async () => {
    seedSession('a1', { scoreVisibility: 'score-only' });
    await refreshRubricForSession({
      sessionId: 'a1',
      rubric: rubric(5),
      before: rubric(2),
      quiz: edited(5),
    });
    expect(store.get('quiz_sessions/a1/grades/s1')).toEqual({
      score: 100,
      scorePoints: response('a1').scorePoints,
      attempt: 0,
      updatedAt: expect.any(Number),
    });
  });

  it('still rescores when the served-question refresh fails, then reports it', async () => {
    seedSession('a1');
    failRefreshFor.add('a1');
    await expect(
      refreshRubricForSession({
        sessionId: 'a1',
        rubric: rubric(5),
        before: rubric(2),
        quiz: edited(5),
      })
    ).rejects.toThrow('offline');
    expect(response('a1').grading.w1.pointsAwarded).toBe(7);
  });

  it('rescores the other responses when one fails, and a retry repairs it', async () => {
    seedSession('a1');
    store.set('quiz_sessions/a1/responses/s2', {
      ...store.get('quiz_sessions/a1/responses/s1'),
      studentUid: 's2',
    });
    failRefreshFor.add('quiz_sessions/a1/responses/s1');
    const run = () =>
      refreshRubricForSession({
        sessionId: 'a1',
        rubric: rubric(5),
        before: rubric(2),
        quiz: edited(5),
      });
    await expect(run()).rejects.toThrow('offline');
    const s2 = store.get('quiz_sessions/a1/responses/s2') as ReturnType<
      typeof response
    >;
    expect(s2.grading.w1.pointsAwarded).toBe(7);
    expect(points('a1')).toBe(4);
    failRefreshFor.clear();
    await run();
    expect(response('a1').grading.w1.pointsAwarded).toBe(7);
    expect(
      (
        store.get('quiz_sessions/a1/responses/s2') as ReturnType<
          typeof response
        >
      ).grading.w1.pointsAwarded
    ).toBe(7);
    expect(points('a1')).toBe(7);
  });

  it('rescores a response an earlier partly failed edit already moved when the next edit lands', async () => {
    seedSession('a1');
    store.set('quiz_sessions/a1/responses/s2', {
      ...store.get('quiz_sessions/a1/responses/s1'),
      studentUid: 's2',
    });
    failRefreshFor.add('quiz_sessions/a1/responses/s1');
    await expect(
      refreshRubricForSession({
        sessionId: 'a1',
        rubric: rubric(5),
        before: rubric(2),
        quiz: edited(5),
      })
    ).rejects.toThrow('offline');
    failRefreshFor.clear();
    await refreshRubricForSession({
      sessionId: 'a1',
      rubric: rubric(3),
      before: rubric(5),
      quiz: edited(3),
    });
    for (const id of ['s1', 's2']) {
      const r = store.get(`quiz_sessions/a1/responses/${id}`) as ReturnType<
        typeof response
      >;
      expect(r.grading.w1.pointsAwarded).toBe(5);
      expect(r.scorePoints).toMatchObject({ earned: 6, possible: 6 });
    }
    expect(points('a1')).toBe(5);
  });

  it('rescores every response after three partly failed edits in a row', async () => {
    seedSession('a1');
    for (const id of ['s2', 's3', 's4'])
      store.set(`quiz_sessions/a1/responses/${id}`, {
        ...store.get('quiz_sessions/a1/responses/s1'),
        studentUid: id,
      });
    const edit = (top: number, prev: number, failing: string[]) => {
      failRefreshFor.clear();
      for (const id of failing)
        failRefreshFor.add(`quiz_sessions/a1/responses/${id}`);
      return refreshRubricForSession({
        sessionId: 'a1',
        rubric: rubric(top),
        before: rubric(prev),
        quiz: edited(top),
      });
    };
    await expect(edit(5, 2, ['s1'])).rejects.toThrow('offline');
    await expect(edit(3, 5, ['s1', 's2'])).rejects.toThrow('offline');
    await expect(edit(6, 3, ['s1', 's3'])).rejects.toThrow('offline');
    await edit(4, 6, []);
    for (const id of ['s1', 's2', 's3', 's4']) {
      const r = store.get(`quiz_sessions/a1/responses/${id}`) as ReturnType<
        typeof response
      >;
      expect(r.grading.w1.pointsAwarded).toBe(6);
      expect(r.scorePoints).toMatchObject({ earned: 7, possible: 7 });
    }
    expect(points('a1')).toBe(6);
    expect(
      (
        store.get('users/t1/quiz_assignments/a1')?.rubricRefreshAttempts as
          Record<string, unknown> | undefined
      )?.r1
    ).toBeUndefined();
  });

  describe('scoring-guide Scale attempts', () => {
    const guided = (scale: number[]): Rubric => ({
      id: 'r1',
      title: 'Guide',
      createdAt: 0,
      updatedAt: 0,
      totalPoints: 10,
      scale,
      criteria: [
        {
          id: 'c1',
          name: 'Claim',
          guide: { examples: ['secret'] },
          levels: [0, 1, 2, 3, 4].map((n) => ({
            id: `l${n}`,
            label: `L${n}`,
            points: n,
          })),
        },
      ],
    });
    const A = [0, 25, 50, 75, 100];
    const B = [0, 40, 60, 80, 100];
    const C = [0, 50, 60, 70, 100];
    const D = [0, 10, 20, 30, 100];
    const grade = (id: string) =>
      (
        store.get(`quiz_sessions/a1/responses/${id}`) as {
          grading: { w1: { pointsAwarded: number } };
        }
      ).grading.w1.pointsAwarded;
    const setup = () => {
      seedSession('a1');
      store.set('quiz_sessions/a1', {
        ...store.get('quiz_sessions/a1'),
        publicQuestions: [
          { ...served()[0], points: 10, rubricSnapshot: guided(A) },
        ],
      });
      for (const id of ['s1', 's2', 's3'])
        store.set(`quiz_sessions/a1/responses/${id}`, {
          studentUid: id,
          status: 'in-progress',
          answers: [],
          grading: {
            w1: {
              pointsAwarded: 7.5,
              rubricScores: [{ criterionId: 'c1', levelId: 'l3', points: 3 }],
            },
          },
        });
    };
    const edit = (to: number[], from: number[], failing: string[]) => {
      failRefreshFor.clear();
      for (const id of failing)
        failRefreshFor.add(`quiz_sessions/a1/responses/${id}`);
      const q = quizWith();
      q.questions[0] = {
        ...q.questions[0],
        rubricSnapshot: guided(from),
      };
      return refreshRubricForSession({
        sessionId: 'a1',
        rubric: guided(to),
        before: guided(from),
        quiz: {
          ...q,
          questions: applyRubricEdit(q.questions, guided(to)).questions,
        },
      });
    };

    it('rescores a response left on an attempted Scale', async () => {
      setup();
      await expect(edit(B, A, ['s1'])).rejects.toThrow('offline');
      await expect(edit(C, B, ['s1', 's2'])).rejects.toThrow('offline');
      expect([grade('s1'), grade('s2'), grade('s3')]).toEqual([7.5, 8, 7]);
      await edit(D, C, []);
      expect([grade('s1'), grade('s2'), grade('s3')]).toEqual([3, 3, 3]);
    });

    it('does not record the same scoring guide twice', async () => {
      setup();
      await expect(edit(B, A, ['s1'])).rejects.toThrow('offline');
      await expect(edit(B, A, ['s1'])).rejects.toThrow('offline');
      const kept = (
        store.get('users/t1/quiz_assignments/a1') as {
          rubricRefreshAttempts: { r1: Rubric[] };
        }
      ).rubricRefreshAttempts.r1;
      expect(kept).toHaveLength(1);
    });
  });

  it("keeps one rubric's unfinished attempts when another rubric refreshes cleanly", async () => {
    seedSession('a1');
    for (const id of ['s2', 's3'])
      store.set(`quiz_sessions/a1/responses/${id}`, {
        ...store.get('quiz_sessions/a1/responses/s1'),
        studentUid: id,
      });
    const edit = (top: number, prev: number, failing: string[]) => {
      failRefreshFor.clear();
      for (const id of failing)
        failRefreshFor.add(`quiz_sessions/a1/responses/${id}`);
      return refreshRubricForSession({
        sessionId: 'a1',
        rubric: rubric(top),
        before: rubric(prev),
        quiz: edited(top),
      });
    };
    await expect(edit(5, 2, ['s1'])).rejects.toThrow('offline');
    await expect(edit(3, 5, ['s1', 's2'])).rejects.toThrow('offline');
    const other = (top: number): Rubric => ({
      id: 'r2',
      title: 'Other',
      createdAt: 0,
      updatedAt: 0,
      criteria: [
        {
          id: 'c9',
          name: 'Other',
          levels: [{ id: 'l9', label: 'Full', points: top }],
        },
      ],
    });
    failRefreshFor.clear();
    await refreshRubricForSession({
      sessionId: 'a1',
      rubric: other(3),
      before: other(2),
      quiz: edited(3),
    });
    await edit(4, 3, []);
    for (const id of ['s1', 's2', 's3']) {
      const r = store.get(`quiz_sessions/a1/responses/${id}`) as ReturnType<
        typeof response
      >;
      expect(r.grading.w1.pointsAwarded).toBe(6);
    }
  });

  it('puts a rescored response back when a partly failed edit is reverted', async () => {
    seedSession('a1');
    store.set('quiz_sessions/a1/responses/s2', {
      ...store.get('quiz_sessions/a1/responses/s1'),
      studentUid: 's2',
    });
    failRefreshFor.add('quiz_sessions/a1/responses/s1');
    await expect(
      refreshRubricForSession({
        sessionId: 'a1',
        rubric: rubric(5),
        before: rubric(2),
        quiz: edited(5),
      })
    ).rejects.toThrow('offline');
    failRefreshFor.clear();
    const servedBefore = JSON.stringify(store.get('quiz_sessions/a1'));
    await refreshRubricForSession({
      sessionId: 'a1',
      rubric: rubric(2),
      before: rubric(5),
      quiz: quizWith(),
    });
    for (const id of ['s1', 's2']) {
      const r = store.get(`quiz_sessions/a1/responses/${id}`) as ReturnType<
        typeof response
      >;
      expect(r.grading.w1.pointsAwarded).toBe(4);
      expect(r.scorePoints).toMatchObject({ earned: 5, possible: 5 });
    }
    expect(JSON.stringify(store.get('quiz_sessions/a1'))).toBe(servedBefore);
  });

  const rescore = (r: Rubric = rubric(5)) =>
    refreshRubricForSession({
      sessionId: 'a1',
      rubric: r,
      before: rubric(2),
      quiz: edited(5),
    });
  const setResponse = (patch: Record<string, unknown>) =>
    store.set('quiz_sessions/a1/responses/s1', {
      ...store.get('quiz_sessions/a1/responses/s1'),
      ...patch,
    });

  it('keeps the percent of a typed score and its shown verdict', async () => {
    seedSession('a1', { scoreVisibility: 'score-and-responses' });
    setResponse({
      grading: { w1: { pointsAwarded: 2, pointsMax: 4 } },
      answers: [
        { questionId: 'w1', answer: 'Because', answeredAt: 1, isCorrect: true },
        { questionId: 'm1', answer: 'a', answeredAt: 1, isCorrect: true },
      ],
    });
    await rescore();
    const r = store.get('quiz_sessions/a1/responses/s1') as {
      grading: { w1: { pointsAwarded: number; pointsMax: number } };
      scorePoints: { earned: number; possible: number };
      answers: Array<{ isCorrect?: boolean }>;
    };
    expect(r.grading.w1).toMatchObject({ pointsAwarded: 3.5, pointsMax: 7 });
    expect(r.scorePoints).toMatchObject({ earned: 4.5, possible: 8 });
    expect(r.answers.map((a) => a.isCorrect)).toEqual([false, true]);
  });

  it('never scales a typed score twice when a partly failed edit is retried', async () => {
    seedSession('a1');
    setResponse({ grading: { w1: { pointsAwarded: 2, pointsMax: 4 } } });
    store.set('quiz_sessions/a1/responses/s2', {
      ...store.get('quiz_sessions/a1/responses/s1'),
      studentUid: 's2',
    });
    failRefreshFor.add('quiz_sessions/a1/responses/s2');
    await expect(rescore()).rejects.toThrow('offline');
    expect(response('a1').grading.w1.pointsAwarded).toBe(3.5);
    failRefreshFor.clear();
    await rescore();
    const second = store.get('quiz_sessions/a1/responses/s2') as ReturnType<
      typeof response
    >;
    expect(response('a1').grading.w1.pointsAwarded).toBe(3.5);
    expect(second.grading.w1.pointsAwarded).toBe(3.5);
  });

  it('scales the paper score beside a score the teacher typed over it', async () => {
    seedSession('a1');
    setResponse({
      grading: {
        w1: {
          pointsAwarded: 2,
          pointsMax: 4,
          paperScore: paperOutOf(4, 4),
        },
      },
    });
    await rescore();
    expect(response('a1').grading.w1).toMatchObject({
      pointsAwarded: 3.5,
      paperScore: { scanId: 'x', score: 7 },
    });
  });

  it('leaves an excused score excused at 0', async () => {
    seedSession('a1');
    setResponse({ grading: { w1: { pointsAwarded: 0, excused: true } } });
    await rescore();
    expect(response('a1').grading.w1).toEqual({
      pointsAwarded: 0,
      excused: true,
    });
  });

  const lowLevels = {
    pointsAwarded: 3,
    pointsMax: 4,
    rubricScores: [
      { criterionId: 'c1', levelId: 'l1', points: 1 },
      { criterionId: 'c2', levelId: 'l3', points: 2 },
    ],
  };

  it('keeps a level score on its levels when the same rubric is edited twice', async () => {
    seedSession('a1');
    setResponse({ grading: { w1: lowLevels } });
    await rescore();
    expect(response('a1').grading.w1).toMatchObject({
      pointsAwarded: 3,
      pointsMax: 7,
    });
    await refreshRubricForSession({
      sessionId: 'a1',
      rubric: rubric(8),
      before: rubric(5),
      quiz: edited(8),
    });
    expect(response('a1').grading.w1).toMatchObject({
      pointsAwarded: 3,
      pointsMax: 10,
    });
  });

  it('does not count a student whose level score stays the same', async () => {
    seedSession('a1');
    expect(
      await countRubricRecalculations({
        sessionId: 'a1',
        responses: [
          {
            key: 's1',
            response: {
              grading: { w1: lowLevels },
            } as unknown as QuizResponse,
          },
        ],
        rubric: rubric(5),
        before: rubric(2),
        quiz: edited(5),
      })
    ).toBe(0);
  });

  it('ignores a maximum an older tab left behind', async () => {
    seedSession('a1');
    await rescore();
    setResponse({ grading: { w1: { pointsAwarded: 2, pointsMax: 4 } } });
    await refreshRubricForSession({
      sessionId: 'a1',
      rubric: rubric(8),
      before: rubric(5),
      quiz: edited(8),
    });
    expect(response('a1').grading.w1).toEqual({
      pointsAwarded: 2,
      pointsMax: 4,
    });
  });

  it('leaves typed scores alone when only the modified rubric changes', async () => {
    seedSession('a1');
    const main: Rubric = { ...rubric(8), id: 'main' };
    const typed = { pointsAwarded: 7, pointsMax: 10 };
    setResponse({ grading: { w1: typed } });
    const quiz = edited(5);
    await refreshRubricForSession({
      sessionId: 'a1',
      rubric: rubric(5),
      before: rubric(2),
      quiz: {
        ...quiz,
        questions: quiz.questions.map((q) =>
          q.id === 'w1'
            ? {
                ...q,
                points: 10,
                rubricSnapshot: main,
                modifiedRubricSnapshot: rubric(5),
              }
            : q
        ),
      },
    });
    expect(response('a1').grading.w1).toEqual(typed);
  });

  it('scales the paper score beside a typed 0', async () => {
    seedSession('a1');
    setResponse({
      grading: {
        w1: {
          pointsAwarded: 0,
          pointsMax: 4,
          paperScore: paperOutOf(4, 4),
        },
      },
    });
    await rescore();
    expect(response('a1').grading.w1).toMatchObject({
      pointsAwarded: 0,
      paperScore: { score: 7 },
    });
  });

  it('leaves a score typed after the total already changed', async () => {
    seedSession('a1');
    setResponse({ grading: { w1: { pointsAwarded: 5, pointsMax: 7 } } });
    await rescore();
    expect(response('a1').grading.w1.pointsAwarded).toBe(5);
  });

  it('scales a bubbled paper score with its grade, and no other question', async () => {
    seedSession('a1');
    setResponse({
      grading: {
        w1: {
          pointsAwarded: 2,
          pointsMax: 4,
          paperScore: paperOutOf(2, 4),
        },
        m1: { pointsAwarded: 1, override: true },
      },
    });
    await rescore();
    expect(response('a1').grading).toMatchObject({
      w1: { pointsAwarded: 3.5, paperScore: { scanId: 'x', score: 3.5 } },
      m1: { pointsAwarded: 1, override: true },
    });
  });

  it('strips verdicts the student planted when the class sees only scores', async () => {
    seedSession('a1', { scoreVisibility: 'score-only' });
    setResponse({
      grading: { w1: { pointsAwarded: 4 } },
      answers: [
        { questionId: 'w1', answer: 'Because', answeredAt: 1, isCorrect: true },
        { questionId: 'm1', answer: 'a', answeredAt: 1, isCorrect: true },
      ],
    });
    await rescore();
    const r = store.get('quiz_sessions/a1/responses/s1') as {
      answers: Array<{ isCorrect?: boolean }>;
    };
    expect(r.answers.map((a) => a.isCorrect)).toEqual([undefined, undefined]);
  });

  it('keeps the saved score while a rubric grade is still pending', async () => {
    seedSession('a1');
    setResponse({
      grading: {
        w1: {
          pointsAwarded: 2,
          rubricScores: [{ criterionId: 'c1', levelId: 'l2', points: 2 }],
        },
      },
    });
    await rescore();
    expect(response('a1').grading.w1.pointsAwarded).toBe(5);
    expect(response('a1').score).toBe(100);
    expect(response('a1').scorePoints.possible).toBe(5);
  });

  it('leaves a response with no score unscored', async () => {
    seedSession('a1');
    setResponse({ score: undefined, scorePoints: undefined });
    await rescore();
    expect(response('a1').grading.w1.pointsAwarded).toBe(7);
    expect(response('a1').score).toBeUndefined();
    expect(response('a1').scorePoints).toBeUndefined();
  });

  it('refreshes from what the session serves when the loaded quiz already holds the edit', async () => {
    seedSession('a1');
    await refreshRubricForSession({
      sessionId: 'a1',
      rubric: rubric(5),
      before: rubric(5),
      quiz: edited(5),
    });
    expect(points('a1')).toBe(7);
    expect(response('a1').grading.w1.pointsAwarded).toBe(7);
    expect(response('a1').scorePoints.possible).toBe(8);
  });

  const editFrom = (prev: number, next: number) =>
    refreshRubricForSession({
      sessionId: 'a1',
      rubric: rubric(next),
      before: rubric(prev),
      quiz: edited(next),
    });

  it.each([
    ['no recorded maximum', { pointsAwarded: 3 }],
    [
      'a maximum the rubric never had',
      { pointsAwarded: 3, pointsMax: 9, paperScore: { scanId: 'x', score: 3 } },
    ],
  ])(
    'leaves a typed score with %s alone through any number of edits',
    async (_name, grade) => {
      seedSession('a1');
      setResponse({ grading: { w1: grade } });
      await editFrom(2, 5);
      expect(response('a1').grading.w1).toEqual(grade);
      await editFrom(5, 8);
      expect(response('a1').grading.w1).toEqual(grade);
      await editFrom(8, 2);
      expect(response('a1').grading.w1).toEqual(grade);
    }
  );

  it('leaves a typed score alone when a failed save is retried', async () => {
    seedSession('a1');
    setResponse({ grading: { w1: { pointsAwarded: 3 } } });
    failRefreshFor.add('quiz_sessions/a1/responses/s1');
    await expect(editFrom(2, 5)).rejects.toThrow('offline');
    failRefreshFor.clear();
    await editFrom(5, 5);
    expect(response('a1').grading.w1).toEqual({ pointsAwarded: 3 });
  });

  it('returns a recorded typed score to where it started when an edit is undone', async () => {
    seedSession('a1');
    setResponse({ grading: { w1: { pointsAwarded: 3, pointsMax: 4 } } });
    await editFrom(2, 6);
    expect(response('a1').grading.w1.pointsAwarded).toBe(6);
    await editFrom(6, 2);
    expect(response('a1').grading.w1.pointsAwarded).toBe(3);
  });

  describe('a scanned score', () => {
    const scanned = {
      pointsAwarded: 3,
      pointsMax: 4,
      gradedBy: 't1',
      gradedAt: 1,
      paperScore: paperOutOf(3, 4),
    };
    const grading = () => response('a1').grading.w1;

    it('scales with an edit, and is counted', async () => {
      seedSession('a1');
      setResponse({ grading: { w1: scanned } });
      expect(
        await countRubricRecalculations({
          sessionId: 'a1',
          responses: [
            {
              key: 's1',
              response: response('a1') as unknown as QuizResponse,
            },
          ],
          rubric: rubric(6),
          before: rubric(2),
          quiz: edited(6),
        })
      ).toBe(1);
      await editFrom(2, 6);
      expect(grading()).toMatchObject({
        pointsAwarded: 6,
        pointsMax: 8,
        paperScore: { scanId: 'x', score: 6 },
      });
    });

    it('is exactly as imported once the edit is undone', async () => {
      seedSession('a1');
      setResponse({ grading: { w1: scanned } });
      await editFrom(2, 5);
      expect(grading().pointsAwarded).toBe(5.25);
      await editFrom(5, 2);
      expect(grading()).toEqual(scanned);
    });

    it('scales once when a failed save is retried', async () => {
      seedSession('a1');
      setResponse({ grading: { w1: scanned } });
      failRefreshFor.add('quiz_sessions/a1/responses/s1');
      await expect(editFrom(2, 5)).rejects.toThrow('offline');
      expect(grading()).toEqual(scanned);
      failRefreshFor.clear();
      await editFrom(5, 5);
      expect(grading()).toMatchObject({
        pointsAwarded: 5.25,
        paperScore: { score: 5.25 },
      });
      await editFrom(5, 5);
      expect(grading().pointsAwarded).toBe(5.25);
    });
  });

  describe('a score scaled between totals that do not divide evenly', () => {
    const total = (totalPoints: number): Rubric => ({
      ...rubric(2),
      totalPoints,
    });
    const quizAt = (points: number): QuizData => {
      const q = quizWith();
      return {
        ...q,
        questions: applyRubricEdit(q.questions, total(points)).questions,
      };
    };
    const move = (from: number, to: number) =>
      refreshRubricForSession({
        sessionId: 'a1',
        rubric: total(to),
        before: total(from),
        quiz: quizAt(to),
      });
    const seedAt = (points: number, grade: Record<string, unknown>) => {
      seedSession('a1', {
        publicQuestions: served().map((q) =>
          q.id === 'w1' ? { ...q, points, rubricSnapshot: total(points) } : q
        ),
      });
      setResponse({ grading: { w1: grade } });
    };
    const grading = () => response('a1').grading.w1;

    it('comes back exactly when the edit is undone', async () => {
      const typed = { pointsAwarded: 17, pointsMax: 30 };
      seedAt(30, typed);
      await move(30, 4);
      expect(grading()).toMatchObject({ pointsAwarded: 2.27, pointsMax: 4 });
      await move(4, 30);
      expect(grading()).toEqual(typed);
    });

    it('comes back exactly through several edits', async () => {
      const typed = { pointsAwarded: 17, pointsMax: 30 };
      seedAt(30, typed);
      await move(30, 4);
      await move(4, 7);
      expect(grading().pointsAwarded).toBe(3.97);
      await move(7, 30);
      expect(grading()).toEqual(typed);
    });

    it('brings back both the typed score and the paper score under it', async () => {
      const typed = {
        pointsAwarded: 17,
        pointsMax: 30,
        paperScore: paperOutOf(19, 30),
      };
      seedAt(30, typed);
      await move(30, 4);
      expect(grading()).toMatchObject({
        pointsAwarded: 2.27,
        paperScore: { score: 2.53 },
      });
      await move(4, 30);
      expect(grading()).toEqual(typed);
    });

    it('scales what is saved when it no longer matches the remembered score', async () => {
      seedAt(4, {
        pointsAwarded: 3,
        pointsMax: 4,
        scaledFrom: { points: 17, max: 30 },
      });
      await move(4, 30);
      expect(grading()).toMatchObject({ pointsAwarded: 22.5, pointsMax: 30 });
    });

    it('still comes back exactly after a comment in between', async () => {
      seedAt(30, { pointsAwarded: 17, pointsMax: 30 });
      await move(30, 4);
      setResponse({
        grading: { w1: commentOn(grading() as WrittenAnswerGrade, 4) },
      });
      await move(4, 30);
      expect(grading()).toMatchObject({
        pointsAwarded: 17,
        pointsMax: 30,
        overallComment: 'Nice',
      });
    });
  });

  const commentOn = (
    savedGrade: WrittenAnswerGrade,
    maxPoints: number,
    over: Partial<GradeDraft> = {}
  ): WrittenAnswerGrade => {
    const ctx: GradeDraftContext = {
      kind: 'text',
      captureUnavailable: false,
      maxPoints,
      rubricCriteriaCount: 0,
      teacherUid: 't1',
      answerText: 'Because',
      savedGrade,
      ...(savedGrade.paperScore ? { paperScore: savedGrade.paperScore } : {}),
    };
    const built = buildGradeFromDraft(
      {
        pointsInput: String(savedGrade.pointsAwarded),
        comment: 'Nice',
        annotations: [],
        rubricScores: savedGrade.rubricScores ?? [],
        pinnedTakeIndex: null,
        adjudication: 'none',
        ...over,
      },
      ctx
    );
    if (!built.ok) throw new Error(built.error);
    return JSON.parse(JSON.stringify(built.grade)) as WrittenAnswerGrade;
  };

  it('scales a student commented on after a failed save, when it is retried', async () => {
    seedSession('a1');
    const typed = {
      pointsAwarded: 2,
      pointsMax: 4,
      gradedBy: 't1',
      gradedAt: 1,
    };
    setResponse({ grading: { w1: typed } });
    failRefreshFor.add('quiz_sessions/a1/responses/s1');
    await expect(editFrom(2, 5)).rejects.toThrow('offline');
    failRefreshFor.clear();
    setResponse({ grading: { w1: commentOn(typed, 7) } });
    await editFrom(5, 5);
    expect(response('a1').grading.w1).toMatchObject({
      pointsAwarded: 3.5,
      pointsMax: 7,
      overallComment: 'Nice',
    });
    await editFrom(5, 5);
    expect(response('a1').grading.w1.pointsAwarded).toBe(3.5);
  });

  const failThenTypeSix = async (grade: WrittenAnswerGrade) => {
    seedSession('a1');
    setResponse({ grading: { w1: grade } });
    failRefreshFor.add('quiz_sessions/a1/responses/s1');
    await expect(editFrom(2, 6)).rejects.toThrow('offline');
    failRefreshFor.clear();
    return commentOn(grade, 8, { pointsInput: '6' });
  };

  it('scales a scanned score put back over a score typed after a failed save', async () => {
    const typed = await failThenTypeSix({
      pointsAwarded: 3,
      pointsMax: 4,
      gradedBy: 't1',
      gradedAt: 1,
      paperScore: paperOutOf(3, 4),
    });
    expect(typed).toMatchObject({ pointsAwarded: 6, pointsMax: 8 });
    const cleared = commentOn(typed, 8, {
      pointsInput: '3',
      paperRestored: true,
    });
    expect(cleared).toMatchObject({ pointsAwarded: 3, pointsMax: 4 });
    setResponse({ grading: { w1: cleared } });
    await editFrom(6, 6);
    expect(response('a1').grading.w1).toMatchObject({
      pointsAwarded: 6,
      pointsMax: 8,
      paperScore: { score: 6, max: 8 },
    });
    await editFrom(6, 6);
    expect(response('a1').grading.w1.pointsAwarded).toBe(6);
  });

  it('scales only the scanned score under a score typed after a failed save', async () => {
    const typed = await failThenTypeSix({
      pointsAwarded: 3,
      pointsMax: 4,
      gradedBy: 't1',
      gradedAt: 1,
      paperScore: paperOutOf(3, 4),
    });
    setResponse({ grading: { w1: typed } });
    await editFrom(6, 6);
    const after = response('a1').grading.w1 as WrittenAnswerGrade;
    expect(after).toMatchObject({
      pointsAwarded: 6,
      paperScore: { score: 6, max: 8 },
    });
    expect(commentOn(after, 8)).toMatchObject({ pointsMax: 8 });
  });

  it('never scales a scanned score with no recorded maximum, whatever is typed over it', async () => {
    seedSession('a1');
    const scanned = {
      pointsAwarded: 3,
      gradedBy: 't1',
      gradedAt: 1,
      paperScore: { scanId: 'x', score: 3 },
    };
    const typed = commentOn(scanned, 4, { pointsInput: '2' });
    setResponse({ grading: { w1: typed } });
    await editFrom(2, 6);
    const after = response('a1').grading.w1 as WrittenAnswerGrade;
    expect(after).toMatchObject({ pointsAwarded: 4, pointsMax: 8 });
    expect(after.paperScore).toEqual({ scanId: 'x', score: 3 });
    const cleared = commentOn(after, 8, {
      pointsInput: '3',
      paperRestored: true,
    });
    expect(cleared.pointsAwarded).toBe(3);
    expect(cleared).not.toHaveProperty('pointsMax');
  });

  describe('a paper score saved with no maximum', () => {
    const old = {
      pointsAwarded: 3,
      pointsMax: 4,
      gradedBy: 't1',
      gradedAt: 1,
      paperScore: { scanId: 'x', score: 3 },
    };
    const grading = () => response('a1').grading.w1 as WrittenAnswerGrade;
    const seedGrade = (grade: Record<string, unknown>) => {
      seedSession('a1');
      setResponse({ grading: { w1: grade } });
    };

    it('moves with the equal score above it, once', async () => {
      seedGrade(old);
      await editFrom(2, 6);
      const moved = {
        pointsAwarded: 6,
        pointsMax: 8,
        paperScore: {
          scanId: 'x',
          score: 6,
          max: 8,
          bubbled: { points: 3, max: 4 },
        },
      };
      expect(grading()).toMatchObject(moved);
      await editFrom(6, 6);
      expect(grading()).toMatchObject(moved);
      await editFrom(6, 9);
      expect(grading()).toMatchObject({
        pointsAwarded: 8.25,
        paperScore: { score: 8.25, max: 11 },
      });
    });

    it('returns to the same score when the edit is undone', async () => {
      seedGrade(old);
      await editFrom(2, 5);
      expect(grading()).toMatchObject({
        pointsAwarded: 5.25,
        paperScore: { score: 5.25 },
      });
      await editFrom(5, 2);
      expect(grading()).toEqual({ ...old, paperScore: paperOutOf(3, 4) });
    });

    it('keeps the first bubbled score when the grade was already scaled', async () => {
      seedGrade({
        ...old,
        pointsAwarded: 2.27,
        scaledFrom: { points: 17, max: 30 },
        paperScore: { scanId: 'x', score: 2.27 },
      });
      await editFrom(2, 6);
      expect(grading()).toMatchObject({
        pointsAwarded: 4.53,
        paperScore: { score: 4.53, bubbled: { points: 17, max: 30 } },
      });
    });

    it('comes back at the new total after a later override is cleared', async () => {
      seedGrade(old);
      await editFrom(2, 6);
      const typed = commentOn(grading(), 8, { pointsInput: '2' });
      expect(typed).toMatchObject({ pointsAwarded: 2, pointsMax: 8 });
      expect(
        commentOn(typed, 8, { pointsInput: '6', paperRestored: true })
      ).toMatchObject({
        pointsAwarded: 6,
        pointsMax: 8,
        scaledFrom: { points: 3, max: 4 },
      });
    });

    it.each([
      ['the score above it differs', { ...old, pointsAwarded: 2 }],
      [
        'the equal score records no maximum',
        {
          pointsAwarded: 3,
          gradedBy: 't1',
          gradedAt: 1,
          paperScore: old.paperScore,
        },
      ],
    ])('stays as it is when %s', async (_name, grade) => {
      seedGrade(grade);
      await editFrom(2, 6);
      expect(grading().paperScore).toEqual(old.paperScore);
    });
  });

  it('scales a scanned score under a typed score that has no maximum', async () => {
    seedSession('a1');
    setResponse({
      grading: { w1: { pointsAwarded: 2, paperScore: paperOutOf(3, 4) } },
    });
    await editFrom(2, 6);
    expect(response('a1').grading.w1).toEqual({
      pointsAwarded: 2,
      paperScore: {
        scanId: 'x',
        score: 6,
        max: 8,
        bubbled: { points: 3, max: 4 },
      },
    });
  });

  it('ignores a paper maximum an older tab left behind', async () => {
    seedSession('a1');
    const stale = { ...paperOutOf(3, 4), score: 1.5 };
    setResponse({
      grading: { w1: { pointsAwarded: 2, pointsMax: 4, paperScore: stale } },
    });
    await editFrom(2, 6);
    expect(response('a1').grading.w1).toMatchObject({
      pointsAwarded: 4,
      paperScore: stale,
    });
  });

  it('leaves a score typed after a failed save alone when it is retried', async () => {
    seedSession('a1');
    const typed = {
      pointsAwarded: 2,
      pointsMax: 4,
      gradedBy: 't1',
      gradedAt: 1,
    };
    setResponse({ grading: { w1: typed } });
    failRefreshFor.add('quiz_sessions/a1/responses/s1');
    await expect(editFrom(2, 5)).rejects.toThrow('offline');
    failRefreshFor.clear();
    setResponse({
      grading: { w1: commentOn(typed, 7, { pointsInput: '6' }) },
    });
    await editFrom(5, 5);
    expect(response('a1').grading.w1).toMatchObject({
      pointsAwarded: 6,
      pointsMax: 7,
    });
  });

  it('leaves a score with no recorded maximum as typed after a comment', async () => {
    seedSession('a1');
    const typed = { pointsAwarded: 3, gradedBy: 't1', gradedAt: 1 };
    setResponse({ grading: { w1: commentOn(typed, 4) } });
    await editFrom(2, 5);
    expect(response('a1').grading.w1.pointsAwarded).toBe(3);
    expect(response('a1').grading.w1).not.toHaveProperty('pointsMax');
  });

  it('leaves a student graded with their own swapped rubric alone', async () => {
    seedSession('a1');
    const swapped = {
      pointsAwarded: 3,
      pointsMax: 4,
      rubricScores: [{ criterionId: 'swap', levelId: 's1', points: 3 }],
    };
    setResponse({ grading: { w1: swapped } });
    await editFrom(2, 5);
    await editFrom(5, 2);
    expect(response('a1').grading.w1).toEqual(swapped);
  });

  it('counts a typed score the session still serves at another total', async () => {
    seedSession('a1');
    setResponse({ grading: { w1: { pointsAwarded: 3, pointsMax: 4 } } });
    const count = await countRubricRecalculations({
      sessionId: 'a1',
      responses: [
        {
          key: 's1',
          response: store.get(
            'quiz_sessions/a1/responses/s1'
          ) as unknown as QuizResponse,
        },
      ],
      rubric: rubric(12),
      before: rubric(5),
      quiz: edited(12),
    });
    expect(count).toBe(1);
    await editFrom(5, 12);
    expect(response('a1').grading.w1.pointsAwarded).toBe(10.5);
  });

  it('writes nothing once the session already serves the new points', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_797_696_256_414);
    seedSession('a1');
    await rescore();
    const after = JSON.stringify([...store.entries()]);
    await rescore();
    now.mockRestore();
    expect(JSON.stringify([...store.entries()])).toBe(after);
  });

  it('writes nothing for a label-only edit', async () => {
    seedSession('a1');
    const relabeled = rubric(2);
    relabeled.criteria[0].levels[1].label = 'Strong';
    const before = JSON.stringify([...store.entries()]);
    await rescore(relabeled);
    expect(JSON.stringify([...store.entries()])).toBe(before);
  });

  it('gives PLC the refreshed published score ahead of its own math', async () => {
    seedSession('a1');
    setResponse({ grading: { w1: { pointsAwarded: 2, pointsMax: 4 } } });
    await rescore();
    const session = store.get('quiz_sessions/a1') as {
      publicQuestions: unknown[];
    };
    const key = store.get(KEY('a1'))?.questions as unknown[];
    const agg = computeAssessmentAggregate({
      assessmentId: 'p1',
      title: 'Unit',
      kind: 'quiz',
      groupQuestions: resolveGroupQuestions(
        null,
        session.publicQuestions,
        [],
        key
      ),
      sessions: [
        {
          id: 'a1',
          teacherUid: 't1',
          teacherName: 'T',
          publicQuestions: session.publicQuestions,
          scorePublishedAt: 1,
          responses: [
            {
              studentUid: 's1',
              answers: [{ questionId: 'w1', answer: 'Because', answeredAt: 1 }],
              score: response('a1').score,
            },
          ],
        },
      ],
    });
    expect(response('a1').score).toBe(56);
    expect(agg.teamAveragePercent).toBe(56);
  });

  it('feeds PLC and gradebook scoring the refreshed points', async () => {
    seedSession('a1');
    await refreshRubricForSession({
      sessionId: 'a1',
      rubric: rubric(5),
      before: rubric(2),
      quiz: edited(5),
    });
    const session = store.get('quiz_sessions/a1') as {
      publicQuestions: unknown[];
    };
    const key = store.get(KEY('a1'))?.questions as unknown[];
    const groupQuestions = resolveGroupQuestions(
      null,
      session.publicQuestions,
      [],
      key
    );
    expect(groupQuestions.find((q) => q.id === 'w1')?.points).toBe(7);
    expect(keyQuestions(key, [], session.publicQuestions)[0].points).toBe(7);
    const agg = computeAssessmentAggregate({
      assessmentId: 'p1',
      title: 'Unit',
      kind: 'quiz',
      groupQuestions,
      sessions: [
        {
          id: 'a1',
          teacherUid: 't1',
          teacherName: 'T',
          publicQuestions: session.publicQuestions,
          scorePublishedAt: null,
          responses: [
            {
              studentUid: 's1',
              answers: [{ questionId: 'w1', answer: 'Because', answeredAt: 1 }],
              score: null,
              manualGrades: {
                w1: { pointsAwarded: 7, scoredCriterionIds: ['c1', 'c2'] },
              },
            },
          ],
        },
      ],
    });
    expect(agg.perQuestion.find((q) => q.questionId === 'w1')).toMatchObject({
      pointsEarned: 7,
      pointsPossible: 7,
    });
  });
});

const drive = new Map<string, QuizData>();
const frozenCopies = {
  load: (id: string) =>
    Promise.resolve(structuredClone(drive.get(id) as QuizData)),
  save: vi.fn((quiz: QuizData, id: string) => {
    drive.set(id, quiz);
    return Promise.resolve(id);
  }),
};
const drawnCopy = (ids: string[]): QuizData => ({
  ...quizWith(),
  questions: quizWith().questions.filter((q) => ids.includes(q.id)),
});

describe('refreshRubricForSession with earlier attempts', () => {
  const COPY = (n: number) => `quiz_sessions/a1/responses/s1/attempts/${n}`;
  const grade = (path: string, key = 'w1') =>
    (
      store.get(path) as {
        grading: Record<string, { pointsAwarded: number }>;
      }
    ).grading[key];
  const seedRetake = (extra: Record<string, unknown> = {}) => {
    seedSession('a1');
    const live = {
      ...store.get('quiz_sessions/a1/responses/s1'),
      completedAttempts: 2,
    };
    store.set('quiz_sessions/a1/responses/s1', { ...live, ...extra });
    store.set(COPY(1), { ...live, n: 1, closed: true });
    store.set(COPY(2), { ...live, n: 2 });
  };
  const run = (quiz = edited(5)) =>
    refreshRubricForSession({
      sessionId: 'a1',
      rubric: rubric(5),
      before: rubric(2),
      quiz,
    });
  beforeEach(() => {
    recomputeScores.mockReset();
    recomputeScores.mockResolvedValue(undefined);
  });

  it('rescores a closed attempt and leaves the open copy to the server', async () => {
    seedRetake();
    const open = store.get(COPY(2));
    await run();
    expect(grade(COPY(1)).pointsAwarded).toBe(7);
    expect(store.get(COPY(2))).toBe(open);
    expect(recomputeScores).toHaveBeenCalledWith('a1', ['w1']);
  });

  it('rescores attempts while a retake is in progress', async () => {
    seedRetake({
      status: 'in-progress',
      completedAttempts: 1,
      score: null,
      grading: undefined,
    });
    await run();
    expect(grade(COPY(1)).pointsAwarded).toBe(7);
  });

  it('changes nothing on a second save', async () => {
    seedRetake();
    await run();
    const after = store.get(COPY(1));
    await run();
    expect(store.get(COPY(1))).toBe(after);
    recomputeScores.mockClear();
    await refreshRubricForSession({
      sessionId: 'a1',
      rubric: rubric(5),
      before: rubric(5),
      quiz: edited(5),
    });
    expect(store.get(COPY(1))).toBe(after);
    expect(recomputeScores).not.toHaveBeenCalled();
  });

  it('keeps an ungraded attempt ungraded', async () => {
    seedRetake();
    store.set(COPY(1), { studentUid: 's1', n: 1, closed: true, answers: [] });
    const before = store.get(COPY(1));
    await run();
    expect(store.get(COPY(1))).toBe(before);
    expect(recomputeScores).toHaveBeenCalledOnce();
  });

  it('retries the saved scores after a partly failed save', async () => {
    seedRetake();
    recomputeScores.mockRejectedValueOnce(new Error('offline'));
    await expect(run()).rejects.toThrow('offline');
    expect(grade(COPY(1)).pointsAwarded).toBe(7);
    await refreshRubricForSession({
      sessionId: 'a1',
      rubric: rubric(5),
      before: rubric(5),
      quiz: edited(5),
    });
    expect(recomputeScores).toHaveBeenCalledTimes(2);
    expect(grade(COPY(1)).pointsAwarded).toBe(7);
  });

  it('rescores the other students when one attempt fails', async () => {
    seedRetake();
    store.set('quiz_sessions/a1/responses/s2', {
      ...store.get('quiz_sessions/a1/responses/s1'),
      studentUid: 's2',
    });
    const other = 'quiz_sessions/a1/responses/s2/attempts/1';
    store.set(other, { ...store.get(COPY(1)), studentUid: 's2' });
    failRefreshFor.add(COPY(1));
    await expect(run()).rejects.toThrow('offline');
    expect(grade(other).pointsAwarded).toBe(7);
  });

  it('counts each student whose live or saved grade would change once', async () => {
    seedRetake();
    const count = () =>
      countRubricRecalculations({
        sessionId: 'a1',
        responses: [
          {
            key: 's1',
            response: store.get(
              'quiz_sessions/a1/responses/s1'
            ) as unknown as QuizResponse,
          },
        ],
        rubric: rubric(5),
        before: rubric(2),
        quiz: edited(5),
      });
    expect(await count()).toBe(1);
    store.set('quiz_sessions/a1/responses/s1', {
      ...store.get('quiz_sessions/a1/responses/s1'),
      grading: undefined,
    });
    expect(await count()).toBe(1);
    store.set(COPY(1), { ...store.get(COPY(1)), closed: false });
    expect(await count()).toBe(0);
  });

  it('scales a typed score on an earlier attempt and counts it', async () => {
    seedRetake();
    store.set(COPY(1), {
      ...store.get(COPY(1)),
      grading: { w1: { pointsAwarded: 2, pointsMax: 4 } },
    });
    store.set('quiz_sessions/a1/responses/s1', {
      ...store.get('quiz_sessions/a1/responses/s1'),
      grading: undefined,
    });
    expect(
      await countRubricRecalculations({
        sessionId: 'a1',
        responses: [
          {
            key: 's1',
            response: store.get(
              'quiz_sessions/a1/responses/s1'
            ) as unknown as QuizResponse,
          },
        ],
        rubric: rubric(5),
        before: rubric(2),
        quiz: edited(5),
      })
    ).toBe(1);
    await run();
    expect(grade(COPY(1)).pointsAwarded).toBe(3.5);
  });

  it('asks for no recompute when nobody has an earlier attempt', async () => {
    seedSession('a1');
    await run();
    expect(recomputeScores).not.toHaveBeenCalled();
  });

  it.each([
    ['its own criteria', 'x1'],
    ['the same criteria as a copy of the rubric', 'c1'],
  ])(
    'leaves a grade from another rubric with %s alone',
    async (_name, criterionId) => {
      const other = {
        pointsAwarded: 2,
        rubricScores: [{ criterionId, levelId: 'l2', points: 2 }],
      };
      seedRetake();
      for (const path of ['quiz_sessions/a1/responses/s1', COPY(1)])
        store.set(path, {
          ...store.get(path),
          grading: {
            ...(store.get(path) as { grading: object }).grading,
            w2: other,
          },
        });
      const base = edited(5);
      await run({
        ...base,
        questions: [
          ...base.questions,
          {
            ...base.questions[0],
            id: 'w2',
            rubricId: 'r2',
            rubricSnapshot: { ...rubric(2), id: 'r2' },
          },
        ],
      });
      for (const path of ['quiz_sessions/a1/responses/s1', COPY(1)]) {
        expect(grade(path, 'w1').pointsAwarded).toBe(7);
        expect(grade(path, 'w2')).toEqual(other);
      }
    }
  );
});

describe('writeRubricToFrozenCopy', () => {
  beforeEach(() => {
    drive.clear();
    frozenCopies.save.mockClear();
  });

  it('keeps the new total on reload and the next publish, and no other library edit', async () => {
    const frozen = quizWith();
    drive.set('frozen', frozen);
    const library = edited(5);
    library.questions[1] = { ...library.questions[1], text: 'Reworded' };
    drive.set('library', library);
    expect(
      await writeRubricToFrozenCopy('frozen', rubric(5), frozenCopies)
    ).toBe(true);
    const deps = {
      loadQuizData: (id: string) => Promise.resolve(drive.get(id) as QuizData),
      loadBankContentsForQuiz: () => Promise.resolve(new Map()),
    };
    const reloaded = await loadAssignmentAnswerKeyQuiz(
      'library',
      'frozen',
      deps,
      keyFixOptionsFor({ frozenDriveFileId: 'frozen' })
    );
    expect(reloaded.questions[0].points).toBe(7);
    expect(reloaded.questions[0].rubricSnapshot).toEqual(rubric(5));
    expect(reloaded.questions[1].text).toBe('Pick');
    const nextPublishKey = mergeScoreOnSubmitKey(
      [{ id: 'w1', type: 'free-response', points: 4, correctAnswer: '' }],
      reloaded.questions
    ) as Array<{ points: number }>;
    expect(nextPublishKey[0].points).toBe(7);
  });

  it('throws when the copy could not be patched in place, so nothing runs ahead of it', async () => {
    drive.set('frozen', quizWith());
    await expect(
      writeRubricToFrozenCopy('frozen', rubric(5), {
        ...frozenCopies,
        save: () => Promise.reject(new Error('403')),
      })
    ).rejects.toThrow();
    await expect(
      writeRubricToFrozenCopy('frozen', rubric(5), {
        ...frozenCopies,
        save: () => Promise.resolve('a-new-file'),
      })
    ).rejects.toThrow();
  });

  it('writes a label-only edit into the copy once', async () => {
    drive.set('frozen', quizWith());
    const relabeled = rubric(2);
    relabeled.criteria[0].levels[1].label = 'Strong';
    await writeRubricToFrozenCopy('frozen', relabeled, frozenCopies);
    expect(frozenCopies.save).toHaveBeenCalledOnce();
    expect(
      drive.get('frozen')?.questions[0].rubricSnapshot?.criteria[0].levels[1]
        .label
    ).toBe('Strong');
  });

  it('leaves a copy without the question alone', async () => {
    drive.set('drawn', drawnCopy(['m1']));
    expect(
      await writeRubricToFrozenCopy('drawn', rubric(5), frozenCopies)
    ).toBe(false);
    expect(frozenCopies.save).not.toHaveBeenCalled();
  });
});

describe('refreshRubricPeers', () => {
  const assignment = (id: string, extra: Partial<QuizAssignment> = {}) =>
    ({
      id,
      quizId: 'quiz1',
      teacherUid: 't1',
      status: 'active',
      ...extra,
    }) as QuizAssignment;
  const run = (
    assignments: QuizAssignment[],
    extra: {
      rubric?: Rubric;
      before?: Rubric;
      activeAssignmentId?: string;
    } = {}
  ) =>
    refreshRubricPeers(assignments, {
      quizId: 'quiz1',
      libraryDriveFileId: 'library',
      teacherUid: 't1',
      rubric: rubric(5),
      before: rubric(2),
      frozenCopies,
      loadGradingQuiz: (a) =>
        Promise.resolve(
          a.resolvedDriveFileId || a.frozenDriveFileId
            ? (drive.get(
                (a.resolvedDriveFileId ?? a.frozenDriveFileId) as string
              ) as QuizData)
            : edited(5)
        ),
      ...extra,
    });
  beforeEach(() => {
    drive.clear();
    frozenCopies.save.mockClear();
    drive.set('library', edited(5));
  });

  it('refreshes every other assignment of the quiz: live, ended and frozen', async () => {
    for (const id of [
      'active',
      'p2',
      'paused',
      'ended',
      'frozen',
      'drawn',
      'other',
    ])
      seedSession(id);
    drive.set('f1', quizWith());
    drive.set('d1', quizWith());
    const ok = await run(
      [
        assignment('active'),
        assignment('p2'),
        assignment('paused', { status: 'paused' }),
        assignment('ended', { status: 'inactive' }),
        assignment('frozen', { frozenDriveFileId: 'f1' }),
        assignment('drawn', { resolvedDriveFileId: 'd1' }),
        assignment('other', { quizId: 'quiz2' }),
      ],
      { activeAssignmentId: 'active' }
    );
    expect(ok).toBe(true);
    for (const id of ['p2', 'paused', 'ended', 'frozen', 'drawn']) {
      expect(points(id)).toBe(7);
      expect(response(id).scorePoints.possible).toBe(8);
    }
    expect(drive.get('f1')?.questions[0].points).toBe(7);
    expect(drive.get('d1')?.questions[0].points).toBe(7);
    for (const id of ['active', 'other']) {
      expect(points(id)).toBe(4);
      expect(response(id).grading.w1.pointsAwarded).toBe(4);
    }
  });

  it('skips a bank draw that never dealt the question', async () => {
    seedSession('drawn');
    drive.set('d1', drawnCopy(['m1']));
    expect(
      await run([assignment('drawn', { resolvedDriveFileId: 'd1' })])
    ).toBe(true);
    expect(points('drawn')).toBe(4);
    expect(frozenCopies.save).not.toHaveBeenCalled();
  });

  it('leaves the frozen copy of a peer whose session was deleted alone', async () => {
    drive.set('f1', quizWith());
    expect(await run([assignment('gone', { frozenDriveFileId: 'f1' })])).toBe(
      true
    );
    expect(frozenCopies.save).not.toHaveBeenCalled();
    expect(drive.get('f1')?.questions[0].points).toBe(4);
  });

  it('rescores a reverted peer without rewriting its frozen copy', async () => {
    seedSession('frozen');
    store.set('quiz_sessions/frozen/responses/s1', {
      ...store.get('quiz_sessions/frozen/responses/s1'),
      grading: {
        w1: {
          pointsAwarded: 7,
          rubricScores: [
            { criterionId: 'c1', levelId: 'l2', points: 5 },
            { criterionId: 'c2', levelId: 'l3', points: 2 },
          ],
        },
      },
    });
    drive.set('f1', quizWith());
    expect(
      await run([assignment('frozen', { frozenDriveFileId: 'f1' })], {
        rubric: rubric(2),
        before: rubric(5),
      })
    ).toBe(true);
    expect(frozenCopies.save).not.toHaveBeenCalled();
    expect(response('frozen').grading.w1.pointsAwarded).toBe(4);
    expect(
      store.get('quiz_sessions/frozen')?.rubricRefreshedAt
    ).toBeUndefined();
  });

  it('does nothing for a label-only edit', async () => {
    seedSession('p2');
    drive.set('f1', quizWith());
    const relabeled = rubric(2);
    relabeled.criteria[0].levels[1].label = 'Strong';
    const before = JSON.stringify([...store.entries()]);
    expect(
      await run(
        [assignment('p2'), assignment('frozen', { frozenDriveFileId: 'f1' })],
        { rubric: relabeled }
      )
    ).toBe(true);
    expect(JSON.stringify([...store.entries()])).toBe(before);
    expect(frozenCopies.save).not.toHaveBeenCalled();
  });

  it('skips the Firestore refresh of a frozen peer whose copy did not save', async () => {
    seedSession('frozen');
    drive.set('f1', quizWith());
    const ok = await refreshRubricPeers(
      [assignment('frozen', { frozenDriveFileId: 'f1' })],
      {
        quizId: 'quiz1',
        libraryDriveFileId: 'library',
        teacherUid: 't1',
        rubric: rubric(5),
        before: rubric(2),
        frozenCopies: { ...frozenCopies, save: () => Promise.resolve('other') },
        loadGradingQuiz: () => Promise.resolve(edited(5)),
      }
    );
    expect(ok).toBe(false);
    expect(points('frozen')).toBe(4);
    expect(response('frozen').grading.w1.pointsAwarded).toBe(4);
    expect(
      store.get('quiz_sessions/frozen')?.rubricRefreshedAt
    ).toBeUndefined();
  });

  it('repairs a peer that failed once when the edit is saved again', async () => {
    seedSession('p2');
    failRefreshFor.add('p2');
    expect(await run([assignment('p2')])).toBe(false);
    expect(points('p2')).toBe(4);
    failRefreshFor.clear();
    expect(
      await refreshRubricPeers([assignment('p2')], {
        quizId: 'quiz1',
        libraryDriveFileId: 'library',
        teacherUid: 't1',
        rubric: rubric(5),
        before: rubric(5),
        frozenCopies,
        loadGradingQuiz: () => Promise.resolve(edited(5)),
      })
    ).toBe(true);
    expect(points('p2')).toBe(7);
    expect(response('p2').grading.w1.pointsAwarded).toBe(7);
    expect(response('p2').scorePoints.possible).toBe(8);
  });

  describe('rubricPeerRecalculations', () => {
    const students = (
      assignments: QuizAssignment[],
      extra: Partial<Parameters<typeof rubricPeerRecalculations>[1]> = {}
    ) =>
      rubricPeerRecalculations(assignments, {
        quizId: 'quiz1',
        libraryDriveFileId: 'library',
        teacherUid: 't1',
        rubric: rubric(5),
        before: rubric(2),
        frozenCopies,
        loadGradingQuiz: (a) =>
          Promise.resolve(
            drive.get(a.resolvedDriveFileId ?? 'library') as QuizData
          ),
        ...extra,
      });
    const grade = (
      id: string,
      key: string,
      w1: Record<string, unknown>,
      extra: Record<string, unknown> = {}
    ) =>
      store.set(`quiz_sessions/${id}/responses/${key}`, {
        ...store.get(`quiz_sessions/${id}/responses/s1`),
        grading: { w1 },
        ...extra,
      });

    it('lists each student on another assignment whose score would change', async () => {
      for (const id of ['active', 'p2', 'p3', 'other']) seedSession(id);
      grade('p2', 's2', { pointsAwarded: 2, pointsMax: 4 });
      grade('p2', 's3', { pointsAwarded: 3 });
      grade('p3', 's4', {
        pointsAwarded: 3,
        pointsMax: 4,
        paperScore: { scanId: 'x', score: 3 },
      });
      const all = [
        assignment('active'),
        assignment('p2'),
        assignment('p3'),
        assignment('other', { quizId: 'quiz2' }),
        assignment('gone'),
      ];
      const before = JSON.stringify([...store.entries()]);
      const keys = await students(all, { activeAssignmentId: 'active' });
      expect([...new Set(keys)].sort()).toEqual(['s1', 's2', 's4']);
      expect(JSON.stringify([...store.entries()])).toBe(before);
      expect(frozenCopies.save).not.toHaveBeenCalled();
      await run(all, { activeAssignmentId: 'active' });
      expect(await students(all, { activeAssignmentId: 'active' })).toEqual([]);
    });

    it('skips a bank draw that never dealt the question', async () => {
      seedSession('drawn');
      drive.set('d1', drawnCopy(['m1']));
      expect(
        await students([assignment('drawn', { resolvedDriveFileId: 'd1' })])
      ).toEqual([]);
    });

    it('lists a student whose earlier attempt would change', async () => {
      seedSession('p2');
      grade('p2', 's1', { pointsAwarded: 3 }, { completedAttempts: 2 });
      store.set('quiz_sessions/p2/responses/s1/attempts/1', {
        grading: { w1: { pointsAwarded: 2, pointsMax: 4 } },
        closed: true,
      });
      expect(await students([assignment('p2')])).toEqual(['s1']);
    });

    it('reads four assignments at a time', async () => {
      const ids = Array.from({ length: 9 }, (_, i) => `n${i}`);
      ids.forEach((id) => seedSession(id));
      let open = 0;
      let most = 0;
      await students(
        ids.map((id) => assignment(id)),
        {
          loadGradingQuiz: async () => {
            most = Math.max(most, ++open);
            await new Promise((resolve) => setTimeout(resolve, 1));
            open--;
            return edited(5);
          },
        }
      );
      expect(most).toBe(4);
    });

    it('stops the save when Firestore is offline', async () => {
      seedSession('p2');
      seedSession('p3');
      await expect(
        students([assignment('p2'), assignment('p3')], {
          loadGradingQuiz: (a) =>
            a.id === 'p2'
              ? Promise.reject(
                  Object.assign(new Error('x'), { code: 'unavailable' })
                )
              : Promise.resolve(edited(5)),
        })
      ).rejects.toThrow('The rubric could not be saved.');
    });

    describe('when Drive fails', () => {
      const answer =
        (status: number, reason = '') =>
        () =>
          Promise.resolve(
            new Response(JSON.stringify({ error: { errors: [{ reason }] } }), {
              status,
            })
          );
      const countWith = (fetchQuiz: () => Promise<Response>) => {
        vi.stubGlobal('fetch', vi.fn(fetchQuiz));
        const drive = new QuizDriveService('t');
        seedSession('p2');
        seedSession('p3');
        return students([assignment('p2'), assignment('p3')], {
          loadGradingQuiz: (a) =>
            a.id === 'p2' ? drive.loadQuiz('file') : Promise.resolve(edited(5)),
        });
      };
      beforeEach(() => resetDriveRequestStateForTests());
      afterEach(() => vi.unstubAllGlobals());

      it.each([
        ['access has expired', answer(401)],
        ['requests are limited', answer(429)],
        ['the user is over a rate limit', answer(403, 'userRateLimitExceeded')],
        ['Drive is down', answer(503)],
        [
          'the request times out',
          () => Promise.reject(new DOMException('Aborted', 'AbortError')),
        ],
        [
          'the network drops',
          () => Promise.reject(new TypeError('Failed to fetch')),
        ],
      ])('stops the save when %s', async (_name, fetchQuiz) => {
        await expect(countWith(fetchQuiz)).rejects.toThrow(
          'The rubric could not be saved.'
        );
      });

      it.each([
        ['is gone', answer(404)],
        ['is no longer shared', answer(403, 'insufficientFilePermissions')],
      ])('leaves out an assignment whose file %s', async (_name, fetchQuiz) => {
        expect(await countWith(fetchQuiz)).toEqual(['s1']);
      });
    });

    it('leaves out an assignment it cannot read and keeps the rest', async () => {
      seedSession('p2');
      seedSession('p3');
      const keys = await students([assignment('p2'), assignment('p3')], {
        loadGradingQuiz: (a) =>
          a.id === 'p2'
            ? Promise.reject(new Error('404'))
            : Promise.resolve(edited(5)),
      });
      expect(keys).toEqual(['s1']);
    });
  });

  it('reports a failed peer without stopping the others', async () => {
    seedSession('p2');
    seedSession('p3');
    failRefreshFor.add('p2');
    expect(await run([assignment('p2'), assignment('p3')])).toBe(false);
    expect(response('p2').grading.w1.pointsAwarded).toBe(7);
    expect(response('p3').scorePoints.possible).toBe(8);
  });
});

describe('saveRubricThenRescore', () => {
  it('rescores after a save that partly failed, then surfaces the failure', async () => {
    const rescore = vi.fn(() => Promise.resolve());
    await expect(
      saveRubricThenRescore(
        () => Promise.reject(new RubricSavedError('scores')),
        rescore
      )
    ).rejects.toThrow('scores');
    expect(rescore).toHaveBeenCalledOnce();
  });
});

const unrubricked = (): QuizPublicQuestion[] =>
  [
    {
      id: 'w1',
      type: 'free-response',
      text: 'Explain.',
      timeLimit: 0,
      points: 4,
    },
    { id: 'm1', type: 'MC', text: 'Pick', timeLimit: 0, choices: ['a', 'b'] },
  ] as unknown as QuizPublicQuestion[];

describe('fitRubricToPoints', () => {
  it('scores a rubric out of the question points', () => {
    expect(fitRubricToPoints(rubric(5), 4)?.totalPoints).toBe(4);
  });

  it('leaves a rubric that already totals the question points', () => {
    const r = rubric(2);
    expect(fitRubricToPoints(r, 4)).toBe(r);
  });

  it('refuses points that are not a whole number of 1 or more', () => {
    expect(fitRubricToPoints(rubric(2), 0.5)).toBeNull();
    expect(fitRubricToPoints(rubric(2), 0)).toBeNull();
  });
});

describe('attachRubricToQuestion', () => {
  const attach = (q: QuizData['questions'][number]) => ({
    ...q,
    rubricId: 'r1',
    rubricSnapshot: rubric(2),
  });

  it('attaches to the written question only and keeps its points', () => {
    const quiz = quizWith();
    const bare = quiz.questions.map(
      ({ rubricId: _id, rubricSnapshot: _snap, ...q }) => q
    ) as QuizData['questions'];
    const { questions, changed } = attachRubricToQuestion(
      bare,
      'w1',
      attach,
      'r1'
    );
    expect(changed).toBe(true);
    expect(questions[0].rubricSnapshot?.id).toBe('r1');
    expect(questions[0].points).toBe(4);
    expect(questions[1]).toBe(bare[1]);
  });

  it('does nothing when the question already holds this rubric', () => {
    const quiz = quizWith();
    const { changed, questions } = attachRubricToQuestion(
      quiz.questions,
      'w1',
      attach,
      'r1'
    );
    expect(changed).toBe(false);
    expect(questions[0]).toBe(quiz.questions[0]);
  });

  it('refuses a question that holds another rubric', () => {
    expect(() =>
      attachRubricToQuestion(quizWith().questions, 'w1', attach, 'other')
    ).toThrow(RubricAlreadyAttachedError);
  });

  it('never attaches to a question that is not written', () => {
    const { changed } = attachRubricToQuestion(
      quizWith().questions,
      'm1',
      attach,
      'r1'
    );
    expect(changed).toBe(false);
  });
});

describe('attachRubricToPublicQuestions', () => {
  it('serves the rubric hidden, without examples, at the same points', () => {
    const { questions, changed } = attachRubricToPublicQuestions(
      unrubricked(),
      'w1',
      { ...rubric(5, true), totalPoints: 4 }
    );
    expect(changed).toBe(true);
    expect(questions[0].points).toBe(4);
    expect(questions[0].rubricHidden).toBe(true);
    expect(questions[0].rubricSnapshot?.id).toBe('r1');
    expect(JSON.stringify(questions[0].rubricSnapshot)).not.toContain('secret');
  });
});

describe('modified wording kept in level docs', () => {
  const LEVEL1 = 'quiz_sessions/a1/modified/level1';
  const LEVEL2 = 'quiz_sessions/a1/modified/level2';
  const easier: Rubric = { ...rubric(2), id: 'r2' };
  const seedHidden = () => {
    seedSession('a1', { modifiedHidden: true });
    store.set(LEVEL1, {
      questions: [
        { id: 'w1', modifiedText: 'Easier', modifiedRubricSnapshot: easier },
      ],
    });
    store.set(LEVEL2, {
      questions: [
        {
          id: 'w1',
          modifiedLevel2: { text: 'Easiest', rubricSnapshot: easier },
        },
      ],
    });
  };
  const publicJson = () =>
    JSON.stringify(store.get('quiz_sessions/a1')?.publicQuestions);

  it('re-points a modified rubric in both levels without publishing it', async () => {
    seedHidden();
    await refreshAssignmentRubric({
      sessionId: 'a1',
      rubric: { ...rubric(6), id: 'r2' },
    });
    expect(JSON.stringify(store.get(LEVEL1))).toContain('"points":6');
    expect(JSON.stringify(store.get(LEVEL1))).toContain('Easier');
    expect(JSON.stringify(store.get(LEVEL2))).toContain('"points":6');
    expect(publicJson()).not.toMatch(/modified|Easie|"r2"/);
  });

  it('takes the modified rubrics out of both levels when another rubric is attached', async () => {
    seedHidden();
    await attachRubricToSession({
      sessionId: 'a1',
      questionId: 'w1',
      rubric: { ...rubric(5), id: 'r9' },
    });
    expect(store.get(LEVEL1)).toEqual({
      questions: [{ id: 'w1', modifiedText: 'Easier' }],
    });
    expect(store.get(LEVEL2)).toEqual({
      questions: [{ id: 'w1', modifiedLevel2: { text: 'Easiest' } }],
    });
    expect(publicJson()).not.toMatch(/modified|Easie|"r2"/);
  });

  it('writes no level doc for a quiz with no modified version', async () => {
    seedSession('a1');
    await refreshAssignmentRubric({ sessionId: 'a1', rubric: rubric(5) });
    expect(store.has(LEVEL1)).toBe(false);
  });
});

describe('attachRubricToSession', () => {
  it('serves the rubric on the session and leaves the server key alone', async () => {
    seedSession('a1', { publicQuestions: unrubricked() });
    const keyBefore = store.get(KEY('a1'));
    await attachRubricToSession({
      sessionId: 'a1',
      questionId: 'w1',
      rubric: { ...rubric(5), totalPoints: 4 },
    });
    const q = (
      store.get('quiz_sessions/a1')?.publicQuestions as QuizPublicQuestion[]
    )[0];
    expect(q.rubricSnapshot?.id).toBe('r1');
    expect(q.points).toBe(4);
    expect(typeof store.get('quiz_sessions/a1')?.rubricRefreshedAt).toBe(
      'number'
    );
    expect(store.get(KEY('a1'))).toBe(keyBefore);
  });

  it('writes the content doc of a per-period session', async () => {
    store.set('quiz_sessions/a1', {
      teacherUid: 't1',
      questionsInContent: true,
      publicQuestions: [],
    });
    store.set('quiz_sessions/a1/content/questions', {
      publicQuestions: unrubricked(),
    });
    await attachRubricToSession({
      sessionId: 'a1',
      questionId: 'w1',
      rubric: rubric(2),
    });
    const content = store.get('quiz_sessions/a1/content/questions');
    expect(
      (content?.publicQuestions as QuizPublicQuestion[])[0].rubricSnapshot?.id
    ).toBe('r1');
    expect(store.get('quiz_sessions/a1')?.publicQuestions).toEqual([]);
  });

  it('gives translated students the rubric so their question stays translated', () => {
    const input = unrubricked();
    (input[0] as { localized?: unknown }).localized = {
      es: { text: 'Explica.' },
    };
    const { questions } = attachRubricToPublicQuestions(input, 'w1', rubric(2));
    expect(questions[0].localized?.es?.text).toBe('Explica.');
    expect(questions[0].localized?.es?.rubricSnapshot?.id).toBe('r1');
  });

  it('replaces a rubric left served by an attach that did not finish', async () => {
    seedSession('a1');
    await attachRubricToSession({
      sessionId: 'a1',
      questionId: 'w1',
      rubric: { ...rubric(2), id: 'r2' },
    });
    const q = (
      store.get('quiz_sessions/a1')?.publicQuestions as QuizPublicQuestion[]
    )[0];
    expect(q.rubricSnapshot?.id).toBe('r2');
    expect(q.localized?.es?.rubricSnapshot?.id).toBe('r2');
  });

  it('fails when the question is not served or the session is gone', async () => {
    seedSession('a1', { publicQuestions: unrubricked() });
    await expect(
      attachRubricToSession({
        sessionId: 'a1',
        questionId: 'm1',
        rubric: rubric(2),
      })
    ).rejects.toThrow();
    await expect(
      attachRubricToSession({
        sessionId: 'gone',
        questionId: 'w1',
        rubric: rubric(2),
      })
    ).rejects.toThrow();
  });

  it('writes nothing when the rubric is already served', async () => {
    seedSession('a1', { publicQuestions: unrubricked() });
    await attachRubricToSession({
      sessionId: 'a1',
      questionId: 'w1',
      rubric: rubric(2),
    });
    const first = store.get('quiz_sessions/a1')?.rubricRefreshedAt;
    store.set('quiz_sessions/a1', {
      ...store.get('quiz_sessions/a1'),
      rubricRefreshedAt: undefined,
    });
    await attachRubricToSession({
      sessionId: 'a1',
      questionId: 'w1',
      rubric: rubric(2),
    });
    expect(typeof first).toBe('number');
    expect(store.get('quiz_sessions/a1')?.rubricRefreshedAt).toBeUndefined();
  });
});
