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
vi.mock('./functionsInit', () => ({}));
vi.mock('firebase-functions', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  HELD_KINDS,
  MAX_PER_TEACHER,
  MAX_SWEEP_FAILURES,
  isDocId,
  heldRunStep,
  runEndHeldRuns,
} from './endHeldRuns';
import { handleQuizClassChange } from './quizOwnTimesSession';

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

  it('forgets the hold on a run with no class rows', () => {
    expect(heldRunStep({ status: 'active', periodAccess: {} }, NOW)).toEqual({
      kind: 'clear',
    });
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
  const apply = (path: string, args: unknown[], creates = false) => {
    if (!creates && !docs.has(path)) throw new Error(`no doc ${path}`);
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
  type Eq = [string, unknown] | null;
  const query = (
    base: string,
    max: number,
    n = 1e9,
    after?: Snap,
    eq: Eq = null
  ) => ({
    where: (f: string, op: string, v: unknown) =>
      op === '=='
        ? query(base, max, n, after, [f, v])
        : query(base, v as number, n, after, eq),
    orderBy: () => query(base, max, n, after, eq),
    limit: (k: number) => query(base, max, k, after, eq),
    startAfter: (s: Snap) => query(base, max, n, s, eq),
    get: () => {
      const all = [...docs.keys()]
        .filter(
          (p) =>
            p.startsWith(`${base}/`) && !p.slice(base.length + 1).includes('/')
        )
        .filter((p) => (eq ? docs.get(p)?.[eq[0]] === eq[1] : until(p) <= max))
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
        set: (
          r: Ref,
          data: Doc,
          opts: { mergeFields: { segments: string[] }[] }
        ) => void;
      }) => Promise<T>
    ): Promise<T> => {
      const writes: Array<[string, unknown[], boolean?]> = [];
      const result = await fn({
        get: (r) => {
          if ('get' in r && !('path' in r))
            return (r as unknown as { get: () => Promise<Snap> }).get();
          if (r.path.includes('poison'))
            return Promise.reject(new Error('boom'));
          return Promise.resolve(snap(r.path));
        },
        update: (r, ...args) => {
          writes.push([r.path, args]);
        },
        set: (r, data, { mergeFields }) => {
          writes.push([
            r.path,
            mergeFields.flatMap((f) => [
              f,
              f.segments.reduce<unknown>((o, k) => (o as Doc)[k], data),
            ]),
            true,
          ]);
        },
      });
      for (const [p, a, creates] of writes) apply(p, a, creates);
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

describe('runEndHeldRuns: quiz', () => {
  const plcSetup = (ownerUid: string, memberUids: string[]) =>
    new Map<string, Doc>([
      ['quiz_sessions/s1', heldSession()],
      ['users/t1/quiz_assignments/a1', { status: 'active', plc: { id: 'p1' } }],
      ['plcs/p1', { memberUids }],
      ['plcs/p1/assignment_index/a1', { ownerUid, status: 'active' }],
    ]);
  const run = (docs: Map<string, Doc>) => runEndHeldRuns(fakeDb(docs) as never);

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

  it('records the time a reopened student already had when their pass goes', async () => {
    const from = PAST - 600_000;
    const docs = new Map<string, Doc>([
      [
        'quiz_sessions/s1',
        heldSession({
          reopenedFor: ['u1', 'u2'],
          studentAccess: { u1: PAST, u2: PAST },
          studentAccessFrom: { u1: from },
          studentLetIn: { u2: { at: from, until: PAST } },
        }),
      ],
      ['users/t1/quiz_assignments/a1', { status: 'active' }],
    ]);
    expect(await run(docs)).toMatchObject({ ended: 1, failed: 0 });
    const spans = [{ from, to: PAST }];
    const worked = { u1: spans, u2: spans };
    expect(docs.get('quiz_sessions/s1')).toMatchObject({
      studentAccess: {},
      studentWorked: worked,
    });
    expect(docs.get('quiz_sessions/s1/student_times/u1')).toEqual({
      studentAccess: {},
      studentAccessFrom: {},
      studentWorked: { u1: spans },
    });
  });

  it('ends a session that hides times without putting them on it', async () => {
    const from = PAST - 600_000;
    const docs = new Map<string, Doc>([
      [
        'quiz_sessions/s1',
        {
          status: 'active',
          teacherUid: 't1',
          assignmentId: 'a1',
          periodAccess: { c1: closed },
          studentTimesHidden: true,
          passHold: { until: PAST },
        },
      ],
      [
        'quiz_sessions/s1/student_times/u1',
        {
          reopenedFor: ['u1'],
          studentAccess: { u1: PAST },
          studentAccessFrom: { u1: from },
        },
      ],
      ['users/t1/quiz_assignments/a1', { status: 'active' }],
    ]);
    expect(await run(docs)).toMatchObject({ ended: 1, failed: 0 });
    const s = docs.get('quiz_sessions/s1');
    expect(s?.status).toBe('ended');
    for (const field of ['studentAccess', 'studentAccessFrom', 'studentWorked'])
      expect(s).not.toHaveProperty(field);
    expect(docs.get('quiz_sessions/s1/student_times/u1')).toEqual({
      studentAccess: {},
      studentAccessFrom: {},
      studentWorked: { u1: [{ from, to: PAST }] },
    });
  });

  it("waits for a pass that is only on the student's own doc once the session hides times", async () => {
    const until = Date.now() + 3_600_000;
    const docs = new Map<string, Doc>([
      ['quiz_sessions/s1', heldSession({ studentTimesHidden: true })],
      ['quiz_sessions/s1/student_times/u1', { studentAccess: { u1: until } }],
      ['users/t1/quiz_assignments/a1', { status: 'active' }],
    ]);
    expect(await run(docs)).toMatchObject({ ended: 0, waiting: 1 });
    expect(docs.get('quiz_sessions/s1')?.passHold).toEqual({ until });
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
      await runEndHeldRuns(fakeDb(docs) as never, Date.now(), -1)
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

describe('a class close that ends an Opens-only pass', () => {
  const SESSION = 'quiz_sessions/a1';
  const ROW = 'users/t1/quiz_assignments/a1';
  const closedAt = PAST;
  const from = PAST - 60_000;
  const until = from + 24 * 3_600_000;
  const setup = (more: Doc = {}, access: Doc = {}) => {
    const passHold = { until, students: { s1: { from: null, until } } };
    const session = heldSession({
      periodAccess: { c1: { state: 'closed', closedAt }, ...more },
      studentAccess: { s1: until, ...access },
      studentAccessFrom: { s1: from },
      studentOwnTimes: { s1: { openAt: from } },
      passHold,
    });
    const own = { s1: { openAt: from, classId: 'c1', from, until } };
    const docs = new Map<string, Doc>([
      [SESSION, session],
      [ROW, { status: 'active', passHold, ownTimesByStudentUid: own }],
    ]);
    const run = () =>
      handleQuizClassChange(
        fakeDb(docs) as never,
        'a1',
        { ...session, periodAccess: { c1: { state: 'waiting' } } },
        session
      );
    return { docs, run };
  };

  it('ends the run straight away when nobody else has time left', async () => {
    const { docs, run } = setup();
    await run();
    expect(docs.get(SESSION)).toMatchObject({
      status: 'ended',
      studentAccess: {},
    });
    expect(docs.get(SESSION)).not.toHaveProperty('passHold');
    expect(docs.get(ROW)?.status).toBe('inactive');
  });

  it('ends it on a retry after the pass was already trimmed', async () => {
    const { docs, run } = setup();
    await run();
    docs.set(SESSION, {
      ...docs.get(SESSION),
      status: 'active',
      passHold: { until: PAST, students: {} },
    });
    await run();
    expect(docs.get(SESSION)?.status).toBe('ended');
  });

  it('deletes a leftover hold on both documents when a class is open again', async () => {
    const { docs, run } = setup({ c1: { state: 'open' } });
    await run();
    for (const path of [SESSION, ROW]) {
      expect(docs.get(path)?.status).toBe('active');
      expect(docs.get(path)).not.toHaveProperty('passHold');
    }
  });

  it('leaves the run live for another class or another student', async () => {
    const otherClass = setup({ c2: { state: 'open' } });
    await otherClass.run();
    expect(otherClass.docs.get(SESSION)?.status).toBe('active');
    const later = Date.now() + 3_600_000;
    const otherStudent = setup({}, { s2: later });
    const held = { s2: { from: null, until: later } };
    const session = otherStudent.docs.get(SESSION) as Doc;
    const hold = session.passHold as { students: Doc };
    hold.students = { ...hold.students, ...held };
    await otherStudent.run();
    expect(otherStudent.docs.get(SESSION)).toMatchObject({
      status: 'active',
      passHold: { until: later, students: held },
    });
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

describe('runEndHeldRuns: every other kind', () => {
  const run = (docs: Map<string, Doc>) => runEndHeldRuns(fakeDb(docs) as never);
  const held = (extra: Doc = {}): Doc => {
    const s = heldSession();
    delete s.assignmentId;
    return { ...s, ...extra };
  };

  it('ends a held video run as its End does, with the PLC row', async () => {
    const docs = new Map<string, Doc>([
      ['video_activity_sessions/v1', held()],
      [
        'users/t1/video_activity_assignments/v1',
        { status: 'active', plc: { id: 'p1' }, passHold: { until: PAST } },
      ],
      ['plcs/p1', { memberUids: ['t1'] }],
      ['plcs/p1/assignment_index/v1', { ownerUid: 't1', status: 'active' }],
    ]);
    expect(await run(docs)).toMatchObject({ ended: 1, failed: 0 });
    const s = docs.get('video_activity_sessions/v1');
    expect(s).toMatchObject({ status: 'ended' });
    expect(typeof s?.endedAt).toBe('number');
    expect(s?.passHold).toBeUndefined();
    const a = docs.get('users/t1/video_activity_assignments/v1');
    expect(a).toMatchObject({ status: 'inactive' });
    expect(a?.passHold).toBeUndefined();
    expect(docs.get('plcs/p1/assignment_index/v1')?.status).toBe('inactive');
  });

  it('ends a Mini App run on the row the session names', async () => {
    const docs = new Map<string, Doc>([
      ['mini_app_sessions/m1', held({ assignmentId: 'row1' })],
      ['users/t1/miniapp_assignments/row1', { status: 'active' }],
    ]);
    expect(await run(docs)).toMatchObject({ ended: 1 });
    expect(docs.get('mini_app_sessions/m1')?.status).toBe('ended');
    expect(docs.get('users/t1/miniapp_assignments/row1')?.status).toBe(
      'inactive'
    );
  });

  it('finds a Mini App row by its session id when the session names none', async () => {
    const docs = new Map<string, Doc>([
      ['mini_app_sessions/m1', held()],
      [
        'users/t1/miniapp_assignments/row1',
        { status: 'active', sessionId: 'm1' },
      ],
      [
        'users/t1/miniapp_assignments/row2',
        { status: 'active', sessionId: 'other' },
      ],
    ]);
    await run(docs);
    expect(docs.get('users/t1/miniapp_assignments/row1')?.status).toBe(
      'inactive'
    );
    expect(docs.get('users/t1/miniapp_assignments/row2')?.status).toBe(
      'active'
    );
  });

  it('archives a Guided Learning run and keeps a later close for Reopen', async () => {
    const later = Date.now() + 3_600_000;
    const docs = new Map<string, Doc>([
      ['guided_learning_sessions/g1', held({ closeAt: later })],
      ['users/t1/guided_learning_assignments/g1', { status: 'active' }],
    ]);
    expect(await run(docs)).toMatchObject({ ended: 1 });
    const s = docs.get('guided_learning_sessions/g1');
    expect(s?.closeAt).toBeLessThanOrEqual(Date.now());
    expect(s?.status).toBe('active');
    const a = docs.get('users/t1/guided_learning_assignments/g1');
    expect(a).toMatchObject({ status: 'archived', closeAtBeforeEnd: later });
    expect(a?.closedAt).toBe(s?.closeAt);
    expect(a?.archivedAt).toBe(s?.closeAt);
  });

  it('keeps an earlier Guided Learning close mark', async () => {
    const docs = new Map<string, Doc>([
      ['guided_learning_sessions/g1', held()],
      [
        'users/t1/guided_learning_assignments/g1',
        { status: 'active', closedAt: 42 },
      ],
    ]);
    await run(docs);
    const a = docs.get('users/t1/guided_learning_assignments/g1');
    expect(a?.closedAt).toBe(42);
    expect(a?.closeAtBeforeEnd).toBeUndefined();
  });

  it('forgets the hold on a Guided Learning run whose close already passed', async () => {
    const docs = new Map<string, Doc>([
      ['guided_learning_sessions/g1', held({ closeAt: 10 })],
      ['users/t1/guided_learning_assignments/g1', { status: 'active' }],
    ]);
    expect(await run(docs)).toMatchObject({ cleared: 1, ended: 0 });
    expect(docs.get('guided_learning_sessions/g1')?.closeAt).toBe(10);
    expect(docs.get('users/t1/guided_learning_assignments/g1')?.status).toBe(
      'active'
    );
  });

  it('ends Flashcards and Writing runs on both docs', async () => {
    const docs = new Map<string, Doc>([
      ['flashcard_sessions/f1', held()],
      ['users/t1/flashcard_assignments/f1', { status: 'active' }],
      ['writing_assignment_sessions/w1', held()],
      ['users/t1/writing_assignment_records/w1', { status: 'active' }],
    ]);
    expect(await run(docs)).toMatchObject({ ended: 2 });
    for (const p of [
      'flashcard_sessions/f1',
      'users/t1/flashcard_assignments/f1',
      'writing_assignment_sessions/w1',
      'users/t1/writing_assignment_records/w1',
    ]) {
      expect(docs.get(p)).toMatchObject({ status: 'ended' });
      expect(typeof docs.get(p)?.endedAt).toBe('number');
      expect(docs.get(p)?.passHold).toBeUndefined();
    }
  });

  it('keeps waiting on a scheduled student and moves the hold on both docs', async () => {
    const until = Date.now() + 3_600_000;
    const docs = new Map<string, Doc>([
      [
        'writing_assignment_sessions/w1',
        held({ studentAccess: { s1: until } }),
      ],
      ['users/t1/writing_assignment_records/w1', { status: 'active' }],
    ]);
    expect(await run(docs)).toMatchObject({ waiting: 1, ended: 0 });
    const hold = { until, students: { s1: { from: null, until } } };
    expect(docs.get('writing_assignment_sessions/w1')?.passHold).toEqual(hold);
    expect(
      docs.get('users/t1/writing_assignment_records/w1')?.passHold
    ).toEqual(hold);
  });

  it("counts one teacher's sessions across every kind", async () => {
    const docs = new Map<string, Doc>();
    for (let i = 0; i < MAX_PER_TEACHER; i++)
      docs.set(
        `quiz_sessions/q${String(i).padStart(3, '0')}`,
        heldSession({ assignmentId: undefined })
      );
    docs.set('flashcard_sessions/f1', held());
    expect(await run(docs)).toMatchObject({ ended: MAX_PER_TEACHER });
    const left = [...docs.values()].filter((d) => d.status === 'active');
    expect(left).toHaveLength(1);
  });

  it('starts at a different kind each hour', async () => {
    const hour = 3_600_000;
    const base = Math.floor(Date.now() / hour / 6) * 6 * hour;
    const early = () => held({ passHold: { until: 1, students: {} } });
    const setup = () => {
      const docs = new Map<string, Doc>();
      for (let i = 0; i < MAX_PER_TEACHER; i++)
        docs.set(`quiz_sessions/q${String(i).padStart(3, '0')}`, early());
      docs.set('flashcard_sessions/f1', early());
      return docs;
    };
    const first = setup();
    await runEndHeldRuns(fakeDb(first) as never, base);
    expect(first.get('flashcard_sessions/f1')?.status).toBe('active');
    const later = setup();
    await runEndHeldRuns(fakeDb(later) as never, base + 4 * hour);
    expect(later.get('flashcard_sessions/f1')?.status).toBe('ended');
  });

  it('only sweeps the kinds asked for', async () => {
    const docs = new Map<string, Doc>([
      ['flashcard_sessions/f1', held()],
      ['quiz_sessions/s1', heldSession()],
    ]);
    await runEndHeldRuns(fakeDb(docs) as never, Date.now(), 120_000, ['quiz']);
    expect(docs.get('quiz_sessions/s1')?.status).toBe('ended');
    expect(docs.get('flashcard_sessions/f1')?.status).toBe('active');
  });
});

describe('HELD_KINDS', () => {
  it('a Guided Learning run is over once its close passed', () => {
    const over = HELD_KINDS.guidedLearning.over;
    expect(over({ closeAt: 5 }, 10)).toBe(true);
    expect(over({ closeAt: 50 }, 10)).toBe(false);
    expect(over({ status: 'ended' }, 10)).toBe(false);
  });

  it('heldRunStep clears a Guided Learning hold once closed', () => {
    expect(
      heldRunStep(
        { closeAt: 5, periodAccess: { c1: closed } },
        10,
        HELD_KINDS.guidedLearning.over
      )
    ).toEqual({ kind: 'clear' });
  });
});
