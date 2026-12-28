import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: vi.fn(),
}));
vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));
vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentWritten: vi.fn((_opts: unknown, handler: unknown) => handler),
}));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
}));

import {
  cleanupSharedBoardItems,
  orphanedCopies,
} from './sharedBoardItemsCleanup';

type Item = {
  id: string;
  ownerUid: string;
  shareNonce?: string;
  publishedAt?: number;
};

function fakeDb(
  items: Item[],
  current?: Record<string, unknown>,
  currentInTransaction = current
) {
  const picksDeleted: string[] = [];
  const store = new Map(items.map((i) => [i.id, i]));
  const docs = (list: Item[]) =>
    list.map((i) => ({
      id: i.id,
      get: (f: string) => (i as Record<string, unknown>)[f],
      ref: { delete: vi.fn(() => Promise.resolve(store.delete(i.id))) },
    }));
  const itemsCol = {
    get: vi.fn(() => {
      const all = [...store.values()];
      return Promise.resolve({ size: all.length, docs: docs(all) });
    }),
    where: vi.fn((_f: string, _op: string, uid: string) => ({
      get: vi.fn(() => {
        const hit = [...store.values()].filter((i) => i.ownerUid === uid);
        return Promise.resolve({ size: hit.length, docs: docs(hit) });
      }),
    })),
  };
  let onResult: () => void = () => undefined;
  const writer = {
    onWriteResult: vi.fn((cb: () => void) => {
      onResult = cb;
    }),
  };
  const db = {
    collection: vi.fn(() => ({
      doc: vi.fn(() => ({
        collection: vi.fn(() => itemsCol),
        get: vi.fn(() => Promise.resolve({ data: () => current })),
      })),
    })),
    runTransaction: vi.fn((run: (tx: unknown) => Promise<void>) =>
      run({
        get: () => Promise.resolve({ data: () => currentInTransaction }),
        delete: (ref: { path: string }) => picksDeleted.push(ref.path),
      })
    ),
    doc: vi.fn((path: string) => ({
      path,
      delete: vi.fn(() => {
        picksDeleted.push(path);
        return Promise.resolve();
      }),
    })),
    bulkWriter: vi.fn(() => writer),
    recursiveDelete: vi.fn(() => {
      store.forEach(() => onResult());
      store.clear();
      return Promise.resolve();
    }),
  };
  return { db, store, picksDeleted };
}

const share = (participants: Record<string, unknown>) => ({
  originalAuthor: 'host',
  participants,
});

describe('orphanedCopies', () => {
  it('drops every copy when the share is deleted', () => {
    expect(orphanedCopies(share({ a: {} }), undefined)).toEqual({ all: true });
  });

  it('drops the copies of members who left, never the host', () => {
    expect(orphanedCopies(share({ a: {}, b: {} }), share({ b: {} }))).toEqual({
      all: false,
      ownerUids: ['a'],
    });
  });

  it('does nothing on create or an edit that keeps the members', () => {
    expect(orphanedCopies(undefined, share({}))).toEqual({
      all: false,
      ownerUids: [],
    });
    expect(orphanedCopies(share({ a: {} }), share({ a: {} }))).toEqual({
      all: false,
      ownerUids: [],
    });
  });
});

describe('cleanupSharedBoardItems', () => {
  let items: Item[];
  beforeEach(() => {
    items = [
      { id: 'quiz_host_q1', ownerUid: 'host' },
      { id: 'quiz_a_q2', ownerUid: 'a' },
      { id: 'notebook_b_n1', ownerUid: 'b' },
    ];
  });

  it('removes all copies when the share ends', async () => {
    const { db, store } = fakeDb(items);
    const n = await cleanupSharedBoardItems(
      db as never,
      's1',
      share({ a: {}, b: {} }),
      undefined
    );
    expect(n).toBe(3);
    expect(store.size).toBe(0);
  });

  it('deletes every member’s and the host’s picks when the share ends', async () => {
    const { db, picksDeleted } = fakeDb(items);
    await cleanupSharedBoardItems(
      db as never,
      's1',
      share({ a: {}, b: {} }),
      undefined
    );
    expect(picksDeleted.sort()).toEqual([
      'users/a/board_item_picks/s1',
      'users/b/board_item_picks/s1',
      'users/host/board_item_picks/s1',
    ]);
  });

  it('deletes a leaving member’s picks, not the host’s or a remaining member’s', async () => {
    const { db, picksDeleted } = fakeDb(items, share({ b: {} }));
    await cleanupSharedBoardItems(
      db as never,
      's1',
      share({ a: {}, b: {} }),
      share({ b: {} })
    );
    expect(picksDeleted).toEqual(['users/a/board_item_picks/s1']);
  });

  it('deletes only the picks of old members missing from a share re-created at the same id', async () => {
    const { db, picksDeleted } = fakeDb(items, {
      originalAuthor: 'c',
      participants: { a: {} },
    });
    await cleanupSharedBoardItems(
      db as never,
      's1',
      share({ a: {}, b: {} }),
      undefined
    );
    expect(picksDeleted.sort()).toEqual([
      'users/b/board_item_picks/s1',
      'users/host/board_item_picks/s1',
    ]);
  });

  it('keeps the picks of an old member who becomes the new host', async () => {
    const { db, picksDeleted } = fakeDb(items, {
      originalAuthor: 'a',
      participants: {},
    });
    await cleanupSharedBoardItems(
      db as never,
      's1',
      share({ a: {} }),
      undefined
    );
    expect(picksDeleted).toEqual(['users/host/board_item_picks/s1']);
  });

  it('keeps the picks of an old member who joins the re-created share while cleanup runs', async () => {
    const { db, picksDeleted } = fakeDb(items, share({}), share({ a: {} }));
    await cleanupSharedBoardItems(
      db as never,
      's1',
      share({ a: {}, b: {} }),
      undefined
    );
    expect(picksDeleted).toEqual(['users/b/board_item_picks/s1']);
  });

  it('keeps the picks of a member who rejoined', async () => {
    const rejoined = fakeDb(items, share({ a: {}, b: {} }));
    await cleanupSharedBoardItems(
      rejoined.db as never,
      's1',
      share({ a: {}, b: {} }),
      share({ b: {} })
    );
    expect(rejoined.picksDeleted).toEqual([]);
  });

  it('removes only the leaving member copies', async () => {
    const { db, store } = fakeDb(items, share({ b: {} }));
    const n = await cleanupSharedBoardItems(
      db as never,
      's1',
      share({ a: {}, b: {} }),
      share({ b: {} })
    );
    expect(n).toBe(1);
    expect([...store.keys()].sort()).toEqual(['notebook_b_n1', 'quiz_host_q1']);
    expect(db.recursiveDelete).not.toHaveBeenCalled();
  });

  it('keeps the copies of a member who rejoined before cleanup ran', async () => {
    const { db, store } = fakeDb(items, share({ a: {}, b: {} }));
    const n = await cleanupSharedBoardItems(
      db as never,
      's1',
      share({ a: {}, b: {} }),
      share({ b: {} })
    );
    expect(n).toBe(0);
    expect(store.size).toBe(3);
  });

  it('keeps only the new members copies when a share is re-created at the same id', async () => {
    const { db, store } = fakeDb(items, share({ a: {} }));
    const n = await cleanupSharedBoardItems(
      db as never,
      's1',
      share({ a: {}, b: {} }),
      undefined
    );
    expect(n).toBe(1);
    expect([...store.keys()].sort()).toEqual(['quiz_a_q2', 'quiz_host_q1']);
    expect(db.recursiveDelete).not.toHaveBeenCalled();
  });

  it('drops a kept member’s copies from the old share instance when the id is re-created', async () => {
    const stamped = [
      { id: 'quiz_a_old', ownerUid: 'a', shareNonce: 'old' },
      { id: 'quiz_a_new', ownerUid: 'a', shareNonce: 'new' },
      { id: 'quiz_a_legacy', ownerUid: 'a', publishedAt: 50 },
      { id: 'quiz_a_oldtab', ownerUid: 'a', publishedAt: 150 },
    ];
    const now = { ...share({ a: {} }), createdNonce: 'new', sharedAt: 100 };
    const { db, store } = fakeDb(stamped, now);
    const n = await cleanupSharedBoardItems(
      db as never,
      's1',
      share({ a: {} }),
      undefined
    );
    expect(n).toBe(3);
    expect([...store.keys()].sort()).toEqual(['quiz_a_new']);
  });
});
