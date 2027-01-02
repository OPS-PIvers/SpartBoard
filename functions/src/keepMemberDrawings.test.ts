import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted((): { current: unknown } => ({ current: undefined }));
vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: () => db.current,
}));
vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));
vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentWritten: (_opts: unknown, handler: unknown) => handler,
}));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

import { endedCollaborators, keepMemberDrawings } from './keepMemberDrawings';
import { sharedBoardItemsCleanup } from './sharedBoardItemsCleanup';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

const HOST = 'users/host/dashboards/hb/drawings/w1/pages';
const ownPages = (board = 'mine', uid = 'ann') =>
  `users/${uid}/dashboards/${board}/drawings/w1/pages`;

const share = (extra: StubData = {}): StubData => ({
  originalAuthor: 'host',
  hostDashboardId: 'hb',
  intendedMode: 'synced',
  participants: { ann: { role: 'collaborator' } },
  ...extra,
});

const board = (extra: StubData = {}): StubData => ({
  linkedShareId: 's1',
  linkedShareRole: 'collaborator',
  widgets: [
    { id: 'c1', type: 'clock', config: {} },
    {
      id: 'w1',
      type: 'drawing',
      config: {
        subcollectionMigrated: true,
        pages: [{ id: 'p1' }, { id: 'p2' }],
      },
    },
  ],
  ...extra,
});

const stroke = (id: string, authorUid?: string): StubData => ({
  id,
  kind: 'path',
  z: 1,
  ...(authorUid ? { authorUid } : {}),
});

const canvas: Record<string, StubData> = {
  [`${HOST}/p1/objects/h1`]: stroke('h1'),
  [`${HOST}/p1/objects/a1`]: stroke('a1', 'ann'),
  [`${HOST}/p2/objects/a2`]: stroke('a2', 'ann'),
  [`${HOST}/p1/objects/b1`]: stroke('b1', 'bob'),
};

const setup = (seed: Record<string, StubData> = {}) => {
  const stub = makeStubFirestore({
    ...canvas,
    'users/ann/dashboards/mine': board(),
    ...seed,
  });
  db.current = stub.db;
  const keep = (before: StubData = share(), after?: StubData) =>
    keepMemberDrawings(stub.db as never, 's1', before, after);
  const copies = (uid = 'ann') =>
    [...stub.store.keys()]
      .filter(
        (p) => p.startsWith(`users/${uid}/dashboards/`) && /objects/.test(p)
      )
      .sort();
  return { ...stub, keep, copies };
};

describe('endedCollaborators', () => {
  it('lists collaborators who are gone, never viewers or members who stay', () => {
    const before = share({
      participants: {
        ann: { role: 'collaborator' },
        bob: { role: 'collaborator' },
        vic: { role: 'viewer' },
      },
    });
    expect(endedCollaborators(before, undefined)).toEqual(['ann', 'bob']);
    expect(
      endedCollaborators(
        before,
        share({ participants: { bob: { role: 'collaborator' } } })
      )
    ).toEqual(['ann']);
    expect(endedCollaborators(before, before)).toEqual([]);
  });

  it('ignores shares with no host canvas', () => {
    expect(
      endedCollaborators(share({ intendedMode: 'view-only' }), undefined)
    ).toEqual([]);
    expect(
      endedCollaborators(share({ hostDashboardId: undefined }), undefined)
    ).toEqual([]);
    expect(
      endedCollaborators(share({ hostDashboardId: 'a/b' }), undefined)
    ).toEqual([]);
    expect(endedCollaborators(undefined, share())).toEqual([]);
  });
});

describe('keepMemberDrawings', () => {
  it('copies only what the collaborator drew when the share ends', async () => {
    const { keep, copies, get, has } = setup();
    expect(await keep()).toBe(2);
    expect(copies()).toEqual([
      `${ownPages()}/p1/objects/a1`,
      `${ownPages()}/p2/objects/a2`,
    ]);
    expect(get(`${ownPages()}/p1/objects/a1`)).toEqual(stroke('a1'));
    expect(has(`${HOST}/p1/objects/a1`)).toBe(true);
  });

  it('copies for a removed collaborator and leaves the others alone', async () => {
    const after = share({ participants: { bob: { role: 'collaborator' } } });
    const { keep, copies } = setup({
      'shared_boards/s1': after,
      'users/bob/dashboards/his': board(),
    });
    await keep(
      share({
        participants: {
          ann: { role: 'collaborator' },
          bob: { role: 'collaborator' },
        },
      }),
      after
    );
    expect(copies()).toHaveLength(2);
    expect(copies('bob')).toEqual([]);
  });

  it('copies every stroke of a page longer than one read', async () => {
    const many = Object.fromEntries(
      Array.from({ length: 120 }, (_, i) => [
        `${HOST}/p1/objects/m${i}`,
        stroke(`m${i}`, 'ann'),
      ])
    );
    const { keep, copies } = setup(many);
    expect(await keep()).toBe(122);
    expect(copies()).toHaveLength(122);
  });

  it('finishes a copy that stopped part way, without touching what is there', async () => {
    const { keep, copies, hooks, get, db: stubDb } = setup();
    hooks.beforeWrite = (_op, path) => {
      if (path.endsWith('/a2')) throw new Error('unavailable');
    };
    await expect(keep()).rejects.toThrow('1 collaborator');
    expect(copies()).toHaveLength(1);
    hooks.beforeWrite = undefined;
    const moved = { ...stroke('a1'), z: 9 };
    await stubDb.doc(`${ownPages()}/p1/objects/a1`).set(moved);
    expect(await keep()).toBe(1);
    expect(copies()).toHaveLength(2);
    expect(get(`${ownPages()}/p1/objects/a1`)).toEqual(moved);
    expect(await keep()).toBe(0);
  });

  it('copies for the others when one collaborator fails', async () => {
    const { keep, copies, hooks } = setup({
      'users/bob/dashboards/his': board(),
    });
    hooks.beforeWrite = (_op, path) => {
      if (path.startsWith('users/ann/')) throw new Error('unavailable');
    };
    await expect(
      keep(
        share({
          participants: {
            ann: { role: 'collaborator' },
            bob: { role: 'collaborator' },
          },
        })
      )
    ).rejects.toThrow();
    expect(copies('bob')).toEqual([`${ownPages('his', 'bob')}/p1/objects/b1`]);
  });

  it('finds a shared folder’s board whose tab already dropped the link', async () => {
    const detached = (createdAt: number) =>
      board({
        linkedShareId: undefined,
        linkedShareRole: undefined,
        createdAt,
      });
    const { keep, copies } = setup({
      'users/ann/dashboards/mine': board({ linkedShareId: 'other' }),
      'users/ann/dashboards/linked-s1': detached(1),
      'users/ann/dashboards/linked-s1-2': detached(2),
      'users/ann/dashboards/linked-s10': detached(3),
    });
    await keep();
    expect(copies()).toEqual([
      `${ownPages('linked-s1-2')}/p1/objects/a1`,
      `${ownPages('linked-s1-2')}/p2/objects/a2`,
    ]);
  });

  it('copies nothing for someone who is back on the same canvas', async () => {
    const back = setup({ 'shared_boards/s1': share() });
    expect(await back.keep(share(), share({ participants: {} }))).toBe(0);
    const reused = setup({
      'shared_boards/s1': share({ originalAuthor: 'eve' }),
    });
    expect(await reused.keep()).toBe(2);
  });

  it('copies nothing when the collaborator has no board left', async () => {
    const { keep, db: stubDb } = setup();
    await stubDb.doc('users/ann/dashboards/mine').delete();
    expect(await keep()).toBe(0);
  });
});

describe('sharedBoardItemsCleanup', () => {
  const run = (before: StubData, after?: StubData) =>
    (sharedBoardItemsCleanup as unknown as (e: unknown) => Promise<void>)({
      params: { shareId: 's1' },
      data: { before: { data: () => before }, after: { data: () => after } },
    });
  const without = share({ participants: {} });
  let stub: ReturnType<typeof setup>;
  beforeEach(() => {
    stub = setup({ 'shared_boards/s1': without });
  });

  it('copies the strokes of a collaborator who is removed', async () => {
    await run(share(), without);
    expect(stub.copies()).toHaveLength(2);
  });

  it('fails so the event is retried when a copy fails', async () => {
    stub.hooks.beforeWrite = (op) => {
      if (op === 'create') throw new Error('unavailable');
    };
    await expect(run(share(), without)).rejects.toThrow('1 collaborator');
    stub.hooks.beforeWrite = undefined;
    await run(share(), without);
    expect(stub.copies()).toHaveLength(2);
  });

  it('does nothing on an edit that keeps the members', async () => {
    stub.reads.length = 0;
    await run(share(), share({ name: 'New' }));
    expect(stub.reads).toEqual([]);
  });
});
