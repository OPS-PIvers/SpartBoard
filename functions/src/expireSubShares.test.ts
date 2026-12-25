import { describe, it, expect, vi, afterEach } from 'vitest';
import axios from 'axios';
import type { GrantRevoker } from './expireSubShares';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  auth: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldPath: { documentId: vi.fn(() => '__name__') },
    FieldValue: { delete: vi.fn(() => '__delete__') },
  }),
}));

vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_opts: unknown, handler: () => Promise<void>) => handler,
}));

import * as adminMock from './firebaseAdmin';
import {
  driveGrantRevoker,
  logStuckSubShareCleanups,
  runExpireSubShares,
  runLogStuckSubShareCleanups,
  SWEEP_PAGE_SIZE,
} from './expireSubShares';

const NOW = 1_700_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

interface StubDoc {
  id: string;
  data: Record<string, unknown>;
}

function makeStubDb(seed: {
  shared_boards?: StubDoc[];
  shared_collections?: StubDoc[];
  subcollections?: Record<string, Record<string, string[]>>;
  cleanups?: StubDoc[];
  profiles?: Record<string, unknown>;
}) {
  const cleanups = new Map<string, Record<string, unknown>>(
    (seed.cleanups ?? []).map((d) => [d.id, d.data])
  );
  const cleanupWrites = { fail: false };
  const markers = new Map<string, unknown>(Object.entries(seed.profiles ?? {}));
  const failPrecondition = new Set<string>();
  const failReap = new Set<string>();
  const reads = { count: 0 };
  const subDocs = new Set<string>();
  for (const [parentId, byName] of Object.entries(seed.subcollections ?? {})) {
    for (const [name, ids] of Object.entries(byName)) {
      for (const id of ids) subDocs.add(`${parentId}/${name}/${id}`);
    }
  }
  const stores: Record<string, Map<string, Record<string, unknown>>> = {
    shared_boards: new Map(
      (seed.shared_boards ?? []).map((d) => [d.id, d.data])
    ),
    shared_collections: new Map(
      (seed.shared_collections ?? []).map((d) => [d.id, d.data])
    ),
  };

  const pending = new Map<string, Record<string, unknown>>();
  const subRef = (id: string, subName: string) => {
    if (!['boards', 'content', 'keys'].includes(subName)) {
      throw new Error(`Unexpected subcollection in stub: ${subName}`);
    }
    const prefix = `${id}/${subName}/`;
    const query = (lim?: number, selected = false) => ({
      select: () => query(lim, true),
      limit: (n: number) => query(n, selected),
      get: () => {
        if (failReap.has(id)) return Promise.reject(new Error('OOM'));
        if (!selected) throw new Error('reap must read ids only (select())');
        const all = [...subDocs].filter((k) => k.startsWith(prefix)).sort();
        reads.count += 1;
        const docs = (lim === undefined ? all : all.slice(0, lim)).map((k) => ({
          id: k,
          ref: { id: k },
        }));
        return Promise.resolve({
          empty: docs.length === 0,
          size: docs.length,
          docs,
        });
      },
    });
    return query();
  };

  type Filter = [string, string, unknown];

  function matches(
    _id: string,
    data: Record<string, unknown>,
    filters: Filter[]
  ): boolean {
    return filters.every(([field, op, value]) => {
      const actual = data[field];
      if (op === '<=')
        return typeof actual === 'number' && actual <= (value as number);
      if (op === '==') return actual === value;
      throw new Error(`Unsupported op in stub: ${op}`);
    });
  }

  function fieldValue(
    id: string,
    data: Record<string, unknown>,
    field: string
  ): unknown {
    return field === '__name__' ? id : data[field];
  }

  function compareValues(a: unknown, b: unknown): number {
    if (a === b) return 0;
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    return (a as string | number) < (b as string | number) ? -1 : 1;
  }

  function collectionRef(
    collectionName: string,
    filters: Filter[] = [],
    order: string[] = [],
    lim?: number,
    afterId?: string
  ) {
    const store = stores[collectionName];
    return {
      where: (field: string, op: string, value: unknown) =>
        collectionRef(
          collectionName,
          [...filters, [field, op, value]],
          order,
          lim,
          afterId
        ),
      orderBy: (field: string) =>
        collectionRef(collectionName, filters, [...order, field], lim, afterId),
      limit: (n: number) =>
        collectionRef(collectionName, filters, order, n, afterId),
      startAfter: (cursor: { id: string }) =>
        collectionRef(collectionName, filters, order, lim, cursor.id),
      get: () => {
        let rows = [...store.entries()].filter(([id, data]) =>
          matches(id, data, filters)
        );
        const effectiveOrder = order.length > 0 ? order : ['__name__'];
        rows = rows.sort(([idA, dataA], [idB, dataB]) => {
          for (const field of effectiveOrder) {
            const cmp = compareValues(
              fieldValue(idA, dataA, field),
              fieldValue(idB, dataB, field)
            );
            if (cmp !== 0) return cmp;
          }
          return 0;
        });
        if (afterId !== undefined) {
          const afterData = store.get(afterId) ?? {};
          const afterValues = effectiveOrder.map((f) =>
            fieldValue(afterId, afterData, f)
          );
          rows = rows.filter(([id, data]) => {
            for (let i = 0; i < effectiveOrder.length; i++) {
              const cmp = compareValues(
                fieldValue(id, data, effectiveOrder[i]),
                afterValues[i]
              );
              if (cmp !== 0) return cmp > 0;
            }
            return false;
          });
        }
        const sliced = lim === undefined ? rows : rows.slice(0, lim);
        return Promise.resolve({
          empty: sliced.length === 0,
          size: sliced.length,
          docs: sliced.map(([id, data]) => ({
            id,
            data: () => data,
            updateTime: { id },
            ref: {
              id,
              delete: () => {
                if (failPrecondition.has(id)) {
                  return Promise.reject(
                    Object.assign(new Error('FAILED_PRECONDITION'), {
                      code: 9,
                    })
                  );
                }
                store.delete(id);
                return Promise.resolve();
              },
              collection: (subName: string) => subRef(id, subName),
            },
          })),
        });
      },
    };
  }

  const db = {
    doc: (path: string) => ({
      update: (patch: Record<string, unknown>) => {
        const uid = /^users\/([^/]+)\/userProfile\/profile$/.exec(path)?.[1];
        if (!uid || !markers.has(uid)) {
          return Promise.reject(
            Object.assign(new Error('NOT_FOUND'), { code: 5 })
          );
        }
        const value = patch.subShareCleanupsPending;
        markers.set(uid, value === '__delete__' ? undefined : value);
        return Promise.resolve();
      },
    }),
    collection: (name: string) => {
      if (name === 'sub_share_cleanups') {
        const list = () =>
          [...cleanups.entries()]
            .sort(
              ([, a], [, b]) => (a.triedAt as number) - (b.triedAt as number)
            )
            .map(([id, data]) => ({
              id,
              data: () => data,
              ref: {
                delete: () => {
                  cleanups.delete(id);
                  return Promise.resolve();
                },
                update: (patch: Record<string, unknown>) => {
                  cleanups.set(id, { ...cleanups.get(id), ...patch });
                  return Promise.resolve();
                },
              },
            }));
        return {
          doc: (id: string) => ({
            set: (data: Record<string, unknown>) => {
              if (cleanupWrites.fail)
                return Promise.reject(new Error('UNAVAILABLE'));
              cleanups.set(id, data);
              return Promise.resolve();
            },
          }),
          where: (field: string, op: string, value: unknown) => ({
            limit: (n: number) => ({
              get: () => {
                const docs = list()
                  .filter((d) => op === '==' && d.data()[field] === value)
                  .slice(0, n);
                return Promise.resolve({ empty: docs.length === 0, docs });
              },
            }),
          }),
          orderBy: (field: string, direction: string) => {
            expect([field, direction]).toEqual(['triedAt', 'asc']);
            return {
              limit: (n: number) => ({
                get: () => {
                  const docs = list().slice(0, n);
                  return Promise.resolve({ size: docs.length, docs });
                },
              }),
            };
          },
        };
      }
      if (name === 'sub_share_pending_reaps') {
        return {
          doc: (id: string) => ({
            id,
            set: (data: Record<string, unknown>) => {
              pending.set(id, data);
              return Promise.resolve();
            },
            delete: () => {
              pending.delete(id);
              return Promise.resolve();
            },
          }),
          limit: () => ({
            get: () =>
              Promise.resolve({
                docs: [...pending.keys()].map((id) => ({
                  id,
                  ref: {
                    delete: () => {
                      pending.delete(id);
                      return Promise.resolve();
                    },
                  },
                })),
              }),
          }),
        };
      }
      if (name === 'shared_collections') {
        const base = collectionRef(name);
        return {
          ...base,
          doc: (id: string) => ({
            id,
            get: () =>
              Promise.resolve({ exists: stores.shared_collections.has(id) }),
            collection: (subName: string) => subRef(id, subName),
          }),
        };
      }
      if (!(name in stores)) {
        throw new Error(`Unexpected collection in stub: ${name}`);
      }
      return collectionRef(name);
    },
    batch: () => {
      const pendingDeletes: { id: string; collectionName: string }[] = [];
      return {
        delete: (ref: { id: string }) => {
          if (subDocs.has(ref.id)) {
            subDocs.delete(ref.id);
            return;
          }
          for (const [name, store] of Object.entries(stores)) {
            if (store.has(ref.id)) {
              pendingDeletes.push({ id: ref.id, collectionName: name });
              break;
            }
          }
        },
        commit: () => {
          for (const { id, collectionName } of pendingDeletes) {
            stores[collectionName].delete(id);
          }
          return Promise.resolve();
        },
      };
    },
  };

  return {
    db: db as unknown as Parameters<typeof runExpireSubShares>[0],
    stores,
    subDocs,
    pending,
    cleanups,
    cleanupWrites,
    markers,
    failPrecondition,
    failReap,
    reads,
  };
}

describe('runExpireSubShares', () => {
  it('deletes an expired share with no driveGrants immediately', async () => {
    const { db, stores } = makeStubDb({
      shared_boards: [
        {
          id: 'share-1',
          data: { intendedMode: 'substitute', expiresAt: NOW - DAY },
        },
      ],
    });

    const result = await runExpireSubShares(db, NOW);

    expect(result.boards).toEqual({
      deleted: 1,
      inGrace: 0,
      orphanedGrants: 0,
    });
    expect(stores.shared_boards.has('share-1')).toBe(false);
  });

  it('deletes an expired shared_collections share with no driveGrants immediately', async () => {
    const { db, stores } = makeStubDb({
      shared_collections: [
        {
          id: 'collection-1',
          data: { intendedMode: 'substitute', expiresAt: NOW - DAY },
        },
      ],
    });

    const result = await runExpireSubShares(db, NOW);

    expect(result.collections).toEqual({
      deleted: 1,
      inGrace: 0,
      orphanedGrants: 0,
    });
    expect(stores.shared_collections.has('collection-1')).toBe(false);
  });

  it('reaps boards, content and keys when deleting the parent', async () => {
    const { db, stores, subDocs } = makeStubDb({
      shared_collections: [
        {
          id: 'collection-1',
          data: { intendedMode: 'substitute', expiresAt: NOW - DAY },
        },
      ],
      subcollections: {
        'collection-1': {
          boards: ['b1', 'b2'],
          content: ['drawing_w1'],
          keys: ['quiz_q1'],
        },
      },
    });

    await runExpireSubShares(db, NOW);

    expect([...subDocs]).toEqual([]);
    expect(stores.shared_collections.has('collection-1')).toBe(false);
  });

  it('leaves a share with driveGrants in the 7-day grace window untouched', async () => {
    const { db, stores } = makeStubDb({
      shared_boards: [
        {
          id: 'share-1',
          data: {
            intendedMode: 'substitute',
            expiresAt: NOW - DAY, // expired 1 day ago — well within 7-day grace
            driveGrants: [
              { email: 'sub@example.com', fileId: 'f1', permissionId: 'p1' },
            ],
          },
        },
      ],
    });

    const result = await runExpireSubShares(db, NOW);

    expect(result.boards).toEqual({
      deleted: 0,
      inGrace: 1,
      orphanedGrants: 0,
    });
    expect(stores.shared_boards.has('share-1')).toBe(true);
  });

  it('moves an unrevokable share to a cleanup record and deletes it once the grace window has elapsed', async () => {
    const { db, stores, cleanups } = makeStubDb({
      shared_boards: [
        {
          id: 'share-1',
          data: {
            intendedMode: 'substitute',
            expiresAt: NOW - 8 * DAY, // expired 8 days ago — past 7-day grace
            driveGrants: [
              { email: 'sub@example.com', fileId: 'f1', permissionId: 'p1' },
            ],
          },
        },
      ],
    });

    const result = await runExpireSubShares(db, NOW);

    expect(result.boards).toEqual({
      deleted: 1,
      inGrace: 0,
      orphanedGrants: 1,
    });
    expect(stores.shared_boards.has('share-1')).toBe(false);
    expect(cleanups.get('shared_boards-share-1')).toEqual({
      collection: 'shared_boards',
      shareId: 'share-1',
      hostUid: null,
      expiresAt: NOW - 8 * DAY,
      movedAt: NOW,
      triedAt: NOW,
      driveGrants: [{ fileId: 'f1', permissionId: 'p1' }],
    });
  });

  it('keeps the share when the cleanup record cannot be written', async () => {
    const { db, stores, cleanups, cleanupWrites } = makeStubDb({
      shared_boards: [
        {
          id: 'share-1',
          data: {
            intendedMode: 'substitute',
            expiresAt: NOW - 8 * DAY,
            driveGrants: [
              { email: 'sub@example.com', fileId: 'f1', permissionId: 'p1' },
            ],
          },
        },
      ],
    });
    cleanupWrites.fail = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const result = await runExpireSubShares(db, NOW);
    warn.mockRestore();

    expect(result.boards.deleted).toBe(0);
    expect(stores.shared_boards.has('share-1')).toBe(true);
    expect(cleanups.size).toBe(0);
  });

  it('leaves a not-yet-expired substitute share untouched', async () => {
    const { db, stores } = makeStubDb({
      shared_boards: [
        {
          id: 'share-1',
          data: { intendedMode: 'substitute', expiresAt: NOW + DAY },
        },
      ],
    });

    const result = await runExpireSubShares(db, NOW);

    expect(result.boards).toEqual({
      deleted: 0,
      inGrace: 0,
      orphanedGrants: 0,
    });
    expect(stores.shared_boards.has('share-1')).toBe(true);
  });

  it('ignores non-substitute shares regardless of expiresAt', async () => {
    const { db, stores } = makeStubDb({
      shared_boards: [
        {
          id: 'share-1',
          data: { intendedMode: 'normal', expiresAt: NOW - DAY },
        },
      ],
    });

    const result = await runExpireSubShares(db, NOW);

    expect(result.boards).toEqual({
      deleted: 0,
      inGrace: 0,
      orphanedGrants: 0,
    });
    expect(stores.shared_boards.has('share-1')).toBe(true);
  });
});

describe('runExpireSubShares — pagination past the first page', () => {
  it('sweeps an expired share whose doc id sorts past SWEEP_PAGE_SIZE', async () => {
    const filler: StubDoc[] = Array.from(
      { length: SWEEP_PAGE_SIZE },
      (_, i) => ({
        id: `share-${String(i).padStart(6, '0')}`,
        data: {
          intendedMode: 'substitute',
          expiresAt: NOW - DAY, // expired, but still within 7-day grace
          driveGrants: [
            { email: 'sub@example.com', fileId: 'f1', permissionId: 'p1' },
          ],
        },
      })
    );
    const target: StubDoc = {
      id: 'share-zzz-target',
      data: { intendedMode: 'substitute', expiresAt: NOW - 30 * DAY },
    };

    const { db, stores } = makeStubDb({
      shared_boards: [...filler, target],
    });

    const result = await runExpireSubShares(db, NOW);

    expect(result.boards.deleted).toBe(1);
    expect(result.boards.inGrace).toBe(SWEEP_PAGE_SIZE);
    expect(stores.shared_boards.has('share-zzz-target')).toBe(false);
  });
});

describe('runExpireSubShares — server-side Drive revoke', () => {
  const grant = (fileId: string, permissionId: string) => ({
    email: 'sub@example.com',
    fileId,
    permissionId,
  });

  function fakeRevoker(over: Partial<GrantRevoker> = {}) {
    const deleted: string[] = [];
    const trashed: string[] = [];
    const revoker: GrantRevoker = {
      getAccessToken: vi.fn((uid: string) => Promise.resolve(`tok-${uid}`)),
      getPermission: vi.fn(() =>
        Promise.resolve({ type: 'user', role: 'reader' })
      ),
      deletePermission: vi.fn((_t: string, f: string, p: string) => {
        deleted.push(`${f}:${p}`);
        return Promise.resolve();
      }),
      fileIsReadable: vi.fn(() => Promise.resolve(true)),
      tokenBelongsToHost: vi.fn(() => Promise.resolve(false)),
      getFileName: vi.fn(() => Promise.resolve('col-1-names.json')),
      trashFile: vi.fn((_t: string, f: string) => {
        trashed.push(f);
        return Promise.resolve();
      }),
      notifyHost: vi.fn(() => Promise.resolve(true)),
      ...over,
    };
    return { revoker, deleted, trashed };
  }

  it('revokes an expired share grant as the host and deletes the doc without waiting for the host', async () => {
    const { db, stores } = makeStubDb({
      shared_boards: [
        {
          id: 'share-1',
          data: {
            intendedMode: 'substitute',
            originalAuthor: 'host-1',
            expiresAt: NOW - 60_000,
            driveGrants: [grant('f1', 'p1')],
          },
        },
      ],
    });
    const { revoker, deleted } = fakeRevoker();

    const result = await runExpireSubShares(db, NOW, revoker);

    expect(revoker.getAccessToken).toHaveBeenCalledWith('host-1');
    expect(deleted).toEqual(['f1:p1']);
    expect(result.boards.deleted).toBe(1);
    expect(stores.shared_boards.has('share-1')).toBe(false);
  });

  it('skips a permission a live share of the same host still uses, across collections', async () => {
    const { db, stores } = makeStubDb({
      shared_boards: [
        {
          id: 'share-1',
          data: {
            intendedMode: 'substitute',
            originalAuthor: 'host-1',
            expiresAt: NOW - 60_000,
            driveGrants: [grant('f1', 'p1'), grant('f2', 'p2')],
          },
        },
      ],
      shared_collections: [
        {
          id: 'col-live',
          data: {
            intendedMode: 'substitute',
            hostUid: 'host-1',
            expiresAt: NOW + DAY,
            driveGrants: [grant('f1', 'p1')],
          },
        },
      ],
    });
    const { revoker, deleted } = fakeRevoker();

    await runExpireSubShares(db, NOW, revoker);

    expect(deleted).toEqual(['f2:p2']);
    expect(stores.shared_boards.has('share-1')).toBe(false);
    expect(stores.shared_collections.has('col-live')).toBe(true);
  });

  it('leaves a permission that is not a user reader grant alone', async () => {
    const { db } = makeStubDb({
      shared_boards: [
        {
          id: 'share-1',
          data: {
            intendedMode: 'substitute',
            originalAuthor: 'host-1',
            expiresAt: NOW - 60_000,
            driveGrants: [grant('f1', 'p1')],
          },
        },
      ],
    });
    const { revoker, deleted } = fakeRevoker({
      getPermission: vi.fn(() =>
        Promise.resolve({ type: 'user', role: 'writer' })
      ),
    });

    await runExpireSubShares(db, NOW, revoker);

    expect(deleted).toEqual([]);
  });

  it('trashes a Collection share names file only when it is that share own file', async () => {
    const { db, stores } = makeStubDb({
      shared_collections: [
        {
          id: 'col-1',
          data: {
            intendedMode: 'substitute',
            hostUid: 'host-1',
            expiresAt: NOW - 60_000,
            namesFileId: 'names-1',
            driveGrants: [grant('names-1', 'p1')],
          },
        },
        {
          id: 'col-2',
          data: {
            intendedMode: 'substitute',
            hostUid: 'host-1',
            expiresAt: NOW - 60_000,
            namesFileId: 'other-file',
            driveGrants: [grant('other-file', 'p1')],
          },
        },
      ],
    });
    const { revoker, trashed } = fakeRevoker();

    await runExpireSubShares(db, NOW, revoker);

    expect(trashed).toEqual(['names-1']);
    expect(stores.shared_collections.size).toBe(0);
  });

  it('trashes the expired share’s class list copies and never the raw class list', async () => {
    const { db, stores } = makeStubDb({
      shared_boards: [
        {
          id: 'share-1',
          data: {
            intendedMode: 'substitute',
            originalAuthor: 'host-1',
            expiresAt: NOW - 60_000,
            driveGrants: [
              grant('copy-1', 'p1'),
              grant('raw-1', 'p2'),
              grant('other-copy', 'p3'),
            ],
            sharedRosters: [
              { id: 'r2', name: 'P2', driveFileId: 'ungranted-copy' },
            ],
          },
        },
      ],
    });
    const names: Record<string, string> = {
      'copy-1': 'share-1-roster-r1.json',
      'raw-1': 'r1.json',
      'other-copy': 'share-2-roster-r1.json',
      'ungranted-copy': 'share-1-roster-r2.json',
    };
    const { revoker, trashed } = fakeRevoker({
      getFileName: vi.fn((_t: string, f: string) =>
        Promise.resolve(names[f] ?? null)
      ),
    });

    await runExpireSubShares(db, NOW, revoker);

    expect(trashed).toEqual(['copy-1', 'ungranted-copy']);
    expect(stores.shared_boards.size).toBe(0);
  });

  it('keeps the doc when the host has no stored Drive grant', async () => {
    const { db, stores } = makeStubDb({
      shared_boards: [
        {
          id: 'share-1',
          data: {
            intendedMode: 'substitute',
            originalAuthor: 'host-1',
            expiresAt: NOW - 60_000,
            driveGrants: [grant('f1', 'p1')],
          },
        },
      ],
    });
    const { revoker } = fakeRevoker({
      getAccessToken: vi.fn(() => Promise.resolve(null)),
    });

    const result = await runExpireSubShares(db, NOW, revoker);

    expect(result.boards).toEqual({
      deleted: 0,
      inGrace: 1,
      orphanedGrants: 0,
    });
    expect(stores.shared_boards.has('share-1')).toBe(true);
  });

  it('moves the grants to a cleanup record when a Drive revoke fails past the grace window', async () => {
    const { db, stores, cleanups } = makeStubDb({
      shared_boards: [
        {
          id: 'share-1',
          data: {
            intendedMode: 'substitute',
            originalAuthor: 'host-1',
            expiresAt: NOW - 8 * DAY,
            driveGrants: [grant('f1', 'p1')],
          },
        },
      ],
    });
    const { revoker } = fakeRevoker({
      deletePermission: vi.fn(() => Promise.reject(new Error('Drive 500'))),
    });

    const result = await runExpireSubShares(db, NOW, revoker);

    expect(result.boards).toEqual({
      deleted: 1,
      inGrace: 0,
      orphanedGrants: 1,
    });
    expect(stores.shared_boards.has('share-1')).toBe(false);
    expect(cleanups.get('shared_boards-share-1')?.hostUid).toBe('host-1');
  });

  it('fetches one token per host per run', async () => {
    const { db } = makeStubDb({
      shared_boards: ['a', 'b'].map((id) => ({
        id,
        data: {
          intendedMode: 'substitute',
          originalAuthor: 'host-1',
          expiresAt: NOW - 60_000,
          driveGrants: [grant(`f-${id}`, `p-${id}`)],
        },
      })),
    });
    const { revoker } = fakeRevoker();

    await runExpireSubShares(db, NOW, revoker);

    expect(revoker.getAccessToken).toHaveBeenCalledTimes(1);
  });

  it('revokes an expired grant when a live share holds the same sub on another file', async () => {
    const { db, stores } = makeStubDb({
      shared_boards: [
        {
          id: 'share-a',
          data: {
            intendedMode: 'substitute',
            originalAuthor: 'host-1',
            expiresAt: NOW - 60_000,
            driveGrants: [grant('roster-1', 'sub-perm')],
          },
        },
        {
          id: 'share-b',
          data: {
            intendedMode: 'substitute',
            originalAuthor: 'host-1',
            expiresAt: NOW + DAY,
            driveGrants: [grant('roster-3', 'sub-perm')],
          },
        },
      ],
    });
    const { revoker, deleted } = fakeRevoker();

    await runExpireSubShares(db, NOW, revoker);

    expect(deleted).toEqual(['roster-1:sub-perm']);
    expect(stores.shared_boards.has('share-a')).toBe(false);
    expect(stores.shared_boards.has('share-b')).toBe(true);
  });

  it('emails the host about a share moved to a cleanup record', async () => {
    const { db, stores, cleanups } = makeStubDb({
      shared_boards: [
        {
          id: 'share-1',
          data: {
            intendedMode: 'substitute',
            originalAuthor: 'host-1',
            expiresAt: NOW - 8 * DAY,
            driveGrants: [grant('f1', 'p1')],
          },
        },
      ],
    });
    const { revoker } = fakeRevoker({
      getAccessToken: vi.fn(() => Promise.resolve(null)),
    });

    await runExpireSubShares(db, NOW, revoker);

    expect(revoker.notifyHost).toHaveBeenCalledWith(
      'host-1',
      'shared_boards-share-1',
      1
    );
    expect(stores.shared_boards.has('share-1')).toBe(false);
    expect(cleanups.has('shared_boards-share-1')).toBe(true);
  });

  it('does not email the host while the share is still in the grace window', async () => {
    const { db } = makeStubDb({
      shared_boards: [
        {
          id: 'share-1',
          data: {
            intendedMode: 'substitute',
            originalAuthor: 'host-1',
            expiresAt: NOW - DAY,
            driveGrants: [grant('f1', 'p1')],
          },
        },
      ],
    });
    const { revoker } = fakeRevoker({
      getAccessToken: vi.fn(() => Promise.resolve(null)),
    });

    await runExpireSubShares(db, NOW, revoker);

    expect(revoker.notifyHost).not.toHaveBeenCalled();
  });

  const pastGrace = () => ({
    intendedMode: 'substitute',
    originalAuthor: 'host-1',
    expiresAt: NOW - 8 * DAY,
    driveGrants: [grant('f1', 'p1')],
  });

  it('keeps the cleanup record when the host user is deleted and cannot be emailed', async () => {
    const { db, stores, cleanups } = makeStubDb({
      shared_boards: [{ id: 'share-1', data: pastGrace() }],
    });
    const { revoker } = fakeRevoker({
      getAccessToken: vi.fn(() => Promise.resolve(null)),
      notifyHost: vi.fn(() => Promise.reject(new Error('user not found'))),
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await runExpireSubShares(db, NOW, revoker);
    warn.mockRestore();

    expect(stores.shared_boards.has('share-1')).toBe(false);
    expect(cleanups.get('shared_boards-share-1')?.driveGrants).toEqual([
      { fileId: 'f1', permissionId: 'p1' },
    ]);
  });

  it('keeps a past-grace share without emailing when the Drive budget ran out', async () => {
    const { db, stores } = makeStubDb({
      shared_boards: [{ id: 'share-1', data: pastGrace() }],
    });
    const { revoker } = fakeRevoker();
    const base = Date.now();
    const spy = vi
      .spyOn(Date, 'now')
      .mockReturnValueOnce(base)
      .mockReturnValue(base + 301_000);

    await runExpireSubShares(db, NOW, revoker);
    spy.mockRestore();

    expect(revoker.getAccessToken).not.toHaveBeenCalled();
    expect(revoker.notifyHost).not.toHaveBeenCalled();
    expect(stores.shared_boards.has('share-1')).toBe(true);
  });

  it('keeps a past-grace share without emailing when the token fetch fails transiently', async () => {
    const { db, stores } = makeStubDb({
      shared_boards: [{ id: 'share-1', data: pastGrace() }],
    });
    const { revoker } = fakeRevoker({
      getAccessToken: vi.fn(() => Promise.reject(new Error('503'))),
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await runExpireSubShares(db, NOW, revoker);
    warn.mockRestore();

    expect(revoker.notifyHost).not.toHaveBeenCalled();
    expect(stores.shared_boards.has('share-1')).toBe(true);
  });

  it('skips a doc that changed since the query and still deletes the others', async () => {
    const expired = { intendedMode: 'substitute', expiresAt: NOW - 60_000 };
    const { db, stores, failPrecondition } = makeStubDb({
      shared_boards: ['a', 'b', 'c'].map((id) => ({
        id,
        data: { ...expired },
      })),
    });
    failPrecondition.add('b');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const result = await runExpireSubShares(db, NOW);
    warn.mockRestore();

    expect(result.boards.deleted).toBe(2);
    expect([...stores.shared_boards.keys()]).toEqual(['b']);
  });

  describe('runExpireSubShares — retention and reap order', () => {
    const stuck = (daysPast: number) => ({
      intendedMode: 'substitute',
      originalAuthor: 'host-1',
      expiresAt: NOW - daysPast * DAY,
      driveGrants: [grant('f1', 'p1')],
    });

    it('deletes an unrevokable share past grace and revokes from its cleanup record once the host reconnects Drive', async () => {
      const { db, stores, cleanups } = makeStubDb({
        shared_boards: [{ id: 'old', data: stuck(400) }],
        shared_collections: [
          {
            id: 'col-1',
            data: {
              intendedMode: 'substitute',
              hostUid: 'host-1',
              expiresAt: NOW - 400 * DAY,
              driveGrants: [grant('f2', 'p2')],
              namesFileId: 'names-1',
            },
          },
        ],
      });
      const noGrant = fakeRevoker({
        getAccessToken: vi.fn(() => Promise.resolve(null)),
      });
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      const first = await runExpireSubShares(db, NOW, noGrant.revoker);

      expect(first.boards.deleted).toBe(1);
      expect(first.collections.deleted).toBe(1);
      expect(stores.shared_boards.has('old')).toBe(false);
      expect(stores.shared_collections.has('col-1')).toBe(false);
      expect(cleanups.get('shared_collections-col-1')?.namesFileId).toBe(
        'names-1'
      );

      const stillOffline = await runExpireSubShares(
        db,
        NOW + DAY,
        noGrant.revoker
      );
      expect(stillOffline.cleanups).toEqual({ cleared: 0, kept: 2 });
      expect(noGrant.revoker.notifyHost).toHaveBeenCalledTimes(2);

      const reconnected = fakeRevoker();
      const second = await runExpireSubShares(
        db,
        NOW + 30 * DAY,
        reconnected.revoker
      );
      warn.mockRestore();

      expect(reconnected.deleted.sort()).toEqual(['f1:p1', 'f2:p2']);
      expect(reconnected.trashed).toEqual(['names-1']);
      expect(second.cleanups).toEqual({ cleared: 2, kept: 0 });
      expect(cleanups.size).toBe(0);
    });

    it('reaps boards, content and keys of a Collection share moved to a cleanup record', async () => {
      const { db, stores, subDocs, cleanups, pending } = makeStubDb({
        shared_collections: [
          {
            id: 'col-1',
            data: {
              intendedMode: 'substitute',
              hostUid: 'host-1',
              expiresAt: NOW - 8 * DAY,
              driveGrants: [grant('f1', 'p1')],
              namesFileId: 'names-1',
            },
          },
        ],
        subcollections: {
          'col-1': {
            boards: ['b1'],
            content: ['drawing_w1'],
            keys: ['quiz_q1'],
          },
        },
      });
      const { revoker } = fakeRevoker({
        getAccessToken: vi.fn(() => Promise.resolve(null)),
      });
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      await runExpireSubShares(db, NOW, revoker);
      warn.mockRestore();

      expect(stores.shared_collections.has('col-1')).toBe(false);
      expect(subDocs.size).toBe(0);
      expect(pending.size).toBe(0);
      expect(cleanups.has('shared_collections-col-1')).toBe(true);
      expect(revoker.notifyHost).toHaveBeenCalledWith(
        'host-1',
        'shared_collections-col-1',
        1
      );
    });

    it('deletes a past-grace share with no usable grants without a record or an email', async () => {
      const { db, stores, cleanups } = makeStubDb({
        shared_boards: [
          {
            id: 'old',
            data: {
              intendedMode: 'substitute',
              originalAuthor: 'host-1',
              expiresAt: NOW - 8 * DAY,
              driveGrants: [{ email: 'sub@example.com', fileId: 'f1' }],
            },
          },
        ],
      });
      const { revoker } = fakeRevoker({
        getAccessToken: vi.fn(() => Promise.resolve(null)),
      });

      await runExpireSubShares(db, NOW, revoker);

      expect(stores.shared_boards.has('old')).toBe(false);
      expect(cleanups.size).toBe(0);
      expect(revoker.notifyHost).not.toHaveBeenCalled();
    });

    it('emails the host only after the share delete succeeds', async () => {
      const { db, stores, cleanups, failPrecondition } = makeStubDb({
        shared_boards: [{ id: 'old', data: stuck(9) }],
      });
      failPrecondition.add('old');
      const { revoker } = fakeRevoker({
        getAccessToken: vi.fn(() => Promise.resolve(null)),
      });
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      await runExpireSubShares(db, NOW, revoker);
      warn.mockRestore();

      expect(stores.shared_boards.has('old')).toBe(true);
      expect(cleanups.has('shared_boards-old')).toBe(true);
      expect(revoker.notifyHost).not.toHaveBeenCalled();
    });

    it('bumps triedAt on a token error but not when the Drive budget ran out', async () => {
      const rec = (id: string) => ({
        id: `shared_boards-${id}`,
        data: {
          collection: 'shared_boards',
          shareId: id,
          hostUid: 'host-1',
          expiresAt: NOW - 30 * DAY,
          movedAt: NOW - 20 * DAY,
          triedAt: NOW - 20 * DAY,
          driveGrants: [{ fileId: 'f1', permissionId: 'p1' }],
        },
      });
      const tokenFail = makeStubDb({ cleanups: [rec('a')] });
      const failing = fakeRevoker({
        getAccessToken: vi.fn(() => Promise.reject(new Error('503'))),
      });
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);
      await runExpireSubShares(tokenFail.db, NOW, failing.revoker);
      expect(tokenFail.cleanups.get('shared_boards-a')?.triedAt).toBe(NOW);

      const outOfTime = makeStubDb({ cleanups: [rec('b')] });
      const base = Date.now();
      const spy = vi
        .spyOn(Date, 'now')
        .mockReturnValueOnce(base)
        .mockReturnValue(base + 301_000);
      await runExpireSubShares(outOfTime.db, NOW, fakeRevoker().revoker);
      spy.mockRestore();
      warn.mockRestore();
      expect(outOfTime.cleanups.get('shared_boards-b')?.triedAt).toBe(
        NOW - 20 * DAY
      );
    });

    it('sets the host cleanup marker when it moves a share and clears it with the last record', async () => {
      const { db, markers } = makeStubDb({
        shared_boards: [{ id: 'old', data: stuck(9) }],
        profiles: { 'host-1': undefined },
      });
      const noGrant = fakeRevoker({
        getAccessToken: vi.fn(() => Promise.resolve(null)),
      });
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      await runExpireSubShares(db, NOW, noGrant.revoker);
      expect(markers.get('host-1')).toBe(true);

      markers.set('host-1', undefined);
      await runExpireSubShares(db, NOW + DAY, noGrant.revoker);
      expect(markers.get('host-1')).toBe(true);

      await runExpireSubShares(db, NOW + 2 * DAY, fakeRevoker().revoker);
      warn.mockRestore();
      expect(markers.get('host-1')).toBeUndefined();
    });

    it('keeps the marker while the host still has another record', async () => {
      const record = (id: string) => ({
        id: `shared_boards-${id}`,
        data: {
          collection: 'shared_boards',
          shareId: id,
          hostUid: 'host-1',
          expiresAt: NOW - 30 * DAY,
          movedAt: NOW - 20 * DAY,
          triedAt: NOW - 20 * DAY,
          driveGrants: [{ fileId: `f-${id}`, permissionId: `p-${id}` }],
        },
      });
      const { db, markers, cleanups } = makeStubDb({
        cleanups: [record('a'), record('b')],
        profiles: { 'host-1': true },
      });
      const { revoker } = fakeRevoker({
        deletePermission: vi.fn((_t: string, f: string) =>
          f === 'f-b'
            ? Promise.reject(new Error('Drive 500'))
            : Promise.resolve()
        ),
      });
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      await runExpireSubShares(db, NOW, revoker);
      warn.mockRestore();

      expect([...cleanups.keys()]).toEqual(['shared_boards-b']);
      expect(markers.get('host-1')).toBe(true);
    });

    it('does not create a profile for a host who has none', async () => {
      const { db, markers, cleanups } = makeStubDb({
        shared_boards: [{ id: 'old', data: stuck(9) }],
      });
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      await runExpireSubShares(
        db,
        NOW,
        fakeRevoker({ getAccessToken: vi.fn(() => Promise.resolve(null)) })
          .revoker
      );
      warn.mockRestore();

      expect(cleanups.has('shared_boards-old')).toBe(true);
      expect(markers.has('host-1')).toBe(false);
    });

    it('skips a cleanup record grant that a live share of the host still uses', async () => {
      const { db, cleanups } = makeStubDb({
        shared_boards: [
          {
            id: 'live',
            data: {
              intendedMode: 'substitute',
              originalAuthor: 'host-1',
              expiresAt: NOW + DAY,
              driveGrants: [grant('f1', 'p1')],
            },
          },
        ],
        cleanups: [
          {
            id: 'shared_boards-old',
            data: {
              collection: 'shared_boards',
              shareId: 'old',
              hostUid: 'host-1',
              expiresAt: NOW - 30 * DAY,
              movedAt: NOW - 20 * DAY,
              triedAt: NOW - 20 * DAY,
              driveGrants: [
                { fileId: 'f1', permissionId: 'p1' },
                { fileId: 'f2', permissionId: 'p2' },
              ],
            },
          },
        ],
      });
      const { revoker, deleted } = fakeRevoker();

      const result = await runExpireSubShares(db, NOW, revoker);

      expect(deleted).toEqual(['f2:p2']);
      expect(result.cleanups).toEqual({ cleared: 1, kept: 0 });
      expect(cleanups.size).toBe(0);
    });

    it('keeps a cleanup record when its Drive revoke throws', async () => {
      const { db, cleanups } = makeStubDb({
        cleanups: [
          {
            id: 'shared_boards-old',
            data: {
              collection: 'shared_boards',
              shareId: 'old',
              hostUid: 'host-1',
              expiresAt: NOW - 30 * DAY,
              movedAt: NOW - 20 * DAY,
              triedAt: NOW - 20 * DAY,
              driveGrants: [{ fileId: 'f1', permissionId: 'p1' }],
            },
          },
        ],
      });
      const { revoker } = fakeRevoker({
        getPermission: vi.fn(() => Promise.reject(new Error('503'))),
      });
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      const result = await runExpireSubShares(db, NOW, revoker);
      warn.mockRestore();

      expect(result.cleanups).toEqual({ cleared: 0, kept: 1 });
      expect(cleanups.get('shared_boards-old')?.triedAt).toBe(NOW);
    });

    it('counts a missing permission as revoked when the host token can read the file', async () => {
      const { db, stores } = makeStubDb({
        shared_boards: [{ id: 'recent', data: stuck(1) }],
      });
      const { revoker, deleted } = fakeRevoker({
        getPermission: vi.fn(() => Promise.resolve(null)),
      });

      const result = await runExpireSubShares(db, NOW, revoker);

      expect(revoker.fileIsReadable).toHaveBeenCalledWith('tok-host-1', 'f1');
      expect(deleted).toEqual([]);
      expect(result.boards.deleted).toBe(1);
      expect(stores.shared_boards.has('recent')).toBe(false);
    });

    it('keeps a share whose permission is missing when the host token cannot read the file', async () => {
      const { db, stores, cleanups } = makeStubDb({
        shared_boards: [{ id: 'recent', data: stuck(1) }],
      });
      const { revoker } = fakeRevoker({
        getPermission: vi.fn(() => Promise.resolve(null)),
        fileIsReadable: vi.fn(() => Promise.resolve(false)),
      });
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      const result = await runExpireSubShares(db, NOW, revoker);
      warn.mockRestore();

      expect(result.boards).toEqual({
        deleted: 0,
        inGrace: 1,
        orphanedGrants: 0,
      });
      expect(stores.shared_boards.has('recent')).toBe(true);
      expect(cleanups.size).toBe(0);
    });

    it('moves a past-grace share to a cleanup record when its permission is missing and the file is not readable', async () => {
      const { db, stores, cleanups } = makeStubDb({
        shared_boards: [{ id: 'old', data: stuck(30) }],
      });
      const { revoker } = fakeRevoker({
        getPermission: vi.fn(() => Promise.resolve(null)),
        fileIsReadable: vi.fn(() => Promise.resolve(false)),
      });
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      await runExpireSubShares(db, NOW, revoker);
      warn.mockRestore();

      expect(stores.shared_boards.has('old')).toBe(false);
      expect(cleanups.get('shared_boards-old')?.driveGrants).toEqual([
        { fileId: 'f1', permissionId: 'p1' },
      ]);
    });

    it('keeps a cleanup record whose permission is missing when the host token cannot read the file', async () => {
      const { db, cleanups } = makeStubDb({
        cleanups: [
          {
            id: 'shared_boards-old',
            data: {
              collection: 'shared_boards',
              shareId: 'old',
              hostUid: 'host-1',
              expiresAt: NOW - 30 * DAY,
              movedAt: NOW - 20 * DAY,
              triedAt: NOW - 20 * DAY,
              driveGrants: [{ fileId: 'f1', permissionId: 'p1' }],
            },
          },
        ],
      });
      const { revoker } = fakeRevoker({
        getPermission: vi.fn(() => Promise.resolve(null)),
        fileIsReadable: vi.fn(() => Promise.resolve(false)),
      });
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      const result = await runExpireSubShares(db, NOW, revoker);
      warn.mockRestore();

      expect(result.cleanups).toEqual({ cleared: 0, kept: 1 });
      expect(cleanups.get('shared_boards-old')?.triedAt).toBe(NOW);
    });

    const missingRecord = () => ({
      id: 'shared_boards-old',
      data: {
        collection: 'shared_boards',
        shareId: 'old',
        hostUid: 'host-1',
        expiresAt: NOW - 30 * DAY,
        movedAt: NOW - 20 * DAY,
        triedAt: NOW - 20 * DAY,
        driveGrants: [{ fileId: 'f1', permissionId: 'p1' }],
      },
    });

    it('clears a cleanup record whose file is gone when the token is the host account', async () => {
      const { db, cleanups } = makeStubDb({ cleanups: [missingRecord()] });
      const { revoker } = fakeRevoker({
        getPermission: vi.fn(() => Promise.resolve(null)),
        fileIsReadable: vi.fn(() => Promise.resolve(false)),
        tokenBelongsToHost: vi.fn(() => Promise.resolve(true)),
      });

      const result = await runExpireSubShares(db, NOW, revoker);

      expect(revoker.tokenBelongsToHost).toHaveBeenCalledWith(
        'tok-host-1',
        'host-1'
      );
      expect(result.cleanups).toEqual({ cleared: 1, kept: 0 });
      expect(cleanups.size).toBe(0);
    });

    it('keeps a cleanup record whose file is gone when the token is another account', async () => {
      const { db, cleanups } = makeStubDb({ cleanups: [missingRecord()] });
      const { revoker } = fakeRevoker({
        getPermission: vi.fn(() => Promise.resolve(null)),
        fileIsReadable: vi.fn(() => Promise.resolve(false)),
        tokenBelongsToHost: vi.fn(() => Promise.resolve(false)),
      });
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      const result = await runExpireSubShares(db, NOW, revoker);
      warn.mockRestore();

      expect(revoker.tokenBelongsToHost).toHaveBeenCalled();
      expect(result.cleanups).toEqual({ cleared: 0, kept: 1 });
      expect(cleanups.has('shared_boards-old')).toBe(true);
    });

    it('keeps a cleanup record whose file is gone when the account lookup fails', async () => {
      const { db, cleanups } = makeStubDb({ cleanups: [missingRecord()] });
      const { revoker } = fakeRevoker({
        getPermission: vi.fn(() => Promise.resolve(null)),
        fileIsReadable: vi.fn(() => Promise.resolve(false)),
        tokenBelongsToHost: vi.fn(() => Promise.reject(new Error('503'))),
      });
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      const result = await runExpireSubShares(db, NOW, revoker);
      warn.mockRestore();

      expect(result.cleanups).toEqual({ cleared: 0, kept: 1 });
      expect(cleanups.get('shared_boards-old')?.triedAt).toBe(NOW);
    });

    it('keeps a cleanup record when Drive refuses the file read with a 403', async () => {
      const { db, cleanups } = makeStubDb({ cleanups: [missingRecord()] });
      const get = vi.spyOn(axios, 'get').mockRejectedValue(driveError(403));
      const { revoker } = fakeRevoker({
        getPermission: vi.fn(() => Promise.resolve(null)),
        fileIsReadable: driveGrantRevoker().fileIsReadable,
        tokenBelongsToHost: vi.fn(() => Promise.resolve(true)),
      });
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      const result = await runExpireSubShares(db, NOW, revoker);
      warn.mockRestore();
      get.mockRestore();

      expect(revoker.tokenBelongsToHost).not.toHaveBeenCalled();
      expect(result.cleanups).toEqual({ cleared: 0, kept: 1 });
      expect(cleanups.get('shared_boards-old')?.triedAt).toBe(NOW);
    });

    it('keeps a cleanup record grant that a share made during the run uses again', async () => {
      const { db, stores, cleanups } = makeStubDb({
        shared_boards: [
          {
            id: 'expired',
            data: { ...stuck(1), driveGrants: [grant('f9', 'p9')] },
          },
        ],
        cleanups: [
          {
            id: 'shared_boards-old',
            data: {
              collection: 'shared_boards',
              shareId: 'old',
              hostUid: 'host-1',
              expiresAt: NOW - 30 * DAY,
              movedAt: NOW - 20 * DAY,
              triedAt: NOW - 20 * DAY,
              driveGrants: [{ fileId: 'f1', permissionId: 'p1' }],
            },
          },
        ],
      });
      const { revoker, deleted } = fakeRevoker({
        deletePermission: vi.fn((_t: string, f: string, p: string) => {
          deleted.push(`${f}:${p}`);
          stores.shared_boards.set('again', {
            intendedMode: 'substitute',
            originalAuthor: 'host-1',
            expiresAt: NOW + DAY,
            driveGrants: [grant('f1', 'p1')],
          });
          return Promise.resolve();
        }),
      });

      const result = await runExpireSubShares(db, NOW, revoker);

      expect(deleted).toEqual(['f9:p9']);
      expect(result.cleanups).toEqual({ cleared: 1, kept: 0 });
      expect(cleanups.size).toBe(0);
      expect(stores.shared_boards.has('again')).toBe(true);
    });

    it('retries the least recently tried cleanup records first', async () => {
      const record = (id: string, triedAt: number) => ({
        id: `shared_boards-${id}`,
        data: {
          collection: 'shared_boards',
          shareId: id,
          hostUid: `host-${id}`,
          expiresAt: NOW - 30 * DAY,
          movedAt: NOW - 30 * DAY,
          triedAt,
          driveGrants: [{ fileId: `f-${id}`, permissionId: `p-${id}` }],
        },
      });
      const { db } = makeStubDb({
        cleanups: Array.from({ length: SWEEP_PAGE_SIZE + 1 }, (_, i) =>
          record(`r${i}`, i === SWEEP_PAGE_SIZE ? NOW - 40 * DAY : NOW - DAY)
        ),
      });
      const { revoker } = fakeRevoker({
        getAccessToken: vi.fn(() => Promise.resolve(null)),
      });
      const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

      await runExpireSubShares(db, NOW, revoker);
      log.mockRestore();

      expect(revoker.getAccessToken).toHaveBeenCalledWith(
        `host-r${SWEEP_PAGE_SIZE}`
      );
    });

    it('moves a share past the cutoff to a cleanup record when the Drive revoke throws', async () => {
      const { db, stores, cleanups } = makeStubDb({
        shared_boards: [{ id: 'old', data: stuck(61) }],
      });
      const { revoker } = fakeRevoker({
        getPermission: vi.fn(() => Promise.reject(new Error('503'))),
      });
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      await runExpireSubShares(db, NOW, revoker);
      warn.mockRestore();

      expect(stores.shared_boards.has('old')).toBe(false);
      expect(cleanups.has('shared_boards-old')).toBe(true);
    });

    it('keeps a share past the cutoff when Drive was not tried', async () => {
      const { db, stores } = makeStubDb({
        shared_boards: [{ id: 'old', data: stuck(90) }],
      });
      const { revoker } = fakeRevoker({
        getAccessToken: vi.fn(() => Promise.reject(new Error('503'))),
      });
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      await runExpireSubShares(db, NOW, revoker);
      warn.mockRestore();

      expect(stores.shared_boards.has('old')).toBe(true);
    });

    it('reaps subcollections a crashed run left behind a deleted parent', async () => {
      const { db, subDocs, pending } = makeStubDb({
        subcollections: { 'gone-1': { boards: ['b1'], keys: ['k1'] } },
      });
      pending.set('gone-1', { markedAt: NOW - DAY });

      await runExpireSubShares(db, NOW);

      expect([...subDocs]).toEqual([]);
      expect(pending.size).toBe(0);
    });

    it('drops a marker whose parent still exists without reaping it', async () => {
      const { db, subDocs, pending } = makeStubDb({
        shared_collections: [
          {
            id: 'live-1',
            data: { intendedMode: 'substitute', expiresAt: NOW + DAY },
          },
        ],
        subcollections: { 'live-1': { boards: ['b1'] } },
      });
      pending.set('live-1', { markedAt: NOW - DAY });

      await runExpireSubShares(db, NOW);

      expect([...subDocs]).toEqual(['live-1/boards/b1']);
      expect(pending.size).toBe(0);
    });

    it('reaps a large subcollection in pages and finishes on a later run', async () => {
      const ids = Array.from({ length: 6000 }, (_, i) => `d${i}`);
      const { db, subDocs, pending } = makeStubDb({
        subcollections: { 'big-1': { content: ids } },
      });
      pending.set('big-1', { markedAt: NOW - DAY });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      await runExpireSubShares(db, NOW);
      expect(subDocs.size).toBeGreaterThan(0);
      expect(pending.has('big-1')).toBe(true);

      await runExpireSubShares(db, NOW);
      warn.mockRestore();
      expect(subDocs.size).toBe(0);
      expect(pending.size).toBe(0);
    });

    it('a failing pending reap does not stop other reaps or the expiry sweep', async () => {
      const { db, stores, subDocs, pending, failReap } = makeStubDb({
        shared_collections: [
          {
            id: 'c1',
            data: { intendedMode: 'substitute', expiresAt: NOW - DAY },
          },
        ],
        subcollections: {
          'stuck-1': { boards: ['b1'] },
          'gone-2': { keys: ['k1'] },
          c1: { boards: ['b1'] },
        },
      });
      pending.set('stuck-1', { markedAt: NOW - DAY });
      pending.set('gone-2', { markedAt: NOW - DAY });
      failReap.add('stuck-1');
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      await runExpireSubShares(db, NOW);
      warn.mockRestore();

      expect(stores.shared_collections.has('c1')).toBe(false);
      expect([...subDocs]).toEqual(['stuck-1/boards/b1']);
      expect([...pending.keys()]).toEqual(['stuck-1']);
    });

    it('leaves no marker behind after a normal delete', async () => {
      const { db, pending } = makeStubDb({
        shared_collections: [
          {
            id: 'c1',
            data: { intendedMode: 'substitute', expiresAt: NOW - DAY },
          },
        ],
        subcollections: { c1: { boards: ['b1'] } },
      });

      await runExpireSubShares(db, NOW);

      expect(pending.size).toBe(0);
    });
  });
});

function makeCleanupLogDb(docs: StubDoc[]) {
  const movedAt = (d: StubDoc) => d.data.movedAt as number;
  const counted = (matching: StubDoc[]) => ({
    get: () => Promise.resolve({ data: () => ({ count: matching.length }) }),
  });
  return {
    collection: () => ({
      count: () => counted(docs),
      where: (field: string, op: string, value: number) => {
        expect([field, op]).toEqual(['movedAt', '<']);
        return { count: () => counted(docs.filter((d) => movedAt(d) < value)) };
      },
      orderBy: (field: string) => {
        expect(field).toBe('movedAt');
        const sorted = [...docs].sort((a, b) => movedAt(a) - movedAt(b));
        return {
          limit: (size: number) => ({
            select: (...fields: string[]) => ({
              get: () =>
                Promise.resolve({
                  docs: sorted.slice(0, size).map((d) => ({
                    id: d.id,
                    data: () =>
                      Object.fromEntries(
                        Object.entries(d.data).filter(([k]) =>
                          fields.includes(k)
                        )
                      ),
                  })),
                }),
            }),
          }),
        };
      },
    }),
  } as unknown as FirebaseFirestore.Firestore;
}

function driveError(status: number) {
  return { isAxiosError: true, response: { status } };
}

describe('driveGrantRevoker', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads a file as readable on a 200', async () => {
    vi.spyOn(axios, 'get').mockResolvedValue({ data: { id: 'f1' } });

    await expect(driveGrantRevoker().fileIsReadable('tok', 'f1')).resolves.toBe(
      true
    );
  });

  it('reads a file as not readable on a 404', async () => {
    vi.spyOn(axios, 'get').mockRejectedValue(driveError(404));

    await expect(driveGrantRevoker().fileIsReadable('tok', 'f1')).resolves.toBe(
      false
    );
  });

  it.each([403, 500, 503])(
    'throws on a %i from the file read',
    async (status) => {
      vi.spyOn(axios, 'get').mockRejectedValue(driveError(status));

      await expect(
        driveGrantRevoker().fileIsReadable('tok', 'f1')
      ).rejects.toEqual(driveError(status));
    }
  );

  function hostEmail(email: string | undefined) {
    vi.mocked(adminMock.auth).mockReturnValue({
      getUser: vi.fn(() => Promise.resolve({ email })),
    } as unknown as ReturnType<typeof adminMock.auth>);
  }

  it('matches the token account to the host email, ignoring case', async () => {
    hostEmail('Teacher@School.org');
    const get = vi.spyOn(axios, 'get').mockResolvedValue({
      data: { user: { emailAddress: 'teacher@school.ORG' } },
    });

    await expect(
      driveGrantRevoker().tokenBelongsToHost('tok', 'host-1')
    ).resolves.toBe(true);
    expect(get).toHaveBeenCalledWith(
      'https://www.googleapis.com/drive/v3/about',
      expect.objectContaining({ params: { fields: 'user(emailAddress)' } })
    );
  });

  it('does not match a token of another account', async () => {
    hostEmail('teacher@school.org');
    vi.spyOn(axios, 'get').mockResolvedValue({
      data: { user: { emailAddress: 'other@gmail.com' } },
    });

    await expect(
      driveGrantRevoker().tokenBelongsToHost('tok', 'host-1')
    ).resolves.toBe(false);
  });

  it('does not match when neither side has an email', async () => {
    hostEmail(undefined);
    vi.spyOn(axios, 'get').mockResolvedValue({ data: {} });

    await expect(
      driveGrantRevoker().tokenBelongsToHost('tok', 'host-1')
    ).resolves.toBe(false);
  });

  it('throws when the account lookup fails', async () => {
    hostEmail('teacher@school.org');
    vi.spyOn(axios, 'get').mockRejectedValue(driveError(500));

    await expect(
      driveGrantRevoker().tokenBelongsToHost('tok', 'host-1')
    ).rejects.toEqual(driveError(500));
  });
});

describe('runLogStuckSubShareCleanups', () => {
  const record = (id: string, movedAt: number): StubDoc => ({
    id: `shared_boards-${id}`,
    data: {
      collection: 'shared_boards',
      shareId: id,
      hostUid: `host-${id}`,
      movedAt,
      driveGrants: [{ fileId: 'secret-file', permissionId: 'secret-perm' }],
      namesFileId: 'secret-names',
    },
  });

  async function capture(docs: StubDoc[]) {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = await runLogStuckSubShareCleanups(
      makeCleanupLogDb(docs),
      NOW
    );
    const warned = warn.mock.calls.map((c) => c.join(' '));
    const lines = [...warned, ...log.mock.calls.map((c) => c.join(' '))];
    log.mockRestore();
    warn.mockRestore();
    return { result, warned, lines };
  }

  it('warns with the count and oldest movedAt and lists each record, oldest first', async () => {
    const { result, warned, lines } = await capture([
      record('new', NOW - DAY),
      record('old', NOW - 30 * DAY),
    ]);
    expect(result).toEqual({ total: 2, stuck: 1 });
    expect(warned).toEqual([
      `[logStuckSubShareCleanups] 2 cleanup records waiting, 1 older than 7 days, oldest movedAt ${new Date(NOW - 30 * DAY).toISOString()}`,
    ]);
    expect(lines.slice(1)).toEqual([
      '[logStuckSubShareCleanups] collection=shared_boards shareId=old hostUid=host-old ageDays=30',
      '[logStuckSubShareCleanups] collection=shared_boards shareId=new hostUid=host-new ageDays=1',
    ]);
    expect(lines.join('\n')).not.toContain('secret');
  });

  const numbered = (count: number) =>
    Array.from({ length: count }, (_, i) =>
      record(`s${i}`, NOW - (8 + i) * DAY)
    );

  it('lists only the oldest 50 records', async () => {
    const { result, lines } = await capture(numbered(50));
    expect(result).toEqual({ total: 50, stuck: 50 });
    expect(lines).toHaveLength(51);
    expect(lines[1]).toContain('shareId=s49 ');
    expect(lines.join('\n')).not.toContain('not listed');
  });

  it('says how many records were not listed', async () => {
    const { result, lines } = await capture(numbered(53));
    expect(result).toEqual({ total: 53, stuck: 53 });
    expect(lines).toHaveLength(52);
    expect(lines[1]).toContain('shareId=s52 ');
    expect(lines.join('\n')).not.toContain('shareId=s2 ');
    expect(lines.at(-1)).toBe(
      '[logStuckSubShareCleanups] 3 more records not listed'
    );
  });

  it('logs and rethrows when the read fails', async () => {
    const failure = new Error('unavailable');
    vi.mocked(adminMock.firestore).mockReturnValueOnce({
      collection: () => {
        throw failure;
      },
    } as unknown as FirebaseFirestore.Firestore);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const handler = logStuckSubShareCleanups as unknown as () => Promise<void>;
    await expect(handler()).rejects.toBe(failure);
    expect(error).toHaveBeenCalledWith(
      '[logStuckSubShareCleanups] failed:',
      failure
    );
    error.mockRestore();
  });

  it('logs a zero count without warning when nothing is waiting', async () => {
    const { result, warned, lines } = await capture([]);
    expect(result).toEqual({ total: 0, stuck: 0 });
    expect(warned).toEqual([]);
    expect(lines).toEqual([
      '[logStuckSubShareCleanups] 0 cleanup records waiting, 0 older than 7 days',
    ]);
  });
});
