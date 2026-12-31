import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: {
    FieldValue: { delete: () => 'DELETE' },
    FieldPath: class {
      segments: string[];
      constructor(...segments: string[]) {
        this.segments = segments;
      }
    },
  },
}));
vi.mock('./functionsInit', () => ({}));
vi.mock('firebase-functions', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { runEndHeldRuns } from './endHeldRuns';
import { HANDOVER_LEAD_MS, savedOwnTimes } from './quizOwnTimes';
import { handleQuizClassChange } from './quizOwnTimesSession';
import {
  CHECK_RETRY_MS,
  OWN_TIME_CHECKS,
  runOwnTimeChecks,
} from './quizOwnTimesSettle';
import { studentAccess } from './studentAccess';

type Doc = Record<string, unknown>;
interface Ref {
  path: string;
  id: string;
  collection: (name: string) => unknown;
  update: (data: Doc) => Promise<void>;
}
interface Snap {
  id: string;
  ref: Ref;
  exists: boolean;
  data: () => Doc | undefined;
  get: (field: string) => unknown;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const NINE = new Date(2026, 8, 29, 9, 0).getTime();
const at = (h: number, m = 0) => NINE + (h - 9) * HOUR + m * MIN;
const SESSION = 'quiz_sessions/a1';
const ROW = 'users/t1/quiz_assignments/a1';
const CHECK = `${OWN_TIME_CHECKS}/a1`;

let docs: Map<string, Doc>;
let writes: number;
let failing: boolean;

const setField = (path: string, segments: string[], value: unknown) => {
  const root = structuredClone(docs.get(path) ?? {});
  let cur = root;
  for (const s of segments.slice(0, -1)) cur = (cur[s] ??= {}) as Doc;
  const leaf = segments[segments.length - 1];
  if (value === 'DELETE') delete cur[leaf];
  else cur[leaf] = value;
  docs.set(path, root);
};

const refTo = (path: string): Ref => ({
  path,
  id: path.split('/').pop() ?? '',
  collection: (name: string) => coll(`${path}/${name}`),
  update: (data: Doc) => {
    docs.set(path, { ...docs.get(path), ...data });
    return Promise.resolve();
  },
});

const snapOf = (path: string): Snap => ({
  id: path.split('/').pop() ?? '',
  ref: refTo(path),
  exists: docs.has(path),
  data: () => docs.get(path),
  get: (f: string) =>
    f.split('.').reduce<unknown>((o, k) => (o as Doc)?.[k], docs.get(path)),
});

const coll = (base: string) => {
  interface Query {
    where: (f: string, op: string, v: number) => Query;
    orderBy: () => Query;
    limit: () => Query;
    get: () => Promise<{ docs: Snap[]; size: number }>;
  }
  const query = (field: string, max: number): Query => ({
    where: (f, _op, v) => query(f, v),
    orderBy: () => query(field, max),
    limit: () => query(field, max),
    get: (): Promise<{ docs: Snap[]; size: number }> => {
      const found = [...docs.keys()]
        .filter((p) => p.startsWith(`${base}/`))
        .map(snapOf)
        .filter((s) => ((s.get(field) as number) ?? Infinity) <= max);
      return Promise.resolve({ docs: found, size: found.length });
    },
  });
  return { ...query('', 0), doc: (id: string) => refTo(`${base}/${id}`) };
};

const db = {
  collection: coll,
  runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
    if (failing) throw new Error('contention');
    const pending: Array<() => void> = [];
    const out = await fn({
      get: (r: Ref) => {
        if (pending.length > 0) throw new Error('read after write');
        return Promise.resolve(snapOf(r.path));
      },
      set: (
        r: Ref,
        data: Doc,
        opts?: { mergeFields: { segments: string[] }[] }
      ) =>
        pending.push(() => {
          if (!opts) docs.set(r.path, data);
          else
            for (const { segments } of opts.mergeFields)
              setField(
                r.path,
                segments,
                segments.reduce<unknown>((o, k) => (o as Doc)[k], data)
              );
        }),
      update: (r: Ref, ...args: unknown[]) =>
        pending.push(() => {
          if (args.length === 1)
            for (const [k, v] of Object.entries(args[0] as Doc))
              setField(r.path, [k], v);
          else
            for (let i = 0; i < args.length; i += 2)
              setField(
                r.path,
                (args[i] as { segments: string[] }).segments,
                args[i + 1]
              );
        }),
      delete: (r: Ref) => pending.push(() => docs.delete(r.path)),
    });
    writes += pending.length;
    for (const w of pending) w();
    return out;
  },
} as never;

const session = () => docs.get(SESSION) as Doc;
const passOf = () => ({
  from: (session().studentAccessFrom as Doc | undefined)?.u,
  until: (session().studentAccess as Doc | undefined)?.u,
});
const canWork = (now: number) =>
  studentAccess({ session: session(), uid: 'u', classKeys: ['c'], now })
    .canWork;

async function change(edit: () => void, now: number) {
  const before = structuredClone(session());
  edit();
  const after = structuredClone(session());
  const deliver = () =>
    handleQuizClassChange(db, 'a1', before, after, () => now);
  await deliver();
  return deliver;
}

const setPass = (until: number | null, from: number | null = null) => {
  setField(SESSION, ['studentAccess', 'u'], until ?? 'DELETE');
  setField(SESSION, ['studentAccessFrom', 'u'], from ?? 'DELETE');
};
const dropMark = () => setField(SESSION, ['studentOwnTimes', 'u'], 'DELETE');

async function save(override: Doc, now: number) {
  const out = savedOwnTimes({
    session: session(),
    stored: (docs.get(ROW)?.ownTimesByStudentUid ?? {}) as Doc,
    next: new Map([['u', override]]),
    classIdByUid: new Map([['u', 'c']]),
    runCloseAt: null,
    now,
  });
  await change(() => {
    const pass = out.passes.get('u');
    if (out.passes.has('u')) setPass(pass?.until ?? null, pass?.from ?? null);
    if (out.opens.has('u'))
      setField(SESSION, ['studentOwnTimes', 'u'], {
        openAt: out.opens.get('u'),
      });
    if (out.records.has('u'))
      setField(ROW, ['ownTimesByStudentUid', 'u'], out.records.get('u'));
    if (out.hold) setField(SESSION, ['passHold'], out.hold);
  }, now);
}

const closedRow = { state: 'closed', closedAt: at(8) };
const openRow = { state: 'open', openAt: null, closeAt: null };
const start = (row: Doc) => {
  docs = new Map([
    [
      SESSION,
      {
        status: 'active',
        teacherUid: 't1',
        assignmentId: 'a1',
        periodAccess: { c: row },
      },
    ],
    [ROW, { status: 'active' }],
  ]);
};

beforeEach(() => {
  writes = 0;
  failing = false;
  start(closedRow);
});

describe('own times after a Let in', () => {
  const own = { openAt: at(13), closeAt: at(14) };

  it('lets the student in at their own Opens once the Let in is over', async () => {
    await save(own, at(8, 30));
    await change(() => setPass(at(9, 50)), at(9));
    expect(canWork(at(9, 30))).toBe(true);
    await runOwnTimeChecks(db, at(9, 45));
    expect(passOf()).toEqual({ from: undefined, until: at(9, 50) });
    await runOwnTimeChecks(db, at(9, 50));
    expect(passOf()).toEqual({ from: at(13), until: at(14) });
    expect(canWork(at(9, 55))).toBe(false);
    expect(canWork(at(13))).toBe(true);
    expect(docs.has(CHECK)).toBe(false);
  });

  it('changes nothing when the check or the event is repeated', async () => {
    await save(own, at(8, 30));
    const deliver = await change(() => setPass(at(9, 50)), at(9));
    writes = 0;
    await deliver();
    expect(writes).toBe(0);
    await runOwnTimeChecks(db, at(9, 50));
    writes = 0;
    docs.set(CHECK, { dueAt: at(9, 50) });
    await runOwnTimeChecks(db, at(13, 30));
    expect(writes).toBe(1);
    expect(docs.has(CHECK)).toBe(false);
    expect(passOf()).toEqual({ from: at(13), until: at(14) });
    await deliver();
    expect(passOf()).toEqual({ from: at(13), until: at(14) });
  });

  it('waits for a Let in the teacher extended', async () => {
    await save(own, at(8, 30));
    await change(() => setPass(at(9, 50)), at(9));
    await change(() => setPass(at(11)), at(9, 40));
    await runOwnTimeChecks(db, at(9, 50));
    expect(passOf().until).toBe(at(11));
    await runOwnTimeChecks(db, at(11));
    expect(passOf()).toEqual({ from: at(13), until: at(14) });
  });

  it('hands over without a gap when the student own time has started', async () => {
    await save({ openAt: at(9, 30), closeAt: at(11) }, at(8, 30));
    await change(() => setPass(at(9, 50)), at(9));
    expect(docs.get(CHECK)?.dueAt).toBe(at(9, 50) - HANDOVER_LEAD_MS);
    await runOwnTimeChecks(db, at(9, 45));
    expect(passOf()).toEqual({ from: at(9, 30), until: at(11) });
    expect(canWork(at(9, 52))).toBe(true);
  });

  it('brings the own time back when the teacher clears the Let in', async () => {
    await save(own, at(8, 30));
    await change(() => setPass(at(9, 50)), at(9));
    const deliver = await change(() => setPass(null), at(9, 10));
    expect(passOf()).toEqual({ from: at(13), until: at(14) });
    expect(docs.has(CHECK)).toBe(false);
    await change(
      () => {
        setPass(null);
        dropMark();
      },
      at(9, 20)
    );
    await deliver();
    expect(passOf().until).toBeUndefined();
  });

  it('keeps the own time for a close that comes after a cleared Let in', async () => {
    start(openRow);
    await save({ openAt: at(13) }, at(8, 30));
    await change(() => setPass(at(9, 50)), at(9));
    await change(() => setPass(null), at(9, 10));
    expect(passOf().until).toBeUndefined();
    await change(
      () =>
        setField(SESSION, ['periodAccess', 'c'], {
          state: 'closed',
          closedAt: at(10),
        }),
      at(10)
    );
    expect(passOf()).toEqual({ from: at(13), until: at(13) + 24 * HOUR });
  });

  it('keeps a run waiting for the own time when the hourly sweep comes first', async () => {
    const now = Date.now();
    const later = { openAt: now + HOUR, closeAt: now + 2 * HOUR };
    await save(later, now - HOUR);
    await change(
      () => {
        setPass(now - MIN);
        setField(SESSION, ['passHold'], {
          until: now - MIN,
          students: { u: { from: null, until: now - MIN } },
        });
      },
      now - 30 * MIN
    );
    await runEndHeldRuns(db, now, 60_000, ['quiz']);
    expect(session().status).toBe('active');
    expect(passOf()).toEqual({ from: later.openAt, until: later.closeAt });
    expect(session().passHold).toEqual({
      until: later.closeAt,
      students: { u: { from: later.openAt, until: later.closeAt } },
    });
  });

  it('tries a failed check again later', async () => {
    await save(own, at(8, 30));
    await change(() => setPass(at(9, 50)), at(9));
    failing = true;
    expect(await runOwnTimeChecks(db, at(9, 50))).toEqual({
      checked: 0,
      failed: 1,
    });
    expect(docs.get(CHECK)?.dueAt).toBe(at(9, 50) + CHECK_RETRY_MS);
  });

  it('drops the check for a quiz that ended', async () => {
    await save(own, at(8, 30));
    await change(() => setPass(at(9, 50)), at(9));
    setField(SESSION, ['status'], 'ended');
    await runOwnTimeChecks(db, at(9, 50));
    expect(passOf().until).toBe(at(9, 50));
    expect(docs.has(CHECK)).toBe(false);
  });
});

describe('the teacher has the last word in the monitor', () => {
  const own = { openAt: at(13), closeAt: at(14) };
  const extraTime = { ...own, extraTime: 1.5 };

  it('does not write a removed time again when only extra time changes', async () => {
    await save(own, at(8, 30));
    await change(() => {
      setPass(null);
      dropMark();
    }, at(9));
    await save(extraTime, at(9, 5));
    expect(passOf()).toEqual({ from: undefined, until: undefined });
    expect(session().studentOwnTimes).toEqual({});
    await save({ ...own, openAt: at(13, 30) }, at(9, 10));
    expect(passOf()).toEqual({ from: at(13, 30), until: at(14) });
  });

  it('keeps a removed time away after a Let in', async () => {
    await save(own, at(8, 30));
    await change(() => {
      setPass(null);
      dropMark();
    }, at(9));
    await change(() => setPass(at(9, 50)), at(9, 10));
    expect(docs.has(CHECK)).toBe(false);
    await save(extraTime, at(10));
    expect(passOf().until).toBe(at(9, 50));
  });

  it('lets a later monitor time win, through its end and a Let in', async () => {
    await save(own, at(8, 30));
    await change(() => setPass(at(11), at(10)), at(9));
    expect(docs.has(CHECK)).toBe(false);
    await save(extraTime, at(12));
    expect(passOf()).toEqual({ from: at(10), until: at(11) });
    await change(() => setPass(at(12, 30)), at(12, 10));
    await runOwnTimeChecks(db, at(12, 30));
    await change(() => setPass(null), at(12, 40));
    expect(passOf().until).toBeUndefined();
    expect(canWork(at(13, 10))).toBe(false);
  });

  it('takes the own time back when a monitor time is undone', async () => {
    start(openRow);
    await save({ openAt: at(13) }, at(8, 30));
    await change(() => setPass(at(11), at(10)), at(9));
    await change(() => setPass(null), at(9, 1));
    await change(
      () => setField(SESSION, ['periodAccess', 'c'], closedRow),
      at(9, 5)
    );
    expect(passOf().from).toBe(at(13));
  });
});
