import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldPath: { documentId: vi.fn(() => '__name__') },
    FieldValue: { delete: vi.fn(() => '__delete__') },
  }),
}));

vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_opts: unknown, handler: () => Promise<void>) => handler,
}));

import { handleSubShareCleanups } from './subShareCleanups';

type Row = Record<string, unknown>;

function makeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const markers = new Map<string, unknown>([
    ['host-1', true],
    ['host-2', true],
  ]);
  const queries: Array<[string, string, unknown]> = [];
  const docRef = (id: string) => ({ id });
  const db = {
    doc: (path: string) => ({
      update: (patch: Record<string, unknown>) => {
        const uid = path.split('/')[1];
        const value = patch.subShareCleanupsPending;
        markers.set(uid, value === '__delete__' ? undefined : value);
        return Promise.resolve();
      },
    }),
    collection: (name: string) => {
      expect(name).toBe('sub_share_cleanups');
      return {
        where: (field: string, op: string, value: unknown) => {
          queries.push([field, op, value]);
          return {
            limit: (n: number) => ({
              get: () => {
                const docs = [...rows.entries()]
                  .filter(([, r]) => op === '==' && r[field] === value)
                  .slice(0, n)
                  .map(([id, r]) => ({ id, data: () => r }));
                return Promise.resolve({ empty: docs.length === 0, docs });
              },
            }),
          };
        },
        doc: docRef,
      };
    },
    runTransaction: async <T>(
      fn: (tx: {
        get: (ref: { id: string }) => Promise<{
          exists: boolean;
          get: (f: string) => unknown;
        }>;
        delete: (ref: { id: string }) => void;
      }) => Promise<T>
    ) => {
      const deletes: string[] = [];
      const result = await fn({
        get: (ref) =>
          Promise.resolve({
            exists: rows.has(ref.id),
            get: (f: string) => rows.get(ref.id)?.[f],
          }),
        delete: (ref) => {
          deletes.push(ref.id);
        },
      });
      for (const id of deletes) rows.delete(id);
      return result;
    },
  };
  return {
    db: db as unknown as Parameters<typeof handleSubShareCleanups>[0],
    rows,
    queries,
    markers,
  };
}

const teacher = (uid: string) => ({
  uid,
  anonymous: false,
  studentRole: false,
});

const seed = () => ({
  'shared_boards-a': {
    collection: 'shared_boards',
    shareId: 'a',
    hostUid: 'host-1',
    expiresAt: 1,
    movedAt: 2,
    triedAt: 3,
    driveGrants: [{ fileId: 'f1', permissionId: 'p1' }],
  },
  'shared_collections-b': {
    collection: 'shared_collections',
    shareId: 'b',
    hostUid: 'host-2',
    expiresAt: 1,
    movedAt: 2,
    triedAt: 3,
    driveGrants: [{ fileId: 'f2', permissionId: 'p2' }],
    namesFileId: 'names-b',
  },
});

describe('handleSubShareCleanups', () => {
  it('lists only the caller own records, with grants and the names file only', async () => {
    const { db } = makeDb(seed());

    const result = await handleSubShareCleanups(db, teacher('host-2'), {
      op: 'list',
    });

    expect(result).toEqual({
      records: [
        {
          id: 'shared_collections-b',
          shareId: 'b',
          driveGrants: [{ fileId: 'f2', permissionId: 'p2' }],
          namesFileId: 'names-b',
        },
      ],
    });
  });

  it('clears the caller own record', async () => {
    const { db, rows } = makeDb(seed());

    const result = await handleSubShareCleanups(db, teacher('host-1'), {
      op: 'clear',
      id: 'shared_boards-a',
    });

    expect(result).toEqual({ cleared: true });
    expect(rows.has('shared_boards-a')).toBe(false);
  });

  it('clears the host marker once their last record is cleared', async () => {
    const { db, markers } = makeDb({
      ...seed(),
      'shared_boards-c': { ...seed()['shared_boards-a'], shareId: 'c' },
    });

    await handleSubShareCleanups(db, teacher('host-1'), {
      op: 'clear',
      id: 'shared_boards-a',
    });
    expect(markers.get('host-1')).toBe(true);

    await handleSubShareCleanups(db, teacher('host-1'), {
      op: 'clear',
      id: 'shared_boards-c',
    });
    expect(markers.get('host-1')).toBeUndefined();
    expect(markers.get('host-2')).toBe(true);
  });

  it('clears a stale marker when the host has no records', async () => {
    const { db, markers } = makeDb(seed());

    const result = await handleSubShareCleanups(db, teacher('host-3'), {
      op: 'list',
    });

    expect(result).toEqual({ records: [] });
    expect(markers.get('host-3')).toBeUndefined();
    expect(markers.has('host-3')).toBe(true);
  });

  it('refuses to clear another host record', async () => {
    const { db, rows } = makeDb(seed());

    await expect(
      handleSubShareCleanups(db, teacher('host-1'), {
        op: 'clear',
        id: 'shared_collections-b',
      })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(rows.has('shared_collections-b')).toBe(true);
  });

  it('reports a record that is already gone', async () => {
    const { db } = makeDb(seed());

    const result = await handleSubShareCleanups(db, teacher('host-1'), {
      op: 'clear',
      id: 'shared_boards-missing',
    });

    expect(result).toEqual({ cleared: false });
  });

  it('refuses signed-out, anonymous and student callers', async () => {
    const { db } = makeDb(seed());
    for (const caller of [
      null,
      { uid: 'host-1', anonymous: true, studentRole: false },
      { uid: 'host-1', anonymous: false, studentRole: true },
    ]) {
      await expect(
        handleSubShareCleanups(db, caller, { op: 'list' })
      ).rejects.toMatchObject({ code: 'permission-denied' });
    }
  });
});
