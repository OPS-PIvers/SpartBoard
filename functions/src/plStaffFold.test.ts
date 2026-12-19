import { describe, expect, it, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: vi.fn(),
  auth: vi.fn(),
}));
vi.mock('firebase-functions/v2/https', () => ({
  onCall: (_opts: unknown, handler: unknown) => handler,
  HttpsError: class HttpsError extends Error {},
}));
vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentCreated: (_opts: unknown, handler: unknown) => handler,
  onDocumentWritten: (_opts: unknown, handler: unknown) => handler,
}));

const recordPartMock = vi.hoisted(() =>
  vi.fn(() => Promise.resolve({ ok: true, state: 'completed' }))
);
vi.mock('./plProgress', () => ({ recordPart: recordPartMock }));
vi.mock('./districtStaff', () => ({
  isDistrictStaffEmail: () => Promise.resolve(true),
}));
vi.mock('./featureGrant', () => ({
  isGlobalFeatureGranted: () => Promise.resolve(true),
}));

import type * as admin from './firebaseAdmin';
import { foldNewSession, recordStaffResponse, submitted } from './plStaffFold';
import {
  foldModuleId,
  foldSession,
  isFoldedModule,
  readModule,
} from './plProgressLogic';

const owner = { email: 'Teacher@orono.k12.mn.us', name: 'Tia Teacher' };

describe('foldSession', () => {
  it('makes a one-part module from a staff quiz session', () => {
    const fold = foldSession(
      'quiz',
      's1',
      {
        audience: 'staff',
        teacherUid: 'u1',
        quizId: 'q1',
        quizTitle: 'Data privacy check',
        code: 'ABC123',
      },
      owner,
      10
    );
    expect(fold?.moduleId).toBe('staff-quiz-s1');
    expect(fold?.module).toMatchObject({
      ownerEmail: 'teacher@orono.k12.mn.us',
      ownerName: 'Tia Teacher',
      title: 'Data privacy check',
      status: 'published',
      catalog: false,
      staffLink: true,
      hours: 0,
      parts: [
        {
          id: 'activity',
          kind: 'quiz',
          itemId: 'q1',
          requirement: { kind: 'submit' },
        },
      ],
    });
    expect(fold?.entry).toEqual({
      kind: 'quiz',
      itemId: 'q1',
      sessionId: 's1',
      variant: '',
      code: 'ABC123',
      at: 10,
    });
    expect(readModule(fold?.module)?.staffLink).toBe(true);
  });

  it('asks for what each kind already takes', () => {
    const req = (kind: string, s: Record<string, unknown>) =>
      (
        foldSession(kind, 's', { audience: 'staff', ...s }, owner, 1)?.module
          .parts as { requirement: { kind: string } }[]
      )[0].requirement.kind;
    expect(req('flashcards', { setId: 'f', kind: 'check' })).toBe('submit');
    expect(req('flashcards', { setId: 'f', kind: 'study' })).toBe('view');
    expect(req('mini-app', { appId: 'a', submissionsEnabled: true })).toBe(
      'submit'
    );
    expect(req('mini-app', { appId: 'a' })).toBe('view');
    expect(
      req('guided-learning', { setId: 'g', assignmentMode: 'submissions' })
    ).toBe('submit');
    expect(req('video-activity', { activityId: 'v' })).toBe('submit');
    expect(
      foldSession(
        'flashcards',
        's',
        { audience: 'staff', setId: 'f', kind: 'check' },
        owner,
        1
      )?.entry.variant
    ).toBe('check');
  });

  it('skips student sessions, module-owned sessions and sessions with no source', () => {
    expect(foldSession('quiz', 's', { quizId: 'q' }, owner, 1)).toBeNull();
    expect(
      foldSession(
        'quiz',
        's',
        { audience: 'staff', quizId: 'q', teacherUid: 'pl:m1' },
        owner,
        1
      )
    ).toBeNull();
    expect(
      foldSession('quiz', 's', { audience: 'staff' }, owner, 1)
    ).toBeNull();
    expect(
      foldSession(
        'quiz',
        's',
        { audience: 'staff', quizId: 'q' },
        { email: '', name: '' },
        1
      )
    ).toBeNull();
  });
});

function fakeDb(docs: Record<string, Record<string, unknown>>) {
  const writes: { op: string; path: string; data: unknown }[] = [];
  const ref = (path: string) => ({
    path,
    get: () =>
      Promise.resolve({ exists: path in docs, data: () => docs[path] }),
  });
  const db = {
    doc: ref,
    batch: () => ({
      create: (r: { path: string }, data: unknown) =>
        writes.push({ op: 'create', path: r.path, data }),
      set: (r: { path: string }, data: unknown) =>
        writes.push({ op: 'set', path: r.path, data }),
      commit: () => Promise.resolve(),
    }),
  };
  return { db: db as unknown as admin.firestore.Firestore, writes };
}

describe('foldNewSession', () => {
  const session = {
    audience: 'staff',
    teacherUid: 'u1',
    quizId: 'q1',
    quizTitle: 'Data privacy check',
  };

  it('writes the module, its session map and the session pointer', async () => {
    const { db, writes } = fakeDb({});
    const id = await foldNewSession(db, 'quiz', 's1', session, () =>
      Promise.resolve(owner)
    );
    expect(id).toBe(foldModuleId('quiz', 's1'));
    expect(writes.map((w) => `${w.op} ${w.path}`)).toEqual([
      'create pl_modules/staff-quiz-s1',
      'set pl_sessions/staff-quiz-s1',
      'set quiz_sessions/s1',
    ]);
    expect(writes[2].data).toEqual({
      plModuleId: 'staff-quiz-s1',
      plPartId: 'activity',
    });
  });

  it('writes nothing twice or for a student session', async () => {
    const existing = fakeDb({ 'pl_modules/staff-quiz-s1': {} });
    await foldNewSession(existing.db, 'quiz', 's1', session, () =>
      Promise.resolve(owner)
    );
    expect(existing.writes).toEqual([]);
    const students = fakeDb({});
    const lookup = vi.fn();
    expect(
      await foldNewSession(students.db, 'quiz', 's2', { quizId: 'q1' }, lookup)
    ).toBeNull();
    expect(lookup).not.toHaveBeenCalled();
    expect(students.writes).toEqual([]);
  });
});

describe('recordStaffResponse', () => {
  const pat = () =>
    Promise.resolve({ email: 'pat@orono.k12.mn.us', name: 'Pat Staff' });
  const linkPart = {
    id: 'activity',
    kind: 'quiz',
    itemId: 'q1',
    requirement: { kind: 'view' },
  };
  const linked = (extra: Record<string, Record<string, unknown>> = {}) =>
    fakeDb({
      'quiz_sessions/s1': { plModuleId: 'mod1', plPartId: 'activity' },
      'pl_modules/mod1': { status: 'published', parts: [linkPart] },
      'pl_sessions/mod1': {
        parts: { activity: { kind: 'quiz', itemId: 'q1', sessionId: 's1' } },
      },
      ...extra,
    });

  it("records under the response owner's account identity", async () => {
    recordPartMock.mockClear();
    const { db } = linked();
    await recordStaffResponse(
      db,
      'quiz',
      's1',
      'u2',
      { staffEmail: 'pat@orono.k12.mn.us', staffName: 'Forged Name' },
      () => Promise.resolve(owner),
      pat
    );
    expect(recordPartMock).toHaveBeenCalledWith(
      db,
      { email: 'pat@orono.k12.mn.us', uid: 'u2', name: 'Pat Staff' },
      'mod1',
      'activity',
      ''
    );
  });

  it('ignores a response whose staff email is not its owner account', async () => {
    recordPartMock.mockClear();
    const { db } = linked();
    expect(
      await recordStaffResponse(
        db,
        'quiz',
        's1',
        'attacker',
        { staffEmail: 'pat@orono.k12.mn.us' },
        () => Promise.resolve(owner),
        () => Promise.resolve({ email: 'eve@orono.k12.mn.us', name: 'Eve' })
      )
    ).toBeNull();
    expect(
      await recordStaffResponse(
        db,
        'quiz',
        's1',
        'kid',
        { staffEmail: 'pat@orono.k12.mn.us' },
        () => Promise.resolve(owner),
        () => Promise.resolve(null)
      )
    ).toBeNull();
    expect(recordPartMock).not.toHaveBeenCalled();
  });

  it('still credits an older session the server recorded for the part', async () => {
    recordPartMock.mockClear();
    const { db } = linked({
      'pl_sessions/mod1': {
        parts: { activity: { kind: 'quiz', itemId: 'q1', sessionId: 'new' } },
        history: { activity: ['quiz/s1'] },
      },
    });
    await recordStaffResponse(
      db,
      'quiz',
      's1',
      'u2',
      { staffEmail: 'pat@orono.k12.mn.us' },
      () => Promise.resolve(owner),
      pat
    );
    expect(recordPartMock).toHaveBeenCalledTimes(1);
  });

  it('ignores a session pointing at a module that never linked it', async () => {
    recordPartMock.mockClear();
    const { db } = linked({
      'pl_sessions/mod1': {
        parts: { activity: { kind: 'quiz', itemId: 'q1', sessionId: 'real' } },
      },
    });
    expect(
      await recordStaffResponse(
        db,
        'quiz',
        's1',
        'u2',
        { staffEmail: 'pat@orono.k12.mn.us' },
        () => Promise.resolve(owner),
        pat
      )
    ).toBeNull();
    expect(recordPartMock).not.toHaveBeenCalled();
  });

  it('reads nothing for a student response', async () => {
    const db = {
      doc: () => {
        throw new Error('no reads');
      },
    } as unknown as admin.firestore.Firestore;
    expect(
      await recordStaffResponse(db, 'quiz', 's1', 'kid', { answers: [] })
    ).toBeNull();
  });

  it('waits for a quiz or video attempt to be submitted', async () => {
    const { db } = fakeDb({
      'quiz_sessions/s1': { plModuleId: 'staff-quiz-s1', plPartId: 'activity' },
      'pl_modules/staff-quiz-s1': {
        status: 'published',
        staffLink: true,
        parts: [
          {
            id: 'activity',
            kind: 'quiz',
            itemId: 'q1',
            requirement: { kind: 'submit' },
          },
        ],
      },
    });
    expect(
      await recordStaffResponse(db, 'quiz', 's1', 'u2', {
        staffEmail: 'pat@orono.k12.mn.us',
        status: 'in-progress',
      })
    ).toBeNull();
  });

  it('folds a staff session whose pointer is not written yet', async () => {
    const { db, writes } = fakeDb({
      'quiz_sessions/s1': { audience: 'staff', teacherUid: 'u1', quizId: 'q1' },
    });
    await recordStaffResponse(
      db,
      'quiz',
      's1',
      'u2',
      { staffEmail: 'pat@orono.k12.mn.us', status: 'completed' },
      () => Promise.resolve(owner),
      pat
    );
    expect(writes[0]).toMatchObject({
      op: 'create',
      path: 'pl_modules/staff-quiz-s1',
    });
  });

  it('ignores a staff response on a session no module owns', async () => {
    const { db } = fakeDb({ 'quiz_sessions/s1': {} });
    expect(
      await recordStaffResponse(db, 'quiz', 's1', 'u2', {
        staffEmail: 'pat@orono.k12.mn.us',
        status: 'completed',
      })
    ).toBeNull();
  });
});

describe('isFoldedModule', () => {
  it('trusts staffLink only on the fold’s own session map', () => {
    const map = { parts: { activity: { kind: 'quiz', sessionId: 's1' } } };
    expect(isFoldedModule('staff-quiz-s1', map)).toBe(true);
    expect(isFoldedModule('my-module', map)).toBe(false);
    expect(isFoldedModule('staff-quiz-s1', undefined)).toBe(false);
    expect(isFoldedModule('staff-quiz-s1', { parts: { activity: 5 } })).toBe(
      false
    );
  });
});

describe('submitted', () => {
  it('reads each kind’s own finished marker', () => {
    expect(submitted('quiz', { status: 'completed' })).toBe(true);
    expect(submitted('quiz', { status: 'in-progress', submittedAt: 5 })).toBe(
      false
    );
    expect(submitted('video-activity', { completedAt: 5 })).toBe(true);
    expect(submitted('guided-learning', { completedAt: 5 })).toBe(true);
    expect(submitted('mini-app', { submittedAt: 5 })).toBe(true);
    expect(submitted('flashcards', {})).toBe(false);
  });
});
