import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { serverTimestamp: vi.fn() },
  }),
}));
vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));
vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_opts: unknown, handler: () => Promise<void>) => handler,
}));
vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentWritten: (_opts: unknown, handler: unknown) => handler,
}));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

import * as admin from '../firebaseAdmin';
import {
  __resetGradeIndexEnabledCache,
  applyDocWrite,
  drainDirtySessions,
  recomputeSession,
} from './gradeIndex';
import { finalScorePushPlan } from './finalScorePush';
import { __setSessionRowDeps, sessionRowId } from './gradeSessionRow';
import { __resetSessionRosterCache } from './sessionRosters';
import { __setClassEnrollmentCheck } from './gradeProjection';
import { handleMarkWrite, handleRowWrite } from './gradeIndexTriggers';
import { RosterUnavailableError } from './rosterUnavailable';
import { uidForRef } from '../studentTargetDirectory';
import { makeStubFirestore, type StubData } from '../testing/stubFirestore';
import {
  DEFAULT_GRADEBOOK_SETTINGS,
  resolveFinalScore,
  unopenedRow,
  type FinalScore,
} from '../shared/gradebookCore';
import type { GradeKind, IndexRow } from './types';

type Db = Parameters<typeof applyDocWrite>[0];

const NOW = 1_700_000_000_000;
const DAY = 86_400_000;
const HOUR = 3_600_000;
const SECRET = 'test-secret';
const SESSION_ROW = `grade_index/${sessionRowId('quiz', 'qs1')}`;

const refOf = (n: string) => ({
  kind: 'test' as const,
  email: `${n}@school.org`,
});
const uidOf = (n: string) => uidForRef(refOf(n), SECRET);

let enrolled: Record<string, string[]> = {};
const lookups: string[] = [];

beforeEach(() => {
  __resetGradeIndexEnabledCache();
  __resetSessionRosterCache();
  __setClassEnrollmentCheck(() => Promise.resolve(true));
  lookups.length = 0;
  enrolled = { c1: ['u1', 'u2', 'u3'] };
  __setSessionRowDeps({
    hmacSecret: () => SECRET,
    enrollment: (_owner, classId) => {
      lookups.push(classId);
      return Promise.resolve({
        uids: new Set(enrolled[classId] ?? []),
        degraded: null,
      });
    },
  });
});

const quizSession = (over: StubData = {}): StubData => ({
  teacherUid: 't1',
  assignmentId: 'qs1',
  quizTitle: 'Fractions check',
  rosterIds: ['r1'],
  classIds: ['c1'],
  startedAt: NOW - 2 * HOUR,
  dueAt: NOW - HOUR,
  scorePublishedAt: NOW - 10,
  publicQuestions: [{ id: 'q1', type: 'MC', text: 'a', choices: ['A', 'B'] }],
  ...over,
});
const quizKey: StubData = {
  questions: [
    {
      id: 'q1',
      type: 'MC',
      text: 'a',
      correctAnswer: 'A',
      incorrectAnswers: ['B'],
      points: 2,
    },
  ],
};

function seed(session: StubData = {}, extra: Record<string, StubData> = {}) {
  const stub = makeStubFirestore({
    'admin_settings/gradebook_index': { enabled: true },
    'quiz_sessions/qs1': quizSession(session),
    'users/t1/quiz_assignments/qs1': { questionSnapshot: [] },
    'users/t1/quiz_assignments/qs1/key/answers': quizKey,
    ...extra,
  });
  vi.mocked(admin.firestore).mockReturnValue(stub.db as never);
  return stub;
}
type Stub = ReturnType<typeof seed>;

const recompute = (
  stub: Stub,
  now = NOW,
  kind: GradeKind = 'quiz',
  sid = 'qs1'
) => recomputeSession(stub.db as unknown as Db, kind, sid, now);

const sessionRow = (stub: Stub, path = SESSION_ROW): IndexRow =>
  stub.get(path) as unknown as IndexRow;

const finalOf = (stub: Stub, uid: string, now = NOW): FinalScore =>
  resolveFinalScore(unopenedRow(sessionRow(stub), uid), null, null, {
    flagDefs: DEFAULT_GRADEBOOK_SETTINGS.flags,
    autoFlags: true,
    now,
  });
const flagsOf = (stub: Stub, uid: string, now = NOW) =>
  finalOf(stub, uid, now).flags.map((f) => f.id);

const pointer = (over: StubData = {}): StubData => ({
  kind: 'quiz',
  sessionId: 'qs1',
  teacherUid: 't1',
  classId: 'c1',
  ...over,
});
const pointerPath = (uid: string) => `student_assignments/${uid}/items/qs1`;

describe('work a student never opened', () => {
  it('is Missing at 0 points once it is past due', async () => {
    const stub = seed();
    await recompute(stub);
    expect(finalOf(stub, 'u2')).toMatchObject({
      status: 'scored',
      points: 0,
      max: 2,
      pct: 0,
      flagId: 'missing',
      counts: true,
    });
    expect(finalOf(stub, 'u2', NOW - 2 * DAY)).toMatchObject({
      status: 'empty',
      flags: [],
    });
  });

  it('writes one row for the class, not one for each student', async () => {
    const stub = seed();
    expect(await recompute(stub)).toEqual({ written: 0, deleted: 0 });
    expect(
      [...stub.store.keys()].filter((k) => k.startsWith('grade_index/'))
    ).toEqual([SESSION_ROW]);
  });

  it('is not assigned for a student who joined the class later', async () => {
    const stub = seed();
    await recompute(stub);
    enrolled.c1 = ['u1', 'u2', 'u3', 'late'];
    await recompute(stub, NOW + DAY);
    expect(finalOf(stub, 'late').status).toBe('not-assigned');
    expect(lookups).toEqual(['c1']);
  });

  it('is not assigned for a skipped student', async () => {
    const skipped = uidOf('sam');
    enrolled.c1 = ['u1', skipped];
    const stub = seed(
      {},
      {
        'users/t1/quiz_assignments/qs1': { excludedTargets: [refOf('sam')] },
        [pointerPath(skipped)]: pointer({ excluded: true }),
      }
    );
    await recompute(stub);
    expect(finalOf(stub, skipped).status).toBe('not-assigned');
    expect(flagsOf(stub, 'u1')).toEqual(['missing']);
  });

  it('reaches only the picked students', async () => {
    const picked = uidOf('pia');
    const stub = seed(
      { individualTargeting: true },
      {
        'users/t1/quiz_assignments/qs1': { targetStudents: [refOf('pia')] },
        [pointerPath(picked)]: pointer(),
      }
    );
    await recompute(stub);
    expect(flagsOf(stub, picked)).toEqual(['missing']);
    expect(finalOf(stub, 'u1').status).toBe('not-assigned');
  });

  it('reaches only the picked students of a class assigned in part', async () => {
    const picked = uidOf('pia');
    enrolled = { c1: ['u1'], c2: ['u9', picked] };
    const stub = seed(
      {
        classIds: ['c1', 'c2'],
        rosterIds: ['r1', 'r2'],
        studentTargetClassIds: ['c2'],
      },
      {
        'users/t1/quiz_assignments/qs1': { targetStudents: [refOf('pia')] },
        [pointerPath(picked)]: pointer({ classId: 'c2' }),
      }
    );
    await recompute(stub);
    expect(flagsOf(stub, 'u1')).toEqual(['missing']);
    expect(flagsOf(stub, picked)).toEqual(['missing']);
    expect(finalOf(stub, 'u9').status).toBe('not-assigned');
  });

  it('waits for a personal extension or a reopened pass', async () => {
    const extended = uidOf('eli');
    enrolled.c1 = ['u1', 'u2', extended];
    const stub = seed(
      { studentAccess: { u2: NOW + DAY } },
      {
        'users/t1/quiz_assignments/qs1': { targetStudents: [refOf('eli')] },
        [pointerPath(extended)]: pointer({
          override: { closeAt: NOW + DAY },
        }),
      }
    );
    await recompute(stub);
    expect(flagsOf(stub, 'u1')).toEqual(['missing']);
    expect(flagsOf(stub, 'u2')).toEqual([]);
    expect(flagsOf(stub, extended)).toEqual([]);
    expect(flagsOf(stub, 'u2', NOW + 2 * DAY)).toEqual(['missing']);
  });

  it('stops waiting once the teacher took the own times away', async () => {
    const extended = uidOf('eli');
    enrolled.c1 = ['u1', extended];
    const own = { openAt: NOW - DAY, closeAt: NOW + DAY };
    const seen = async (session: StubData, override: object = own) => {
      const extra = {
        'users/t1/quiz_assignments/qs1': { targetStudents: [refOf('eli')] },
        [pointerPath(extended)]: pointer({ ...own, override }),
      };
      const unopened = seed(session, extra);
      await recompute(unopened);
      const response = `quiz_sessions/qs1/responses/${extended}`;
      const started = seed(
        { ...session, individualTargeting: true },
        {
          ...extra,
          [response]: { studentUid: extended, classId: 'c1', status: 'joined' },
        }
      );
      await recompute(started);
      return [
        flagsOf(unopened, extended),
        started.get(`grade_index/quiz__qs1__${extended}`)?.extendedTo,
      ];
    };
    expect(await seen({})).toEqual([[], own.closeAt]);
    const taken = { ownTimesTaken: { [extended]: own.openAt } };
    expect(await seen(taken)).toEqual([['missing'], undefined]);
    const closesOnly = { closeAt: own.closeAt };
    expect(await seen({}, closesOnly)).toEqual([[], own.closeAt]);
    const removed = { ownTimesTaken: { [extended]: 0 } };
    expect(await seen(removed, closesOnly)).toEqual([['missing'], undefined]);
  });

  it('never applies to view-only work', async () => {
    const stub = seed({ mode: 'view-only' });
    await recompute(stub);
    expect(stub.has(SESSION_ROW)).toBe(false);
  });

  it('never applies to work archived before it was due', async () => {
    const stub = seed(
      {},
      {
        'guided_learning_sessions/gl1': {
          teacherUid: 't1',
          title: 'Cells',
          workKind: 'work',
          classIds: ['c1'],
          rosterIds: ['r1'],
          dueAt: NOW - DAY,
        },
        'users/t1/guided_learning_assignments/gl1': {
          status: 'archived',
          archivedAt: NOW - 2 * DAY,
        },
      }
    );
    const path = `grade_index/${sessionRowId('guided-learning', 'gl1')}`;
    await recompute(stub, NOW, 'guided-learning', 'gl1');
    expect(stub.has(path)).toBe(false);
    stub.store.set('users/t1/guided_learning_assignments/gl1', {
      status: 'active',
    });
    await recompute(stub, NOW, 'guided-learning', 'gl1');
    expect(stub.has(path)).toBe(true);
  });

  it('is left blank, not Missing, while the class list is unreachable', async () => {
    __setSessionRowDeps({
      hmacSecret: () => SECRET,
      enrollment: () =>
        Promise.reject(new RosterUnavailableError(new Error('down'))),
    });
    const stub = seed();
    await recompute(stub);
    expect(unopenedRow(sessionRow(stub), 'u1')).toBeNull();
  });
});

describe('work given long before its first row is built', () => {
  const ASSIGNED = NOW - 60 * DAY;
  const old = { startedAt: ASSIGNED, dueAt: ASSIGNED + 5 * DAY };
  const earlierRow = (uid: string, over: StubData = {}): StubData => ({
    kind: 'quiz',
    sessionId: 'qs0',
    studentUid: uid,
    ownerUid: 't1',
    classIds: ['c1'],
    classId: 'c1',
    createdAt: ASSIGNED - 9 * DAY,
    submittedAt: ASSIGNED - 8 * DAY,
    attempts: [],
    ...over,
  });

  it('is Missing only for a student whose work shows they were in class', async () => {
    enrolled.c1 = ['u1', 'u2', 'late'];
    const stub = seed(old, {
      'grade_index/quiz__qs0__u1': earlierRow('u1'),
      'grade_index/quiz__qs9__late': earlierRow('late', {
        createdAt: NOW - 20 * DAY,
        submittedAt: NOW - 19 * DAY,
      }),
    });
    await recompute(stub);
    expect(finalOf(stub, 'u1')).toMatchObject({
      points: 0,
      flagId: 'missing',
      counts: true,
    });
    for (const uid of ['u2', 'late'])
      expect(finalOf(stub, uid)).toMatchObject({
        status: 'empty',
        flags: [],
        counts: false,
      });
  });

  it.each<[string, StubData]>([
    ['another class', { classId: 'c2', classIds: ['c1', 'c2'] }],
    ['a group project grade', { kind: 'projects' }],
    ['a submit time from before the work existed', { createdAt: NOW - DAY }],
    ['work with no submit time', { submittedAt: null }],
  ])('does not take %s as proof', async (_name, over) => {
    enrolled.c1 = ['u1'];
    const stub = seed(old, {
      'grade_index/quiz__qs0__u1': earlierRow('u1', over),
    });
    await recompute(stub);
    expect(finalOf(stub, 'u1').status).toBe('empty');
  });

  it('counts a first try that a later try replaced', async () => {
    enrolled.c1 = ['u1'];
    const stub = seed(old, {
      'grade_index/quiz__qs0__u1': earlierRow('u1', {
        submittedAt: NOW - DAY,
        attempts: [{ n: 1, at: ASSIGNED - DAY }],
      }),
    });
    await recompute(stub);
    expect(flagsOf(stub, 'u1')).toEqual(['missing']);
  });

  it('goes by the first assign date of merged work and of its document', async () => {
    enrolled.c1 = ['u1'];
    const merged = seed(
      {},
      {
        'users/t1/quiz_assignments/qs1': {
          mergedFrom: [{ id: 'x', createdAt: ASSIGNED }],
        },
      }
    );
    await recompute(merged);
    expect(finalOf(merged, 'u1').status).toBe('empty');
    const undated = seed({ startedAt: null });
    undated.createTimes.set('quiz_sessions/qs1', NOW - HOUR);
    await recompute(undated);
    expect(flagsOf(undated, 'u1')).toEqual(['missing']);
  });

  it('confirms more students on a later rebuild and keeps the first ones', async () => {
    enrolled.c1 = ['u1', 'u2'];
    const stub = seed(old, {
      'grade_index/quiz__qs0__u1': earlierRow('u1'),
    });
    await recompute(stub);
    expect(finalOf(stub, 'u2').status).toBe('empty');
    stub.store.delete('grade_index/quiz__qs0__u1');
    stub.store.set('grade_index/quiz__qs0__u2', earlierRow('u2'));
    __setSessionRowDeps({
      hmacSecret: () => SECRET,
      enrollment: () =>
        Promise.resolve({ uids: new Set(['u1', 'u2']), degraded: null }),
    });
    await recompute(stub, NOW + HOUR);
    expect(flagsOf(stub, 'u1')).toEqual(['missing']);
    expect(flagsOf(stub, 'u2')).toEqual(['missing']);
  });

  it('still takes a score the teacher types for a blank student', async () => {
    enrolled.c1 = ['u1'];
    const stub = seed(old);
    await recompute(stub);
    const mark: StubData = {
      kind: 'quiz',
      ownerUid: 't1',
      sessionId: 'qs1',
      studentUid: 'u1',
      rosterIds: ['r1'],
      override: { points: 1, at: NOW },
      publishOverride: 'published',
    };
    stub.store.set('gradebook_marks/qs1__u1', mark);
    await handleMarkWrite({
      params: { markId: 'qs1__u1' },
      data: {
        before: { exists: false, data: () => undefined },
        after: { exists: true, data: () => mark },
      },
    });
    expect(
      (stub.get('student_grades/u1/classes/c1')?.entries as StubData).qs1
    ).toMatchObject({ status: 'scored', points: 1, max: 2 });
  });
});

describe('a grade push', () => {
  const skipped = uidOf('sam');
  const extended = uidOf('eli');
  const seedTargets = () =>
    seed(
      {},
      {
        'users/t1/quiz_assignments/qs1': {
          excludedTargets: [refOf('sam')],
          targetStudents: [refOf('eli')],
        },
        [pointerPath(skipped)]: pointer({ excluded: true }),
        [pointerPath(extended)]: pointer({ override: { closeAt: NOW + DAY } }),
        'quiz_sessions/qs1/responses/u3': {
          studentUid: 'u3',
          classId: 'c1',
          status: 'completed',
          submittedAt: NOW - DAY,
          completedAttempts: 1,
          answers: [{ questionId: 'q1', answer: 'A' }],
        },
      }
    );
  const push = (stub: Stub) =>
    finalScorePushPlan(stub.db as unknown as Db, {
      kind: 'quiz',
      sessionId: 'qs1',
      ownerUid: 't1',
      maxPoints: 2,
      session: stub.get('quiz_sessions/qs1'),
      now: NOW,
    });
  const withoutSecrets = () =>
    __setSessionRowDeps({
      hmacSecret: () => '',
      enrollment: () => Promise.reject(new Error('no secret')),
    });

  beforeEach(() => {
    enrolled.c1 = ['u1', 'u3', skipped, extended];
  });

  it('refreshes scores and leaves skipped and extended students alone', async () => {
    const stub = seedTargets();
    await recompute(stub);
    const before = stub.get(SESSION_ROW);
    stub.store.delete('grade_index/quiz__qs1__u3');
    withoutSecrets();
    const { plan } = await push(stub);
    expect(plan.entries).toEqual([
      expect.objectContaining({ pseudonymUid: 'u3', pointsEarned: 2 }),
    ]);
    expect(stub.get(SESSION_ROW)).toEqual(before);
    expect(finalOf(stub, skipped).status).toBe('not-assigned');
    expect(flagsOf(stub, extended)).toEqual([]);
  });

  it('does not build a first row for unopened work', async () => {
    const stub = seedTargets();
    await push(stub);
    expect(stub.has('grade_index/quiz__qs1__u3')).toBe(true);
    expect(stub.has(SESSION_ROW)).toBe(false);
  });

  it('never rebuilds the unopened row without the student id secret', async () => {
    const stub = seedTargets();
    await recompute(stub);
    const before = stub.get(SESSION_ROW);
    withoutSecrets();
    await recompute(stub, NOW + DAY);
    expect(stub.get(SESSION_ROW)).toEqual(before);
    stub.store.delete(SESSION_ROW);
    await recompute(stub, NOW + DAY);
    expect(stub.has(SESSION_ROW)).toBe(false);
  });
});

describe('the queue', () => {
  it('comes back when the next due date passes', async () => {
    const due = Date.now() + DAY;
    const stub = seed(
      { startedAt: Date.now(), dueAt: due },
      {
        'grade_index_sessions/quiz__qs1': {
          kind: 'quiz',
          sessionId: 'qs1',
          dirtyAt: 1,
        },
      }
    );
    await drainDirtySessions(stub.db as unknown as Db);
    const queued = stub.get('grade_index_sessions/quiz__qs1');
    expect(queued?.retryAt).toBeGreaterThan(due);
    expect(queued?.retryAt).toBeLessThan(due + 120_000);
  });
});

const GRADES = (uid: string) => `student_grades/${uid}/classes/c1`;
const entry = (stub: Stub, uid: string) =>
  (stub.get(GRADES(uid))?.entries as Record<string, StubData> | undefined)?.qs1;

async function fireRow(stub: Stub, path: string, before?: StubData) {
  const after = stub.get(path);
  await handleRowWrite({
    params: { rowId: path.split('/')[1] },
    time: new Date().toISOString(),
    data: {
      before: { exists: !!before, data: () => before },
      after: { exists: !!after, data: () => after },
    },
  });
}

describe("the student's own grades", () => {
  it('shows Missing for unopened work, and nothing to a skipped student', async () => {
    const skipped = uidOf('sam');
    enrolled.c1 = ['u1', skipped];
    const stub = seed(
      {},
      {
        'users/t1/quiz_assignments/qs1': { excludedTargets: [refOf('sam')] },
        [pointerPath(skipped)]: pointer({ excluded: true }),
      }
    );
    await recompute(stub);
    await fireRow(stub, SESSION_ROW);
    expect(entry(stub, 'u1')).toMatchObject({
      status: 'scored',
      points: 0,
      flags: [{ id: 'missing' }],
    });
    expect(entry(stub, skipped)).toBeUndefined();
  });

  it('drops Missing when the due date moves later', async () => {
    const stub = seed();
    await recompute(stub);
    await fireRow(stub, SESSION_ROW);
    expect(entry(stub, 'u1')).toBeDefined();
    const before = stub.get(SESSION_ROW);
    stub.store.set(
      'quiz_sessions/qs1',
      quizSession({ dueAt: Date.now() + DAY })
    );
    await recompute(stub, Date.now());
    await fireRow(stub, SESSION_ROW, before);
    expect(entry(stub, 'u1')).toBeUndefined();
  });

  it('shows a published score for work the student never opened', async () => {
    const stub = seed({ scorePublishedAt: null });
    await recompute(stub);
    const mark: StubData = {
      kind: 'quiz',
      ownerUid: 't1',
      sessionId: 'qs1',
      studentUid: 'u1',
      rosterIds: ['r1'],
      override: { points: 1, at: NOW },
      publishOverride: 'published',
    };
    stub.store.set('gradebook_marks/qs1__u1', mark);
    await handleMarkWrite({
      params: { markId: 'qs1__u1' },
      data: {
        before: { exists: false, data: () => undefined },
        after: { exists: true, data: () => mark },
      },
    });
    expect(entry(stub, 'u1')).toMatchObject({
      status: 'scored',
      points: 1,
      max: 2,
    });
  });
});

describe('scores for a session with several classes', () => {
  const miniApp = (over: StubData = {}) => ({
    'mini_app_sessions/ma1': {
      teacherUid: 't1',
      assignmentId: 'ma1',
      appTitle: 'Sorter',
      classIds: ['c1', 'c2'],
      rosterIds: ['r1', 'r2'],
      submissionsEnabled: true,
      workKind: 'work',
      resultsVersion: 2,
      ...over,
    },
    'mini_app_sessions/ma1/submissions/p1': {
      studentUid: 'u9',
      submittedAt: NOW - DAY,
      best: { score: 3, maxScore: 4 },
    },
    'users/t1/rosters/r1': { testClassId: 'c1' },
    'users/t1/rosters/r2': { testClassId: 'c2' },
  });

  it("stores the student's own class on a mini app row", async () => {
    enrolled = { c1: ['u1'], c2: ['u9'] };
    const stub = seed({}, miniApp());
    await recompute(stub, NOW, 'mini-app', 'ma1');
    expect(stub.get('grade_index/mini-app__ma1__u9')).toMatchObject({
      classId: 'c2',
      rosterId: 'r2',
      points: 3,
    });
  });

  it('keeps the class when the student submits again', async () => {
    enrolled = { c1: ['u1'], c2: ['u9'] };
    const stub = seed({}, miniApp());
    await recompute(stub, NOW, 'mini-app', 'ma1');
    stub.store.delete('grade_index/mini-app__ma1__u9');
    const after = {
      studentUid: 'u9',
      submittedAt: NOW,
      best: { score: 4, maxScore: 4 },
    };
    stub.store.set('mini_app_sessions/ma1/submissions/p1', after);
    await applyDocWrite(
      stub.db as unknown as Db,
      {
        kind: 'mini-app',
        sessionId: 'ma1',
        docId: 'p1',
        before: undefined,
        after,
      },
      NOW
    );
    expect(stub.get('grade_index/mini-app__ma1__u9')).toMatchObject({
      classId: 'c2',
      points: 4,
    });
  });
});

describe('a session saved without its class lists', () => {
  it('finds them from the teacher classes', async () => {
    const stub = seed(
      {},
      {
        'flashcard_sessions/fc1': {
          teacherUid: 't1',
          title: 'Cells',
          kind: 'check',
          classIds: ['c1'],
        },
        'flashcard_sessions/fc1/progress/u1': {
          submittedAt: NOW - DAY,
          score: 3,
          total: 4,
          classId: 'c1',
        },
        'users/t1/rosters/r1': { testClassId: 'c1' },
      }
    );
    await recompute(stub, NOW, 'flashcards', 'fc1');
    expect(stub.get('grade_index/flashcards__fc1__u1')).toMatchObject({
      rosterIds: ['r1'],
      rosterId: 'r1',
    });
  });
});
