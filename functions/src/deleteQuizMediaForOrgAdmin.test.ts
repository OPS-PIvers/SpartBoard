// Unit tests for the org-admin media review + compliance delete (Brief 4.1).
//
// Firestore is a small in-memory fake; Drive and Storage are injected stubs,
// so only the decisions the brief specifies are under test.

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  auth: vi.fn(() => ({ getUser: vi.fn() })),
  storage: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { delete: () => ({ __delete: true }) },
    FieldPath: { documentId: () => '__name__' },
  }),
}));

vi.mock('firebase-functions/v2/https', () => {
  class FakeHttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  }
  return {
    onCall: (_opts: unknown, handler: unknown) => handler,
    HttpsError: FakeHttpsError,
  };
});

vi.mock('firebase-functions/params', () => ({
  defineSecret: (name: string) => ({ value: () => `secret:${name}` }),
}));

vi.mock('ffmpeg-static', () => ({ default: '/usr/bin/ffmpeg' }));
vi.mock('fluent-ffmpeg', () => ({
  default: Object.assign(vi.fn(), { setFfmpegPath: vi.fn() }),
}));
vi.mock('./functionsInit', () => ({}));
vi.mock('./googleOAuth', () => ({
  refreshGoogleAccessTokenForUid: vi.fn(),
}));
vi.mock('./studentAssignmentTargets', () => ({
  loadTargetDirectory: vi.fn(),
  uidForRef: () => 'uid',
}));
vi.mock('./classlinkShared', () => ({
  ALLOWED_ORIGINS: [],
  normalizeEmailDomain: (email: string) => `@${email.split('@')[1]}`,
  resolveOrgIdForDomain: vi.fn(() => Promise.resolve(null)),
}));
vi.mock('./secrets', () => {
  const secret = (name: string) => ({ value: () => `secret:${name}` });
  return {
    CLASSLINK_CLIENT_ID: secret('cid'),
    CLASSLINK_CLIENT_SECRET: secret('csecret'),
    CLASSLINK_TENANT_URL: secret('tenant'),
    STUDENT_PSEUDONYM_HMAC_SECRET: secret('hmac'),
    GOOGLE_OAUTH_CLIENT_ID: secret('gid'),
  };
});

import {
  assertOrgMediaAdmin,
  buildQuestionTextMap,
  buildRowsForResponse,
  NO_KEPT_PAGE_PROOF,
  callerEmailFrom,
  aggregateTakeStatus,
  collectQuestionArtifacts,
  deleteOrgQuizMediaSets,
  finishStuckMediaDelete,
  KEPT_PAGES_QUESTION_ID,
  listOrgQuizMedia,
  matchesDateWindow,
  truncateQuestionText,
  MAX_QUESTION_TEXT_CHARS,
  MAX_RESPONSES_SCANNED,
  MAX_KEPT_PAGE_SCANS_CHECKED,
  MAX_SCAN_READS_PER_CALL,
  MAX_UNPROVEN_SCANS_PER_RESPONSE,
  provenKeptPageIds,
  parseDeleteRequest,
  parseListRequest,
  type OrgMediaDeps,
} from './deleteQuizMediaForOrgAdmin';

const STUCK_AGE_MS = 2 * 60 * 60 * 1000;

// ── In-memory Firestore fake ───────────────────────────────────────────────

type Doc = Record<string, unknown>;

const isPlainObject = (v: unknown): v is Doc =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isDeleteSentinel = (v: unknown): boolean =>
  isPlainObject(v) && v.__delete === true;

function mergeInto(target: Doc, patch: Doc): Doc {
  const out: Doc = { ...target };
  for (const [key, value] of Object.entries(patch)) {
    if (isDeleteSentinel(value)) {
      delete out[key];
      continue;
    }
    if (isPlainObject(value) && isPlainObject(out[key])) {
      out[key] = mergeInto(out[key], value);
      continue;
    }
    out[key] = value;
  }
  return out;
}

type DocApi = {
  path: string;
  id: string;
  get: () => Promise<SnapshotApi>;
  collection: (name: string) => CollectionApi;
  set: (data: Doc, options?: { merge?: boolean }) => Promise<void>;
};

type SnapshotApi = {
  id: string;
  exists: boolean;
  data: () => Doc | undefined;
  get: (field: string) => unknown;
  ref: DocApi;
};

type CollectionApi = {
  where: (field: string, op: string, values: unknown) => CollectionApi;
  limit: (n?: number) => CollectionApi;
  get: () => Promise<{ docs: SnapshotApi[] }>;
  doc: (id: string) => DocApi;
};

function createFakeDb() {
  const docs = new Map<string, Doc>();
  const failReads = new Set<string>();

  const snapshot = (path: string): SnapshotApi => {
    const data = docs.get(path);
    return {
      id: path.split('/').pop() ?? '',
      exists: data !== undefined,
      data: () => data,
      get: (field: string) => data?.[field],
      ref: doc(path),
    };
  };

  const doc = (path: string): DocApi => ({
    path,
    id: path.split('/').pop() ?? '',
    get: () =>
      failReads.has(path)
        ? Promise.reject(new Error('unavailable'))
        : Promise.resolve(snapshot(path)),
    collection: (name: string) => collection(`${path}/${name}`),
    set: (data: Doc, options?: { merge?: boolean }) => {
      const prior = docs.get(path) ?? {};
      docs.set(path, options?.merge ? mergeInto(prior, data) : data);
      return Promise.resolve();
    },
  });

  const collection = (path: string): CollectionApi => {
    const childrenOf = (filter?: (d: Doc) => boolean) =>
      [...docs.entries()]
        .filter(([key]) => {
          if (!key.startsWith(`${path}/`)) return false;
          return key.slice(path.length + 1).split('/').length === 1;
        })
        .filter(([, data]) => (filter ? filter(data) : true))
        .map(([key]) => snapshot(key));
    const build = (filter?: (d: Doc) => boolean): CollectionApi => ({
      where: (field: string, _op: string, values: unknown) =>
        build((d) =>
          Array.isArray(values)
            ? values.includes(d[field])
            : d[field] === values
        ),
      limit: () => build(filter),
      get: () => Promise.resolve({ docs: childrenOf(filter) }),
      doc: (id: string) => doc(`${path}/${id}`),
    });
    return build();
  };

  const runTransaction = <T>(fn: (tx: unknown) => Promise<T>): Promise<T> =>
    fn({
      get: (ref: { path: string }) => Promise.resolve(snapshot(ref.path)),
      set: (
        ref: { path: string },
        data: Doc,
        options?: { merge?: boolean }
      ) => {
        // Firestore rejects a reserved or oversized map key with INVALID_ARGUMENT.
        for (const key of Object.keys(
          isPlainObject(data.artifactArchive) ? data.artifactArchive : {}
        ))
          if (/^__.*__$/.test(key) || Buffer.byteLength(key) > 1500)
            throw new Error('INVALID_ARGUMENT: invalid field name');
        const prior = docs.get(ref.path) ?? {};
        docs.set(ref.path, options?.merge ? mergeInto(prior, data) : data);
      },
    });

  // Every doc whose parent collection id is `name`, at any depth.
  const collectionGroup = (name: string) => {
    const build = (filters: [string, unknown][]) => ({
      where: (field: string, _op: string, value: unknown) =>
        build([...filters, [field, value]]),
      get: () =>
        Promise.resolve({
          docs: [...docs.entries()]
            .filter(([key, data]) => {
              const seg = key.split('/');
              return (
                seg.length % 2 === 0 &&
                seg[seg.length - 2] === name &&
                filters.every(([f, v]) => data[f] === v)
              );
            })
            .map(([key]) => {
              const seg = key.split('/');
              return {
                ...snapshot(key),
                ref: {
                  path: key,
                  parent: { parent: { id: seg[seg.length - 3] } },
                },
              };
            }),
        }),
    });
    return build([]);
  };

  return {
    docs,
    failReads,
    set: (path: string, data: Doc) => docs.set(path, data),
    doc,
    collection,
    collectionGroup,
    runTransaction,
  };
}

type FakeStore = ReturnType<typeof createFakeDb>;

// The fake implements only the Firestore surface these two callables touch.
const asFirestore = (db: FakeStore) =>
  db as unknown as import('./firebaseAdmin').firestore.Firestore;

const ORG = 'orono';

function seedOrg(db: FakeStore): void {
  db.set(`organizations/${ORG}/domains/x`, {
    domain: '@x.org',
    status: 'verified',
  });
  db.set(`organizations/${ORG}/members/admin@x.org`, {
    email: 'admin@x.org',
    roleId: 'domain_admin',
    uid: 'admin-uid',
  });
  db.set(`organizations/${ORG}/members/teacher@x.org`, {
    email: 'teacher@x.org',
    roleId: 'teacher',
    uid: 'teacher-uid',
  });
}

function seedResponse(db: FakeStore, overrides?: Doc): void {
  db.set('quiz_sessions/s1', {
    teacherUid: 'teacher-uid',
    quizTitle: 'Fractions',
  });
  db.set('quiz_sessions/s1/responses/r1', {
    studentUid: 'stu1',
    pin: '4821',
    answers: [
      {
        questionId: 'q1',
        takeIndex: 0,
        artifacts: [{ id: 'a1', kind: 'audio' }],
      },
      {
        questionId: 'q1',
        takeIndex: 1,
        artifacts: [{ id: 'a2', kind: 'audio' }],
      },
      { questionId: 'q2', artifacts: [{ id: 'b1', kind: 'audio' }] },
    ],
    artifactArchive: {
      a1: {
        archiveStatus: 'archived',
        driveFileId: 'drive-a1',
        archivedAt: 10,
      },
      a2: {
        archiveStatus: 'archived',
        driveFileId: 'drive-a2',
        archivedAt: 20,
      },
      b1: {
        archiveStatus: 'archived',
        driveFileId: 'drive-b1',
        archivedAt: 30,
      },
    },
    ...overrides,
  });
}

function makeDeps(
  db: FakeStore,
  overrides?: Partial<OrgMediaDeps>
): OrgMediaDeps {
  return {
    db: asFirestore(db),
    getAccessToken: vi.fn(() => Promise.resolve('token')),
    deleteDriveFile: vi.fn(() => Promise.resolve()),
    deleteStorageObject: vi.fn(() => Promise.resolve()),
    now: () => 1000,
    ...overrides,
  };
}

// ── Tests ─────────────────────────────────────────────────────────────────

describe('request parsing fails closed', () => {
  it('rejects a missing orgId', () => {
    expect(() => parseListRequest({})).toThrow();
    expect(() => parseDeleteRequest({ targets: [] })).toThrow();
  });

  it('rejects a target missing any identifier', () => {
    expect(() =>
      parseDeleteRequest({
        orgId: ORG,
        targets: [{ sessionId: 's1', responseKey: 'r1' }],
      })
    ).toThrow();
  });

  it('rejects path separators in identifiers', () => {
    expect(() =>
      parseDeleteRequest({
        orgId: ORG,
        targets: [
          { sessionId: 's1/../x', responseKey: 'r1', questionId: 'q1' },
        ],
      })
    ).toThrow();
  });
});

describe('callerEmailFrom', () => {
  it('rejects an unverified self-reported email (impostor org-admin claim)', () => {
    expect(() =>
      callerEmailFrom({ email: 'admin@x.org', email_verified: false })
    ).toThrow(/verified/i);
  });

  it('rejects a missing email_verified claim', () => {
    expect(() => callerEmailFrom({ email: 'admin@x.org' })).toThrow(
      /verified/i
    );
  });

  it('accepts a verified email', () => {
    expect(
      callerEmailFrom({ email: 'Admin@X.org', email_verified: true })
    ).toBe('admin@x.org');
  });
});

describe('assertOrgMediaAdmin', () => {
  let db: FakeStore;
  beforeEach(() => {
    db = createFakeDb();
    seedOrg(db);
  });

  it('rejects a non-admin member of the org', async () => {
    await expect(
      assertOrgMediaAdmin(asFirestore(db), ORG, 'teacher@x.org')
    ).rejects.toThrow(/administrator/i);
  });

  it('rejects a domain_admin of a different org', async () => {
    db.set('organizations/other/members/outsider@y.org', {
      roleId: 'domain_admin',
    });
    await expect(
      assertOrgMediaAdmin(asFirestore(db), ORG, 'outsider@y.org')
    ).rejects.toThrow(/not a member/i);
  });

  it('accepts a domain_admin of the target org', async () => {
    await expect(
      assertOrgMediaAdmin(asFirestore(db), ORG, 'admin@x.org')
    ).resolves.toBeUndefined();
  });

  it("refuses another district's own domain admin for its own district", async () => {
    db.set('organizations/lakeview/members/admin@lakeview.org', {
      roleId: 'domain_admin',
    });
    await expect(
      assertOrgMediaAdmin(asFirestore(db), 'lakeview', 'admin@lakeview.org')
    ).rejects.toThrow(/not authorized/i);
  });

  it('still lets a SpartBoard admin review another district', async () => {
    db.set('admins/super@x.org', {});
    await expect(
      assertOrgMediaAdmin(asFirestore(db), 'lakeview', 'super@x.org')
    ).resolves.toBeUndefined();
  });

  it('accepts a SpartBoard admin with no member doc', async () => {
    db.set('admins/super@x.org', {});
    await expect(
      assertOrgMediaAdmin(asFirestore(db), ORG, 'super@x.org')
    ).resolves.toBeUndefined();
  });

  // SECURITY: organizationMembersSync mirrors building_admin (not just
  // super_admin/domain_admin) into the SAME /admins/{email} collection, so
  // bare doc existence is not proof of site-wide authority. MEDIA_ADMIN_ROLE_IDS
  // deliberately excludes building_admin, but a building_admin of a totally
  // unrelated org still gets a doc at /admins/{email} — this must not bypass
  // the per-org role gate and reach another org's student media.
  it('rejects a building_admin of an unrelated org mirrored into /admins', async () => {
    db.set('admins/building@z.org', {
      roleId: 'building_admin',
      source: 'organizationMembersSync',
    });
    await expect(
      assertOrgMediaAdmin(asFirestore(db), ORG, 'building@z.org')
    ).rejects.toThrow(/not a member/i);
  });

  it('rejects a domain_admin mirrored from another org', async () => {
    db.set('admins/domain@z.org', {
      roleId: 'domain_admin',
      orgId: 'other-org',
      source: 'organizationMembersSync',
    });
    await expect(
      assertOrgMediaAdmin(asFirestore(db), ORG, 'domain@z.org')
    ).rejects.toThrow(/not a member/i);
  });

  it('accepts an operator-org domain_admin whose mirror was last stamped by another org', async () => {
    db.set('admins/both@x.org', {
      roleId: 'domain_admin',
      orgId: 'other-org',
      source: 'organizationMembersSync',
    });
    db.set('organizations/orono/members/both@x.org', {
      roleId: 'domain_admin',
      status: 'active',
    });
    await expect(
      assertOrgMediaAdmin(asFirestore(db), ORG, 'both@x.org')
    ).resolves.toBeUndefined();
  });

  it('accepts a domain_admin mirrored from the operator org', async () => {
    db.set('admins/domain@x.org', {
      roleId: 'domain_admin',
      orgId: 'orono',
      source: 'organizationMembersSync',
    });
    await expect(
      assertOrgMediaAdmin(asFirestore(db), ORG, 'domain@x.org')
    ).resolves.toBeUndefined();
  });
});

describe('listOrgQuizMedia', () => {
  let db: FakeStore;
  beforeEach(() => {
    db = createFakeDb();
    seedOrg(db);
    seedResponse(db);
  });

  it('groups takes by question and labels the student pseudonymously', async () => {
    const { rows } = await listOrgQuizMedia(
      { orgId: ORG },
      { db: asFirestore(db) }
    );
    const q1 = rows.find((r) => r.questionId === 'q1');
    expect(q1?.takes.map((t) => t.artifactId)).toEqual(['a1', 'a2']);
    expect(q1?.studentLabel).toBe('Pin 4821');
    expect(q1?.teacherEmail).toBe('teacher@x.org');
    expect(q1?.quizTitle).toBe('Fractions');
  });

  it('never returns sessions belonging to another org', async () => {
    db.set('quiz_sessions/s2', { teacherUid: 'stranger-uid' });
    db.set('quiz_sessions/s2/responses/r9', {
      studentUid: 'stu9',
      answers: [{ questionId: 'q1', artifacts: [{ id: 'z1', kind: 'audio' }] }],
      artifactArchive: { z1: { archiveStatus: 'archived', driveFileId: 'd' } },
    });
    const { rows } = await listOrgQuizMedia(
      { orgId: ORG },
      { db: asFirestore(db) }
    );
    expect(rows.every((r) => r.sessionId === 's1')).toBe(true);
  });

  it("never lists an invited teacher from another tenant's domain", async () => {
    db.set(`organizations/${ORG}/members/guest@victim.org`, {
      email: 'guest@victim.org',
      roleId: 'teacher',
      uid: 'teacher-uid',
    });
    db.set(`organizations/${ORG}/members/teacher@x.org`, {});
    const { rows, teachers } = await listOrgQuizMedia(
      { orgId: ORG },
      { db: asFirestore(db) }
    );
    expect(rows).toEqual([]);
    expect(teachers.map((t) => t.email)).toEqual(['admin@x.org']);
  });

  it('lists nothing on a domain another org also verified', async () => {
    db.set('organizations/other/domains/x', {
      domain: '@x.org',
      status: 'verified',
    });
    const { rows, teachers } = await listOrgQuizMedia(
      { orgId: ORG },
      { db: asFirestore(db) }
    );
    expect(rows).toEqual([]);
    expect(teachers).toEqual([]);
  });
});

describe('listOrgQuizMedia scan caps', () => {
  it('stops querying later teacher chunks once the response cap is hit', async () => {
    const db = createFakeDb();
    db.set(`organizations/${ORG}/domains/x`, {
      domain: '@x.org',
      status: 'verified',
    });
    for (let i = 0; i < 12; i++) {
      db.set(`organizations/${ORG}/members/t${i}@x.org`, {
        email: `t${i}@x.org`,
        roleId: 'teacher',
        uid: `uid-${i}`,
      });
    }
    db.set('quiz_sessions/big', { teacherUid: 'uid-0', quizTitle: 'Big' });
    for (let i = 0; i < MAX_RESPONSES_SCANNED; i++) {
      db.set(`quiz_sessions/big/responses/r${i}`, { studentUid: 's' });
    }
    db.set('quiz_sessions/after', { teacherUid: 'uid-0', quizTitle: 'After' });
    db.set('quiz_sessions/late', { teacherUid: 'uid-11', quizTitle: 'Late' });
    db.set('quiz_sessions/late/responses/r1', {
      studentUid: 'stu-late',
      answers: [{ questionId: 'q1', artifacts: [{ id: 'z1', kind: 'audio' }] }],
      artifactArchive: { z1: { archiveStatus: 'archived', driveFileId: 'd' } },
    });
    let sessionQueries = 0;
    const counting = {
      ...db,
      collection: (path: string) => {
        if (path === 'quiz_sessions') sessionQueries++;
        return db.collection(path);
      },
    };

    const { rows, truncated } = await listOrgQuizMedia(
      { orgId: ORG },
      { db: asFirestore(counting) }
    );
    expect(truncated).toBe(true);
    expect(sessionQueries).toBe(1);
    expect(rows).toEqual([]);
  });
});

describe('date window filter', () => {
  it('keeps unstamped rows for a "before X" query', () => {
    expect(matchesDateWindow(0, undefined, 500)).toBe(true);
    expect(matchesDateWindow(900, undefined, 500)).toBe(false);
    expect(matchesDateWindow(900, 500, undefined)).toBe(true);
    expect(matchesDateWindow(100, 500, undefined)).toBe(false);
  });
});

describe('collectQuestionArtifacts', () => {
  it('gathers every take and ignores inline text artifacts', () => {
    const answers = [
      { questionId: 'q1', artifacts: [{ id: 'a1', kind: 'audio' }] },
      {
        questionId: 'q1',
        artifacts: [
          { id: 'a2', kind: 'audio' },
          { id: 't1', kind: 'text' },
        ],
      },
    ];
    expect(collectQuestionArtifacts(answers, 'q1').map((a) => a.id)).toEqual([
      'a1',
      'a2',
    ]);
  });
});

describe('buildRowsForResponse', () => {
  it('omits questions with no media', () => {
    const rows = buildRowsForResponse(
      {
        sessionId: 's1',
        responseKey: 'r1',
        quizTitle: 'Q',
        teacherUid: 't',
        teacherEmail: 't@x.org',
        keptPages: NO_KEPT_PAGE_PROOF,
      },
      { answers: [{ questionId: 'q1', answer: 'text only' }] }
    );
    expect(rows).toEqual([]);
  });
});

describe('deleteOrgQuizMediaSets', () => {
  let db: FakeStore;
  beforeEach(() => {
    db = createFakeDb();
    seedOrg(db);
    seedResponse(db);
  });

  it("never deletes media of an invited teacher from another tenant's domain", async () => {
    db.set(`organizations/${ORG}/members/teacher@x.org`, {
      email: 'teacher@victim.org',
      roleId: 'teacher',
      uid: 'teacher-uid',
    });
    const deps = makeDeps(db);
    const { results } = await deleteOrgQuizMediaSets(
      {
        orgId: ORG,
        targets: [{ sessionId: 's1', responseKey: 'r1', questionId: 'q1' }],
        deletedBy: 'admin-uid',
      },
      deps
    );
    expect(results.every((r) => r.status !== 'deleted')).toBe(true);
    expect(deps.deleteDriveFile).not.toHaveBeenCalled();
  });

  it('deletes every take of the question, not just the latest', async () => {
    const deps = makeDeps(db);
    const { results } = await deleteOrgQuizMediaSets(
      {
        orgId: ORG,
        targets: [{ sessionId: 's1', responseKey: 'r1', questionId: 'q1' }],
        deletedBy: 'admin-uid',
      },
      deps
    );
    expect(results.map((r) => r.artifactId)).toEqual(['a1', 'a2']);
    expect(results.every((r) => r.status === 'deleted')).toBe(true);
    expect(deps.deleteDriveFile).toHaveBeenCalledTimes(2);
    // One token refresh for the teacher, not one per artifact.
    expect(deps.getAccessToken).toHaveBeenCalledTimes(1);
  });

  it('marks deleted takes without clearing driveFileId or the answers array', async () => {
    await deleteOrgQuizMediaSets(
      {
        orgId: ORG,
        targets: [{ sessionId: 's1', responseKey: 'r1', questionId: 'q1' }],
        deletedBy: 'admin-uid',
      },
      makeDeps(db)
    );
    const doc = db.docs.get('quiz_sessions/s1/responses/r1') as {
      artifactArchive: Record<string, Record<string, unknown>>;
      answers: unknown[];
    };
    expect(doc.artifactArchive.a1).toMatchObject({
      archiveStatus: 'deleted',
      driveFileId: 'drive-a1',
      deletedAt: 1000,
      deletedBy: 'admin-uid',
    });
    expect(doc.answers).toHaveLength(3);
    expect(doc.artifactArchive.b1?.archiveStatus).toBe('archived');
  });

  it('records delete-failed for a dead teacher token without blocking the batch', async () => {
    db.set('quiz_sessions/s2', {
      teacherUid: 'teacher2-uid',
      quizTitle: 'Other',
    });
    db.set(`organizations/${ORG}/members/teacher2@x.org`, {
      email: 'teacher2@x.org',
      roleId: 'teacher',
      uid: 'teacher2-uid',
    });
    db.set('quiz_sessions/s2/responses/r2', {
      studentUid: 'stu2',
      answers: [{ questionId: 'q1', artifacts: [{ id: 'c1', kind: 'audio' }] }],
      artifactArchive: {
        c1: { archiveStatus: 'archived', driveFileId: 'drive-c1' },
      },
    });
    const deps = makeDeps(db, {
      getAccessToken: vi.fn((uid: string) =>
        uid === 'teacher2-uid'
          ? Promise.reject(new Error('needs-consent: no refresh token stored'))
          : Promise.resolve('token')
      ),
    });
    const { results } = await deleteOrgQuizMediaSets(
      {
        orgId: ORG,
        targets: [
          { sessionId: 's2', responseKey: 'r2', questionId: 'q1' },
          { sessionId: 's1', responseKey: 'r1', questionId: 'q1' },
        ],
        deletedBy: 'admin-uid',
      },
      deps
    );
    const failed = results.find((r) => r.artifactId === 'c1');
    expect(failed?.status).toBe('failed');
    expect(failed?.error).toMatch(/disconnected/i);
    expect(
      results.filter((r) => r.status === 'deleted').map((r) => r.artifactId)
    ).toEqual(['a1', 'a2']);
    const failedDoc = db.docs.get('quiz_sessions/s2/responses/r2') as {
      artifactArchive: Record<string, Record<string, unknown>>;
    };
    expect(failedDoc.artifactArchive.c1).toMatchObject({
      archiveStatus: 'delete-failed',
      driveFileId: 'drive-c1',
      deleteAttemptedAt: 1000,
    });
  });

  it.each(['__reserved__', 'x'.repeat(1600)])(
    'skips a student-written artifact id Firestore rejects and still deletes the other takes',
    async (badId) => {
      seedResponse(db, {
        answers: [
          {
            questionId: 'q1',
            takeIndex: 0,
            artifacts: [
              { id: badId, kind: 'audio' },
              { id: 'a1', kind: 'audio' },
            ],
          },
          {
            questionId: 'q1',
            takeIndex: 1,
            artifacts: [{ id: 'a2', kind: 'audio' }],
          },
        ],
      });
      const { results } = await deleteOrgQuizMediaSets(
        {
          orgId: ORG,
          targets: [{ sessionId: 's1', responseKey: 'r1', questionId: 'q1' }],
          deletedBy: 'admin-uid',
        },
        makeDeps(db)
      );
      expect(results.map((r) => [r.artifactId, r.status])).toEqual([
        ['a1', 'deleted'],
        ['a2', 'deleted'],
      ]);
    }
  );

  it('records a throwing target as failed and still processes the rest of the batch', async () => {
    db.set('quiz_sessions/s3', { teacherUid: 'teacher-uid' });
    db.set('quiz_sessions/s3/responses/r3', { studentUid: 'stu3' });
    db.failReads.add('quiz_sessions/s3/responses/r3');
    const { results } = await deleteOrgQuizMediaSets(
      {
        orgId: ORG,
        targets: [
          { sessionId: 's3', responseKey: 'r3', questionId: 'q1' },
          { sessionId: 's1', responseKey: 'r1', questionId: 'q1' },
        ],
        deletedBy: 'admin-uid',
      },
      makeDeps(db)
    );
    expect(results[0]).toMatchObject({
      sessionId: 's3',
      status: 'failed',
      artifactId: '',
    });
    expect(
      results.filter((r) => r.status === 'deleted').map((r) => r.artifactId)
    ).toEqual(['a1', 'a2']);
  });

  it('records a take whose delete throws as failed and still deletes the next take', async () => {
    const deps = makeDeps(db);
    const original = db.runTransaction;
    let txCalls = 0;
    db.runTransaction = <T>(fn: (tx: unknown) => Promise<T>) =>
      ++txCalls === 1 ? Promise.reject(new Error('aborted')) : original(fn);
    const { results } = await deleteOrgQuizMediaSets(
      {
        orgId: ORG,
        targets: [{ sessionId: 's1', responseKey: 'r1', questionId: 'q1' }],
        deletedBy: 'admin-uid',
      },
      deps
    );
    expect(results.map((r) => [r.artifactId, r.status])).toEqual([
      ['a1', 'failed'],
      ['a2', 'deleted'],
    ]);
  });

  it('refuses a target whose session belongs to another org', async () => {
    db.set('quiz_sessions/s9', { teacherUid: 'stranger-uid' });
    const { results } = await deleteOrgQuizMediaSets(
      {
        orgId: ORG,
        targets: [{ sessionId: 's9', responseKey: 'r9', questionId: 'q1' }],
        deletedBy: 'admin-uid',
      },
      makeDeps(db)
    );
    expect(results[0]?.status).toBe('failed');
    expect(results[0]?.error).toMatch(/organization/i);
  });

  it('deletes a transit object keyed by the response key', async () => {
    db.set('quiz_sessions/s1/responses/pin-3-481920', {
      studentUid: 'stu1',
      answers: [
        {
          questionId: 'q1',
          artifacts: [
            {
              id: 'a1',
              kind: 'audio',
              storagePath: 'quiz_response_media/s1/pin-3-481920/a1.webm',
            },
          ],
        },
      ],
      artifactArchive: {
        a1: { archiveStatus: 'failed', storageCleanupPending: true },
      },
    });
    const deps = makeDeps(db);
    const { results } = await deleteOrgQuizMediaSets(
      {
        orgId: ORG,
        targets: [
          { sessionId: 's1', responseKey: 'pin-3-481920', questionId: 'q1' },
        ],
        deletedBy: 'admin-uid',
      },
      deps
    );
    expect(results[0]?.status).toBe('deleted');
    expect(deps.deleteStorageObject).toHaveBeenCalledWith(
      'quiz_response_media/s1/pin-3-481920/a1.webm'
    );
  });

  it('also deletes a surviving Storage transit object', async () => {
    db.set('quiz_sessions/s1/responses/r1', {
      studentUid: 'stu1',
      answers: [
        {
          questionId: 'q1',
          artifacts: [
            {
              id: 'a1',
              kind: 'audio',
              storagePath: 'quiz_response_media/s1/stu1/a1.webm',
            },
          ],
        },
      ],
      artifactArchive: {
        a1: { archiveStatus: 'failed', storageCleanupPending: true },
      },
    });
    const deps = makeDeps(db);
    const { results } = await deleteOrgQuizMediaSets(
      {
        orgId: ORG,
        targets: [{ sessionId: 's1', responseKey: 'r1', questionId: 'q1' }],
        deletedBy: 'admin-uid',
      },
      deps
    );
    expect(results[0]?.status).toBe('deleted');
    expect(deps.deleteStorageObject).toHaveBeenCalledWith(
      'quiz_response_media/s1/stu1/a1.webm'
    );
    const doc = db.docs.get('quiz_sessions/s1/responses/r1') as {
      artifactArchive: Record<string, Record<string, unknown>>;
      hasStuckArchive: boolean;
    };
    expect(doc.artifactArchive.a1?.storageCleanupPending).toBeUndefined();
    expect(doc.hasStuckArchive).toBe(false);
  });

  it('reports an already-deleted take without re-running the delete', async () => {
    // A realistic storagePath: the old guard let this row be deleted twice.
    db.set('quiz_sessions/s1/responses/r1', {
      studentUid: 'stu1',
      answers: [
        {
          questionId: 'q1',
          artifacts: [
            {
              id: 'a1',
              kind: 'audio',
              storagePath: 'quiz_response_media/s1/stu1/a1.webm',
            },
          ],
        },
      ],
      artifactArchive: {
        a1: {
          archiveStatus: 'deleted',
          driveFileId: 'drive-a1',
          deletedAt: 500,
          deletedBy: 'first-admin',
        },
      },
    });
    const deps = makeDeps(db);
    const { results } = await deleteOrgQuizMediaSets(
      {
        orgId: ORG,
        targets: [{ sessionId: 's1', responseKey: 'r1', questionId: 'q1' }],
        deletedBy: 'admin-uid',
      },
      deps
    );
    expect(results[0]?.status).toBe('already-deleted');
    expect(deps.deleteDriveFile).not.toHaveBeenCalled();
    expect(deps.deleteStorageObject).not.toHaveBeenCalled();
    const doc = db.docs.get('quiz_sessions/s1/responses/r1') as {
      artifactArchive: Record<string, Record<string, unknown>>;
    };
    expect(doc.artifactArchive.a1).toMatchObject({
      deletedAt: 500,
      deletedBy: 'first-admin',
    });
  });

  it('keeps the original deletedAt when a delete-failed take is retried', async () => {
    db.set('quiz_sessions/s1/responses/r1', {
      studentUid: 'stu1',
      answers: [{ questionId: 'q1', artifacts: [{ id: 'a1', kind: 'audio' }] }],
      artifactArchive: {
        a1: {
          archiveStatus: 'delete-failed',
          driveFileId: 'drive-a1',
          deletedAt: 500,
          deletedBy: 'first-admin',
        },
      },
    });
    await deleteOrgQuizMediaSets(
      {
        orgId: ORG,
        targets: [{ sessionId: 's1', responseKey: 'r1', questionId: 'q1' }],
        deletedBy: 'second-admin',
      },
      makeDeps(db)
    );
    const doc = db.docs.get('quiz_sessions/s1/responses/r1') as {
      artifactArchive: Record<string, Record<string, unknown>>;
    };
    expect(doc.artifactArchive.a1).toMatchObject({
      archiveStatus: 'deleted',
      deletedAt: 500,
      deletedBy: 'first-admin',
    });
  });

  it('tombstones a take whose archive is still syncing', async () => {
    db.set('quiz_sessions/s1/responses/r1', {
      studentUid: 'stu1',
      answers: [
        {
          questionId: 'q1',
          artifacts: [
            {
              id: 'a1',
              kind: 'audio',
              storagePath: 'quiz_response_media/s1/stu1/a1.webm',
            },
          ],
        },
      ],
      artifactArchive: {
        a1: { archiveStatus: 'syncing', archiveStartedAt: 5 },
      },
    });
    const deps = makeDeps(db);
    const { results } = await deleteOrgQuizMediaSets(
      {
        orgId: ORG,
        targets: [{ sessionId: 's1', responseKey: 'r1', questionId: 'q1' }],
        deletedBy: 'admin-uid',
      },
      deps
    );
    expect(results[0]?.status).toBe('deleted');
    expect(deps.deleteStorageObject).toHaveBeenCalledWith(
      'quiz_response_media/s1/stu1/a1.webm'
    );
    const doc = db.docs.get('quiz_sessions/s1/responses/r1') as {
      artifactArchive: Record<string, Record<string, unknown>>;
    };
    expect(doc.artifactArchive.a1).toMatchObject({
      archiveStatus: 'deleted',
      deletedAt: 1000,
      deletedBy: 'admin-uid',
    });
    expect(doc.artifactArchive.a1.driveFileId).toBeUndefined();
    expect(doc.artifactArchive.a1.archiveStartedAt).toBeUndefined();
  });

  it('deletes a driveFileId written after the call started', async () => {
    db.set('quiz_sessions/s1/responses/r1', {
      studentUid: 'stu1',
      answers: [{ questionId: 'q1', artifacts: [{ id: 'a1', kind: 'audio' }] }],
      artifactArchive: { a1: { archiveStatus: 'syncing' } },
    });
    let injected = false;
    const deps = makeDeps(db, {
      now: () => {
        if (!injected) {
          injected = true;
          // The in-flight archive finishes between the read and the claim.
          const doc = db.docs.get('quiz_sessions/s1/responses/r1') as {
            artifactArchive: Record<string, Record<string, unknown>>;
          };
          doc.artifactArchive.a1 = {
            archiveStatus: 'archived',
            driveFileId: 'drive-late',
          };
        }
        return 1000;
      },
    });
    const { results } = await deleteOrgQuizMediaSets(
      {
        orgId: ORG,
        targets: [{ sessionId: 's1', responseKey: 'r1', questionId: 'q1' }],
        deletedBy: 'admin-uid',
      },
      deps
    );
    expect(results[0]?.status).toBe('deleted');
    expect(deps.deleteDriveFile).toHaveBeenCalledWith('token', 'drive-late');
    const doc = db.docs.get('quiz_sessions/s1/responses/r1') as {
      artifactArchive: Record<string, Record<string, unknown>>;
    };
    expect(doc.artifactArchive.a1).toMatchObject({
      archiveStatus: 'deleted',
      driveFileId: 'drive-late',
    });
  });
});

describe('two-phase delete claim', () => {
  let db: FakeStore;
  beforeEach(() => {
    db = createFakeDb();
    seedOrg(db);
    db.set('quiz_sessions/s1', {
      teacherUid: 'teacher-uid',
      quizTitle: 'Fractions',
    });
    db.set('quiz_sessions/s1/responses/r1', {
      studentUid: 'stu1',
      answers: [
        {
          questionId: 'q1',
          artifacts: [
            {
              id: 'a1',
              kind: 'audio',
              storagePath: 'quiz_response_media/s1/stu1/a1.webm',
            },
          ],
        },
      ],
      artifactArchive: {
        a1: { archiveStatus: 'archived', driveFileId: 'drive-a1' },
      },
    });
  });

  const runDelete = (deps: OrgMediaDeps, deletedBy = 'admin-uid') =>
    deleteOrgQuizMediaSets(
      {
        orgId: ORG,
        targets: [{ sessionId: 's1', responseKey: 'r1', questionId: 'q1' }],
        deletedBy,
      },
      deps
    );

  const entry = () =>
    (
      db.docs.get('quiz_sessions/s1/responses/r1') as {
        artifactArchive: Record<string, Record<string, unknown>>;
      }
    ).artifactArchive.a1;

  it('leaves the claim at deleting when the Drive delete never returns', async () => {
    await expect(
      runDelete(
        makeDeps(db, {
          deleteDriveFile: vi.fn(() => Promise.reject(new Error('timeout'))),
        })
      )
    ).resolves.toMatchObject({ results: [{ status: 'failed' }] });
    // The audit stamps stand and nothing claims the bytes are gone.
    expect(entry()).toMatchObject({
      archiveStatus: 'delete-failed',
      driveFileId: 'drive-a1',
      deletedAt: 1000,
      deletedBy: 'admin-uid',
    });
  });

  it('releases the claim when a step after it throws, so a retry can re-claim', async () => {
    const { results } = await runDelete(
      makeDeps(db, {
        getAccessToken: vi.fn(() => Promise.reject(new Error('token boom'))),
      })
    );
    expect(results[0]?.status).toBe('failed');
    expect(entry().archiveStatus).toBe('delete-failed');
    const retry = await runDelete(makeDeps(db));
    expect(retry.results[0]?.status).toBe('deleted');
  });

  it('still deletes the Storage copy when the Drive folder check refuses the file', async () => {
    const deps = makeDeps(db, {
      deleteDriveFile: vi.fn(() =>
        Promise.reject(new Error('not in the quiz archive folder'))
      ),
    });
    const { results } = await runDelete(deps);
    expect(results[0]?.status).toBe('failed');
    expect(results[0]?.error).toMatch(/Drive delete failed/);
    expect(deps.deleteStorageObject).toHaveBeenCalledWith(
      'quiz_response_media/s1/stu1/a1.webm'
    );
    expect(entry().archiveStatus).toBe('delete-failed');
  });

  it('never commits deleted while the physical delete is still in flight', async () => {
    let claimSeen: Record<string, unknown> | undefined;
    const deps = makeDeps(db, {
      deleteDriveFile: vi.fn(() => {
        claimSeen = { ...entry() };
        return Promise.reject(new Error('crashed mid-delete'));
      }),
    });
    await runDelete(deps);
    expect(claimSeen).toMatchObject({
      archiveStatus: 'deleting',
      deletedAt: 1000,
      deletedBy: 'admin-uid',
    });
  });

  it('lets a retry complete a stale deleting claim and keeps the first stamps', async () => {
    db.set('quiz_sessions/s1/responses/r1', {
      studentUid: 'stu1',
      answers: [
        {
          questionId: 'q1',
          artifacts: [
            {
              id: 'a1',
              kind: 'audio',
              storagePath: 'quiz_response_media/s1/stu1/a1.webm',
            },
          ],
        },
      ],
      artifactArchive: {
        a1: {
          archiveStatus: 'deleting',
          driveFileId: 'drive-a1',
          deletedAt: 10,
          deletedBy: 'first-admin',
          deleteAttemptedAt: 10,
        },
      },
    });
    const deps = makeDeps(db, { now: () => 10 + STUCK_AGE_MS });
    const { results } = await runDelete(deps, 'second-admin');
    expect(results[0]?.status).toBe('deleted');
    expect(deps.deleteDriveFile).toHaveBeenCalledWith('token', 'drive-a1');
    expect(deps.deleteStorageObject).toHaveBeenCalledWith(
      'quiz_response_media/s1/stu1/a1.webm'
    );
    expect(entry()).toMatchObject({
      archiveStatus: 'deleted',
      deletedAt: 10,
      deletedBy: 'first-admin',
    });
    expect(entry().deleteAttemptedAt).toBeUndefined();
  });

  it('skips a deleting claim that another call still owns', async () => {
    db.set('quiz_sessions/s1/responses/r1', {
      studentUid: 'stu1',
      answers: [{ questionId: 'q1', artifacts: [{ id: 'a1', kind: 'audio' }] }],
      artifactArchive: {
        a1: {
          archiveStatus: 'deleting',
          driveFileId: 'drive-a1',
          deletedAt: 900,
          deleteAttemptedAt: 900,
        },
      },
    });
    const deps = makeDeps(db);
    const { results } = await runDelete(deps);
    expect(results[0]?.status).toBe('skipped');
    expect(deps.deleteDriveFile).not.toHaveBeenCalled();
    expect(entry().archiveStatus).toBe('deleting');
  });
});

describe('finishStuckMediaDelete', () => {
  let db: FakeStore;
  const target = {
    sessionId: 's1',
    responseKey: 'r1',
    questionId: 'q1',
    artifactId: 'a1',
  };

  beforeEach(() => {
    db = createFakeDb();
    seedOrg(db);
    db.set('quiz_sessions/s1', { teacherUid: 'teacher-uid' });
  });

  const seedEntry = (archiveEntry: Record<string, unknown>) =>
    db.set('quiz_sessions/s1/responses/r1', {
      studentUid: 'stu1',
      answers: [
        {
          questionId: 'q1',
          artifacts: [
            {
              id: 'a1',
              kind: 'audio',
              storagePath: 'quiz_response_media/s1/stu1/a1.webm',
            },
          ],
        },
      ],
      artifactArchive: { a1: archiveEntry },
    });

  const entry = () =>
    (
      db.docs.get('quiz_sessions/s1/responses/r1') as {
        artifactArchive: Record<string, Record<string, unknown>>;
      }
    ).artifactArchive.a1;

  it('completes a claim the delete call abandoned', async () => {
    seedEntry({
      archiveStatus: 'deleting',
      driveFileId: 'drive-a1',
      deletedAt: 10,
      deletedBy: 'admin-uid',
      deleteAttemptedAt: 10,
    });
    const deps = makeDeps(db);
    await finishStuckMediaDelete(target, deps);
    expect(deps.deleteDriveFile).toHaveBeenCalledWith('token', 'drive-a1');
    expect(entry()).toMatchObject({
      archiveStatus: 'deleted',
      deletedAt: 10,
      deletedBy: 'admin-uid',
    });
  });

  it('deletes the orphaned Drive copy an archive left on a tombstone', async () => {
    seedEntry({
      archiveStatus: 'deleted',
      deletedAt: 10,
      deletedBy: 'admin-uid',
      orphanedDriveFileId: 'drive-orphan',
    });
    const deps = makeDeps(db);
    await finishStuckMediaDelete(target, deps);
    expect(deps.deleteDriveFile).toHaveBeenCalledWith('token', 'drive-orphan');
    // A settled tombstone keeps its status; only the residue clears.
    expect(entry().archiveStatus).toBe('deleted');
    expect(entry().orphanedDriveFileId).toBeUndefined();
  });

  it('throws and keeps the orphan when the sweep delete still fails', async () => {
    seedEntry({
      archiveStatus: 'deleted',
      deletedAt: 10,
      orphanedDriveFileId: 'drive-orphan',
    });
    const deps = makeDeps(db, {
      deleteDriveFile: vi.fn(() => Promise.reject(new Error('drive down'))),
    });
    await expect(finishStuckMediaDelete(target, deps)).rejects.toThrow(
      /drive down/
    );
    expect(entry().orphanedDriveFileId).toBe('drive-orphan');
  });
});

// ===========================================================================
// Question prompt projection (INT-A) — a raw questionId is unreadable in the
// console, so rows carry the prompt text the session already publishes.
// ===========================================================================

describe('question prompt projection', () => {
  it('collapses whitespace and truncates on a word boundary', () => {
    expect(truncateQuestionText('  Explain\n  your  reasoning ')).toBe(
      'Explain your reasoning'
    );
    const long =
      'Describe in your own words how the numerator and the denominator each change when you simplify a fraction completely';
    const cut = truncateQuestionText(long);
    expect(cut.length).toBeLessThanOrEqual(MAX_QUESTION_TEXT_CHARS + 1);
    expect(cut.endsWith('\u2026')).toBe(true);
    expect(cut.startsWith('Describe in your own words')).toBe(true);
  });

  it('skips questions with no id or no text', () => {
    expect(
      buildQuestionTextMap([
        { id: 'q1', text: 'Read aloud' },
        { id: '', text: 'orphan' },
        { id: 'q2' },
      ])
    ).toEqual({ q1: 'Read aloud' });
    expect(buildQuestionTextMap(undefined)).toEqual({});
  });

  it('projects the prompt onto each row, keeping the id', () => {
    const rows = buildRowsForResponse(
      {
        sessionId: 's1',
        responseKey: 'r1',
        quizTitle: 'Fractions',
        teacherUid: 't',
        teacherEmail: 't@x.org',
        questionTextById: { q1: 'Read the passage aloud' },
        keptPages: NO_KEPT_PAGE_PROOF,
      },
      {
        answers: [
          { questionId: 'q1', artifacts: [{ id: 'a1', kind: 'audio' }] },
        ],
        artifactArchive: {
          a1: { archiveStatus: 'archived', driveFileId: 'd' },
        },
      }
    );
    expect(rows[0].questionId).toBe('q1');
    expect(rows[0].questionText).toBe('Read the passage aloud');
  });

  it('omits questionText when the session no longer lists the question', async () => {
    const db = createFakeDb();
    seedOrg(db);
    seedResponse(db);
    db.set('quiz_sessions/s1', {
      teacherUid: 'teacher-uid',
      quizTitle: 'Fractions',
      publicQuestions: [{ id: 'q1', text: 'Read the passage aloud' }],
    });
    const { rows } = await listOrgQuizMedia(
      { orgId: ORG },
      { db: asFirestore(db) }
    );
    expect(rows.find((r) => r.questionId === 'q1')?.questionText).toBe(
      'Read the passage aloud'
    );
    expect(
      rows.find((r) => r.questionId === 'q2')?.questionText
    ).toBeUndefined();
  });
});

describe('handwriting crops', () => {
  let db: FakeStore;
  const CROP = 'paper_written_crops/teacher-uid/scan-1/4/q1.webp';
  beforeEach(() => {
    db = createFakeDb();
    seedOrg(db);
    db.set('quiz_sessions/s1', {
      teacherUid: 'teacher-uid',
      quizTitle: 'Essay',
    });
    db.set('quiz_sessions/s1/responses/r1/paperPrivate/q1', {
      scanId: 'scan-1',
    });
    db.set('quiz_sessions/s1/responses/r1', {
      studentUid: 'pseudo-1',
      pin: '4',
      paperSeat: 4,
      answers: [
        {
          questionId: 'q1',
          paperScanId: 'scan-1',
          artifacts: [
            {
              id: 'h1',
              slot: 'primary',
              kind: 'handwriting',
              storagePath: CROP,
              mimeType: 'image/webp',
              uploadState: 'uploaded',
            },
          ],
        },
      ],
      artifactArchive: {
        h1: { archiveStatus: 'awaiting-drive', awaitingDriveSince: 5 },
      },
    });
  });

  it('lists a crop held in Storage with its kind', async () => {
    const { rows } = await listOrgQuizMedia(
      { orgId: ORG },
      { db: asFirestore(db) }
    );
    expect(rows[0]?.takes).toEqual([
      {
        artifactId: 'h1',
        takeIndex: 0,
        kind: 'handwriting',
        archiveStatus: 'awaiting-drive',
        hasStorageObject: true,
        files: [
          {
            artifactId: 'h1',
            kind: 'handwriting',
            archiveStatus: 'awaiting-drive',
            hasStorageObject: true,
          },
        ],
      },
    ]);
  });

  it('deletes the crop under the session teacher prefix', async () => {
    const deps = makeDeps(db);
    const { results } = await deleteOrgQuizMediaSets(
      {
        orgId: ORG,
        targets: [{ sessionId: 's1', responseKey: 'r1', questionId: 'q1' }],
        deletedBy: 'admin-uid',
      },
      deps
    );
    expect(results[0]?.status).toBe('deleted');
    expect(deps.deleteStorageObject).toHaveBeenCalledWith(CROP);
    expect(deps.deleteDriveFile).not.toHaveBeenCalled();
  });

  it('never deletes a crop path under another teacher', async () => {
    const other = 'paper_written_crops/intruder/scan-1/4/q1.webp';
    const response = db.docs.get('quiz_sessions/s1/responses/r1') as Doc;
    const answers = response.answers as Doc[];
    (answers[0].artifacts as Doc[])[0].storagePath = other;
    const deps = makeDeps(db);
    await deleteOrgQuizMediaSets(
      {
        orgId: ORG,
        targets: [{ sessionId: 's1', responseKey: 'r1', questionId: 'q1' }],
        deletedBy: 'admin-uid',
      },
      deps
    );
    expect(deps.deleteStorageObject).not.toHaveBeenCalled();
  });

  it('never deletes another seat crop under the same teacher', async () => {
    const response = db.docs.get('quiz_sessions/s1/responses/r1') as Doc;
    const answers = response.answers as Doc[];
    (answers[0].artifacts as Doc[])[0].storagePath =
      'paper_written_crops/teacher-uid/scan-1/5/q1.webp';
    const deps = makeDeps(db);
    await deleteOrgQuizMediaSets(
      {
        orgId: ORG,
        targets: [{ sessionId: 's1', responseKey: 'r1', questionId: 'q1' }],
        deletedBy: 'admin-uid',
      },
      deps
    );
    expect(deps.deleteStorageObject).not.toHaveBeenCalled();
  });

  it('does not tombstone as deleted when a moved-seat crop is left in Storage', async () => {
    const response = db.docs.get('quiz_sessions/s1/responses/r1') as Doc;
    response.paperSeat = 5;
    const deps = makeDeps(db);
    const { results } = await deleteOrgQuizMediaSets(
      {
        orgId: ORG,
        targets: [{ sessionId: 's1', responseKey: 'r1', questionId: 'q1' }],
        deletedBy: 'admin-uid',
      },
      deps
    );
    expect(deps.deleteStorageObject).not.toHaveBeenCalled();
    expect(results[0]?.status).toBe('failed');
    const entry = (
      db.docs.get('quiz_sessions/s1/responses/r1') as {
        artifactArchive: Record<string, Record<string, unknown>>;
      }
    ).artifactArchive.h1;
    expect(entry.archiveStatus).toBe('delete-failed');
  });
});

describe('whiteboard takes (D21)', () => {
  let db: FakeStore;
  const wbPath = (id: string) => `quiz_response_media/s1/r1/${id}.json`;
  beforeEach(() => {
    db = createFakeDb();
    seedOrg(db);
    seedResponse(db, {
      answers: [
        {
          questionId: 'q1',
          takeIndex: 1,
          artifacts: [
            { id: 'w1-audio', kind: 'audio', slot: 'primary' },
            {
              id: 'w1-pic',
              kind: 'whiteboard',
              part: 'picture',
              slot: 'primary',
            },
            { id: 'w1-log', kind: 'whiteboard', part: 'log', slot: 'primary' },
          ],
        },
        {
          questionId: 'q1',
          takeIndex: 2,
          artifacts: [
            {
              id: 'w2-pic',
              kind: 'whiteboard',
              part: 'picture',
              slot: 'primary',
            },
            {
              id: 'w2-log',
              kind: 'whiteboard',
              part: 'log',
              slot: 'primary',
              storagePath: wbPath('w2-log'),
            },
          ],
        },
      ],
      artifactArchive: {
        'w1-audio': {
          archiveStatus: 'archived',
          driveFileId: 'd-w1a',
          archivedAt: 10,
        },
        'w1-pic': {
          archiveStatus: 'archived',
          driveFileId: 'd-w1p',
          archivedAt: 11,
        },
        'w1-log': {
          archiveStatus: 'archived',
          driveFileId: 'd-w1l',
          archivedAt: 12,
        },
        'w2-pic': {
          archiveStatus: 'archived',
          driveFileId: 'd-w2p',
          archivedAt: 20,
        },
        'w2-log': { archiveStatus: 'syncing' },
      },
    });
  });

  it('lists each take as one row however many files it has', async () => {
    const { rows } = await listOrgQuizMedia(
      { orgId: ORG },
      { db: asFirestore(db) }
    );
    const takes = rows[0]?.takes ?? [];
    expect(takes).toHaveLength(2);
    expect(takes[0]).toMatchObject({
      artifactId: 'w1-audio',
      takeIndex: 1,
      kind: 'whiteboard',
      archiveStatus: 'archived',
      archivedAt: 12,
    });
    expect(takes[0]?.files.map((f) => f.part ?? f.kind)).toEqual([
      'audio',
      'picture',
      'log',
    ]);
    // The unsettled log decides the take's status and keeps its transit object visible.
    expect(takes[1]).toMatchObject({
      takeIndex: 2,
      archiveStatus: 'syncing',
      hasStorageObject: true,
    });
  });

  it('deletes every file of every take from Drive and Storage together', async () => {
    const deps = makeDeps(db);
    const { results } = await deleteOrgQuizMediaSets(
      {
        orgId: ORG,
        targets: [{ sessionId: 's1', responseKey: 'r1', questionId: 'q1' }],
        deletedBy: 'admin-uid',
      },
      deps
    );
    expect(results.map((r) => [r.artifactId, r.status])).toEqual([
      ['w1-audio', 'deleted'],
      ['w1-pic', 'deleted'],
      ['w1-log', 'deleted'],
      ['w2-pic', 'deleted'],
      ['w2-log', 'deleted'],
    ]);
    expect(deps.deleteDriveFile).toHaveBeenCalledTimes(4);
    expect(deps.deleteStorageObject).toHaveBeenCalledWith(wbPath('w2-log'));
  });

  it('a failed file leaves its take retryable, and a retry finishes it', async () => {
    const failing = makeDeps(db, {
      deleteDriveFile: vi.fn((_t: string, id: string) =>
        id === 'd-w1p' ? Promise.reject(new Error('boom')) : Promise.resolve()
      ),
    });
    const target = { sessionId: 's1', responseKey: 'r1', questionId: 'q1' };
    await deleteOrgQuizMediaSets(
      { orgId: ORG, targets: [target], deletedBy: 'admin-uid' },
      failing
    );
    let { rows } = await listOrgQuizMedia(
      { orgId: ORG },
      { db: asFirestore(db) }
    );
    expect(rows[0]?.takes[0]).toMatchObject({
      archiveStatus: 'delete-failed',
      driveFileId: 'd-w1p',
    });
    expect(rows[0]?.takes[1]?.archiveStatus).toBe('deleted');

    const retry = makeDeps(db);
    const { results } = await deleteOrgQuizMediaSets(
      { orgId: ORG, targets: [target], deletedBy: 'admin-uid' },
      retry
    );
    expect(results.find((r) => r.artifactId === 'w1-pic')?.status).toBe(
      'deleted'
    );
    expect(retry.deleteDriveFile).toHaveBeenCalledTimes(1);
    ({ rows } = await listOrgQuizMedia(
      { orgId: ORG },
      { db: asFirestore(db) }
    ));
    expect(rows[0]?.takes.map((t) => t.archiveStatus)).toEqual([
      'deleted',
      'deleted',
    ]);
  });
});

describe('aggregateTakeStatus', () => {
  it('reads as the least-settled file', () => {
    expect(aggregateTakeStatus(['archived', 'deleted'])).toBe('archived');
    expect(aggregateTakeStatus(['deleted', 'delete-failed'])).toBe(
      'delete-failed'
    );
    expect(aggregateTakeStatus(['archived', 'awaiting-drive'])).toBe(
      'awaiting-drive'
    );
    expect(aggregateTakeStatus(['deleted', 'deleted'])).toBe('deleted');
    expect(aggregateTakeStatus([])).toBe('syncing');
  });
});

describe('kept scan pages', () => {
  let db: FakeStore;
  const LIVE = 'paper_pages/teacher-uid/scan-2/4/1.webp';
  const pagesTarget = {
    sessionId: 's1',
    responseKey: 'r1',
    questionId: KEPT_PAGES_QUESTION_ID,
  };
  beforeEach(() => {
    db = createFakeDb();
    seedOrg(db);
    db.set('quiz_sessions/s1', {
      teacherUid: 'teacher-uid',
      quizTitle: 'Quiz',
    });
    db.set('users/teacher-uid/paper_page_scans/scan-2', {
      seats: { 4: { sessionId: 's1', responseKey: 'r1' } },
    });
    db.set('quiz_sessions/s1/responses/r1', {
      studentUid: 'pseudo-1',
      pin: '4',
      answers: [],
      paperPages: [
        {
          id: 'pg_scan-2_1',
          slot: 'primary',
          kind: 'paper-page',
          storagePath: LIVE,
          uploadState: 'uploaded',
        },
      ],
      artifactArchive: {
        'pg_scan-2_1': { archiveStatus: 'awaiting-drive' },
        // An older scan's page: gone from paperPages, its Drive copy still filed.
        'pg_scan-1_2': {
          archiveStatus: 'archived',
          driveFileId: 'drive-old',
          archivedAt: 50,
        },
      },
    });
  });

  it('lists the live page and an older scan’s Drive copy as one pages row', async () => {
    const { rows } = await listOrgQuizMedia(
      { orgId: ORG },
      { db: asFirestore(db) }
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      questionId: KEPT_PAGES_QUESTION_ID,
      questionText: 'Scanned pages (paper)',
      studentLabel: 'Pin 4',
    });
    expect(
      rows[0].takes.map((t) => [t.artifactId, t.kind, t.takeIndex])
    ).toEqual([
      ['pg_scan-2_1', 'paper-page', 1],
      ['pg_scan-1_2', 'paper-page', 2],
    ]);
    expect(rows[0].takes[0].hasStorageObject).toBe(true);
    expect(rows[0].takes[1]).toMatchObject({
      driveFileId: 'drive-old',
      hasStorageObject: false,
    });
  });

  it('does not list a forged paperPages row the scan record never named', async () => {
    const response = db.docs.get('quiz_sessions/s1/responses/r1') as Doc;
    (response.paperPages as Doc[]).push({
      id: 'pg_scan-9_1',
      slot: 'primary',
      kind: 'paper-page',
      storagePath: 'paper_pages/teacher-uid/scan-9/4/1.webp',
      uploadState: 'uploaded',
    });
    const { rows } = await listOrgQuizMedia(
      { orgId: ORG },
      { db: asFirestore(db) }
    );
    expect(rows[0].takes.map((t) => t.artifactId)).toEqual([
      'pg_scan-2_1',
      'pg_scan-1_2',
    ]);
  });

  it('does not list a forged row that names a real scan with another seat’s path', async () => {
    const response = db.docs.get('quiz_sessions/s1/responses/r1') as Doc;
    (response.paperPages as Doc[]).push({
      id: 'pg_scan-2_2',
      slot: 'primary',
      kind: 'paper-page',
      storagePath: 'paper_pages/teacher-uid/scan-2/5/2.webp',
      uploadState: 'uploaded',
    });
    const { rows } = await listOrgQuizMedia(
      { orgId: ORG },
      { db: asFirestore(db) }
    );
    expect(rows[0].takes.map((t) => t.artifactId)).not.toContain('pg_scan-2_2');
  });

  it('does not claim or stamp a forged paperPages row when deleting the set', async () => {
    const response = db.docs.get('quiz_sessions/s1/responses/r1') as Doc;
    (response.paperPages as Doc[]).push({
      id: 'pg_scan-9_1',
      slot: 'primary',
      kind: 'paper-page',
      storagePath: 'paper_pages/teacher-uid/scan-9/4/1.webp',
      uploadState: 'uploaded',
    });
    const deps = makeDeps(db);
    const { results } = await deleteOrgQuizMediaSets(
      { orgId: ORG, targets: [pagesTarget], deletedBy: 'admin-uid' },
      deps
    );
    expect(results.map((r) => r.artifactId)).toEqual([
      'pg_scan-2_1',
      'pg_scan-1_2',
    ]);
    const archive = (db.docs.get('quiz_sessions/s1/responses/r1') as Doc)
      .artifactArchive as Record<string, Doc>;
    expect(archive['pg_scan-9_1']).toBeUndefined();
  });

  it('deletes the live page from Storage and the older copy from Drive', async () => {
    const deps = makeDeps(db);
    const { results } = await deleteOrgQuizMediaSets(
      { orgId: ORG, targets: [pagesTarget], deletedBy: 'admin-uid' },
      deps
    );
    expect(results.map((r) => [r.artifactId, r.status])).toEqual([
      ['pg_scan-2_1', 'deleted'],
      ['pg_scan-1_2', 'deleted'],
    ]);
    expect(deps.deleteStorageObject).toHaveBeenCalledWith(LIVE);
    expect(deps.deleteDriveFile).toHaveBeenCalledWith('token', 'drive-old');
    const archive = (db.docs.get('quiz_sessions/s1/responses/r1') as Doc)
      .artifactArchive as Record<string, Doc>;
    expect(archive['pg_scan-2_1'].archiveStatus).toBe('deleted');
    expect(archive['pg_scan-1_2'].archiveStatus).toBe('deleted');
  });

  it('leaves alone a page the scan lookup does not trace to this response', async () => {
    db.set('users/teacher-uid/paper_page_scans/scan-2', {
      seats: { 4: { sessionId: 's1', responseKey: 'someone-else' } },
    });
    const deps = makeDeps(db);
    const { results } = await deleteOrgQuizMediaSets(
      { orgId: ORG, targets: [pagesTarget], deletedBy: 'admin-uid' },
      deps
    );
    expect(results.map((r) => r.artifactId)).not.toContain('pg_scan-2_1');
    expect(deps.deleteStorageObject).not.toHaveBeenCalled();
  });

  it('lists a re-imported page’s Drive copy as unmatched and deletes only that copy', async () => {
    db.set('users/teacher-uid/paper_page_scans/scan-2', {
      seats: { 4: { sessionId: 's1', responseKey: 'someone-else' } },
    });
    const response = db.docs.get('quiz_sessions/s1/responses/r1') as Doc;
    (response.artifactArchive as Record<string, Doc>)['pg_scan-2_1'] = {
      archiveStatus: 'archived',
      driveFileId: 'drive-live',
      archivedAt: 60,
    };
    const { rows } = await listOrgQuizMedia(
      { orgId: ORG },
      { db: asFirestore(db) }
    );
    expect(rows[0].takes[0]).toMatchObject({
      artifactId: 'pg_scan-2_1',
      archiveStatus: 'unmatched',
      driveFileId: 'drive-live',
      hasStorageObject: false,
    });
    const deps = makeDeps(db);
    const { results } = await deleteOrgQuizMediaSets(
      { orgId: ORG, targets: [pagesTarget], deletedBy: 'admin-uid' },
      deps
    );
    expect(results.map((r) => [r.artifactId, r.status])).toEqual([
      ['pg_scan-2_1', 'deleted'],
      ['pg_scan-1_2', 'deleted'],
    ]);
    expect(deps.deleteDriveFile).toHaveBeenCalledWith('token', 'drive-live');
    expect(deps.deleteStorageObject).not.toHaveBeenCalledWith(LIVE);
  });

  it('holds back an archived page whose scan record cannot be read, without failing the rest', async () => {
    const response = db.docs.get('quiz_sessions/s1/responses/r1') as Doc;
    (response.artifactArchive as Record<string, Doc>)['pg_scan-2_1'] = {
      archiveStatus: 'archived',
      driveFileId: 'drive-live',
      archivedAt: 60,
    };
    db.failReads.add('users/teacher-uid/paper_page_scans/scan-2');
    const { rows } = await listOrgQuizMedia(
      { orgId: ORG },
      { db: asFirestore(db) }
    );
    expect(rows[0].takes.map((t) => t.artifactId)).toEqual(['pg_scan-1_2']);
    const deps = makeDeps(db);
    const { results } = await deleteOrgQuizMediaSets(
      { orgId: ORG, targets: [pagesTarget], deletedBy: 'admin-uid' },
      deps
    );
    expect(results.map((r) => [r.artifactId, r.status])).toEqual([
      ['pg_scan-2_1', 'failed'],
      ['pg_scan-1_2', 'deleted'],
    ]);
    expect(deps.deleteDriveFile).not.toHaveBeenCalledWith(
      'token',
      'drive-live'
    );
    expect(deps.deleteStorageObject).not.toHaveBeenCalled();
    const archive = (db.docs.get('quiz_sessions/s1/responses/r1') as Doc)
      .artifactArchive as Record<string, Doc>;
    expect(archive['pg_scan-2_1'].archiveStatus).toBe('archived');
  });

  it('keeps a stuck page delete for the next sweep while its scan record cannot be read', async () => {
    const response = db.docs.get('quiz_sessions/s1/responses/r1') as Doc;
    (response.artifactArchive as Record<string, Doc>)['pg_scan-2_1'] = {
      archiveStatus: 'deleting',
      driveFileId: 'drive-live',
      deletedAt: 1,
    };
    db.failReads.add('users/teacher-uid/paper_page_scans/scan-2');
    const deps = makeDeps(db);
    await expect(
      finishStuckMediaDelete(
        { ...pagesTarget, artifactId: 'pg_scan-2_1' },
        deps
      )
    ).rejects.toThrow(/could not be read/);
    expect(deps.deleteDriveFile).not.toHaveBeenCalled();
    expect(deps.deleteStorageObject).not.toHaveBeenCalled();
    const archive = (db.docs.get('quiz_sessions/s1/responses/r1') as Doc)
      .artifactArchive as Record<string, Doc>;
    expect(archive['pg_scan-2_1'].archiveStatus).toBe('deleting');
  });

  it('keeps a failed status on an unmatched page instead of reading Not matched', async () => {
    db.set('users/teacher-uid/paper_page_scans/scan-2', {
      seats: { 4: { sessionId: 's1', responseKey: 'someone-else' } },
    });
    const response = db.docs.get('quiz_sessions/s1/responses/r1') as Doc;
    (response.artifactArchive as Record<string, Doc>)['pg_scan-2_1'] = {
      archiveStatus: 'delete-failed',
      driveFileId: 'drive-live',
    };
    const { rows } = await listOrgQuizMedia(
      { orgId: ORG },
      { db: asFirestore(db) }
    );
    expect(rows[0].takes[0]).toMatchObject({
      artifactId: 'pg_scan-2_1',
      archiveStatus: 'delete-failed',
    });
  });

  it('finishes a stuck page delete through the sweep path', async () => {
    const response = db.docs.get('quiz_sessions/s1/responses/r1') as Doc;
    (response.artifactArchive as Record<string, Doc>)['pg_scan-2_1'] = {
      archiveStatus: 'deleting',
      deletedAt: 1,
    };
    const deps = makeDeps(db);
    await finishStuckMediaDelete(
      { ...pagesTarget, artifactId: 'pg_scan-2_1' },
      deps
    );
    expect(deps.deleteStorageObject).toHaveBeenCalledWith(LIVE);
  });

  it('records the claimed page path so a retry still deletes it after its scan record is gone', async () => {
    const deps = makeDeps(db);
    await deleteOrgQuizMediaSets(
      { orgId: ORG, targets: [pagesTarget], deletedBy: 'admin-uid' },
      makeDeps(db, {
        deleteStorageObject: vi.fn(() => Promise.reject(new Error('down'))),
      })
    );
    const response = db.docs.get('quiz_sessions/s1/responses/r1') as Doc;
    const entry = (response.artifactArchive as Record<string, Doc>)[
      'pg_scan-2_1'
    ];
    expect(entry.archiveStatus).toBe('delete-failed');
    expect(entry.claimedStoragePath).toBe(LIVE);
    entry.archiveStatus = 'deleting';
    db.docs.delete('users/teacher-uid/paper_page_scans/scan-2');
    await finishStuckMediaDelete(
      { ...pagesTarget, artifactId: 'pg_scan-2_1' },
      deps
    );
    expect(deps.deleteStorageObject).toHaveBeenCalledWith(LIVE);
    const done = (db.docs.get('quiz_sessions/s1/responses/r1') as Doc)
      .artifactArchive as Record<string, Doc>;
    expect(done['pg_scan-2_1'].archiveStatus).toBe('deleted');
    expect(done['pg_scan-2_1'].claimedStoragePath).toBeUndefined();
  });

  it('does not delete a claimed page path that a scan seat now gives to another response', async () => {
    const response = db.docs.get('quiz_sessions/s1/responses/r1') as Doc;
    (response.artifactArchive as Record<string, Doc>)['pg_scan-2_1'] = {
      archiveStatus: 'deleting',
      claimedStoragePath: LIVE,
      deletedAt: 1,
    };
    db.set('users/teacher-uid/paper_page_scans/scan-2', {
      seats: { 4: { sessionId: 's1', responseKey: 'someone-else' } },
    });
    const deps = makeDeps(db);
    await finishStuckMediaDelete(
      { ...pagesTarget, artifactId: 'pg_scan-2_1' },
      deps
    );
    expect(deps.deleteStorageObject).not.toHaveBeenCalled();
  });
});

describe('provenKeptPageIds read bounds', () => {
  const input = {
    teacherUid: 'teacher-uid',
    sessionId: 's1',
    responseKey: 'r1',
  };
  const forged = (n: number, offset = 0) => ({
    paperPages: Array.from({ length: n }, (_, i) => ({
      id: `pg_scan-${i + offset}_1`,
      kind: 'paper-page',
      storagePath: `paper_pages/teacher-uid/scan-${i + offset}/4/1.webp`,
    })),
  });
  const countingDb = () => {
    const reads = { count: 0 };
    const doc = (): unknown => ({
      collection: () => ({ doc }),
      get: () => {
        reads.count += 1;
        return Promise.resolve({ data: () => undefined });
      },
    });
    const db = { collection: () => ({ doc }) };
    return {
      db: db as unknown as Parameters<typeof provenKeptPageIds>[0],
      reads,
    };
  };

  it('reads a bounded number of scan records for thousands of forged rows', async () => {
    const { db, reads } = countingDb();
    const proof = await provenKeptPageIds(db, input, forged(5000), new Map());
    expect(reads.count).toBeLessThanOrEqual(MAX_UNPROVEN_SCANS_PER_RESPONSE);
    expect(MAX_UNPROVEN_SCANS_PER_RESPONSE).toBeLessThan(
      MAX_KEPT_PAGE_SCANS_CHECKED
    );
    expect(proof.proven.size).toBe(0);
  });

  it('stops reading scan records once one call hits its budget', async () => {
    const { db, reads } = countingDb();
    const cache = new Map<string, Promise<unknown>>();
    const responses =
      Math.ceil(MAX_SCAN_READS_PER_CALL / MAX_UNPROVEN_SCANS_PER_RESPONSE) + 5;
    for (let r = 0; r < responses; r++) {
      await provenKeptPageIds(db, input, forged(50, r * 50), cache);
    }
    expect(reads.count).toBe(MAX_SCAN_READS_PER_CALL);
  });
});
