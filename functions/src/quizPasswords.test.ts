import { describe, it, expect, vi } from 'vitest';

const { FakeFieldPath, DELETE } = vi.hoisted(() => {
  class FakeFieldPath {
    segments: string[];
    constructor(...segments: string[]) {
      this.segments = segments;
    }
  }
  return { FakeFieldPath, DELETE: { __delete: true } };
});

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { serverTimestamp: () => 'SERVER_TS', delete: () => DELETE },
    FieldPath: FakeFieldPath,
  }),
  auth: vi.fn(),
}));
vi.mock('firebase-functions/v2/https', () => {
  class FakeHttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  }
  return {
    onCall: (_opts: unknown, handler: unknown) => handler,
    HttpsError: FakeHttpsError,
  };
});
vi.mock('./functionsInit', () => ({}));
vi.mock('./secrets', () => ({ STUDENT_PSEUDONYM_HMAC_SECRET: {} }));
vi.mock('./featureGrant', () => ({ isGlobalFeatureGranted: vi.fn() }));
vi.mock('./studentTargetDirectory', () => ({
  parseRef: (r: { kind: string; sourcedId?: string; email?: string }) =>
    r.kind === 'classlink' && r.sourcedId
      ? { kind: 'classlink', sourcedId: r.sourcedId }
      : r.kind === 'test' && r.email
        ? { kind: 'test', email: r.email }
        : null,
  refKey: (r: { kind: string; sourcedId?: string; email?: string }) =>
    r.kind === 'classlink' ? `classlink:${r.sourcedId}` : `test:${r.email}`,
  uidForRef: (r: { sourcedId?: string; email?: string }) =>
    `uid-${r.sourcedId ?? r.email}`,
}));

import {
  expectedPassword,
  handleSetQuizPasswords,
  handleUnlockQuiz,
  needsPassword,
  parseSetQuizPasswordsInput,
  passwordMatches,
  planPasswordChange,
  PASSWORD_TRY_LIMIT,
  SESSION_TRY_LIMIT,
  type StoredQuizPasswords,
} from './quizPasswords';

type Doc = Record<string, unknown>;
type Db = Parameters<typeof handleUnlockQuiz>[0];

function setPath(target: Doc, path: string[], value: unknown) {
  let node = target;
  for (const seg of path.slice(0, -1)) {
    const next = (node[seg] as Doc | undefined) ?? {};
    node[seg] = { ...next };
    node = node[seg] as Doc;
  }
  const last = path[path.length - 1];
  if (value === DELETE) delete node[last];
  else node[last] = value;
}

function makeDb(docs: Record<string, Doc>) {
  const snap = (path: string) => ({
    exists: docs[path] !== undefined,
    data: () => docs[path],
    get: (f: string) => docs[path]?.[f],
  });
  const docRef = (path: string): Record<string, unknown> => ({
    path,
    get: () => Promise.resolve(snap(path)),
    collection: (sub: string) => collectionRef(`${path}/${sub}`),
  });
  const collectionRef = (path: string) => ({
    doc: (id: string) => docRef(`${path}/${id}`),
  });
  const apply = (path: string, pairs: unknown[]) => {
    const next = { ...(docs[path] ?? {}) };
    for (let i = 0; i < pairs.length; i += 2) {
      const f = pairs[i];
      const segs = f instanceof FakeFieldPath ? f.segments : [f as string];
      setPath(next, segs, pairs[i + 1]);
    }
    docs[path] = next;
  };
  return {
    collection: (c: string) => collectionRef(c),
    doc: (p: string) => docRef(p),
    runTransaction: (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: (ref: { path: string }) => Promise.resolve(snap(ref.path)),
        update: (ref: { path: string }, ...rest: unknown[]) =>
          apply(ref.path, rest),
        set: (ref: { path: string }, data: Doc) => {
          docs[ref.path] = data;
        },
        delete: (ref: { path: string }) => {
          delete docs[ref.path];
        },
      }),
  } as unknown as Db;
}

const SESSION = 'quiz_sessions/s1';
const KEY = 'users/t1/quiz_assignments/s1/key/passwords';
const none: StoredQuizPasswords = { everyone: null, byUid: {}, byRef: {} };
const uidOf = (key: string) => `uid-${key.split(':')[1]}`;

describe('password rules', () => {
  it('a student password wins and the class password stops working for them', () => {
    const stored = { everyone: 'class', byUid: { a: 'mine' }, byRef: {} };
    expect(expectedPassword(stored, 'a')).toBe('mine');
    expect(expectedPassword(stored, 'b')).toBe('class');
  });

  it('only students with their own password need one when there is no class password', () => {
    const s = { passwordStudents: { a: true } };
    expect(needsPassword(s, 'a')).toBe(true);
    expect(needsPassword(s, 'b')).toBe(false);
    expect(needsPassword({ ...s, passwordPassed: { a: true } }, 'a')).toBe(
      false
    );
    expect(needsPassword({ passwordAll: true }, 'b')).toBe(true);
  });

  it('ignores case and outer spaces', () => {
    expect(passwordMatches('Room 12', '  room 12 ')).toBe(true);
    expect(passwordMatches('Room 12', 'room12')).toBe(false);
  });

  it('rejects long passwords and foreign keys', () => {
    expect(() =>
      parseSetQuizPasswordsInput({ sessionId: 's1', everyone: 'x'.repeat(41) })
    ).toThrow();
    expect(() =>
      parseSetQuizPasswordsInput({ sessionId: 's1', byRef: { bad: 'x' } })
    ).toThrow();
    expect(() =>
      parseSetQuizPasswordsInput({ sessionId: 's1', byUid: { 'a.b': 'x' } })
    ).toThrow();
  });
});

describe('planPasswordChange', () => {
  it('maps stepper students to their uid and marks them', () => {
    const plan = planPasswordChange(
      none,
      {
        sessionId: 's1',
        everyone: 'class',
        byRef: { 'classlink:s9': 'own' },
        refsComplete: true,
        byUid: {},
      },
      uidOf,
      []
    );
    expect(plan.stored.byUid).toEqual({ 'uid-s9': 'own' });
    expect(plan.passwordAll).toBe(true);
    expect(plan.passwordStudents).toEqual({ 'uid-s9': true });
  });

  it('drops stepper students left out of a complete list', () => {
    const prior = {
      everyone: null,
      byUid: { 'uid-s9': 'own', mon: 'm' },
      byRef: { 'classlink:s9': 'own' },
    };
    const plan = planPasswordChange(
      prior,
      { sessionId: 's1', byRef: {}, refsComplete: true, byUid: {} },
      uidOf,
      []
    );
    expect(plan.stored.byUid).toEqual({ mon: 'm' });
    expect(plan.stored.byRef).toEqual({});
  });

  it('a monitor password replaces a stepper one and revokes the old pass', () => {
    const prior = {
      everyone: 'class',
      byUid: { 'uid-s9': 'own' },
      byRef: { 'classlink:s9': 'own' },
    };
    const plan = planPasswordChange(
      prior,
      {
        sessionId: 's1',
        byRef: {},
        refsComplete: false,
        byUid: { 'uid-s9': 'makeup' },
      },
      uidOf,
      ['uid-s9', 'other']
    );
    expect(plan.stored.byRef).toEqual({});
    expect(plan.stored.byUid).toEqual({ 'uid-s9': 'makeup' });
    expect(plan.revoke).toEqual(['uid-s9']);
  });

  it('a new class password revokes only class-password passes', () => {
    const prior = { everyone: 'old', byUid: { a: 'own' }, byRef: {} };
    const plan = planPasswordChange(
      prior,
      {
        sessionId: 's1',
        everyone: 'new',
        byRef: {},
        refsComplete: false,
        byUid: {},
      },
      uidOf,
      ['a', 'b']
    );
    expect(plan.revoke).toEqual(['b']);
  });
});

describe('handleSetQuizPasswords', () => {
  const teacher = { uid: 't1', email: 't@x.org', studentRole: false };

  it('saves the passwords where students cannot read them and marks the session', async () => {
    const docs: Record<string, Doc> = {
      [SESSION]: { teacherUid: 't1', questionsInContent: true },
    };
    await handleSetQuizPasswords(
      makeDb(docs),
      teacher,
      { sessionId: 's1', everyone: ' Room 12 ', byUid: { a: 'own' } },
      'secret',
      () => Promise.resolve(true)
    );
    expect(docs[KEY]).toMatchObject({
      everyone: 'Room 12',
      byUid: { a: 'own' },
    });
    expect(docs[SESSION]).toMatchObject({
      passwordAll: true,
      passwordStudents: { a: true },
    });
    expect(JSON.stringify(docs[SESSION])).not.toContain('Room 12');
  });

  it('refuses another teacher, students, the flag off and a quiz with open questions', async () => {
    const docs = () => ({
      [SESSION]: { teacherUid: 't1', questionsInContent: true },
    });
    const run = (d: Record<string, Doc>, caller = teacher, allowed = true) =>
      handleSetQuizPasswords(
        makeDb(d),
        caller,
        { sessionId: 's1', everyone: 'x' },
        'secret',
        () => Promise.resolve(allowed)
      );
    await expect(run(docs(), { ...teacher, uid: 't2' })).rejects.toThrow();
    await expect(
      run(docs(), { ...teacher, studentRole: true })
    ).rejects.toThrow();
    await expect(run(docs(), teacher, false)).rejects.toThrow();
    await expect(run({ [SESSION]: { teacherUid: 't1' } })).rejects.toThrow();
  });

  it('clearing every password clears the session marks', async () => {
    const docs: Record<string, Doc> = {
      [SESSION]: {
        teacherUid: 't1',
        questionsInContent: true,
        passwordAll: true,
        passwordPassed: { a: true },
      },
      [KEY]: { everyone: 'x', byUid: {}, byRef: {} },
    };
    await handleSetQuizPasswords(
      makeDb(docs),
      teacher,
      { sessionId: 's1', everyone: null },
      'secret',
      () => Promise.resolve(false)
    );
    expect(docs[SESSION].passwordAll).toBeUndefined();
    expect(docs[SESSION].passwordPassed).toBeUndefined();
  });
});

describe('per-student passwords and anonymous joins (jiMyp)', () => {
  const teacher = { uid: 't1', email: 't@x.org', studentRole: false };
  const set = (docs: Record<string, Doc>, input: Record<string, unknown>) =>
    handleSetQuizPasswords(
      makeDb(docs),
      teacher,
      { sessionId: 's1', ...input },
      'secret',
      () => Promise.resolve(true)
    );

  it('makes the session sign-in only in the same write as a student password', async () => {
    const docs: Record<string, Doc> = {
      [SESSION]: { teacherUid: 't1', questionsInContent: true },
    };
    await set(docs, { byUid: { a: 'own' } });
    expect(docs[SESSION]).toMatchObject({
      passwordStudents: { a: true },
      allowAnonymousJoin: false,
    });
  });

  it('never leaves student passwords on a session that admits anonymous joins', async () => {
    const docs: Record<string, Doc> = {
      [SESSION]: {
        teacherUid: 't1',
        questionsInContent: true,
        allowAnonymousJoin: true,
      },
    };
    await set(docs, { byRef: { 'classlink:s9': 'pw' } });
    expect(docs[SESSION].passwordStudents).toEqual({ 'uid-s9': true });
    expect(docs[SESSION].allowAnonymousJoin).toBe(false);
    await set(docs, { byUid: { b: 'pw2' } });
    expect(docs[SESSION].allowAnonymousJoin).toBe(false);
  });

  it('reopens anonymous joins when the last student password goes, but only if passwords closed them', async () => {
    const docs: Record<string, Doc> = {
      [SESSION]: { teacherUid: 't1', questionsInContent: true },
    };
    await set(docs, { byUid: { a: 'own' } });
    await set(docs, { byUid: { a: null } });
    expect(docs[SESSION].passwordStudents).toBeUndefined();
    expect(docs[SESSION].allowAnonymousJoin).toBe(true);

    const closed: Record<string, Doc> = {
      [SESSION]: {
        teacherUid: 't1',
        questionsInContent: true,
        allowAnonymousJoin: false,
      },
    };
    await set(closed, { byUid: { a: 'own' } });
    await set(closed, { byUid: { a: null } });
    expect(closed[SESSION].allowAnonymousJoin).toBe(false);
  });

  it('leaves anonymous joins alone for a class password only', async () => {
    const docs: Record<string, Doc> = {
      [SESSION]: { teacherUid: 't1', questionsInContent: true },
    };
    await set(docs, { everyone: 'Room 12' });
    expect(docs[SESSION].allowAnonymousJoin).toBeUndefined();
  });
});

describe('handleUnlockQuiz', () => {
  const STUDENT = { studentRole: true };
  const seed = (): Record<string, Doc> => ({
    [SESSION]: {
      teacherUid: 't1',
      passwordAll: true,
      passwordStudents: { a: true },
    },
    [KEY]: { everyone: 'class', byUid: { a: 'own' }, byRef: {} },
  });

  it('lets a student in with the class password', async () => {
    const docs = seed();
    const res = await handleUnlockQuiz(
      makeDb(docs),
      'b',
      STUDENT,
      {
        sessionId: 's1',
        password: 'CLASS',
      },
      0
    );
    expect(res.ok).toBe(true);
    expect(docs[SESSION].passwordPassed).toEqual({ b: true });
  });

  it('turns away the class password for a student with their own', async () => {
    const docs = seed();
    const res = await handleUnlockQuiz(
      makeDb(docs),
      'a',
      STUDENT,
      {
        sessionId: 's1',
        password: 'class',
      },
      0
    );
    expect(res.ok).toBe(false);
    expect(docs[SESSION].passwordPassed).toBeUndefined();
    const own = await handleUnlockQuiz(
      makeDb(docs),
      'a',
      STUDENT,
      {
        sessionId: 's1',
        password: 'own',
      },
      0
    );
    expect(own.ok).toBe(true);
  });

  it('makes a student wait after too many wrong passwords', async () => {
    const docs = seed();
    const db = makeDb(docs);
    for (let i = 0; i < PASSWORD_TRY_LIMIT; i++) {
      await handleUnlockQuiz(
        db,
        'b',
        STUDENT,
        { sessionId: 's1', password: 'no' },
        1000
      );
    }
    const res = await handleUnlockQuiz(
      db,
      'b',
      STUDENT,
      {
        sessionId: 's1',
        password: 'class',
      },
      2000
    );
    expect(res.ok).toBe(false);
    expect(res.waitMinutes).toBeGreaterThan(0);
    const later = await handleUnlockQuiz(
      db,
      'b',
      STUDENT,
      {
        sessionId: 's1',
        password: 'class',
      },
      1000 + 16 * 60 * 1000
    );
    expect(later.ok).toBe(true);
  });

  it('refuses a student token from another class', async () => {
    const docs = seed();
    docs[SESSION].classIds = ['c1'];
    await expect(
      handleUnlockQuiz(
        makeDb(docs),
        'b',
        { studentRole: true, classIds: ['c2'] },
        { sessionId: 's1', password: 'class' },
        0
      )
    ).rejects.toThrow();
  });

  it('refuses a caller without a student token', async () => {
    await expect(
      handleUnlockQuiz(
        makeDb(seed()),
        'b',
        {},
        { sessionId: 's1', password: 'class' },
        0
      )
    ).rejects.toThrow();
  });

  it('stops every guess once the whole quiz has too many wrong ones', async () => {
    const docs = seed();
    const db = makeDb(docs);
    for (let i = 0; i < SESSION_TRY_LIMIT; i++)
      await handleUnlockQuiz(
        db,
        `u${i}`,
        STUDENT,
        { sessionId: 's1', password: 'no' },
        1000
      );
    const first = await handleUnlockQuiz(
      db,
      'b',
      STUDENT,
      { sessionId: 's1', password: 'class' },
      2000
    );
    expect(first.ok).toBe(true);
    await handleUnlockQuiz(
      db,
      'u0',
      STUDENT,
      { sessionId: 's1', password: 'no' },
      2000
    );
    const again = await handleUnlockQuiz(
      db,
      'u0',
      STUDENT,
      { sessionId: 's1', password: 'class' },
      3000
    );
    expect(again).toEqual({ ok: false, waitMinutes: 15 });
  });
});
