import { describe, expect, it } from 'vitest';
import {
  LINKS,
  districtState,
  exitCode,
  parseArgs,
  runStamp,
} from './stamp-building-gl-district.mjs';

type Doc = Record<string, unknown>;

const SETS = 'building_guided_learning';
const INDEX = 'building_guided_learning_index';
const TOURS = 'building_guided_learning_tours';

class FakeDb {
  docs = new Map<string, { data: Doc; version: number }>();
  writes: { path: string; data: Doc }[] = [];
  beforeWrite: (path: string) => void = () => undefined;
  failWrites = new Set<string>();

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
      id: path.slice(path.lastIndexOf('/') + 1),
      ref: { path },
      updateTime: doc?.version,
      get: (field: string) => doc?.data[field],
    };
  }

  collection(name: string) {
    const query = {
      after: null as string | null,
      size: Infinity,
      orderBy: () => query,
      select: () => query,
      limit: (n: number) => {
        query.size = n;
        return query;
      },
      startAfter: (id: string) => {
        query.after = id;
        return query;
      },
      doc: (id: string) => ({ path: `${name}/${id}` }),
      get: async () => {
        const docs = [...this.docs.keys()]
          .filter((p) => p.startsWith(`${name}/`))
          .sort()
          .map((p) => this.snap(p))
          .filter((d) => query.after === null || d.id > query.after)
          .slice(0, query.size);
        return { docs, empty: docs.length === 0 };
      },
    };
    return query;
  }

  async getAll(...args: { path?: string }[]) {
    return args.flatMap((a) => (a.path ? [this.snap(a.path)] : []));
  }

  bulkWriter() {
    return {
      onWriteError: () => undefined,
      update: async (
        ref: { path: string },
        data: Doc,
        precondition: { lastUpdateTime: number }
      ) => {
        this.beforeWrite(ref.path);
        if (this.failWrites.has(ref.path))
          throw Object.assign(new Error('unavailable'), { code: 14 });
        const doc = this.docs.get(ref.path);
        if (!doc) throw Object.assign(new Error('gone'), { code: 5 });
        if (doc.version !== precondition.lastUpdateTime)
          throw Object.assign(new Error('changed'), { code: 9 });
        this.writes.push({ path: ref.path, data });
        this.put(ref.path, { ...doc.data, ...data });
      },
      flush: async () => undefined,
      close: async () => undefined,
    };
  }

  orgIds() {
    return Object.fromEntries(
      [...this.docs].map(([path, { data }]) => [path, data.orgId])
    );
  }
}

const seed = () => ({
  [`${SETS}/a`]: { title: 'A', updatedAt: 1 },
  [`${SETS}/b`]: { title: 'B', orgId: 'orono' },
  [`${SETS}/c`]: { title: 'C', orgId: 'wayzata' },
  [`${INDEX}/_meta`]: { backfilledAt: 1 },
  [`${INDEX}/a`]: { title: 'A' },
  [`${INDEX}/b`]: { title: 'B' },
  [`${INDEX}/c`]: { title: 'C' },
  [`${TOURS}/_meta`]: { seededAt: 1 },
  [`${TOURS}/_lock`]: { at: 1 },
  [`${TOURS}/a`]: { surface: 'spartboard' },
  [`${TOURS}/c`]: { surface: 'spartboard', orgId: 'wayzata' },
  [`${TOURS}/web`]: { surface: 'web' },
});

const run = (
  db: FakeDb,
  opts: {
    apply?: boolean;
    pageSize?: number;
    webTours?: boolean;
    libraryAndShares?: boolean;
  } = {}
) => runStamp(db as never, { log: () => undefined, ...opts });

describe('stamp-building-gl-district', () => {
  it('writes nothing on a dry run and counts what it would stamp', async () => {
    const db = new FakeDb(seed());
    const totals = await run(db);
    expect(db.writes).toEqual([]);
    expect(totals[SETS]).toMatchObject({
      docs: 3,
      missing: 1,
      orono: 1,
      other: 1,
    });
    expect(totals[INDEX]).toMatchObject({ docs: 3, missing: 2, conflict: 1 });
    expect(totals[TOURS]).toMatchObject({ docs: 3, missing: 2, other: 1 });
  });

  it.each([1, 2, 200])(
    'stamps only docs with no orgId, across pages of %i',
    async (pageSize) => {
      const db = new FakeDb(seed());
      await run(db, { apply: true, pageSize });
      expect(db.orgIds()).toEqual({
        [`${SETS}/a`]: 'orono',
        [`${SETS}/b`]: 'orono',
        [`${SETS}/c`]: 'wayzata',
        [`${INDEX}/_meta`]: undefined,
        [`${INDEX}/a`]: 'orono',
        [`${INDEX}/b`]: 'orono',
        [`${INDEX}/c`]: undefined,
        [`${TOURS}/_meta`]: undefined,
        [`${TOURS}/_lock`]: undefined,
        [`${TOURS}/a`]: 'orono',
        [`${TOURS}/c`]: 'wayzata',
        [`${TOURS}/web`]: 'orono',
      });
      expect(db.writes.every((w) => Object.keys(w.data).length === 1)).toBe(
        true
      );
    }
  );

  it('writes nothing on a second run', async () => {
    const db = new FakeDb(seed());
    await run(db, { apply: true });
    db.writes = [];
    await run(db, { apply: true });
    expect(db.writes).toEqual([]);
  });

  it('leaves a doc that changed or went away since the scan', async () => {
    const db = new FakeDb(seed());
    db.beforeWrite = (path) => {
      if (path === `${SETS}/a`) db.put(path, { orgId: 'wayzata' });
      if (path === `${TOURS}/web`) db.docs.delete(path);
    };
    const totals = await run(db, { apply: true });
    expect(db.orgIds()[`${SETS}/a`]).toBe('wayzata');
    expect(totals[SETS].changedMeanwhile).toBe(1);
    expect(totals[TOURS]).toMatchObject({ changedMeanwhile: 1, conflict: 1 });
    expect(exitCode(totals)).toBe(0);
  });

  it('exits non-zero when a write fails, and still stamps the rest', async () => {
    const db = new FakeDb(seed());
    db.failWrites.add(`${TOURS}/a`);
    const totals = await run(db, { apply: true });
    expect(totals[TOURS]).toMatchObject({ failed: 1, written: 1 });
    expect(exitCode(totals)).toBe(1);
  });

  it('stamps web tour drafts, links and articles instead with webTours', async () => {
    const db = new FakeDb({
      ...seed(),
      'building_web_tours/web': { title: 'Web' },
      [`${LINKS}/web`]: { token: 't' },
      [`${LINKS}/c`]: { token: 'u' },
      'freshservice_articles/web': { articleId: 7 },
      'freshservice_articles/c': { articleId: 8 },
      'freshservice_articles/gone': { articleId: 9 },
    });
    const totals = await run(db, { apply: true, webTours: true });
    expect(db.writes.map((w) => w.path)).toEqual([
      'building_web_tours/web',
      `${LINKS}/web`,
      'freshservice_articles/gone',
      'freshservice_articles/web',
    ]);
    expect(totals[LINKS]).toMatchObject({ docs: 2, conflict: 1, written: 1 });
  });

  it('stamps library items and shares instead with libraryAndShares', async () => {
    const db = new FakeDb({
      ...seed(),
      'district_library/old': { title: 'Bank' },
      'district_library/theirs': { title: 'Bank', orgId: 'wayzata' },
      'shared_boards/old': { intendedMode: 'substitute' },
      'shared_boards/new': { orgId: 'orono' },
      'shared_collections/old': { hostUid: 'u' },
    });
    const totals = await run(db, { apply: true, libraryAndShares: true });
    expect(db.writes).toEqual([
      { path: 'district_library/old', data: { orgId: 'orono' } },
      { path: 'shared_boards/old', data: { orgId: 'orono' } },
      { path: 'shared_collections/old', data: { orgId: 'orono' } },
    ]);
    expect(totals.district_library).toMatchObject({ other: 1, written: 1 });
  });

  it('never treats an orgId that names no district as missing', () => {
    expect(districtState('', undefined)).toBe('odd');
    expect(districtState(null, undefined)).toBe('odd');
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

  it('covers the web tour collections only when asked', () => {
    expect(parseArgs(['--project', 'dev', '--web-tours']).webTours).toBe(true);
    expect(parseArgs(['--project', 'dev']).webTours).toBeUndefined();
  });

  it('covers the library and shares only when asked, never with web tours', () => {
    const flag = '--library-and-shares';
    expect(parseArgs(['--project', 'dev', flag]).libraryAndShares).toBe(true);
    expect(parseArgs(['--project', 'dev']).libraryAndShares).toBeUndefined();
    expect(() => parseArgs(['--project', 'dev', flag, '--web-tours'])).toThrow(
      'not both'
    );
  });

  it('refuses no project, a mismatch and unknown arguments', () => {
    expect(() => parseArgs([])).toThrow('--project');
    expect(() => parseArgs(['--project', 'dev'], cloud)).toThrow(
      'does not match'
    );
    expect(() => parseArgs(['--aply'])).toThrow('Unknown argument');
  });
});
