/* eslint-disable @typescript-eslint/require-await -- mocks mirror the async Admin SDK surface. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

interface Hoisted {
  taught: Set<string> | null | Error;
  authority: boolean;
  users: Record<string, unknown>[];
  orgId: string | null;
}
const h = vi.hoisted((): Hoisted => ({
  taught: null,
  authority: false,
  users: [],
  orgId: 'orono',
}));

vi.mock('./functionsInit', () => ({}));
vi.mock('./secrets', () => ({
  CLASSLINK_CLIENT_ID: { value: () => 'id' },
  CLASSLINK_CLIENT_SECRET: { value: () => 'secret' },
  CLASSLINK_TENANT_URL: { value: () => 'https://tenant' },
}));
vi.mock('firebase-functions/v2/https', () => {
  class HttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  }
  return { onCall: (_o: unknown, fn: unknown) => fn, HttpsError };
});
vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_o: unknown, fn: unknown) => fn,
}));
vi.mock('./classlinkShared', () => ({
  ALLOWED_ORIGINS: [],
  DEFAULT_CLASSLINK_ORG_ID: 'orono',
  normalizeEmailDomain: (email: string) => email.slice(email.indexOf('@')),
  resolveOrgIdForDomain: async () => h.orgId,
}));
vi.mock('./studentIdentity', () => ({
  loadConfirmableTeacherClassIds: async () => {
    if (h.taught instanceof Error) throw h.taught;
    return h.taught;
  },
}));
vi.mock('./studentTargetDirectory', () => ({
  isTestClassAuthority: async () => h.authority,
}));
vi.mock('./viewAsGuard', () => ({ assertViewAsAllowed: async () => null }));
vi.mock('./firebaseAdmin', () => ({
  firestore: () => db,
  auth: () => ({
    getUsers: async (ids: { uid: string }[]) => ({
      users: h.users.filter((u) => ids.some((i) => i.uid === u.uid)),
    }),
  }),
}));

type Doc = Record<string, unknown>;
const docs: Record<string, Doc> = {};
const snap = (path: string) => ({
  exists: path in docs,
  data: () => docs[path],
  get: (k: string) => docs[path]?.[k],
});
const db = {
  doc: (path: string) => ({ path, get: async () => snap(path) }),
  collection: (c: string) => ({
    doc: (id: string) => ({ path: `${c}/${id}` }),
    select: () => ({
      limit: () => ({
        get: async () => ({
          docs: Object.keys(docs)
            .filter((p) => p.startsWith(`${c}/`))
            .map((p) => ({ id: p.slice(c.length + 1) })),
        }),
      }),
    }),
  }),
  collectionGroup: () => ({
    select: () => ({
      get: async () => ({
        docs: Object.keys(docs)
          .filter((p) => /^users\/[^/]+\/rosters\/[^/]+$/.test(p))
          .map((p) => {
            const uid = p.split('/')[1];
            return {
              ref: { parent: { parent: { id: uid, parent: { id: 'users' } } } },
            };
          }),
      }),
    }),
  }),
  getAll: async (...refs: { path: string }[]) => refs.map((r) => snap(r.path)),
  runTransaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
    fn({
      get: async (r: { path: string }) => snap(r.path),
      set: (r: { path: string }, d: Doc, o?: { merge?: boolean }) => {
        docs[r.path] = o?.merge ? { ...docs[r.path], ...d } : d;
      },
    }),
};

import {
  refreshMyClassesV1,
  refreshVerifiedClasses,
  runVerifiedClassesFill,
  FILL_STALE_MS,
  REFRESH_COOLDOWN_MS,
} from './verifiedClasses';

const callRefresh = refreshMyClassesV1 as unknown as (req: {
  auth?: { uid: string; token: Doc };
}) => Promise<{ count: number; classlinkAt: number | null }>;

beforeEach(() => {
  for (const k of Object.keys(docs)) delete docs[k];
  h.taught = null;
  h.authority = false;
  h.users = [];
  h.orgId = 'orono';
});

describe('refreshVerifiedClasses', () => {
  it('stores taught classes and, for a test-class authority, the org test classes', async () => {
    h.taught = new Set(['cl-1']);
    h.authority = true;
    docs['organizations/orono/testClasses/mock-a'] = {};
    const out = await refreshVerifiedClasses(
      db as never,
      'u',
      't@orono.k12.mn.us'
    );
    expect(out.ids).toEqual(['cl-1', 'mock-a']);
  });

  it('gives a plain teacher no test classes', async () => {
    h.taught = new Set(['cl-1']);
    docs['organizations/orono/testClasses/mock-a'] = {};
    const out = await refreshVerifiedClasses(
      db as never,
      'u',
      't@orono.k12.mn.us'
    );
    expect(out.ids).toEqual(['cl-1']);
  });

  it('keeps the stored ClassLink classes when ClassLink is down', async () => {
    docs['verified_classes/u'] = {
      classlink: ['cl-1'],
      classlinkAt: 1,
      lms: ['schoology:9'],
    };
    h.taught = new Error('unavailable');
    const out = await refreshVerifiedClasses(
      db as never,
      'u',
      't@orono.k12.mn.us'
    );
    expect(out.ids).toEqual(['cl-1', 'schoology:9']);
    expect(out.classlinkAt).toBe(1);
  });

  it('drops the stored ClassLink classes when the class list is too long to confirm', async () => {
    docs['verified_classes/u'] = {
      classlink: ['cl-1'],
      classlinkAt: 1,
      lms: ['schoology:9'],
    };
    h.taught = null;
    const out = await refreshVerifiedClasses(
      db as never,
      'u',
      't@orono.k12.mn.us',
      undefined,
      5
    );
    expect(out.ids).toEqual(['schoology:9']);
  });
});

describe('refreshVerifiedClasses outside Orono', () => {
  it('stores ids qualified with the district of the teacher', async () => {
    h.orgId = 'lakev';
    h.taught = new Set(['cl-1', 'schoology:9']);
    const out = await refreshVerifiedClasses(
      db as never,
      'u',
      't@lakev.k12.mn.us'
    );
    expect(out.ids).toEqual(['lakev:cl-1', 'schoology:9']);
  });

  it('writes no new class ids when the district is unknown', async () => {
    h.orgId = null;
    h.taught = new Set(['cl-1']);
    const out = await refreshVerifiedClasses(
      db as never,
      'u',
      't@elsewhere.org'
    );
    expect(out.ids).toEqual([]);
    expect(out.classlinkAt).toBeUndefined();
  });
});

describe('refreshMyClassesV1', () => {
  it('refuses students and unverified addresses', async () => {
    for (const token of [
      { email: 's@orono.k12.mn.us', email_verified: true, studentRole: true },
      { email: 't@orono.k12.mn.us', email_verified: false },
    ]) {
      await expect(
        callRefresh({ auth: { uid: 'u', token } })
      ).rejects.toMatchObject({
        code: 'permission-denied',
      });
    }
    await expect(callRefresh({})).rejects.toMatchObject({
      code: 'unauthenticated',
    });
  });

  it("writes only the caller's own list", async () => {
    h.taught = new Set(['cl-1', 'cl-2']);
    const out = await callRefresh({
      auth: {
        uid: 'me',
        token: { email: 'T@orono.k12.mn.us', email_verified: true },
      },
    });
    expect(out.count).toBe(2);
    expect(Object.keys(docs)).toEqual(['verified_classes/me']);
  });
});

describe('refreshMyClassesV1 cooldown', () => {
  const me = {
    uid: 'me',
    token: { email: 't@orono.k12.mn.us', email_verified: true },
  };

  it('serves the stored list instead of calling ClassLink again inside the cooldown', async () => {
    h.taught = new Set(['cl-1']);
    const first = await callRefresh({ auth: me });
    expect(first.count).toBe(1);
    h.taught = new Set(['cl-1', 'cl-2']);
    const second = await callRefresh({ auth: me });
    expect(second.count).toBe(1);
    expect(docs['verified_classes/me']?.ids).toEqual(['cl-1']);
  });

  it('refreshes again once the cooldown has passed', async () => {
    h.taught = new Set(['cl-1']);
    await callRefresh({ auth: me });
    docs['verified_classes/me'].refreshedAt =
      Date.now() - REFRESH_COOLDOWN_MS - 1;
    h.taught = new Set(['cl-1', 'cl-2']);
    const out = await callRefresh({ auth: me });
    expect(out.count).toBe(2);
  });

  it('throttles even when ClassLink is down', async () => {
    h.taught = new Error('unavailable');
    await callRefresh({ auth: me });
    h.taught = new Set(['cl-1']);
    const out = await callRefresh({ auth: me });
    expect(out.classlinkAt).toBeNull();
    expect(docs['verified_classes/me']?.classlink).toEqual([]);
  });
});

describe('runVerifiedClassesFill', () => {
  it('fills missing and stale lists for staff roster owners only', async () => {
    const now = 10 * FILL_STALE_MS;
    docs['users/a/rosters/r1'] = {};
    docs['users/b/rosters/r1'] = {};
    docs['users/c/rosters/r1'] = {};
    docs['users/kid/rosters/r1'] = {};
    docs['verified_classes/b'] = { classlinkAt: now - 1 };
    docs['verified_classes/c'] = { classlinkAt: now - FILL_STALE_MS - 1 };
    h.users = [
      { uid: 'a', email: 'a@orono.k12.mn.us', emailVerified: true },
      { uid: 'b', email: 'b@orono.k12.mn.us', emailVerified: true },
      { uid: 'c', email: 'c@orono.k12.mn.us', emailVerified: true },
      {
        uid: 'kid',
        email: 'k@orono.k12.mn.us',
        emailVerified: true,
        customClaims: { studentRole: true },
      },
    ];
    h.taught = new Set(['cl-1']);
    const out = await runVerifiedClassesFill(db as never, now);
    expect(out).toEqual({
      owners: 3,
      written: 2,
      skipped: 1,
      remaining: 0,
      attempted: 2,
    });
    expect(docs['verified_classes/a']?.ids).toEqual(['cl-1']);
    expect(docs['verified_classes/c']?.ids).toEqual(['cl-1']);
    expect(docs['verified_classes/kid']).toBeUndefined();
  });

  it('leaves a teacher due when ClassLink does not answer', async () => {
    docs['users/a/rosters/r1'] = {};
    h.users = [{ uid: 'a', email: 'a@orono.k12.mn.us', emailVerified: true }];
    h.taught = new Error('unavailable');
    const out = await runVerifiedClassesFill(db as never, 5);
    expect(out.remaining).toBe(1);
    expect(docs['verified_classes/a']?.classlinkAt).toBeUndefined();
  });
});
