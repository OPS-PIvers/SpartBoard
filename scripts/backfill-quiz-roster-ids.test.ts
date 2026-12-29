import { describe, expect, it } from 'vitest';
import { parseArgs, runBackfill } from './backfill-quiz-roster-ids.mjs';

type Doc = Record<string, unknown>;
interface Ref {
  path: string;
}

class FakeDb {
  docs = new Map<string, { data: Doc; version: number }>();
  writes: { path: string; data: Doc }[] = [];
  beforeCommit: () => void = () => undefined;
  failPath: string | null = null;

  constructor(seed: Record<string, Doc>) {
    for (const [path, data] of Object.entries(seed)) this.put(path, data);
  }

  put(path: string, data: Doc) {
    const version = (this.docs.get(path)?.version ?? 0) + 1;
    this.docs.set(path, { data, version });
  }

  snap(path: string) {
    const doc = this.docs.get(path);
    return {
      id: path.split('/').pop() ?? '',
      ref: { path },
      exists: !!doc,
      updateTime: doc?.version,
      data: () => doc?.data,
    };
  }

  query(matches: (path: string) => boolean) {
    let after: string | null = null;
    let size = Infinity;
    const query = {
      orderBy: () => query,
      select: () => query,
      limit: (n: number) => {
        size = n;
        return query;
      },
      startAfter: (snap: { ref: Ref }) => {
        after = snap.ref.path;
        return query;
      },
      get: async () => {
        const docs = [...this.docs.keys()]
          .filter(matches)
          .sort()
          .filter((p) => after === null || p > after)
          .slice(0, size)
          .map((p) => this.snap(p));
        return { docs, empty: docs.length === 0 };
      },
    };
    return query;
  }

  collection(name: string) {
    return Object.assign(
      this.query(
        (p) =>
          p.startsWith(`${name}/`) && !p.slice(name.length + 1).includes('/')
      ),
      { doc: (id: string) => ({ path: `${name}/${id}` }) }
    );
  }

  collectionGroup(name: string) {
    return this.query((p) => p.split('/').at(-2) === name);
  }

  async getAll(...args: { path?: string }[]) {
    return args.flatMap((a) => (a.path ? [this.snap(a.path)] : []));
  }

  batch() {
    const staged: { path: string; data: Doc; version: number }[] = [];
    return {
      update: (ref: Ref, data: Doc, pre: { lastUpdateTime: number }) =>
        staged.push({ path: ref.path, data, version: pre.lastUpdateTime }),
      commit: async () => {
        this.beforeCommit();
        if (staged.some((w) => w.path === this.failPath))
          throw Object.assign(new Error('unavailable'), { code: 14 });
        if (staged.some((w) => this.docs.get(w.path)?.version !== w.version))
          throw Object.assign(new Error('changed'), { code: 9 });
        for (const { path, data } of staged) {
          this.writes.push({ path, data });
          this.put(path, { ...this.docs.get(path)?.data, ...data });
        }
      },
    };
  }
}

const ASSIGNED = 1000;
const quizPath = (id: string, uid = 't1') =>
  `users/${uid}/quiz_assignments/${id}`;
const sessionPath = (id: string) => `quiz_sessions/${id}`;

const quiz = (id: string, assignment: Doc = {}, session: Doc = {}) => ({
  [quizPath(id)]: {
    status: 'inactive',
    createdAt: ASSIGNED,
    updatedAt: 5,
    periodNames: ['Period 1'],
    ...assignment,
  },
  [sessionPath(id)]: { status: 'ended', teacherUid: 't1', ...session },
});

const ROSTERS = {
  'users/t1/rosters/r1': { name: 'Period 1', createdAt: 10 },
  'users/t1/rosters/r2': {
    name: 'Period 2',
    createdAt: 10,
    classlinkClassId: 'cl2',
  },
  'users/t1/rosters/twinA': { name: 'Twin', createdAt: 10 },
  'users/t1/rosters/twinB': { name: 'Twin', createdAt: 10 },
  'users/t1/rosters/late': {
    name: 'Late',
    createdAt: ASSIGNED + 1,
    classlinkClassId: 'clLate',
  },
};

const run = (db: FakeDb, opts: { apply?: boolean; pageSize?: number } = {}) =>
  runBackfill(db as never, { log: () => undefined, ...opts });

const applied = async (docs: Record<string, Doc>) => {
  const db = new FakeDb({ ...ROSTERS, ...docs });
  const totals = await run(db, { apply: true });
  return {
    db,
    totals,
    written: Object.fromEntries(
      db.writes.map((w) => [w.path, w.data.rosterIds])
    ),
  };
};

describe('backfill-quiz-roster-ids', () => {
  it('writes nothing on a dry run and counts what it would fill', async () => {
    const db = new FakeDb({ ...ROSTERS, ...quiz('a'), ...quiz('b') });
    const totals = await run(db);
    expect(db.writes).toEqual([]);
    expect(totals).toMatchObject({ quizzes: 2, matched: 2, written: 0 });
  });

  it('fills both docs in class-name order and changes no other field', async () => {
    const { db, written, totals } = await applied(
      quiz('a', { periodNames: ['Period 2', 'Period 1'] })
    );
    expect(written).toEqual({
      [quizPath('a')]: ['r2', 'r1'],
      [sessionPath('a')]: ['r2', 'r1'],
    });
    expect(db.docs.get(quizPath('a'))?.data).toMatchObject({
      updatedAt: 5,
      periodNames: ['Period 2', 'Period 1'],
    });
    expect(db.writes.every((w) => Object.keys(w.data).length === 1)).toBe(true);
    expect(totals.written).toBe(1);
  });

  it('reads the older periodName, and fills a quiz whose session is gone', async () => {
    const docs = quiz('a', { periodNames: undefined, periodName: 'Period 1' });
    delete docs[sessionPath('a')];
    const { written } = await applied(docs);
    expect(written).toEqual({ [quizPath('a')]: ['r1'] });
  });

  it.each([1, 2, 200])('covers every quiz in pages of %i', async (pageSize) => {
    const db = new FakeDb({
      ...ROSTERS,
      ...quiz('a'),
      ...quiz('b'),
      ...quiz('c'),
      [quizPath('d', 't2')]: {
        status: 'inactive',
        createdAt: ASSIGNED,
        periodNames: ['Period 1'],
      },
    });
    const totals = await run(db, { apply: true, pageSize });
    expect(totals).toMatchObject({
      quizzes: 4,
      written: 3,
      left: { unmatched: 1 },
    });
  });

  it('writes nothing on a second run', async () => {
    const { db } = await applied({ ...quiz('a'), ...quiz('b') });
    db.writes = [];
    const totals = await run(db, { apply: true });
    expect(db.writes).toEqual([]);
    expect(totals.left.hasRosterIds).toBe(2);
  });

  it('copies the list to whichever doc lacks it, not the names', async () => {
    const { written, totals } = await applied({
      ...quiz('a', { rosterIds: ['gone', 'r2'] }),
      ...quiz('b', {}, { rosterIds: ['r2'] }),
    });
    expect(written).toEqual({
      [sessionPath('a')]: ['gone', 'r2'],
      [quizPath('b')]: ['r2'],
    });
    expect(totals.copied).toBe(2);
  });

  it('trusts a later roster whose class id is on the session', async () => {
    const { written } = await applied({
      ...quiz('a', { periodNames: ['Late'] }, { classIds: ['clLate'] }),
      ...quiz(
        'b',
        { periodNames: ['Late'] },
        { classId: 'other:clLate', orgId: 'other' }
      ),
    });
    expect(written[quizPath('a')]).toEqual(['late']);
    expect(written[quizPath('b')]).toEqual(['late']);
  });

  it('ignores a linked Schoology section beside a matched class', async () => {
    const { written } = await applied(
      quiz(
        'a',
        { periodNames: ['Period 2'] },
        { classIds: ['cl2', 'schoology:9'] }
      )
    );
    expect(written[sessionPath('a')]).toEqual(['r2']);
  });

  it.each<[string, Doc, Doc]>([
    ['hasRosterIds', { rosterIds: [] }, {}],
    ['open', { status: 'paused' }, { status: 'paused' }],
    ['open', {}, { status: 'active' }],
    ['open', { rosterIds: ['r1'] }, { status: 'waiting' }],
    ['students', { targetMode: 'students' }, {}],
    ['students', {}, { individualTargeting: true }],
    ['linkedOnly', {}, { classIds: ['schoology:9'] }],
    ['noNames', { periodNames: [], periodName: 'Period 1' }, {}],
    ['noNames', { periodNames: undefined, periodName: '' }, {}],
    ['unmatched', { periodNames: ['Period 1', 'Gone'] }, {}],
    ['ambiguous', { periodNames: ['Twin'] }, {}],
    ['laterRoster', { periodNames: ['Late'] }, {}],
    ['laterRoster', { createdAt: undefined }, {}],
    ['otherClass', { periodNames: ['Period 2'] }, { classIds: ['clOld'] }],
    [
      'otherClass',
      { periodNames: ['Period 2'] },
      { classIds: ['cl2', 'clOld'] },
    ],
    ['otherClass', { periodNames: ['Period 1'] }, { classIds: ['clOld'] }],
    ['otherTeacher', {}, { teacherUid: 't2' }],
  ])('leaves a quiz alone: %s %j %j', async (reason, assignment, session) => {
    const { db, totals } = await applied(quiz('a', assignment, session));
    expect(db.writes).toEqual([]);
    expect(totals.left).toMatchObject({ [reason]: 1 });
  });

  it('writes neither doc when one changed since the scan', async () => {
    const db = new FakeDb({ ...ROSTERS, ...quiz('a') });
    db.beforeCommit = () =>
      db.put(sessionPath('a'), { status: 'active', teacherUid: 't1' });
    const totals = await run(db, { apply: true });
    expect(db.writes).toEqual([]);
    expect(totals).toMatchObject({ changedMeanwhile: 1, failed: 0 });
  });

  it('counts a failed write and still fills the rest', async () => {
    const db = new FakeDb({ ...ROSTERS, ...quiz('a'), ...quiz('b') });
    db.failPath = sessionPath('a');
    const totals = await run(db, { apply: true });
    expect(totals).toMatchObject({ failed: 1, written: 1 });
    expect(db.docs.get(quizPath('a'))?.data.rosterIds).toBeUndefined();
  });
});

describe('parseArgs', () => {
  const cloud = {
    FIREBASE_SERVICE_ACCOUNT: '{"type":"cloud-proxy"}',
    GOOGLE_CLOUD_PROJECT: 'spartboard',
  };

  it('is a dry run unless --apply is passed', () => {
    expect(parseArgs(['--project', 'dev'])).toEqual({
      apply: false,
      projectId: 'spartboard-dev',
    });
    expect(parseArgs(['--apply'], cloud)).toEqual({
      apply: true,
      projectId: 'spartboard',
    });
  });

  it('refuses no project, a mismatch and unknown arguments', () => {
    expect(() => parseArgs([])).toThrow('--project');
    expect(() => parseArgs(['--project', 'dev'], cloud)).toThrow(
      'does not match'
    );
    expect(() => parseArgs(['--aply'])).toThrow('Unknown argument');
  });
});
