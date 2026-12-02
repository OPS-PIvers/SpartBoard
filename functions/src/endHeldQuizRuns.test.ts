import { describe, expect, it, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => {
  class FieldPath {
    segments: string[];
    constructor(...segments: string[]) {
      if (segments.some((x) => !x)) throw new Error('empty segment');
      this.segments = segments;
    }
  }
  return {
    apps: [{ name: '[DEFAULT]' }],
    initializeApp: vi.fn(),
    firestore: { FieldValue: { delete: () => 'DELETE' }, FieldPath },
  };
});
vi.mock('firebase-functions', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  MAX_PER_TEACHER,
  MAX_SWEEP_FAILURES,
  isDocId,
  heldRunStep,
  runEndHeldQuizRuns,
} from './endHeldQuizRuns';

const NOW = 1_000_000;
const closed = { state: 'closed', closedAt: 5 };

describe('heldRunStep', () => {
  it('ends a fully closed run once every pass has run out', () => {
    expect(
      heldRunStep(
        {
          status: 'active',
          periodAccess: { c1: closed, c2: { state: 'open', closeAt: NOW - 1 } },
          studentAccess: { s1: NOW - 1 },
        },
        NOW
      )
    ).toEqual({ kind: 'end' });
  });

  it('keeps waiting while a scheduled student still has time', () => {
    expect(
      heldRunStep(
        {
          status: 'active',
          periodAccess: { c1: closed },
          studentAccess: { s1: NOW + 500, s2: NOW - 1 },
          studentAccessFrom: { s1: NOW + 100 },
        },
        NOW
      )
    ).toEqual({
      kind: 'wait',
      hold: {
        until: NOW + 500,
        students: { s1: { from: NOW + 100, until: NOW + 500 } },
      },
    });
  });

  it('forgets the hold when the teacher opened a class again', () => {
    expect(
      heldRunStep(
        {
          status: 'active',
          periodAccess: { c1: closed, c2: { state: 'open' } },
          studentAccess: {},
        },
        NOW
      )
    ).toEqual({ kind: 'clear' });
  });

  it('forgets the hold on a run that already ended', () => {
    expect(
      heldRunStep({ status: 'ended', periodAccess: { c1: closed } }, NOW)
    ).toEqual({ kind: 'clear' });
  });

  it('a paused class is not closed', () => {
    expect(
      heldRunStep(
        { status: 'active', periodAccess: { c1: { state: 'paused' } } },
        NOW
      )
    ).toEqual({ kind: 'clear' });
  });
});

type Doc = Record<string, unknown>;

/** In-memory Firestore covering what the sweep calls; paths under `poison` fail inside a transaction. */
function fakeDb(docs: Map<string, Doc>) {
  const versions = new Map<string, number>();
  const bump = (path: string) =>
    versions.set(path, (versions.get(path) ?? 0) + 1);
  const setPath = (path: string, segs: string[], value: unknown) => {
    if (segs.some((x) => !x))
      throw new Error(`bad field path ${segs.join('.')}`);
    const root: Doc = { ...(docs.get(path) ?? {}) };
    let cur = root;
    for (const seg of segs.slice(0, -1)) {
      const next = cur[seg];
      cur[seg] = typeof next === 'object' && next !== null ? { ...next } : {};
      cur = cur[seg] as Doc;
    }
    const leaf = segs[segs.length - 1];
    if (value === 'DELETE') delete cur[leaf];
    else cur[leaf] = value;
    docs.set(path, root);
  };
  const apply = (path: string, args: unknown[]) => {
    if (!docs.has(path)) throw new Error(`no doc ${path}`);
    const pairs: Array<[string[], unknown]> = [];
    if (
      typeof args[0] === 'object' &&
      args[0] !== null &&
      !('segments' in args[0])
    )
      for (const [k, v] of Object.entries(args[0] as Doc))
        pairs.push([k.split('.'), v]);
    else
      for (let i = 0; i < args.length; i += 2) {
        const f = args[i];
        pairs.push([
          typeof f === 'string'
            ? f.split('.')
            : (f as { segments: string[] }).segments,
          args[i + 1],
        ]);
      }
    const seen = new Set<string>();
    for (const [segs] of pairs) {
      const k = JSON.stringify(segs);
      if (seen.has(k)) throw new Error('field specified twice');
      seen.add(k);
    }
    for (const [segs, v] of pairs) setPath(path, segs, v);
    bump(path);
  };
  const ref = (path: string) => ({
    path,
    id: path.split('/').pop() ?? '',
    collection: (name: string) => coll(`${path}/${name}`),
    update: (data: Doc, pre?: { lastUpdateTime?: number }) => {
      if (
        pre?.lastUpdateTime !== undefined &&
        pre.lastUpdateTime !== versions.get(path)
      )
        return Promise.reject(new Error('precondition'));
      apply(path, [data]);
      return Promise.resolve();
    },
  });
  type Ref = ReturnType<typeof ref>;
  const snap = (path: string) => ({
    id: path.split('/').pop() ?? '',
    ref: ref(path),
    exists: docs.has(path),
    data: () => docs.get(path),
    get: (f: string) =>
      f
        .split('.')
        .reduce<unknown>(
          (o, k) =>
            typeof o === 'object' && o !== null ? (o as Doc)[k] : undefined,
          docs.get(path)
        ),
    updateTime: versions.get(path),
  });
  type Snap = ReturnType<typeof snap>;
  const until = (p: string) =>
    ((docs.get(p)?.passHold as Doc | undefined)?.until as number | undefined) ??
    Infinity;
  const query = (base: string, max: number, n = 1e9, after?: Snap) => ({
    where: (_f: string, _op: string, v: number) => query(base, v, n, after),
    orderBy: () => query(base, max, n, after),
    limit: (k: number) => query(base, max, k, after),
    startAfter: (s: Snap) => query(base, max, n, s),
    get: () => {
      const all = [...docs.keys()]
        .filter(
          (p) =>
            p.startsWith(`${base}/`) && !p.slice(base.length + 1).includes('/')
        )
        .filter((p) => until(p) <= max)
        .sort((a, b) => until(a) - until(b) || a.localeCompare(b));
      const from = after ? all.findIndex((p) => p === after.ref.path) + 1 : 0;
      const page = all.slice(from, from + n).map(snap);
      return Promise.resolve({ docs: page, size: page.length });
    },
  });
  const coll = (base: string) => ({
    ...query(base, Infinity),
    doc: (id: string) => {
      if (!id || id.includes('/')) throw new Error(`bad doc id ${id}`);
      return ref(`${base}/${id}`);
    },
  });
  return {
    collection: (name: string) => coll(name),
    runTransaction: async <T>(
      fn: (tx: {
        get: (r: Ref) => Promise<Snap>;
        update: (r: Ref, ...args: unknown[]) => void;
      }) => Promise<T>
    ): Promise<T> => {
      const writes: Array<[string, unknown[]]> = [];
      const result = await fn({
        get: (r) => {
          if (r.path.includes('poison'))
            return Promise.reject(new Error('boom'));
          return Promise.resolve(snap(r.path));
        },
        update: (r, ...args) => {
          writes.push([r.path, args]);
        },
      });
      for (const [p, a] of writes) apply(p, a);
      return result;
    },
  };
}

const PAST = Date.now() - 60_000;
const heldSession = (extra: Doc = {}): Doc => ({
  status: 'active',
  teacherUid: 't1',
  assignmentId: 'a1',
  periodAccess: { c1: closed },
  studentAccess: {},
  passHold: { until: PAST, students: {} },
  ...extra,
});

describe('runEndHeldQuizRuns', () => {
  const plcSetup = (ownerUid: string, memberUids: string[]) =>
    new Map<string, Doc>([
      ['quiz_sessions/s1', heldSession()],
      ['users/t1/quiz_assignments/a1', { status: 'active', plc: { id: 'p1' } }],
      ['plcs/p1', { memberUids }],
      ['plcs/p1/assignment_index/a1', { ownerUid, status: 'active' }],
    ]);
  const run = (docs: Map<string, Doc>) =>
    runEndHeldQuizRuns(fakeDb(docs) as never);

  it("ends the teacher's own run and moves their PLC row to Completed", async () => {
    const docs = plcSetup('t1', ['t1', 't2']);
    expect(await run(docs)).toMatchObject({ ended: 1, failed: 0 });
    expect(docs.get('quiz_sessions/s1')?.status).toBe('ended');
    expect(docs.get('users/t1/quiz_assignments/a1')?.status).toBe('inactive');
    expect(docs.get('plcs/p1/assignment_index/a1')?.status).toBe('inactive');
  });

  it('leaves a PLC row owned by another teacher alone', async () => {
    const docs = plcSetup('t2', ['t1', 't2']);
    expect(await run(docs)).toMatchObject({ ended: 1 });
    expect(docs.get('quiz_sessions/s1')?.status).toBe('ended');
    expect(docs.get('users/t1/quiz_assignments/a1')?.status).toBe('inactive');
    expect(docs.get('plcs/p1/assignment_index/a1')?.status).toBe('active');
  });

  it('leaves the PLC row alone once the teacher left the PLC', async () => {
    const docs = plcSetup('t1', ['t2']);
    await run(docs);
    expect(docs.get('plcs/p1/assignment_index/a1')?.status).toBe('active');
  });

  it('still ends a run whose ids and reopened uids are malformed', async () => {
    const docs = new Map<string, Doc>([
      [
        'quiz_sessions/s1',
        heldSession({
          assignmentId: 'a/b',
          reopenedFor: ['x.y', '', 'x.y', '__x__'],
          studentAccess: { 'x.y': 1, x: { y: 2 }, __x__: 3 },
          studentAccessFrom: { 'x.y': 1 },
        }),
      ],
    ]);
    expect(await run(docs)).toMatchObject({ ended: 1, failed: 0 });
    const s = docs.get('quiz_sessions/s1');
    expect(s?.status).toBe('ended');
    expect(s?.passHold).toBeUndefined();
    expect(s?.studentAccess).toEqual({ x: { y: 2 } });
    expect(s?.studentAccessFrom).toEqual({});
  });

  it('skips a bad PLC id and still ends the run', async () => {
    const docs = new Map<string, Doc>([
      ['quiz_sessions/s1', heldSession()],
      [
        'users/t1/quiz_assignments/a1',
        { status: 'active', plc: { id: 'a/b/c' } },
      ],
    ]);
    expect(await run(docs)).toMatchObject({ ended: 1, failed: 0 });
    expect(docs.get('users/t1/quiz_assignments/a1')?.status).toBe('inactive');
  });

  it('pages past more than a full window of failing sessions', async () => {
    const docs = new Map<string, Doc>();
    for (let i = 0; i < 250; i++)
      docs.set(
        `quiz_sessions/poison${String(i).padStart(3, '0')}`,
        heldSession({
          teacherUid: `p${i}`,
          passHold: { until: i + 1, students: {} },
        })
      );
    docs.set('quiz_sessions/s1', heldSession());
    const r = await run(docs);
    expect(r).toMatchObject({ ended: 1, failed: 250 });
    expect(docs.get('quiz_sessions/s1')?.status).toBe('ended');
  });

  it("drops a hold that keeps failing so it can't keep its place", async () => {
    const docs = new Map<string, Doc>([
      ['quiz_sessions/poison', heldSession()],
    ]);
    for (let i = 1; i < MAX_SWEEP_FAILURES; i++) {
      await run(docs);
      expect(
        (docs.get('quiz_sessions/poison')?.passHold as Doc).sweepFailures
      ).toBe(i);
    }
    await run(docs);
    expect(docs.get('quiz_sessions/poison')?.passHold).toBeUndefined();
  });

  it("handles at most a capped number of one teacher's sessions per run", async () => {
    const docs = new Map<string, Doc>();
    for (let i = 0; i < MAX_PER_TEACHER + 5; i++)
      docs.set(
        `quiz_sessions/t1s${String(i).padStart(3, '0')}`,
        heldSession({ passHold: { until: i + 1, students: {} } })
      );
    docs.set('quiz_sessions/other', heldSession({ teacherUid: 't2' }));
    expect(await run(docs)).toMatchObject({ ended: MAX_PER_TEACHER + 1 });
    expect(docs.get('quiz_sessions/other')?.status).toBe('ended');
    expect(await run(docs)).toMatchObject({ ended: 5 });
  });

  it('stops starting sessions once its time budget is spent', async () => {
    const docs = new Map<string, Doc>([['quiz_sessions/s1', heldSession()]]);
    expect(
      await runEndHeldQuizRuns(fakeDb(docs) as never, Date.now(), -1)
    ).toMatchObject({ ended: 0 });
    expect(docs.get('quiz_sessions/s1')?.status).toBe('active');
  });

  it('skips reopened uids too long for a field path', async () => {
    const long = 'u'.repeat(1501);
    const docs = new Map<string, Doc>([
      [
        'quiz_sessions/s1',
        heldSession({ reopenedFor: [long, 'ok'], studentAccess: { ok: 1 } }),
      ],
    ]);
    expect(await run(docs)).toMatchObject({ ended: 1, failed: 0 });
    expect(docs.get('quiz_sessions/s1')?.studentAccess).toEqual({});
  });
});

describe('isDocId', () => {
  it('measures the 1500 limit in UTF-8 bytes', () => {
    expect(isDocId('a'.repeat(1500))).toBe(true);
    expect(isDocId('é'.repeat(751))).toBe(false);
    expect(isDocId('é'.repeat(750))).toBe(true);
  });

  it('rejects multi-segment, empty and reserved ids', () => {
    for (const bad of ['', 'a/b', '.', '..', '__x__', 5, null])
      expect(isDocId(bad)).toBe(false);
  });
});
