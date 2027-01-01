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
vi.mock('./districtStaff', () => ({
  isDistrictStaffEmail: () => Promise.resolve(true),
  isDistrictStaffToken: () => Promise.resolve(true),
}));
vi.mock('./featureGrant', () => ({
  isGlobalFeatureGranted: () => Promise.resolve(true),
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
import { recordStaffResponse } from './plStaffFold';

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

describe('a Feedback form Part', () => {
  const setup = () =>
    fakeDb({
      [`${ORG}/members/${who.email}`]: { positionId: '', buildingIds: [] },
      'pl_modules/m1': {
        title: 'Data privacy',
        status: 'published',
        catalog: true,
        hours: 1,
        parts: [
          {
            id: 'fb',
            kind: 'feedback',
            statements: [{ id: 's1', text: 'Useful' }],
            requirement: { kind: 'submit' },
          },
        ],
        ownerEmail: 'ann@orono.k12.mn.us',
      },
    });
  const rate = (db: ReturnType<typeof setup>['db'], ratings: unknown) =>
    recordPart(db, who, 'm1', 'fb', '', '', null, ratings);

  it('saves the ratings with the progress and leaves them off the record', async () => {
    const { db, docs } = setup();
    expect(await rate(db, { s1: 4 })).toEqual({ ok: true, state: 'completed' });
    expect(docs[`pl_progress/${who.email}/items/m1`].parts).toMatchObject({
      fb: { ratings: { s1: 4 } },
    });
    const shared = Object.entries(docs).filter(
      ([k]) => k.startsWith('pl_records/') || k.startsWith('pl_certificates/')
    );
    expect(shared).toHaveLength(2);
    expect(JSON.stringify(shared)).not.toContain('ratings');
  });

  it('refuses a form with a statement left out', async () => {
    const { db, docs } = setup();
    expect(await rate(db, {})).toMatchObject({
      ok: false,
      message: 'Rate every statement first.',
    });
    expect(docs[`pl_progress/${who.email}/items/m1`]).toBeUndefined();
  });
});

describe('an Upload Part', () => {
  const setup = (emails: string[]) =>
    fakeDb({
      [`${ORG}/members/${who.email}`]: { positionId: '', buildingIds: [] },
      'pl_modules/m1': {
        title: 'Data privacy',
        status: 'published',
        catalog: false,
        hours: 1,
        parts: [{ id: 'up', kind: 'upload', requirement: { kind: 'submit' } }],
        ownerEmail: 'ann@orono.k12.mn.us',
      },
      'pl_assignments/a1': {
        moduleId: 'm1',
        emails,
        positionIds: [],
        buildingIds: [],
      },
    });
  const file = { id: '1AbCdEfGhIjKlMnOpQrSt', name: 'cert.pdf', size: 10 };

  it('finishes the module with the file', async () => {
    const { db, docs } = setup([who.email]);
    expect(await recordPart(db, who, 'm1', 'up', '', '', file)).toEqual({
      ok: true,
      state: 'completed',
    });
    expect(docs[`pl_progress/${who.email}/items/m1`]).toMatchObject({
      state: 'completed',
      parts: { up: { file } },
    });
  });

  it('stays locked behind an earlier unmet Part', async () => {
    const { db, docs } = setup([who.email]);
    docs['pl_modules/m1'].parts = [
      { id: 'read', kind: 'link', requirement: { kind: 'view' } },
      { id: 'up', kind: 'upload', requirement: { kind: 'submit' } },
    ];
    expect(await recordPart(db, who, 'm1', 'up', '', '', file)).toMatchObject({
      ok: false,
      message: 'Finish the Parts before this one first.',
    });
    expect(docs[`pl_progress/${who.email}/items/m1`]).toBeUndefined();
  });

  it('refuses a learner the module does not reach', async () => {
    const { db } = setup(['other@orono.k12.mn.us']);
    expect(await recordPart(db, who, 'm1', 'up', '', '', file)).toMatchObject({
      ok: false,
      code: 'permission-denied',
    });
  });
});

describe('a module with a minimum time', () => {
  const progressPath = `pl_progress/${who.email}/items/m1`;
  const MIN = 60_000;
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
          {
            id: 'quiz',
            kind: 'quiz',
            itemId: 'q1',
            requirement: { kind: 'score', minPercent: 80, maxAttempts: 2 },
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
      'quiz_sessions/s1': { plModuleId: 'm1', plPartId: 'quiz' },
      'quiz_sessions/s1/responses/u1': {
        staffEmail: who.email,
        status: 'completed',
      },
    });
  const records = (docs: Docs) =>
    Object.keys(docs).filter((p) => p.startsWith('pl_records/'));
  const rewind = (docs: Docs, minutes: number) => {
    const p = docs[progressPath];
    docs[progressPath] = {
      ...p,
      openedAt: Number(p.openedAt) - minutes * MIN,
      completesAt: Number(p.completesAt) - minutes * MIN,
    };
  };

  it('saves a passing last quiz early, holds completion, and completes on open after the time', async () => {
    scored.row = { state: 'scored', rawPct: 90 };
    const { db, docs } = setup();
    expect(await openModule(db, who, 'm1')).toMatchObject({
      ok: true,
      opened: true,
    });
    expect(docs[progressPath].startedAt).toBe(0);
    await recordPart(db, who, 'm1', 'read', '');
    expect(await recordPart(db, who, 'm1', 'quiz', '')).toEqual({
      ok: true,
      state: 'in-progress',
    });
    const held = docs[progressPath];
    expect(held).toMatchObject({
      state: 'in-progress',
      parts: { quiz: { score: 90 } },
      completedAt: null,
    });
    expect(Number(held.completesAt)).toBe(Number(held.openedAt) + 30 * MIN);
    expect(Number(held.startedAt)).toBeGreaterThan(0);
    expect(records(docs)).toEqual([]);

    expect(await openModule(db, who, 'm1')).toMatchObject({
      ok: true,
      state: 'in-progress',
    });
    expect(records(docs)).toEqual([]);

    rewind(docs, 31);
    expect(await openModule(db, who, 'm1')).toMatchObject({
      ok: true,
      state: 'completed',
    });
    expect(docs[progressPath]).toMatchObject({ state: 'completed' });
    expect(docs[progressPath].completesAt).toBeUndefined();
    expect(records(docs)).toHaveLength(1);
    expect(docs[records(docs)[0]]).toMatchObject({
      startedAt: held.startedAt,
    });
  });

  it('holds completion the same way when the quiz trigger records the last Part', async () => {
    scored.row = { state: 'scored', rawPct: 90 };
    const { db, docs } = setup();
    await openModule(db, who, 'm1');
    await recordPart(db, who, 'm1', 'read', '');
    expect(
      await recordStaffResponse(
        db,
        'quiz',
        's1',
        'u1',
        docs['quiz_sessions/s1/responses/u1'],
        () => Promise.resolve({ email: 'ann@orono.k12.mn.us', name: 'Ann' }),
        () => Promise.resolve({ email: who.email, name: who.name })
      )
    ).toBe('in-progress');
    expect(docs[progressPath]).toMatchObject({
      state: 'in-progress',
      parts: { quiz: { score: 90 } },
    });
    expect(records(docs)).toEqual([]);
    rewind(docs, 31);
    expect(await openModule(db, who, 'm1')).toMatchObject({
      state: 'completed',
    });
    expect(records(docs)).toHaveLength(1);
  });

  it('dates a completion on a late reopen from when the minimum passed', async () => {
    scored.row = { state: 'scored', rawPct: 90 };
    const { db, docs } = setup();
    await openModule(db, who, 'm1');
    await recordPart(db, who, 'm1', 'read', '');
    await recordPart(db, who, 'm1', 'quiz', '');
    const p = docs[progressPath];
    const shift = 5 * DAY;
    docs[progressPath] = {
      ...p,
      openedAt: Number(p.openedAt) - shift,
      completesAt: Number(p.completesAt) - shift,
      parts: {
        read: { at: Number(p.openedAt) - shift + MIN },
        quiz: { at: Number(p.openedAt) - shift + 2 * MIN, score: 90 },
      },
    };
    const due = Number(p.completesAt) - shift;
    expect(await openModule(db, who, 'm1')).toMatchObject({
      state: 'completed',
    });
    expect(docs[progressPath].completedAt).toBe(due);
    const record = docs[records(docs)[0]];
    expect(record.completedAt).toBe(due);
    const code = String(record.certificateCode);
    expect(docs[`pl_certificates/${code}`].completedAt).toBe(due);
  });

  it('moves the wait when the author changes the minimum after the hold', async () => {
    scored.row = { state: 'scored', rawPct: 90 };
    const { db, docs } = setup();
    await openModule(db, who, 'm1');
    await recordPart(db, who, 'm1', 'read', '');
    await recordPart(db, who, 'm1', 'quiz', '');
    const openedAt = Number(docs[progressPath].openedAt);
    docs['pl_modules/m1'].minMinutes = 45;
    expect(await openModule(db, who, 'm1')).toMatchObject({
      state: 'in-progress',
    });
    expect(docs[progressPath].completesAt).toBe(openedAt + 45 * MIN);
    docs['pl_modules/m1'].minMinutes = 0;
    expect(await openModule(db, who, 'm1')).toMatchObject({
      state: 'completed',
    });
  });

  it('drops the hold on open when the author adds a Part', async () => {
    scored.row = { state: 'scored', rawPct: 90 };
    const { db, docs } = setup();
    await openModule(db, who, 'm1');
    await recordPart(db, who, 'm1', 'read', '');
    await recordPart(db, who, 'm1', 'quiz', '');
    expect(docs[progressPath].completesAt).toBeDefined();
    const parts = docs['pl_modules/m1'].parts as unknown[];
    docs['pl_modules/m1'].parts = [
      ...parts,
      { id: 'think', kind: 'reflection', requirement: { kind: 'submit' } },
    ];
    expect(await openModule(db, who, 'm1')).toMatchObject({
      state: 'in-progress',
    });
    expect(docs[progressPath].completesAt).toBeUndefined();
    expect(docs[progressPath].state).toBe('in-progress');
    expect(records(docs)).toEqual([]);
  });

  it('measures from the first Part when the module was never opened', async () => {
    const { db, docs } = setup();
    await recordPart(db, who, 'm1', 'read', '');
    scored.row = { state: 'scored', rawPct: 90 };
    await recordPart(db, who, 'm1', 'quiz', '');
    const p = docs[progressPath];
    expect(p.openedAt).toBeUndefined();
    expect(Number(p.completesAt)).toBe(Number(p.startedAt) + 30 * MIN);
  });

  it('keeps the first open time when the module opens again', async () => {
    const { db, docs } = setup();
    await openModule(db, who, 'm1');
    const openedAt = Date.now() - 10 * MIN;
    docs[progressPath] = { ...docs[progressPath], openedAt };
    expect(await openModule(db, who, 'm1')).toMatchObject({
      ok: true,
      opened: false,
    });
    expect(docs[progressPath]).toMatchObject({ openedAt });
  });

  it('seeds a new open time and cycle when a renewed module opens', async () => {
    const { db, docs } = setup();
    const finishedAt = Date.now() - 400 * DAY;
    docs['pl_assignments/a1'].repeat = { kind: 'after', months: 12 };
    docs[progressPath] = {
      moduleId: 'm1',
      moduleVersion: 1,
      assignmentId: 'a1',
      state: 'completed',
      parts: { read: { at: finishedAt }, quiz: { at: finishedAt } },
      openedAt: finishedAt - DAY,
      startedAt: finishedAt - DAY,
      updatedAt: finishedAt,
      completedAt: finishedAt,
    };
    expect(await openModule(db, who, 'm1')).toMatchObject({ opened: true });
    const p = docs[progressPath];
    expect(p).toMatchObject({
      state: 'in-progress',
      parts: {},
      cycleFrom: finishedAt,
      startedAt: 0,
    });
    expect(Number(p.openedAt)).toBeGreaterThan(finishedAt);
  });

  it('finishes at once when the module has no minimum', async () => {
    scored.row = { state: 'scored', rawPct: 90 };
    const { db } = setup(0);
    await openModule(db, who, 'm1');
    await recordPart(db, who, 'm1', 'read', '');
    expect(await recordPart(db, who, 'm1', 'quiz', '')).toEqual({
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
