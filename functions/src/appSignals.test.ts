import { describe, expect, it, vi } from 'vitest';
import type * as admin from './firebaseAdmin';

const staff = vi.hoisted(() => vi.fn<() => Promise<boolean>>());
const store = vi.hoisted((): { db: unknown } => ({ db: null }));
vi.mock('./firebaseAdmin', async (importOriginal) => {
  const real = await importOriginal<typeof import('./firebaseAdmin')>();
  const { FieldValue, Timestamp } = real.firestore;
  return {
    ...real,
    firestore: Object.assign(() => store.db, { FieldValue, Timestamp }),
  };
});
vi.mock('./aiCallerGate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./aiCallerGate')>()),
  isAiTeacherCaller: staff,
}));

import {
  MAX_HELP_SEARCHES_PER_DAY,
  cleanHelpQuery,
  helpSearchKey,
  maskIds,
  mergeSignals,
  personKey,
  parseAppSignals,
  recordAppSignalsV1,
  recordHelpSearches,
  signalAudience,
  signalDocId,
  underDailyCap,
} from './appSignals';

const error = {
  kind: 'error',
  scope: 'saveBoard',
  code: 'permission-denied',
  page: '/quiz',
  count: 2,
};

describe('parseAppSignals', () => {
  it('keeps a well-formed error and caps its count', () => {
    expect(
      parseAppSignals({ rows: [{ ...error, count: 9999 }] }, 'student')
    ).toEqual([{ ...error, count: 50 }]);
  });

  it('drops malformed rows and replaces an unsafe code or page', () => {
    expect(
      parseAppSignals(
        {
          rows: [
            null,
            { kind: 'other' },
            { ...error, scope: '<b>x</b>' },
            { ...error, code: 'a b', page: '/quiz?code=1' },
          ],
        },
        'teacher'
      )
    ).toEqual([{ ...error, code: 'unknown', page: '/' }]);
  });

  it('takes help searches from teachers only', () => {
    const data = { rows: [{ kind: 'help-search', query: ' Bell  Times ' }] };
    expect(parseAppSignals(data, 'teacher')).toEqual([
      { kind: 'help-search', query: 'bell times', count: 1 },
    ]);
    expect(parseAppSignals(data, 'student')).toEqual([]);
  });
});

describe('privacy guards', () => {
  it('refuses searches that could name a person or hold an id', () => {
    expect(cleanHelpQuery('sam@example.org')).toBeNull();
    expect(cleanHelpQuery('student 120394')).toBeNull();
    expect(cleanHelpQuery('ab')).toBeNull();
  });

  it('masks document ids in a scope', () => {
    expect(maskIds('board.a1B2c3D4e5F6g7H8.save')).toBe('board.id.save');
    expect(maskIds('useQuizAssignments.load')).toBe('useQuizAssignments.load');
  });
});

describe('signalAudience', () => {
  const db = {} as admin.firestore.Firestore;
  const token = { email: 'a@example.org', email_verified: true };

  it('counts staff as teachers and ignores other email accounts', async () => {
    staff.mockResolvedValueOnce(true);
    expect(await signalAudience(db, token)).toBe('teacher');
    staff.mockResolvedValueOnce(false);
    expect(await signalAudience(db, token)).toBeNull();
  });

  it('counts a student sign-in as a student', async () => {
    expect(await signalAudience(db, { studentRole: true })).toBe('student');
  });
});

describe('counting', () => {
  it('uses one document per day, audience and error', () => {
    const [signal] = parseAppSignals({ rows: [error] }, 'teacher');
    expect(signalDocId('2026-12-30', 'teacher', signal, 'a1')).toBe(
      signalDocId('2026-12-30', 'teacher', { ...signal, count: 7 }, 'a1')
    );
    expect(signalDocId('2026-12-30', 'teacher', signal, 'a1')).not.toBe(
      signalDocId('2026-12-30', 'student', signal, 'a1')
    );
  });

  it('adds up rows that become the same error and spreads people over shards', () => {
    const rows = parseAppSignals(
      { rows: [error, { ...error, count: 3 }] },
      'teacher'
    );
    const merged = mergeSignals('2026-12-30', 'teacher', rows, 'a1');
    expect([...merged.values()].map((s) => s.count)).toEqual([5]);
    expect(signalDocId('2026-12-30', 'teacher', rows[0], 'a1')).not.toBe(
      signalDocId('2026-12-30', 'teacher', rows[0], 'b1')
    );
  });

  it('refuses free text as a student error name', () => {
    const data = { rows: [{ ...error, scope: 'jane doe is here' }] };
    expect(parseAppSignals(data, 'student')).toEqual([]);
  });

  it('stops counting one person after the daily cap', () => {
    for (let i = 0; i < 40; i++)
      expect(underDailyCap('u1', '2026-12-30')).toBe(true);
    expect(underDailyCap('u1', '2026-12-30')).toBe(false);
    expect(underDailyCap('u1', '2026-12-31')).toBe(true);
  });

  it('hides who a person is without the server secret', () => {
    expect(personKey('uid-1', 'a')).toMatch(/^[0-9a-f]{16}$/);
    expect(personKey('uid-1', 'a')).toBe(personKey('uid-1', 'a'));
    expect(personKey('uid-1', 'a')).not.toBe(personKey('uid-1', 'b'));
  });
});

type Data = Record<string, unknown>;

const fakeDb = () => {
  const store = new Map<string, Data>();
  const apply = (path: string, data: Data, merge: boolean) => {
    const prev = merge ? (store.get(path) ?? {}) : {};
    const next: Data = { ...prev };
    for (const [key, value] of Object.entries(data)) {
      const by = (value as { operand?: number }).operand;
      if (typeof by === 'number') next[key] = ((prev[key] as number) ?? 0) + by;
      else if (key === 'people')
        next[key] = { ...(prev[key] as Data), ...(value as Data) };
      else next[key] = value;
    }
    store.set(path, next);
  };
  const read = (ref: { path: string }) => ({
    data: () => store.get(ref.path),
  });
  const tx = {
    get: (ref: { path: string }) => Promise.resolve(read(ref)),
    getAll: (...refs: { path: string }[]) => Promise.resolve(refs.map(read)),
    set: (ref: { path: string }, data: Data, options?: { merge: boolean }) =>
      apply(ref.path, data, options?.merge === true),
  };
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => ({ path: `${name}/${id}` }),
    }),
    batch: () => ({ set: tx.set, commit: () => Promise.resolve() }),
    runTransaction: (work: (t: typeof tx) => Promise<void>) => work(tx),
  } as unknown as admin.firestore.Firestore;
  const under = (name: string) =>
    [...store]
      .filter(([path]) => path.startsWith(`${name}/`))
      .map(([, data]) => data);
  return { db, under };
};

describe('recordHelpSearches', () => {
  const now = Date.parse('2026-12-30T18:00:00Z');
  const search = (
    db: admin.firestore.Firestore,
    person: string,
    queries: string[],
    day = '2026-12-30',
    at = now
  ) =>
    recordHelpSearches(db, {
      queries,
      day,
      person,
      secret: 'secret',
      now: at,
    });

  it('keeps no text while only one person has made a search', async () => {
    const { db, under } = fakeDb();
    await search(db, 'p1', ['jane doe']);
    await search(db, 'p1', ['jane doe']);
    expect(under('app_signal_days')).toEqual([]);
    expect(JSON.stringify(under('help_search_pending'))).not.toContain('jane');
    expect(under('help_search_pending')).toHaveLength(1);
  });

  it('keeps the search once a second person makes it', async () => {
    const { db, under } = fakeDb();
    await search(db, 'p1', ['bell times']);
    await search(db, 'p2', ['bell times']);
    expect(under('app_signal_days')).toMatchObject([
      {
        query: 'bell times',
        day: '2026-12-30',
        count: 2,
        people: { p1: true, p2: true },
      },
    ]);
    await search(db, 'p1', ['bell times']);
    expect(under('app_signal_days')).toMatchObject([{ count: 3 }]);
  });

  it('dates the first person by the day they searched', async () => {
    const { db, under } = fakeDb();
    await search(db, 'p1', ['bell times'], '2026-12-01', now - 29 * 86_400_000);
    await search(db, 'p2', ['bell times']);
    expect(under('app_signal_days')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ day: '2026-12-01', people: { p1: true } }),
        expect.objectContaining({ day: '2026-12-30', people: { p2: true } }),
      ])
    );
  });

  it('forgets a first search after 30 days', async () => {
    const { db, under } = fakeDb();
    await search(db, 'p1', ['bell times'], '2026-11-29', now - 31 * 86_400_000);
    await search(db, 'p2', ['bell times']);
    expect(under('app_signal_days')).toEqual([]);
  });

  it('keeps a kept search 120 days from when each person made it', async () => {
    const { db, under } = fakeDb();
    const first = now - 29 * 86_400_000;
    await search(db, 'p1', ['bell times'], '2026-12-01', first);
    const millis = (docs: Data[]) =>
      docs.map((d) => (d.expireAt as admin.firestore.Timestamp).toMillis());
    expect(millis(under('help_search_pending'))).toEqual([
      first + 30 * 86_400_000,
    ]);
    await search(db, 'p2', ['bell times']);
    expect(millis(under('app_signal_days')).sort()).toEqual(
      [first + 120 * 86_400_000, now + 120 * 86_400_000].sort()
    );
    expect(millis(under('help_search_pending'))).toEqual([
      now + 30 * 86_400_000,
    ]);
  });

  it('limits how many searches one person can try in a day', async () => {
    const { db, under } = fakeDb();
    const guesses = Array.from(
      { length: MAX_HELP_SEARCHES_PER_DAY },
      (_, i) => `guess ${i}`
    );
    await search(db, 'p1', ['bell times']);
    await search(db, 'admin', guesses);
    await search(db, 'admin', ['bell times']);
    expect(under('app_signal_days')).toEqual([]);
    await search(db, 'admin', ['bell times'], '2026-12-31');
    expect(under('app_signal_days')).not.toEqual([]);
  });

  it('needs the server secret to test a guess against the pending key', () => {
    expect(helpSearchKey('jane doe', 'a')).not.toBe(
      helpSearchKey('jane doe', 'b')
    );
  });
});

describe('recordAppSignalsV1', () => {
  it('leaves one person help search out of app_signal_days', async () => {
    vi.stubEnv('STUDENT_PSEUDONYM_HMAC_SECRET', 'secret');
    staff.mockResolvedValue(true);
    const { db, under } = fakeDb();
    store.db = db;
    const result = await recordAppSignalsV1.run({
      auth: {
        uid: 'u1',
        token: {
          email: 'a@example.org',
          email_verified: true,
          firebase: { sign_in_provider: 'google.com' },
        },
      },
      data: { rows: [error, { kind: 'help-search', query: 'jane doe' }] },
    } as unknown as Parameters<typeof recordAppSignalsV1.run>[0]);
    expect(result).toEqual({ recorded: 2 });
    expect(under('app_signal_days')).toMatchObject([{ kind: 'error' }]);
    expect(under('app_signal_days')).toHaveLength(1);
    expect(under('help_search_pending')).toHaveLength(1);
    vi.unstubAllEnvs();
  });
});
