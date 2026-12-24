import { describe, expect, it } from 'vitest';
import {
  endedReason,
  exitCode,
  parseArgs,
  runCleanup,
} from './cleanup-poll-voter-salts.mjs';
import { handlePollSessionWrite } from '@/functions/src/pollCodePointer';

type Doc = Record<string, unknown>;

class FakeDb {
  docs = new Map<string, Doc>();
  beforeTransaction: (path: string) => void = () => undefined;

  seed(path: string, data: Doc) {
    this.docs.set(path, data);
  }

  salts(): string[] {
    return [...this.docs.keys()]
      .filter((p) => p.startsWith('poll_voter_salts/'))
      .map((p) => p.split('/')[1])
      .sort();
  }

  ref(path: string) {
    return { id: path.split('/')[1], path };
  }

  snap(path: string) {
    const data = this.docs.get(path);
    return { exists: data !== undefined, data: () => data };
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
      doc: (id: string) => this.ref(`${name}/${id}`),
      get: async () => {
        const docs = [...this.docs.keys()]
          .filter((p) => p.startsWith(`${name}/`))
          .sort()
          .map((p) => ({ id: p.split('/')[1], ref: this.ref(p) }))
          .filter((d) => query.after === null || d.id > query.after)
          .slice(0, query.size);
        return { docs, empty: docs.length === 0 };
      },
    };
    return query;
  }

  async getAll(...refs: { path: string }[]) {
    return refs.map((r) => this.snap(r.path));
  }

  async runTransaction<T>(
    body: (tx: {
      get: (ref: { path: string }) => Promise<ReturnType<FakeDb['snap']>>;
      delete: (ref: { path: string }) => void;
    }) => Promise<T>
  ): Promise<T> {
    const deletes: string[] = [];
    let first = true;
    const result = await body({
      get: async (ref) => {
        if (first) this.beforeTransaction(ref.path);
        first = false;
        return this.snap(ref.path);
      },
      delete: (ref) => deletes.push(ref.path),
    });
    for (const path of deletes) this.docs.delete(path);
    return result;
  }
}

const SHAPES: Record<string, Doc | undefined> = {
  t_GONE: undefined,
  t_RETIRED: { active: false, questions: [] },
  t_UNSET: { questions: [] },
  t_LIVE: { active: true, questions: ['q'] },
  t_EMPTYLIVE: { active: true, questions: [] },
  t_STOPPED: { active: false, questions: ['q'] },
  t_LEGACY: { active: false },
};

const ENDED = ['t_GONE', 't_RETIRED', 't_UNSET'];

function seeded(): FakeDb {
  const db = new FakeDb();
  for (const [id, session] of Object.entries(SHAPES)) {
    db.seed(`poll_voter_salts/${id}`, { salt: 'x' });
    if (session) db.seed(`poll_sessions/${id}`, session);
  }
  return db;
}

const quiet = () => undefined;

describe('the cleanup rule matches the pollCodePointer trigger', () => {
  it.each(Object.entries(SHAPES))('%s', async (_id, session) => {
    let dropped = false;
    const triggerDb = {
      collection: (name: string) => ({
        doc: () => ({
          get: async () => ({
            exists: session !== undefined,
            data: () => session,
          }),
          delete: async () => {
            if (name === 'poll_voter_salts') dropped = true;
          },
        }),
      }),
      runTransaction: async () => undefined,
    };
    await handlePollSessionWrite(triggerDb as never, 'bare', {
      before: { exists: true, data: () => ({ active: true }) },
      after: { exists: session !== undefined, data: () => session },
    });
    const reason = endedReason({
      exists: session !== undefined,
      data: () => session,
    });
    expect(reason !== null).toBe(dropped);
  });
});

describe('runCleanup against a fake Firestore', () => {
  it('a dry run counts without deleting', async () => {
    const db = seeded();
    const totals = await runCleanup(db, { log: quiet });
    expect(db.salts()).toHaveLength(7);
    expect(totals).toMatchObject({
      salts: 7,
      missing: 1,
      retired: 2,
      live: 4,
      deleted: 0,
    });
  });

  it('--apply deletes only the salts of ended sessions, then finds nothing', async () => {
    const db = seeded();
    const totals = await runCleanup(db, {
      apply: true,
      pageSize: 2,
      log: quiet,
    });
    expect(totals).toMatchObject({ salts: 7, deleted: 3, failed: 0 });
    expect(db.salts()).toEqual(
      Object.keys(SHAPES)
        .filter((id) => !ENDED.includes(id))
        .sort()
    );
    expect(await runCleanup(db, { apply: true, log: quiet })).toMatchObject({
      missing: 0,
      retired: 0,
      deleted: 0,
    });
  });

  it('keeps a salt whose session came back during the run', async () => {
    const db = seeded();
    db.beforeTransaction = (path) => {
      if (path === 'poll_sessions/t_RETIRED')
        db.seed(path, { active: true, questions: ['q'] });
    };
    const totals = await runCleanup(db, { apply: true, log: quiet });
    expect(db.salts()).toContain('t_RETIRED');
    expect(totals).toMatchObject({ deleted: 2, changedMeanwhile: 1 });
  });

  it('counts a failed delete, carries on and exits 1', async () => {
    const db = seeded();
    db.beforeTransaction = (path) => {
      if (path === 'poll_sessions/t_GONE') throw new Error('unavailable');
    };
    const totals = await runCleanup(db, { apply: true, log: quiet });
    expect(totals).toMatchObject({ deleted: 2, failed: 1 });
    expect(db.salts()).toContain('t_GONE');
    expect(exitCode(totals, true)).toBe(1);
    expect(exitCode(totals, false)).toBe(0);
  });

  it('resumes after a session id and logs where to resume', async () => {
    const db = seeded();
    const lines: string[] = [];
    const totals = await runCleanup(db, {
      apply: true,
      after: 't_RETIRED',
      log: (l: string) => lines.push(l),
    });
    expect(totals.salts).toBe(2);
    expect(db.salts()).toContain('t_GONE');
    expect(lines.some((l) => l.includes('--after t_UNSET'))).toBe(true);
  });
});

describe('parseArgs', () => {
  const cloud = {
    FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ type: 'cloud-proxy' }),
    GOOGLE_CLOUD_PROJECT: 'spartboard-dev',
  };

  it('needs a project and defaults to a dry run', () => {
    expect(() => parseArgs([])).toThrow('--project');
    expect(parseArgs(['--project', 'dev'])).toMatchObject({
      apply: false,
      projectId: 'spartboard-dev',
    });
    expect(parseArgs(['--project', 'prod', '--apply'])).toMatchObject({
      apply: true,
      projectId: 'spartboard',
    });
  });

  it('takes the project from cloud-run and refuses a mismatch', () => {
    expect(parseArgs([], cloud).projectId).toBe('spartboard-dev');
    expect(() => parseArgs(['--project', 'prod'], cloud)).toThrow(
      'does not match'
    );
  });

  it.each(['--project', '--after'])('refuses %s without a value', (flag) => {
    const dev = ['--project', 'dev'];
    expect(() => parseArgs([...dev, flag])).toThrow('needs a value');
    expect(() => parseArgs([...dev, flag, '--apply'])).toThrow('needs a value');
  });

  it('refuses an unknown argument', () => {
    expect(() => parseArgs(['--project', 'dev', '--force'])).toThrow('--force');
  });
});
