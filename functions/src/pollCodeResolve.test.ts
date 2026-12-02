import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    Timestamp: { fromMillis: (ms: number) => ({ ms }) },
    FieldValue: {
      increment: (n: number) => ({ __increment: n }),
      arrayUnion: (...v: unknown[]) => ({ __union: v }),
    },
  }),
}));
vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));
vi.mock('firebase-functions/v2/https', () => ({
  onCall: (_opts: unknown, handler: unknown) => handler,
  HttpsError: class extends Error {
    constructor(
      public code: string,
      message: string
    ) {
      super(message);
    }
  },
}));

vi.mock('firebase-functions/logger', () => ({ warn: vi.fn() }));
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';

import {
  claimPollCode,
  claimPollCodeV1,
  isPollStaffCaller,
  mintPollCode,
  mintPollCodeV1,
  normalizePollCodeInput,
  pollJoinId,
  refundSlot,
  resolvePollCode,
  takeLookupSlot,
  CALLER_WINDOW_MS,
  GLOBAL_WINDOW_MS,
  POLL_CODE_CALLER_MAX_MISSES,
  POLL_CODE_GLOBAL_MAX_MISSES,
  POLL_CODE_GLOBAL_SHARDS,
  POLL_CODE_SHARD_MAX_MISSES,
  POLL_CODE_SHARD_PROBES,
  POLL_CODE_MINT_MAX_PER_HOUR,
  POLL_CODE_OVERFLOW_PER_IP,
  POLL_CODE_OVERFLOW_GLOBAL_MAX,
  addressKey,
  PARKED_CODE_TTL_MS,
  RESERVATION_TTL_MS,
} from './pollCodeResolve';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

type Db = Parameters<typeof resolvePollCode>[0];
const NOW = 60 * 60 * 1000 * 10;
const CALLER_DOC = (uid: string, now = NOW) =>
  `poll_code_limits/uid__${uid}__${Math.floor(now / CALLER_WINDOW_MS)}`;
const SHARD_DOC = (shard: number, now = NOW) =>
  `poll_code_limits/global__${Math.floor(now / GLOBAL_WINDOW_MS)}__${shard}`;
const shardMisses = (stub: { get: (p: string) => StubData | undefined }) =>
  Array.from({ length: POLL_CODE_GLOBAL_SHARDS }, (_, i) =>
    Number(stub.get(SHARD_DOC(i))?.misses ?? 0)
  );
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
// A picker that returns each of `picks` in turn, then the last one forever.
const picks = (...order: number[]) => {
  let i = 0;
  return () => order[Math.min(i++, order.length - 1)];
};
// Every shard already at its cap, so the district-wide budget is spent.
const fullShards = (): Record<string, StubData> =>
  Object.fromEntries(
    Array.from({ length: POLL_CODE_GLOBAL_SHARDS }, (_, i) => [
      SHARD_DOC(i),
      { misses: POLL_CODE_SHARD_MAX_MISSES },
    ])
  );

const live: Record<string, StubData> = {
  'poll_codes/K3F9Q': { sessionId: 't1_K3F9Q', teacherUid: 't1' },
  'poll_sessions/t1_K3F9Q': { teacherUid: 't1', active: true },
};

const setup = (seed: Record<string, StubData> = live) => {
  const stub = makeStubFirestore(seed, { serialTransactions: true });
  const resolve = (
    uid: string,
    code: string,
    now = NOW,
    pickShard: () => number = () => 0
  ) =>
    resolvePollCode(stub.db as unknown as Db, uid, code, now, pickShard).then(
      (join) => join?.sessionId ?? null
    );
  return { stub, db: stub.db as unknown as Db, resolve };
};

const fillCaller = async (
  resolve: (uid: string, code: string) => Promise<string | null>,
  uid: string,
  n: number
) => {
  for (let i = 0; i < n; i += 1) await resolve(uid, `MISS${i}`);
};

describe('normalizePollCodeInput', () => {
  it('matches the client normalizer and rejects non-codes', () => {
    expect(normalizePollCodeInput(' k3f-9q ')).toBe('K3F9Q');
    expect(normalizePollCodeInput('')).toBe('');
    expect(normalizePollCodeInput(42)).toBe('');
    expect(normalizePollCodeInput('A'.repeat(17))).toBe('');
  });
});

describe('resolvePollCode', () => {
  it('resolves a live code and records the join', async () => {
    const { stub, resolve } = setup();
    expect(await resolve('anon1', 'K3F9Q')).toBe('t1_K3F9Q');
    expect(stub.get(`poll_joins/${pollJoinId('t1_K3F9Q', 'anon1')}`)).toEqual(
      expect.objectContaining({ sessionId: 't1_K3F9Q', uid: 'anon1' })
    );
  });

  it('gives each device one voter id per session that is not its uid, kept on a rejoin', async () => {
    const stub = makeStubFirestore(live);
    const db = stub.db as unknown as Db;
    const first = await resolvePollCode(db, 'anon1', 'K3F9Q', NOW);
    expect(first?.voterId).toMatch(/^[0-9a-f]{20}$/);
    expect(first?.voterId).not.toContain('anon1');
    const again = await resolvePollCode(db, 'anon1', 'K3F9Q', NOW + 1000);
    expect(again?.voterId).toBe(first?.voterId);
    const other = await resolvePollCode(db, 'anon2', 'K3F9Q', NOW);
    expect(other?.voterId).not.toBe(first?.voterId);
    expect(stub.get(`poll_joins/${pollJoinId('t1_K3F9Q', 'anon1')}`)).toEqual(
      expect.objectContaining({ voterId: first?.voterId, joinedAt: NOW + 1000 })
    );
  });

  it('keeps the voter id after the join expires, so a resumed poll does not count a device twice', async () => {
    const stub = makeStubFirestore(live);
    const db = stub.db as unknown as Db;
    const first = await resolvePollCode(db, 'anon1', 'K3F9Q', NOW);
    stub.store.delete(`poll_joins/${pollJoinId('t1_K3F9Q', 'anon1')}`);
    const later = await resolvePollCode(db, 'anon1', 'K3F9Q', NOW + 1e9);
    expect(later?.voterId).toBe(first?.voterId);
  });

  it('gives an older join without a voter id a new one', async () => {
    const stub = makeStubFirestore({
      ...live,
      [`poll_joins/${pollJoinId('t1_K3F9Q', 'anon1')}`]: {
        sessionId: 't1_K3F9Q',
        uid: 'anon1',
      },
    });
    const join = await resolvePollCode(
      stub.db as unknown as Db,
      'anon1',
      'K3F9Q',
      NOW
    );
    expect(join?.voterId).toMatch(/^[0-9a-f]{20}$/);
  });

  it('fails the call when the join cannot be recorded', async () => {
    const stub = makeStubFirestore(live);
    stub.hooks.beforeWrite = (_op, path) => {
      if (path.startsWith('poll_joins/')) throw new Error('down');
    };
    await expect(
      resolvePollCode(stub.db as unknown as Db, 'anon1', 'K3F9Q', NOW)
    ).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('records no join for a pointer whose session is gone', async () => {
    const { stub, resolve } = setup({
      'poll_codes/K3F9Q': live['poll_codes/K3F9Q'],
    });
    expect(await resolve('anon1', 'K3F9Q')).toBeNull();
    expect(stub.has(`poll_joins/${pollJoinId('t1_K3F9Q', 'anon1')}`)).toBe(
      false
    );
  });

  it('counts each distinct miss once, so a retry of the same code is free', async () => {
    const { stub, resolve } = setup();
    for (let i = 0; i < 3; i += 1) {
      expect(await resolve('anon1', 'AAAAA')).toBeNull();
    }
    expect(stub.get(CALLER_DOC('anon1'))?.codes).toEqual(['AAAAA']);
    expect(stub.get(SHARD_DOC(0))?.misses).toBe(1);
  });

  it('refuses a capped caller with resource-exhausted, even for a live code', async () => {
    const { resolve } = setup();
    await fillCaller(resolve, 'sweeper', POLL_CODE_CALLER_MAX_MISSES);
    await expect(resolve('sweeper', 'K3F9Q')).rejects.toMatchObject({
      code: 'resource-exhausted',
    });
    // A retry of a code it already missed is still answered.
    expect(await resolve('sweeper', 'MISS0')).toBeNull();
    expect(await resolve('anon2', 'K3F9Q')).toBe('t1_K3F9Q');
  });

  it('lets a capped caller resolve again in a later window', async () => {
    const { resolve } = setup();
    await fillCaller(resolve, 'sweeper', POLL_CODE_CALLER_MAX_MISSES);
    expect(await resolve('sweeper', 'K3F9Q', NOW + CALLER_WINDOW_MS)).toBe(
      't1_K3F9Q'
    );
  });

  it('at the global cap, refuses every fresh uid with no free allowance, live code or not', async () => {
    const { stub, resolve } = setup({ ...live, ...fullShards() });
    for (const shard of [0, 4, POLL_CODE_GLOBAL_SHARDS - 1]) {
      await expect(
        resolve(`fresh${shard}`, 'K3F9Q', NOW, () => shard)
      ).rejects.toMatchObject({ code: 'resource-exhausted' });
      await expect(
        resolve(`fresh${shard}`, 'YYYYY', NOW, () => shard)
      ).rejects.toMatchObject({ code: 'resource-exhausted' });
    }
    expect(stub.has(`poll_joins/${pollJoinId('t1_K3F9Q', 'fresh0')}`)).toBe(
      false
    );
    expect(logger.warn).toHaveBeenCalled();
  });

  it('answers a code the caller already missed at the global cap, and resets in the next window', async () => {
    const { resolve } = setup({
      ...live,
      ...fullShards(),
      [CALLER_DOC('missing')]: { codes: ['ZZZZZ'] },
    });
    expect(await resolve('missing', 'ZZZZZ')).toBeNull();
    await expect(resolve('anon2', 'K3F9Q')).rejects.toMatchObject({
      code: 'resource-exhausted',
    });
    expect(await resolve('anon2', 'K3F9Q', NOW + GLOBAL_WINDOW_MS)).toBe(
      't1_K3F9Q'
    );
  });

  it('lets a device that already joined rejoin at the global cap, but nobody else', async () => {
    const { stub, resolve } = setup({
      ...live,
      ...fullShards(),
      [`poll_joins/${pollJoinId('t1_K3F9Q', 'member')}`]: {
        sessionId: 't1_K3F9Q',
        uid: 'member',
        code: 'K3F9Q',
      },
    });
    expect(await resolve('member', 'K3F9Q')).toBe('t1_K3F9Q');
    expect(stub.get(`poll_joins/${pollJoinId('t1_K3F9Q', 'member')}`)).toEqual(
      expect.objectContaining({ joinedAt: NOW })
    );
    await expect(resolve('outsider', 'K3F9Q')).rejects.toMatchObject({
      code: 'resource-exhausted',
    });
    // A wrong code gets no answer from the rejoin path.
    await expect(resolve('member', 'YYYYY')).rejects.toMatchObject({
      code: 'resource-exhausted',
    });
  });

  it("at the global cap, gives a clean caller one lookup on its address's overflow budget", async () => {
    const { stub } = setup({ ...live, ...fullShards() });
    const db = stub.db as unknown as Db;
    const at = (uid: string, code: string, ip = '10.0.0.1') =>
      resolvePollCode(db, uid, code, NOW, () => 0, ip).then(
        (j) => j?.sessionId ?? null
      );
    expect(await at('kid', 'K3F9Q')).toBe('t1_K3F9Q');
    // A clean caller's miss spends its one overflow lookup.
    expect(await at('guesser', 'YYYYY')).toBeNull();
    await expect(at('guesser', 'K3F9Q')).rejects.toMatchObject({
      code: 'resource-exhausted',
    });
    // Each address gets a bounded number of overflow misses, however many uids it uses.
    for (let i = 0; i < POLL_CODE_OVERFLOW_PER_IP; i += 1) {
      await at(`sweep${i}`, `MISS${i}`, '10.9.9.9');
    }
    await expect(at('sweep-next', 'K3F9Q', '10.9.9.9')).rejects.toMatchObject({
      code: 'resource-exhausted',
    });
    // Another address is unaffected, and a hit gives its overflow slot back.
    expect(await at('kid2', 'K3F9Q', '10.0.0.2')).toBe('t1_K3F9Q');
  });

  it('keys an IPv6 caller on its /64 and caps overflow district-wide', async () => {
    expect(addressKey('2001:db8:1:2:aaaa::1')).toBe('2001:db8:1:2');
    expect(addressKey('2001:db8:1:2:ffff:ffff:ffff:ffff')).toBe('2001:db8:1:2');
    expect(addressKey('2001:db8::5')).toBe('2001:db8:0:0');
    expect(addressKey('10.1.2.3')).toBe('10.1.2.3');
    const { stub } = setup({
      ...live,
      ...fullShards(),
      [`poll_code_limits/overflow__${Math.floor(NOW / GLOBAL_WINDOW_MS)}`]: {
        misses: POLL_CODE_OVERFLOW_GLOBAL_MAX,
      },
    });
    await expect(
      resolvePollCode(
        stub.db as unknown as Db,
        'kid',
        'K3F9Q',
        NOW,
        () => 0,
        '10.0.0.1'
      )
    ).rejects.toMatchObject({ code: 'resource-exhausted' });
  });

  it("decides a capped rejoin from the caller's own joins, with the same reads for a live or missing code", async () => {
    const { stub, resolve } = setup({ ...live, ...fullShards() });
    const before = stub.reads.length;
    await expect(resolve('outsider', 'K3F9Q')).rejects.toMatchObject({
      code: 'resource-exhausted',
    });
    const liveReads = stub.reads.slice(before);
    const mid = stub.reads.length;
    await expect(resolve('outsider', 'YYYYY')).rejects.toMatchObject({
      code: 'resource-exhausted',
    });
    const missReads = stub.reads.slice(mid);
    expect(liveReads.some((r) => r.startsWith('poll_codes/'))).toBe(false);
    expect(liveReads.some((r) => r.startsWith('poll_sessions/'))).toBe(false);
    expect(liveReads.length).toBe(missReads.length);
  });

  it('lets a capped caller who already joined rejoin', async () => {
    const { resolve } = setup({
      ...live,
      [`poll_joins/${pollJoinId('t1_K3F9Q', 'member')}`]: {
        sessionId: 't1_K3F9Q',
        uid: 'member',
        code: 'K3F9Q',
      },
    });
    await fillCaller(resolve, 'member', POLL_CODE_CALLER_MAX_MISSES);
    expect(await resolve('member', 'K3F9Q')).toBe('t1_K3F9Q');
  });

  it('never lets concurrent fresh uids exceed the global cap', async () => {
    const { stub, resolve } = setup();
    const n = POLL_CODE_GLOBAL_MAX_MISSES + 100;
    const results = await Promise.allSettled(
      Array.from({ length: n }, (_, i) =>
        resolve(`bot${i}`, `M${i}`, NOW, () => i)
      )
    );
    const answered = results.filter((r) => r.status === 'fulfilled');
    const refused = results.filter((r) => r.status === 'rejected');
    expect(answered).toHaveLength(POLL_CODE_GLOBAL_MAX_MISSES);
    expect(refused).toHaveLength(100);
    expect(sum(shardMisses(stub))).toBe(POLL_CODE_GLOBAL_MAX_MISSES);
  });

  it('keeps the shards from summing past the district cap', () => {
    expect(
      POLL_CODE_GLOBAL_SHARDS * POLL_CODE_SHARD_MAX_MISSES
    ).toBeLessThanOrEqual(POLL_CODE_GLOBAL_MAX_MISSES);
    expect(POLL_CODE_SHARD_PROBES).toBeLessThanOrEqual(POLL_CODE_GLOBAL_SHARDS);
  });

  it('moves to another shard when the chosen one is full', async () => {
    const { stub, resolve } = setup({
      ...live,
      [SHARD_DOC(7)]: { misses: POLL_CODE_SHARD_MAX_MISSES },
    });
    expect(await resolve('anon1', 'AAAAA', NOW, picks(7, 8))).toBeNull();
    expect(stub.get(SHARD_DOC(7))?.misses).toBe(POLL_CODE_SHARD_MAX_MISSES);
    expect(stub.get(SHARD_DOC(8))?.misses).toBe(1);
    expect(stub.get(CALLER_DOC('anon1'))?.codes).toEqual(['AAAAA']);
  });

  it('never probes the same shard twice, even if the picker repeats itself', async () => {
    const { stub, resolve } = setup({
      ...live,
      [SHARD_DOC(5)]: { misses: POLL_CODE_SHARD_MAX_MISSES },
    });
    expect(await resolve('anon1', 'AAAAA', NOW, () => 5)).toBeNull();
    expect(stub.get(SHARD_DOC(6))?.misses).toBe(1);
  });

  it('refuses only once every probed shard is full', async () => {
    const full = Object.fromEntries(
      Array.from({ length: POLL_CODE_SHARD_PROBES }, (_, i) => [
        SHARD_DOC(i),
        { misses: POLL_CODE_SHARD_MAX_MISSES },
      ])
    );
    const order = Array.from({ length: POLL_CODE_SHARD_PROBES }, (_, i) => i);
    const { stub, resolve } = setup({ ...live, ...full });
    await expect(
      resolve('anon1', 'K3F9Q', NOW, picks(...order))
    ).rejects.toMatchObject({ code: 'resource-exhausted' });
    expect(stub.has(CALLER_DOC('anon1'))).toBe(false);
    expect(stub.has(`poll_joins/${pollJoinId('t1_K3F9Q', 'anon1')}`)).toBe(
      false
    );
    // One more probe's worth of room on the last shard is enough to get through.
    stub.store.set(SHARD_DOC(order.length - 1), { misses: 0 });
    expect(await resolve('anon1', 'AAAAA', NOW, picks(...order))).toBeNull();
    expect(stub.get(SHARD_DOC(order.length - 1))?.misses).toBe(1);
  });

  it('stops probing after the probe budget while other shards still have room', async () => {
    const { stub, resolve } = setup(live);
    const order = Array.from({ length: POLL_CODE_SHARD_PROBES }, (_, i) => i);
    for (const i of order) {
      stub.store.set(SHARD_DOC(i), { misses: POLL_CODE_SHARD_MAX_MISSES });
    }
    stub.store.set(SHARD_DOC(POLL_CODE_SHARD_PROBES), { misses: 0 });
    await expect(
      resolve('anon1', 'AAAAA', NOW, picks(...order, POLL_CODE_SHARD_PROBES))
    ).rejects.toMatchObject({ code: 'resource-exhausted' });
    expect(stub.get(SHARD_DOC(POLL_CODE_SHARD_PROBES))?.misses).toBe(0);
  });

  it('never lets random shard picks exceed the global cap either', async () => {
    const { stub, resolve } = setup();
    const results = await Promise.allSettled(
      Array.from({ length: 500 }, (_, i) =>
        resolve(`bot${i}`, `M${i}`, NOW, () =>
          Math.floor(Math.random() * POLL_CODE_GLOBAL_SHARDS)
        )
      )
    );
    const answered = results.filter((r) => r.status === 'fulfilled').length;
    expect(answered).toBeLessThanOrEqual(POLL_CODE_GLOBAL_MAX_MISSES);
    for (const misses of shardMisses(stub)) {
      expect(misses).toBeLessThanOrEqual(POLL_CODE_SHARD_MAX_MISSES);
    }
    expect(sum(shardMisses(stub))).toBeLessThanOrEqual(
      POLL_CODE_GLOBAL_MAX_MISSES
    );
  });

  it('lets a whole school of 500 devices join at once, with the default shard picker', async () => {
    const { stub } = setup();
    const results = await Promise.allSettled(
      Array.from({ length: 500 }, (_, i) =>
        resolvePollCode(stub.db as unknown as Db, `kid${i}`, 'K3F9Q', NOW)
      )
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(500);
    expect(sum(shardMisses(stub))).toBe(0);
    expect(stub.has(`poll_joins/${pollJoinId('t1_K3F9Q', 'kid499')}`)).toBe(
      true
    );
  });

  it('lets classes of 30 join at once while the district is two thirds through its miss budget', async () => {
    const seeded = Object.fromEntries(
      Array.from({ length: POLL_CODE_GLOBAL_SHARDS }, (_, i) => [
        SHARD_DOC(i),
        { misses: POLL_CODE_SHARD_MAX_MISSES - 1 },
      ])
    );
    const { stub } = setup({ ...live, ...seeded });
    // A seeded generator keeps the shard picks, and so the test, repeatable.
    let seed = 12345;
    const pick = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor(seed / 65536) % POLL_CODE_GLOBAL_SHARDS;
    };
    for (let wave = 0; wave < 5; wave += 1) {
      const results = await Promise.allSettled(
        Array.from({ length: 30 }, (_, i) =>
          resolvePollCode(
            stub.db as unknown as Db,
            `kid${wave}_${i}`,
            'K3F9Q',
            NOW,
            pick
          )
        )
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(30);
    }
    expect(
      shardMisses(stub).every((m) => m === POLL_CODE_SHARD_MAX_MISSES - 1)
    ).toBe(true);
  });

  it('still answers a hit when the refund cannot be written', async () => {
    const { stub, resolve } = setup();
    let limitWrites = 0;
    stub.hooks.beforeWrite = (_op, path) => {
      // The first two limit writes are the reservation; the refund is the third.
      if (path.startsWith('poll_code_limits/') && (limitWrites += 1) > 2) {
        throw new Error('contended');
      }
    };
    expect(await resolve('anon1', 'K3F9Q')).toBe('t1_K3F9Q');
    expect(stub.has(`poll_joins/${pollJoinId('t1_K3F9Q', 'anon1')}`)).toBe(
      true
    );
    expect(logger.warn).toHaveBeenCalledWith(
      '[pollCode] slot refund failed',
      expect.any(Error)
    );
  });

  it('keeps resolving valid codes while a sweep is under way', async () => {
    const { resolve } = setup();
    for (let i = 0; i < (POLL_CODE_GLOBAL_MAX_MISSES * 2) / 3; i += 1) {
      await resolve(`bot${i}`, `M${i}`, NOW, () => i);
    }
    expect(await resolve('student', 'K3F9Q', NOW, () => 9)).toBe('t1_K3F9Q');
  });

  it('gives the global reservation back on a hit, so joining never spends the district budget', async () => {
    const { stub, resolve } = setup();
    for (let i = 0; i < 40; i += 1) {
      expect(await resolve(`s${i}`, 'K3F9Q')).toBe('t1_K3F9Q');
    }
    expect(stub.get(SHARD_DOC(0))?.misses).toBe(0);
  });

  it('returns the shard reservation even after a twin request already cleared the caller code', async () => {
    const { stub, db } = setup();
    const slot = await takeLookupSlot(db, 'twice', 'K3F9Q', NOW, () => 0);
    expect(stub.get(SHARD_DOC(0))?.misses).toBe(1);
    await slot.callerRef.set({ codes: [] }, { merge: true });
    await refundSlot(db, slot, 'K3F9Q');
    expect(stub.get(SHARD_DOC(0))?.misses).toBe(0);
  });

  it('gives a parallel burst from one caller at most the cap (security #8)', async () => {
    const { resolve } = setup();
    const n = POLL_CODE_CALLER_MAX_MISSES + 5;
    const results = await Promise.allSettled(
      Array.from({ length: n }, (_, i) => resolve('burst', `P${i}`))
    );
    const answered = results.filter((r) => r.status === 'fulfilled');
    expect(answered).toHaveLength(POLL_CODE_CALLER_MAX_MISSES);
  });

  it('gives back the slot on a hit, so joining never uses up the budget', async () => {
    const { stub, resolve } = setup();
    expect(await resolve('anon1', 'K3F9Q')).toBe('t1_K3F9Q');
    expect(stub.get(CALLER_DOC('anon1'))?.codes).toEqual([]);
  });

  it('gives back a slot when a code that missed later hits', async () => {
    const { stub, resolve } = setup({});
    expect(await resolve('anon1', 'K3F9Q')).toBeNull();
    stub.store.set('poll_codes/K3F9Q', live['poll_codes/K3F9Q']);
    stub.store.set('poll_sessions/t1_K3F9Q', live['poll_sessions/t1_K3F9Q']);
    expect(await resolve('anon1', 'K3F9Q')).toBe('t1_K3F9Q');
    expect(stub.get(CALLER_DOC('anon1'))?.codes).toEqual([]);
  });

  it('fails closed when the budget cannot be reserved', async () => {
    const stub = makeStubFirestore(live);
    stub.hooks.beforeWrite = (_op, path) => {
      if (path.startsWith('poll_code_limits/')) throw new Error('down');
    };
    await expect(
      resolvePollCode(stub.db as unknown as Db, 'a', 'K3F9Q', NOW)
    ).rejects.toThrow('down');
    expect(stub.has(`poll_joins/${pollJoinId('t1_K3F9Q', 'a')}`)).toBe(false);
  });

  it('reserves the caller slot and one global miss together before the lookup', async () => {
    const stub = makeStubFirestore(live);
    await resolvePollCode(stub.db as unknown as Db, 'a', 'AAAAA', NOW, () => 3);
    expect(stub.get(SHARD_DOC(3))?.misses).toBe(1);
    expect(stub.get(CALLER_DOC('a'))?.codes).toEqual(['AAAAA']);
  });

  it('ignores an empty code', async () => {
    const { stub, resolve } = setup();
    expect(await resolve('anon1', '')).toBeNull();
    expect(stub.writes).toHaveLength(0);
  });
});

describe('mintPollCode', () => {
  it('reserves a free code with the pointer fields pollCodePointer writes', async () => {
    const { stub, db } = setup({
      'poll_codes/AAAAA': { sessionId: 'x_AAAAA' },
    });
    const picks = [0, 0, 0, 0, 0, 1, 1, 1, 1, 1];
    expect(await mintPollCode(db, 't1', NOW, () => picks.shift() ?? 0)).toBe(
      'CCCCC'
    );
    expect(stub.get('poll_codes/CCCCC')).toEqual({
      sessionId: 't1_CCCCC',
      teacherUid: 't1',
      updatedAt: NOW,
      reservedAt: NOW,
      shareId: '',
    });
    expect(stub.get('poll_codes/AAAAA')).toEqual({ sessionId: 'x_AAAAA' });
  });

  it('never hands the same code to two mints', async () => {
    const { db } = setup({});
    const first = await mintPollCode(db, 't1', NOW, () => 0);
    expect(first).toBe('AAAAA');
    await expect(mintPollCode(db, 't2', NOW, () => 0)).rejects.toThrow(
      'Could not generate a unique poll join code.'
    );
  });

  it('reclaims only a stale reservation whose session never appeared', async () => {
    const old = NOW - RESERVATION_TTL_MS - 1;
    const { db } = setup({
      'poll_codes/AAAAA': { sessionId: 'x_AAAAA', reservedAt: NOW - 1000 },
      'poll_codes/CCCCC': { sessionId: 'x_CCCCC', updatedAt: old },
      'poll_sessions/x_CCCCC': { teacherUid: 'x' },
      'poll_codes/DDDDD': { sessionId: 'x_DDDDD', reservedAt: old },
    });
    const picks = [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2];
    expect(await mintPollCode(db, 't1', NOW, () => picks.shift() ?? 0)).toBe(
      'DDDDD'
    );
  });

  it('reclaims a parked code only after its long hold (review of #9)', async () => {
    const { db } = setup({
      'poll_codes/AAAAA': { teacherUid: 'x', updatedAt: NOW - 1000 },
      'poll_codes/CCCCC': {
        teacherUid: 'x',
        updatedAt: NOW - PARKED_CODE_TTL_MS - 1,
      },
    });
    const picks = [0, 0, 0, 0, 0, 1, 1, 1, 1, 1];
    expect(await mintPollCode(db, 't1', NOW, () => picks.shift() ?? 0)).toBe(
      'CCCCC'
    );
  });

  it('refuses past the per-teacher mint cap', async () => {
    const { db } = setup({
      [`poll_code_limits/mint__t1__${Math.floor(NOW / CALLER_WINDOW_MS)}`]: {
        count: POLL_CODE_MINT_MAX_PER_HOUR,
      },
    });
    await expect(mintPollCode(db, 't1', NOW, () => 0)).rejects.toMatchObject({
      code: 'resource-exhausted',
    });
    expect(await mintPollCode(db, 't2', NOW, () => 0)).toBe('AAAAA');
  });

  it('makes a code resolve as soon as it is minted and its session written', async () => {
    const { stub, db, resolve } = setup({});
    const code = await mintPollCode(db, 't1', NOW, () => 2);
    stub.store.set(`poll_sessions/t1_${code}`, { teacherUid: 't1' });
    expect(await resolve('anon1', code)).toBe(`t1_${code}`);
  });
});

describe('mintPollCode binding', () => {
  it('binds the code to the shared board it was made on', async () => {
    const { stub, db } = setup({});
    const code = await mintPollCode(db, 't1', NOW, () => 0, 'sb1');
    expect(stub.get(`poll_codes/${code}`)?.shareId).toBe('sb1');
  });
});

describe('mintPollCodeV1', () => {
  const call = mintPollCodeV1 as unknown as (req: unknown) => Promise<{
    code: string;
  }>;
  const tokenFor = (email: string) => ({
    email,
    email_verified: true,
    firebase: { sign_in_provider: 'google.com' },
  });
  const mintAs = (email: string, seed: Record<string, StubData> = {}) => {
    const { db } = setup(seed);
    vi.mocked(admin.firestore).mockReturnValue(db);
    return call({ auth: { uid: 'u1', token: tokenFor(email) } });
  };

  it.each([
    ['no member doc', {}],
    [
      'a student member doc',
      {
        'organizations/orono/members/704522@orono.k12.mn.us': {
          roleId: 'student',
        },
      },
    ],
    [
      'an inactive member doc',
      {
        'organizations/orono/members/704522@orono.k12.mn.us': {
          roleId: 'teacher',
          status: 'inactive',
        },
      },
    ],
  ])('refuses a verified district account with %s', async (_, seed) => {
    await expect(mintAs('704522@orono.k12.mn.us', seed)).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('mints for an Orono staff member, whatever their address domain', async () => {
    const { code } = await mintAs('partner@example.org', {
      'organizations/orono/members/partner@example.org': {
        roleId: 'teacher',
        status: 'active',
      },
    });
    expect(code).toMatch(/^[A-Z0-9]{5}$/);
  });

  it('mints for an admin with no member doc', async () => {
    const { code } = await mintAs('boss@example.org', {
      'admins/boss@example.org': {},
    });
    expect(code).toMatch(/^[A-Z0-9]{5}$/);
  });

  it('SECURITY: refuses a deactivated admin', async () => {
    await expect(
      mintAs('boss@example.org', {
        'admins/boss@example.org': {},
        'organizations/orono/members/boss@example.org': {
          roleId: 'super_admin',
          status: 'deactivated',
        },
      })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    const { db } = setup({ 'admins/boss@example.org': {} });
    vi.mocked(admin.firestore).mockReturnValue(db);
    await expect(
      call({
        auth: {
          uid: 'u1',
          token: { ...tokenFor('boss@example.org'), deactivated: true },
        },
      })
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });
});

describe('claimPollCode', () => {
  const pollWidget = (joinCode: string) => ({
    type: 'poll',
    config: { joinCode },
  });
  const board = (over: StubData = {}): StubData => ({
    originalAuthor: 'tA',
    intendedMode: 'synced',
    participants: { tB: { role: 'collaborator', joinedAt: 1 } },
    widgets: [pollWidget('K3F9Q')],
    ...over,
  });
  // The holder's own board, linked to the share and showing the code.
  const holderBoard = (over: StubData = {}): StubData => ({
    linkedShareId: 'sb1',
    linkedShareRole: 'owner',
    widgets: [pollWidget('K3F9Q')],
    ...over,
  });
  const seed = (share: StubData, extra: Record<string, StubData> = {}) =>
    makeStubFirestore({
      'poll_codes/K3F9Q': {
        sessionId: 'tA_K3F9Q',
        teacherUid: 'tA',
        shareId: 'sb1',
      },
      'shared_boards/sb1': share,
      'users/tA/dashboards/dA': holderBoard(),
      ...extra,
    });
  const claim = (
    stub: ReturnType<typeof makeStubFirestore>,
    uid: string,
    shareId = 'sb1'
  ) => claimPollCode(stub.db as unknown as Db, uid, 'K3F9Q', shareId);

  it('adds a Synced collaborator whose board shows the code', async () => {
    const stub = seed(board());
    expect(await claim(stub, 'tB')).toBe(true);
    expect(stub.get('poll_codes/K3F9Q')?.memberUids).toEqual(['tA', 'tB']);
  });

  it('adds the host when the code belongs to a collaborator whose own board links the share', async () => {
    const stub = seed(board(), {
      'poll_codes/K3F9Q': {
        sessionId: 'tB_K3F9Q',
        teacherUid: 'tB',
        shareId: 'sb1',
      },
      'users/tB/dashboards/d1': holderBoard({
        linkedShareRole: 'collaborator',
      }),
    });
    expect(await claim(stub, 'tA')).toBe(true);
    expect(stub.get('poll_codes/K3F9Q')?.memberUids).toEqual(['tB', 'tA']);
  });

  it("refuses a share that lists the holder without the holder's own board joining it", async () => {
    const forged = board({
      originalAuthor: 'tX',
      participants: { tA: { role: 'collaborator', joinedAt: 1 } },
    });
    await expect(claim(seed(forged), 'tX')).rejects.toMatchObject({
      code: 'permission-denied',
    });
    const asViewer = seed(forged, {
      'users/tA/dashboards/dA': holderBoard({ linkedShareRole: 'viewer' }),
    });
    await expect(claim(asViewer, 'tX')).rejects.toMatchObject({
      code: 'permission-denied',
    });
    const staleOwner = seed(forged, {
      'users/tA/dashboards/dA': holderBoard(),
    });
    await expect(claim(staleOwner, 'tX')).rejects.toMatchObject({
      code: 'permission-denied',
    });
    const ended = seed(forged, {
      'users/tA/dashboards/dA': holderBoard({
        linkedShareRole: 'collaborator',
        linkedShareEnded: true,
      }),
    });
    await expect(claim(ended, 'tX')).rejects.toMatchObject({
      code: 'permission-denied',
    });
    const otherShare = seed(forged, {
      'users/tA/dashboards/dA': holderBoard({
        linkedShareId: 'sb2',
        linkedShareRole: 'collaborator',
      }),
    });
    await expect(claim(otherShare, 'tX')).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('is a no-op for the holder, and refuses a missing code like any other (security #9)', async () => {
    expect(await claim(seed(board()), 'tA')).toBe(true);
    const empty = makeStubFirestore({ 'shared_boards/sb1': board() });
    const missing = await claim(empty, 'tB').catch((e: Error) => e);
    const held = await claim(seed(board()), 'tX').catch((e: Error) => e);
    expect(missing).toMatchObject({ code: 'permission-denied' });
    expect((missing as Error).message).toBe((held as Error).message);
    expect(empty.has('poll_codes/K3F9Q')).toBe(false);
    expect(
      Array.from(empty.store.keys()).some((k) => k.includes('uid__tB__'))
    ).toBe(true);
  });

  it('refuses a teacher who is not on the board, or only views it', async () => {
    await expect(claim(seed(board()), 'tX')).rejects.toMatchObject({
      code: 'permission-denied',
    });
    const viewer = board({
      participants: { tB: { role: 'viewer', joinedAt: 1 } },
    });
    await expect(claim(seed(viewer), 'tB')).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it("refuses a board of the caller's own that the holder never joined", async () => {
    const own = board({ originalAuthor: 'tX', participants: {} });
    await expect(claim(seed(own), 'tX')).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it("refuses a code the claimant planted on a share the holder's own board does not show", async () => {
    const planted = seed(board(), {
      'users/tA/dashboards/dA': holderBoard({
        widgets: [pollWidget('ZZZZZ')],
      }),
    });
    await expect(claim(planted, 'tB')).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(planted.get('poll_codes/K3F9Q')?.memberUids).toBeUndefined();
    // The same holds through a Synced collection the claimant hosts.
    const viaCollection = seed(
      board({
        originalAuthor: 'tB',
        participants: {},
        linkedCollectionId: 'lc1',
      }),
      {
        'users/tA/dashboards/dA': holderBoard({
          linkedShareRole: 'collaborator',
          widgets: [],
        }),
        'linked_collections/lc1': {
          hostUid: 'tB',
          mode: 'synced',
          participants: { tA: { role: 'collaborator', joinedAt: 1 } },
          boards: [{ shareId: 'sb1', name: 'B', order: 0 }],
        },
      }
    );
    await expect(claim(viaCollection, 'tB')).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('refuses a board that does not show the code', async () => {
    const other = board({ widgets: [pollWidget('ZZZZZ')] });
    await expect(claim(seed(other), 'tB')).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('refuses a missing, copy or substitute share', async () => {
    const missing = makeStubFirestore({
      'poll_codes/K3F9Q': { sessionId: 'tA_K3F9Q', teacherUid: 'tA' },
    });
    await expect(claim(missing, 'tB')).rejects.toMatchObject({
      code: 'permission-denied',
    });
    for (const intendedMode of ['copy', 'substitute']) {
      await expect(
        claim(seed(board({ intendedMode })), 'tB')
      ).rejects.toMatchObject({ code: 'permission-denied' });
    }
  });

  it('counts linked collection members only when the collection lists the board', async () => {
    const share = board({
      originalAuthor: 'tX',
      participants: {},
      linkedCollectionId: 'lc1',
    });
    const link = (over: StubData = {}): StubData => ({
      hostUid: 'tA',
      mode: 'synced',
      participants: {},
      boards: [{ shareId: 'sb1', name: 'B', order: 0 }],
      ...over,
    });
    expect(
      await claim(seed(share, { 'linked_collections/lc1': link() }), 'tX')
    ).toBe(true);
    await expect(
      claim(
        seed(share, { 'linked_collections/lc1': link({ boards: [] }) }),
        'tX'
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
    const viewOnly = link({
      hostUid: 'tX',
      mode: 'view-only',
      participants: { tA: { role: 'collaborator', joinedAt: 1 } },
    });
    await expect(
      claim(seed(share, { 'linked_collections/lc1': viewOnly }), 'tX')
    ).rejects.toMatchObject({ code: 'permission-denied' });
    const synced = link({
      hostUid: 'tX',
      participants: { tA: { role: 'collaborator', joinedAt: 1 } },
    });
    expect(
      await claim(seed(share, { 'linked_collections/lc1': synced }), 'tX')
    ).toBe(true);
    await expect(
      claim(
        seed(share, { 'linked_collections/lc1': link({ ended: true }) }),
        'tX'
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('shares the global miss budget: a refused claim counts, a won one is given back, and the cap refuses', async () => {
    const stub = seed(board());
    await claimPollCode(
      stub.db as unknown as Db,
      'tB',
      'K3F9Q',
      'sb1',
      NOW,
      () => 2
    );
    expect(stub.get(SHARD_DOC(2))?.misses ?? 0).toBe(0);
    await expect(
      claimPollCode(
        stub.db as unknown as Db,
        'tX',
        'K3F9Q',
        'sb1',
        NOW,
        () => 2
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(stub.get(SHARD_DOC(2))?.misses).toBe(1);
    const full = seed(board(), fullShards());
    await expect(
      claimPollCode(full.db as unknown as Db, 'tB', 'K3F9Q', 'sb1', NOW)
    ).rejects.toMatchObject({ code: 'resource-exhausted' });
  });

  it('refuses a colleague when the code was made on another board or none', async () => {
    for (const shareId of ['', 'sb2']) {
      const other = seed(board(), {
        'poll_codes/K3F9Q': {
          sessionId: 'tA_K3F9Q',
          teacherUid: 'tA',
          shareId,
        },
      });
      await expect(claim(other, 'tB')).rejects.toMatchObject({
        code: 'permission-denied',
      });
      expect(other.get('poll_codes/K3F9Q')?.memberUids).toBeUndefined();
    }
  });

  it('never binds an older unbound code, so colleagues stay refused', async () => {
    const legacy = seed(board(), {
      'poll_codes/K3F9Q': { sessionId: 'tA_K3F9Q', teacherUid: 'tA' },
    });
    expect(await claim(legacy, 'tA')).toBe(true);
    expect(legacy.get('poll_codes/K3F9Q')?.shareId).toBeUndefined();
    await expect(claim(legacy, 'tB')).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('rejects a malformed board id', async () => {
    await expect(claim(seed(board()), 'tB', 'a/b')).rejects.toMatchObject({
      code: 'invalid-argument',
    });
  });
});

describe('claimPollCodeV1', () => {
  it('answers false for a refused claim instead of throwing', async () => {
    const { db } = setup({
      'organizations/orono/members/t@orono.k12.mn.us': {
        roleId: 'teacher',
        status: 'active',
      },
      'poll_codes/K3F9Q': { sessionId: 'tA_K3F9Q', teacherUid: 'tA' },
    });
    vi.mocked(admin.firestore).mockReturnValue(db);
    const call = claimPollCodeV1 as unknown as (
      req: unknown
    ) => Promise<{ claimed: boolean }>;
    expect(
      await call({
        auth: {
          uid: 'tB',
          token: {
            email: 't@orono.k12.mn.us',
            email_verified: true,
            firebase: { sign_in_provider: 'google.com' },
          },
        },
        data: { code: 'K3F9Q', shareId: 'sb1' },
      })
    ).toEqual({ claimed: false });
  });
});

describe('isPollStaffCaller', () => {
  const token = {
    email: 'A@orono.k12.mn.us',
    email_verified: true,
    firebase: { sign_in_provider: 'google.com' },
  };
  const makeDb = (member: Record<string, unknown> | null, isAdmin: boolean) => {
    const memberGets = vi.fn();
    const snap = () =>
      Promise.resolve({
        exists: member !== null,
        data: () => member ?? undefined,
        get: (k: string) => member?.[k],
      });
    const countRead = (path: string) => {
      if (path.startsWith('organizations/orono/members')) memberGets();
    };
    const db = {
      doc: vi.fn((path: string) => ({
        get: () => {
          countRead(path);
          return snap();
        },
      })),
      collection: vi.fn((path: string) => ({
        doc: () => ({
          get: () => {
            if (path === 'admins') return Promise.resolve({ exists: isAdmin });
            countRead(path);
            return snap();
          },
        }),
      })),
    };
    return {
      db: db as unknown as Parameters<typeof isPollStaffCaller>[0],
      memberGets,
    };
  };

  it('reads the member doc once for an admin without a staff doc', async () => {
    const { db, memberGets } = makeDb(null, true);
    expect(await isPollStaffCaller(db, token)).toBe(true);
    expect(memberGets).toHaveBeenCalledTimes(1);
  });

  it('refuses an admin whose member doc is revoked', async () => {
    const { db } = makeDb({ status: 'deactivated', roleId: 'teacher' }, true);
    expect(await isPollStaffCaller(db, token)).toBe(false);
  });

  it('refuses an admin carrying the deactivation claim', async () => {
    const { db } = makeDb(null, true);
    expect(await isPollStaffCaller(db, { ...token, deactivated: true })).toBe(
      false
    );
  });

  it('refuses a non-admin without a staff doc, and accepts an active staff doc', async () => {
    expect(await isPollStaffCaller(makeDb(null, false).db, token)).toBe(false);
    expect(
      await isPollStaffCaller(makeDb({ roleId: 'teacher' }, false).db, token)
    ).toBe(true);
  });
});
