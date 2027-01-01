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
  __resetProjectRosterCache,
  applyDocWrite,
  sessionWriteMatters,
  docWriteMatters,
  drainDirtySessions,
  markSessionDirty,
  MAX_RECOMPUTE_FAILURES,
  recomputeSession,
  type ProjectMemberAuthority,
} from './gradeIndex';
import {
  gradeIndexGuidedLearningGrade,
  gradeIndexQuizGrade,
  gradeIndexVideoGrade,
  gradeIndexQuizResponse,
  runGradeIndexRecompute,
} from './gradeIndexTriggers';
import { gradeIndexQuizSession } from './gradeSessionTriggers';
import { makeStubFirestore, type StubData } from '../testing/stubFirestore';
import type { IndexRow } from './types';

type Db = Parameters<typeof applyDocWrite>[0];
type Handler = (event: {
  params: Record<string, string>;
  data?: {
    before: { exists: boolean; data: () => StubData | undefined };
    after: { exists: boolean; data: () => StubData | undefined };
  };
}) => Promise<void>;

const NOW = 1_700_000_000_000;
const DAY = 86_400_000;

const quizSession: StubData = {
  teacherUid: 't1',
  assignmentId: 'qs1',
  quizTitle: 'Fractions check',
  rosterIds: ['r1'],
  classIds: ['c1'],
  dueAt: NOW - DAY,
  scorePublishedAt: NOW - 10,
  publicQuestions: [{ id: 'q1', type: 'MC', text: 'a', choices: ['A', 'B'] }],
};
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
const completed = (over: StubData = {}): StubData => ({
  studentUid: 'u1',
  status: 'completed',
  classId: 'c1',
  submittedAt: NOW - 2 * DAY,
  completedAttempts: 1,
  answers: [{ questionId: 'q1', answer: 'A' }],
  ...over,
});

function seed(extra: Record<string, StubData> = {}) {
  return makeStubFirestore({
    'admin_settings/gradebook_index': { enabled: true },
    'quiz_sessions/qs1': quizSession,
    'users/t1/quiz_assignments/qs1': { questionSnapshot: [] },
    'users/t1/quiz_assignments/qs1/key/answers': quizKey,
    ...extra,
  });
}

const SUB: Record<string, string> = {
  quiz: 'quiz_sessions/{s}/responses',
  projects: 'project_runs/{s}/grades',
  'activity-wall': 'activity_wall_sessions/{s}/submissions',
};

async function applyWrite(
  stub: ReturnType<typeof makeStubFirestore>,
  w: Parameters<typeof applyDocWrite>[1],
  now: number,
  authority?: ProjectMemberAuthority
) {
  const path = `${SUB[w.kind].replace('{s}', w.sessionId)}/${w.docId}`;
  if (w.after) stub.store.set(path, w.after);
  else stub.store.delete(path);
  return applyDocWrite(stub.db as unknown as Db, w, now, authority);
}

const rosterOf =
  (uids: string[]): ProjectMemberAuthority =>
  (_owner, _classId, members) =>
    Promise.resolve(new Set(members.filter((u) => uids.includes(u))));

beforeEach(() => {
  __resetGradeIndexEnabledCache();
  __resetProjectRosterCache();
});

describe('applyDocWrite', () => {
  it('uses the doc as it is now, not a late event payload', async () => {
    const stub = seed({ 'quiz_sessions/qs1/responses/u1': completed() });
    const stale = completed({ status: 'in-progress', answers: [] });
    await applyDocWrite(
      stub.db as unknown as Db,
      {
        kind: 'quiz',
        sessionId: 'qs1',
        docId: 'u1',
        before: completed(),
        after: stale,
      },
      NOW
    );
    expect(stub.get('grade_index/quiz__qs1__u1')).toMatchObject({
      state: 'scored',
      rawPct: 100,
    });
  });

  it('moves a response from a removed class to the class the session still has', async () => {
    const stub = seed({
      'quiz_sessions/qs1/responses/u1': completed({ classId: 'gone' }),
    });
    await recomputeSession(stub.db as unknown as Db, 'quiz', 'qs1', NOW);
    expect(stub.get('grade_index/quiz__qs1__u1')).toMatchObject({
      classId: 'c1',
      state: 'scored',
    });
  });

  it('keeps a row a trigger rewrote after the recompute started', async () => {
    const stub = seed({
      'quiz_sessions/qs1/responses/u1': completed(),
      'grade_index/quiz__qs1__u1': {
        sessionId: 'qs1',
        studentUid: 'u1',
        updatedAt: NOW + 10,
      },
    });
    expect(
      await recomputeSession(stub.db as unknown as Db, 'quiz', 'qs1', NOW)
    ).toEqual({ written: 0, deleted: 0 });
  });

  it('writes a scored quiz row', async () => {
    const stub = seed({ 'quiz_sessions/qs1/responses/u1': completed() });
    await applyWrite(
      stub,
      {
        kind: 'quiz',
        sessionId: 'qs1',
        docId: 'u1',
        before: undefined,
        after: completed(),
      },
      NOW
    );
    expect(stub.get('grade_index/quiz__qs1__u1')).toMatchObject({
      kind: 'quiz',
      ownerUid: 't1',
      studentUid: 'u1',
      rosterId: 'r1',
      classId: 'c1',
      rawPct: 100,
      points: 2,
      max: 2,
      state: 'scored',
      published: true,
      assigned: true,
      title: 'Fractions check',
    });
  });

  it('skips anonymous PIN responses', async () => {
    const stub = seed();
    const n = await applyWrite(
      stub,
      {
        kind: 'quiz',
        sessionId: 'qs1',
        docId: 'pin-3-1234',
        before: undefined,
        after: completed({ studentUid: 'anon' }),
      },
      NOW
    );
    expect(n).toBe(0);
    expect(stub.has('grade_index/quiz__qs1__anon')).toBe(false);
  });

  it('ignores mid-attempt answer saves', () => {
    const before = { status: 'in-progress', answers: [] };
    const after = {
      status: 'in-progress',
      answers: [{ questionId: 'q1', answer: 'B' }],
    };
    expect(
      docWriteMatters({
        kind: 'quiz',
        sessionId: 's',
        docId: 'u',
        before,
        after,
      })
    ).toBe(false);
  });

  it('keeps each attempt across a retake', async () => {
    const stub = seed();
    await applyWrite(
      stub,
      {
        kind: 'quiz',
        sessionId: 'qs1',
        docId: 'u1',
        before: undefined,
        after: completed(),
      },
      NOW
    );
    const retake = completed({ status: 'in-progress', answers: [] });
    await applyWrite(
      stub,
      {
        kind: 'quiz',
        sessionId: 'qs1',
        docId: 'u1',
        before: completed(),
        after: retake,
      },
      NOW
    );
    const second = completed({
      completedAttempts: 2,
      submittedAt: NOW - DAY,
      answers: [{ questionId: 'q1', answer: 'B' }],
    });
    await applyWrite(
      stub,
      {
        kind: 'quiz',
        sessionId: 'qs1',
        docId: 'u1',
        before: retake,
        after: second,
      },
      NOW
    );
    const row = stub.get('grade_index/quiz__qs1__u1') as unknown as IndexRow;
    expect(row.attempts.map((a) => [a.n, a.points])).toEqual([
      [1, 2],
      [2, 0],
    ]);
    expect(row).toMatchObject({ state: 'scored', points: 0, max: 2 });
  });

  it('marks a student outside individual targeting as not assigned', async () => {
    const stub = seed({
      'quiz_sessions/qs1': { ...quizSession, individualTargeting: true },
      'student_assignments/u2/items/qs1': { dueAt: NOW + DAY },
    });
    await applyWrite(
      stub,
      {
        kind: 'quiz',
        sessionId: 'qs1',
        docId: 'u1',
        before: undefined,
        after: completed(),
      },
      NOW
    );
    await applyWrite(
      stub,
      {
        kind: 'quiz',
        sessionId: 'qs1',
        docId: 'u2',
        before: undefined,
        after: completed({ studentUid: 'u2' }),
      },
      NOW
    );
    expect(stub.get('grade_index/quiz__qs1__u1')).toMatchObject({
      assigned: false,
    });
    expect(stub.get('grade_index/quiz__qs1__u2')).toMatchObject({
      assigned: true,
      dueAt: NOW + DAY,
    });
  });

  it('deletes the row when the response goes', async () => {
    const stub = seed({
      'grade_index/quiz__qs1__u1': {
        kind: 'quiz',
        sessionId: 'qs1',
        studentUid: 'u1',
      },
    });
    await applyWrite(
      stub,
      {
        kind: 'quiz',
        sessionId: 'qs1',
        docId: 'u1',
        before: completed(),
        after: undefined,
      },
      NOW
    );
    expect(stub.has('grade_index/quiz__qs1__u1')).toBe(false);
  });

  it("never deletes another kind's pre-kind row, and writes its own kind-keyed row", async () => {
    const other = { kind: 'projects', sessionId: 'qs1', studentUid: 'u1' };
    const stub = seed({ 'grade_index/qs1__u1': other });
    await applyWrite(
      stub,
      {
        kind: 'quiz',
        sessionId: 'qs1',
        docId: 'u1',
        before: completed(),
        after: undefined,
      },
      NOW
    );
    expect(stub.get('grade_index/qs1__u1')).toEqual(other);
    await applyWrite(
      stub,
      {
        kind: 'quiz',
        sessionId: 'qs1',
        docId: 'u1',
        before: undefined,
        after: completed(),
      },
      NOW
    );
    expect(stub.get('grade_index/qs1__u1')).toEqual(other);
    expect(stub.get('grade_index/quiz__qs1__u1')).toMatchObject({
      kind: 'quiz',
    });
  });

  it('moves a pre-kind row to its kind-keyed id even when nothing else changed', async () => {
    const stub = seed({ 'quiz_sessions/qs1/responses/u1': completed() });
    const w = {
      kind: 'quiz' as const,
      sessionId: 'qs1',
      docId: 'u1',
      before: undefined,
      after: completed(),
    };
    await applyWrite(stub, w, NOW);
    const row = stub.get('grade_index/quiz__qs1__u1');
    stub.store.delete('grade_index/quiz__qs1__u1');
    stub.store.set('grade_index/qs1__u1', row as never);
    await applyWrite(stub, w, NOW);
    expect(stub.has('grade_index/qs1__u1')).toBe(false);
    expect(stub.get('grade_index/quiz__qs1__u1')).toMatchObject({
      kind: 'quiz',
    });
  });

  it('builds one row per project group member', async () => {
    const stub = makeStubFirestore({
      'project_runs/t1_p1': {
        teacherUid: 't1',
        title: 'Bridge build',
        classIds: ['c1'],
      },
      'project_runs/t1_p1/groups/g1': {
        classId: 'c1',
        memberUids: ['u1', 'u2'],
      },
    });
    const grade = {
      points: 16,
      maxPoints: 20,
      released: false,
      overridesByUid: { u2: { points: 20 } },
    };
    await applyWrite(
      stub,
      {
        kind: 'projects',
        sessionId: 't1_p1',
        docId: 'g1',
        before: undefined,
        after: grade,
      },
      NOW,
      rosterOf(['u1', 'u2'])
    );
    expect(stub.get('grade_index/projects__t1_p1__u1')).toMatchObject({
      kind: 'projects',
      rawPct: 80,
      published: false,
    });
    expect(stub.get('grade_index/projects__t1_p1__u2')).toMatchObject({
      rawPct: 100,
    });
  });

  it('scores a project member from their own override doc', async () => {
    const stub = makeStubFirestore({
      'project_runs/t1_p1': {
        teacherUid: 't1',
        title: 'Bridge build',
        classIds: ['c1'],
      },
      'project_runs/t1_p1/groups/g1': {
        classId: 'c1',
        memberUids: ['u1', 'u2'],
      },
      'project_runs/t1_p1/grades/g1/overrides/u2': { points: 10 },
    });
    await applyWrite(
      stub,
      {
        kind: 'projects',
        sessionId: 't1_p1',
        docId: 'g1',
        before: undefined,
        after: { points: 16, maxPoints: 20, released: true },
      },
      NOW,
      rosterOf(['u1', 'u2'])
    );
    expect(stub.get('grade_index/projects__t1_p1__u1')).toMatchObject({
      rawPct: 80,
    });
    expect(stub.get('grade_index/projects__t1_p1__u2')).toMatchObject({
      rawPct: 50,
    });
  });

  it('keeps an Activity Wall row until the author has no submissions left', async () => {
    const stub = makeStubFirestore({
      'activity_wall_sessions/t1_w1': {
        teacherUid: 't1',
        title: 'Exit wall',
        classIds: ['c1'],
        workKind: 'work',
      },
      'activity_wall_sessions/t1_w1/submissions/a': {
        authorUid: 'u1',
        submittedAt: 5,
      },
      'activity_wall_sessions/t1_w1/submissions/b': {
        authorUid: 'u1',
        submittedAt: 3,
      },
    });
    await applyWrite(
      stub,
      {
        kind: 'activity-wall',
        sessionId: 't1_w1',
        docId: 'a',
        before: undefined,
        after: { authorUid: 'u1', submittedAt: 5 },
      },
      NOW
    );
    expect(stub.get('grade_index/activity-wall__t1_w1__u1')).toMatchObject({
      submittedAt: 3,
      state: 'scored',
    });
    stub.store.delete('activity_wall_sessions/t1_w1/submissions/a');
    stub.store.delete('activity_wall_sessions/t1_w1/submissions/b');
    await applyWrite(
      stub,
      {
        kind: 'activity-wall',
        sessionId: 't1_w1',
        docId: 'b',
        before: { authorUid: 'u1', submittedAt: 3 },
        after: undefined,
      },
      NOW
    );
    expect(stub.has('grade_index/activity-wall__t1_w1__u1')).toBe(false);
  });
});

describe('recomputeSession and the dirty queue', () => {
  it('rebuilds every row and drops rows whose work is gone', async () => {
    const stub = seed({
      'quiz_sessions/qs1/responses/u1': completed(),
      'quiz_sessions/qs1/responses/pin-1-99': completed({ studentUid: 'anon' }),
      'grade_index/quiz__qs1__gone': {
        kind: 'quiz',
        sessionId: 'qs1',
        studentUid: 'gone',
      },
    });
    const result = await recomputeSession(
      stub.db as unknown as Db,
      'quiz',
      'qs1',
      NOW
    );
    expect(result).toEqual({ written: 1, deleted: 1 });
    expect(stub.has('grade_index/quiz__qs1__u1')).toBe(true);
    expect(stub.has('grade_index/quiz__qs1__gone')).toBe(false);
  });

  it('writes nothing when a rerun changes nothing', async () => {
    const stub = seed({ 'quiz_sessions/qs1/responses/u1': completed() });
    const db = stub.db as unknown as Db;
    await recomputeSession(db, 'quiz', 'qs1', NOW);
    expect(await recomputeSession(db, 'quiz', 'qs1', NOW + 1)).toEqual({
      written: 0,
      deleted: 0,
    });
  });

  it('removes every row once the session is deleted', async () => {
    const stub = makeStubFirestore({
      'grade_index/quiz__qs9__u1': {
        kind: 'quiz',
        sessionId: 'qs9',
        studentUid: 'u1',
      },
    });
    expect(
      await recomputeSession(stub.db as unknown as Db, 'quiz', 'qs9', NOW)
    ).toEqual({ written: 0, deleted: 1 });
  });

  it("leaves another kind's rows alone when queued with the wrong kind", async () => {
    const stub = makeStubFirestore({
      'grade_index/quiz__qs9__u1': {
        kind: 'quiz',
        sessionId: 'qs9',
        studentUid: 'u1',
      },
    });
    expect(
      await recomputeSession(
        stub.db as unknown as Db,
        'guided-learning',
        'qs9',
        NOW
      )
    ).toEqual({ written: 0, deleted: 0 });
    expect(stub.has('grade_index/quiz__qs9__u1')).toBe(true);
  });

  it('backs a failing session off up to an hour and never drops it', async () => {
    const stub = seed({ 'quiz_sessions/qs1/responses/u1': completed() });
    const db = stub.db as unknown as { collection: (n: string) => unknown };
    const collection = db.collection.bind(db);
    db.collection = (name: string) => {
      if (name === 'users') throw new Error('unavailable');
      return collection(name);
    };
    const typed = stub.db as unknown as Db;
    await markSessionDirty(typed, 'quiz', 'qs1', 1);
    expect(await drainDirtySessions(typed)).toEqual({
      recomputed: 0,
      failed: 1,
    });
    const queued = stub.get('grade_index_sessions/quiz__qs1');
    expect(queued?.failures).toBe(1);
    expect(queued?.retryAt).toBeGreaterThan(Date.now());
    expect(await drainDirtySessions(typed)).toEqual({
      recomputed: 0,
      failed: 0,
    });
    for (let i = 0; i < 8; i++) {
      stub.store.set('grade_index_sessions/quiz__qs1', {
        ...stub.get('grade_index_sessions/quiz__qs1'),
        retryAt: 1,
      });
      await drainDirtySessions(typed);
    }
    const later = stub.get('grade_index_sessions/quiz__qs1');
    expect(later?.failures).toBe(9);
    expect(later?.retryAt).toBeLessThanOrEqual(Date.now() + 60 * 60_000);
  });

  it('records the attempt before computing, so a killed run still backs the entry off', async () => {
    const stub = seed({ 'quiz_sessions/qs1/responses/u1': completed() });
    const db = stub.db as unknown as { collection: (n: string) => unknown };
    const collection = db.collection.bind(db);
    let midRun: Record<string, unknown> | undefined;
    db.collection = (name: string) => {
      if (name === 'users') {
        midRun = stub.get('grade_index_sessions/quiz__qs1');
        throw new Error('killed');
      }
      return collection(name);
    };
    const typed = stub.db as unknown as Db;
    await markSessionDirty(typed, 'quiz', 'qs1', 1);
    await drainDirtySessions(typed);
    expect(midRun?.failures).toBe(1);
    expect(midRun?.retryAt).toBeGreaterThan(Date.now());
  });

  it('keeps a session re-dirtied mid-run queued without a failure backoff', async () => {
    const stub = seed({ 'quiz_sessions/qs1/responses/u1': completed() });
    const db = stub.db as unknown as { collection: (n: string) => unknown };
    const collection = db.collection.bind(db);
    let bumped = false;
    db.collection = (name: string) => {
      if (name === 'quiz_sessions' && !bumped) {
        bumped = true;
        stub.store.set('grade_index_sessions/quiz__qs1', {
          ...stub.get('grade_index_sessions/quiz__qs1'),
          dirtyAt: Date.now() + 1,
        });
      }
      return collection(name);
    };
    const typed = stub.db as unknown as Db;
    await markSessionDirty(typed, 'quiz', 'qs1', 1);
    expect(await drainDirtySessions(typed)).toEqual({
      recomputed: 1,
      failed: 0,
    });
    const queued = stub.get('grade_index_sessions/quiz__qs1');
    expect(queued?.failures).toBe(0);
    expect(queued?.retryAt).toBeLessThanOrEqual(Date.now());
  });

  it('makes a backed-off session due at once when new data marks it dirty, unless it keeps failing', async () => {
    const stub = seed();
    const db = stub.db as unknown as Db;
    const entry = { kind: 'quiz', sessionId: 'qs1', dirtyAt: 5 };
    stub.store.set('grade_index_sessions/quiz__qs1', {
      ...entry,
      unavailable: 2,
      retryAt: NOW + 3_600_000,
    });
    await markSessionDirty(db, 'quiz', 'qs1', NOW);
    expect(stub.get('grade_index_sessions/quiz__qs1')).toMatchObject({
      dirtyAt: NOW,
      retryAt: 0,
    });
    stub.store.set('grade_index_sessions/quiz__qs1', {
      ...entry,
      failures: 2,
      retryAt: NOW + 3_600_000,
    });
    await markSessionDirty(db, 'quiz', 'qs1', NOW);
    expect(stub.get('grade_index_sessions/quiz__qs1')).toMatchObject({
      dirtyAt: NOW,
      failures: 2,
      retryAt: NOW + 3_600_000,
    });
  });

  it('recomputes a roster-backed-off session as soon as new data marks it dirty', async () => {
    const stub = seed({ 'quiz_sessions/qs1/responses/u1': completed() });
    const db = stub.db as unknown as Db;
    stub.store.set('grade_index_sessions/quiz__qs1', {
      kind: 'quiz',
      sessionId: 'qs1',
      dirtyAt: Date.now() + 3_600_000,
      unavailable: 1,
      retryAt: Date.now() + 3_600_000,
    });
    expect(await drainDirtySessions(db)).toEqual({ recomputed: 0, failed: 0 });
    await markSessionDirty(db, 'quiz', 'qs1', Date.now());
    expect(await drainDirtySessions(db)).toEqual({ recomputed: 1, failed: 0 });
    expect(stub.has('grade_index_sessions/quiz__qs1')).toBe(false);
  });

  it('drops a session whose earlier runs were killed at the failure cap, without computing it', async () => {
    const stub = seed({ 'quiz_sessions/qs1/responses/u1': completed() });
    stub.store.set('grade_index_sessions/quiz__qs1', {
      kind: 'quiz',
      sessionId: 'qs1',
      dirtyAt: 1,
      failures: MAX_RECOMPUTE_FAILURES,
    });
    expect(await drainDirtySessions(stub.db as unknown as Db)).toEqual({
      recomputed: 0,
      failed: 0,
    });
    expect(stub.has('grade_index_sessions/quiz__qs1')).toBe(false);
    expect(stub.has('grade_index/quiz__qs1__u1')).toBe(false);
  });

  it('gives up on a session that keeps failing, and queues it afresh when it changes', async () => {
    const stub = seed({ 'quiz_sessions/qs1/responses/u1': completed() });
    const db = stub.db as unknown as { collection: (n: string) => unknown };
    const collection = db.collection.bind(db);
    db.collection = (name: string) => {
      if (name === 'users') throw new Error('unavailable');
      return collection(name);
    };
    const typed = stub.db as unknown as Db;
    stub.store.set('grade_index_sessions/quiz__qs1', {
      kind: 'quiz',
      sessionId: 'qs1',
      dirtyAt: 1,
      failures: MAX_RECOMPUTE_FAILURES - 1,
    });
    expect(await drainDirtySessions(typed)).toEqual({
      recomputed: 0,
      failed: 1,
    });
    expect(stub.has('grade_index_sessions/quiz__qs1')).toBe(false);
    await markSessionDirty(typed, 'quiz', 'qs1', NOW);
    expect(
      stub.get('grade_index_sessions/quiz__qs1')?.failures
    ).toBeUndefined();
  });

  it('drains queued sessions and clears the queue entry', async () => {
    const stub = seed({ 'quiz_sessions/qs1/responses/u1': completed() });
    const db = stub.db as unknown as Db;
    await markSessionDirty(db, 'quiz', 'qs1', NOW);
    expect(await drainDirtySessions(db)).toEqual({ recomputed: 1, failed: 0 });
    expect(stub.has('grade_index_sessions/quiz__qs1')).toBe(false);
    expect(stub.has('grade_index/quiz__qs1__u1')).toBe(true);
  });

  it('keeps one queue entry per kind for a shared session id', async () => {
    const stub = seed({
      'quiz_sessions/qs1/responses/u1': completed(),
      'mini_app_sessions/qs1': {
        teacherUid: 't2',
        appTitle: 'App',
        workKind: 'work',
      },
      'mini_app_sessions/qs1/submissions/s1': {
        studentUid: 'u9',
        submittedAt: NOW - DAY,
      },
    });
    const db = stub.db as unknown as Db;
    await markSessionDirty(db, 'quiz', 'qs1', NOW);
    await markSessionDirty(db, 'mini-app', 'qs1', NOW + 1);
    expect(stub.has('grade_index_sessions/quiz__qs1')).toBe(true);
    expect(stub.has('grade_index_sessions/mini-app__qs1')).toBe(true);
    expect(await drainDirtySessions(db)).toEqual({ recomputed: 2, failed: 0 });
    expect(stub.get('grade_index/quiz__qs1__u1')).toMatchObject({
      kind: 'quiz',
    });
    expect(stub.get('grade_index/mini-app__qs1__u9')).toMatchObject({
      kind: 'mini-app',
    });
  });

  it('still drains an entry queued under the old session-id key', async () => {
    const stub = seed({
      'quiz_sessions/qs1/responses/u1': completed(),
      'grade_index_sessions/qs1': {
        kind: 'quiz',
        sessionId: 'qs1',
        dirtyAt: 1,
      },
      'grade_index_sessions/qs1-legacy': { kind: 'quiz', dirtyAt: 2 },
    });
    const db = stub.db as unknown as Db;
    expect(await drainDirtySessions(db)).toEqual({ recomputed: 2, failed: 0 });
    expect(stub.has('grade_index_sessions/qs1')).toBe(false);
    expect(stub.has('grade_index_sessions/qs1-legacy')).toBe(false);
    expect(stub.has('grade_index/quiz__qs1__u1')).toBe(true);
  });
});

describe('a session id shared with another kind of session', () => {
  const victimRow = {
    kind: 'quiz',
    sessionId: 'qs1',
    studentUid: 'u1',
    ownerUid: 't1',
    rawPct: 100,
    attempts: [{ n: 1, at: 1, points: 2, max: 2, state: 'scored' }],
    createdAt: 5,
    updatedAt: NOW - 1,
  };
  const submission = { studentUid: 'u1', submittedAt: NOW - DAY };
  const attackerApp = {
    'mini_app_sessions/qs1': {
      teacherUid: 'attacker',
      appTitle: 'Mine',
      workKind: 'work',
    },
    'mini_app_sessions/qs1/submissions/s1': submission,
  };
  const miniWrite = {
    kind: 'mini-app' as const,
    sessionId: 'qs1',
    docId: 's1',
    before: undefined,
    after: submission,
  };
  const quizWrite = {
    kind: 'quiz' as const,
    sessionId: 'qs1',
    docId: 'u1',
    before: undefined,
    after: completed(),
  };

  it('a same-id Mini App written first never blocks the quiz row', async () => {
    const stub = seed({
      ...attackerApp,
      'quiz_sessions/qs1/responses/u1': completed(),
    });
    const db = stub.db as unknown as Db;
    expect(await applyDocWrite(db, miniWrite, NOW)).toBe(1);
    expect(await applyDocWrite(db, quizWrite, NOW)).toBe(1);
    expect(stub.get('grade_index/quiz__qs1__u1')).toMatchObject({
      kind: 'quiz',
      ownerUid: 't1',
    });
    expect(stub.get('grade_index/mini-app__qs1__u1')).toMatchObject({
      kind: 'mini-app',
      ownerUid: 'attacker',
    });
    await recomputeSession(db, 'mini-app', 'qs1', NOW);
    stub.store.delete('mini_app_sessions/qs1/submissions/s1');
    await recomputeSession(db, 'mini-app', 'qs1', NOW);
    expect(stub.has('grade_index/mini-app__qs1__u1')).toBe(false);
    expect(stub.get('grade_index/quiz__qs1__u1')).toMatchObject({
      kind: 'quiz',
    });
  });

  it('moves a pre-kind row of its own kind to the kind-keyed id', async () => {
    const stub = seed({
      'grade_index/qs1__u1': victimRow,
      'quiz_sessions/qs1/responses/u1': completed(),
    });
    await applyDocWrite(stub.db as unknown as Db, quizWrite, NOW);
    expect(stub.has('grade_index/qs1__u1')).toBe(false);
    expect(stub.get('grade_index/quiz__qs1__u1')).toMatchObject({
      kind: 'quiz',
    });
  });

  it('a recompute moves pre-kind rows too', async () => {
    const stub = seed({
      'grade_index/qs1__u1': victimRow,
      'quiz_sessions/qs1/responses/u1': completed(),
    });
    await recomputeSession(stub.db as unknown as Db, 'quiz', 'qs1', NOW);
    expect(stub.has('grade_index/qs1__u1')).toBe(false);
    expect(stub.has('grade_index/quiz__qs1__u1')).toBe(true);
  });

  it("leaves another kind's pre-kind row alone", async () => {
    const foreign = { ...victimRow, kind: 'mini-app', ownerUid: 'attacker' };
    const stub = seed({
      ...attackerApp,
      'grade_index/qs1__u1': foreign,
      'quiz_sessions/qs1/responses/u1': completed(),
    });
    await applyDocWrite(stub.db as unknown as Db, quizWrite, NOW);
    await recomputeSession(stub.db as unknown as Db, 'quiz', 'qs1', NOW);
    expect(stub.get('grade_index/qs1__u1')).toEqual(foreign);
    expect(stub.get('grade_index/quiz__qs1__u1')).toMatchObject({
      kind: 'quiz',
    });
  });

  it('still lets a session rewrite its own rows when its owner changes', async () => {
    const stub = seed({
      'quiz_sessions/qs1/responses/u1': completed(),
      'grade_index/quiz__qs1__u1': { ...victimRow, ownerUid: 'previous-owner' },
    });
    await recomputeSession(stub.db as unknown as Db, 'quiz', 'qs1', NOW);
    expect(stub.get('grade_index/quiz__qs1__u1')).toMatchObject({
      kind: 'quiz',
      ownerUid: 't1',
    });
  });
});

describe('project rows and the owner class roster', () => {
  const run = {
    'project_runs/t1_p1': {
      teacherUid: 't1',
      title: 'Bridge build',
      classIds: ['c1'],
    },
    'project_runs/t1_p1/groups/g1': {
      classId: 'c1',
      memberUids: ['u1', 'stranger'],
    },
    'project_runs/t1_p1/grades/g1': { points: 16, maxPoints: 20 },
  };
  const write = {
    kind: 'projects' as const,
    sessionId: 't1_p1',
    docId: 'g1',
    before: undefined,
    after: { points: 16, maxPoints: 20 },
  };
  const strangerRow = {
    kind: 'projects',
    sessionId: 't1_p1',
    studentUid: 'stranger',
    ownerUid: 't1',
  };
  const gradeRows = (stub: ReturnType<typeof makeStubFirestore>) =>
    [...stub.store.keys()].filter((k) => k.startsWith('grade_index/'));

  it('writes no row for a member the owner does not teach, and asks about the group class', async () => {
    const stub = makeStubFirestore(run);
    const authority = vi.fn(rosterOf(['u1']));
    await applyDocWrite(stub.db as unknown as Db, write, NOW, authority);
    expect(authority).toHaveBeenCalledWith('t1', 'c1', ['u1', 'stranger']);
    expect(stub.get('grade_index/projects__t1_p1__u1')).toMatchObject({
      kind: 'projects',
      classId: 'c1',
    });
    expect(stub.has('grade_index/projects__t1_p1__stranger')).toBe(false);
  });

  it('keeps, without updating, the existing row of a member the roster no longer vouches for', async () => {
    const stub = makeStubFirestore({
      ...run,
      'grade_index/projects__t1_p1__stranger': strangerRow,
    });
    await applyDocWrite(stub.db as unknown as Db, write, NOW, rosterOf(['u1']));
    expect(stub.get('grade_index/projects__t1_p1__stranger')).toEqual(
      strangerRow
    );
    expect(stub.has('grade_index/projects__t1_p1__u1')).toBe(true);
  });

  it('keeps those rows in a full recompute, and still drops a row for a member the group no longer holds', async () => {
    const stub = makeStubFirestore({
      ...run,
      'grade_index/projects__t1_p1__stranger': strangerRow,
      'grade_index/projects__t1_p1__left': {
        ...strangerRow,
        studentUid: 'left',
      },
    });
    expect(
      await recomputeSession(
        stub.db as unknown as Db,
        'projects',
        't1_p1',
        NOW,
        rosterOf(['u1'])
      )
    ).toEqual({ written: 1, deleted: 1 });
    expect(stub.get('grade_index/projects__t1_p1__stranger')).toEqual(
      strangerRow
    );
    expect(stub.has('grade_index/projects__t1_p1__left')).toBe(false);
    expect(stub.has('grade_index/projects__t1_p1__u1')).toBe(true);
  });

  it('deletes nothing when the roster comes back empty', async () => {
    const stub = makeStubFirestore({
      ...run,
      'grade_index/projects__t1_p1__u1': { ...strangerRow, studentUid: 'u1' },
      'grade_index/projects__t1_p1__stranger': strangerRow,
    });
    expect(
      await recomputeSession(
        stub.db as unknown as Db,
        'projects',
        't1_p1',
        NOW,
        rosterOf([])
      )
    ).toEqual({ written: 0, deleted: 0 });
    expect(gradeRows(stub)).toHaveLength(2);
  });

  it('writes nothing when no class roster vouches for the group', async () => {
    const stub = makeStubFirestore(run);
    await applyDocWrite(stub.db as unknown as Db, write, NOW, rosterOf([]));
    expect(gradeRows(stub)).toEqual([]);
  });

  it('leaves rows in place when the roster lookup fails, so the recompute retries', async () => {
    const stub = makeStubFirestore({
      ...run,
      'grade_index/projects__t1_p1__u1': { ...strangerRow, studentUid: 'u1' },
    });
    const failing: ProjectMemberAuthority = () =>
      Promise.reject(new Error('unavailable'));
    await expect(
      applyDocWrite(stub.db as unknown as Db, write, NOW, failing)
    ).rejects.toThrow('unavailable');
    await expect(
      recomputeSession(
        stub.db as unknown as Db,
        'projects',
        't1_p1',
        NOW,
        failing
      )
    ).rejects.toThrow('unavailable');
    expect(stub.has('grade_index/projects__t1_p1__u1')).toBe(true);
  });
});

describe('Review sessions', () => {
  const recompute = (session: StubData, assignment: StubData = {}) => {
    const stub = seed({
      'quiz_sessions/qs1': { ...quizSession, ...session },
      'users/t1/quiz_assignments/qs1': { questionSnapshot: [], ...assignment },
      'quiz_sessions/qs1/responses/u1': completed(),
      'grade_index/quiz__qs1__u1': {
        kind: 'quiz',
        sessionId: 'qs1',
        studentUid: 'u1',
      },
    });
    return recomputeSession(stub.db as unknown as Db, 'quiz', 'qs1', NOW).then(
      (result) => ({ result, has: stub.has('grade_index/quiz__qs1__u1') })
    );
  };

  it('leaves out a session tagged as a Review', async () => {
    expect(
      await recompute({ widgetKind: 'review', sessionMode: 'student' })
    ).toEqual({ result: { written: 0, deleted: 1 }, has: false });
  });

  it('leaves out an untagged game session', async () => {
    expect((await recompute({ sessionMode: 'game' })).has).toBe(false);
  });

  it('leaves out an untagged teacher-paced session unless it is a view-only share', async () => {
    expect((await recompute({ sessionMode: 'teacher' })).has).toBe(false);
    expect(
      (await recompute({ sessionMode: 'teacher' }, { mode: 'view-only' })).has
    ).toBe(true);
  });

  it('keeps a teacher-paced session tagged as a Quiz', async () => {
    expect(
      (await recompute({ sessionMode: 'teacher', widgetKind: 'quiz' })).has
    ).toBe(true);
  });
});

describe('Resource sessions', () => {
  const recomputeQuiz = (session: StubData) => {
    const stub = seed({
      'quiz_sessions/qs1': { ...quizSession, ...session },
      'quiz_sessions/qs1/responses/u1': completed(),
      'grade_index/quiz__qs1__u1': {
        kind: 'quiz',
        sessionId: 'qs1',
        studentUid: 'u1',
      },
    });
    return recomputeSession(stub.db as unknown as Db, 'quiz', 'qs1', NOW).then(
      () => stub.has('grade_index/quiz__qs1__u1')
    );
  };

  const recomputeMiniApp = (session: StubData) => {
    const stub = makeStubFirestore({
      'mini_app_sessions/m1': {
        teacherUid: 't1',
        appTitle: 'Fractions',
        classIds: ['c1'],
        ...session,
      },
      'mini_app_sessions/m1/submissions/s1': {
        studentUid: 'u1',
        submittedAt: NOW - DAY,
      },
      'grade_index/mini-app__m1__u1': {
        kind: 'mini-app',
        sessionId: 'm1',
        studentUid: 'u1',
      },
    });
    return recomputeSession(
      stub.db as unknown as Db,
      'mini-app',
      'm1',
      NOW
    ).then(() => stub.has('grade_index/mini-app__m1__u1'));
  };

  it('drops the rows of a quiz the teacher marked as a Resource', async () => {
    expect(await recomputeQuiz({ workKind: 'resource' })).toBe(false);
  });

  it('keeps a quiz with no field or marked as Work', async () => {
    expect(await recomputeQuiz({})).toBe(true);
    expect(await recomputeQuiz({ workKind: 'work' })).toBe(true);
  });

  it('treats a mini-app as a Resource unless it is marked as Work', async () => {
    expect(await recomputeMiniApp({})).toBe(false);
    expect(await recomputeMiniApp({ workKind: 'work' })).toBe(true);
  });

  it('recomputes the session when the field flips', () => {
    expect(
      sessionWriteMatters({ workKind: 'work' }, { workKind: 'resource' })
    ).toBe(true);
  });

  it('recomputes the session when a rubric edit refreshes its points', () => {
    expect(
      sessionWriteMatters({ rubricRefreshedAt: 1 }, { rubricRefreshedAt: 2 })
    ).toBe(true);
    expect(sessionWriteMatters({}, { ownTimesTaken: { u1: 1 } })).toBe(true);
  });
});

describe('Mini App results (MINI_APP_RESULTS.md D13)', () => {
  const best = { score: 3, maxScore: 4, attemptNo: 2, gradedBy: 'app' };
  const rowFor = async (session: StubData, submission: StubData) => {
    const stub = makeStubFirestore({
      'mini_app_sessions/m1': {
        teacherUid: 't1',
        appTitle: 'Fractions',
        classIds: ['c1'],
        workKind: 'work',
        ...session,
      },
      'mini_app_sessions/m1/submissions/s1': {
        studentUid: 'u1',
        submittedAt: NOW - DAY,
        ...submission,
      },
    });
    await recomputeSession(stub.db as unknown as Db, 'mini-app', 'm1', NOW);
    return stub.get('grade_index/mini-app__m1__u1') as unknown as IndexRow;
  };

  it('scores a results session from the best attempt', async () => {
    expect(
      await rowFor(
        { resultsVersion: 2 },
        { best: { ...best, gradedBy: 'server' } }
      )
    ).toMatchObject({
      state: 'scored',
      points: 3,
      max: 4,
      rawPct: 75,
      gradedBy: 'server',
      attempts: [],
    });
  });

  it('holds an app-graded best for the teacher, with no student-posted points or max', async () => {
    const forged = { score: 1e9, maxScore: 1e9, gradedBy: 'app' };
    expect(await rowFor({ resultsVersion: 2 }, { best: forged })).toMatchObject(
      {
        state: 'awaiting-grade',
        points: null,
        max: null,
        rawPct: null,
        gradedBy: 'app',
      }
    );
  });

  it('keeps a session without results, or a results session with no score, as completion', async () => {
    for (const row of [
      await rowFor({}, { best }),
      await rowFor({ resultsVersion: 2 }, {}),
      await rowFor({ resultsVersion: 2 }, { best: { ...best, maxScore: 0 } }),
    ]) {
      expect(row).toMatchObject({ state: 'scored', points: null, max: null });
      expect(row).not.toHaveProperty('gradedBy');
    }
  });

  it('rebuilds the row when the best attempt changes', () => {
    expect(
      docWriteMatters({
        kind: 'mini-app',
        sessionId: 'm1',
        docId: 's1',
        before: { studentUid: 'u1', submittedAt: 1, best },
        after: {
          studentUid: 'u1',
          submittedAt: 1,
          best: { ...best, score: 4 },
        },
      })
    ).toBe(true);
  });
});

describe('kill switch', () => {
  it('leaves everything untouched while admin_settings/gradebook_index is off', async () => {
    const stub = seed({
      'admin_settings/gradebook_index': { enabled: false },
      'quiz_sessions/qs1/responses/u1': completed(),
    });
    vi.mocked(admin.firestore).mockReturnValue(stub.db as never);
    await (gradeIndexQuizResponse as unknown as Handler)({
      params: { sessionId: 'qs1', docId: 'u1' },
      data: {
        before: { exists: false, data: () => undefined },
        after: { exists: true, data: () => completed() },
      },
    });
    await (gradeIndexQuizSession as unknown as Handler)({
      params: { sessionId: 'qs1' },
      data: {
        before: { exists: false, data: () => undefined },
        after: { exists: true, data: () => quizSession },
      },
    });
    await runGradeIndexRecompute(stub.db as never);
    const history = (path: string) =>
      path.includes('/attempts/') || path.includes('/attemptScores/');
    const stamp = (w: { path: string; data?: StubData }) =>
      w.path === 'quiz_sessions/qs1/responses/u1' &&
      Object.keys(w.data ?? {}).every(
        (k) => k === 'turnIn' || k === 'modificationLevel'
      );
    expect(stub.writes.filter((w) => !history(w.path) && !stamp(w))).toEqual(
      []
    );
    expect(stub.has('quiz_sessions/qs1/responses/u1/attempts/1')).toBe(true);
  });

  it('runs the triggers once it is on', async () => {
    const stub = seed({ 'quiz_sessions/qs1/responses/u1': completed() });
    vi.mocked(admin.firestore).mockReturnValue(stub.db as never);
    await (gradeIndexQuizResponse as unknown as Handler)({
      params: { sessionId: 'qs1', docId: 'u1' },
      data: {
        before: { exists: false, data: () => undefined },
        after: { exists: true, data: () => completed() },
      },
    });
    expect(stub.has('grade_index/quiz__qs1__u1')).toBe(true);
  });
});

describe('quiz grade docs', () => {
  const GRADE = 'quiz_sessions/qs1/grades/u1';
  const RESPONSE = 'quiz_sessions/qs1/responses/u1';
  const write = (after: StubData) => ({
    kind: 'quiz' as const,
    sessionId: 'qs1',
    docId: 'u1',
    before: undefined,
    after,
  });
  const rowOf = async (
    stub: ReturnType<typeof makeStubFirestore>,
    via: 'trigger' | 'recompute'
  ) => {
    if (via === 'trigger')
      await applyDocWrite(
        stub.db as unknown as Db,
        write(stub.get(RESPONSE) ?? {}),
        NOW
      );
    else await recomputeSession(stub.db as unknown as Db, 'quiz', 'qs1', NOW);
    return stub.get('grade_index/quiz__qs1__u1');
  };

  for (const via of ['trigger', 'recompute'] as const) {
    it(`gives old-shape and new-shape responses the same row (${via})`, async () => {
      const oldShape = seed({ [RESPONSE]: completed({ score: 50 }) });
      const newShape = seed({
        [RESPONSE]: completed(),
        [GRADE]: { score: 50, attempt: 1, updatedAt: NOW - 5 },
      });
      const oldRow = await rowOf(oldShape, via);
      expect(oldRow).toMatchObject({ rawPct: 50, points: 1 });
      expect(await rowOf(newShape, via)).toMatchObject({
        rawPct: oldRow?.rawPct,
        points: oldRow?.points,
      });
    });

    it(`reads the response after a retake (${via})`, async () => {
      const stub = seed({
        [RESPONSE]: completed({ completedAttempts: 2 }),
        [GRADE]: { score: 50, attempt: 1, updatedAt: NOW - 5 },
      });
      expect(await rowOf(stub, via)).toMatchObject({ rawPct: 100 });
    });

    it(`lets a later regrade on the response beat the grade doc (${via})`, async () => {
      const stub = seed({
        [RESPONSE]: completed({ score: 50 }),
        [GRADE]: { score: 90, attempt: 1, updatedAt: NOW - 5 },
      });
      expect(await rowOf(stub, via)).toMatchObject({ rawPct: 50 });
    });

    it(`keeps the response's own score when both are written together (${via})`, async () => {
      const stub = seed({
        [RESPONSE]: completed({ score: 50 }),
        [GRADE]: { score: 90, attempt: 1, updatedAt: NOW - 5 },
      });
      expect(await rowOf(stub, via)).toMatchObject({ rawPct: 50 });
    });

    it(`keeps the grade doc's score after a write to the response alone (${via})`, async () => {
      const stub = seed({
        [RESPONSE]: completed({ lastWriteAt: NOW, classId: 'c1' }),
        [GRADE]: { score: 50, attempt: 1, updatedAt: NOW - DAY },
      });
      stub.updateTimes.set(GRADE, NOW - DAY);
      stub.updateTimes.set(RESPONSE, NOW);
      expect(await rowOf(stub, via)).toMatchObject({ rawPct: 50 });
    });

    it(`reads the response when the grade doc predates its submission (${via})`, async () => {
      const stub = seed({
        [RESPONSE]: completed({ submittedAt: NOW - 2 }),
        [GRADE]: { score: 50, attempt: 1, updatedAt: NOW - 60_000 },
      });
      expect(await rowOf(stub, via)).toMatchObject({ rawPct: 100 });
      const stamped = seed({
        [RESPONSE]: completed({ turnIn: { at: NOW - 2, claimed: NOW - DAY } }),
        [GRADE]: { score: 50, attempt: 1, updatedAt: NOW - 60_000 },
      });
      expect(await rowOf(stamped, via)).toMatchObject({ rawPct: 100 });
    });
  }

  it('updates the row when only the grade doc is written', async () => {
    const stub = seed({
      [RESPONSE]: completed(),
      [GRADE]: { score: 50, attempt: 1, updatedAt: NOW - 5 },
    });
    vi.mocked(admin.firestore).mockReturnValue(stub.db as never);
    expect(await rowOf(stub, 'trigger')).toMatchObject({ rawPct: 50 });
    const regraded = { score: 25, attempt: 1, updatedAt: NOW - 1 };
    await stub.db.doc(GRADE).set(regraded);
    await (gradeIndexQuizGrade as unknown as Handler)({
      params: { sessionId: 'qs1', docId: 'u1' },
      data: {
        before: {
          exists: true,
          data: () => ({ score: 50, attempt: 1, updatedAt: NOW - 5 }),
        },
        after: { exists: true, data: () => regraded },
      },
    });
    expect(stub.get('grade_index/quiz__qs1__u1')).toMatchObject({
      rawPct: 25,
    });
  });

  it('skips a grade doc whose response is gone', async () => {
    const stub = seed({
      [GRADE]: { score: 50, attempt: 1, updatedAt: NOW - 5 },
    });
    vi.mocked(admin.firestore).mockReturnValue(stub.db as never);
    await (gradeIndexQuizGrade as unknown as Handler)({
      params: { sessionId: 'qs1', docId: 'u1' },
      data: {
        before: { exists: false, data: () => undefined },
        after: {
          exists: true,
          data: () => ({ score: 50, attempt: 1, updatedAt: NOW - 5 }),
        },
      },
    });
    expect(stub.has('grade_index/quiz__qs1__u1')).toBe(false);
  });
});

describe('guided learning grade docs', () => {
  const SESSION = 'guided_learning_sessions/gl1';
  const GRADE = `${SESSION}/grades/u1`;
  const RESPONSE = `${SESSION}/responses/u1`;
  const ROW = 'grade_index/guided-learning__gl1__u1';
  const glSeed = (extra: Record<string, StubData>) =>
    seed({
      [SESSION]: {
        teacherUid: 't1',
        title: 'Cells',
        workKind: 'work',
        classIds: ['c1'],
        publicSteps: [{ id: 'q1', question: { type: 'multiple-choice' } }],
      },
      ...extra,
    });
  const finished = (extra: StubData = {}): StubData => ({
    completedAt: NOW - 1000,
    score: null,
    answers: [{ stepId: 'q1', answer: 'A' }],
    ...extra,
  });
  const grade = { score: 50, attempt: 0, updatedAt: NOW - 5 };
  const rowOf = async (
    stub: ReturnType<typeof makeStubFirestore>,
    via: 'trigger' | 'recompute'
  ) => {
    if (via === 'trigger')
      await applyDocWrite(
        stub.db as unknown as Db,
        {
          kind: 'guided-learning',
          sessionId: 'gl1',
          docId: 'u1',
          before: undefined,
          after: stub.get(RESPONSE),
        },
        NOW
      );
    else
      await recomputeSession(
        stub.db as unknown as Db,
        'guided-learning',
        'gl1',
        NOW
      );
    return stub.get(ROW);
  };

  for (const via of ['trigger', 'recompute'] as const) {
    it(`gives old-shape and new-shape responses the same row (${via})`, async () => {
      const oldRow = await rowOf(
        glSeed({ [RESPONSE]: finished({ score: 50 }) }),
        via
      );
      expect(oldRow).toMatchObject({ rawPct: 50 });
      const newRow = await rowOf(
        glSeed({ [RESPONSE]: finished(), [GRADE]: grade }),
        via
      );
      expect(newRow).toMatchObject({
        rawPct: oldRow?.rawPct,
        points: oldRow?.points,
      });
    });

    it(`keeps the response's own score over the grade doc (${via})`, async () => {
      const stub = glSeed({
        [RESPONSE]: finished({ score: 75 }),
        [GRADE]: grade,
      });
      expect(await rowOf(stub, via)).toMatchObject({ rawPct: 75 });
    });

    it(`ignores a grade doc older than the submission (${via})`, async () => {
      const stub = glSeed({
        [RESPONSE]: finished(),
        [GRADE]: { ...grade, updatedAt: NOW - DAY },
      });
      expect(await rowOf(stub, via)).toMatchObject({ rawPct: null });
    });
  }

  it('updates the row when only the grade doc is written', async () => {
    const stub = glSeed({ [RESPONSE]: finished(), [GRADE]: grade });
    vi.mocked(admin.firestore).mockReturnValue(stub.db as never);
    expect(await rowOf(stub, 'trigger')).toMatchObject({ rawPct: 50 });
    const regraded = { ...grade, score: 25, updatedAt: NOW - 1 };
    await stub.db.doc(GRADE).set(regraded);
    await (gradeIndexGuidedLearningGrade as unknown as Handler)({
      params: { sessionId: 'gl1', docId: 'u1' },
      data: {
        before: { exists: true, data: () => grade },
        after: { exists: true, data: () => regraded },
      },
    });
    expect(stub.get(ROW)).toMatchObject({ rawPct: 25 });
  });
});

describe('video activity grade docs', () => {
  const RESPONSE = 'video_activity_sessions/va1/responses/u1';
  const GRADE = 'video_activity_sessions/va1/grades/u1';
  const ROW = 'grade_index/video-activity__va1__u1';
  const mark = (pointsAwarded: number) => ({
    pointsAwarded,
    gradedBy: 't1',
    gradedAt: NOW - 5,
    answeredAt: 1,
  });
  const completed = (extra: StubData = {}): StubData => ({
    studentUid: 'u1',
    completedAt: NOW - 10,
    completedAttempts: 1,
    score: null,
    answers: [{ questionId: 'v1', answer: 'because', answeredAt: 1 }],
    ...extra,
  });
  const graded = (points: number, extra: StubData = {}): StubData => ({
    grading: { v1: mark(points) },
    attempt: 1,
    updatedAt: NOW - 5,
    ...extra,
  });
  const seedVideo = (extra: Record<string, StubData>) =>
    makeStubFirestore({
      'admin_settings/gradebook_index': { enabled: true },
      'video_activity_sessions/va1': {
        teacherUid: 't1',
        classIds: ['c1'],
        publicQuestions: [{ id: 'v1', type: 'SA', text: 'Why?', points: 4 }],
      },
      'video_activity_sessions/va1/key/answers': {
        questions: [{ id: 'v1', type: 'SA', text: 'Why?', points: 4 }],
      },
      ...extra,
    });
  const rowOf = async (
    stub: ReturnType<typeof makeStubFirestore>,
    via: 'trigger' | 'recompute'
  ) => {
    const db = stub.db as unknown as Db;
    if (via === 'trigger')
      await applyDocWrite(
        db,
        {
          kind: 'video-activity',
          sessionId: 'va1',
          docId: 'u1',
          before: undefined,
          after: stub.get(RESPONSE),
        },
        NOW
      );
    else await recomputeSession(db, 'video-activity', 'va1', NOW);
    return stub.get(ROW);
  };

  for (const via of ['trigger', 'recompute'] as const) {
    it(`gives old-shape and new-shape responses the same row (${via})`, async () => {
      const oldShape = seedVideo({
        [RESPONSE]: completed({ grading: { v1: mark(3) } }),
      });
      const newShape = seedVideo({
        [RESPONSE]: completed(),
        [GRADE]: graded(3),
      });
      const oldRow = await rowOf(oldShape, via);
      expect(oldRow).toMatchObject({ rawPct: 75 });
      expect(await rowOf(newShape, via)).toMatchObject({
        rawPct: oldRow?.rawPct,
        points: oldRow?.points,
      });
    });

    it(`prefers the response over a grade doc it disagrees with (${via})`, async () => {
      const stub = seedVideo({
        [RESPONSE]: completed({ grading: { v1: mark(3) } }),
        [GRADE]: graded(1),
      });
      expect(await rowOf(stub, via)).toMatchObject({ rawPct: 75 });
    });

    it(`ignores a grade doc from before a retake (${via})`, async () => {
      const stub = seedVideo({
        [RESPONSE]: completed({ completedAttempts: 2 }),
        [GRADE]: graded(3),
      });
      expect((await rowOf(stub, via))?.rawPct ?? null).toBeNull();
    });
  }

  it('updates the row when only the grade doc is written', async () => {
    const stub = seedVideo({
      [RESPONSE]: completed(),
      [GRADE]: graded(3),
    });
    vi.mocked(admin.firestore).mockReturnValue(stub.db as never);
    await (gradeIndexVideoGrade as unknown as Handler)({
      params: { sessionId: 'va1', docId: 'u1' },
      data: {
        before: { exists: false, data: () => undefined },
        after: { exists: true, data: () => graded(3) },
      },
    });
    expect(stub.get(ROW)).toMatchObject({ rawPct: 75 });
  });
});
