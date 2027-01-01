import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: {
    FieldValue: { delete: () => 'DELETE' },
    Timestamp: {
      fromMillis: (ms: number) => ({
        toMillis: () => ms,
        toDate: () => new Date(ms),
      }),
    },
    FieldPath: class {
      static documentId = () => '__name__';
      segments: string[];
      constructor(...segments: string[]) {
        this.segments = segments;
      }
    },
  },
}));
vi.mock('./functionsInit', () => ({}));
vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_o: unknown, h: unknown) => h,
}));
vi.mock('firebase-functions', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { runEndHeldRuns } from './endHeldRuns';
import { runFinalizeIdleQuizAttempts } from './finalizeIdleQuizAttempts';
import { HANDOVER_LEAD_MS } from './quizOwnTimes';
import { handleQuizClassChange } from './quizOwnTimesSession';
import {
  CHECK_GIVE_UP_MS,
  OWN_TIME_CHECKS,
  runOwnTimeChecks,
} from './quizOwnTimesSettle';
import { quizAttemptDeadline } from './quizTurnIn';
import { studentAccess } from './shared/studentAccess';
import {
  writeQuizStudentPasses,
  type StudentOverride,
} from './studentAssignmentTargets';
import { markerId, runTurnIns, TURN_INS } from './turnInQueue';

type Doc = Record<string, unknown>;
interface Ref {
  path: string;
  id: string;
  collection: (name: string) => unknown;
  get: () => Promise<Snap>;
  update: (data: Doc) => Promise<void>;
  delete: () => Promise<void>;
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
  get: () => Promise.resolve(snapOf(path)),
  update: (data: Doc) => {
    for (const [k, v] of Object.entries(data)) setField(path, [k], v);
    return Promise.resolve();
  },
  delete: () => {
    docs.delete(path);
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

type Filter = (d: Doc) => boolean;
const fieldOf = (d: Doc, path: string) =>
  path.split('.').reduce<unknown>((o, k) => (o as Doc | undefined)?.[k], d);
const coll = (base: string) => {
  interface Query {
    where: (f: string, op: string, v: unknown) => Query;
    orderBy: (f: string) => Query;
    limit: (n: number) => Query;
    get: () => Promise<{ docs: Snap[]; size: number }>;
  }
  const query = (filters: Filter[], order = '', max = Infinity): Query => ({
    where: (f, op, v) =>
      query(
        [
          ...filters,
          (d) =>
            op === 'in'
              ? (v as unknown[]).includes(fieldOf(d, f))
              : ((fieldOf(d, f) as number) ?? Infinity) <= (v as number),
        ],
        order,
        max
      ),
    orderBy: (f) => query(filters, f, max),
    limit: (n) => query(filters, order, n),
    get: () => {
      const found = [...docs.keys()]
        .filter(
          (p) =>
            p.startsWith(`${base}/`) && !p.slice(base.length + 1).includes('/')
        )
        .filter((p) => filters.every((f) => f(docs.get(p) ?? {})))
        .sort(
          (x, y) => Number(docs.get(x)?.[order]) - Number(docs.get(y)?.[order])
        )
        .slice(0, max)
        .map(snapOf);
      return Promise.resolve({ docs: found, size: found.length });
    },
  });
  return { ...query([]), doc: (id: string) => refTo(`${base}/${id}`) };
};

class Stamp extends Date {
  toMillis() {
    return this.getTime();
  }
}
const staleResponses = () => {
  const found = [...docs.keys()].filter(
    (p) => p.includes('/responses/') && docs.get(p)?.status === 'in-progress'
  );
  const query = {
    where: () => query,
    orderBy: () => query,
    limit: () => query,
    startAfter: () => query,
    get: () =>
      Promise.resolve({
        docs: found.map(snapOf),
        size: found.length,
        empty: found.length === 0,
      }),
  };
  return query;
};

const db = {
  collection: coll,
  collectionGroup: staleResponses,
  doc: refTo,
  getAll: (...refs: Ref[]) => Promise.resolve(refs.map((x) => snapOf(x.path))),
  runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
    const pending: Array<() => void> = [];
    const out = await fn({
      get: (r: Ref) => {
        if (pending.length > 0) throw new Error('read after write');
        if (failing && r.path === ROW) throw new Error('contention');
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
const passOf = (uid = 'u') => ({
  from: (session().studentAccessFrom as Doc | undefined)?.[uid],
  until: (session().studentAccess as Doc | undefined)?.[uid],
});
const markOf = (uid = 'u') =>
  (session().studentOwnTimes as Doc | undefined)?.[uid];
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

const setPass = (
  until: number | null,
  from: number | null = null,
  uid = 'u'
) => {
  setField(SESSION, ['studentAccess', uid], until ?? 'DELETE');
  setField(SESSION, ['studentAccessFrom', uid], from ?? 'DELETE');
};
const letIn = (now: number, until: number, uid = 'u') =>
  change(() => {
    setPass(until, null, uid);
    setField(SESSION, ['studentLetIn', uid], { at: now, until });
  }, now);
const dropMark = () => setField(SESSION, ['studentOwnTimes', 'u'], 'DELETE');

const writeSave = (override: StudentOverride, now: number, uid = 'u') => {
  vi.setSystemTime(now);
  return writeQuizStudentPasses(
    db,
    refTo(SESSION) as never,
    refTo(ROW) as never,
    new Map(),
    new Map([[uid, override]]),
    new Map([[uid, 'c']]),
    null
  );
};

async function save(override: StudentOverride, now: number, uid = 'u') {
  const before = structuredClone(session());
  await writeSave(override, now, uid);
  await handleQuizClassChange(
    db,
    'a1',
    before,
    structuredClone(session()),
    () => now
  );
}

const RESPONSE = `${SESSION}/responses/u`;
const startAttempt = (startedAt: number) => {
  docs.set(RESPONSE, {
    studentUid: 'u',
    classId: 'c',
    status: 'in-progress',
    attemptStartedAt: startedAt,
    lastWriteAt: startedAt,
    answers: [{ questionId: 'q1', answer: 'a' }],
  });
};
const queueTurnIn = (dueAt: number) =>
  docs.set(`${TURN_INS}/${markerId('a1', 'c', 'quiz')}`, {
    kind: 'quiz',
    scope: 'class',
    sessionId: 'a1',
    classKey: 'c',
    closedAt: closedRow.closedAt,
    serverClosedAt: closedRow.closedAt,
    queuedAt: dueAt,
    attempts: 0,
    dueAt,
  });
const sweep = async (now: number) => {
  await runOwnTimeChecks(db, now);
  await runTurnIns(db, now);
};
const attemptStatus = () => docs.get(RESPONSE)?.status;

const closedRow = { state: 'closed', closedAt: at(8), pausedAt: at(8) };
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
  vi.useFakeTimers({ toFake: ['Date'] });
  start(closedRow);
});
afterEach(() => {
  vi.useRealTimers();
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
    vi.setSystemTime(now);
    await runEndHeldRuns(db, now, 60_000, ['quiz']);
    expect(session().status).toBe('active');
    expect(passOf()).toEqual({ from: later.openAt, until: later.closeAt });
    expect(session().passHold).toEqual({
      until: later.closeAt,
      students: { u: { from: later.openAt, until: later.closeAt } },
    });
  });

  it('tries a failed check again on the next sweep', async () => {
    await save(own, at(8, 30));
    await change(() => setPass(at(9, 50)), at(9));
    failing = true;
    expect(await runOwnTimeChecks(db, at(9, 50))).toEqual({
      checked: 0,
      failed: 1,
    });
    failing = false;
    await runOwnTimeChecks(db, at(9, 55));
    expect(passOf()).toEqual({ from: at(13), until: at(14) });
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
  const extraTime = { ...own, timeMultiplier: 1.5 as const };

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
    await change(
      () => {
        setPass(null);
        setField(SESSION, ['studentOwnTimes', 'u'], { openAt: at(13) });
      },
      at(9, 1)
    );
    await change(
      () => setField(SESSION, ['periodAccess', 'c'], closedRow),
      at(9, 5)
    );
    expect(passOf().from).toBe(at(13));
  });
});

describe('the signal that own times were taken away', () => {
  const own = { openAt: at(13), closeAt: at(14) };
  const taken = () => (session().ownTimesTaken as Doc | undefined)?.u;

  it('is written when the teacher removes the last own time', async () => {
    await save(own, at(8, 30));
    expect(taken()).toBeUndefined();
    const again = await change(() => {
      setPass(null);
      dropMark();
    }, at(9));
    expect(taken()).toBe(at(13));
    const before = writes;
    await again();
    expect(writes).toBe(before);
  });

  it('is written when a monitor time replaces it, and goes with the undo', async () => {
    await save(own, at(8, 30));
    await change(() => setPass(at(11), at(10)), at(9));
    expect(taken()).toBe(at(13));
    await change(
      () => {
        setPass(null);
        setField(SESSION, ['studentOwnTimes', 'u'], { openAt: at(13) });
      },
      at(9, 1)
    );
    expect(taken()).toBeUndefined();
  });

  it('goes when the teacher saves new times or removes the change', async () => {
    const remove = () =>
      change(() => {
        setPass(null);
        dropMark();
      }, at(9));
    await save(own, at(8, 30));
    await remove();
    await save({ ...own, closeAt: at(15) }, at(9, 5));
    expect(taken()).toBeUndefined();
    await remove();
    expect(taken()).toBe(at(13));
    await save({}, at(9, 10));
    expect(taken()).toBeUndefined();
  });

  it('is not written for an older assignment with no marks', async () => {
    setField(SESSION, ['studentAccess', 'u'], at(14));
    setField(SESSION, ['studentAccessFrom', 'u'], at(13));
    await change(() => setPass(null), at(9));
    await change(
      () => setField(SESSION, ['periodAccess', 'c'], openRow),
      at(9, 5)
    );
    expect(session()).not.toHaveProperty('ownTimesTaken');
  });

  it('is not written for a student whose class is not in the run', async () => {
    setField(SESSION, ['periodAccess'], { other: closedRow });
    await save(own, at(8, 30));
    expect(session()).not.toHaveProperty('ownTimesTaken');
    start(closedRow);
    await save(own, at(8, 30));
    setField(SESSION, ['periodAccess'], { other: closedRow });
    await save(own, at(8, 40));
    expect(markOf()).toBeUndefined();
    expect(taken()).toBeUndefined();
  });

  it('is not written on a quiz that runs on student times', async () => {
    setField(SESSION, ['studentTimes'], true);
    await save(own, at(8, 30));
    await change(() => setPass(null), at(9));
    expect(session()).not.toHaveProperty('ownTimesTaken');
  });
});

describe('clearing a Let in', () => {
  const letInThenClear = async (
    own: { openAt: number; closeAt?: number },
    oldTab = false
  ) => {
    start(openRow);
    await save(own, at(7, 30));
    await letIn(at(10), at(10, 40));
    return change(
      () => {
        setPass(null);
        if (oldTab) dropMark();
      },
      at(10, 10)
    );
  };
  const enters = (
    own: { openAt: number; closeAt?: number },
    now = at(10, 11)
  ) =>
    studentAccess({
      session: session(),
      uid: 'u',
      classKeys: ['c'],
      own,
      now,
    }).reason;
  const taken = () => (session().ownTimesTaken as Doc | undefined)?.u;

  describe.each([
    ['this version', false],
    ['the previous version', true],
  ])('in a tab on %s', (_, oldTab) => {
    it('leaves own times that are over in force', async () => {
      const own = { openAt: at(8), closeAt: at(9) };
      await letInThenClear(own, oldTab);
      expect(markOf()).toEqual({ openAt: at(8) });
      expect(taken()).toBeUndefined();
      expect(enters(own)).toBe('own-closed');
    });

    it('leaves own times still ahead in force', async () => {
      const own = { openAt: at(13), closeAt: at(14) };
      await letInThenClear(own, oldTab);
      expect(taken()).toBeUndefined();
      expect(enters(own)).toBe('own-not-open');
      expect(passOf()).toEqual({ from: at(13), until: at(14) });
    });

    it.each([
      ['with Closes', { openAt: at(9, 30), closeAt: at(11) }],
      ['with no Closes', { openAt: at(9, 30) }],
    ])('takes away own times that are running, %s', async (_n, own) => {
      await letInThenClear(own, oldTab);
      expect(markOf()).toBeUndefined();
      expect(taken()).toBe(at(9, 30));
      expect(passOf()).toEqual({ from: undefined, until: undefined });
      expect(enters(own, at(12))).toBe('open');
    });
  });

  it('takes away running own times with no record of the Let in', async () => {
    start(openRow);
    await save({ openAt: at(9, 30), closeAt: at(11) }, at(7, 30));
    await change(() => setPass(at(10, 40)), at(10));
    await change(() => setPass(null), at(10, 10));
    expect(taken()).toBe(at(9, 30));
    expect(passOf().until).toBeUndefined();
  });

  it('decides once when the event comes twice', async () => {
    const again = await letInThenClear({ openAt: at(13) }, true);
    await change(dropMark, at(10, 20));
    expect(taken()).toBe(at(13));
    await again();
    expect(markOf()).toBeUndefined();
    expect(taken()).toBe(at(13));
  });
});

describe('own times replaced by a monitor time', () => {
  const own = { openAt: at(9), closeAt: at(12) };

  it('drops the own Opens from the session and keeps it on the record', async () => {
    await save({ openAt: at(13), closeAt: at(14) }, at(8, 30));
    await change(() => setPass(at(11), at(10)), at(9));
    expect(markOf()).toBeUndefined();
    expect(docs.get(ROW)?.ownTimesByStudentUid).toMatchObject({
      u: { openAt: at(13), closeAt: at(14) },
    });
  });

  it('applies new Closes once the monitor time ends', async () => {
    await save(own, at(8, 30));
    await change(() => setPass(at(11), at(10)), at(8, 45));
    await save({ ...own, closeAt: at(14) }, at(10, 30));
    expect(passOf()).toEqual({ from: at(10), until: at(11) });
    await runOwnTimeChecks(db, at(11));
    expect(passOf()).toEqual({ from: at(10), until: at(14) });
  });

  it('schedules the check in the save itself, keeping an earlier one', async () => {
    await save(own, at(8, 30));
    await change(() => setPass(at(11), at(10)), at(8, 45));
    await writeSave({ ...own, closeAt: at(14) }, at(10, 30));
    expect(docs.get(CHECK)?.dueAt).toBe(at(11) - HANDOVER_LEAD_MS);
    docs.set(CHECK, { dueAt: at(10, 35) });
    await writeSave({ ...own, closeAt: at(15) }, at(10, 31));
    expect(docs.get(CHECK)?.dueAt).toBe(at(10, 35));
  });

  it('returns after the undo of a make-up time over a running Let in', async () => {
    const later = { openAt: at(13), closeAt: at(14) };
    await save(later, at(8, 30));
    await letIn(at(9), at(9, 50));
    await change(() => setPass(at(11), at(10)), at(9, 10));
    expect(markOf()).toBeUndefined();
    await change(
      () => {
        setPass(at(9, 50));
        setField(SESSION, ['studentOwnTimes', 'u'], { openAt: at(13) });
      },
      at(9, 11)
    );
    expect(docs.get(CHECK)?.dueAt).toBe(at(9, 50));
    await runOwnTimeChecks(db, at(9, 50));
    expect(passOf()).toEqual({ from: at(13), until: at(14) });
  });
});

describe('own times and the hourly idle sweep', () => {
  const own = { openAt: at(10, 30), closeAt: at(11, 30) };
  const idle = async (until: number) => {
    await save(own, at(8, 30));
    await letIn(at(10), until);
    startAttempt(at(8, 20));
    (docs.get(RESPONSE) as Doc).lastWriteAt = new Stamp(at(8, 40));
  };

  it('settles before it finalizes, so the student keeps their own hour', async () => {
    await idle(at(10, 30));
    const result = await runFinalizeIdleQuizAttempts(db, at(10, 30));
    expect(result.finalized).toBe(0);
    expect(attemptStatus()).toBe('in-progress');
    expect(passOf()).toEqual({ from: at(10, 30), until: at(11, 30) });
    await runFinalizeIdleQuizAttempts(db, at(12, 30));
    expect(attemptStatus()).toBe('completed');
  });

  it('skips the student when settling fails', async () => {
    await idle(at(10, 30));
    failing = true;
    await runFinalizeIdleQuizAttempts(db, at(10, 30));
    expect(attemptStatus()).toBe('in-progress');
  });

  it('waits during a Let in when own times come after it', async () => {
    await idle(at(10, 40));
    await runFinalizeIdleQuizAttempts(db, at(10, 30));
    expect(attemptStatus()).toBe('in-progress');
  });
});

describe('new own times against a monitor time still ahead', () => {
  const DAY = 24 * HOUR;
  const tomorrow = () => setPass(at(11) + DAY, at(10) + DAY);

  it('replaces it when the times changed', async () => {
    await save({ openAt: at(13), closeAt: at(14) }, at(8, 30));
    await change(tomorrow, at(8, 40));
    await save({ openAt: at(9), closeAt: at(12) }, at(8, 50));
    expect(passOf()).toEqual({ from: at(9), until: at(12) });
    expect(canWork(at(10))).toBe(true);
  });

  it('replaces it for a student with no own times before', async () => {
    await change(tomorrow, at(8, 40));
    await save({ openAt: at(9), closeAt: at(12) }, at(8, 50));
    expect(passOf()).toEqual({ from: at(9), until: at(12) });
  });

  it('replaces it with own Opens alone while the class is open', async () => {
    start(openRow);
    await change(tomorrow, at(8, 40));
    await save({ openAt: at(9) }, at(8, 50));
    expect(passOf()).toEqual({ from: undefined, until: undefined });
    expect(canWork(at(10))).toBe(true);
  });

  it.each([
    ['closed', closedRow],
    ['past its close time', { ...openRow, closeAt: at(8) }],
  ])(
    'keeps it, and the run it holds open, when the class is %s',
    async (_, row) => {
      start(row);
      await save({ openAt: at(7), closeAt: at(7, 30) }, at(8, 30));
      const makeUp = { from: at(10) + DAY, until: at(11) + DAY };
      const hold = { until: makeUp.until, students: { u: makeUp } };
      await change(
        () => {
          tomorrow();
          setField(SESSION, ['passHold'], hold);
          setField(ROW, ['passHold'], hold);
        },
        at(8, 40)
      );
      await save({ openAt: at(7) }, at(8, 50));
      await runOwnTimeChecks(db, at(8, 55));
      expect(passOf()).toEqual(makeUp);
      expect(session()).toMatchObject({ status: 'active', passHold: hold });
      expect(docs.get(ROW)).toMatchObject({ status: 'active', passHold: hold });
    }
  );

  it('keeps it when the times did not change or are already over', async () => {
    const own = { openAt: at(13), closeAt: at(14) };
    await save(own, at(8, 30));
    await change(tomorrow, at(8, 40));
    await save({ ...own, timeMultiplier: 1.5 }, at(8, 50));
    expect(passOf().from).toBe(at(10) + DAY);
    await save({ openAt: at(7), closeAt: at(8) }, at(8, 55));
    expect(passOf().from).toBe(at(10) + DAY);
  });
});

describe('a late trigger event', () => {
  it('leaves newer own times alone', async () => {
    await save({ openAt: at(13), closeAt: at(14) }, at(8, 30));
    const again = await change(() => setPass(at(11), at(10)), at(9));
    await save({ openAt: at(9), closeAt: at(15) }, at(10, 5));
    expect(markOf()).toEqual({ openAt: at(9) });
    await again();
    expect(markOf()).toEqual({ openAt: at(9) });
  });
});

describe('own times and turn-ins in one sweep', () => {
  const own = { openAt: at(9, 47), closeAt: at(11) };
  const working = async (openAt = own.openAt) => {
    await save({ ...own, openAt }, at(8, 30));
    await letIn(at(9), at(9, 50));
    startAttempt(at(9, 20));
    queueTurnIn(at(9, 50));
  };

  it('keeps the attempt open through the handover and submits it at the end', async () => {
    await working();
    await sweep(at(9, 50));
    expect(attemptStatus()).toBe('in-progress');
    expect(passOf()).toEqual({ from: at(9, 47), until: at(11) });
    await sweep(at(11));
    expect(attemptStatus()).toBe('completed');
  });

  it('does not submit while the check fails, then settles on the next sweep', async () => {
    await working();
    failing = true;
    await sweep(at(9, 50));
    expect(attemptStatus()).toBe('in-progress');
    failing = false;
    await sweep(at(9, 55));
    expect(passOf()).toEqual({ from: at(9, 55), until: at(11) });
    expect(attemptStatus()).toBe('in-progress');
  });

  it('settles first when more checks are due than one sweep reads', async () => {
    await working();
    for (let i = 0; i < 100; i++)
      docs.set(`${OWN_TIME_CHECKS}/other-${i}`, { dueAt: at(9) });
    await sweep(at(9, 50));
    expect(passOf()).toEqual({ from: at(9, 47), until: at(11) });
    expect(attemptStatus()).toBe('in-progress');
  });

  it('settles first when the Let in runs out between the two steps', async () => {
    await working(at(9, 50));
    await runOwnTimeChecks(db, at(9, 50) - 1);
    await runTurnIns(db, at(9, 50));
    expect(passOf()).toEqual({ from: at(9, 50), until: at(11) });
    expect(attemptStatus()).toBe('in-progress');
  });

  it('gives up on a check that always fails without submitting the work', async () => {
    await working();
    failing = true;
    await sweep(at(9, 50));
    expect(await runOwnTimeChecks(db, at(9, 55))).toMatchObject({ failed: 1 });
    const late = at(9, 50) + CHECK_GIVE_UP_MS + MIN;
    await runOwnTimeChecks(db, late);
    expect(await runOwnTimeChecks(db, late + HOUR)).toMatchObject({
      checked: 0,
      failed: 0,
    });
    await runTurnIns(db, late + HOUR);
    expect(attemptStatus()).toBe('in-progress');
  });

  it('settles two students who share one check', async () => {
    await save(own, at(8, 30));
    await save({ openAt: at(13), closeAt: at(14) }, at(8, 31), 'v');
    await letIn(at(9), at(9, 50));
    await letIn(at(9, 5), at(10, 30), 'v');
    await sweep(at(9, 50));
    expect(passOf()).toEqual({ from: at(9, 47), until: at(11) });
    expect(passOf('v').until).toBe(at(10, 30));
    expect(docs.get(CHECK)?.dueAt).toBe(at(10, 30));
    await sweep(at(10, 30));
    expect(passOf('v')).toEqual({ from: at(13), until: at(14) });
    expect(docs.has(CHECK)).toBe(false);
  });
});

describe('a later Closes alone when the class closes by hand', () => {
  const own = { closeAt: at(11) };
  const mate = `${SESSION}/responses/v`;
  const closeClass = () =>
    change(
      () => setField(SESSION, ['periodAccess', 'c'], { ...closedRow }),
      at(8)
    );

  it('submits a classmate and leaves the student working until their own close', async () => {
    start(openRow);
    await save(own, at(7, 30));
    startAttempt(at(7, 40));
    docs.set(mate, { ...docs.get(RESPONSE), studentUid: 'v' });
    await closeClass();
    expect(passOf()).toEqual({ from: at(8), until: at(11) });
    queueTurnIn(at(8, 5));
    await sweep(at(8, 5));
    expect(docs.get(mate)?.status).toBe('completed');
    expect(attemptStatus()).toBe('in-progress');
    expect(canWork(at(10, 59))).toBe(true);
    await sweep(at(11));
    expect(attemptStatus()).toBe('completed');
  });

  it.each(['the sweep', 'the idle sweep'])(
    'stays open in %s when the class change event never ran',
    async (which) => {
      start(openRow);
      await save(own, at(7, 30));
      startAttempt(at(7, 40));
      const work = {
        ...docs.get(RESPONSE),
        lastWriteAt: new Stamp(at(7, 40)),
      };
      docs.set(RESPONSE, work);
      docs.set(mate, { ...work, studentUid: 'v' });
      setField(SESSION, ['periodAccess', 'c'], { ...closedRow });
      const checkedAt = which === 'the sweep' ? at(8, 3) : at(9, 45);
      if (which === 'the sweep') {
        queueTurnIn(checkedAt);
        await sweep(checkedAt);
      } else await runFinalizeIdleQuizAttempts(db, checkedAt);
      expect(docs.get(mate)?.status).toBe('completed');
      expect(attemptStatus()).toBe('in-progress');
      expect(passOf()).toEqual({ from: checkedAt, until: at(11) });
    }
  );

  it('comes back when a shorter Let in runs out', async () => {
    start(openRow);
    await save(own, at(7, 30));
    await closeClass();
    await letIn(at(8, 10), at(9));
    await sweep(at(8, 55));
    expect(passOf()).toEqual({ from: at(8, 55), until: at(11) });
  });

  it('ends with the class once the teacher removes it in the monitor', async () => {
    start(openRow);
    await save(own, at(7, 30));
    startAttempt(at(7, 40));
    await closeClass();
    await change(() => {
      setPass(null);
      dropMark();
    }, at(9));
    expect(canWork(at(9, 1))).toBe(false);
    queueTurnIn(at(9, 5));
    await sweep(at(9, 5));
    expect(attemptStatus()).toBe('completed');
    await save({ ...own, timeMultiplier: 2 }, at(9, 10));
    expect(passOf().until).toBeUndefined();
    expect(canWork(at(9, 20))).toBe(false);
  });
});

describe('the time limit across a handover', () => {
  const deadline = (now: number, timeLimitMinutes = 30) =>
    quizAttemptDeadline(
      { ...session(), sessionMode: 'student', timeLimitMinutes },
      docs.get(RESPONSE) as Doc,
      1,
      now
    );

  it('counts the time worked on a Let in that overlaps the own time', async () => {
    await save({ openAt: at(9, 30), closeAt: at(11) }, at(8, 30));
    await letIn(at(9), at(9, 50));
    startAttempt(at(9, 20));
    await runOwnTimeChecks(db, at(9, 45));
    expect(passOf().from).toBe(at(9, 30));
    expect(deadline(at(9, 46))).toBe(at(9, 50));
  });

  it('pauses only for the gap before a later own time', async () => {
    await save({ openAt: at(13), closeAt: at(14) }, at(8, 30));
    await letIn(at(9), at(9, 50));
    startAttempt(at(9, 30));
    await runOwnTimeChecks(db, at(9, 50));
    expect(deadline(at(13, 5))).toBe(at(13, 10));
  });

  it('counts a Let in only up to the moment it was cleared', async () => {
    await save({ openAt: at(13), closeAt: at(14) }, at(8, 30));
    await letIn(at(9), at(9, 50));
    startAttempt(at(9, 5));
    await change(() => setPass(null), at(9, 15));
    expect(deadline(at(13, 5))).toBe(at(13, 20));
  });

  describe('on a 60-minute limit', () => {
    const due = (now: number) => deadline(now, 60);
    const setRow = (row: Doc, now: number) =>
      change(() => setField(SESSION, ['periodAccess', 'c'], row), now);
    const shut = (m: number, h = 9) => ({
      state: 'closed',
      closedAt: at(h, m),
      pausedAt: at(h, m),
    });
    const reopened = (from: number, to: number) => ({
      ...openRow,
      pauseSpans: [{ from, to }],
    });
    const begin = async (own: StudentOverride, startedAt: number) => {
      start(openRow);
      await save(own, at(8, 30));
      startAttempt(startedAt);
    };

    it.each([
      ['with own Opens', { openAt: at(9), closeAt: at(10) }],
      ['with a later Closes alone', { closeAt: at(10) }],
    ])(
      'does not count the minutes shut out before a longer Closes, %s',
      async (_, own) => {
        await begin(own, at(9, 3));
        await setRow(shut(20), at(9, 20));
        await save({ ...own, closeAt: at(11) }, at(10, 5));
        expect(passOf()).toEqual({ from: at(10, 5), until: at(11) });
        expect(due(at(10, 5))).toBe(at(10, 8));
        queueTurnIn(at(10, 6));
        await sweep(at(10, 6));
        expect(attemptStatus()).toBe('in-progress');
      }
    );

    it('counts the time worked before the Opens is cleared', async () => {
      await begin({ openAt: at(9), closeAt: at(10) }, at(9, 5));
      await setRow(shut(20), at(9, 20));
      await save({ closeAt: at(11) }, at(9, 50));
      expect(due(at(9, 50))).toBe(at(10, 5));
      expect(due(at(10, 4))).toBe(at(10, 5));
    });

    it('counts a monitor time that began before the class closed', async () => {
      await begin({ closeAt: at(11) }, at(9, 5));
      await setRow(
        { ...openRow, state: 'paused', pausedAt: at(9, 10) },
        at(9, 10)
      );
      await writeSave({ closeAt: at(11, 30) }, at(9, 11));
      await change(() => setPass(at(10), at(9, 12)), at(9, 12));
      setField(SESSION, ['studentOwnTimes', 'u'], { withClass: true });
      await setRow({ ...shut(45), pausedAt: at(9, 10) }, at(9, 45));
      expect(due(at(9, 53))).toBe(at(10, 7));
      await runOwnTimeChecks(db, at(9, 54));
      expect(passOf().until).toBe(at(11, 30));
      expect(due(at(9, 54))).toBe(at(10, 7));
    });

    it('counts the time worked before the class was reopened', async () => {
      await begin({ closeAt: at(11) }, at(9, 5));
      await setRow(shut(20), at(9, 20));
      await setRow(reopened(at(9, 20), at(9, 50)), at(9, 50));
      expect(due(at(9, 50))).toBe(at(10, 5));
      await setRow(
        { ...reopened(at(9, 20), at(9, 50)), ...shut(0, 10) },
        at(10)
      );
      expect(passOf()).toEqual({ from: at(10), until: at(11) });
      expect(due(at(10, 1))).toBe(at(10, 5));
    });

    it.each([
      ['in the monitor', true],
      ['in Schedule', false],
    ])(
      'counts the time worked in a later Closes removed %s',
      async (_, monitor) => {
        await begin({ closeAt: at(11) }, at(9, 5));
        await setRow(shut(20), at(9, 20));
        if (monitor)
          await change(
            () => {
              setPass(null);
              dropMark();
            },
            at(9, 50)
          );
        else await save({}, at(9, 50));
        expect(passOf().until).toBeUndefined();
        expect(due(at(10, 10))).toBe(at(10, 25));
        await setRow(reopened(at(9, 20), at(10, 20)), at(10, 20));
        expect(due(at(10, 20))).toBe(at(10, 35));
      }
    );

    it('counts up to the change itself when its event comes late or twice', async () => {
      await begin({ closeAt: at(11) }, at(9, 5));
      await setRow(shut(20), at(9, 20));
      const before = structuredClone(session());
      setPass(null);
      dropMark();
      const after = structuredClone(session());
      const deliver = (now: number) =>
        handleQuizClassChange(db, 'a1', before, after, () => now, at(9, 50));
      await deliver(at(12));
      expect(session().studentWorked).toEqual({
        u: [{ from: at(9, 20), to: at(9, 50) }],
      });
      writes = 0;
      await deliver(at(12, 1));
      expect(writes).toBe(0);
      expect(due(at(12, 1))).toBe(at(12, 16));
    });

    it('counts each minute once when passes overlap', async () => {
      await begin({ openAt: at(9), closeAt: at(10) }, at(9, 5));
      await setRow(shut(20), at(9, 20));
      await letIn(at(9, 30), at(9, 50));
      await change(() => setPass(at(10, 30), at(9, 40)), at(9, 40));
      await change(() => setPass(at(10, 40), at(9, 45)), at(9, 45));
      expect(due(at(9, 46))).toBe(at(10, 5));
    });

    it('keeps the deadline of a session with no recorded time', async () => {
      const own = { openAt: at(9), closeAt: at(11) };
      await begin(own, at(9, 5));
      await setRow(shut(20), at(9, 20));
      setField(SESSION, ['studentWorked'], 'DELETE');
      expect(due(at(9, 50))).toBe(at(10, 5));
      setPass(at(9, 50));
      setField(SESSION, ['studentLetIn', 'u'], {
        at: at(9, 30),
        until: at(9, 50),
        done: at(9, 45),
      });
      expect(due(at(10))).toBe(at(10, 25));
    });
  });
});
