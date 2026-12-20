import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldPath: { documentId: vi.fn(() => '__name__') },
  }),
}));

vi.mock('firebase-functions/v2', () => ({
  setGlobalOptions: vi.fn(),
}));

vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_opts: unknown, handler: () => Promise<void>) => handler,
}));

import {
  toMillis,
  isStalePresence,
  isExpiredTombstone,
  isStaleActivity,
  isEmptyGroup,
  runGcPlcOrphans,
  REAPED_SYNC_GROUPS,
  STALE_PRESENCE_MS,
  TOMBSTONE_GRACE_MS,
  ACTIVITY_RETENTION_MS,
  VERSION_HISTORY_LIMIT,
  SOFT_DELETE_SUBCOLLECTIONS,
  PLC_PAGE_SIZE,
  GROUP_PAGE_SIZE,
  CATEGORY_PAGE_SIZE,
  MAX_VERSIONS_SCAN_PER_GROUP,
  GROUP_SWEEP_CONCURRENCY,
} from './gcPlcOrphans';

const NOW = 1_700_000_000_000;

function ts(ms: number) {
  return { toMillis: () => ms };
}

describe('toMillis — tolerant parser', () => {
  it('returns a finite number unchanged', () => {
    expect(toMillis(12345)).toBe(12345);
  });

  it('reads a Firestore Timestamp via toMillis()', () => {
    expect(toMillis(ts(98765))).toBe(98765);
  });

  it('returns 0 for null / undefined / malformed', () => {
    expect(toMillis(null)).toBe(0);
    expect(toMillis(undefined)).toBe(0);
    expect(toMillis('not-a-date')).toBe(0);
    expect(toMillis(NaN)).toBe(0);
    expect(toMillis({})).toBe(0);
  });
});

describe('isStalePresence — >5min threshold (Decision 2.1)', () => {
  it('is FRESH at exactly the threshold boundary', () => {
    expect(isStalePresence(NOW - STALE_PRESENCE_MS, NOW)).toBe(false);
  });

  it('is FRESH just inside 5 minutes (recent heartbeat)', () => {
    expect(isStalePresence(NOW - 60 * 1000, NOW)).toBe(false);
    expect(isStalePresence(NOW - (STALE_PRESENCE_MS - 1), NOW)).toBe(false);
  });

  it('is STALE just past 5 minutes', () => {
    expect(isStalePresence(NOW - (STALE_PRESENCE_MS + 1), NOW)).toBe(true);
    expect(isStalePresence(NOW - 10 * 60 * 1000, NOW)).toBe(true);
  });

  it('accepts a Firestore Timestamp', () => {
    expect(isStalePresence(ts(NOW - 60 * 1000), NOW)).toBe(false);
    expect(isStalePresence(ts(NOW - 10 * 60 * 1000), NOW)).toBe(true);
  });

  it('treats a missing/malformed lastActiveAt as stale (no heartbeat)', () => {
    expect(isStalePresence(null, NOW)).toBe(true);
    expect(isStalePresence(undefined, NOW)).toBe(true);
  });
});

describe('isExpiredTombstone — >30d, null-safe (Decision 3.1)', () => {
  it('NEVER expires a live doc (deletedAt null/absent)', () => {
    expect(isExpiredTombstone(null, NOW)).toBe(false);
    expect(isExpiredTombstone(undefined, NOW)).toBe(false);
  });

  it('is NOT expired within the 30-day grace window', () => {
    expect(isExpiredTombstone(NOW - 1 * 24 * 60 * 60 * 1000, NOW)).toBe(false);
    expect(isExpiredTombstone(NOW - (TOMBSTONE_GRACE_MS - 1), NOW)).toBe(false);
  });

  it('is NOT expired at exactly the grace boundary', () => {
    expect(isExpiredTombstone(NOW - TOMBSTONE_GRACE_MS, NOW)).toBe(false);
  });

  it('IS expired past 30 days', () => {
    expect(isExpiredTombstone(NOW - (TOMBSTONE_GRACE_MS + 1), NOW)).toBe(true);
    expect(isExpiredTombstone(NOW - 60 * 24 * 60 * 60 * 1000, NOW)).toBe(true);
  });

  it('accepts a Firestore Timestamp', () => {
    expect(isExpiredTombstone(ts(NOW - 60 * 24 * 60 * 60 * 1000), NOW)).toBe(
      true
    );
    expect(isExpiredTombstone(ts(NOW - 1000), NOW)).toBe(false);
  });

  it('waits out the grace window from the last server write, not a backdated deletedAt', () => {
    expect(isExpiredTombstone(1, NOW, TOMBSTONE_GRACE_MS, NOW - 1000)).toBe(
      false
    );
    expect(
      isExpiredTombstone(
        1,
        NOW,
        TOMBSTONE_GRACE_MS,
        NOW - 40 * 24 * 60 * 60 * 1000
      )
    ).toBe(true);
  });

  it('does NOT delete on a malformed (<=0) deletedAt — fail safe', () => {
    expect(isExpiredTombstone('garbage', NOW)).toBe(false);
    expect(isExpiredTombstone(0, NOW)).toBe(false);
    expect(isExpiredTombstone(-5, NOW)).toBe(false);
  });
});

describe('isStaleActivity — >90d (§3.4)', () => {
  it('is fresh within 90 days', () => {
    expect(isStaleActivity(NOW - 10 * 24 * 60 * 60 * 1000, NOW)).toBe(false);
    expect(isStaleActivity(NOW - ACTIVITY_RETENTION_MS, NOW)).toBe(false);
  });

  it('is stale past 90 days', () => {
    expect(isStaleActivity(NOW - (ACTIVITY_RETENTION_MS + 1), NOW)).toBe(true);
  });

  it('treats a missing createdAt as stale (legacy/garbage event)', () => {
    expect(isStaleActivity(null, NOW)).toBe(true);
  });
});

describe('isEmptyGroup', () => {
  it('is empty when participants is an empty object', () => {
    expect(isEmptyGroup({ participants: {} })).toBe(true);
  });

  it('is empty when participants is missing / null / non-object', () => {
    expect(isEmptyGroup({})).toBe(true);
    expect(isEmptyGroup({ participants: null })).toBe(true);
    expect(isEmptyGroup({ participants: 'oops' })).toBe(true);
  });

  it('never reaps a District library canonical, even with no participants', () => {
    expect(isEmptyGroup({ participants: {}, districtItemId: 'item-1' })).toBe(
      false
    );
    expect(isEmptyGroup({ participants: {}, districtItemId: '' })).toBe(true);
  });

  it('is NOT empty when at least one participant remains', () => {
    expect(isEmptyGroup({ participants: { uidA: { joinedAt: 1 } } })).toBe(
      false
    );
  });
});

interface StubDoc {
  id: string;
  data: Record<string, unknown>;
  updateTime?: number;
  sub?: Record<string, StubDoc[]>;
}

function makeStubDb(seed: {
  plcs?: StubDoc[];
  synced_quizzes?: StubDoc[];
  synced_video_activities?: StubDoc[];
  slowSub?: string;
}) {
  const root: Record<string, StubDoc[]> = {
    plcs: seed.plcs ?? [],
    synced_quizzes: seed.synced_quizzes ?? [],
    synced_video_activities: seed.synced_video_activities ?? [],
  };

  interface Ref {
    id: string;
    __doc: StubDoc;
    __parent: StubDoc[];
    path: string;
    collection: (name: string) => CollectionRef;
  }
  interface CollectionRef {
    limit: (n: number) => CollectionRef;
    orderBy: (field: unknown, direction?: 'asc' | 'desc') => CollectionRef;
    startAfter: (cursor: DocSnap) => CollectionRef;
    startAt: (id: string) => CollectionRef;
    endAt: (id: string) => CollectionRef;
    offset: (n: number) => CollectionRef;
    get: () => Promise<{ docs: DocSnap[]; size: number }>;
    doc: (id: string) => {
      __backing: StubDoc[];
      __id: string;
      get: () => Promise<{ exists: boolean; data: () => unknown }>;
      collection: (name: string) => CollectionRef;
    };
  }
  interface DocSnap {
    id: string;
    ref: Ref;
    data: () => Record<string, unknown>;
    updateTime: { toMillis: () => number };
  }

  let inFlight = 0;
  let peakInFlight = 0;
  const parentIds = new Map<StubDoc[], number>();
  const makeRef = (doc: StubDoc, parent: StubDoc[]): Ref => ({
    id: doc.id,
    __doc: doc,
    __parent: parent,
    path: `c${parentIds.get(parent) ?? parentIds.set(parent, parentIds.size).size}/${doc.id}`,
    collection: (name: string) => {
      doc.sub = doc.sub ?? {};
      doc.sub[name] = doc.sub[name] ?? [];
      return makeCollectionRef(doc.sub[name], { subName: name });
    },
  });

  const makeCollectionRef = (
    backing: StubDoc[],
    opts: {
      lim?: number;
      ordered?: boolean;
      afterId?: string;
      startId?: string;
      endId?: string;
      offsetN?: number;
      orderField?: unknown;
      orderDir?: 'asc' | 'desc';
      subName?: string;
    } = {}
  ): CollectionRef => ({
    limit: (n: number) => makeCollectionRef(backing, { ...opts, lim: n }),
    orderBy: (field: unknown, direction?: 'asc' | 'desc') =>
      makeCollectionRef(backing, {
        ...opts,
        ordered: true,
        orderField: field,
        orderDir: direction ?? 'asc',
      }),
    offset: (n: number) => makeCollectionRef(backing, { ...opts, offsetN: n }),
    startAfter: (cursor: DocSnap) =>
      makeCollectionRef(backing, { ...opts, afterId: cursor.id }),
    startAt: (id: string) =>
      makeCollectionRef(backing, { ...opts, startId: id }),
    endAt: (id: string) => makeCollectionRef(backing, { ...opts, endId: id }),
    doc: (id: string) => {
      const found = backing.find((d) => d.id === id);
      return {
        __backing: backing,
        __id: id,
        get: () =>
          Promise.resolve({
            exists: backing.some((d) => d.id === id),
            data: () => found?.data,
          }),
        collection: (name: string) =>
          makeRef(found ?? { id, data: {} }, backing).collection(name),
      };
    },
    get: async () => {
      if (seed.slowSub !== undefined && opts.subName === seed.slowSub) {
        inFlight += 1;
        peakInFlight = Math.max(peakInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 1));
        inFlight -= 1;
      }
      const byRealField =
        opts.ordered &&
        opts.orderField !== undefined &&
        opts.orderField !== '__name__';
      let rows = byRealField
        ? backing.filter((d) => d.data[opts.orderField as string] !== undefined)
        : [...backing];
      if (opts.ordered) {
        rows = rows.sort((a, b) => {
          if (!byRealField) {
            return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
          }
          const field = opts.orderField as string;
          const av = Number(a.data[field]);
          const bv = Number(b.data[field]);
          return opts.orderDir === 'desc' ? bv - av : av - bv;
        });
      }
      if (opts.startId !== undefined) {
        rows = rows.filter((d) => d.id >= (opts.startId as string));
      }
      if (opts.endId !== undefined) {
        rows = rows.filter((d) => d.id <= (opts.endId as string));
      }
      if (opts.afterId !== undefined) {
        const i = rows.findIndex((d) => d.id === opts.afterId);
        if (i >= 0) rows = rows.slice(i + 1);
      }
      if (opts.offsetN) {
        rows = rows.slice(opts.offsetN);
      }
      const slice = rows.slice(
        0,
        opts.lim === undefined ? rows.length : opts.lim
      );
      return {
        size: slice.length,
        docs: slice.map((d) => ({
          id: d.id,
          ref: makeRef(d, backing),
          data: () => d.data,
          updateTime: { toMillis: () => d.updateTime ?? 0 },
        })),
      };
    },
  });

  let commits = 0;
  const db = {
    collection: (name: string) => {
      root[name] = root[name] ?? [];
      return makeCollectionRef(root[name]);
    },
    batch: () => {
      const pending: Ref[] = [];
      const sets: {
        target: { __backing: StubDoc[]; __id: string };
        data: Record<string, unknown>;
      }[] = [];
      return {
        set: (
          target: { __backing: StubDoc[]; __id: string },
          data: Record<string, unknown>
        ) => {
          sets.push({ target, data });
        },
        delete: (ref: Ref) => {
          pending.push(ref);
        },
        commit: () => {
          commits += 1;
          for (const { target, data } of sets) {
            const rows = target.__backing;
            const at = rows.findIndex((d) => d.id === target.__id);
            if (at >= 0) rows.splice(at, 1);
            rows.push({ id: target.__id, data });
          }
          for (const ref of pending) {
            const idx = ref.__parent.indexOf(ref.__doc);
            if (idx >= 0) ref.__parent.splice(idx, 1);
          }
          return Promise.resolve();
        },
      };
    },
  };

  return {
    db: db as unknown as Parameters<typeof runGcPlcOrphans>[0],
    root,
    commitCount: () => commits,
    peakInFlight: () => peakInFlight,
  };
}

const day = 24 * 60 * 60 * 1000;

describe('runGcPlcOrphans — empty synced groups (category a)', () => {
  it('deletes empty groups and preserves groups with participants', async () => {
    const { db, root } = makeStubDb({
      synced_quizzes: [
        { id: 'empty-q', data: { participants: {} } },
        { id: 'live-q', data: { participants: { uidA: { joinedAt: 1 } } } },
        { id: 'noparts-q', data: {} }, // missing map → empty → reaped
      ],
      synced_video_activities: [
        { id: 'empty-va', data: { participants: {} } },
        { id: 'live-va', data: { participants: { uidB: { joinedAt: 2 } } } },
      ],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.emptyGroups).toBe(3);
    expect(root.synced_quizzes.map((d) => d.id)).toEqual(['live-q']);
    expect(root.synced_video_activities.map((d) => d.id)).toEqual(['live-va']);
  });

  it('leaves a tombstone for every reaped group so its id cannot be claimed again', async () => {
    const { db, root } = makeStubDb({
      synced_quizzes: [
        { id: 'empty-q', data: { participants: {} } },
        { id: 'live-q', data: { participants: { uidA: { joinedAt: 1 } } } },
      ],
      synced_video_activities: [{ id: 'empty-va', data: { participants: {} } }],
    });

    await runGcPlcOrphans(db, NOW);

    expect(
      root[REAPED_SYNC_GROUPS].map((d) => [d.id, d.data.collection])
    ).toEqual([
      ['empty-q', 'synced_quizzes'],
      ['empty-va', 'synced_video_activities'],
    ]);
  });
});

describe('runGcPlcOrphans — stale presence (category c, Decision 2.1)', () => {
  it('prunes presence older than 5 min and leaves fresh heartbeats', async () => {
    const { db, root } = makeStubDb({
      plcs: [
        {
          id: 'plc-1',
          data: {},
          sub: {
            presence: [
              { id: 'fresh', data: { lastActiveAt: NOW - 60 * 1000 } },
              { id: 'stale', data: { lastActiveAt: NOW - 10 * 60 * 1000 } },
              { id: 'abandoned', data: {} }, // no heartbeat → stale
            ],
          },
        },
      ],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.presence).toBe(2);
    const remaining = root.plcs[0].sub!.presence.map((d) => d.id);
    expect(remaining).toEqual(['fresh']);
  });
});

describe('runGcPlcOrphans — expired tombstones (category d, Decision 3.1)', () => {
  it('hard-deletes tombstones >30d and never touches live docs', async () => {
    const { db, root } = makeStubDb({
      plcs: [
        {
          id: 'plc-1',
          data: {},
          sub: {
            notes: [
              { id: 'live', data: { deletedAt: null } },
              { id: 'recent-del', data: { deletedAt: NOW - 5 * day } },
              { id: 'old-del', data: { deletedAt: NOW - 40 * day } },
            ],
            comments: [
              { id: 'old-comment', data: { deletedAt: NOW - 60 * day } },
            ],
          },
        },
      ],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.tombstones).toBe(2);
    expect(root.plcs[0].sub!.notes.map((d) => d.id)).toEqual([
      'live',
      'recent-del',
    ]);
    expect(root.plcs[0].sub!.comments).toHaveLength(0);
  });

  it('keeps a backdated tombstone until 30 days after its last server write', async () => {
    const { db, root } = makeStubDb({
      plcs: [
        {
          id: 'plc-1',
          data: {},
          sub: {
            comments: [
              {
                id: 'backdated',
                data: { deletedAt: 1 },
                updateTime: NOW - day,
              },
              {
                id: 'backdated-old',
                data: { deletedAt: 1 },
                updateTime: NOW - 40 * day,
              },
            ],
          },
        },
      ],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.tombstones).toBe(1);
    expect(root.plcs[0].sub!.comments.map((d) => d.id)).toEqual(['backdated']);
  });

  it('sweeps every soft-deletable subcollection name', async () => {
    const sub: Record<string, StubDoc[]> = {};
    for (const name of SOFT_DELETE_SUBCOLLECTIONS) {
      sub[name] = [{ id: `${name}-old`, data: { deletedAt: NOW - 40 * day } }];
    }
    const { db, root } = makeStubDb({
      plcs: [{ id: 'plc-1', data: {}, sub }],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.tombstones).toBe(SOFT_DELETE_SUBCOLLECTIONS.length);
    for (const name of SOFT_DELETE_SUBCOLLECTIONS) {
      expect(root.plcs[0].sub![name]).toHaveLength(0);
    }
  });
});

describe('runGcPlcOrphans — stale activity (category b, §3.4)', () => {
  it('trims activity older than 90 days, keeps recent', async () => {
    const { db, root } = makeStubDb({
      plcs: [
        {
          id: 'plc-1',
          data: {},
          sub: {
            activity: [
              { id: 'recent', data: { createdAt: NOW - 10 * day } },
              { id: 'old', data: { createdAt: NOW - 120 * day } },
            ],
          },
        },
      ],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.activity).toBe(1);
    expect(root.plcs[0].sub!.activity.map((d) => d.id)).toEqual(['recent']);
  });
});

describe('runGcPlcOrphans — version overflow (category e)', () => {
  it('keeps the newest VERSION_HISTORY_LIMIT snapshots and deletes the rest', async () => {
    const versions: StubDoc[] = Array.from({ length: 13 }, (_, i) => ({
      id: String(i + 1),
      data: { version: i + 1 },
    }));
    const { db, root } = makeStubDb({
      synced_quizzes: [
        {
          id: 'g1',
          data: { participants: { uidA: { joinedAt: 1 } } },
          sub: { versions: versions },
        },
      ],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.versionOverflow).toBe(3);
    const remaining = root.synced_quizzes[0]
      .sub!.versions.map((d) => Number(d.id))
      .sort((a, b) => a - b);
    expect(remaining).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(remaining).toHaveLength(VERSION_HISTORY_LIMIT);
  });

  it('does nothing when version count is at or under the cap', async () => {
    const versions: StubDoc[] = Array.from({ length: 5 }, (_, i) => ({
      id: String(i + 1),
      data: { version: i + 1 },
    }));
    const { db, root } = makeStubDb({
      synced_quizzes: [
        {
          id: 'g1',
          data: { participants: { uidA: { joinedAt: 1 } } },
          sub: { versions },
        },
      ],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.versionOverflow).toBe(0);
    expect(root.synced_quizzes[0].sub!.versions).toHaveLength(5);
  });
});

describe('runGcPlcOrphans — version overflow is bounded per group (MAX_VERSIONS_SCAN_PER_GROUP)', () => {
  it('caps deletions at MAX_VERSIONS_SCAN_PER_GROUP and leaves the remainder for next run', async () => {
    const overflowBeyondCap = 50;
    const totalOverflow = MAX_VERSIONS_SCAN_PER_GROUP + overflowBeyondCap;
    const total = VERSION_HISTORY_LIMIT + totalOverflow;
    const versions: StubDoc[] = Array.from({ length: total }, (_, i) => ({
      id: String(i + 1),
      data: { version: i + 1 },
    }));
    const { db, root } = makeStubDb({
      synced_quizzes: [
        {
          id: 'g1',
          data: { participants: { uidA: { joinedAt: 1 } } },
          sub: { versions },
        },
      ],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.versionOverflow).toBe(MAX_VERSIONS_SCAN_PER_GROUP);
    const remaining = root.synced_quizzes[0].sub!.versions;
    expect(remaining).toHaveLength(VERSION_HISTORY_LIMIT + overflowBeyondCap);
    const newestIds = Array.from({ length: VERSION_HISTORY_LIMIT }, (_, i) =>
      String(total - i)
    );
    const remainingIds = new Set(remaining.map((d) => d.id));
    for (const id of newestIds) {
      expect(remainingIds.has(id)).toBe(true);
    }
  });

  it('warns when the per-group ceiling is hit', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const total = VERSION_HISTORY_LIMIT + MAX_VERSIONS_SCAN_PER_GROUP + 1;
    const versions: StubDoc[] = Array.from({ length: total }, (_, i) => ({
      id: String(i + 1),
      data: { version: i + 1 },
    }));
    const { db } = makeStubDb({
      synced_quizzes: [
        {
          id: 'g1',
          data: { participants: { uidA: { joinedAt: 1 } } },
          sub: { versions },
        },
      ],
    });

    await runGcPlcOrphans(db, NOW);

    expect(
      warnSpy.mock.calls.some((call) =>
        String(call[0]).includes('MAX_VERSIONS_SCAN_PER_GROUP')
      )
    ).toBe(true);
    warnSpy.mockRestore();
  });

  it('does not touch a group whose overflow is within the cap (unchanged behaviour)', async () => {
    const versions: StubDoc[] = Array.from({ length: 13 }, (_, i) => ({
      id: String(i + 1),
      data: { version: i + 1 },
    }));
    const { db, root } = makeStubDb({
      synced_quizzes: [
        {
          id: 'g1',
          data: { participants: { uidA: { joinedAt: 1 } } },
          sub: { versions },
        },
      ],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.versionOverflow).toBe(3);
    expect(root.synced_quizzes[0].sub!.versions).toHaveLength(
      VERSION_HISTORY_LIMIT
    );
  });

  it('pins the documented trade-off: a version doc missing the `version` field is left untouched (neither counted nor deleted)', async () => {
    const versions: StubDoc[] = [
      ...Array.from({ length: VERSION_HISTORY_LIMIT + 5 }, (_, i) => ({
        id: String(i + 1),
        data: { version: i + 1 },
      })),
      { id: 'malformed', data: {} },
    ];
    const { db, root } = makeStubDb({
      synced_quizzes: [
        {
          id: 'g1',
          data: { participants: { uidA: { joinedAt: 1 } } },
          sub: { versions },
        },
      ],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.versionOverflow).toBe(5);
    const remainingIds = root.synced_quizzes[0].sub!.versions.map((d) => d.id);
    expect(remainingIds).toContain('malformed');
  });
});

describe('runGcPlcOrphans — full sweep summary', () => {
  it('reports per-category counts and is idempotent on a clean DB', async () => {
    const { db } = makeStubDb({
      plcs: [{ id: 'plc-1', data: {}, sub: { presence: [], activity: [] } }],
      synced_quizzes: [
        { id: 'live', data: { participants: { uidA: { joinedAt: 1 } } } },
      ],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts).toEqual({
      emptyGroups: 0,
      activity: 0,
      presence: 0,
      tombstones: 0,
      versionOverflow: 0,
      orphanAggregates: 0,
      orphanRecordings: 0,
      staleHeaderMarkers: 0,
    });

    const second = await runGcPlcOrphans(db, NOW);
    expect(second).toEqual(counts);
  });
});

describe('runGcPlcOrphans — meeting recordings of deleted notes', () => {
  it('purges recordings whose note is gone or purged this run, and keeps the rest', async () => {
    const old = ts(NOW - TOMBSTONE_GRACE_MS - 1000);
    const { db } = makeStubDb({
      plcs: [
        {
          id: 'plc-1',
          data: {},
          sub: {
            notes: [
              { id: 'live', data: {} },
              { id: 'trashed', data: { deletedAt: ts(NOW - 1000) } },
              { id: 'expired', data: { deletedAt: old } },
            ],
            recordings: [
              { id: 'r-live', data: { noteId: 'live' } },
              { id: 'r-trashed', data: { noteId: 'trashed' } },
              { id: 'r-expired', data: { noteId: 'expired' } },
              { id: 'r-missing', data: { noteId: 'never-existed' } },
              { id: 'r-no-note', data: {} },
            ],
          },
        },
      ],
    });
    const purged: string[] = [];
    const counts = await runGcPlcOrphans(db, NOW, (ref) => {
      purged.push((ref as unknown as { __doc: { id: string } }).__doc.id);
      return Promise.resolve();
    });

    expect(purged.sort()).toEqual(['r-expired', 'r-missing']);
    expect(counts.orphanRecordings).toBe(2);
  });

  it('keeps a recording whose note was created after the notes scan', async () => {
    const notes = Object.assign([] as StubDoc[], { some: () => true });
    const { db } = makeStubDb({
      plcs: [
        {
          id: 'plc-1',
          data: {},
          sub: {
            notes,
            recordings: [{ id: 'r-new', data: { noteId: 'late-note' } }],
          },
        },
      ],
    });
    const purged: string[] = [];
    const counts = await runGcPlcOrphans(db, NOW, (ref) => {
      purged.push((ref as unknown as { __doc: { id: string } }).__doc.id);
      return Promise.resolve();
    });
    expect(purged).toEqual([]);
    expect(counts.orphanRecordings).toBe(0);
  });

  it('counts a failed purge as not purged and keeps sweeping', async () => {
    const { db } = makeStubDb({
      plcs: [
        {
          id: 'plc-1',
          data: {},
          sub: {
            notes: [],
            recordings: [
              { id: 'a', data: { noteId: 'gone-a' } },
              { id: 'b', data: { noteId: 'gone-b' } },
            ],
          },
        },
      ],
    });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    let calls = 0;
    const counts = await runGcPlcOrphans(db, NOW, () => {
      calls += 1;
      return calls === 1
        ? Promise.reject(new Error('storage down'))
        : Promise.resolve();
    });
    expect(calls).toBe(2);
    expect(counts.orphanRecordings).toBe(1);
    error.mockRestore();
  });
});

describe('runGcPlcOrphans — PLC pagination past the first page', () => {
  it('sweeps stale presence in a PLC beyond PLC_PAGE_SIZE, not just the first page', async () => {
    const total = PLC_PAGE_SIZE + 5;
    const plcs = Array.from({ length: total }, (_, i) => ({
      id: `plc-${String(i).padStart(6, '0')}`,
      data: {},
      sub: {
        presence: [
          { id: 'stale', data: { lastActiveAt: NOW - 10 * 60 * 1000 } },
        ],
      },
    }));
    const { db, root } = makeStubDb({ plcs });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.presence).toBe(total);
    for (const plc of root.plcs) {
      expect(plc.sub!.presence).toHaveLength(0);
    }
  });
});

describe('runGcPlcOrphans — synced-group pagination past the first page', () => {
  it('reaps empty groups beyond GROUP_PAGE_SIZE, not just the first page', async () => {
    const total = GROUP_PAGE_SIZE + 5;
    const synced_quizzes = Array.from({ length: total }, (_, i) => ({
      id: `grp-${String(i).padStart(6, '0')}`,
      data: { participants: {} },
    }));
    const { db, root } = makeStubDb({ synced_quizzes });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.emptyGroups).toBe(total);
    expect(root.synced_quizzes).toHaveLength(0);
  });

  it('trims version overflow for a group beyond GROUP_PAGE_SIZE, not just the first page', async () => {
    const versions = Array.from({ length: 13 }, (_, i) => ({
      id: String(i + 1),
      data: { version: i + 1 },
    }));
    const filler = Array.from({ length: GROUP_PAGE_SIZE + 5 }, (_, i) => ({
      id: `filler-${String(i).padStart(6, '0')}`,
      data: { participants: { uidA: { joinedAt: 1 } } },
    }));
    const target = {
      id: 'zzz-target',
      data: { participants: { uidA: { joinedAt: 1 } } },
      sub: { versions },
    };
    const { db, root } = makeStubDb({
      synced_quizzes: [...filler, target],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.versionOverflow).toBe(3);
    const targetDoc = root.synced_quizzes.find((d) => d.id === 'zzz-target')!;
    expect(targetDoc.sub!.versions).toHaveLength(VERSION_HISTORY_LIMIT);
  });
});

describe('runGcPlcOrphans — per-PLC category pagination past the first page', () => {
  it('sweeps stale activity beyond the first category page, not just the first 500 docs', async () => {
    const fresh = Array.from({ length: CATEGORY_PAGE_SIZE }, (_, i) => ({
      id: `fresh-${String(i).padStart(6, '0')}`,
      data: { createdAt: NOW - 1 * day },
    }));
    const stale = { id: 'zzz-stale', data: { createdAt: NOW - 120 * day } };
    const { db, root } = makeStubDb({
      plcs: [{ id: 'plc-1', data: {}, sub: { activity: [...fresh, stale] } }],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.activity).toBe(1);
    const remaining = root.plcs[0].sub!.activity.map((d) => d.id);
    expect(remaining).not.toContain('zzz-stale');
  });

  it('sweeps stale presence beyond the first category page, not just the first 500 docs', async () => {
    const fresh = Array.from({ length: CATEGORY_PAGE_SIZE }, (_, i) => ({
      id: `fresh-${String(i).padStart(6, '0')}`,
      data: { lastActiveAt: NOW - 60 * 1000 },
    }));
    const stale = {
      id: 'zzz-stale',
      data: { lastActiveAt: NOW - 10 * 60 * 1000 },
    };
    const { db, root } = makeStubDb({
      plcs: [{ id: 'plc-1', data: {}, sub: { presence: [...fresh, stale] } }],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.presence).toBe(1);
    const remaining = root.plcs[0].sub!.presence.map((d) => d.id);
    expect(remaining).not.toContain('zzz-stale');
  });

  it('hard-deletes an expired tombstone beyond the first category page, not just the first 500 docs', async () => {
    const fresh = Array.from({ length: CATEGORY_PAGE_SIZE }, (_, i) => ({
      id: `fresh-${String(i).padStart(6, '0')}`,
      data: { deletedAt: null },
    }));
    const expired = { id: 'zzz-stale', data: { deletedAt: NOW - 40 * day } };
    const { db, root } = makeStubDb({
      plcs: [{ id: 'plc-1', data: {}, sub: { notes: [...fresh, expired] } }],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.tombstones).toBe(1);
    const remaining = root.plcs[0].sub!.notes.map((d) => d.id);
    expect(remaining).not.toContain('zzz-stale');
  });
});

describe('gcPlcOrphans — scheduled wrapper', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('imports and exposes the onSchedule handler', async () => {
    const mod = await import('./gcPlcOrphans');
    expect(typeof mod.gcPlcOrphans).toBe('function');
  });
});

describe('runGcPlcOrphans — orphan aggregates (category f)', () => {
  it('drops aggregates whose assessment is tombstoned or missing, keeps live ones', async () => {
    const { db, root } = makeStubDb({
      plcs: [
        {
          id: 'plc-1',
          data: {},
          sub: {
            assessments: [
              { id: 'live', data: { deletedAt: null } },
              { id: 'trashed', data: { deletedAt: NOW - 5 * day } },
            ],
            aggregates: [
              { id: 'live', data: { assessmentId: 'live' } },
              { id: 'trashed', data: { assessmentId: 'trashed' } },
              { id: 'gone', data: { assessmentId: 'gone' } },
            ],
          },
        },
      ],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.orphanAggregates).toBe(2);
    expect(root.plcs[0].sub!.aggregates.map((d) => d.id)).toEqual(['live']);
    expect(root.plcs[0].sub!.assessments.map((d) => d.id).sort()).toEqual([
      'live',
      'trashed',
    ]);
  });
});

describe('runGcPlcOrphans — PLC header detach markers (AB-333)', () => {
  const marker = (plcId: string, coll: string, headerId: string) => ({
    id: `hdr:${plcId}:${coll}:${headerId}`,
    data: {
      plcId,
      plcContentId: headerId,
      headerCollection: coll,
      sharedBy: 'u1',
      detachedAt: 1,
    },
  });
  const plcWith = (coll: string, headers: StubDoc[]): StubDoc => ({
    id: 'plc-1',
    data: {},
    sub: { [coll]: headers },
  });

  it('keeps an empty group while a live header marker points at it', async () => {
    const { db, root } = makeStubDb({
      plcs: [plcWith('quizzes', [{ id: 'h1', data: {} }])],
      synced_quizzes: [
        {
          id: 'g1',
          data: { participants: {} },
          sub: { plcDetached: [marker('plc-1', 'quizzes', 'h1')] },
        },
      ],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.emptyGroups).toBe(0);
    expect(root.synced_quizzes.map((d) => d.id)).toEqual(['g1']);
    expect(root.synced_quizzes[0].sub!.plcDetached).toHaveLength(1);
  });

  it('reaps an empty group whose only marker points at a soft-deleted header', async () => {
    const { db, root } = makeStubDb({
      plcs: [
        plcWith('video_activities', [{ id: 'h1', data: { deletedAt: NOW } }]),
      ],
      synced_video_activities: [
        {
          id: 'g1',
          data: { participants: {} },
          sub: { plcDetached: [marker('plc-1', 'video_activities', 'h1')] },
        },
      ],
    });
    const counts = await runGcPlcOrphans(db, NOW);
    expect(counts.emptyGroups).toBe(1);
    expect(counts.staleHeaderMarkers).toBe(0);
    expect(root.synced_video_activities).toHaveLength(0);
    expect((root.plcs[0].sub!.video_activities ?? []).map((d) => d.id)).toEqual(
      ['h1']
    );
  });

  it('removes every hdr marker with a reaped group and leaves other docs alone', async () => {
    const { db, root } = makeStubDb({
      plcs: [
        plcWith('video_activities', [{ id: 'h1', data: { deletedAt: NOW } }]),
      ],
      synced_video_activities: [
        {
          id: 'g1',
          data: { participants: {} },
          sub: {
            plcDetached: [marker('plc-1', 'video_activities', 'h1')],
          },
        },
      ],
    });
    const group = root.synced_video_activities[0];
    await runGcPlcOrphans(db, NOW);
    expect(group.sub!.plcDetached).toHaveLength(0);
  });

  it('keeps the group and carries on when a marker read fails', async () => {
    const broken = {};
    Object.defineProperty(broken, 'plcId', {
      get: () => {
        throw new Error('read failed');
      },
    });
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { db, root } = makeStubDb({
      plcs: [
        {
          id: 'plc-1',
          data: {},
          sub: { presence: [{ id: 'old', data: { lastActiveAt: 0 } }] },
        },
      ],
      synced_quizzes: [
        {
          id: 'g1',
          data: { participants: {} },
          sub: { plcDetached: [{ id: 'hdr:bad', data: broken }] },
        },
        { id: 'g2', data: { participants: {} } },
      ],
    });
    const counts = await runGcPlcOrphans(db, NOW);
    expect(root.synced_quizzes.map((d) => d.id)).toEqual(['g1']);
    expect(counts.emptyGroups).toBe(1);
    expect(counts.presence).toBe(1);
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining('g1'));
    errSpy.mockRestore();
  });

  it('still reaps an empty group whose only marker points at a deleted header, and clears the marker', async () => {
    const { db, root } = makeStubDb({
      plcs: [plcWith('quizzes', [])],
      synced_quizzes: [
        {
          id: 'g1',
          data: { participants: {} },
          sub: { plcDetached: [marker('plc-1', 'quizzes', 'gone')] },
        },
      ],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.emptyGroups).toBe(1);
    expect(counts.staleHeaderMarkers).toBe(1);
    expect(root.synced_quizzes).toHaveLength(0);
  });

  it("reads live groups' markers a few at a time, not one by one (AB-359)", async () => {
    const groups = Array.from({ length: 20 }, (_, i) => ({
      id: `g${String(i).padStart(2, '0')}`,
      data: { participants: { u2: { joinedAt: 1 } } },
      sub: { plcDetached: [marker('plc-1', 'quizzes', 'gone')] },
    }));
    const { db, peakInFlight } = makeStubDb({
      plcs: [plcWith('quizzes', [])],
      synced_quizzes: groups,
      slowSub: 'plcDetached',
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.staleHeaderMarkers).toBe(20);
    expect(peakInFlight()).toBe(GROUP_SWEEP_CONCURRENCY);
  });

  it('removes the marker of a deleted header from a group that still has participants', async () => {
    const { db, root } = makeStubDb({
      plcs: [plcWith('quizzes', [{ id: 'h1', data: {} }])],
      synced_quizzes: [
        {
          id: 'g1',
          data: { participants: { u2: { joinedAt: 1 } } },
          sub: {
            plcDetached: [
              marker('plc-1', 'quizzes', 'h1'),
              marker('plc-1', 'quizzes', 'gone'),
              { id: 'u1', data: { plcId: 'plc-1', plcContentId: 'x' } },
            ],
          },
        },
      ],
    });

    const counts = await runGcPlcOrphans(db, NOW);

    expect(counts.staleHeaderMarkers).toBe(1);
    expect(root.synced_quizzes[0].sub!.plcDetached.map((d) => d.id)).toEqual([
      'hdr:plc-1:quizzes:h1',
      'u1',
    ]);
  });
});
