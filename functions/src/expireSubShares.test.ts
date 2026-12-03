// Unit tests for the hourly `expireSubShares` sweep.
//
// Regression coverage for the pagination-cliff bug fixed alongside extracting
// the testable `runExpireSubShares` core (mirrors `gcPlcOrphans.test.ts` /
// `expireActivityWallShares.test.ts` / `finalizeIdleQuizAttempts.test.ts`):
//
// The expired-substitute-share lookup was a single un-paginated
// `.where('intendedMode', '==', 'substitute').where('expiresAt', '<=', now)
// .limit(MAX_DELETES_PER_RUN).get()` with NO explicit `orderBy`. A Firestore
// query with no explicit `orderBy` falls back to document-ID order (NOT the
// range-filtered field) — the same behavior already confirmed for the
// identical bug in `expireActivityWallShares.ts` (#2268). Docs held in the
// 7-day Drive-grant grace window are matched by the query but deliberately
// left undeleted, so once the matching-but-undeleted backlog exceeded one
// page, the same arbitrary doc-id-ordered slice was re-fetched every hour
// and any genuinely-expired share whose doc id happened to sort past that
// page was NEVER visited by this sweep — permanently missing both its
// eventual deletion and its "unrevoked Drive permissions" warning log.
//
// The fix paginates (`startAfter` cursor on
// `orderBy('expiresAt').orderBy(FieldPath.documentId())`) up to a much
// larger `MAX_SWEEP_PER_RUN` ceiling.
//
// Stub Firestore mirrors the Admin SDK surface the sweep uses:
//   db.collection('shared_boards'|'shared_collections')
//     .where(f, op, v).orderBy(field).limit(n).startAfter(docSnap).get()
//   db.batch() -> { delete(ref), commit() }

import { describe, it, expect, vi } from 'vitest';
import type { GrantRevoker } from './expireSubShares';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  // The sweep paginates with admin.firestore.FieldPath.documentId(); expose
  // it as the '__name__' sentinel so the stub CollectionRef.orderBy gets a
  // stable value (mirrors gcPlcOrphans.test.ts / expireActivityWallShares
  // .test.ts's stub).
  firestore: Object.assign(vi.fn(), {
    FieldPath: { documentId: vi.fn(() => '__name__') },
  }),
}));

vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_opts: unknown, handler: () => Promise<void>) => handler,
}));

import { runExpireSubShares, SWEEP_PAGE_SIZE } from './expireSubShares';

const NOW = 1_700_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

interface StubDoc {
  id: string;
  data: Record<string, unknown>;
}

/**
 * In-memory Firestore mirroring the Admin SDK surface `runExpireSubShares`
 * uses. Only the where/orderBy/limit/startAfter/get + batch().delete/commit
 * surface is supported — enough to faithfully exercise the sweep without an
 * emulator (mirrors `expireActivityWallShares.test.ts`'s stub).
 */
function makeStubDb(seed: {
  shared_boards?: StubDoc[];
  shared_collections?: StubDoc[];
  /** Sub-collection doc ids per parent: { 'collection-1': { content: ['a'] } }. */
  subcollections?: Record<string, Record<string, string[]>>;
}) {
  // Sub-docs the sweep is expected to reap, keyed `${parentId}/${name}/${id}`.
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
    id: string,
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

  /** Lexicographic/numeric compare; undefined sorts first ("smallest"). */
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
        // Mirror real Firestore: with NO explicit orderBy, results sort by
        // document ID, not the range-filtered field. This is the crux of the
        // regression being tested — see module header.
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
    collection: (name: string) => {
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
          // Every other doc ref in this stub comes from `shared_boards` or
          // `shared_collections` — figure out which store it belongs to by
          // checking membership (both id spaces are disjoint in these tests).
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

  // The two sweeps run independently (Promise.allSettled) with different hostField/
  // deleteBoardsSubcollection args — assert on result.collections too, not just result.boards.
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

  // Bundled content and answer keys are read-gated by the parent's expiresAt,
  // so a parent deleted without them leaves docs nothing will ever reap.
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

  it('keeps an unrevokable share with driveGrants once the grace window has elapsed', async () => {
    const { db, stores } = makeStubDb({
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
      deleted: 0,
      inGrace: 0,
      orphanedGrants: 1,
    });
    expect(stores.shared_boards.has('share-1')).toBe(true);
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

// ===========================================================================
// Pagination regression — an expired share past the first page must still be
// swept. Before the fix, the expired-doc lookup was a single un-paginated
// `.limit(MAX_DELETES_PER_RUN)` page with NO `orderBy`, so once more than one
// page's worth of expired-but-still-undeletable (grace-window) docs
// accumulated, Firestore's default document-ID ordering meant the SAME top
// page was re-fetched every run — any expired share whose doc id sorted past
// that page was never reached, forever.
// ===========================================================================

describe('runExpireSubShares — pagination past the first page', () => {
  it('sweeps an expired share whose doc id sorts past SWEEP_PAGE_SIZE', async () => {
    // A full page of expired, grace-window (undeletable) filler docs — these
    // occupy the "first page" under document-ID ordering and, pre-fix,
    // permanently crowd out anything sorting after them since they never get
    // deleted (grace hasn't elapsed) and free no slots for a later doc.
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
    // The target: expired LONGER ago than any filler doc (genuinely the
    // stalest share in the collection) with NO driveGrants — an immediate,
    // uncontested delete candidate — but its doc id sorts lexicographically
    // last, so a doc-ID-ordered `.limit(SWEEP_PAGE_SIZE)` page excludes it
    // entirely while 500 grace-window fillers occupy every slot.
    const target: StubDoc = {
      id: 'share-zzz-target',
      data: { intendedMode: 'substitute', expiresAt: NOW - 30 * DAY },
    };

    const { db, stores } = makeStubDb({
      shared_boards: [...filler, target],
    });

    const result = await runExpireSubShares(db, NOW);

    // The target must be found and deleted; the 500 grace-window fillers
    // must be visited (counted as inGrace) but left in place.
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

  it('keeps the doc when a Drive revoke fails, even past the grace window', async () => {
    const { db, stores } = makeStubDb({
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
      deleted: 0,
      inGrace: 0,
      orphanedGrants: 1,
    });
    expect(stores.shared_boards.has('share-1')).toBe(true);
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

  it('emails the host about a share kept past the grace window', async () => {
    const { db, stores } = makeStubDb({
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
    expect(stores.shared_boards.has('share-1')).toBe(true);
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

  it('logs the unrevoked grant list when the host user is deleted and cannot be emailed', async () => {
    const { db } = makeStubDb({
      shared_boards: [{ id: 'share-1', data: pastGrace() }],
    });
    const { revoker } = fakeRevoker({
      getAccessToken: vi.fn(() => Promise.resolve(null)),
      notifyHost: vi.fn(() => Promise.reject(new Error('user not found'))),
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await runExpireSubShares(db, NOW, revoker);

    const logged = warn.mock.calls.map((c) => String(c[0])).join('\n');
    warn.mockRestore();
    expect(logged).toContain('sub@example.com@f1:p1');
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

    it('keeps an unrevokable share long past expiry and revokes it once the host reconnects Drive', async () => {
      const { db, stores } = makeStubDb({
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
      const logged = warn.mock.calls.map((c) => String(c[0])).join('\n');

      expect(first.boards.deleted).toBe(0);
      expect(first.collections.deleted).toBe(0);
      expect(stores.shared_boards.has('old')).toBe(true);
      expect(stores.shared_collections.has('col-1')).toBe(true);
      expect(logged).toContain('sub@example.com@f1:p1');
      expect(logged).not.toContain('DELETING');

      const reconnected = fakeRevoker();
      const second = await runExpireSubShares(
        db,
        NOW + 30 * DAY,
        reconnected.revoker
      );
      warn.mockRestore();

      expect(reconnected.deleted.sort()).toEqual(['f1:p1', 'f2:p2']);
      expect(reconnected.trashed).toEqual(['names-1']);
      expect(second.boards.deleted).toBe(1);
      expect(second.collections.deleted).toBe(1);
      expect(stores.shared_boards.has('old')).toBe(false);
      expect(stores.shared_collections.has('col-1')).toBe(false);
    });

    it('keeps a share past the cutoff when the Drive revoke throws', async () => {
      const { db, stores } = makeStubDb({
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

      expect(stores.shared_boards.has('old')).toBe(true);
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
