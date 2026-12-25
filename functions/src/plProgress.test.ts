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

const scored = vi.hoisted((): { row: { state: string; rawPct?: number } } => ({
  row: { state: 'scored', rawPct: 33 },
}));
vi.mock('./gradebook/gradeIndex', () => ({
  loadSessionContext: () =>
    Promise.resolve({ kind: 'quiz', score: () => scored.row }),
}));
vi.mock('./gradebook/gradeReaders', () => ({
  withGradeDocs: (_db: unknown, _kind: unknown, _ref: unknown, rows: unknown) =>
    Promise.resolve(rows),
}));

import type * as admin from './firebaseAdmin';
import { freshPart, openModule, recordPart } from './plProgress';

type Docs = Record<string, Record<string, unknown>>;
interface FakeRef {
  path: string;
  id: string;
  get: () => Promise<unknown>;
  collection: (sub: string) => FakeCollection;
}
interface FakeCollection {
  path: string;
  doc: (id?: string) => FakeRef;
  where: (
    field: string,
    op: string,
    value: unknown
  ) => { get: () => Promise<unknown> };
}

function fakeDb(docs: Docs) {
  const snap = (path: string) => ({
    id: path.split('/').pop() ?? '',
    exists: path in docs,
    data: () => docs[path],
    ref: ref(path),
  });
  const children = (name: string) =>
    Object.keys(docs)
      .filter(
        (p) =>
          p.startsWith(`${name}/`) &&
          p.split('/').length === name.split('/').length + 1
      )
      .map(snap);
  function ref(path: string): FakeRef {
    return {
      path,
      id: path.split('/').pop() ?? '',
      get: () => Promise.resolve(snap(path)),
      collection: (sub: string) => collection(`${path}/${sub}`),
    };
  }
  const set = (r: { path: string }, data: Record<string, unknown>) => {
    docs[r.path] = data;
  };
  function collection(name: string): FakeCollection {
    return {
      path: name,
      doc: (id = 'auto') => ref(`${name}/${id}`),
      where: (field: string, _op: string, value: unknown) => ({
        get: () =>
          Promise.resolve({
            docs: children(name).filter(
              (d) => docs[d.ref.path][field] === value
            ),
          }),
      }),
    };
  }
  const db = {
    doc: ref,
    collection,
    getAll: (...refs: FakeRef[]) => Promise.all(refs.map((r) => r.get())),
    runTransaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> =>
      fn({
        get: (r: { path: string; doc?: unknown }) =>
          Promise.resolve(r.doc ? { docs: children(r.path) } : snap(r.path)),
        set,
        create: set,
        delete: (r: { path: string }) => {
          delete docs[r.path];
        },
      }),
  };
  return { db: db as unknown as admin.firestore.Firestore, docs };
}

const who = { email: 'pat@orono.k12.mn.us', uid: 'u1', name: 'Pat Staff' };
const ORG = 'organizations/orono';
const DAY = 24 * 3600_000;

describe.each([
  [
    'guided-learning',
    'guided_learning_sessions/s1/responses/u1',
    'completedAt',
  ],
  ['mini-app', 'mini_app_sessions/s1/submissions/u1', 'submittedAt'],
  ['flashcards', 'flashcard_sessions/s1/progress/u1', 'submittedAt'],
] as const)('a repeat cycle of a %s Part', (kind, responsePath, field) => {
  const setup = () => {
    const now = Date.now();
    const finishedAt = now - 400 * DAY;
    const { db, docs } = fakeDb({
      [`${ORG}/members/${who.email}`]: { positionId: '', buildingIds: [] },
      'pl_modules/m1': {
        title: 'Data privacy',
        status: 'published',
        catalog: false,
        hours: 1,
        parts: [
          { id: 'act', kind, itemId: 'i1', requirement: { kind: 'submit' } },
        ],
        ownerEmail: 'ann@orono.k12.mn.us',
      },
      'pl_assignments/a1': {
        moduleId: 'm1',
        emails: [who.email],
        positionIds: [],
        buildingIds: [],
        repeat: { kind: 'after', months: 12 },
      },
      'pl_sessions/m1': {
        parts: {
          act: {
            kind,
            itemId: 'i1',
            sessionId: 's1',
            variant: kind === 'flashcards' ? 'check' : '',
          },
        },
      },
      [`pl_progress/${who.email}/items/m1`]: {
        moduleId: 'm1',
        moduleVersion: 1,
        assignmentId: 'a1',
        state: 'completed',
        parts: { act: { at: finishedAt } },
        startedAt: finishedAt - DAY,
        updatedAt: finishedAt,
        completedAt: finishedAt,
      },
      [responsePath]: {
        staffEmail: who.email,
        [field]: finishedAt - 1000,
      },
    });
    return { db, docs };
  };

  it('needs a new submission before the Part finishes again', async () => {
    const { db, docs } = setup();
    expect(await recordPart(db, who, 'm1', 'act', '')).toMatchObject({
      ok: false,
      message: 'Submit the activity first.',
    });

    expect(await freshPart(db, who, 'm1', 'act')).toEqual({
      ok: true,
      reset: true,
    });
    expect(docs[responsePath]).toBeUndefined();
    expect(await recordPart(db, who, 'm1', 'act', '')).toMatchObject({
      ok: false,
      message: 'Submit the activity first.',
    });

    docs[responsePath] = { staffEmail: who.email, [field]: Date.now() };
    expect(await freshPart(db, who, 'm1', 'act')).toEqual({
      ok: true,
      reset: false,
    });
    expect(await recordPart(db, who, 'm1', 'act', '')).toEqual({
      ok: true,
      state: 'completed',
    });
  });

  it('archives last cycle’s response under the learner’s progress', async () => {
    const { db, docs } = setup();
    const progressPath = `pl_progress/${who.email}/items/m1`;
    const cycleFrom = Number(docs[progressPath].completedAt);
    const old = docs[responsePath];
    if (kind === 'mini-app') {
      docs[`${responsePath}/attempts/1`] = { attemptNo: 1, payload: 'a' };
      docs[`${responsePath}/attempts/2`] = { attemptNo: 2, payload: 'b' };
    }
    expect(await freshPart(db, who, 'm1', 'act')).toEqual({
      ok: true,
      reset: true,
    });
    const archive = `${progressPath}/archivedCycles/act-${cycleFrom}`;
    expect(docs[archive]).toMatchObject({
      partId: 'act',
      kind,
      sessionId: 's1',
      cycleFrom,
      response: old,
    });
    const left = Object.keys(docs).filter((p) => p.startsWith(responsePath));
    expect(left).toEqual([]);
    if (kind === 'mini-app') {
      expect(docs[`${archive}/attempts/1`]).toEqual({
        attemptNo: 1,
        payload: 'a',
      });
      expect(docs[`${archive}/attempts/2`]).toEqual({
        attemptNo: 2,
        payload: 'b',
      });
    }
  });

  it('does nothing when a Part that already reset opens again', async () => {
    const { db, docs } = setup();
    expect(await freshPart(db, who, 'm1', 'act')).toEqual({
      ok: true,
      reset: true,
    });
    const after = JSON.stringify(docs);
    expect(await freshPart(db, who, 'm1', 'act')).toEqual({
      ok: true,
      reset: false,
    });
    expect(JSON.stringify(docs)).toBe(after);
  });

  it('resets from a stored cycle that is already in progress', async () => {
    const { db, docs } = setup();
    const progressPath = `pl_progress/${who.email}/items/m1`;
    const cycleFrom = Number(docs[progressPath].completedAt);
    docs[progressPath] = {
      moduleId: 'm1',
      moduleVersion: 1,
      assignmentId: 'a1',
      state: 'in-progress',
      parts: {},
      cycleFrom,
      startedAt: Date.now() - DAY,
      updatedAt: Date.now() - DAY,
      completedAt: null,
    };
    expect(await freshPart(db, who, 'm1', 'act')).toEqual({
      ok: true,
      reset: true,
    });
    expect(docs[responsePath]).toBeUndefined();
    expect(
      docs[`${progressPath}/archivedCycles/act-${cycleFrom}`]
    ).toBeDefined();
  });

  it('leaves the response alone before the module repeats', async () => {
    const { db, docs } = setup();
    const progress = docs[`pl_progress/${who.email}/items/m1`];
    docs[`pl_progress/${who.email}/items/m1`] = {
      ...progress,
      completedAt: Date.now() - DAY,
    };
    expect(await freshPart(db, who, 'm1', 'act')).toEqual({
      ok: true,
      reset: false,
    });
    expect(docs[responsePath]).toBeDefined();
  });

  it('never resets another account’s response', async () => {
    const { db, docs } = setup();
    docs[responsePath] = {
      staffEmail: 'someone@orono.k12.mn.us',
      [field]: 1,
    };
    expect(await freshPart(db, who, 'm1', 'act')).toEqual({
      ok: true,
      reset: false,
    });
    expect(docs[responsePath]).toBeDefined();
  });
});

describe('a quiz Part with a passing score', () => {
  const setup = () =>
    fakeDb({
      [`${ORG}/members/${who.email}`]: { positionId: '', buildingIds: [] },
      'pl_modules/m1': {
        title: 'Data privacy',
        status: 'published',
        catalog: false,
        hours: 1,
        parts: [
          {
            id: 'quiz',
            kind: 'quiz',
            itemId: 'q1',
            requirement: { kind: 'score', minPercent: 80 },
          },
        ],
        ownerEmail: 'ann@orono.k12.mn.us',
      },
      'pl_assignments/a1': {
        moduleId: 'm1',
        emails: [who.email],
        positionIds: [],
        buildingIds: [],
      },
      'pl_sessions/m1': {
        parts: {
          quiz: { kind: 'quiz', itemId: 'q1', sessionId: 's1', variant: '' },
        },
      },
      'quiz_sessions/s1/responses/u1': {
        staffEmail: who.email,
        status: 'completed',
      },
    }).db;

  it('offers another attempt when the score is too low', async () => {
    scored.row = { state: 'scored', rawPct: 33 };
    expect(await recordPart(setup(), who, 'm1', 'quiz', '')).toMatchObject({
      ok: false,
      message: 'Your score was 33%. 80% is needed. Take it again.',
      details: { takeAgain: true },
    });
  });

  it('does not offer another attempt while the answers wait for a grade', async () => {
    scored.row = { state: 'awaiting-grade' };
    const outcome = await recordPart(setup(), who, 'm1', 'quiz', '');
    expect(outcome).toMatchObject({ ok: false, code: 'failed-precondition' });
    expect(outcome).not.toHaveProperty('details');
  });
});

describe('a module with a minimum time', () => {
  const progressPath = `pl_progress/${who.email}/items/m1`;
  const setup = (minMinutes = 30) =>
    fakeDb({
      [`${ORG}/members/${who.email}`]: { positionId: '', buildingIds: [] },
      'pl_modules/m1': {
        title: 'Data privacy',
        status: 'published',
        catalog: false,
        hours: 1,
        minMinutes,
        parts: [
          { id: 'read', kind: 'link', requirement: { kind: 'view' } },
          { id: 'think', kind: 'reflection', requirement: { kind: 'submit' } },
        ],
        ownerEmail: 'ann@orono.k12.mn.us',
      },
      'pl_assignments/a1': {
        moduleId: 'm1',
        emails: [who.email],
        positionIds: [],
        buildingIds: [],
      },
    });

  it('can’t finish before the minimum, even with every Part done', async () => {
    const { db, docs } = setup();
    expect(await openModule(db, who, 'm1')).toEqual({ ok: true, opened: true });
    expect(await recordPart(db, who, 'm1', 'read', '')).toEqual({
      ok: true,
      state: 'in-progress',
    });
    expect(await recordPart(db, who, 'm1', 'think', 'Notes')).toMatchObject({
      ok: false,
      code: 'failed-precondition',
      message:
        'This module has a minimum time of 30 minutes. Try again in 30 minutes.',
    });
    expect(docs[progressPath]).toMatchObject({ state: 'in-progress' });
    expect(Object.keys(docs).some((p) => p.startsWith('pl_records/'))).toBe(
      false
    );
  });

  it('finishes once the minimum has passed since the module opened', async () => {
    const { db, docs } = setup();
    await openModule(db, who, 'm1');
    await recordPart(db, who, 'm1', 'read', '');
    docs[progressPath] = {
      ...docs[progressPath],
      startedAt: Date.now() - 31 * 60_000,
    };
    expect(await recordPart(db, who, 'm1', 'think', 'Notes')).toEqual({
      ok: true,
      state: 'completed',
    });
  });

  it('keeps the first open time when the module opens again', async () => {
    const { db, docs } = setup();
    await openModule(db, who, 'm1');
    const startedAt = Date.now() - 10 * 60_000;
    docs[progressPath] = { ...docs[progressPath], startedAt };
    expect(await openModule(db, who, 'm1')).toEqual({
      ok: true,
      opened: false,
    });
    expect(docs[progressPath]).toMatchObject({ startedAt });
  });

  it('starts the clock on a first try that skipped opening the module', async () => {
    const { db, docs } = setup();
    docs['pl_modules/m1'].parts = [
      { id: 'think', kind: 'reflection', requirement: { kind: 'submit' } },
    ];
    expect(await recordPart(db, who, 'm1', 'think', 'Notes')).toMatchObject({
      ok: false,
    });
    expect(docs[progressPath]).toMatchObject({
      state: 'in-progress',
      parts: {},
    });
    expect(typeof docs[progressPath].startedAt).toBe('number');
  });

  it('finishes at once when the module has no minimum', async () => {
    const { db } = setup(0);
    await recordPart(db, who, 'm1', 'read', '');
    expect(await recordPart(db, who, 'm1', 'think', 'Notes')).toEqual({
      ok: true,
      state: 'completed',
    });
  });

  it('does not open a module that isn’t assigned', async () => {
    const { db, docs } = setup();
    delete docs['pl_assignments/a1'];
    expect(await openModule(db, who, 'm1')).toMatchObject({
      ok: false,
      code: 'permission-denied',
    });
    expect(docs[progressPath]).toBeUndefined();
  });
});
