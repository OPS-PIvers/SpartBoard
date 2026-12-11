import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  runClassLinkRosterSync,
  parseRosterFileBody,
  ClassLinkSyncDeps,
  RosterFileContent,
  SyncSettings,
  readSyncSettings,
} from './classlinkRosterSync';
import * as admin from './firebaseAdmin';
import { ClassLinkStudent } from './classlinkShared';
import { SyncStudent } from './classlinkRosterReconcile';
import { ClassLinkSourceUnavailable } from './classlinkCredentials';

/**
 * The runner's whole job is deciding what to write and what to refuse, so the
 * fakes below stand in for Drive/OneRoster/OAuth and the assertions are about
 * those decisions.
 */

interface FakeRoster {
  path: string;
  uid: string;
  data: Record<string, unknown>;
  students: SyncStudent[];
  upstream: ClassLinkStudent[];
  driveVersion?: string;
}

const student = (
  first: string,
  pin: string,
  sourcedId?: string
): SyncStudent => ({
  id: `id-${first}`,
  firstName: first,
  lastName: 'Test',
  pin,
  ...(sourcedId ? { classLinkSourcedId: sourcedId } : {}),
});

const up = (sourcedId: string, givenName: string): ClassLinkStudent => ({
  sourcedId,
  givenName,
  familyName: 'Test',
});

const ENABLED: SyncSettings = { enabled: true, dryRun: false };

function buildHarness(rosters: FakeRoster[]) {
  const written = new Map<string, RosterFileContent>();
  const updated = new Map<string, Record<string, unknown>>();
  const pinIndexCalls: {
    path: string;
    students: readonly SyncStudent[];
    enrolled: ReadonlySet<string>;
  }[] = [];
  const taught = new Map<string, Set<string> | null>();
  const teachLookups: string[] = [];
  const upstreamFetches: string[] = [];
  const memberWrites: { uid: string; classId: string; ids: string[] }[] = [];
  const grants = new Map<string, boolean>();
  const driveVersions = new Map<string, string>();

  const docs = rosters.map((r) => {
    driveVersions.set(r.path, r.driveVersion ?? 'v1');
    grants.set(r.uid, true);
    if (!taught.has(r.uid)) taught.set(r.uid, new Set());
    taught.get(r.uid)?.add(String(r.data.classlinkClassId));
    return {
      id: r.path.split('/').pop(),
      ref: {
        path: r.path,
        parent: { parent: { id: r.uid } },
        update: vi.fn((payload: Record<string, unknown>) => {
          updated.set(r.path, payload);
          return Promise.resolve();
        }),
      },
      data: () => ({ driveFileId: `file-${r.path}`, ...r.data }),
    };
  });

  const cursorWrites: unknown[] = [];
  let storedCursor: unknown;
  const db = {
    doc: (path: string) => ({
      path,
      get: () =>
        Promise.resolve({
          data: () =>
            storedCursor === undefined ? undefined : { cursor: storedCursor },
        }),
      set: (payload: { cursor: unknown }) => {
        cursorWrites.push(payload.cursor);
        storedCursor = payload.cursor;
        return Promise.resolve();
      },
    }),
    collectionGroup: () => {
      let after: string | undefined;
      let max = Infinity;
      const q = {
        where: () => q,
        orderBy: () => q,
        limit: (n: number) => {
          max = n;
          return q;
        },
        startAfter: (_classId: string, ref: { path: string }) => {
          after = ref.path;
          return q;
        },
        get: () => {
          const start = after
            ? docs.findIndex((d) => d.ref.path === after) + 1
            : 0;
          const page = docs.slice(start, start + max);
          return Promise.resolve({
            empty: page.length === 0,
            docs: page,
            size: page.length,
          });
        },
      };
      return q;
    },
  } as unknown as Parameters<typeof runClassLinkRosterSync>[0];

  const byFile = new Map(rosters.map((r) => [`file-${r.path}`, r]));

  const deps: ClassLinkSyncDeps = {
    getAccessToken: (uid) => {
      if (!grants.get(uid)) {
        return Promise.reject(
          Object.assign(new Error('consent'), {
            details: { reason: 'needs-consent' },
          })
        );
      }
      return Promise.resolve(`token-${uid}`);
    },
    getTaughtClassIds: (uid) => {
      teachLookups.push(uid);
      return Promise.resolve(taught.get(uid) ?? null);
    },
    fetchClassStudents: (classId) => {
      upstreamFetches.push(classId);
      const r = rosters.find((x) => x.data.classlinkClassId === classId);
      return Promise.resolve({
        students: r ? r.upstream : [],
        complete: true,
      });
    },
    readRosterFile: (_token, fileId) => {
      const r = byFile.get(fileId);
      if (!r) return Promise.reject(new Error(`no such file ${fileId}`));
      return Promise.resolve({
        content: {
          students: r.students,
          groups: [{ id: 'g1', name: 'A', studentIds: [] }],
        },
        driveVersion: driveVersions.get(r.path) ?? 'v1',
      });
    },
    writeRosterFile: (_token, fileId, content) => {
      written.set(fileId, content);
      return Promise.resolve();
    },
    getDriveVersion: (_token, fileId) => {
      const r = byFile.get(fileId);
      return Promise.resolve(driveVersions.get(r?.path ?? '') ?? 'v1');
    },
    reconcilePinIndex: (rosterRef, _data, students, enrolled) => {
      pinIndexCalls.push({ path: rosterRef.path, students, enrolled });
      return Promise.resolve();
    },
    recordClassMembers: (uid, classId, ids) => {
      memberWrites.push({ uid, classId, ids });
      return Promise.resolve();
    },
    now: () => 1_000_000,
  };

  return {
    db,
    docs,
    deps,
    written,
    updated,
    pinIndexCalls,
    grants,
    driveVersions,
    taught,
    teachLookups,
    upstreamFetches,
    memberWrites,
    cursorWrites,
    setCursor: (c: unknown) => {
      storedCursor = c;
    },
  };
}

const classlinkRoster = (
  path: string,
  uid: string,
  students: SyncStudent[],
  upstream: ClassLinkStudent[]
): FakeRoster => ({
  path,
  uid,
  // Class id derived from the path so two fake rosters never share upstream.
  data: {
    classlinkClassId: `class-${path}`,
    name: 'Period 3',
    origin: 'classlink',
  },
  students,
  upstream,
});

describe('runClassLinkRosterSync', () => {
  let harness: ReturnType<typeof buildHarness>;

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('does nothing at all when disabled', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1')],
        [up('s1', 'Ada'), up('s2', 'Grace')]
      ),
    ]);

    const out = await runClassLinkRosterSync(harness.db, harness.deps, {
      enabled: false,
      dryRun: false,
    });

    expect(out.scanned).toBe(0);
    expect(harness.written.size).toBe(0);
  });

  it('writes the merged roster and stamps Firestore', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1'), student('Alan', '02', 's2')],
        [up('s1', 'Ada'), up('s3', 'Zoe')]
      ),
    ]);

    const out = await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    expect(out.synced).toBe(1);
    expect(out.added).toBe(1);
    expect(out.removed).toBe(1);

    const file = harness.written.get('file-users/u1/rosters/r1');
    expect(file?.students.map((s) => s.firstName)).toEqual(['Ada', 'Zoe']);
    expect(file?.lastSync).toEqual({
      at: 1_000_000,
      added: ['Zoe Test'],
      removed: ['Alan Test'],
    });
    // Unrelated file content must survive a sync write.
    expect(file?.groups).toEqual([{ id: 'g1', name: 'A', studentIds: [] }]);

    const meta = harness.updated.get('users/u1/rosters/r1');
    expect(meta).toEqual({
      studentCount: 2,
      classlinkSyncedAt: 1_000_000,
      classlinkSyncSummary: { at: 1_000_000, addedCount: 1, removedCount: 1 },
    });
  });

  it('remembers who ClassLink lists in the class, but not in dry run', async () => {
    const rosters = [
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1')],
        [up('s1', 'Ada'), up('s3', 'Zoe')]
      ),
    ];
    harness = buildHarness(rosters);
    await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);
    expect(harness.memberWrites).toEqual([
      {
        uid: 'u1',
        classId: rosters[0].data.classlinkClassId,
        ids: ['s1', 's3'],
      },
    ]);

    harness = buildHarness(rosters);
    await runClassLinkRosterSync(harness.db, harness.deps, {
      enabled: true,
      dryRun: true,
    });
    expect(harness.memberWrites).toEqual([]);
  });

  // The Firestore roster doc is contractually free of student PII — names live
  // only in Drive. A change summary is exactly the kind of addition that would
  // leak them back in.
  it('keeps student names out of the Firestore write', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1'), student('Alan', '02', 's2')],
        [up('s1', 'Ada'), up('s3', 'Zoe')]
      ),
    ]);

    await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    const meta = harness.updated.get('users/u1/rosters/r1');
    expect(meta).toBeDefined();
    expect(JSON.stringify(meta)).not.toMatch(/Ada|Alan|Zoe|Test/);
  });

  it('passes the ids ClassLink enrolls to the pin index', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1')],
        [up('s1', 'Ada'), up('s2', 'Grace')]
      ),
    ]);
    await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);
    expect([...harness.pinIndexCalls[0].enrolled].sort()).toEqual(['s1', 's2']);
  });

  it('skips a roster whose owner ClassLink does not confirm as teaching the class, with no fetch or write', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/attacker/rosters/r1',
        'attacker',
        [student('Ada', '01', 's1')],
        [up('s1', 'Ada'), up('s2', 'Grace')]
      ),
    ]);
    harness.taught.set('attacker', new Set(['some-other-class']));

    const out = await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    expect(out.skippedNotTeacher).toBe(1);
    expect(out.synced).toBe(0);
    expect(out.errors).toBe(0);
    expect(harness.upstreamFetches).toEqual([]);
    expect(harness.written.size).toBe(0);
    expect(harness.updated.size).toBe(0);
    // Only the sidecar is cleared, as before the check existed.
    expect(harness.pinIndexCalls).toEqual([
      {
        path: 'users/attacker/rosters/r1',
        students: [],
        enrolled: new Set(),
      },
    ]);
  });

  it('leaves the pin index alone on a not-a-teacher verdict in dry run', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/attacker/rosters/r1',
        'attacker',
        [student('Ada', '01', 's1')],
        [up('s1', 'Ada')]
      ),
    ]);
    harness.taught.set('attacker', null);
    const out = await runClassLinkRosterSync(harness.db, harness.deps, {
      enabled: true,
      dryRun: true,
    });
    expect(out.skippedNotTeacher).toBe(1);
    expect(harness.pinIndexCalls).toEqual([]);
  });

  it('skips a roster whose owner is not a verified teacher at all', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/anon/rosters/r1',
        'anon',
        [student('Ada', '01', 's1')],
        [up('s1', 'Ada'), up('s2', 'Grace')]
      ),
    ]);
    harness.taught.set('anon', null);

    const out = await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    expect(out.skippedNotTeacher).toBe(1);
    expect(harness.upstreamFetches).toEqual([]);
    expect(harness.written.size).toBe(0);
    expect(harness.pinIndexCalls).toHaveLength(1);
  });

  it('checks the owner before asking for a Drive token', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/anon/rosters/r1',
        'anon',
        [student('Ada', '01', 's1')],
        [up('s1', 'Ada')]
      ),
    ]);
    harness.taught.set('anon', null);
    const tokenAsks = vi.spyOn(harness.deps, 'getAccessToken');
    await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);
    expect(tokenAsks).not.toHaveBeenCalled();
  });

  it('counts an unconfirmable teaching check as an error and writes nothing', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1')],
        [up('s1', 'Ada'), up('s2', 'Grace')]
      ),
    ]);
    harness.deps.getTaughtClassIds = () =>
      Promise.reject(new Error('classlink down'));

    const out = await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    expect(out.errors).toBe(1);
    expect(harness.upstreamFetches).toEqual([]);
    expect(harness.written.size).toBe(0);
    expect(harness.updated.size).toBe(0);
  });

  it('skips a district whose ClassLink is unavailable without touching the pin index', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1')],
        [up('s1', 'Ada'), up('s2', 'Grace')]
      ),
    ]);
    harness.deps.getTaughtClassIds = () =>
      Promise.reject(new ClassLinkSourceUnavailable('other', 'disabled'));

    const out = await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    expect(out.skippedNoCredentials).toBe(1);
    expect(out.skippedNotTeacher).toBe(0);
    expect(out.errors).toBe(0);
    expect(harness.pinIndexCalls).toEqual([]);
    expect(harness.upstreamFetches).toEqual([]);
    expect(harness.written.size).toBe(0);
    expect(harness.updated.size).toBe(0);
  });

  it("fetches each class with its roster owner, so the owner's district keys are used", async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1')],
        [up('s1', 'Ada'), up('s2', 'Grace')]
      ),
    ]);
    const owners: string[] = [];
    const real = harness.deps.fetchClassStudents;
    harness.deps.fetchClassStudents = (classId, ownerUid) => {
      owners.push(ownerUid);
      return real(classId, ownerUid);
    };

    await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    expect(owners).toEqual(['u1']);
  });

  it('asks ClassLink about each owner once per run', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1')],
        [up('s1', 'Ada'), up('s2', 'Grace')]
      ),
      classlinkRoster(
        'users/u1/rosters/r2',
        'u1',
        [student('Alan', '02', 's9')],
        [up('s9', 'Alan'), up('s8', 'Bo')]
      ),
    ]);
    const out = await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);
    expect(out.synced).toBe(2);
    expect(harness.teachLookups).toEqual(['u1']);
  });

  it('reconciles the pin index with the post-merge students', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1'), student('Alan', '02', 's2')],
        [up('s1', 'Ada')]
      ),
    ]);

    await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    expect(harness.pinIndexCalls).toHaveLength(1);
    expect(harness.pinIndexCalls[0].students.map((s) => s.firstName)).toEqual([
      'Ada',
    ]);
  });

  it('leaves Drive and the stamp alone when the pin index fails, so the next run retries', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1'), student('Alan', '02', 's2')],
        [up('s1', 'Ada')]
      ),
    ]);
    harness.deps.reconcilePinIndex = () =>
      Promise.reject(new Error('auth unavailable'));

    const out = await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    expect(out.errors).toBe(1);
    expect(harness.written.size).toBe(0);
    expect(harness.updated.size).toBe(0);
  });

  // Nobody joined or left, but the re-link stamps a stable sourcedId. Skipping
  // this write would leave the roster re-linking from scratch every night and
  // never surviving an upstream rename.
  it('writes a re-link that adds and removes nobody', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01')],
        [up('s1', 'Ada')]
      ),
    ]);

    const out = await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    expect(out.synced).toBe(1);
    expect(out.unchanged).toBe(0);
    const file = harness.written.get('file-users/u1/rosters/r1');
    expect(file?.students[0].classLinkSourcedId).toBe('s1');
    expect(file?.lastSync).toEqual({ at: 1_000_000, added: [], removed: [] });
  });

  // Group memberships and standing overrides pointing at a departed student
  // would otherwise dangle and silently shrink select-all targeting.
  it('prunes group and override references to removed students', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1'), student('Alan', '02', 's2')],
        [up('s1', 'Ada')]
      ),
    ]);
    harness.deps.readRosterFile = () =>
      Promise.resolve({
        content: {
          students: [student('Ada', '01', 's1'), student('Alan', '02', 's2')],
          groups: [
            { id: 'g1', name: 'Reds', studentIds: ['id-Ada', 'id-Alan'] },
          ],
          defaultOverridesByStudentId: {
            'id-Ada': { extraTime: true },
            'id-Alan': { extraTime: true },
          },
        },
        driveVersion: 'v1',
      });

    await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    const file = harness.written.get('file-users/u1/rosters/r1');
    expect(file?.groups?.[0].studentIds).toEqual(['id-Ada']);
    expect(Object.keys(file?.defaultOverridesByStudentId ?? {})).toEqual([
      'id-Ada',
    ]);
  });

  it('writes nothing when the roster already matches', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '100001', 's1')],
        [up('s1', 'Ada')]
      ),
    ]);

    const out = await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    expect(out.unchanged).toBe(1);
    expect(out.synced).toBe(0);
    expect(harness.written.size).toBe(0);
    expect(harness.updated.size).toBe(0);
  });

  it('fills retired PINs for a roster it leaves unchanged', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [{ ...student('Ada', '100001', 's1'), formerPins: ['01'] }],
        [up('s1', 'Ada')]
      ),
    ]);
    const calls: { path: string; students: readonly SyncStudent[] }[] = [];
    harness.deps.recordRetiredPins = (rosterRef, _data, students) => {
      calls.push({ path: rosterRef.path, students });
      return Promise.resolve();
    };

    const out = await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    expect(out.unchanged).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].path).toBe('users/u1/rosters/r1');
    expect(calls[0].students[0].formerPins).toEqual(['01']);
  });

  it('computes changes but writes nothing in dry run', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1')],
        [up('s1', 'Ada'), up('s2', 'Grace')]
      ),
    ]);

    const out = await runClassLinkRosterSync(harness.db, harness.deps, {
      enabled: true,
      dryRun: true,
    });

    expect(out.added).toBe(1);
    expect(out.synced).toBe(0);
    expect(harness.written.size).toBe(0);
    expect(harness.pinIndexCalls).toHaveLength(0);
  });

  // The teacher has not granted an offline token, so there is no way to read
  // their Drive roster. That is a skip, not a failure.
  it('skips a teacher with no offline grant without erroring', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1')],
        [up('s1', 'Ada'), up('s2', 'Grace')]
      ),
    ]);
    harness.grants.set('u1', false);

    const out = await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    expect(out.skippedNoGrant).toBe(1);
    expect(out.errors).toBe(0);
    expect(harness.written.size).toBe(0);
  });

  it('asks for a token once per teacher across their rosters', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1')],
        [up('s1', 'Ada')]
      ),
      classlinkRoster(
        'users/u1/rosters/r2',
        'u1',
        [student('Bo', '01', 's9')],
        [up('s9', 'Bo')]
      ),
    ]);
    const spy = vi.spyOn(harness.deps, 'getAccessToken');

    await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    expect(spy).toHaveBeenCalledTimes(1);
  });

  // Drive media uploads have no If-Match, so a teacher saving mid-merge would
  // otherwise be silently clobbered. Yield and retry tomorrow.
  it('skips the write when the Drive file changed mid-sync', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1')],
        [up('s1', 'Ada'), up('s2', 'Grace')]
      ),
    ]);
    // The teacher saved between our read and our write.
    harness.deps.getDriveVersion = () =>
      Promise.resolve('v2-teacher-just-saved');

    const out = await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    expect(out.conflicts).toBe(1);
    expect(out.synced).toBe(0);
    expect(harness.written.size).toBe(0);
  });

  // A truncated page reads as a mass departure of students who never left.
  // Both breakers can miss it, so it has to be refused before the reconcile.
  it('refuses to reconcile a possibly-truncated upstream list', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1'), student('Alan', '02', 's2')],
        [up('s1', 'Ada')]
      ),
    ]);
    harness.deps.fetchClassStudents = () =>
      Promise.resolve({ students: [up('s1', 'Ada')], complete: false });

    const out = await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    expect(out.skippedTruncated).toBe(1);
    expect(out.removed).toBe(0);
    expect(harness.written.size).toBe(0);
    expect(harness.updated.size).toBe(0);
  });

  it('records a blocked reconcile without writing', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1'), student('Alan', '02', 's2')],
        []
      ),
    ]);

    const out = await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    expect(out.blocked['empty-upstream']).toBe(1);
    expect(harness.written.size).toBe(0);
  });

  it('skips a roster that has no Drive file', async () => {
    harness = buildHarness([
      classlinkRoster('users/u1/rosters/r1', 'u1', [], [up('s1', 'Ada')]),
    ]);
    harness.db.collectionGroup = (() => {
      const q = {
        where: () => q,
        orderBy: () => q,
        limit: () => q,
        startAfter: () => q,
        get: () =>
          Promise.resolve({
            empty: false,
            size: 1,
            docs: [
              {
                ref: {
                  path: 'users/u1/rosters/r1',
                  parent: { parent: { id: 'u1' } },
                  update: vi.fn(),
                },
                data: () => ({ classlinkClassId: 'c1', driveFileId: null }),
              },
            ],
          }),
      };
      return q;
    }) as never;

    const out = await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    expect(out.skippedNoFile).toBe(1);
    expect(out.errors).toBe(0);
  });

  // One teacher's broken Drive file must not abort the whole nightly run.
  it('counts a failing roster and continues to the next', async () => {
    harness = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1')],
        [up('s1', 'Ada'), up('s2', 'Grace')]
      ),
      classlinkRoster(
        'users/u2/rosters/r2',
        'u2',
        [student('Bo', '01', 's9')],
        [up('s9', 'Bo'), up('s8', 'Cy')]
      ),
    ]);
    const realRead = harness.deps.readRosterFile;
    harness.deps.readRosterFile = (t, f) =>
      f === 'file-users/u1/rosters/r1'
        ? Promise.reject(new Error('corrupt json'))
        : realRead(t, f);

    const out = await runClassLinkRosterSync(harness.db, harness.deps, ENABLED);

    expect(out.errors).toBe(1);
    expect(out.synced).toBe(1);
    expect(harness.written.has('file-users/u2/rosters/r2')).toBe(true);
  });
});

describe('runClassLinkRosterSync resume and blocked state', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  const three = () =>
    buildHarness(
      ['r1', 'r2', 'r3'].map((r, i) =>
        classlinkRoster(
          `users/u${i}/rosters/${r}`,
          `u${i}`,
          [student('Ada', '01', 's1')],
          [up('s1', 'Ada'), up('s2', 'Grace')]
        )
      )
    );

  const slowAfterFirst = (h: ReturnType<typeof three>) => {
    let t = 0;
    h.deps.now = () => t;
    const real = h.deps.fetchClassStudents;
    h.deps.fetchClassStudents = async (c, o) => {
      const out = await real(c, o);
      t += 9 * 60 * 1000;
      return out;
    };
  };

  it('saves a cursor when the time budget runs out and continues from it next run', async () => {
    const h = three();
    slowAfterFirst(h);

    const first = await runClassLinkRosterSync(h.db, h.deps, ENABLED);
    expect(first.scanned).toBe(1);
    expect(first.resumePending).toBe(true);
    expect(h.cursorWrites.at(-1)).toEqual({
      classId: 'class-users/u0/rosters/r1',
      path: 'users/u0/rosters/r1',
    });

    h.deps.now = () => 1_000_000;
    const second = await runClassLinkRosterSync(h.db, h.deps, ENABLED);
    expect(second.scanned).toBe(2);
    expect(h.upstreamFetches).toContain('class-users/u2/rosters/r3');
    expect(second.resumePending).toBe(false);
    expect(h.cursorWrites.at(-1)).toEqual(admin.firestore.FieldValue.delete());
  });

  it('wraps to the top after the tail and stops where the last run stopped', async () => {
    const h = three();
    h.setCursor({
      classId: 'class-users/u1/rosters/r2',
      path: 'users/u1/rosters/r2',
    });

    const out = await runClassLinkRosterSync(h.db, h.deps, ENABLED);

    expect(h.upstreamFetches).toEqual([
      'class-users/u2/rosters/r3',
      'class-users/u0/rosters/r1',
    ]);
    expect(out.scanned).toBe(2);
    expect(out.resumePending).toBe(false);
    expect(h.cursorWrites.at(-1)).toEqual(admin.firestore.FieldValue.delete());
  });

  it('syncs the whole list again when the saved cursor sits on the last roster', async () => {
    const h = three();
    h.setCursor({
      classId: 'class-users/u2/rosters/r3',
      path: 'users/u2/rosters/r3',
    });

    const out = await runClassLinkRosterSync(h.db, h.deps, ENABLED);

    expect(out.scanned).toBe(2);
    expect(h.upstreamFetches).toEqual([
      'class-users/u0/rosters/r1',
      'class-users/u1/rosters/r2',
    ]);
  });

  it('ignores a cursor whose path is not a document path', async () => {
    const h = three();
    h.setCursor({ classId: 'x', path: 'users/u1/rosters' });

    const out = await runClassLinkRosterSync(h.db, h.deps, ENABLED);

    expect(out.scanned).toBe(3);
  });

  it('does not use or move the cursor in dry run', async () => {
    const h = three();
    h.setCursor({ classId: 'x', path: 'users/u0/rosters/r1' });

    const out = await runClassLinkRosterSync(h.db, h.deps, {
      enabled: true,
      dryRun: true,
    });

    expect(out.scanned).toBe(3);
    expect(h.cursorWrites).toHaveLength(0);
  });

  it('ignores a malformed cursor and scans from the start', async () => {
    const h = three();
    h.setCursor('garbage');

    const out = await runClassLinkRosterSync(h.db, h.deps, ENABLED);

    expect(out.scanned).toBe(3);
  });

  it('stores why a roster was blocked, and clears it after a good sync', async () => {
    const h = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1'), student('Alan', '02', 's2')],
        []
      ),
    ]);

    await runClassLinkRosterSync(h.db, h.deps, ENABLED);

    expect(h.updated.get('users/u1/rosters/r1')).toEqual({
      classlinkSyncBlocked: { reason: 'empty-upstream', at: 1_000_000 },
    });
  });

  it('does not rewrite a blocked marker that already has the same reason', async () => {
    const r = classlinkRoster(
      'users/u1/rosters/r1',
      'u1',
      [student('Ada', '01', 's1'), student('Alan', '02', 's2')],
      []
    );
    r.data.classlinkSyncBlocked = { reason: 'empty-upstream', at: 1 };
    const h = buildHarness([r]);

    await runClassLinkRosterSync(h.db, h.deps, ENABLED);

    expect(h.updated.size).toBe(0);
  });

  it('does not store a blocked marker in dry run', async () => {
    const h = buildHarness([
      classlinkRoster(
        'users/u1/rosters/r1',
        'u1',
        [student('Ada', '01', 's1'), student('Alan', '02', 's2')],
        []
      ),
    ]);

    await runClassLinkRosterSync(h.db, h.deps, { enabled: true, dryRun: true });

    expect(h.updated.size).toBe(0);
  });

  it('clears an old blocked marker when the roster syncs cleanly', async () => {
    const r = classlinkRoster(
      'users/u1/rosters/r1',
      'u1',
      [student('Ada', '01', 's1')],
      [up('s1', 'Ada'), up('s2', 'Grace')]
    );
    r.data.classlinkSyncBlocked = { reason: 'mass-removal', at: 1 };
    const h = buildHarness([r]);

    await runClassLinkRosterSync(h.db, h.deps, ENABLED);

    expect(h.updated.get('users/u1/rosters/r1')?.classlinkSyncBlocked).toEqual(
      admin.firestore.FieldValue.delete()
    );
  });
});

// Firestore's cross-type order: bool < number < string < array < map.
const typeRank = (v: unknown): number =>
  typeof v === 'boolean'
    ? 1
    : typeof v === 'number'
      ? 2
      : typeof v === 'string'
        ? 3
        : Array.isArray(v)
          ? 4
          : 5;
const typedCompare = (a: unknown, b: unknown): number => {
  const r = typeRank(a) - typeRank(b);
  if (r !== 0) return r;
  const [x, y] =
    typeRank(a) === 5 ? [JSON.stringify(a), JSON.stringify(b)] : [a, b];
  return (x as string) < (y as string)
    ? -1
    : (x as string) > (y as string)
      ? 1
      : 0;
};

/** Replaces the harness query with one that orders and filters by Firestore's typed rules. */
function useTypedQuery(h: ReturnType<typeof buildHarness>) {
  const value = (d: (typeof h.docs)[number]): unknown =>
    (d.data() as Record<string, unknown>).classlinkClassId;
  const sorted = [...h.docs].sort(
    (a, b) =>
      typedCompare(value(a), value(b)) || (a.ref.path < b.ref.path ? -1 : 1)
  );
  h.db.collectionGroup = (() => {
    let rows = sorted;
    let max = Infinity;
    const q = {
      where: (_f: string, op: string, v: unknown) => {
        if (op !== '>') throw new Error('unsupported op ' + op);
        rows = rows.filter(
          (d) =>
            typeRank(value(d)) === typeRank(v) && typedCompare(value(d), v) > 0
        );
        return q;
      },
      orderBy: () => q,
      limit: (n: number) => {
        max = n;
        return q;
      },
      startAfter: (v: unknown, ref: { path: string }) => {
        rows = rows.filter((d) => {
          const c = typedCompare(value(d), v);
          return c > 0 || (c === 0 && d.ref.path > ref.path);
        });
        return q;
      },
      get: () => {
        const page = rows.slice(0, max);
        return Promise.resolve({
          empty: page.length === 0,
          docs: page,
          size: page.length,
        });
      },
    };
    return q;
  }) as never;
}

describe('runClassLinkRosterSync with client-typed class ids', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  const real = (i: number, classId: string): FakeRoster => ({
    ...classlinkRoster(
      `users/t${i}/rosters/r`,
      `t${i}`,
      [student('Ada', '01', 's1')],
      [up('s1', 'Ada')]
    ),
    data: { classlinkClassId: classId, name: 'P1', origin: 'classlink' },
  });
  const junk = (i: number, classId: unknown): FakeRoster => ({
    ...classlinkRoster(`users/attacker/rosters/j${i}`, 'attacker', [], []),
    data: { classlinkClassId: classId },
  });

  it('visits every string-id roster once and never keeps a cursor from a non-string id', async () => {
    const realIds = Array.from({ length: 250 }, (_, i) =>
      i % 2 ? `A-${String(i).padStart(3, '0')}` : `${1000 + i}`
    );
    const rosters = [
      ...realIds.map((id, i) => real(i, id)),
      ...Array.from({ length: 120 }, (_, i) => junk(i, true)),
      ...Array.from({ length: 60 }, (_, i) => junk(200 + i, i)),
      ...Array.from({ length: 30 }, (_, i) => junk(300 + i, { m: i })),
      ...Array.from({ length: 20 }, (_, i) => junk(400 + i, '')),
    ];
    const h = buildHarness(rosters);
    h.taught.set('attacker', null);
    useTypedQuery(h);

    const out = await runClassLinkRosterSync(h.db, h.deps, ENABLED);

    expect([...h.upstreamFetches].sort()).toEqual([...realIds].sort());
    expect(out.synced).toBe(250);
    expect(out.resumePending).toBe(false);
    for (const c of h.cursorWrites) {
      if (c && typeof c === 'object' && 'classId' in c) {
        expect(realIds).toContain(c.classId);
      }
    }
  });

  it('reaches a real roster behind more than a run of string-id docs from an unconfirmed owner', async () => {
    const rosters = [
      ...Array.from({ length: 700 }, (_, i) =>
        junk(i, `0-junk-${String(i).padStart(4, '0')}`)
      ),
      real(1, 'Z-REAL'),
    ];
    const h = buildHarness(rosters);
    h.taught.set('attacker', null);
    useTypedQuery(h);

    const out = await runClassLinkRosterSync(h.db, h.deps, ENABLED);

    expect(h.upstreamFetches).toEqual(['Z-REAL']);
    expect(out.synced).toBe(1);
    expect(out.skippedNotTeacher).toBe(700);
    expect(out.resumePending).toBe(false);
  });

  it('still stops at the per-run cap of confirmed rosters', async () => {
    const h = buildHarness(
      Array.from({ length: 520 }, (_, i) =>
        real(i, `C-${String(i).padStart(4, '0')}`)
      )
    );
    useTypedQuery(h);

    const out = await runClassLinkRosterSync(h.db, h.deps, ENABLED);

    expect(out.synced).toBe(500);
    expect(out.resumePending).toBe(true);
    expect(h.cursorWrites.at(-1)).toEqual({
      classId: 'C-0499',
      path: 'users/t499/rosters/r',
    });
  });
});

describe('parseRosterFileBody', () => {
  it('reads the v2 envelope', () => {
    const out = parseRosterFileBody({
      version: 2,
      students: [student('Ada', '01')],
      groups: [{ id: 'g', name: 'n', studentIds: [] }],
    });
    expect(out.students).toHaveLength(1);
    expect(out.groups).toHaveLength(1);
  });

  it('reads a legacy bare student array', () => {
    const out = parseRosterFileBody([student('Ada', '01')]);
    expect(out.students).toHaveLength(1);
  });

  it('throws on an unrecognized payload', () => {
    expect(() => parseRosterFileBody({ nope: true })).toThrow();
  });
});

describe('readSyncSettings', () => {
  const dbWith = (data: Record<string, unknown> | undefined) =>
    ({
      doc: () => ({ get: () => Promise.resolve({ data: () => data }) }),
    }) as unknown as admin.firestore.Firestore;

  it('runs live when the settings doc is missing', async () => {
    expect(await readSyncSettings(dbWith(undefined))).toEqual({
      enabled: true,
      dryRun: false,
    });
  });

  it('stops only on a literal enabled false', async () => {
    expect((await readSyncSettings(dbWith({ enabled: false }))).enabled).toBe(
      false
    );
    expect((await readSyncSettings(dbWith({ enabled: 'no' }))).enabled).toBe(
      true
    );
  });

  it('dry runs only on a literal dryRun true', async () => {
    expect((await readSyncSettings(dbWith({ dryRun: true }))).dryRun).toBe(
      true
    );
    expect((await readSyncSettings(dbWith({ dryRun: 'yes' }))).dryRun).toBe(
      false
    );
  });
});
