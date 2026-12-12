/**
 * Tests for the student-identity callables in `studentIdentity.ts`.
 *
 * These are the PII-free auth paths for the ClassLink-via-Google SSO flow and
 * the PIN→SSO unification. They mint Firebase custom tokens, gate on
 * organization/domain membership, and bridge PIN joins onto the same HMAC
 * pseudonym uid an SSO login would produce — so the adversarial cases here pin
 * the security-critical invariants:
 *   - a custom token is minted ONLY after the domain gate (or a seeded test
 *     class / roster pin_index) authorizes the caller,
 *   - the exact custom-token claim shape (`studentRole`, `orgId`, `classIds`)
 *     stays in lockstep across studentLoginV1 / pinLoginV1,
 *   - student-role callers can never reach the teacher-only index rebuild,
 *   - malformed / unauthorized inputs fail closed with the documented code.
 *
 * The Admin SDK is replaced wholesale by a path-addressed Firestore mock
 * (`docStore`), `google-auth-library` and `axios` are stubbed so no network is
 * touched, and `./classlinkShared` (real HMAC pseudonym math) is left unmocked
 * so the uid/pseudonym assertions exercise the production derivation.
 */

/* eslint-disable @typescript-eslint/no-explicit-any,
   @typescript-eslint/no-unsafe-assignment,
   @typescript-eslint/no-unsafe-member-access,
   @typescript-eslint/no-unsafe-return,
   @typescript-eslint/require-await -- the hand-rolled Firestore/Auth mock
   trades exact SDK types for readability and its async mock methods return
   Promise-shaped values without awaiting, matching the async production APIs.
   Production code is type-checked against the real firebase-admin types
   separately. */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as CryptoJS from 'crypto-js';

// ── Hoisted mutable mock state ───────────────────────────────────────────────
// `vi.hoisted` guarantees this bag exists before the hoisted `vi.mock`
// factories below reference it, sidestepping TDZ pitfalls.
const h = vi.hoisted(() => ({
  secretValues: {
    classlinkClientId: 'cl-id',
    classlinkClientSecret: 'cl-secret',
    tenantUrl: 'https://tenant.example.com',
    hmacSecret: 'test-hmac-secret',
    googleClientId: 'google-client-id',
  },
  docStore: new Map<string, any>(),
  authUsers: new Map<
    string,
    {
      displayName?: string;
      email?: string;
      emailVerified?: boolean;
      disabled?: boolean;
      customClaims?: Record<string, unknown>;
    }
  >(),
  lastCustomToken: null as null | { uid: string; claims: unknown },
  failCustomToken: false,
  onMint: null as null | (() => void),
  authDown: false,
  getUsersCalls: [] as string[][],
  batchOps: [] as Array<{ type: 'set' | 'delete'; path: string; data?: any }>,
  // 'ok' | 'throw' | 'no-payload'
  verify: {
    behavior: 'ok',
    payload: {},
  },
  axiosGet: null as null | ((url: string, cfg?: unknown) => Promise<any>),
  // seedTeacher owners ClassLink knows; taught defaults to the classes of their own rosters.
  clTeachers: new Map<string, { uid: string; taught?: string[] }>(),
}));

vi.mock('./functionsInit', () => ({}));

vi.mock('./secrets', () => ({
  CLASSLINK_CLIENT_ID: { value: () => h.secretValues.classlinkClientId },
  CLASSLINK_CLIENT_SECRET: {
    value: () => h.secretValues.classlinkClientSecret,
  },
  CLASSLINK_TENANT_URL: { value: () => h.secretValues.tenantUrl },
  STUDENT_PSEUDONYM_HMAC_SECRET: { value: () => h.secretValues.hmacSecret },
  GOOGLE_OAUTH_CLIENT_ID: { value: () => h.secretValues.googleClientId },
}));

vi.mock('firebase-functions/v2/https', () => {
  class HttpsError extends Error {
    code: string;
    details: unknown;
    constructor(code: string, message: string, details?: unknown) {
      super(message);
      this.code = code;
      this.details = details;
      this.name = 'HttpsError';
    }
  }
  return {
    // Return the bare handler so tests invoke it directly.
    onCall: (_options: unknown, handler: unknown) => handler,
    HttpsError,
  };
});

vi.mock('google-auth-library', () => ({
  OAuth2Client: class {
    async verifyIdToken() {
      if (h.verify.behavior === 'throw') throw new Error('bad-token');
      return {
        getPayload: () =>
          h.verify.behavior === 'no-payload' ? null : h.verify.payload,
      };
    }
  },
}));

// Answers ClassLink's staff lookups for seedTeacher owners; null for anything else.
function seededTeacherReply(url: string, cfg?: unknown): unknown {
  const filter = (cfg as { params?: { filter?: string } })?.params?.filter;
  const byEmail = /^email='(.+)'$/.exec(filter ?? '');
  const t = byEmail && h.clTeachers.get(byEmail[1]);
  if (url.endsWith('/users') && t) {
    return {
      data: { users: [{ sourcedId: `TCH-${t.uid}`, role: 'teacher' }] },
    };
  }
  const cls = /\/users\/TCH-([^/]+)\/classes$/.exec(url);
  const owner = cls && [...h.clTeachers.values()].find((v) => v.uid === cls[1]);
  if (!owner) return null;
  const taught =
    owner.taught ??
    [...h.docStore]
      .filter(([k]) => k.startsWith(`users/${owner.uid}/rosters/`))
      .map(([, v]) => v.classlinkClassId);
  return { data: { classes: taught.map((sourcedId) => ({ sourcedId })) } };
}

vi.mock('axios', () => ({
  default: {
    get: (url: string, cfg?: unknown) => {
      const seeded = seededTeacherReply(url, cfg);
      if (seeded) return Promise.resolve(seeded);
      return h.axiosGet
        ? h.axiosGet(url, cfg)
        : Promise.reject(new Error('no axios handler configured'));
    },
    isAxiosError: () => false,
  },
}));

vi.mock('./firebaseAdmin', () => {
  const seg = (p: string) => p.split('/');
  const DELETE = { __delete: true };
  class FieldPath {
    segments: string[];
    constructor(...segments: string[]) {
      this.segments = segments;
    }
    static documentId() {
      return '__name__';
    }
  }

  const matches = (data: any, f: { f: string; op: string; v: unknown }) => {
    const val = data ? data[f.f] : undefined;
    if (f.op === '==') return val === f.v;
    if (f.op === 'in') return Array.isArray(f.v) && f.v.includes(val);
    if (f.op === 'array-contains')
      return Array.isArray(val) && val.includes(f.v);
    return false;
  };

  // Direct children of a collection path (docs one segment deeper).
  function childrenOf(collPath: string): Array<{ path: string; data: any }> {
    const out: Array<{ path: string; data: any }> = [];
    const prefix = collPath + '/';
    for (const [p, data] of h.docStore) {
      if (p.startsWith(prefix) && !p.slice(prefix.length).includes('/')) {
        out.push({ path: p, data });
      }
    }
    return out;
  }

  // Firestore orders documents by path, one segment at a time.
  const comparePaths = (a: string, b: string) => {
    const sa = seg(a);
    const sb = seg(b);
    for (let i = 0; i < Math.min(sa.length, sb.length); i++) {
      if (sa[i] !== sb[i]) return sa[i] < sb[i] ? -1 : 1;
    }
    return sa.length - sb.length;
  };

  // Every doc living in any collection named `name` (collectionGroup), in path order.
  function groupDocs(name: string): Array<{ path: string; data: any }> {
    const out: Array<{ path: string; data: any }> = [];
    for (const [p, data] of h.docStore) {
      const s = seg(p);
      if (s.length >= 2 && s[s.length - 2] === name)
        out.push({ path: p, data });
    }
    return out.sort((a, b) => comparePaths(a.path, b.path));
  }

  function makeSnap(path: string, data: any) {
    return {
      id: seg(path).pop(),
      exists: data !== undefined && data !== null,
      data: () => data,
      get: (field: string) => (data ? data[field] : undefined),
      ref: makeDocRef(path),
    };
  }

  function makeQuerySnap(items: Array<{ path: string; data: any }>) {
    return {
      empty: items.length === 0,
      size: items.length,
      docs: items.map((it) => makeSnap(it.path, it.data)),
    };
  }

  function makeQuery(
    items: Array<{ path: string; data: any }>,
    filters: Array<{ f: string; op: string; v: unknown }>,
    limitN?: number
  ): any {
    return {
      where: (f: string, op: string, v: unknown) =>
        makeQuery(items, [...filters, { f, op, v }], limitN),
      limit: (n: number) => makeQuery(items, filters, n),
      select: () => makeQuery(items, filters, limitN),
      orderBy: () => makeQuery(items, filters, limitN),
      startAfter: (last: { path?: string; ref?: { path: string } }) => {
        const after = last.ref?.path ?? last.path ?? '';
        return makeQuery(
          items.filter((it) => comparePaths(it.path, after) > 0),
          filters,
          limitN
        );
      },
      get: async () => {
        let res = items.filter((it) =>
          filters.every((fl) => matches(it.data, fl))
        );
        if (typeof limitN === 'number') res = res.slice(0, limitN);
        return makeQuerySnap(res);
      },
    };
  }

  function makeCollRef(collPath: string): any {
    const s = seg(collPath);
    return {
      _path: collPath,
      parent: s.length > 1 ? makeDocRef(s.slice(0, -1).join('/')) : null,
      doc: (id: string) => makeDocRef(collPath + '/' + id),
      where: (f: string, op: string, v: unknown) =>
        makeQuery(childrenOf(collPath), [{ f, op, v }]),
      limit: (n: number) => makeQuery(childrenOf(collPath), [], n),
      get: async () => makeQuerySnap(childrenOf(collPath)),
    };
  }

  function makeDocRef(path: string): any {
    const s = seg(path);
    return {
      _path: path,
      path,
      id: s[s.length - 1],
      parent: makeCollRef(s.slice(0, -1).join('/')),
      get: async () => makeSnap(path, h.docStore.get(path)),
      set: async (d: any, opts?: { merge?: boolean }) => {
        h.docStore.set(
          path,
          opts?.merge
            ? applyMerge(h.docStore.get(path) as Doc | undefined, d as Doc)
            : d
        );
      },
      update: async (...args: any[]) => {
        const cur = h.docStore.get(path);
        if (!cur) throw new Error('not-found');
        const next = structuredClone(cur);
        for (let i = 0; i < args.length; i += 2) {
          const parts: string[] = args[i].segments;
          let node = next;
          for (const part of parts.slice(0, -1)) node = node[part] ??= {};
          const leaf = parts[parts.length - 1];
          if (args[i + 1] === DELETE) delete node[leaf];
          else node[leaf] = args[i + 1];
        }
        h.docStore.set(path, next);
      },
      delete: async () => {
        h.docStore.delete(path);
      },
      collection: (name: string) => makeCollRef(path + '/' + name),
    };
  }

  // Resolves arrayUnion/arrayRemove sentinels against the doc being merged into.
  type Doc = Record<string, unknown>;
  type ArrOp = { __arr: 'union' | 'remove'; vals: unknown[] };
  const applyMerge = (cur: Doc | undefined, data: Doc): Doc => {
    const out: Doc = { ...(cur ?? {}) };
    for (const [k, v] of Object.entries(data)) {
      const op = v as ArrOp | null;
      if (v === DELETE) delete out[k];
      else if (op && typeof op === 'object' && op.__arr) {
        const base = Array.isArray(out[k]) ? (out[k] as unknown[]) : [];
        out[k] =
          op.__arr === 'union'
            ? [...new Set([...base, ...op.vals])]
            : base.filter((x) => !op.vals.includes(x));
      } else out[k] = v;
    }
    return out;
  };

  const db = {
    runTransaction: async (fn: (tx: any) => Promise<unknown>) =>
      fn({
        get: (ref: { get: () => Promise<unknown> }) => ref.get(),
        set: (
          ref: { _path: string },
          d: unknown,
          opts?: { merge?: boolean }
        ) => {
          h.docStore.set(
            ref._path,
            opts?.merge
              ? applyMerge(
                  h.docStore.get(ref._path) as Doc | undefined,
                  d as Doc
                )
              : d
          );
        },
      }),
    collection: (path: string) => makeCollRef(path),
    collectionGroup: (name: string) => makeQuery(groupDocs(name), []),
    doc: (path: string) => makeDocRef(path),
    batch: () => {
      const ops: Array<{ type: 'set' | 'delete'; path: string; data?: any }> =
        [];
      return {
        set: (ref: any, data: any, opts?: { merge?: boolean }) =>
          ops.push({
            type: 'set',
            path: ref._path,
            data: opts?.merge
              ? applyMerge(
                  h.docStore.get(ref._path as string) as Doc | undefined,
                  data as Doc
                )
              : data,
          }),
        delete: (ref: any) => ops.push({ type: 'delete', path: ref._path }),
        commit: async () => {
          for (const op of ops) {
            if (op.type === 'set') h.docStore.set(op.path, op.data);
            else h.docStore.delete(op.path);
          }
          h.batchOps.push(...ops);
        },
      };
    },
  };

  return {
    apps: [{ name: '[DEFAULT]' }],
    initializeApp: () => {},
    firestore: Object.assign(() => db, {
      Timestamp: { fromMillis: (ms: number) => ({ ms }) },
      FieldPath,
      FieldValue: {
        delete: () => DELETE,
        arrayUnion: (...vals: unknown[]) => ({ __arr: 'union', vals }),
        arrayRemove: (...vals: unknown[]) => ({ __arr: 'remove', vals }),
      },
    }),
    auth: () => ({
      createCustomToken: async (uid: string, claims: unknown) => {
        h.lastCustomToken = { uid, claims };
        h.onMint?.();
        if (h.failCustomToken) throw new Error('token-fail');
        return 'ct:' + uid;
      },
      getUsers: async (ids: Array<{ uid: string }>) => {
        if (h.authDown) throw new Error('auth outage');
        h.getUsersCalls.push(ids.map((i) => i.uid));
        return {
          users: ids
            .filter((i) => h.authUsers.has(i.uid))
            .map((i) => ({ uid: i.uid, ...h.authUsers.get(i.uid) })),
          notFound: ids.filter((i) => !h.authUsers.has(i.uid)),
        };
      },
      getUser: async (uid: string) => {
        if (h.authDown) throw new Error('auth outage');
        const u = h.authUsers.get(uid);
        if (!u)
          throw Object.assign(new Error('no-user'), {
            code: 'auth/user-not-found',
          });
        return u;
      },
    }),
  };
});

// Imported AFTER the mocks so the module picks them up. classlinkShared stays
// real so the pseudonym math below is the production derivation.
import {
  studentLoginV1,
  getAssignmentPseudonymV1,
  getPseudonymsForAssignmentV1,
  getStudentClassDirectoryV1,
  commitRosterPinIndexV1,
  pinLoginV1,
  loadTeacherClassIds,
  loadConfirmableTeacherClassIds,
  loadClassStudentIds,
  PIN_LOGIN_MAX_CALLERS_PER_STUDENT,
  PIN_LOGIN_SESSION_MAX_FAILURES,
  PIN_LOGIN_SESSION_MAX_DAILY_FAILURES,
  PIN_LOGIN_SESSION_HARD_DAILY_FAILURES,
  __resetRosterOwnerCache,
} from './studentIdentity';
import { studentFirstName } from './studentFirstName';
import { computeStudentUid, DEFAULT_CLASSLINK_ORG_ID } from './classlinkShared';
import * as admin from './firebaseAdmin';
import { __resetAiCallerGateCache } from './aiCallerGate';

// The onCall mock returns the raw handler, so each callable is invokable.
const callStudentLogin = studentLoginV1 as unknown as (req: {
  data: unknown;
}) => Promise<{ customToken: string; orgId: string; classCount: number }>;
const callGetPseudonym = getAssignmentPseudonymV1 as unknown as (req: {
  auth?: unknown;
  data: unknown;
}) => Promise<{ pseudonym: string }>;
const callPseudonymsForAssignment =
  getPseudonymsForAssignmentV1 as unknown as (req: {
    auth?: unknown;
    data: unknown;
  }) => Promise<{
    pseudonyms: Record<
      string,
      {
        studentUid: string;
        assignmentPseudonym: string;
        givenName: string;
        familyName: string;
        targetRefKey: string;
      }
    >;
    formerPseudonyms?: Record<
      string,
      { studentUid: string; givenName: string; familyName: string }
    >;
    skipped?: { ref: unknown; reason: string }[];
  }>;
const callDirectory = getStudentClassDirectoryV1 as unknown as (req: {
  auth?: unknown;
  data?: unknown;
}) => Promise<{ classes: any[]; customToken?: string; classIds?: string[] }>;
const callCommitIndex = commitRosterPinIndexV1 as unknown as (req: {
  auth?: unknown;
  data: unknown;
}) => Promise<any>;
const rawPinLogin = pinLoginV1 as unknown as (req: {
  auth?: unknown;
  data: unknown;
}) => Promise<any>;
const ANON_AUTH = {
  uid: 'anon-caller',
  token: { firebase: { sign_in_provider: 'anonymous' } },
};
// Both join flows sign in anonymously before bridging, so default to that.
const callPinLogin = (req: { auth?: unknown; data: unknown }) =>
  rawPinLogin('auth' in req ? req : { ...req, auth: ANON_AUTH });

const HMAC = 'test-hmac-secret';

function assignmentPseudonym(uid: string, assignmentId: string): string {
  return CryptoJS.HmacSHA256(`asn:${uid}:${assignmentId}`, HMAC).toString(
    CryptoJS.enc.Hex
  );
}

/** Assert a callable rejects with an HttpsError carrying `code`. */
async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toMatchObject({ code });
}

beforeEach(() => {
  __resetAiCallerGateCache();
  __resetRosterOwnerCache();
  h.docStore.clear();
  h.authUsers.clear();
  h.batchOps.length = 0;
  h.lastCustomToken = null;
  h.failCustomToken = false;
  h.onMint = null;
  h.authDown = false;
  h.getUsersCalls = [];
  h.secretValues = {
    classlinkClientId: 'cl-id',
    classlinkClientSecret: 'cl-secret',
    tenantUrl: 'https://tenant.example.com',
    hmacSecret: HMAC,
    googleClientId: 'google-client-id',
  };
  h.verify = {
    behavior: 'ok',
    payload: {
      email: 'kid@orono.k12.mn.us',
      email_verified: true,
    },
  };
  h.axiosGet = null;
  h.clTeachers.clear();
});

/** Seed a roster owner who is verified district staff in `org-orono` and a ClassLink teacher. */
function seedTeacher(uid: string, displayName?: string, taught?: string[]) {
  const email = `${uid}@orono.k12.mn.us`;
  h.clTeachers.set(email, { uid, taught });
  seedDomain('org-orono', '@orono.k12.mn.us');
  h.authUsers.set(uid, { displayName, email, emailVerified: true });
  h.docStore.set(`organizations/org-orono/members/${email}`, {
    roleId: 'teacher',
    status: 'active',
  });
}

/** Seed a verified domain doc so the org gate resolves to `orgId`. */
function seedDomain(orgId: string, domain: string) {
  h.docStore.set(`organizations/${orgId}/domains/d`, {
    domain,
    status: 'verified',
  });
}

// ─────────────────────────────────────────────────────────────────────────────
describe('studentLoginV1', () => {
  it('rejects a missing idToken with invalid-argument', async () => {
    await expectCode(callStudentLogin({ data: {} }), 'invalid-argument');
  });

  it('rejects when a required secret is unset (internal)', async () => {
    h.secretValues.hmacSecret = '';
    await expectCode(callStudentLogin({ data: { idToken: 'x' } }), 'internal');
  });

  it('rejects an unverifiable ID token with unauthenticated', async () => {
    h.verify.behavior = 'throw';
    await expectCode(
      callStudentLogin({ data: { idToken: 'x' } }),
      'unauthenticated'
    );
  });

  it('rejects a token whose email is not verified', async () => {
    h.verify.payload = { email: 'kid@orono.k12.mn.us', email_verified: false };
    await expectCode(
      callStudentLogin({ data: { idToken: 'x' } }),
      'unauthenticated'
    );
  });

  it('rejects a malformed email (no domain)', async () => {
    h.verify.payload = { email: 'kid', email_verified: true };
    await expectCode(
      callStudentLogin({ data: { idToken: 'x' } }),
      'unauthenticated'
    );
  });

  it('rejects an unregistered domain with permission-denied', async () => {
    // No domain doc seeded → resolveOrgIdForDomain returns null.
    await expectCode(
      callStudentLogin({ data: { idToken: 'x' } }),
      'permission-denied'
    );
    expect(h.lastCustomToken).toBeNull();
  });

  it('mints a test-bypass token without any OneRoster call when a testClasses doc matches', async () => {
    seedDomain('org-orono', '@orono.k12.mn.us');
    h.docStore.set('organizations/org-orono/testClasses/tc1', {
      memberEmails: ['kid@orono.k12.mn.us'],
    });
    // axiosGet stays null: if OneRoster were called it would throw.
    const res = await callStudentLogin({ data: { idToken: 'x' } });

    expect(res.orgId).toBe('org-orono');
    expect(res.classCount).toBe(1);
    expect(res.customToken).toBe(
      'ct:' +
        computeStudentUid(
          'test:kid@orono.k12.mn.us',
          HMAC,
          DEFAULT_CLASSLINK_ORG_ID
        )
    );
    expect(h.lastCustomToken?.claims).toEqual({
      studentRole: true,
      orgId: 'org-orono',
      classIds: ['tc1'],
      firstName: 'Student',
    });
  });

  it('mints an SSO token from the OneRoster student + classes lookup', async () => {
    seedDomain('org-orono', '@orono.k12.mn.us');
    h.docStore.set('users/t1/rosters/r1', { classlinkClassId: 'C1' });
    h.docStore.set('users/t2/rosters/r2', { classlinkClassId: 'C2' });
    seedTeacher('t1');
    seedTeacher('t2');
    h.axiosGet = async (url: string) => {
      if (url.includes('/classes'))
        return {
          data: { classes: [{ sourcedId: 'C1' }, { sourcedId: 'C2' }] },
        };
      if (url.endsWith('/users'))
        return { data: { users: [{ sourcedId: 'SID-1', role: 'student' }] } };
      throw new Error('unexpected url: ' + url);
    };

    const res = await callStudentLogin({ data: { idToken: 'x' } });

    expect(res.orgId).toBe('org-orono');
    expect(res.classCount).toBe(2);
    expect(h.lastCustomToken?.uid).toBe(
      computeStudentUid('SID-1', HMAC, DEFAULT_CLASSLINK_ORG_ID)
    );
    expect(h.lastCustomToken?.claims).toEqual({
      studentRole: true,
      orgId: 'org-orono',
      classIds: ['C1', 'C2'],
      sso: true,
      firstName: 'Student',
    });
  });

  it('keeps only roster-matched sections in the claim and records every section', async () => {
    seedDomain('org-orono', '@orono.k12.mn.us');
    h.docStore.set('users/t1/rosters/r1', { classlinkClassId: 'ENG' });
    h.docStore.set('users/t2/rosters/r2', { classlinkClassId: 'ENG' });
    h.docStore.set('users/t3/rosters/r3', { classlinkClassId: 'BIO' });
    for (const uid of ['t1', 't2', 't3']) seedTeacher(uid);
    h.axiosGet = async (url: string) => {
      if (url.includes('/classes'))
        return {
          data: {
            classes: [
              { sourcedId: 'HOMEROOM' },
              { sourcedId: 'ENG' },
              { sourcedId: 'LUNCH' },
              { sourcedId: 'BIO' },
            ],
          },
        };
      if (url.endsWith('/users'))
        return { data: { users: [{ sourcedId: 'SID-1', role: 'student' }] } };
      throw new Error('unexpected url: ' + url);
    };

    const res = await callStudentLogin({ data: { idToken: 'x' } });

    expect(res.classCount).toBe(2);
    expect(h.lastCustomToken?.claims).toEqual({
      studentRole: true,
      orgId: 'org-orono',
      classIds: ['ENG', 'BIO'],
      sso: true,
      firstName: 'Student',
    });
    const uid = computeStudentUid('SID-1', HMAC, DEFAULT_CLASSLINK_ORG_ID);
    expect(h.docStore.get(`student_sections/${uid}`)).toMatchObject({
      orgId: 'org-orono',
      sectionIds: ['HOMEROOM', 'ENG', 'LUNCH', 'BIO'],
    });
  });

  it('fills the 20-slot cap with matched sections only', async () => {
    seedDomain('org-orono', '@orono.k12.mn.us');
    const sections = Array.from({ length: 30 }, (_, i) => `S${i}`);
    seedTeacher('t');
    // Only the last 20 have rosters; the first 10 would have filled the old cap.
    for (const id of sections.slice(10)) {
      h.docStore.set(`users/t/rosters/${id}`, { classlinkClassId: id });
    }
    h.axiosGet = async (url: string) => {
      if (url.includes('/classes'))
        return {
          data: { classes: sections.map((sourcedId) => ({ sourcedId })) },
        };
      if (url.endsWith('/users'))
        return { data: { users: [{ sourcedId: 'SID-1', role: 'student' }] } };
      throw new Error('unexpected url: ' + url);
    };

    await callStudentLogin({ data: { idToken: 'x' } });
    expect((h.lastCustomToken?.claims as any).classIds).toEqual(
      sections.slice(10)
    );
  });

  it('leaves out classes whose only roster was written by a non-teacher', async () => {
    seedDomain('org-orono', '@orono.k12.mn.us');
    h.docStore.set('users/real/rosters/r1', { classlinkClassId: 'ENG' });
    h.docStore.set('users/anon/rosters/r2', { classlinkClassId: 'BIO' });
    seedTeacher('real');
    h.authUsers.set('anon', {});
    h.axiosGet = async (url: string) => {
      if (url.includes('/classes'))
        return {
          data: { classes: [{ sourcedId: 'ENG' }, { sourcedId: 'BIO' }] },
        };
      if (url.endsWith('/users'))
        return { data: { users: [{ sourcedId: 'SID-1', role: 'student' }] } };
      throw new Error('unexpected url: ' + url);
    };
    await callStudentLogin({ data: { idToken: 'x' } });
    expect((h.lastCustomToken?.claims as any).classIds).toEqual(['ENG']);
  });

  it('leaves out a section whose only roster is a staff account ClassLink does not list as its teacher', async () => {
    seedDomain('org-orono', '@orono.k12.mn.us');
    h.docStore.set('users/real/rosters/r1', { classlinkClassId: 'ENG' });
    h.docStore.set('users/staff/rosters/r2', { classlinkClassId: 'BIO' });
    seedTeacher('real');
    seedTeacher('staff', undefined, ['OTHER']);
    h.axiosGet = async (url: string) => {
      if (url.includes('/classes'))
        return {
          data: { classes: [{ sourcedId: 'ENG' }, { sourcedId: 'BIO' }] },
        };
      if (url.endsWith('/users'))
        return { data: { users: [{ sourcedId: 'SID-1', role: 'student' }] } };
      throw new Error('unexpected url: ' + url);
    };
    await callStudentLogin({ data: { idToken: 'x' } });
    expect((h.lastCustomToken?.claims as any).classIds).toEqual(['ENG']);
  });

  describe('when ClassLink cannot confirm a teacher', () => {
    const uid = () =>
      computeStudentUid('SID-1', HMAC, DEFAULT_CLASSLINK_ORG_ID);
    let teacherDown = false;
    const seed = () => {
      seedDomain('org-orono', '@orono.k12.mn.us');
      h.docStore.set('users/real/rosters/r1', { classlinkClassId: 'ENG' });
      h.docStore.set('users/flaky/rosters/r2', { classlinkClassId: 'BIO' });
      seedTeacher('real');
      // 'flaky' is staff whose ClassLink lookup can fail.
      h.authUsers.set('flaky', {
        email: 'flaky@orono.k12.mn.us',
        emailVerified: true,
      });
      teacherDown = false;
      h.axiosGet = async (url: string, cfg?: unknown) => {
        const filter = (cfg as { params?: { filter?: string } })?.params
          ?.filter;
        if (filter === "email='flaky@orono.k12.mn.us'") {
          if (teacherDown) throw new Error('429');
          return { data: { users: [{ sourcedId: 'FLK', role: 'teacher' }] } };
        }
        if (url.endsWith('/users/FLK/classes'))
          return { data: { classes: [{ sourcedId: 'BIO' }] } };
        if (url.endsWith('/users/SID-1/classes'))
          return {
            data: { classes: [{ sourcedId: 'ENG' }, { sourcedId: 'BIO' }] },
          };
        if (url.endsWith('/users'))
          return { data: { users: [{ sourcedId: 'SID-1', role: 'student' }] } };
        throw new Error('unexpected url: ' + url);
      };
    };
    const claim = () => (h.lastCustomToken?.claims as any).classIds;

    it('keeps a section from the last sign-in instead of dropping it', async () => {
      seed();
      await callStudentLogin({ data: { idToken: 'x' } });
      expect(claim()).toEqual(['ENG', 'BIO']);
      expect(h.docStore.get(`student_sections/${uid()}`)).toMatchObject({
        classIds: ['ENG', 'BIO'],
      });

      __resetRosterOwnerCache();
      teacherDown = true;
      await callStudentLogin({ data: { idToken: 'x' } });
      expect(claim()).toEqual(['ENG', 'BIO']);
    });

    it('never adds a section the last sign-in did not claim', async () => {
      seed();
      teacherDown = true;
      h.docStore.set(`student_sections/${uid()}`, {
        orgId: 'org-orono',
        sectionIds: ['ENG', 'BIO'],
        classIds: ['ENG'],
      });
      await callStudentLogin({ data: { idToken: 'x' } });
      expect(claim()).toEqual(['ENG']);
    });

    it('keeps an unconfirmed section on a first sign-in before any claim was recorded', async () => {
      seed();
      teacherDown = true;
      h.docStore.set(`student_sections/${uid()}`, {
        orgId: 'org-orono',
        sectionIds: ['ENG', 'BIO'],
      });
      await callStudentLogin({ data: { idToken: 'x' } });
      expect(claim()).toEqual(['ENG', 'BIO']);
    });

    it('drops a once-claimed section whose only owner has a class list too long to read', async () => {
      seed();
      h.docStore.set(`student_sections/${uid()}`, {
        orgId: 'org-orono',
        sectionIds: ['ENG', 'BIO'],
        classIds: ['ENG', 'BIO'],
      });
      const prev = h.axiosGet!;
      h.axiosGet = async (url: string, cfg?: unknown) =>
        url.endsWith('/users/FLK/classes')
          ? {
              data: {
                classes: Array.from({ length: 200 }, (_, i) => ({
                  sourcedId: i === 0 ? 'BIO' : `C${i}`,
                })),
              },
            }
          : prev(url, cfg);
      await callStudentLogin({ data: { idToken: 'x' } });
      expect(claim()).toEqual(['ENG']);
    });

    it('keeps a section the directory re-minted when the next sign-in hits a blip', async () => {
      seed();
      h.docStore.delete('users/flaky/rosters/r2');
      await callStudentLogin({ data: { idToken: 'x' } });
      expect(claim()).toEqual(['ENG']);

      // The teacher imports BIO mid-day; the directory picks it up.
      h.docStore.set('users/flaky/rosters/r2', { classlinkClassId: 'BIO' });
      const res = await callDirectory({
        auth: {
          uid: uid(),
          token: {
            studentRole: true,
            classIds: ['ENG'],
            orgId: 'org-orono',
            sso: true,
          },
        },
      });
      expect(res.classIds).toEqual(['ENG', 'BIO']);
      expect(h.docStore.get(`student_sections/${uid()}`)).toMatchObject({
        sectionIds: ['ENG', 'BIO'],
        classIds: ['ENG', 'BIO'],
      });

      __resetRosterOwnerCache();
      teacherDown = true;
      await callStudentLogin({ data: { idToken: 'x' } });
      expect(claim()).toEqual(['ENG', 'BIO']);
    });

    it('asks ClassLink again after a short wait rather than holding the failure for five minutes', async () => {
      seed();
      teacherDown = true;
      h.docStore.set(`student_sections/${uid()}`, {
        orgId: 'org-orono',
        sectionIds: ['ENG', 'BIO'],
        classIds: ['ENG'],
      });
      const now = Date.now();
      const spy = vi.spyOn(Date, 'now').mockReturnValue(now);
      try {
        await callStudentLogin({ data: { idToken: 'x' } });
        expect(claim()).toEqual(['ENG']);
        teacherDown = false;
        spy.mockReturnValue(now + 20_000);
        await callStudentLogin({ data: { idToken: 'x' } });
        expect(claim()).toEqual(['ENG', 'BIO']);
      } finally {
        spy.mockRestore();
      }
    });
  });

  it('keeps a class whose real roster sorts after a doc flood', async () => {
    seedDomain('org-orono', '@orono.k12.mn.us');
    for (let i = 0; i < 600; i++) {
      h.docStore.set(`users/0anon/rosters/r${i}`, { classlinkClassId: 'ENG' });
    }
    h.authUsers.set('0anon', {});
    h.docStore.set('users/real/rosters/r1', { classlinkClassId: 'ENG' });
    seedTeacher('real');
    h.axiosGet = async (url: string) => {
      if (url.includes('/classes'))
        return { data: { classes: [{ sourcedId: 'ENG' }] } };
      if (url.endsWith('/users'))
        return { data: { users: [{ sourcedId: 'SID-1', role: 'student' }] } };
      throw new Error('unexpected url: ' + url);
    };
    await callStudentLogin({ data: { idToken: 'x' } });
    expect((h.lastCustomToken?.claims as any).classIds).toEqual(['ENG']);
  });

  it('puts the first name from the ID token on the student token', async () => {
    seedDomain('org-orono', '@orono.k12.mn.us');
    h.verify.payload = {
      email: 'kid@orono.k12.mn.us',
      email_verified: true,
      given_name: ' Sam ',
      name: 'Samuel Jones',
    };
    h.axiosGet = async (url: string) => {
      if (url.includes('/classes')) return { data: { classes: [] } };
      if (url.endsWith('/users'))
        return { data: { users: [{ sourcedId: 'SID-1', role: 'student' }] } };
      throw new Error('unexpected url: ' + url);
    };
    await callStudentLogin({ data: { idToken: 'x' } });
    expect((h.lastCustomToken?.claims as any).firstName).toBe('Sam');
  });

  it('prefers the hd claim domain over the email suffix for the org gate', async () => {
    // Only the hd-derived domain is registered; the email suffix is not.
    seedDomain('org-hd', '@hddomain.org');
    h.verify.payload = {
      email: 'kid@orono.k12.mn.us',
      email_verified: true,
      hd: 'hddomain.org',
    };
    h.axiosGet = async (url: string) => {
      if (url.includes('/classes')) return { data: { classes: [] } };
      if (url.endsWith('/users'))
        return { data: { users: [{ sourcedId: 'SID-9', role: 'student' }] } };
      throw new Error('unexpected url: ' + url);
    };

    const res = await callStudentLogin({ data: { idToken: 'x' } });
    expect(res.orgId).toBe('org-hd');
  });

  it('returns not-found when the roster has no matching student', async () => {
    seedDomain('org-orono', '@orono.k12.mn.us');
    h.axiosGet = async (url: string) => {
      if (url.endsWith('/users')) return { data: { users: [] } };
      throw new Error('unexpected url: ' + url);
    };
    await expectCode(callStudentLogin({ data: { idToken: 'x' } }), 'not-found');
  });

  it('returns not-found for an email unsafe for the OneRoster filter', async () => {
    seedDomain('org-orono', '@orono.k12.mn.us');
    h.verify.payload = {
      email: "ki'd@orono.k12.mn.us",
      email_verified: true,
    };
    // The unsafe-email guard fires before any axios call.
    await expectCode(callStudentLogin({ data: { idToken: 'x' } }), 'not-found');
  });

  it('maps a ClassLink network failure to internal', async () => {
    seedDomain('org-orono', '@orono.k12.mn.us');
    h.axiosGet = async () => {
      throw new Error('network down');
    };
    await expectCode(callStudentLogin({ data: { idToken: 'x' } }), 'internal');
  });

  it('reads a class list longer than one page (AB-459)', async () => {
    seedDomain('org-orono', '@orono.k12.mn.us');
    const sections = Array.from({ length: 205 }, (_, i) => `S${i}`);
    seedTeacher('t');
    h.docStore.set('users/t/rosters/r1', { classlinkClassId: 'S50' });
    const offsets: number[] = [];
    h.axiosGet = async (url: string, cfg?: unknown) => {
      if (url.includes('/classes')) {
        const offset = Number(
          (cfg as { params?: { offset?: string } }).params?.offset ?? 0
        );
        offsets.push(offset);
        return {
          data: {
            classes: sections
              .slice(offset, offset + 200)
              .map((sourcedId) => ({ sourcedId })),
          },
        };
      }
      if (url.endsWith('/users'))
        return { data: { users: [{ sourcedId: 'SID-1', role: 'student' }] } };
      throw new Error('unexpected url: ' + url);
    };
    await callStudentLogin({ data: { idToken: 'x' } });
    expect(offsets).toEqual([0, 200]);
    expect((h.lastCustomToken?.claims as any).classIds).toEqual(['S50']);
  });

  it('fails, never signing in with part of the class list, at the page cap (AB-459)', async () => {
    seedDomain('org-orono', '@orono.k12.mn.us');
    h.axiosGet = async (url: string) => {
      if (url.includes('/classes'))
        return {
          data: {
            classes: Array.from({ length: 200 }, (_, i) => ({
              sourcedId: `S${i}`,
            })),
          },
        };
      if (url.endsWith('/users'))
        return { data: { users: [{ sourcedId: 'SID-1', role: 'student' }] } };
      throw new Error('unexpected url: ' + url);
    };
    await expectCode(callStudentLogin({ data: { idToken: 'x' } }), 'internal');
    expect(h.lastCustomToken).toBeFalsy();
  });

  it('maps a createCustomToken failure to internal', async () => {
    seedDomain('org-orono', '@orono.k12.mn.us');
    h.failCustomToken = true;
    h.axiosGet = async (url: string) => {
      if (url.includes('/classes')) return { data: { classes: [] } };
      if (url.endsWith('/users'))
        return { data: { users: [{ sourcedId: 'SID-1', role: 'student' }] } };
      throw new Error('unexpected url: ' + url);
    };
    await expectCode(callStudentLogin({ data: { idToken: 'x' } }), 'internal');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('getAssignmentPseudonymV1', () => {
  const auth = { uid: 'student-uid-1', token: { studentRole: true } };

  it('rejects an unauthenticated caller', async () => {
    await expectCode(
      callGetPseudonym({ data: { assignmentId: 'a1' } }),
      'unauthenticated'
    );
  });

  it('rejects a non-student caller with permission-denied', async () => {
    await expectCode(
      callGetPseudonym({
        auth: { uid: 't', token: { studentRole: false } },
        data: { assignmentId: 'a1' },
      }),
      'permission-denied'
    );
  });

  it('rejects a missing assignmentId with invalid-argument', async () => {
    await expectCode(callGetPseudonym({ auth, data: {} }), 'invalid-argument');
  });

  it('rejects an over-long assignmentId with invalid-argument', async () => {
    await expectCode(
      callGetPseudonym({ auth, data: { assignmentId: 'a'.repeat(201) } }),
      'invalid-argument'
    );
  });

  it('rejects when the hmac secret is unset (internal)', async () => {
    h.secretValues.hmacSecret = '';
    await expectCode(
      callGetPseudonym({ auth, data: { assignmentId: 'a1' } }),
      'internal'
    );
  });

  it('returns the deterministic HMAC pseudonym for (uid, assignmentId)', async () => {
    const res = await callGetPseudonym({ auth, data: { assignmentId: 'a1' } });
    expect(res.pseudonym).toBe(assignmentPseudonym('student-uid-1', 'a1'));
    // Stable within the same tuple.
    expect(
      (await callGetPseudonym({ auth, data: { assignmentId: 'a1' } })).pseudonym
    ).toBe(res.pseudonym);
    // Unlinkable across assignments.
    expect(
      (await callGetPseudonym({ auth, data: { assignmentId: 'a2' } })).pseudonym
    ).not.toBe(res.pseudonym);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('getStudentClassDirectoryV1', () => {
  const studentAuth = (classIds: unknown, orgId = 'org-orono') => ({
    uid: 'stu',
    token: { studentRole: true, classIds, orgId },
  });

  it('rejects an unauthenticated caller', async () => {
    await expectCode(callDirectory({ data: {} }), 'unauthenticated');
  });

  it('rejects a non-student caller', async () => {
    await expectCode(
      callDirectory({ auth: { uid: 't', token: { studentRole: false } } }),
      'permission-denied'
    );
  });

  it('rejects a token whose classIds is not an array', async () => {
    await expectCode(
      callDirectory({ auth: studentAuth('not-array') }),
      'failed-precondition'
    );
  });

  it('returns an empty list when the token carries no classIds', async () => {
    const res = await callDirectory({ auth: studentAuth([]) });
    expect(res.classes).toEqual([]);
  });

  it('resolves a ClassLink roster into a directory entry with the teacher name', async () => {
    h.docStore.set('users/teacher1/rosters/r1', {
      classlinkClassId: 'CL1',
      name: 'English 9',
      classlinkSubject: 'English',
      classlinkClassCode: 'ENG9',
    });
    seedTeacher('teacher1', 'Ms. Halverson');

    const res = await callDirectory({ auth: studentAuth(['CL1']) });
    expect(res.classes).toEqual([
      {
        classId: 'CL1',
        name: 'English 9',
        teacherDisplayName: 'Ms. Halverson',
        teacherDisplayNames: ['Ms. Halverson'],
        subject: 'English',
        code: 'ENG9',
      },
    ]);
  });

  it('falls back to a test-class doc for a classId not in any roster', async () => {
    h.docStore.set('organizations/org-orono/testClasses/TC1', {
      title: 'Mock Math',
      subject: 'Math',
    });
    const res = await callDirectory({ auth: studentAuth(['TC1']) });
    expect(res.classes).toEqual([
      {
        classId: 'TC1',
        name: 'Mock Math',
        teacherDisplayName: '',
        teacherDisplayNames: [],
        subject: 'Math',
      },
    ]);
  });

  it('drops classIds that resolve to nothing', async () => {
    const res = await callDirectory({ auth: studentAuth(['UNKNOWN']) });
    expect(res.classes).toEqual([]);
  });

  it('renders the roster entry with an empty teacher name when the teacher has no display name', async () => {
    h.docStore.set('users/t9/rosters/r1', {
      classlinkClassId: 'CL2',
      name: 'History',
    });
    seedTeacher('t9');
    h.authUsers.set('t9', {
      email: 't9@orono.k12.mn.us',
      emailVerified: true,
    });
    const res = await callDirectory({ auth: studentAuth(['CL2']) });
    expect(res.classes).toEqual([
      {
        classId: 'CL2',
        name: 'History',
        teacherDisplayName: 't9',
        teacherDisplayNames: ['t9'],
        subject: undefined,
        code: undefined,
      },
    ]);
  });

  it('ignores a roster whose owner has no Auth account', async () => {
    h.docStore.set('users/ghost/rosters/r1', {
      classlinkClassId: 'CL2',
      name: 'History',
    });
    const res = await callDirectory({ auth: studentAuth(['CL2']) });
    expect(res.classes).toEqual([]);
  });

  it('ignores rosters written by an anonymous or unverified account', async () => {
    h.docStore.set('users/anon/rosters/r1', {
      classlinkClassId: 'CL3',
      name: 'Fake Class',
    });
    h.authUsers.set('anon', {});
    h.docStore.set('users/unverified/rosters/r1', {
      classlinkClassId: 'CL3',
      name: 'Fake Class 2',
    });
    seedTeacher('unverified');
    h.authUsers.set('unverified', {
      email: 'unverified@orono.k12.mn.us',
      emailVerified: false,
    });
    const res = await callDirectory({ auth: studentAuth(['CL3']) });
    expect(res.classes).toEqual([]);
  });

  describe('roster owners with a verified email', () => {
    const seedOwner = (
      uid: string,
      member: Record<string, unknown> | null,
      extra: Record<string, unknown> = {}
    ) => {
      const email = `${uid}@orono.k12.mn.us`;
      h.docStore.set(`users/${uid}/rosters/r1`, {
        classlinkClassId: 'CL4',
        name: `Class of ${uid}`,
      });
      seedDomain('org-orono', '@orono.k12.mn.us');
      h.authUsers.set(uid, { email, emailVerified: true, ...extra });
      if (member) {
        h.docStore.set(`organizations/org-orono/members/${email}`, member);
      }
    };
    const names = async () =>
      (await callDirectory({ auth: studentAuth(['CL4']) })).classes.map(
        (c) => c.name
      );

    it('ignores a Google-signed-in student with a student member doc', async () => {
      seedOwner('kid', { roleId: 'student', status: 'active' });
      expect(await names()).toEqual([]);
    });

    // ClassLink stub: any user lookup is a teacher who teaches `taught`.
    const stubClassLink = (taught: string[], calls: string[] = []) => {
      h.axiosGet = async (url: string) => {
        calls.push(url);
        if (url.endsWith('/users'))
          return { data: { users: [{ sourcedId: 'T-1', role: 'teacher' }] } };
        if (url.endsWith('/users/T-1/classes'))
          return {
            data: { classes: taught.map((sourcedId) => ({ sourcedId })) },
          };
        throw new Error('unexpected url: ' + url);
      };
    };

    it('keeps a non-staff owner with no member doc when ClassLink confirms the section', async () => {
      seedOwner('nodoc', null);
      stubClassLink(['CL4']);
      expect(await names()).toEqual(['Class of nodoc']);
    });

    it('keeps a non-staff owner with an inactive member doc or an unmapped domain when ClassLink confirms', async () => {
      seedOwner('inactive', { roleId: 'teacher', status: 'inactive' });
      h.docStore.set('users/elsewhere/rosters/r1', {
        classlinkClassId: 'CL4B',
        name: 'Class of elsewhere',
      });
      h.authUsers.set('elsewhere', {
        email: 'elsewhere@unmapped.example',
        emailVerified: true,
      });
      stubClassLink(['CL4', 'CL4B']);
      // Orono's real district id keeps today's owner check.
      const res = await callDirectory({
        auth: studentAuth(['CL4', 'CL4B'], 'orono'),
      });
      expect(res.classes.map((c) => c.name).sort()).toEqual([
        'Class of elsewhere',
        'Class of inactive',
      ]);
    });

    it("counts only owners in the student's own district once it has its own ClassLink", async () => {
      seedOwner('inactive', { roleId: 'teacher', status: 'inactive' });
      h.docStore.set('users/elsewhere/rosters/r1', {
        classlinkClassId: 'CL4B',
        name: 'Class of elsewhere',
      });
      h.authUsers.set('elsewhere', {
        email: 'elsewhere@unmapped.example',
        emailVerified: true,
      });
      seedDomain('org-other', '@other.example');
      h.docStore.set('users/other/rosters/r1', {
        classlinkClassId: 'CL4',
        name: 'Class of other',
      });
      h.authUsers.set('other', {
        email: 'other@other.example',
        emailVerified: true,
      });
      stubClassLink(['CL4', 'CL4B']);
      // Without its own ClassLink a district shares Orono's section ids and keeps today's check.
      const shared = await callDirectory({
        auth: studentAuth(['CL4', 'CL4B']),
      });
      expect(shared.classes.map((c) => c.name).sort()).toEqual([
        'Class of elsewhere',
        'Class of inactive',
      ]);
      h.docStore.set(
        'organizations/org-orono/classlink_integration/config',
        {}
      );
      h.docStore.set(
        'organizations/org-other/classlink_integration/config',
        {}
      );
      // 'org-orono' stands in for a second district with its own ClassLink: only its own teacher counts.
      const res = await callDirectory({ auth: studentAuth(['CL4', 'CL4B']) });
      expect(res.classes.map((c) => c.name)).toEqual(['Class of inactive']);
      const otherRes = await callDirectory({
        auth: studentAuth(['CL4', 'CL4B'], 'org-other'),
      });
      expect(otherRes.classes.map((c) => c.name)).toEqual(['Class of other']);
    });

    it('drops a non-staff owner that ClassLink does not confirm for the section', async () => {
      seedOwner('forger', null);
      stubClassLink(['SOMETHING-ELSE']);
      expect(await names()).toEqual([]);
    });

    it('drops unconfirmed owners, staff included, without throwing when ClassLink cannot answer', async () => {
      seedOwner('forger', null);
      seedOwner('real', { roleId: 'teacher', status: 'active' });
      h.axiosGet = async () => {
        throw new Error('classlink down');
      };
      expect(await names()).toEqual([]);
    });

    it('does not re-mint (or narrow) the claim while ClassLink cannot answer', async () => {
      seedOwner('real', { roleId: 'teacher', status: 'active' });
      h.docStore.set('student_sections/stu', {
        orgId: 'org-orono',
        sectionIds: ['CL4', 'CL9'],
      });
      h.axiosGet = async () => {
        throw new Error('classlink down');
      };
      const res = await callDirectory({
        auth: {
          uid: 'stu',
          token: {
            studentRole: true,
            classIds: ['CL4'],
            orgId: 'org-orono',
            sso: true,
          },
        },
      });
      expect(res.customToken).toBeUndefined();
      expect(h.lastCustomToken).toBeNull();
    });

    it('drops a non-staff owner when ClassLink is not configured', async () => {
      seedOwner('forger', null);
      stubClassLink(['CL4']);
      h.secretValues.classlinkClientId = '';
      expect(await names()).toEqual([]);
    });

    it('asks ClassLink once per owner, staff included', async () => {
      const calls: string[] = [];
      seedOwner('staff', { roleId: 'teacher', status: 'active' });
      seedOwner('nodoc', null);
      stubClassLink(['CL4'], calls);
      await names();
      await names();
      // One users lookup and one classes lookup per owner, cached across calls.
      expect(calls).toHaveLength(4);
    });

    it('shares one ClassLink lookup per owner across sign-ins that land at once', async () => {
      const calls: string[] = [];
      seedOwner('staff', { roleId: 'teacher', status: 'active' });
      stubClassLink(['CL4'], calls);
      await Promise.all([names(), names(), names()]);
      expect(calls).toHaveLength(2);
    });

    it('drops a staff owner whose roster names a section ClassLink does not list for them', async () => {
      seedOwner('staff', { roleId: 'teacher', status: 'active' });
      h.docStore.set('users/real/rosters/r1', {
        classlinkClassId: 'CL4',
        name: 'Real Class',
        updatedAt: 1,
      });
      seedTeacher('real', 'Ms. Real');
      h.docStore.set('users/staff/rosters/r1', {
        classlinkClassId: 'CL4',
        name: 'Forged Name',
        updatedAt: 9e15,
      });
      h.authUsers.set('staff', {
        email: 'staff@orono.k12.mn.us',
        emailVerified: true,
        displayName: 'Mr. Forger',
      });
      stubClassLink(['SOMETHING-ELSE']);
      const res = await callDirectory({ auth: studentAuth(['CL4']) });
      expect(res.classes).toEqual([
        expect.objectContaining({
          name: 'Real Class',
          teacherDisplayNames: ['Ms. Real'],
        }),
      ]);
    });

    it('never adds an unimported section to the claim on a staff roster ClassLink does not confirm', async () => {
      seedOwner('staff', { roleId: 'teacher', status: 'active' });
      stubClassLink(['SOMETHING-ELSE']);
      h.docStore.set('student_sections/stu', {
        orgId: 'org-orono',
        sectionIds: ['CL4'],
      });
      const res = await callDirectory({
        auth: {
          uid: 'stu',
          token: {
            studentRole: true,
            classIds: [],
            orgId: 'org-orono',
            sso: true,
          },
        },
      });
      expect(res.customToken).toBeUndefined();
      expect(res.classes).toEqual([]);
    });

    it('ignores disabled accounts and accounts carrying student or PIN claims', async () => {
      seedOwner('off', { roleId: 'teacher' }, { disabled: true });
      seedOwner('stu', null, { customClaims: { studentRole: true } });
      seedOwner('pin', null, { customClaims: { pinLogin: true } });
      expect(await names()).toEqual([]);
    });
  });

  it('lists the real teacher and drops a forged roster for the same section', async () => {
    h.docStore.set('users/real/rosters/r1', {
      classlinkClassId: 'CL5',
      name: 'English 9',
      updatedAt: 100,
    });
    seedTeacher('real', 'Ms. Real');
    h.docStore.set('users/anon/rosters/r2', {
      classlinkClassId: 'CL5',
      name: 'Attacker Class',
      updatedAt: 999,
    });
    h.authUsers.set('anon', {});
    const res = await callDirectory({ auth: studentAuth(['CL5']) });
    expect(res.classes).toEqual([
      {
        classId: 'CL5',
        name: 'English 9',
        teacherDisplayName: 'Ms. Real',
        teacherDisplayNames: ['Ms. Real'],
        subject: undefined,
        code: undefined,
      },
    ]);
  });

  it('finds the real roster behind a flood of unverified ones, in one Auth batch per page', async () => {
    for (let i = 0; i < 150; i++) {
      h.docStore.set(`users/flood${i}/rosters/r`, {
        classlinkClassId: 'CL7',
        name: 'Fake',
      });
      h.authUsers.set(`flood${i}`, {});
    }
    h.docStore.set('users/real7/rosters/r', {
      classlinkClassId: 'CL7',
      name: 'Real Class',
    });
    seedTeacher('real7', 'Ms. Seven');
    const res = await callDirectory({ auth: studentAuth(['CL7']) });
    expect(res.classes.map((c) => c.name)).toEqual(['Real Class']);
    expect(h.getUsersCalls.length).toBeLessThanOrEqual(2);
    expect(h.getUsersCalls.every((c) => c.length <= 100)).toBe(true);
  });

  it('finds the real roster behind a doc flood under one low-sorting uid', async () => {
    for (let i = 0; i < 600; i++) {
      h.docStore.set(`users/0anon/rosters/r${i}`, {
        classlinkClassId: 'CL8',
        name: 'Fake',
      });
    }
    h.authUsers.set('0anon', {});
    h.docStore.set('users/real8/rosters/r', {
      classlinkClassId: 'CL8',
      name: 'Real Class',
    });
    seedTeacher('real8');
    const res = await callDirectory({ auth: studentAuth(['CL8']) });
    expect(res.classes.map((c) => c.name)).toEqual(['Real Class']);
    expect(h.getUsersCalls.flat().sort()).toEqual(['0anon', 'real8']);
  });

  it('stops scanning a class at the page cap', async () => {
    for (let o = 0; o < 60; o++) {
      for (let i = 0; i < 100; i++) {
        h.docStore.set(`users/flood${o}/rosters/r${i}`, {
          classlinkClassId: 'CL8',
          name: 'Fake',
        });
      }
      h.authUsers.set(`flood${o}`, {});
    }
    h.docStore.set('users/real8/rosters/r', {
      classlinkClassId: 'CL8',
      name: 'Hidden',
    });
    seedTeacher('real8');
    const res = await callDirectory({ auth: studentAuth(['CL8']) });
    expect(res.classes).toEqual([]);
    expect(h.getUsersCalls.flat()).not.toContain('real8');
  });

  it('fails the call, rather than dropping classes, when Auth is down', async () => {
    h.docStore.set('users/t1/rosters/r1', {
      classlinkClassId: 'CL6',
      name: 'Art',
    });
    seedTeacher('t1');
    h.authDown = true;
    await expect(callDirectory({ auth: studentAuth(['CL6']) })).rejects.toThrow(
      'auth outage'
    );
  });
});

describe('getStudentClassDirectoryV1 — co-teachers, order and re-check', () => {
  const studentAuth = (classIds: string[], orgId = 'org-orono') => ({
    uid: 'stu',
    token: { studentRole: true, classIds, orgId, sso: true },
  });
  beforeEach(() => {
    seedTeacher('t');
    seedTeacher('t1');
    seedTeacher('t2');
  });

  it('merges a co-taught section into one entry named by the newest roster', async () => {
    h.docStore.set('users/t1/rosters/r1', {
      classlinkClassId: 'ENG',
      name: 'English 9',
      updatedAt: 100,
    });
    h.docStore.set('users/t2/rosters/r2', {
      classlinkClassId: 'ENG',
      name: 'English 9 Honors',
      classlinkClassCode: 'ENG9H',
      updatedAt: 200,
    });
    seedTeacher('t1', 'Mr. Lee');
    seedTeacher('t2', 'Ms. Ortiz');

    const res = await callDirectory({ auth: studentAuth(['ENG']) });
    expect(res.classes).toEqual([
      {
        classId: 'ENG',
        name: 'English 9 Honors',
        teacherDisplayName: 'Ms. Ortiz & Mr. Lee',
        teacherDisplayNames: ['Ms. Ortiz', 'Mr. Lee'],
        subject: undefined,
        code: 'ENG9H',
      },
    ]);
  });

  it('returns the bell period of the newest roster that has one', async () => {
    h.docStore.set('users/t1/rosters/r1', {
      classlinkClassId: 'ENG',
      name: 'English 9',
      bellPeriod: { buildingId: 'oms', periodId: '3' },
      updatedAt: 100,
    });
    h.docStore.set('users/t2/rosters/r2', {
      classlinkClassId: 'ENG',
      name: 'English 9 Honors',
      bellPeriod: null,
      updatedAt: 200,
    });
    h.docStore.set('users/t/rosters/n', {
      classlinkClassId: 'ART',
      name: 'Art',
      bellPeriod: { buildingId: 'oms', periodId: 7 },
    });
    const res = await callDirectory({ auth: studentAuth(['ENG', 'ART']) });
    const byId = Object.fromEntries(res.classes.map((c) => [c.classId, c]));
    expect(byId.ENG.bellPeriod).toEqual({ buildingId: 'oms', periodId: '3' });
    expect('bellPeriod' in byId.ART).toBe(false);
  });

  it('sorts classes by name', async () => {
    h.docStore.set('users/t/rosters/a', {
      classlinkClassId: 'A',
      name: 'World History',
    });
    h.docStore.set('users/t/rosters/b', {
      classlinkClassId: 'B',
      name: 'Algebra II',
    });
    h.docStore.set('users/t/rosters/c', {
      classlinkClassId: 'C',
      name: 'biology 9',
    });
    const res = await callDirectory({ auth: studentAuth(['A', 'B', 'C']) });
    expect(res.classes.map((c) => c.name)).toEqual([
      'Algebra II',
      'biology 9',
      'World History',
    ]);
  });

  it('carries the first name claim onto a re-minted token', async () => {
    h.docStore.set('users/t/rosters/a', { classlinkClassId: 'A', name: 'Art' });
    h.docStore.set('users/t/rosters/b', {
      classlinkClassId: 'B',
      name: 'Biology',
    });
    h.docStore.set('student_sections/stu', {
      orgId: 'org-orono',
      sectionIds: ['A', 'B'],
    });
    await callDirectory({
      auth: {
        uid: 'stu',
        token: {
          studentRole: true,
          classIds: ['A'],
          orgId: 'org-orono',
          sso: true,
          firstName: 'Sam',
        },
      },
    });
    expect((h.lastCustomToken?.claims as any).firstName).toBe('Sam');
  });

  it('returns no token when the stored sections match the claim', async () => {
    h.docStore.set('users/t/rosters/a', { classlinkClassId: 'A', name: 'Art' });
    h.docStore.set('student_sections/stu', {
      orgId: 'org-orono',
      sectionIds: ['HOMEROOM', 'A'],
    });
    const res = await callDirectory({ auth: studentAuth(['A']) });
    expect(res.customToken).toBeUndefined();
    expect(h.lastCustomToken).toBeNull();
    expect(res.classes.map((c) => c.classId)).toEqual(['A']);
  });

  it('never re-mints for a View as student preview, which would drop its read-only claim', async () => {
    h.docStore.set('users/t/rosters/a', { classlinkClassId: 'A', name: 'Art' });
    h.docStore.set('users/t/rosters/b', {
      classlinkClassId: 'B',
      name: 'Biology',
    });
    h.docStore.set('student_sections/stu', {
      orgId: 'org-orono',
      sectionIds: ['A', 'B'],
    });
    h.docStore.set('view_as_sessions/sid-1', {
      by: 'boss@school.org',
      targetUid: 't',
      expiresAt: Date.now() + 60_000,
    });
    h.docStore.set('organizations/orono/members/boss@school.org', {
      roleId: 'super_admin',
    });
    const auth = studentAuth(['A']);
    const res = await callDirectory({
      auth: {
        ...auth,
        token: {
          ...auth.token,
          viewAs: {
            by: 'boss@school.org',
            sid: 'sid-1',
            ro: true,
            adminTarget: false,
            exp: Date.now() + 60_000,
            student: true,
          },
        },
      },
    });
    expect(res.customToken).toBeUndefined();
    expect(h.lastCustomToken).toBeNull();
    expect(res.classes.map((c) => c.classId)).toEqual(['A']);
  });

  it('re-mints the claim when a stored section gains a roster', async () => {
    h.docStore.set('users/t/rosters/a', { classlinkClassId: 'A', name: 'Art' });
    h.docStore.set('users/t/rosters/b', {
      classlinkClassId: 'B',
      name: 'Biology',
    });
    h.docStore.set('student_sections/stu', {
      orgId: 'org-orono',
      sectionIds: ['A', 'B', 'LUNCH'],
    });

    const res = await callDirectory({ auth: studentAuth(['A']) });

    expect(res.customToken).toBe('ct:stu');
    expect(h.lastCustomToken).toEqual({
      uid: 'stu',
      claims: {
        studentRole: true,
        orgId: 'org-orono',
        classIds: ['A', 'B'],
        sso: true,
      },
    });
    expect(res.classIds).toEqual(['A', 'B']);
    expect(res.classes.map((c) => c.classId)).toEqual(['A', 'B']);
  });

  it('re-mints when a stored section has an owner with a class list too long to read', async () => {
    h.docStore.set('users/t/rosters/a', { classlinkClassId: 'A', name: 'Art' });
    h.docStore.set('users/big/rosters/b', { classlinkClassId: 'B' });
    h.docStore.set('users/t/rosters/c', {
      classlinkClassId: 'C',
      name: 'Chem',
    });
    h.authUsers.set('big', {
      email: 'big@orono.k12.mn.us',
      emailVerified: true,
    });
    h.axiosGet = async (url: string) => {
      if (url.endsWith('/users'))
        return { data: { users: [{ sourcedId: 'BIG', role: 'teacher' }] } };
      return {
        data: {
          classes: Array.from({ length: 200 }, (_, i) => ({
            sourcedId: i === 0 ? 'B' : `X${i}`,
          })),
        },
      };
    };
    h.docStore.set('student_sections/stu', {
      orgId: 'org-orono',
      sectionIds: ['A', 'B', 'C'],
      classIds: ['A'],
      updatedAt: 1234,
    });
    const res = await callDirectory({ auth: studentAuth(['A']) });
    expect(res.classIds).toEqual(['A', 'C']);
    expect(h.docStore.get('student_sections/stu')).toEqual({
      orgId: 'org-orono',
      sectionIds: ['A', 'B', 'C'],
      classIds: ['A', 'C'],
      updatedAt: 1234,
    });
  });

  it('skips the claim write-back when a sign-in rewrote the record mid-call', async () => {
    h.docStore.set('users/t/rosters/a', { classlinkClassId: 'A', name: 'Art' });
    h.docStore.set('users/t/rosters/b', { classlinkClassId: 'B', name: 'Bio' });
    h.docStore.set('student_sections/stu', {
      orgId: 'org-orono',
      sectionIds: ['A', 'B'],
      classIds: ['A'],
    });
    const newer = { orgId: 'org-other', sectionIds: ['Z'], classIds: ['Z'] };
    // A sign-in in another org lands while the token is minted.
    h.onMint = () => h.docStore.set('student_sections/stu', newer);
    const res = await callDirectory({ auth: studentAuth(['A']) });
    expect(res.classIds).toEqual(['A', 'B']);
    expect(h.docStore.get('student_sections/stu')).toEqual(newer);
  });

  it('re-mints a narrower claim when a claimed section lost its roster', async () => {
    h.docStore.set('users/t/rosters/a', { classlinkClassId: 'A', name: 'Art' });
    h.docStore.set('student_sections/stu', {
      orgId: 'org-orono',
      sectionIds: ['A', 'GONE'],
    });
    const res = await callDirectory({ auth: studentAuth(['A', 'GONE']) });
    expect((h.lastCustomToken?.claims as any).classIds).toEqual(['A']);
    expect(res.classes.map((c) => c.classId)).toEqual(['A']);
  });

  it('keeps a flooded section in a re-minted claim', async () => {
    for (let i = 0; i < 600; i++) {
      h.docStore.set(`users/0anon/rosters/r${i}`, { classlinkClassId: 'A' });
    }
    h.authUsers.set('0anon', {});
    h.docStore.set('users/t/rosters/a', { classlinkClassId: 'A', name: 'Art' });
    h.docStore.set('student_sections/stu', {
      orgId: 'org-orono',
      sectionIds: ['A', 'GONE'],
    });
    const res = await callDirectory({ auth: studentAuth(['A', 'GONE']) });
    expect((h.lastCustomToken?.claims as any).classIds).toEqual(['A']);
    expect(res.classes.map((c) => c.classId)).toEqual(['A']);
  });

  it('ignores a stored section record from another org', async () => {
    h.docStore.set('users/t/rosters/a', { classlinkClassId: 'A', name: 'Art' });
    h.docStore.set('users/t/rosters/b', {
      classlinkClassId: 'B',
      name: 'Biology',
    });
    h.docStore.set('student_sections/stu', {
      orgId: 'org-other',
      sectionIds: ['A', 'B'],
    });
    const res = await callDirectory({ auth: studentAuth(['A']) });
    expect(res.customToken).toBeUndefined();
    expect(res.classes.map((c) => c.classId)).toEqual(['A']);
  });

  it('keeps the current claim when re-minting fails', async () => {
    h.failCustomToken = true;
    h.docStore.set('users/t/rosters/a', { classlinkClassId: 'A', name: 'Art' });
    h.docStore.set('users/t/rosters/b', {
      classlinkClassId: 'B',
      name: 'Biology',
    });
    h.docStore.set('student_sections/stu', {
      orgId: 'org-orono',
      sectionIds: ['A', 'B'],
    });
    const res = await callDirectory({ auth: studentAuth(['A']) });
    expect(res.customToken).toBeUndefined();
    expect(res.classes.map((c) => c.classId)).toEqual(['A']);
  });

  it('never widens a PIN token from the stored sections of the same uid', async () => {
    h.docStore.set('users/t/rosters/a', { classlinkClassId: 'A', name: 'Art' });
    h.docStore.set('users/t/rosters/b', {
      classlinkClassId: 'B',
      name: 'Biology',
    });
    h.docStore.set('student_sections/stu', {
      orgId: 'org-orono',
      sectionIds: ['A', 'B'],
    });
    const res = await callDirectory({
      auth: {
        uid: 'stu',
        token: { studentRole: true, classIds: ['A'], orgId: 'org-orono' },
      },
    });
    expect(res.customToken).toBeUndefined();
    expect(h.lastCustomToken).toBeNull();
    expect(res.classes.map((c) => c.classId)).toEqual(['A']);
  });

  it('never re-mints a test-class or PIN token without a stored record', async () => {
    h.docStore.set('organizations/org-orono/testClasses/TC1', {
      title: 'Mock',
    });
    const res = await callDirectory({ auth: studentAuth(['TC1']) });
    expect(res.customToken).toBeUndefined();
    expect(h.lastCustomToken).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('commitRosterPinIndexV1', () => {
  const teacherAuth = {
    uid: 'teacher1',
    token: { email: 'teacher@orono.example', email_verified: true },
  };
  const classlink = {
    user: { sourcedId: 'T1', role: 'teacher' } as Record<
      string,
      unknown
    > | null,
    classes: ['CL1'],
    students: ['SID-1', 'SID-2'],
    calls: [] as string[],
  };
  beforeEach(() => {
    classlink.user = { sourcedId: 'T1', role: 'teacher' };
    classlink.classes = ['CL1'];
    classlink.students = ['SID-1', 'SID-2'];
    classlink.calls = [];
    h.axiosGet = async (url: string) => {
      classlink.calls.push(url);
      if (url.endsWith('/users'))
        return { data: { users: classlink.user ? [classlink.user] : [] } };
      if (url.endsWith('/users/T1/classes'))
        return {
          data: {
            classes: classlink.classes.map((sourcedId) => ({ sourcedId })),
          },
        };
      if (url.endsWith('/classes/CL1/students'))
        return {
          data: {
            users: classlink.students.map((sourcedId) => ({ sourcedId })),
          },
        };
      throw new Error('unexpected url ' + url);
    };
  });

  it('rejects an unauthenticated caller', async () => {
    await expectCode(callCommitIndex({ data: {} }), 'unauthenticated');
  });

  it('rejects a student-role caller with permission-denied', async () => {
    await expectCode(
      callCommitIndex({
        auth: { uid: 's', token: { studentRole: true } },
        data: { rosterId: 'r1', entries: [] },
      }),
      'permission-denied'
    );
  });

  it('rejects an anonymous caller who made their own roster (finding #1)', async () => {
    h.docStore.set('users/anon1/rosters/r1', { classlinkClassId: 'CL1' });
    await expectCode(
      callCommitIndex({
        auth: {
          uid: 'anon1',
          token: { firebase: { sign_in_provider: 'anonymous' } },
        },
        data: {
          rosterId: 'r1',
          entries: [{ period: '1', pin: '01', classlinkSourcedId: 'SID-1' }],
        },
      }),
      'permission-denied'
    );
    expect(h.batchOps).toHaveLength(0);
    expect(classlink.calls).toHaveLength(0);
  });

  it('rejects an unverified email', async () => {
    h.docStore.set('users/teacher1/rosters/r1', { classlinkClassId: 'CL1' });
    await expectCode(
      callCommitIndex({
        auth: {
          uid: 'teacher1',
          token: { email: 'teacher@orono.example', email_verified: false },
        },
        data: { rosterId: 'r1', entries: [] },
      }),
      'permission-denied'
    );
  });

  it('rejects a caller ClassLink lists as a student', async () => {
    h.docStore.set('users/teacher1/rosters/r1', { classlinkClassId: 'CL1' });
    classlink.user = { sourcedId: 'T1', role: 'student' };
    await expectCode(
      callCommitIndex({
        auth: teacherAuth,
        data: {
          rosterId: 'r1',
          entries: [{ period: '1', pin: '01', classlinkSourcedId: 'SID-2' }],
        },
      }),
      'permission-denied'
    );
    expect(h.batchOps).toHaveLength(0);
  });

  it('rejects a roster pointing at a class the caller does not teach', async () => {
    h.docStore.set('users/teacher1/rosters/r1', { classlinkClassId: 'CL9' });
    h.docStore.set('users/teacher1/rosters/r1/pin_index/1__01', {
      pseudonym: 'kept',
    });
    await expectCode(
      callCommitIndex({
        auth: teacherAuth,
        data: {
          rosterId: 'r1',
          entries: [{ period: '1', pin: '01', classlinkSourcedId: 'SID-1' }],
        },
      }),
      'permission-denied'
    );
    expect(h.batchOps).toHaveLength(0);
  });

  it('leaves the index alone when ClassLink is unreachable', async () => {
    h.docStore.set('users/teacher1/rosters/r1', { classlinkClassId: 'CL1' });
    h.axiosGet = async () => {
      throw new Error('ECONNRESET');
    };
    await expectCode(
      callCommitIndex({
        auth: teacherAuth,
        data: {
          rosterId: 'r1',
          entries: [{ period: '1', pin: '01', classlinkSourcedId: 'SID-1' }],
        },
      }),
      'unavailable'
    );
    expect(h.batchOps).toHaveLength(0);
  });

  it("records a linked student's retired PINs in the canonical seat form", async () => {
    h.docStore.set('users/teacher1/rosters/r1', { classlinkClassId: 'CL1' });
    await callCommitIndex({
      auth: teacherAuth,
      data: {
        rosterId: 'r1',
        entries: [
          {
            period: 'Period 1',
            pin: '482913',
            classlinkSourcedId: 'SID-1',
            formerPins: ['01', '007'],
          },
        ],
      },
    });
    expect(h.docStore.get('users/teacher1/retired_pins/period_1__01')).toEqual(
      expect.objectContaining({ rosterIds: ['r1'] })
    );
    expect(h.docStore.has('users/teacher1/retired_pins/period_1__07')).toBe(
      true
    );
  });

  it('prunes retired PINs no student holds only when the client sends a complete list', async () => {
    h.docStore.set('users/teacher1/rosters/r1', { classlinkClassId: 'CL1' });
    h.docStore.set('users/teacher1/retired_pins/period_1__09', {
      rosterIds: ['r1'],
      updatedAt: 1,
    });
    const entries = [
      { period: 'Period 1', pin: '482913', classlinkSourcedId: 'SID-1' },
    ];
    await callCommitIndex({
      auth: teacherAuth,
      data: { rosterId: 'r1', entries },
    });
    expect(h.docStore.has('users/teacher1/retired_pins/period_1__09')).toBe(
      true
    );
    await callCommitIndex({
      auth: teacherAuth,
      data: { rosterId: 'r1', entries, retiredPinsComplete: true },
    });
    expect(h.docStore.has('users/teacher1/retired_pins/period_1__09')).toBe(
      false
    );
  });

  it('keeps a retired PIN two rosters share until both drop it', async () => {
    h.docStore.set('users/teacher1/rosters/r1', { classlinkClassId: 'CL1' });
    h.docStore.set('users/teacher1/rosters/r2', { classlinkClassId: 'CL1' });
    const entries = [
      {
        period: 'Period 1',
        pin: '482913',
        classlinkSourcedId: 'SID-1',
        formerPins: ['01'],
      },
    ];
    for (const rosterId of ['r1', 'r2']) {
      await callCommitIndex({
        auth: teacherAuth,
        data: { rosterId, entries },
      });
    }
    const key = 'users/teacher1/retired_pins/period_1__01';
    expect(h.docStore.get(key).rosterIds).toEqual(['r1', 'r2']);
    await callCommitIndex({
      auth: teacherAuth,
      data: {
        rosterId: 'r1',
        entries: [{ ...entries[0], formerPins: undefined }],
        retiredPinsComplete: true,
      },
    });
    expect(h.docStore.get(key).rosterIds).toEqual(['r2']);
  });

  it('keeps a legacy single-roster retired PIN another roster still holds', async () => {
    h.docStore.set('users/teacher1/rosters/r2', { classlinkClassId: 'CL1' });
    const key = 'users/teacher1/retired_pins/period_1__01';
    h.docStore.set(key, { rosterId: 'r1', updatedAt: 1 });
    const entry = {
      period: 'Period 1',
      pin: '482913',
      classlinkSourcedId: 'SID-1',
      formerPins: ['01'],
    };
    await callCommitIndex({
      auth: teacherAuth,
      data: { rosterId: 'r2', entries: [entry] },
    });
    expect(h.docStore.get(key)).toEqual(
      expect.objectContaining({ rosterId: 'r1', rosterIds: ['r2'] })
    );
    await callCommitIndex({
      auth: teacherAuth,
      data: {
        rosterId: 'r2',
        entries: [{ ...entry, formerPins: undefined }],
        retiredPinsComplete: true,
      },
    });
    expect(h.docStore.get(key)).toEqual(
      expect.objectContaining({ rosterId: 'r1', rosterIds: [] })
    );
    h.docStore.set('users/teacher1/rosters/r1', { classlinkClassId: 'CL1' });
    await callCommitIndex({
      auth: teacherAuth,
      data: {
        rosterId: 'r1',
        entries: [{ ...entry, formerPins: undefined }],
        retiredPinsComplete: true,
      },
    });
    expect(h.docStore.has(key)).toBe(false);
  });

  it("drops a deleted roster's retired PINs, and only once the roster is gone", async () => {
    h.docStore.set('users/teacher1/rosters/r1', { classlinkClassId: 'CL1' });
    h.docStore.set('users/teacher1/retired_pins/period_1__01', {
      rosterIds: ['r1'],
      updatedAt: 1,
    });
    h.docStore.set('users/teacher1/retired_pins/period_1__02', {
      rosterIds: ['r1', 'r2'],
      updatedAt: 1,
    });
    await expectCode(
      callCommitIndex({
        auth: teacherAuth,
        data: { rosterId: 'r1', entries: [], rosterDeleted: true },
      }),
      'failed-precondition'
    );
    h.docStore.delete('users/teacher1/rosters/r1');
    await callCommitIndex({
      auth: teacherAuth,
      data: { rosterId: 'r1', entries: [], rosterDeleted: true },
    });
    expect(h.docStore.has('users/teacher1/retired_pins/period_1__01')).toBe(
      false
    );
    expect(h.docStore.get('users/teacher1/retired_pins/period_1__02')).toEqual(
      expect.objectContaining({ rosterIds: ['r2'] })
    );
  });

  it('stamps each retired PIN on the roster doc once, keeping the first-seen time', async () => {
    vi.useFakeTimers({ now: 1000, toFake: ['Date'] });
    try {
      h.docStore.set('users/teacher1/rosters/r1', { classlinkClassId: 'CL1' });
      h.docStore.set('users/teacher1/retired_pins/period_1__09', {
        rosterId: 'r1',
        updatedAt: 500,
      });
      const entry = {
        period: 'Period 1',
        pin: '482913',
        classlinkSourcedId: 'SID-1',
        formerPins: ['01', '09'],
      };
      await callCommitIndex({
        auth: teacherAuth,
        data: { rosterId: 'r1', entries: [entry] },
      });
      expect(h.docStore.get('users/teacher1/rosters/r1').retiredPinsAt).toEqual(
        { '01': 1000, '09': 500 }
      );
      vi.setSystemTime(2000);
      await callCommitIndex({
        auth: teacherAuth,
        data: {
          rosterId: 'r1',
          entries: [{ ...entry, formerPins: ['01', '09', '17'] }],
        },
      });
      expect(h.docStore.get('users/teacher1/rosters/r1').retiredPinsAt).toEqual(
        { '01': 1000, '09': 500, '17': 2000 }
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops a pruned retired PIN from the roster doc map', async () => {
    h.docStore.set('users/teacher1/rosters/r1', {
      classlinkClassId: 'CL1',
      retiredPinsAt: { '01': 100, '09': 200 },
    });
    h.docStore.set('users/teacher1/retired_pins/period_1__01', {
      rosterId: 'r1',
      updatedAt: 100,
    });
    h.docStore.set('users/teacher1/retired_pins/period_1__09', {
      rosterId: 'r1',
      updatedAt: 200,
    });
    await callCommitIndex({
      auth: teacherAuth,
      data: {
        rosterId: 'r1',
        entries: [
          {
            period: 'Period 1',
            pin: '482913',
            classlinkSourcedId: 'SID-1',
            formerPins: ['01'],
          },
        ],
        retiredPinsComplete: true,
      },
    });
    expect(h.docStore.get('users/teacher1/rosters/r1').retiredPinsAt).toEqual({
      '01': 100,
    });
    expect(h.docStore.has('users/teacher1/retired_pins/period_1__09')).toBe(
      false
    );
  });

  it('rejects a missing rosterId', async () => {
    await expectCode(
      callCommitIndex({ auth: teacherAuth, data: { entries: [] } }),
      'invalid-argument'
    );
  });

  it('rejects entries that are not an array', async () => {
    await expectCode(
      callCommitIndex({
        auth: teacherAuth,
        data: { rosterId: 'r1', entries: 'nope' },
      }),
      'invalid-argument'
    );
  });

  it('rejects an entries array over the max size', async () => {
    const entries = Array.from({ length: 201 }, () => ({
      period: '1',
      pin: '1',
      classlinkSourcedId: 's',
    }));
    await expectCode(
      callCommitIndex({ auth: teacherAuth, data: { rosterId: 'r1', entries } }),
      'invalid-argument'
    );
  });

  it('returns not-found when the roster does not exist', async () => {
    await expectCode(
      callCommitIndex({
        auth: teacherAuth,
        data: { rosterId: 'missing', entries: [] },
      }),
      'not-found'
    );
  });

  it('no-ops for a local roster with no classlinkClassId', async () => {
    h.docStore.set('users/teacher1/rosters/r1', { name: 'Local roster' });
    const res = await callCommitIndex({
      auth: teacherAuth,
      data: { rosterId: 'r1', entries: [] },
    });
    expect(res).toEqual({
      wrote: 0,
      deleted: 0,
      skippedMalformed: 0,
      skippedNotEnrolled: 0,
      skippedReason: 'no-classlink-class-id',
    });
    expect(classlink.calls).toHaveLength(0);
  });

  it('writes the desired index and deletes stale entries', async () => {
    h.docStore.set('users/teacher1/rosters/r1', {
      classlinkClassId: 'CL1',
      classlinkOrgId: 'org-orono',
    });
    // A stale pre-existing entry that must be pruned (not in the new desired set).
    h.docStore.set('users/teacher1/rosters/r1/pin_index/stale__key', {
      pseudonym: 'old',
    });

    const res = await callCommitIndex({
      auth: teacherAuth,
      data: {
        rosterId: 'r1',
        entries: [{ period: '1', pin: '123456', classlinkSourcedId: 'SID-1' }],
      },
    });

    expect(res.wrote).toBe(1);
    expect(res.deleted).toBe(1);
    expect(res.skippedMalformed).toBe(0);
    // Stale doc removed, desired doc written with the SSO-matching pseudonym.
    expect(
      h.docStore.has('users/teacher1/rosters/r1/pin_index/stale__key')
    ).toBe(false);
    const written = h.docStore.get(
      'users/teacher1/rosters/r1/pin_index/1__123456'
    );
    expect(written).toMatchObject({
      pseudonym: computeStudentUid('SID-1', HMAC, DEFAULT_CLASSLINK_ORG_ID),
      classId: 'CL1',
      orgId: 'org-orono',
      period: '1',
    });
  });

  it('drops students ClassLink does not enroll in the class', async () => {
    h.docStore.set('users/teacher1/rosters/r1', { classlinkClassId: 'CL1' });
    const res = await callCommitIndex({
      auth: teacherAuth,
      data: {
        rosterId: 'r1',
        entries: [
          { period: '1', pin: '01', classlinkSourcedId: 'SID-1' },
          { period: '1', pin: '02', classlinkSourcedId: 'SID-OTHER-CLASS' },
        ],
      },
    });
    expect(res.wrote).toBe(1);
    expect(res.skippedNotEnrolled).toBe(1);
    expect(h.docStore.has('users/teacher1/rosters/r1/pin_index/1__02')).toBe(
      false
    );
  });

  it('skips malformed entries and reports the count', async () => {
    h.docStore.set('users/teacher1/rosters/r1', { classlinkClassId: 'CL1' });
    const res = await callCommitIndex({
      auth: teacherAuth,
      data: {
        rosterId: 'r1',
        entries: [
          { period: '1', pin: '123456', classlinkSourcedId: 'SID-1' },
          { period: '', pin: 'x', classlinkSourcedId: 'y' }, // empty period
          'not-an-object',
        ],
      },
    });
    expect(res.wrote).toBe(1);
    expect(res.skippedMalformed).toBe(2);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('pinLoginV1', () => {
  it('rejects an unauthenticated caller', async () => {
    await expectCode(
      rawPinLogin({ data: { kind: 'quiz', code: 'ABC123', pin: '01' } }),
      'unauthenticated'
    );
  });

  describe('attempt limits', () => {
    function seedSession() {
      h.docStore.set('video_activity_sessions/vs1', {
        teacherUid: 'teacher1',
        rosterIds: ['r1'],
      });
      for (const pin of ['100001', '100002', '100003', '100004']) {
        h.docStore.set(`users/teacher1/rosters/r1/pin_index/1__${pin}`, {
          pseudonym: 'PS' + pin,
          classId: 'CL2',
          orgId: 'org-orono',
        });
      }
    }
    const login = (pin: string, uid = 'anon-caller') =>
      callPinLogin({
        auth: { uid, token: {} },
        data: { kind: 'video-activity', sessionId: 'vs1', pin, period: '1' },
      });

    it('stops bridging after repeated misses from one caller', async () => {
      seedSession();
      for (let i = 0; i < 10; i++) {
        expect(await login('9000' + String(i).padStart(2, '0'))).toMatchObject({
          reason: 'no-index-entry',
        });
      }
      // Even a correct PIN now falls back to the plain PIN join.
      expect(await login('100001')).toEqual({
        matched: false,
        reason: 'rate-limited',
      });
      // Another caller is unaffected.
      expect(await login('100001', 'other-anon')).toMatchObject({
        matched: true,
      });
    });

    it('lets one caller rejoin as the same student but caps distinct students', async () => {
      seedSession();
      for (const pin of ['100001', '100001', '100002', '100003', '100001']) {
        expect(await login(pin)).toMatchObject({ matched: true });
      }
      expect(await login('100004')).toEqual({
        matched: false,
        reason: 'rate-limited',
      });
    });

    it('re-checks the identity cap when the attempt is recorded', async () => {
      seedSession();
      const key = 'pin_login_attempts/vs1__anon-caller';
      for (const pin of ['100001', '100002', '100003']) await login(pin);
      // Simulate a parallel call that read the counter before the others landed.
      const full = h.docStore.get(key);
      h.docStore.set(key, { ...full, indexKeys: ['1__100001', '1__100002'] });
      const realSet = h.docStore.set.bind(h.docStore);
      let swapped = false;
      h.docStore.get = ((orig) => (p: string) => {
        const v = orig(p);
        if (p === key && !swapped) {
          swapped = true;
          realSet(key, full);
        }
        return v;
      })(h.docStore.get.bind(h.docStore));
      try {
        expect(await login('100004')).toEqual({
          matched: false,
          reason: 'rate-limited',
        });
      } finally {
        h.docStore.get = Map.prototype.get.bind(h.docStore);
      }
    });

    it('gives each caller one try once misses from every caller spend the session budget', async () => {
      seedSession();
      for (let i = 0; i < PIN_LOGIN_SESSION_MAX_FAILURES; i++) {
        expect(
          await login('9000' + String(i).padStart(2, '0'), `fresh-${i}`)
        ).toMatchObject({
          reason: 'no-index-entry',
        });
      }
      // A caller that already missed is stopped, even with a correct PIN.
      expect(await login('100001', 'fresh-0')).toEqual({
        matched: false,
        reason: 'rate-limited',
      });
      // A student on a fresh device still joins with a correct PIN.
      expect(await login('100001', 'fresh-next')).toMatchObject({
        matched: true,
      });
      // A fresh caller's wrong guess spends its one try.
      expect(await login('900099', 'guesser')).toEqual({
        matched: false,
        reason: 'no-index-entry',
      });
      expect(await login('100002', 'guesser')).toEqual({
        matched: false,
        reason: 'rate-limited',
      });
    });

    it("never lets other callers' wrong guesses lock out a correct PIN", async () => {
      seedSession();
      for (let i = 0; i < 60; i++) {
        await login('9000' + String(i).padStart(2, '0'), `attacker-${i % 6}`);
      }
      expect(await login('100003', 'kid')).toMatchObject({ matched: true });
    });

    it('stops every new caller at the hard daily cap', async () => {
      seedSession();
      h.docStore.set('pin_login_attempts/roster__teacher1__r1', {
        windowStart: Date.now(),
        failures: PIN_LOGIN_SESSION_MAX_FAILURES,
        dayStart: Date.now(),
        dayFailures: PIN_LOGIN_SESSION_HARD_DAILY_FAILURES,
      });
      expect(await login('100001', 'fresh-hard')).toEqual({
        matched: false,
        reason: 'rate-limited',
      });
    });

    it('bridges each student from only a few fresh uids', async () => {
      seedSession();
      const resolved = new Set<string>();
      for (let i = 0; i < 20; i++) {
        const res = await login('100001', `fresh-${i}`);
        if (res.matched) resolved.add(`fresh-${i}`);
      }
      expect(resolved.size).toBe(PIN_LOGIN_MAX_CALLERS_PER_STUDENT);
      // A uid already bound to the student can still rejoin.
      expect(await login('100001', 'fresh-0')).toMatchObject({ matched: true });
    });

    it('fails closed when the counters cannot be read', async () => {
      seedSession();
      const realGet = h.docStore.get.bind(h.docStore);
      h.docStore.get = ((p: string) => {
        if (p.startsWith('pin_login_attempts/')) throw new Error('down');
        return realGet(p);
      }) as typeof h.docStore.get;
      try {
        expect(await login('100001')).toEqual({
          matched: false,
          reason: 'rate-limited',
        });
      } finally {
        h.docStore.get = Map.prototype.get.bind(h.docStore);
      }
      expect(h.lastCustomToken).toBeNull();
    });

    it('never bridges a short PIN, even one in the index', async () => {
      seedSession();
      h.docStore.set('users/teacher1/rosters/r1/pin_index/1__01', {
        pseudonym: 'PS01',
        classId: 'CL2',
        orgId: 'org-orono',
      });
      expect(await login('01')).toEqual({
        matched: false,
        reason: 'short-pin',
      });
      expect(h.lastCustomToken).toBeNull();
    });

    it('lets a caller that already bridged on a short PIN keep its student', async () => {
      seedSession();
      h.docStore.set('users/teacher1/rosters/r1/pin_index/1__01', {
        pseudonym: 'PS01',
        classId: 'CL2',
        orgId: 'org-orono',
      });
      h.docStore.set('pin_login_attempts/claim__vs1__1__01', {
        callerUids: ['anon-caller'],
      });
      expect(await login('01')).toMatchObject({ matched: true });
      expect(h.lastCustomToken).toMatchObject({ uid: 'PS01' });
      expect(await login('01', 'someone-else')).toEqual({
        matched: false,
        reason: 'short-pin',
      });
    });

    it('refuses a hit inside the transaction once the session budget is spent', async () => {
      seedSession();
      h.docStore.set('pin_login_attempts/vs1__fresh-hit', {
        windowStart: Date.now(),
        failures: 1,
        indexKeys: [],
      });
      const key = 'pin_login_attempts/session__vs1';
      h.docStore.set(key, {
        windowStart: Date.now(),
        failures: PIN_LOGIN_SESSION_MAX_FAILURES,
      });
      // Simulate a pre-check that read the counter before a parallel burst landed.
      const full = h.docStore.get(key);
      const realGet = h.docStore.get.bind(h.docStore);
      let stale = true;
      h.docStore.get = ((p: string) => {
        if (p === key && stale) {
          stale = false;
          return { ...full, failures: 0 };
        }
        return realGet(p);
      }) as typeof h.docStore.get;
      try {
        expect(await login('100001', 'fresh-hit')).toEqual({
          matched: false,
          reason: 'rate-limited',
        });
      } finally {
        h.docStore.get = Map.prototype.get.bind(h.docStore);
      }
      expect(h.lastCustomToken).toBeNull();
    });

    it('caps misses per session across a whole day', async () => {
      seedSession();
      h.docStore.set('pin_login_attempts/session__vs1', {
        windowStart: Date.now() - 16 * 60 * 1000,
        failures: PIN_LOGIN_SESSION_MAX_FAILURES,
        dayStart: Date.now() - 60 * 60 * 1000,
        dayFailures: PIN_LOGIN_SESSION_MAX_DAILY_FAILURES,
      });
      expect(await login('900001', 'fresh-day')).toEqual({
        matched: false,
        reason: 'no-index-entry',
      });
      expect(await login('100001', 'fresh-day')).toEqual({
        matched: false,
        reason: 'rate-limited',
      });
    });

    it('counts every probe that reaches the index, and none a caller is refused before', async () => {
      seedSession();
      for (let i = 0; i < PIN_LOGIN_SESSION_MAX_FAILURES + 5; i++) {
        await login('9000' + String(i).padStart(2, '0'), `fresh-${i}`);
      }
      // A refused retry is not a probe.
      await login('900098', 'fresh-0');
      expect(h.docStore.get('pin_login_attempts/session__vs1')).toMatchObject({
        failures: PIN_LOGIN_SESSION_MAX_FAILURES + 5,
        dayFailures: PIN_LOGIN_SESSION_MAX_FAILURES + 5,
      });
    });

    it('shares the day budget across every session on the same roster', async () => {
      seedSession();
      h.docStore.set('video_activity_sessions/vs2', {
        teacherUid: 'teacher1',
        rosterIds: ['r1'],
      });
      h.docStore.set('pin_login_attempts/roster__teacher1__r1', {
        windowStart: Date.now() - 16 * 60 * 1000,
        failures: 0,
        dayStart: Date.now(),
        dayFailures: PIN_LOGIN_SESSION_HARD_DAILY_FAILURES,
      });
      expect(
        await callPinLogin({
          data: {
            kind: 'video-activity',
            sessionId: 'vs2',
            pin: '100001',
            period: '1',
          },
        })
      ).toEqual({ matched: false, reason: 'rate-limited' });
    });

    it('lets a student who already bridged rejoin after the session budget is spent', async () => {
      seedSession();
      expect(await login('100001', 'kid')).toMatchObject({ matched: true });
      h.docStore.set('pin_login_attempts/session__vs1', {
        windowStart: Date.now(),
        failures: PIN_LOGIN_SESSION_MAX_FAILURES,
      });
      expect(await login('100001', 'kid')).toMatchObject({ matched: true });
      expect(await login('100002', 'kid')).toEqual({
        matched: false,
        reason: 'rate-limited',
      });
      // A different caller that already missed is still stopped.
      h.docStore.set('pin_login_attempts/vs1__someone-else', {
        windowStart: Date.now(),
        failures: 1,
        indexKeys: [],
      });
      expect(await login('100001', 'someone-else')).toEqual({
        matched: false,
        reason: 'rate-limited',
      });
    });

    it('still bridges an ended teacher-paced video session for read-only review', async () => {
      seedSession();
      h.docStore.set('video_activity_sessions/vs1', {
        teacherUid: 'teacher1',
        rosterIds: ['r1'],
        status: 'ended',
        sessionMode: 'teacher',
      });
      expect(await login('100001')).toMatchObject({ matched: true });
    });

    it('does not bridge into an ended video session', async () => {
      seedSession();
      h.docStore.set('video_activity_sessions/vs1', {
        teacherUid: 'teacher1',
        rosterIds: ['r1'],
        status: 'ended',
      });
      expect(await login('100001')).toEqual({
        matched: false,
        reason: 'no-joinable-session',
      });
    });

    it('fails closed when the attempt cannot be recorded', async () => {
      seedSession();
      const db = admin.firestore() as unknown as {
        runTransaction: (...args: unknown[]) => Promise<unknown>;
      };
      const realRun = db.runTransaction;
      db.runTransaction = async () => {
        throw new Error('contention');
      };
      try {
        expect(await login('100001')).toEqual({
          matched: false,
          reason: 'rate-limited',
        });
      } finally {
        db.runTransaction = realRun;
      }
      expect(h.lastCustomToken).toBeNull();
    });

    it('resets after the window passes', async () => {
      seedSession();
      for (let i = 0; i < 10; i++)
        await login('9000' + String(i).padStart(2, '0'));
      const key = 'pin_login_attempts/vs1__anon-caller';
      h.docStore.set(key, {
        ...h.docStore.get(key),
        windowStart: Date.now() - 16 * 60 * 1000,
      });
      expect(await login('100001')).toMatchObject({ matched: true });
    });
  });

  it('rejects a missing kind', async () => {
    await expectCode(callPinLogin({ data: { pin: '1' } }), 'invalid-argument');
  });

  it('rejects a missing pin', async () => {
    await expectCode(
      callPinLogin({ data: { kind: 'quiz', code: 'ABC' } }),
      'invalid-argument'
    );
  });

  it('rejects a quiz login with no code', async () => {
    await expectCode(
      callPinLogin({ data: { kind: 'quiz', pin: '123456' } }),
      'invalid-argument'
    );
  });

  it('rejects a video-activity login with no sessionId', async () => {
    await expectCode(
      callPinLogin({ data: { kind: 'video-activity', pin: '123456' } }),
      'invalid-argument'
    );
  });

  it('returns matched:false when no joinable quiz session exists', async () => {
    const res = await callPinLogin({
      data: { kind: 'quiz', code: 'ABC123', pin: '123456' },
    });
    expect(res).toMatchObject({
      matched: false,
      reason: 'no-joinable-session',
    });
  });

  it('returns matched:false when the video-activity session is missing', async () => {
    const res = await callPinLogin({
      data: { kind: 'video-activity', sessionId: 'nope', pin: '123456' },
    });
    expect(res).toMatchObject({ matched: false, reason: 'session-not-found' });
  });

  it('returns matched:false when the session has no teacherUid', async () => {
    h.docStore.set('video_activity_sessions/vs1', { rosterIds: ['r1'] });
    const res = await callPinLogin({
      data: { kind: 'video-activity', sessionId: 'vs1', pin: '123456' },
    });
    expect(res).toMatchObject({
      matched: false,
      reason: 'session-missing-teacher',
    });
  });

  it('returns matched:false when the session carries no rosters', async () => {
    h.docStore.set('video_activity_sessions/vs1', { teacherUid: 'teacher1' });
    const res = await callPinLogin({
      data: { kind: 'video-activity', sessionId: 'vs1', pin: '123456' },
    });
    expect(res).toMatchObject({
      matched: false,
      reason: 'no-rosters-on-session',
    });
  });

  it('returns matched:false when no pin_index entry resolves', async () => {
    h.docStore.set('video_activity_sessions/vs1', {
      teacherUid: 'teacher1',
      rosterIds: ['r1'],
    });
    const res = await callPinLogin({
      data: {
        kind: 'video-activity',
        sessionId: 'vs1',
        pin: '123456',
        period: '1',
      },
    });
    expect(res).toMatchObject({ matched: false, reason: 'no-index-entry' });
  });

  it('finds a joinable quiz session even behind 5 non-joinable same-code sessions', async () => {
    // quiz_sessions is never pruned, so a reused code can accumulate past
    // sessions. Seed 5 non-joinable ones ahead of the live one to prove the
    // lookup filters by status in the query instead of sampling a capped page.
    for (let i = 0; i < 5; i++) {
      h.docStore.set(`quiz_sessions/old${i}`, {
        code: 'DUP001',
        status: 'ended',
      });
    }
    h.docStore.set('quiz_sessions/live1', {
      code: 'DUP001',
      status: 'active',
      teacherUid: 'teacher1',
      rosterIds: ['r1'],
    });
    h.docStore.set('users/teacher1/rosters/r1/pin_index/1__123456', {
      pseudonym: 'PS3',
      classId: 'CL1',
      orgId: 'org-orono',
    });

    const res = await callPinLogin({
      data: { kind: 'quiz', code: 'DUP001', pin: '123456', period: '1' },
    });

    expect(res).toEqual({ matched: true, customToken: 'ct:PS3' });
  });

  it('mints an SSO-matching token for a resolved quiz PIN', async () => {
    h.docStore.set('quiz_sessions/qs1', {
      code: 'ABC123',
      status: 'active',
      teacherUid: 'teacher1',
      rosterIds: ['r1'],
    });
    h.docStore.set('users/teacher1/rosters/r1/pin_index/1__123456', {
      pseudonym: 'PS1',
      classId: 'CL1',
      orgId: 'org-orono',
    });

    const res = await callPinLogin({
      data: { kind: 'quiz', code: 'abc 123', pin: '123456', period: '1' },
    });

    expect(res).toEqual({ matched: true, customToken: 'ct:PS1' });
    expect(h.lastCustomToken?.claims).toEqual({
      studentRole: true,
      orgId: 'org-orono',
      classIds: ['CL1'],
      pinLogin: true,
      pinSessionId: 'qs1',
    });
  });

  it('scopes a quiz token to the session the client resolved from the code', async () => {
    for (const id of ['qs-a', 'qs-b']) {
      h.docStore.set(`quiz_sessions/${id}`, {
        code: 'ABC123',
        status: 'active',
        teacherUid: 'teacher1',
        rosterIds: ['r1'],
      });
    }
    h.docStore.set('users/teacher1/rosters/r1/pin_index/1__123456', {
      pseudonym: 'PS1',
      classId: 'CL1',
      orgId: 'org-orono',
    });

    await callPinLogin({
      data: {
        kind: 'quiz',
        code: 'ABC123',
        sessionId: 'qs-b',
        pin: '123456',
        period: '1',
      },
    });

    expect(h.lastCustomToken?.claims).toMatchObject({
      pinSessionId: 'qs-b',
    });

    // A session the code does not resolve to gets no token rather than another session's.
    h.lastCustomToken = null;
    expect(
      await callPinLogin({
        data: {
          kind: 'quiz',
          code: 'ABC123',
          sessionId: 'qs-other',
          pin: '123456',
          period: '1',
        },
      })
    ).toEqual({ matched: false, reason: 'no-joinable-session' });
    expect(h.lastCustomToken).toBeNull();
  });
  it("bridges only the code owner's session, never a colliding one", async () => {
    h.docStore.set('quiz_join_codes/ABC123', { teacherUid: 'teacher1' });
    for (const [id, teacherUid] of [
      ['qs-real', 'teacher1'],
      ['qs-squat', 'attacker'],
    ]) {
      h.docStore.set(`quiz_sessions/${id}`, {
        code: 'ABC123',
        status: 'active',
        teacherUid,
        rosterIds: ['r1'],
      });
    }
    h.docStore.set('users/attacker/rosters/r1/pin_index/1__123456', {
      pseudonym: 'PSX',
      classId: 'CLX',
      orgId: 'org-orono',
    });

    expect(
      await callPinLogin({
        data: {
          kind: 'quiz',
          code: 'ABC123',
          sessionId: 'qs-squat',
          pin: '123456',
          period: '1',
        },
      })
    ).toEqual({ matched: false, reason: 'no-joinable-session' });
    expect(h.lastCustomToken).toBeNull();
  });

  it('mints a token for a resolved video-activity PIN', async () => {
    h.docStore.set('video_activity_sessions/vs1', {
      teacherUid: 'teacher1',
      rosterIds: ['r1'],
    });
    h.docStore.set('users/teacher1/rosters/r1/pin_index/1__123456', {
      pseudonym: 'PS2',
      classId: 'CL2',
      orgId: 'org-orono',
    });
    const res = await callPinLogin({
      data: {
        kind: 'video-activity',
        sessionId: 'vs1',
        pin: '123456',
        period: '1',
      },
    });
    expect(res).toEqual({ matched: true, customToken: 'ct:PS2' });
  });

  it('refuses a video-activity sessionId that names a nested doc', async () => {
    h.docStore.set('video_activity_sessions/vs1/responses/r1', {
      teacherUid: 'teacher1',
      rosterIds: ['r1'],
    });
    h.docStore.set('users/teacher1/rosters/r1/pin_index/1__123456', {
      pseudonym: 'PS2',
      classId: 'CL2',
      orgId: 'org-orono',
    });
    await expectCode(
      callPinLogin({
        data: {
          kind: 'video-activity',
          sessionId: 'vs1/responses/r1',
          pin: '123456',
          period: '1',
        },
      }),
      'invalid-argument'
    );
    expect(h.lastCustomToken).toBeNull();
  });

  describe('allowAnonymousJoin stamp', () => {
    function seedVa(extra: Record<string, unknown>) {
      h.docStore.set('video_activity_sessions/vs1', {
        teacherUid: 'teacher1',
        rosterIds: ['r1'],
        ...extra,
      });
      h.docStore.set('users/teacher1/rosters/r1/pin_index/1__123456', {
        pseudonym: 'PS2',
        classId: 'CL2',
        orgId: 'org-orono',
      });
    }
    const vaLogin = () =>
      callPinLogin({
        data: {
          kind: 'video-activity',
          sessionId: 'vs1',
          pin: '123456',
          period: '1',
        },
      });

    it('rejects a video-activity PIN login stamped false', async () => {
      seedVa({ allowAnonymousJoin: false });
      await expectCode(vaLogin(), 'permission-denied');
      expect(h.lastCustomToken).toBeNull();
    });

    it('rejects a quiz PIN login stamped false', async () => {
      h.docStore.set('quiz_sessions/qs1', {
        code: 'ABC123',
        status: 'active',
        teacherUid: 'teacher1',
        rosterIds: ['r1'],
        allowAnonymousJoin: false,
      });
      await expectCode(
        callPinLogin({
          data: { kind: 'quiz', code: 'ABC123', pin: '123456', period: '1' },
        }),
        'permission-denied'
      );
    });

    it('allows a session stamped true', async () => {
      seedVa({ allowAnonymousJoin: true });
      expect(await vaLogin()).toEqual({ matched: true, customToken: 'ct:PS2' });
    });

    it('allows an unstamped session', async () => {
      seedVa({});
      expect(await vaLogin()).toEqual({ matched: true, customToken: 'ct:PS2' });
    });

    it('allows a view-only share stamped false', async () => {
      seedVa({ allowAnonymousJoin: false, mode: 'view-only' });
      expect(await vaLogin()).toEqual({ matched: true, customToken: 'ct:PS2' });
    });
  });

  it('maps a createCustomToken failure to internal', async () => {
    h.docStore.set('video_activity_sessions/vs1', {
      teacherUid: 'teacher1',
      rosterIds: ['r1'],
    });
    h.docStore.set('users/teacher1/rosters/r1/pin_index/1__123456', {
      pseudonym: 'PS1',
      classId: 'CL1',
      orgId: 'org-orono',
    });
    h.failCustomToken = true;
    await expectCode(
      callPinLogin({
        data: {
          kind: 'video-activity',
          sessionId: 'vs1',
          pin: '123456',
          period: '1',
        },
      }),
      'internal'
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('getPseudonymsForAssignmentV1', () => {
  const TEACHER = {
    uid: 'teacher1',
    token: { email: 'teacher@orono.k12.mn.us', email_verified: true },
  };
  const ASSIGNMENT = 'asn-1';

  // OneRoster stub: the teacher teaches CL1 only (SID-A, SID-B); CL9 is a class
  // they do NOT teach and enrolls SID-FOREIGN.
  function seedOneRoster() {
    h.axiosGet = async (url: string) => {
      if (url.endsWith('/users'))
        return { data: { users: [{ sourcedId: 'T-1', role: 'teacher' }] } };
      if (url.endsWith('/users/T-1/classes'))
        return { data: { classes: [{ sourcedId: 'CL1' }] } };
      if (url.endsWith('/classes/CL1/students'))
        return {
          data: {
            users: [
              { sourcedId: 'SID-A', givenName: 'Alex', familyName: 'Lee' },
              { sourcedId: 'SID-B', givenName: 'Pat', familyName: 'Smith' },
            ],
          },
        };
      if (url.endsWith('/classes/CL9/students'))
        return {
          data: {
            users: [
              { sourcedId: 'SID-FOREIGN', givenName: 'Nope', familyName: 'X' },
            ],
          },
        };
      throw new Error('unexpected url: ' + url);
    };
  }

  it('rejects a caller with no assignmentId and no refs', async () => {
    await expectCode(
      callPseudonymsForAssignment({ auth: TEACHER, data: {} }),
      'invalid-argument'
    );
  });

  it('rejects a student-role caller', async () => {
    await expectCode(
      callPseudonymsForAssignment({
        auth: { uid: 's', token: { studentRole: true } },
        data: { assignmentId: ASSIGNMENT, classId: 'CL1' },
      }),
      'permission-denied'
    );
  });

  it('legacy classId path resolves the whole class and is unchanged by D2', async () => {
    seedOneRoster();
    const res = await callPseudonymsForAssignment({
      auth: TEACHER,
      data: { assignmentId: ASSIGNMENT, classId: 'CL1' },
    });
    expect(Object.keys(res.pseudonyms).sort()).toEqual(['SID-A', 'SID-B']);
    expect(res.pseudonyms['SID-A'].studentUid).toBe(
      computeStudentUid('SID-A', HMAC, DEFAULT_CLASSLINK_ORG_ID)
    );
    expect(res.pseudonyms['SID-A'].assignmentPseudonym).toBe(
      assignmentPseudonym(
        computeStudentUid('SID-A', HMAC, DEFAULT_CLASSLINK_ORG_ID),
        ASSIGNMENT
      )
    );
    expect(res.pseudonyms['SID-A'].targetRefKey).toBe('classlink:SID-A');
    expect(res.skipped).toBeUndefined();
  });

  it('names a student who has left the class apart from the class list, and remembers who is in it now', async () => {
    seedOneRoster();
    const base = h.axiosGet!;
    h.axiosGet = async (url: string, cfg?: unknown) => {
      if (url.endsWith('/users/SID-OLD'))
        return {
          data: {
            user: {
              sourcedId: 'SID-OLD',
              givenName: 'Sam',
              familyName: 'Moved',
              role: 'student',
            },
          },
        };
      if (url.endsWith('/users/SID-TCH'))
        return {
          data: { user: { sourcedId: 'SID-TCH', role: 'teacher' } },
        };
      if (url.endsWith('/users/SID-GONE')) throw new Error('404');
      return base(url, cfg);
    };
    const recent = Date.now() - 1000;
    h.docStore.set('classlink_class_members/teacher1__CL1', {
      members: {
        'SID-A': recent,
        'SID-OLD': recent,
        'SID-GONE': recent,
        'SID-TCH': recent,
      },
    });
    // Another teacher's record of the same class is never used.
    h.docStore.set('classlink_class_members/other__CL1', {
      members: { 'SID-OTHER': recent },
    });

    const res = await callPseudonymsForAssignment({
      auth: TEACHER,
      data: { assignmentId: ASSIGNMENT, classId: 'CL1' },
    });

    expect(Object.keys(res.pseudonyms).sort()).toEqual(['SID-A', 'SID-B']);
    expect(Object.keys(res.formerPseudonyms ?? {})).toEqual(['SID-OLD']);
    expect(res.formerPseudonyms?.['SID-OLD']).toMatchObject({
      studentUid: computeStudentUid('SID-OLD', HMAC, DEFAULT_CLASSLINK_ORG_ID),
      givenName: 'Sam',
      familyName: 'Moved',
    });
    const written = h.docStore.get('classlink_class_members/teacher1__CL1') as {
      members: Record<string, number>;
    };
    expect(Object.keys(written.members)).toContain('SID-B');
  });

  it('refs path resolves only the targeted subset of a class', async () => {
    seedOneRoster();
    h.docStore.set('users/teacher1/rosters/r1', { classlinkClassId: 'CL1' });

    const res = await callPseudonymsForAssignment({
      auth: TEACHER,
      data: {
        assignmentId: ASSIGNMENT,
        targetStudents: [{ kind: 'classlink', sourcedId: 'SID-B' }],
      },
    });

    expect(Object.keys(res.pseudonyms)).toEqual(['SID-B']);
    expect(res.pseudonyms['SID-B'].givenName).toBe('Pat');
    expect(res.pseudonyms['SID-B'].studentUid).toBe(
      computeStudentUid('SID-B', HMAC, DEFAULT_CLASSLINK_ORG_ID)
    );
    expect(res.pseudonyms['SID-B'].assignmentPseudonym).toBe(
      assignmentPseudonym(
        computeStudentUid('SID-B', HMAC, DEFAULT_CLASSLINK_ORG_ID),
        ASSIGNMENT
      )
    );
    expect(res.skipped).toEqual([]);
  });

  it('never resolves a ref outside the classes the caller teaches', async () => {
    seedOneRoster();
    // CL9 forged onto the teacher's own (client-writable) roster doc;
    // ClassLink re-verification still refuses it.
    h.docStore.set('users/teacher1/rosters/r1', { classlinkClassId: 'CL1' });
    h.docStore.set('users/teacher1/rosters/r2', { classlinkClassId: 'CL9' });

    const res = await callPseudonymsForAssignment({
      auth: TEACHER,
      data: {
        assignmentId: ASSIGNMENT,
        targetStudents: [
          { kind: 'classlink', sourcedId: 'SID-A' },
          { kind: 'classlink', sourcedId: 'SID-FOREIGN' },
        ],
      },
    });

    expect(Object.keys(res.pseudonyms)).toEqual(['SID-A']);
    expect(res.skipped).toEqual([
      {
        ref: { kind: 'classlink', sourcedId: 'SID-FOREIGN' },
        reason: 'not-in-teacher-classes',
      },
    ]);
  });

  it('skips test refs when the caller is not a test-class authority', async () => {
    seedOneRoster();
    seedDomain('org-orono', '@orono.k12.mn.us');
    h.docStore.set('users/teacher1/rosters/r1', { testClassId: 'tc1' });
    h.docStore.set('organizations/org-orono/testClasses/tc1', {
      memberEmails: ['kid@orono.k12.mn.us'],
    });

    const res = await callPseudonymsForAssignment({
      auth: TEACHER,
      data: {
        assignmentId: ASSIGNMENT,
        targetStudents: [{ kind: 'test', email: 'Kid@orono.k12.mn.us' }],
      },
    });

    expect(res.pseudonyms).toEqual({});
    expect(res.skipped).toEqual([
      {
        ref: { kind: 'test', email: 'kid@orono.k12.mn.us' },
        reason: 'test-class-not-authorized',
      },
    ]);
  });

  it('resolves a test ref for a super admin, keyed by lowercased email', async () => {
    seedOneRoster();
    seedDomain('org-orono', '@orono.k12.mn.us');
    h.docStore.set('organizations/orono/members/teacher@orono.k12.mn.us', {
      roleId: 'super_admin',
      status: 'active',
    });
    h.docStore.set('users/teacher1/rosters/r1', { testClassId: 'tc1' });
    h.docStore.set('organizations/org-orono/testClasses/tc1', {
      memberEmails: ['Kid@orono.k12.mn.us'],
    });

    const res = await callPseudonymsForAssignment({
      auth: TEACHER,
      data: {
        assignmentId: ASSIGNMENT,
        targetStudents: [{ kind: 'test', email: 'kid@orono.k12.mn.us' }],
      },
    });

    const uid = computeStudentUid(
      'test:kid@orono.k12.mn.us',
      HMAC,
      DEFAULT_CLASSLINK_ORG_ID
    );
    expect(res.pseudonyms['kid@orono.k12.mn.us'].studentUid).toBe(uid);
    expect(res.pseudonyms['kid@orono.k12.mn.us'].givenName).toBe('kid');
    expect(res.pseudonyms['kid@orono.k12.mn.us'].targetRefKey).toBe(
      'test:kid@orono.k12.mn.us'
    );
  });

  describe('legacy test-class branch', () => {
    const seedTestClass = () => {
      seedDomain('org-orono', '@orono.k12.mn.us');
      h.docStore.set(
        'organizations/org-orono/members/teacher@orono.k12.mn.us',
        { roleId: 'teacher', status: 'active' }
      );
      h.docStore.set('organizations/org-orono/testClasses/tc1', {
        memberEmails: ['kid@orono.k12.mn.us'],
      });
    };
    const ask = () =>
      callPseudonymsForAssignment({
        auth: TEACHER,
        data: { assignmentId: ASSIGNMENT, classId: 'tc1', orgId: 'org-orono' },
      });

    it('denies an org member who forged the test class id onto their own roster', async () => {
      seedTestClass();
      h.docStore.set('users/teacher1/rosters/r1', { testClassId: 'tc1' });
      await expectCode(ask(), 'permission-denied');
    });

    it('denies an org member who has no roster for the test class either', async () => {
      seedTestClass();
      await expectCode(ask(), 'permission-denied');
    });

    it('resolves the test class for a domain admin', async () => {
      seedTestClass();
      h.docStore.set(
        'organizations/org-orono/members/teacher@orono.k12.mn.us',
        { roleId: 'domain_admin', status: 'active' }
      );
      const res = await ask();
      expect(Object.keys(res.pseudonyms)).toEqual(['kid@orono.k12.mn.us']);
      expect(res.pseudonyms['kid@orono.k12.mn.us'].givenName).toBe('kid');
    });

    it('resolves the test class for a super admin', async () => {
      seedTestClass();
      h.docStore.set('organizations/orono/members/teacher@orono.k12.mn.us', {
        roleId: 'super_admin',
        status: 'active',
      });
      const res = await ask();
      expect(Object.keys(res.pseudonyms)).toEqual(['kid@orono.k12.mn.us']);
    });
  });

  it('ignores malformed refs and falls back to the classId path', async () => {
    seedOneRoster();
    const res = await callPseudonymsForAssignment({
      auth: TEACHER,
      data: {
        assignmentId: ASSIGNMENT,
        classId: 'CL1',
        targetStudents: [{ kind: 'bogus' }, 'nope'],
      },
    });
    expect(Object.keys(res.pseudonyms).sort()).toEqual(['SID-A', 'SID-B']);
  });
});

// ---------------------------------------------------------------------------
// getPseudonymsForAssignmentV1 — caller identity verification
// ---------------------------------------------------------------------------
//
// SECURITY: an email/password account can self-report ANY email address at
// sign-up — the ID token still carries that email with `email_verified:
// false`. `teacherEmail` (from `request.auth.token.email`) drives the
// ClassLink "teaches this class" re-verification (`filter='email=...'`
// against OneRoster) below — an authorization decision. Trusting it
// unverified would let an attacker claim a real teacher's ClassLink identity
// and pull that teacher's roster pseudonyms (real student names). Same rail
// as setAssignmentTargetsV1 / organizationUserActivity.ts / isAdmin().
describe('getPseudonymsForAssignmentV1 — caller identity verification', () => {
  const EMAIL = 'teacher@orono.k12.mn.us';
  const ASSIGNMENT = 'asn-1';

  it('SECURITY: rejects a self-reported teacher email that is not verified', async () => {
    await expectCode(
      callPseudonymsForAssignment({
        auth: {
          uid: 'teacher1',
          token: { email: EMAIL, email_verified: false },
        },
        data: { assignmentId: ASSIGNMENT, classId: 'CL1' },
      }),
      'permission-denied'
    );
    // The spoofed caller must never reach ClassLink re-verification.
    expect(h.axiosGet).toBeNull();
  });

  it('rejects a token with no email_verified claim at all', async () => {
    await expectCode(
      callPseudonymsForAssignment({
        auth: { uid: 'teacher1', token: { email: EMAIL } },
        data: { assignmentId: ASSIGNMENT, classId: 'CL1' },
      }),
      'permission-denied'
    );
  });

  it('allows a verified teacher email through past the identity gate', async () => {
    h.axiosGet = async (url: string) => {
      if (url.endsWith('/users'))
        return { data: { users: [{ sourcedId: 'T-1', role: 'teacher' }] } };
      if (url.endsWith('/users/T-1/classes'))
        return { data: { classes: [{ sourcedId: 'CL1' }] } };
      if (url.endsWith('/classes/CL1/students')) return { data: { users: [] } };
      throw new Error('unexpected url: ' + url);
    };
    const res = await callPseudonymsForAssignment({
      auth: { uid: 'teacher1', token: { email: EMAIL, email_verified: true } },
      data: { assignmentId: ASSIGNMENT, classId: 'CL1' },
    });
    expect(res.pseudonyms).toEqual({});
  });
});

describe('studentFirstName', () => {
  it('uses the given name, then the first word of the full name', () => {
    expect(studentFirstName(' Sam ', 'Samuel Jones')).toBe('Sam');
    expect(studentFirstName('', ' Samuel  Jones')).toBe('Samuel');
    expect(studentFirstName(undefined, 'Riley')).toBe('Riley');
  });

  it("falls back to 'Student' when there is no usable name", () => {
    expect(studentFirstName(undefined, undefined)).toBe('Student');
    expect(studentFirstName('  ', '  ')).toBe('Student');
    expect(studentFirstName('x'.repeat(61), 'Sam')).toBe('Student');
  });
});

describe('loadTeacherClassIds paging', () => {
  const creds = {
    classlinkClientId: 'cl-id',
    classlinkClientSecret: 'cl-secret',
    tenantUrl: 'https://tenant.example.com',
  };
  const classes = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ sourcedId: `class-${i}` }));
  const serve = (total: number) => {
    h.axiosGet = async (url: string, cfg?: unknown) => {
      if (url.endsWith('/users'))
        return { data: { users: [{ sourcedId: 'T1', role: 'teacher' }] } };
      const params = (cfg as { params?: { offset?: string; limit?: string } })
        .params;
      const offset = Number(params?.offset ?? 0);
      const limit = Number(params?.limit ?? total);
      return {
        data: { classes: classes(total).slice(offset, offset + limit) },
      };
    };
  };

  it('reads a class list longer than one page', async () => {
    serve(250);
    const ids = await loadTeacherClassIds('teacher@school.org', creds);
    expect(ids?.size).toBe(250);
    expect(ids?.has('class-249')).toBe(true);
  });

  it('fails as unavailable, never with part of the list, at the page cap', async () => {
    h.axiosGet = async (url: string) => {
      if (url.endsWith('/users'))
        return { data: { users: [{ sourcedId: 'T1', role: 'teacher' }] } };
      return { data: { classes: classes(200) } };
    };
    await expect(
      loadTeacherClassIds('teacher@school.org', creds)
    ).rejects.toMatchObject({
      code: 'unavailable',
      details: { reason: 'class-list-truncated' },
    });
  });

  it('reads a list too long to read as unconfirmed for callers that tell it from an outage (AB-365)', async () => {
    h.axiosGet = async (url: string) => {
      if (url.endsWith('/users'))
        return { data: { users: [{ sourcedId: 'T1', role: 'teacher' }] } };
      return { data: { classes: classes(200) } };
    };
    await expect(
      loadConfirmableTeacherClassIds('teacher@school.org', creds)
    ).resolves.toBeNull();
    h.axiosGet = async () => ({ data: { status: 'maintenance' } });
    await expect(
      loadConfirmableTeacherClassIds('teacher@school.org', creds)
    ).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('fails as unavailable when the users lookup has no list', async () => {
    h.axiosGet = async () => ({ data: { status: 'maintenance' } });
    await expect(
      loadTeacherClassIds('teacher@school.org', creds)
    ).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('fails as unavailable when the first class page is not a list', async () => {
    h.axiosGet = async (url: string) => {
      if (url.endsWith('/users'))
        return { data: { users: [{ sourcedId: 'T1', role: 'teacher' }] } };
      return { data: '<html>down</html>' };
    };
    await expect(
      loadTeacherClassIds('teacher@school.org', creds)
    ).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('reads exactly one full page when the next page leaves out the key', async () => {
    h.axiosGet = async (url: string, cfg?: unknown) => {
      if (url.endsWith('/users'))
        return { data: { users: [{ sourcedId: 'T1', role: 'teacher' }] } };
      const offset = Number(
        (cfg as { params?: { offset?: string } }).params?.offset ?? 0
      );
      return { data: offset === 0 ? { classes: classes(200) } : {} };
    };
    const ids = await loadTeacherClassIds('teacher@school.org', creds);
    expect(ids?.size).toBe(200);
  });

  it('stops paging a class roster once the ClassLink budget has passed', async () => {
    let requests = 0;
    h.axiosGet = async () => {
      requests += 1;
      return { data: { users: Array.from({ length: 200 }, () => ({})) } };
    };
    await expect(
      loadClassStudentIds('class-1', creds, Date.now() - 100_000)
    ).rejects.toMatchObject({ code: 'unavailable' });
    expect(requests).toBe(0);
  });

  it('requests no second page once the budget passes after the first', async () => {
    let requests = 0;
    const start = Date.now();
    const spy = vi.spyOn(Date, 'now');
    h.axiosGet = async () => {
      requests += 1;
      spy.mockReturnValue(start + 100_000);
      return { data: { users: Array.from({ length: 200 }, () => ({})) } };
    };
    try {
      spy.mockReturnValue(start);
      await expect(
        loadClassStudentIds('class-1', creds, start)
      ).rejects.toMatchObject({ code: 'unavailable' });
      expect(requests).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('reads a class with no students when the key is left out', async () => {
    h.axiosGet = async () => ({ data: {} });
    const ids = await loadClassStudentIds('class-1', creds);
    expect(ids.size).toBe(0);
  });
});
