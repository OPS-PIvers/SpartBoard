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

import type * as admin from './firebaseAdmin';
import { recordPart } from './plProgress';
import {
  finishPath,
  learnerFacts,
  pathsWithModule,
  type ReachingPath,
} from './plPaths';
import { readPath } from './plPathLogic';

type Docs = Record<string, Record<string, unknown>>;

function fakeDb(docs: Docs) {
  const writes: { op: string; path: string; data: Record<string, unknown> }[] =
    [];
  let next = 0;
  const snap = (path: string) => ({
    id: path.split('/').pop() ?? '',
    exists: path in docs,
    data: () => docs[path],
  });
  const ref = (path: string) => ({
    path,
    id: path.split('/').pop() ?? '',
    get: () => Promise.resolve(snap(path)),
  });
  const write =
    (op: string) => (r: { path: string }, data: Record<string, unknown>) => {
      writes.push({ op, path: r.path, data });
      docs[r.path] = data;
    };
  const collection = (name: string) => ({
    doc: () => ref(`${name}/auto-${++next}`),
    where: (field: string, op: string, value: unknown) => ({
      get: () =>
        Promise.resolve({
          docs: Object.keys(docs)
            .filter(
              (p) => p.startsWith(`${name}/`) && p.split('/').length === 2
            )
            .filter((p) => {
              const v = docs[p][field];
              return op === 'array-contains'
                ? Array.isArray(v) && v.includes(value)
                : v === value;
            })
            .map(snap),
        }),
    }),
  });
  const db = {
    doc: ref,
    collection,
    getAll: (...refs: { path: string }[]) =>
      Promise.resolve(refs.map((r) => snap(r.path))),
    runTransaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> =>
      fn({
        get: (r: { path: string }) => Promise.resolve(snap(r.path)),
        set: write('set'),
        create: write('create'),
      }),
  };
  return { db: db as unknown as admin.firestore.Firestore, writes, docs };
}

const who = { email: 'pat@orono.k12.mn.us', uid: 'u1', name: 'Pat Staff' };
const ORG = 'organizations/orono';

const linkModule = (title: string, extra: Record<string, unknown> = {}) => ({
  title,
  status: 'published',
  catalog: false,
  hours: 1,
  parts: [{ id: 'p', kind: 'link', requirement: { kind: 'view' } }],
  ownerEmail: 'ann@orono.k12.mn.us',
  ...extra,
});

const twoStepPath = (extra: Record<string, unknown> = {}) => ({
  type: 'path',
  title: 'New teacher onboarding',
  hours: 0,
  status: 'published',
  catalog: true,
  ownerName: 'Ann Author',
  ownerEmail: 'ann@orono.k12.mn.us',
  moduleIds: ['m1', 'm2'],
  nodes: [
    { id: 'a', moduleId: 'm1', next: { kind: 'go', to: 'b' } },
    { id: 'b', moduleId: 'm2', next: { kind: 'go', to: '' } },
  ],
  ...extra,
});

const done = (moduleId: string, at: number) => ({
  moduleId,
  state: 'completed',
  parts: { p: { at } },
  startedAt: at - 10,
  completedAt: at,
});

describe('learnerFacts', () => {
  it('reads position, buildings and their levels', async () => {
    const { db } = fakeDb({
      [`${ORG}/members/${who.email}`]: {
        positionId: 'teacher',
        buildingIds: ['ses', 'ohs', 'gone'],
      },
      [`${ORG}/buildings/ses`]: { type: 'elementary' },
      [`${ORG}/buildings/ohs`]: { type: 'high' },
    });
    expect(await learnerFacts(db, who.email)).toEqual({
      email: who.email,
      positionId: 'teacher',
      buildingIds: ['ses', 'ohs', 'gone'],
      buildingLevels: ['elementary', 'high'],
    });
  });
});

describe('pathsWithModule', () => {
  it('keeps published paths that reach the learner, by Catalog or assignment', async () => {
    const { db } = fakeDb({
      'pl_modules/catalog': twoStepPath(),
      'pl_modules/assigned': twoStepPath({ catalog: false }),
      'pl_modules/other': twoStepPath({ catalog: false }),
      'pl_modules/draft': twoStepPath({ status: 'draft' }),
      'pl_modules/m1': linkModule('Not a path', { moduleIds: ['m1'] }),
      'pl_modules/m2': linkModule('Second'),
      'pl_assignments/as1': {
        moduleId: 'assigned',
        emails: [who.email],
        positionIds: [],
        buildingIds: [],
      },
    });
    const me = { email: who.email, positionId: '', buildingIds: [] };
    const found = await pathsWithModule(db, 'm1', me);
    expect(found.map((p) => [p.id, p.assignmentId])).toEqual([
      ['catalog', null],
      ['assigned', 'as1'],
    ]);
  });
});

describe('finishPath', () => {
  const me = { positionId: '', buildingLevels: [] };
  const target = (data: Record<string, unknown>): ReachingPath => {
    const path = readPath(data);
    if (!path) throw new Error('not a path');
    return { id: 'path1', data, path, assignmentId: null };
  };

  it('writes the path progress, record and certificate once', async () => {
    const data = twoStepPath();
    const { db, writes } = fakeDb({
      'pl_modules/m1': linkModule('Classroom routines'),
      'pl_modules/m2': linkModule('Data privacy'),
      [`pl_progress/${who.email}/items/m1`]: done('m1', 100),
      [`pl_progress/${who.email}/items/m2`]: done('m2', 200),
    });
    expect(await finishPath(db, who, me, target(data), 500)).toBe('completed');
    expect(
      writes.map((w) => `${w.op} ${w.path.replace(/[A-Z0-9]{12}$/, 'CODE')}`)
    ).toEqual([
      'create pl_records/auto-1',
      'create pl_certificates/CODE',
      `set pl_progress/${who.email}/items/path1`,
    ]);
    expect(writes[0].data).toMatchObject({
      kind: 'path',
      title: 'New teacher onboarding',
      moduleId: 'path1',
      moduleTitles: ['Classroom routines', 'Data privacy'],
      participant: 'Pat Staff',
      startedAt: 90,
      completedAt: 500,
    });
    expect(writes[2].data).toMatchObject({
      kind: 'path',
      state: 'completed',
      recordId: 'auto-1',
      parts: { m1: { at: 100 }, m2: { at: 200 } },
    });
    expect(await finishPath(db, who, me, target(data), 600)).toBe('already');
    expect(writes).toHaveLength(3);
  });

  it('writes nothing while a module on the route is open', async () => {
    const { db, writes } = fakeDb({
      [`pl_progress/${who.email}/items/m1`]: done('m1', 100),
    });
    expect(await finishPath(db, who, me, target(twoStepPath()))).toBe('open');
    expect(writes).toEqual([]);
  });
});

describe('recordPart with paths', () => {
  it('lets a path open a module and finishes the path with its last module', async () => {
    const { db, writes } = fakeDb({
      'pl_modules/m1': linkModule('Classroom routines'),
      'pl_modules/m2': linkModule('Data privacy'),
      'pl_modules/path1': twoStepPath(),
      [`pl_progress/${who.email}/items/m1`]: done('m1', 100),
    });
    expect(await recordPart(db, who, 'm2', 'p', '')).toEqual({
      ok: true,
      state: 'completed',
    });
    const paths = writes.map((w) => w.path);
    expect(paths).toContain(`pl_progress/${who.email}/items/path1`);
    expect(
      writes
        .filter((w) => w.path.startsWith('pl_records/'))
        .map((w) => w.data.kind)
    ).toEqual([undefined, 'path']);
  });

  it("gives no reach or record through a path listing another author's module", async () => {
    const theirs = { ownerEmail: 'bo@orono.k12.mn.us' };
    const { db, writes } = fakeDb({
      'pl_modules/m1': linkModule('Classroom routines', theirs),
      'pl_modules/m2': linkModule('Data privacy'),
      'pl_modules/path1': twoStepPath(),
    });
    expect(await recordPart(db, who, 'm1', 'p', '')).toMatchObject({
      ok: false,
      code: 'permission-denied',
    });
    expect(writes).toEqual([]);
    expect(await recordPart(db, who, 'path1', 'path', '')).toMatchObject({
      ok: false,
      code: 'not-found',
    });
  });

  it('keeps a path working through modules a Manager curated on it', async () => {
    const { db } = fakeDb({
      'pl_modules/m1': linkModule('Classroom routines', {
        ownerEmail: 'bo@orono.k12.mn.us',
      }),
      'pl_modules/m2': linkModule('Data privacy'),
      'pl_modules/path1': twoStepPath(),
      'pl_path_curation/path1': {
        ownerEmail: 'ann@orono.k12.mn.us',
        moduleIds: ['m1', 'm2'],
      },
    });
    expect(await recordPart(db, who, 'm1', 'p', '')).toMatchObject({
      ok: true,
    });
  });

  it('ignores a curation left from a different owner at the same id', async () => {
    const { db, writes } = fakeDb({
      'pl_modules/m1': linkModule('Classroom routines', {
        ownerEmail: 'bo@orono.k12.mn.us',
      }),
      'pl_modules/m2': linkModule('Data privacy'),
      'pl_modules/path1': twoStepPath(),
      'pl_path_curation/path1': {
        ownerEmail: 'manager@orono.k12.mn.us',
        moduleIds: ['m1', 'm2'],
      },
    });
    expect(await recordPart(db, who, 'm1', 'p', '')).toMatchObject({
      ok: false,
      code: 'permission-denied',
    });
    expect(writes).toEqual([]);
  });

  it('lets a manager path use any module', async () => {
    const { db } = fakeDb({
      'pl_roles/ann@orono.k12.mn.us': { role: 'manager' },
      'pl_modules/m1': linkModule('Classroom routines', {
        ownerEmail: 'bo@orono.k12.mn.us',
      }),
      'pl_modules/m2': linkModule('Data privacy'),
      'pl_modules/path1': twoStepPath(),
    });
    expect(await recordPart(db, who, 'm1', 'p', '')).toMatchObject({
      ok: true,
    });
  });

  it('refuses a module no assignment or path reaches', async () => {
    const { db } = fakeDb({
      'pl_modules/m1': linkModule('Classroom routines'),
      'pl_modules/path1': twoStepPath({ catalog: false }),
    });
    expect(await recordPart(db, who, 'm1', 'p', '')).toMatchObject({
      ok: false,
      code: 'permission-denied',
    });
  });

  it('finishes a path asked for directly once its route is done', async () => {
    const docs: Docs = {
      'pl_modules/m1': linkModule('Classroom routines'),
      'pl_modules/m2': linkModule('Data privacy'),
      'pl_modules/path1': twoStepPath(),
      [`pl_progress/${who.email}/items/m1`]: done('m1', 100),
    };
    const { db } = fakeDb(docs);
    expect(await recordPart(db, who, 'path1', 'path', '')).toMatchObject({
      ok: false,
      code: 'failed-precondition',
    });
    docs[`pl_progress/${who.email}/items/m2`] = done('m2', 200);
    expect(await recordPart(db, who, 'path1', 'path', '')).toEqual({
      ok: true,
      state: 'completed',
    });
    expect(await recordPart(db, who, 'path1', 'path', '')).toEqual({
      ok: true,
      state: 'completed',
    });
  });
});
