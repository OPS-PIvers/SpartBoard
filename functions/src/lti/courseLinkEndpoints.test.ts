/**
 * Tests for the Schoology class↔course linking callables (Item D part 2):
 *
 *   linkLtiCourseV1            — trust anchor (session ownership + context seen),
 *                                owned-class check, transactional no-hijack write.
 *   ltiSuggestClassLinkMatchV1 — transient NRPS∩OneRoster email overlap → the
 *                                best-match class id (emails never returned).
 *
 * firebase-admin (sessions, the per-context membership doc, the link doc +
 * runTransaction), NRPS, OneRoster, AGS token, and the platform config are all
 * mocked so the gating + matching logic is exercised without a live backend.
 */

/* eslint-disable @typescript-eslint/require-await -- mock async handlers mirror
   the async Admin-SDK / network surface without awaiting anything. */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Staff is decided by an org member doc (districtStaff.ts); here any verified non-student token is staff.
const districtStaffMock = vi.hoisted(() =>
  vi.fn(
    (
      _db: unknown,
      token: { email_verified?: boolean; studentRole?: unknown }
    ): Promise<boolean> =>
      Promise.resolve(
        token.email_verified === true && token.studentRole !== true
      )
  )
);
vi.mock('../districtStaff', () => ({
  isDistrictStaffToken: districtStaffMock,
}));

vi.mock('firebase-functions/v2/https', () => {
  class HttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
      this.name = 'HttpsError';
    }
  }
  return { onCall: (_o: unknown, handler: unknown) => handler, HttpsError };
});

vi.mock('firebase-functions/params', () => ({
  defineSecret: (name: string) => ({
    value: () =>
      name === 'CLASSLINK_TENANT_URL'
        ? 'https://tenant.example'
        : `secret:${name}`,
  }),
}));

// ── Configurable Firestore state ────────────────────────────────────────────
let sessionDoc: { exists: boolean; data: () => unknown };
let contextDoc: { exists: boolean; data: () => unknown };
// The caller's own ClassLink rosters' classlinkClassIds (suggest ownership gate).
let ownedRosters: string[] = [];
// The caller's own admin test-class slugs (mock ClassLink rosters).
let ownedTestClasses: string[] = [];
// The caller's own seen-section docs, keyed by contextId.
const seenSections = new Map<string, { sessionId: string }>();
const courseLinks = new Map<string, Record<string, unknown>>();
const linkQuery = { fail: false };

vi.mock('../firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: vi.fn(() => ({
    collection: (name: string) => {
      if (name === 'quiz_sessions' || name === 'video_activity_sessions') {
        return { doc: () => ({ get: async () => sessionDoc }) };
      }
      if (name === 'lti_session_memberships') {
        return {
          doc: () => ({
            collection: () => ({
              doc: () => ({ get: async () => contextDoc }),
            }),
          }),
        };
      }
      if (name === 'lti_course_links') {
        return {
          doc: (ctx: string) => ({
            _ctx: ctx,
            get: async () => ({
              exists: courseLinks.has(ctx),
              data: () => courseLinks.get(ctx),
            }),
            delete: async () => {
              courseLinks.delete(ctx);
            },
          }),
          where: (field: string, _op: string, value: string) => {
            const q = {
              limit: () => q,
              get: async () => {
                if (linkQuery.fail) throw new Error('query failed');
                return {
                  docs: [...courseLinks]
                    .filter(([, v]) => v[field] === value)
                    .map(([id, v]) => ({
                      id,
                      data: () => v,
                      ref: { _ctx: id },
                    })),
                };
              },
            };
            return q;
          },
        };
      }
      if (name === 'users') {
        return {
          doc: () => ({
            collection: () => ({
              doc: (ctx: string) => ({
                get: async () => ({
                  exists: seenSections.has(ctx),
                  data: () => seenSections.get(ctx),
                }),
                delete: async () => {
                  seenSections.delete(ctx);
                },
              }),
              get: async () => ({
                docs: [
                  ...ownedRosters.map((cid) => ({
                    data: () => ({ classlinkClassId: cid }),
                  })),
                  ...ownedTestClasses.map((tid) => ({
                    data: () => ({ testClassId: tid }),
                  })),
                ],
              }),
            }),
          }),
        };
      }
      throw new Error(`unexpected collection ${name}`);
    },
    batch: () => ({
      delete: (ref: { _ctx: string }) => courseLinks.delete(ref._ctx),
      commit: async () => undefined,
    }),
    runTransaction: async (
      fn: (tx: {
        get: (ref: { _ctx: string }) => Promise<{
          exists: boolean;
          data: () => unknown;
        }>;
        set: (
          ref: { _ctx: string },
          data: Record<string, unknown>,
          opts?: unknown
        ) => void;
        delete: (ref: { _ctx: string }) => void;
      }) => Promise<unknown>
    ) =>
      fn({
        get: async (ref) =>
          '_ctx' in ref
            ? {
                exists: courseLinks.has(ref._ctx),
                data: () => courseLinks.get(ref._ctx),
              }
            : (ref as unknown as { get: () => Promise<never> }).get(),
        set: (ref, data) =>
          courseLinks.set(ref._ctx, {
            ...(courseLinks.get(ref._ctx) ?? {}),
            ...data,
          }),
        delete: (ref) => courseLinks.delete(ref._ctx),
      }),
  })),
}));

const { dropLinkedSectionPeriodMock } = vi.hoisted(() => ({
  dropLinkedSectionPeriodMock: vi.fn(async () => true),
}));
vi.mock('./nrpsStore', async (orig) => ({
  ...(await orig<typeof import('./nrpsStore')>()),
  dropLinkedSectionPeriod: dropLinkedSectionPeriodMock,
}));

vi.mock('./config', async (orig) => ({
  ...(await orig<typeof import('./config')>()),
  getLtiPlatformConfig: vi
    .fn()
    .mockResolvedValue({ clientId: 'client-1', tokenUrl: 'https://lms/token' }),
}));

vi.mock('./ags', () => ({
  getAgsAccessToken: vi.fn().mockResolvedValue('nrps-token'),
}));

const { fetchNrpsMembersMock } = vi.hoisted(() => ({
  fetchNrpsMembersMock: vi.fn(),
}));
vi.mock('./nrps', () => ({ fetchNrpsMembers: fetchNrpsMembersMock }));

const { fetchClassStudentsMock } = vi.hoisted(() => ({
  fetchClassStudentsMock: vi.fn(),
}));
vi.mock('../classroomAddonAuth', () => ({
  classroomAddonNet: { fetchClassStudents: fetchClassStudentsMock },
}));

// ClassLink's answer for the caller (defaults to their roster classes); roster docs alone never prove a class is taught.
const taught = vi.hoisted(() => ({
  ids: null as Set<string> | null,
  uncertain: false,
}));
const taughtMock = vi.hoisted(() =>
  vi.fn(
    async (
      _db: unknown,
      _uid: string,
      _email: string | undefined,
      ids: readonly string[]
    ) => ({
      taught: new Set(
        ids.filter((id) => (taught.ids ?? new Set(ownedRosters)).has(id))
      ),
      uncertain: taught.uncertain,
    })
  )
);
vi.mock('../verifiedClasses', () => ({
  loadAuthorizedTestClassIds: vi.fn(async () => ownedTestClasses),
}));
vi.mock('./taughtClasses', () => ({ taughtClassLinkClassIds: taughtMock }));

import {
  linkLtiCourseV1,
  ltiSuggestClassLinkMatchV1,
  ltiUnlinkSectionV1,
} from './courseLinkEndpoints';

type Req = {
  auth?: { uid: string; token: Record<string, unknown> };
  data: unknown;
};
const callLink = linkLtiCourseV1 as unknown as (r: Req) => Promise<unknown>;
const callUnlink = ltiUnlinkSectionV1 as unknown as (
  r: Req
) => Promise<unknown>;
const callSuggest = ltiSuggestClassLinkMatchV1 as unknown as (
  r: Req
) => Promise<{
  suggestion: { classlinkClassId: string; overlap: number } | null;
  reason?: string;
  ambiguous?: boolean;
}>;

const INSTRUCTOR =
  'http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor';
const LEARNER = 'http://purl.imsglobal.org/vocab/lis/v2/membership#Learner';
const TEACHER = {
  uid: 'teacher-1',
  token: { email: 't@orono.k12.mn.us', email_verified: true },
};
const TEACHER_MEMBER = {
  userId: 't1',
  givenName: '',
  familyName: '',
  email: 't@orono.k12.mn.us',
  roles: [INSTRUCTOR],
  status: 'Active',
};
const seenSession = () => {
  sessionDoc = { exists: true, data: () => ({ teacherUid: 'teacher-1' }) };
  contextDoc = {
    exists: true,
    data: () => ({
      contextTitle: 'Algebra 1 · P1',
      contextMembershipsUrl: 'https://lms/ctx/members',
      teacherUid: 'teacher-1',
    }),
  };
};
/** Simulates a privacy-stripped relaunch where the LMS omits the context title. */
const seenSessionNullTitle = () => {
  sessionDoc = { exists: true, data: () => ({ teacherUid: 'teacher-1' }) };
  contextDoc = {
    exists: true,
    data: () => ({
      contextTitle: null,
      contextMembershipsUrl: 'https://lms/ctx/members',
      teacherUid: 'teacher-1',
    }),
  };
};

beforeEach(() => {
  sessionDoc = { exists: false, data: () => undefined };
  contextDoc = { exists: false, data: () => undefined };
  // Classes the caller owns (link verifies ownership; suggest intersects). Covers
  // both the link tests' ids (cl-1, cl-new) and the suggest candidates (cl-A/B).
  ownedRosters = ['cl-1', 'cl-new', 'cl-A', 'cl-B'];
  ownedTestClasses = ['mock-p1'];
  taught.ids = null;
  taught.uncertain = false;
  taughtMock.mockClear();
  seenSections.clear();
  courseLinks.clear();
  fetchNrpsMembersMock.mockReset();
  // Schoology lists the caller as the section's teacher unless a test says otherwise.
  fetchNrpsMembersMock.mockResolvedValue([TEACHER_MEMBER]);
  fetchClassStudentsMock.mockReset();
  dropLinkedSectionPeriodMock.mockReset();
  dropLinkedSectionPeriodMock.mockResolvedValue(true);
});

describe('linkLtiCourseV1', () => {
  const base = {
    contextId: 'ctx-1',
    sessionId: 'S1',
    kind: 'quiz',
    classlinkClassId: 'cl-1',
    classlinkOrgId: 'org-1',
    rosterId: 'r-1',
  };

  it('rejects a student / unauthenticated caller', async () => {
    await expect(callLink({ data: base })).rejects.toThrow(/Sign in/);
    await expect(
      callLink({ auth: { uid: 'x', token: { studentRole: true } }, data: base })
    ).rejects.toThrow(/Teacher account/);
  });

  it('rejects when the caller does not own the session', async () => {
    sessionDoc = { exists: true, data: () => ({ teacherUid: 'someone-else' }) };
    await expect(callLink({ auth: TEACHER, data: base })).rejects.toThrow(
      /Not the teacher/
    );
  });

  it("drops the caller's own stale seen-section record when its session is gone", async () => {
    seenSections.set('ctx-1', { sessionId: 'S1' });
    await expect(callLink({ auth: TEACHER, data: base })).rejects.toThrow(
      /launch record is out of date/
    );
    expect(seenSections.has('ctx-1')).toBe(false);
  });

  it("keeps the opaque error for a missing session the caller's record does not name", async () => {
    seenSections.set('ctx-1', { sessionId: 'S-other' });
    await expect(callLink({ auth: TEACHER, data: base })).rejects.toThrow(
      /Not the teacher/
    );
    expect(seenSections.has('ctx-1')).toBe(true);
  });

  it('rejects when the session never saw this context', async () => {
    sessionDoc = { exists: true, data: () => ({ teacherUid: 'teacher-1' }) };
    contextDoc = { exists: false, data: () => undefined };
    await expect(callLink({ auth: TEACHER, data: base })).rejects.toThrow(
      /has not been seen/
    );
  });

  it("accepts a pre-stamp context only when the caller's seen-section names this session", async () => {
    sessionDoc = { exists: true, data: () => ({ teacherUid: 'teacher-1' }) };
    contextDoc = {
      exists: true,
      data: () => ({ contextMembershipsUrl: 'https://lms/ctx/members' }),
    };
    await expect(callLink({ auth: TEACHER, data: base })).rejects.toThrow(
      /has not been seen/
    );
    seenSections.set('ctx-1', { sessionId: 'S1' });
    await expect(callLink({ auth: TEACHER, data: base })).resolves.toEqual({
      ok: true,
      contextId: 'ctx-1',
      replaced: [],
      replacedIds: [],
    });
  });

  it('rejects a classlinkClassId the caller does not own', async () => {
    seenSession();
    await expect(
      callLink({
        auth: TEACHER,
        data: { ...base, classlinkClassId: 'cl-someone-elses' },
      })
    ).rejects.toThrow(/your own ClassLink classes/);
  });

  it('rejects a class on a roster doc that ClassLink says the caller does not teach', async () => {
    seenSession();
    ownedRosters = ['cl-1', 'cl-foreign'];
    taught.ids = new Set(['cl-1']);
    await expect(
      callLink({
        auth: TEACHER,
        data: { ...base, classlinkClassId: 'cl-foreign' },
      })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(taughtMock.mock.calls[0][2]).toBe('t@orono.k12.mn.us');
    expect(courseLinks.size).toBe(0);
  });

  it('asks to try again when ClassLink cannot confirm the class', async () => {
    seenSession();
    taught.ids = new Set();
    taught.uncertain = true;
    await expect(callLink({ auth: TEACHER, data: base })).rejects.toMatchObject(
      { code: 'unavailable' }
    );
    expect(courseLinks.size).toBe(0);
  });

  it('links an owned admin test class, storing classlinkClassId: null for the bridge', async () => {
    seenSession();
    const res = await callLink({
      auth: TEACHER,
      data: {
        ...base,
        classlinkClassId: undefined,
        classlinkOrgId: undefined,
        testClassId: 'mock-p1',
        rosterId: 'r-test',
      },
    });
    expect(res).toEqual({
      ok: true,
      contextId: 'ctx-1',
      replaced: [],
      replacedIds: [],
    });
    expect(courseLinks.get('ctx-1')).toMatchObject({
      classlinkClassId: null,
      testClassId: 'mock-p1',
      rosterId: 'r-test',
    });
    expect(dropLinkedSectionPeriodMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        classlinkClassId: 'mock-p1',
        rosterId: 'r-test',
      })
    );
  });

  it('rejects a testClassId the caller is not authorized for, and both ids at once', async () => {
    seenSession();
    await expect(
      callLink({
        auth: TEACHER,
        data: { ...base, classlinkClassId: undefined, testClassId: 'not-mine' },
      })
    ).rejects.toThrow(/your own test classes/);
    await expect(
      callLink({ auth: TEACHER, data: { ...base, testClassId: 'mock-p1' } })
    ).rejects.toThrow(/exactly one of/);
    expect(courseLinks.size).toBe(0);
  });

  it('writes the link doc (captured title + paired class) on success', async () => {
    seenSession();
    const res = (await callLink({ auth: TEACHER, data: base })) as {
      ok: boolean;
      contextId: string;
    };
    expect(res).toEqual({
      ok: true,
      contextId: 'ctx-1',
      replaced: [],
      replacedIds: [],
    });
    const link = courseLinks.get('ctx-1')!;
    expect(link).toMatchObject({
      teacherUid: 'teacher-1',
      contextId: 'ctx-1',
      classlinkClassId: 'cl-1',
      classlinkOrgId: 'org-1',
      contextTitle: 'Algebra 1 · P1',
      rosterId: 'r-1',
    });
    expect(typeof link.createdAt).toBe('number');
  });

  it('dedupes the linked section out of the session period list on success', async () => {
    seenSession();
    await callLink({ auth: TEACHER, data: base });
    expect(dropLinkedSectionPeriodMock).toHaveBeenCalledWith(
      expect.anything(),
      {
        kind: 'quiz',
        sessionId: 'S1',
        contextId: 'ctx-1',
        contextTitle: 'Algebra 1 · P1',
        classlinkClassId: 'cl-1',
        rosterId: 'r-1',
      }
    );
  });

  it('still links when the period dedupe throws (best-effort)', async () => {
    seenSession();
    dropLinkedSectionPeriodMock.mockRejectedValueOnce(new Error('boom'));
    const res = await callLink({ auth: TEACHER, data: base });
    expect(res).toEqual({
      ok: true,
      contextId: 'ctx-1',
      replaced: [],
      replacedIds: [],
    });
    expect(courseLinks.has('ctx-1')).toBe(true);
  });

  it('refuses a link another teacher made when Schoology does not list the caller as a teacher', async () => {
    seenSession();
    courseLinks.set('ctx-1', { teacherUid: 'other', classlinkClassId: 'cl-x' });
    fetchNrpsMembersMock.mockResolvedValue([
      { email: 't@orono.k12.mn.us', roles: [LEARNER], status: 'Active' },
    ]);
    await expect(callLink({ auth: TEACHER, data: base })).rejects.toThrow(
      /already linked by another teacher/
    );
    expect(courseLinks.get('ctx-1')).toEqual({
      teacherUid: 'other',
      classlinkClassId: 'cl-x',
    });
    expect(courseLinks.has('ctx-1~teacher-1')).toBe(false);
    fetchNrpsMembersMock.mockRejectedValue(new Error('nrps down'));
    await expect(callLink({ auth: TEACHER, data: base })).rejects.toThrow(
      /already linked by another teacher/
    );
  });

  it("gives a co-teacher their own link, leaving the other teacher's alone", async () => {
    seenSession();
    courseLinks.set('ctx-1', {
      teacherUid: 'other',
      contextId: 'ctx-1',
      classlinkClassId: 'cl-x',
      contextTitle: 'Algebra 1 · P1',
    });
    fetchNrpsMembersMock.mockResolvedValue([
      { email: 't@orono.k12.mn.us', roles: [INSTRUCTOR], status: 'Active' },
    ]);
    await callLink({ auth: TEACHER, data: base });
    expect(fetchNrpsMembersMock).toHaveBeenCalledWith(
      'https://lms/ctx/members',
      'nrps-token'
    );
    expect(courseLinks.get('ctx-1')).toMatchObject({
      teacherUid: 'other',
      classlinkClassId: 'cl-x',
    });
    expect(courseLinks.get('ctx-1~teacher-1')).toMatchObject({
      teacherUid: 'teacher-1',
      contextId: 'ctx-1',
      classlinkClassId: 'cl-1',
      rosterId: 'r-1',
    });
  });

  it("drops the caller's co-teacher link on another section of the same class, and promotes nothing of theirs", async () => {
    seenSession();
    courseLinks.set('ctx-old', {
      teacherUid: 'other',
      contextId: 'ctx-old',
      classlinkClassId: 'cl-x',
    });
    courseLinks.set('ctx-old~teacher-1', {
      teacherUid: 'teacher-1',
      contextId: 'ctx-old',
      classlinkClassId: 'cl-1',
      contextTitle: 'Old',
    });
    const res = await callLink({ auth: TEACHER, data: base });
    expect(res).toMatchObject({ replaced: ['Old'], replacedIds: ['ctx-old'] });
    expect(courseLinks.has('ctx-old~teacher-1')).toBe(false);
    expect(courseLinks.get('ctx-old')).toMatchObject({ teacherUid: 'other' });
  });

  it('folds a leftover co-teacher link into the section doc once the caller holds it', async () => {
    seenSession();
    courseLinks.set('ctx-1~teacher-1', {
      teacherUid: 'teacher-1',
      contextId: 'ctx-1',
    });
    await callLink({ auth: TEACHER, data: base });
    expect(courseLinks.get('ctx-1')).toMatchObject({ teacherUid: 'teacher-1' });
    expect(courseLinks.has('ctx-1~teacher-1')).toBe(false);
  });

  it('refuses a free section when Schoology does not list the caller as its teacher', async () => {
    seenSession();
    fetchNrpsMembersMock.mockResolvedValue([
      { ...TEACHER_MEMBER, roles: [LEARNER] },
    ]);
    await expect(callLink({ auth: TEACHER, data: base })).rejects.toMatchObject(
      { code: 'permission-denied' }
    );
    expect(courseLinks.has('ctx-1')).toBe(false);
    fetchNrpsMembersMock.mockRejectedValue(new Error('nrps down'));
    await expect(callLink({ auth: TEACHER, data: base })).rejects.toMatchObject(
      { code: 'permission-denied' }
    );
    expect(courseLinks.has('ctx-1')).toBe(false);
  });

  it('suggests nothing when Schoology does not list the caller as its teacher', async () => {
    seenSession();
    fetchNrpsMembersMock.mockResolvedValue([
      { ...TEACHER_MEMBER, email: 'someone@orono.k12.mn.us' },
      { ...TEACHER_MEMBER, email: 'a@s.edu', roles: [LEARNER] },
    ]);
    const res = await callSuggest({
      auth: TEACHER,
      data: {
        contextId: 'ctx-1',
        sessionId: 'S1',
        kind: 'quiz',
        candidates: [{ classlinkClassId: 'cl-A' }],
      },
    });
    expect(res).toMatchObject({ suggestion: null, reason: 'not-instructor' });
    expect(fetchClassStudentsMock).not.toHaveBeenCalled();
  });

  it('lets the SAME teacher re-point their own link', async () => {
    seenSession();
    courseLinks.set('ctx-1', {
      teacherUid: 'teacher-1',
      classlinkClassId: 'cl-old',
      createdAt: 1,
    });
    await callLink({
      auth: TEACHER,
      data: { ...base, classlinkClassId: 'cl-new' },
    });
    expect(courseLinks.get('ctx-1')).toMatchObject({
      teacherUid: 'teacher-1',
      classlinkClassId: 'cl-new',
    });
  });

  it("replaces the class's other section links, leaving other classes and teachers alone", async () => {
    seenSession();
    courseLinks.set('ctx-s2', {
      teacherUid: 'teacher-1',
      rosterId: 'r-1',
      classlinkClassId: 'cl-1',
      contextTitle: 'Biology B (S2)',
    });
    courseLinks.set('ctx-other-class', {
      teacherUid: 'teacher-1',
      rosterId: 'r-2',
      classlinkClassId: 'cl-2',
    });
    courseLinks.set('ctx-other-teacher', {
      teacherUid: 'other',
      rosterId: 'r-1',
      classlinkClassId: 'cl-1',
    });
    const res = await callLink({ auth: TEACHER, data: base });
    expect(res).toMatchObject({
      replaced: ['Biology B (S2)'],
      replacedIds: ['ctx-s2'],
    });
    expect(courseLinks.has('ctx-s2')).toBe(false);
    expect(courseLinks.has('ctx-1')).toBe(true);
    expect(courseLinks.has('ctx-other-class')).toBe(true);
    expect(courseLinks.has('ctx-other-teacher')).toBe(true);
  });

  it('still reports the link when dropping old links fails', async () => {
    seenSession();
    courseLinks.set('ctx-s2', { teacherUid: 'teacher-1', rosterId: 'r-1' });
    linkQuery.fail = true;
    const res = await callLink({ auth: TEACHER, data: base });
    linkQuery.fail = false;
    expect(res).toMatchObject({ ok: true, replaced: [], replacedIds: [] });
    expect(courseLinks.has('ctx-1')).toBe(true);
    expect(dropLinkedSectionPeriodMock).toHaveBeenCalled();
  });

  it('preserves a stored contextTitle when a privacy-stripped relaunch yields null (#null-clobber)', async () => {
    // Regression: a Schoology deployment with privacy configuration may omit the
    // context title on relaunches. nrpsStore.ts stores null for the title in the
    // NEW session's membership doc (there's no prior doc for that session to
    // fall back on). linkLtiCourseV1 was writing `contextTitle: null` directly
    // to lti_course_links, silently clearing the section name captured from an
    // earlier launch — the same clobber pattern fixed in nrpsStore.ts and
    // launchEndpoints.ts. The fix: prefer the stored title over null, matching
    // the pattern `contextTitle ?? storedTitle`.
    seenSessionNullTitle(); // session membership doc has contextTitle: null
    courseLinks.set('ctx-1', {
      teacherUid: 'teacher-1',
      classlinkClassId: 'cl-old',
      contextTitle: 'Algebra 1 · P1', // previously captured valid title
      createdAt: 1,
    });
    await callLink({
      auth: TEACHER,
      data: { ...base, classlinkClassId: 'cl-new' },
    });
    // The stored title must survive the relink — it must NOT be overwritten with null.
    expect(courseLinks.get('ctx-1')).toMatchObject({
      teacherUid: 'teacher-1',
      classlinkClassId: 'cl-new',
      contextTitle: 'Algebra 1 · P1',
    });
  });
});

describe('ltiUnlinkSectionV1', () => {
  it('lets the owner remove their own link', async () => {
    courseLinks.set('ctx-1', { teacherUid: 'teacher-1', rosterId: 'r-1' });
    await expect(
      callUnlink({ auth: TEACHER, data: { contextId: 'ctx-1' } })
    ).resolves.toEqual({ ok: true, contextId: 'ctx-1' });
    expect(courseLinks.has('ctx-1')).toBe(false);
  });

  it("removes only a co-teacher's own link", async () => {
    courseLinks.set('ctx-1', { teacherUid: 'other', contextId: 'ctx-1' });
    courseLinks.set('ctx-1~teacher-1', {
      teacherUid: 'teacher-1',
      contextId: 'ctx-1',
    });
    await callUnlink({ auth: TEACHER, data: { contextId: 'ctx-1' } });
    expect(courseLinks.has('ctx-1~teacher-1')).toBe(false);
    expect(courseLinks.get('ctx-1')).toMatchObject({ teacherUid: 'other' });
  });

  it("moves a co-teacher's link into the section doc when the first teacher unlinks", async () => {
    courseLinks.set('ctx-1', { teacherUid: 'teacher-1', contextId: 'ctx-1' });
    courseLinks.set('ctx-1~co', {
      teacherUid: 'co',
      contextId: 'ctx-1',
      rosterId: 'co-roster',
    });
    await callUnlink({ auth: TEACHER, data: { contextId: 'ctx-1' } });
    expect(courseLinks.get('ctx-1')).toEqual({
      teacherUid: 'co',
      contextId: 'ctx-1',
      rosterId: 'co-roster',
    });
    expect(courseLinks.has('ctx-1~co')).toBe(false);
  });

  it("a repeated unlink never removes the co-teacher's promoted link", async () => {
    courseLinks.set('ctx-1', { teacherUid: 'teacher-1', contextId: 'ctx-1' });
    courseLinks.set('ctx-1~co', { teacherUid: 'co', contextId: 'ctx-1' });
    await callUnlink({ auth: TEACHER, data: { contextId: 'ctx-1' } });
    await expect(
      callUnlink({ auth: TEACHER, data: { contextId: 'ctx-1' } })
    ).rejects.toThrow(/Only the teacher who linked/);
    expect(courseLinks.get('ctx-1')).toMatchObject({ teacherUid: 'co' });
  });

  it("never removes another teacher's link", async () => {
    courseLinks.set('ctx-1', { teacherUid: 'other' });
    await expect(
      callUnlink({ auth: TEACHER, data: { contextId: 'ctx-1' } })
    ).rejects.toThrow(/Only the teacher who linked/);
    expect(courseLinks.has('ctx-1')).toBe(true);
  });

  it('removes an owner-less legacy link for a teacher NRPS lists as Instructor', async () => {
    courseLinks.set('1234567', { rosterId: 'r-1' });
    await expect(
      callUnlink({ auth: TEACHER, data: { contextId: '1234567' } })
    ).resolves.toEqual({ ok: true, contextId: '1234567' });
    expect(courseLinks.has('1234567')).toBe(false);
  });

  it('keeps an owner-less legacy link when NRPS does not list the caller', async () => {
    courseLinks.set('1234567', { rosterId: 'r-1' });
    fetchNrpsMembersMock.mockResolvedValue([
      { ...TEACHER_MEMBER, email: 'someone@orono.k12.mn.us' },
    ]);
    await expect(
      callUnlink({ auth: TEACHER, data: { contextId: '1234567' } })
    ).rejects.toThrow(/Only the teacher who linked/);
    expect(courseLinks.has('1234567')).toBe(true);
  });

  it('keeps a link that gains an owner while NRPS is checked', async () => {
    courseLinks.set('1234567', { rosterId: 'r-1' });
    fetchNrpsMembersMock.mockImplementation(async () => {
      courseLinks.set('1234567', { teacherUid: 'other', rosterId: 'r-1' });
      return [TEACHER_MEMBER];
    });
    await expect(
      callUnlink({ auth: TEACHER, data: { contextId: '1234567' } })
    ).rejects.toThrow(/Only the teacher who linked/);
    expect(courseLinks.get('1234567')).toMatchObject({ teacherUid: 'other' });
  });

  it('keeps an owner-less legacy link when the NRPS check fails', async () => {
    courseLinks.set('1234567', { rosterId: 'r-1' });
    fetchNrpsMembersMock.mockRejectedValue(new Error('nrps down'));
    await expect(
      callUnlink({ auth: TEACHER, data: { contextId: '1234567' } })
    ).rejects.toThrow(/Only the teacher who linked/);
    expect(courseLinks.has('1234567')).toBe(true);
  });

  it('is a no-op for a missing link and rejects a bad id or student', async () => {
    await expect(
      callUnlink({ auth: TEACHER, data: { contextId: 'gone' } })
    ).resolves.toEqual({ ok: true, contextId: 'gone' });
    await expect(
      callUnlink({ auth: TEACHER, data: { contextId: 'a/b' } })
    ).rejects.toThrow(/contextId is required/);
    await expect(
      callUnlink({
        auth: { uid: 's', token: { studentRole: true } },
        data: { contextId: 'ctx-1' },
      })
    ).rejects.toBeDefined();
  });
});

describe('ltiSuggestClassLinkMatchV1', () => {
  const base = {
    contextId: 'ctx-1',
    sessionId: 'S1',
    kind: 'quiz',
    candidates: [{ classlinkClassId: 'cl-A' }, { classlinkClassId: 'cl-B' }],
  };

  it('suggests the class with the highest roster-email overlap', async () => {
    seenSession();
    fetchNrpsMembersMock.mockResolvedValue([
      TEACHER_MEMBER,
      {
        userId: 's1',
        givenName: '',
        familyName: '',
        email: 'a@s.edu',
        roles: [],
        status: '',
      },
      {
        userId: 's2',
        givenName: '',
        familyName: '',
        email: 'b@s.edu',
        roles: [],
        status: '',
      },
      {
        userId: 's3',
        givenName: '',
        familyName: '',
        email: 'c@s.edu',
        roles: [],
        status: '',
      },
    ]);
    fetchClassStudentsMock.mockImplementation(
      async (_t, _i, _s, classId: string) =>
        classId === 'cl-A'
          ? [{ email: 'a@s.edu' }, { email: 'z@s.edu' }] // overlap 1
          : [{ email: 'a@s.edu' }, { email: 'b@s.edu' }, { email: 'c@s.edu' }] // overlap 3
    );

    const res = await callSuggest({ auth: TEACHER, data: base });
    expect(res.suggestion?.classlinkClassId).toBe('cl-B');
    expect(res.suggestion?.overlap).toBe(3);
  });

  it('does not let duplicate roster entries for the same student inflate overlap past a genuinely-better match', async () => {
    seenSession();
    fetchNrpsMembersMock.mockResolvedValue([
      TEACHER_MEMBER,
      {
        userId: 's1',
        givenName: '',
        familyName: '',
        email: 'a@s.edu',
        roles: [],
        status: '',
      },
      {
        userId: 's2',
        givenName: '',
        familyName: '',
        email: 'b@s.edu',
        roles: [],
        status: '',
      },
    ]);
    fetchClassStudentsMock.mockImplementation(
      async (_t, _i, _s, classId: string) =>
        // cl-A's OneRoster response lists the SAME student 3x (a data-quality
        // duplicate, e.g. a merged/cross-listed enrollment) — 1 true unique
        // match. cl-B has 2 distinct students, both matching — the genuinely
        // better class.
        classId === 'cl-A'
          ? [{ email: 'a@s.edu' }, { email: 'a@s.edu' }, { email: 'a@s.edu' }]
          : [{ email: 'a@s.edu' }, { email: 'b@s.edu' }]
    );

    const res = await callSuggest({ auth: TEACHER, data: base });
    expect(res.suggestion?.classlinkClassId).toBe('cl-B');
    expect(res.suggestion?.overlap).toBe(2);
  });

  it('returns null when the platform withholds NRPS email', async () => {
    seenSession();
    fetchNrpsMembersMock.mockResolvedValue([
      {
        userId: 's1',
        givenName: 'A',
        familyName: 'B',
        email: '',
        roles: [],
        status: '',
      },
    ]);
    const res = await callSuggest({ auth: TEACHER, data: base });
    expect(res.suggestion).toBeNull();
    // Without emails Schoology can't show the caller teaches the section.
    expect(res.reason).toBe('not-instructor');
    // Never even reaches OneRoster when there's nothing to match on.
    expect(fetchClassStudentsMock).not.toHaveBeenCalled();
  });

  it('returns null (no-overlap) when no candidate shares an email', async () => {
    seenSession();
    fetchNrpsMembersMock.mockResolvedValue([
      TEACHER_MEMBER,
      {
        userId: 's1',
        givenName: '',
        familyName: '',
        email: 'a@s.edu',
        roles: [],
        status: '',
      },
    ]);
    fetchClassStudentsMock.mockResolvedValue([{ email: 'nobody@s.edu' }]);
    const res = await callSuggest({ auth: TEACHER, data: base });
    expect(res.suggestion).toBeNull();
    expect(res.reason).toBe('no-overlap');
  });

  it('flags an ambiguous match when a runner-up is within one student', async () => {
    seenSession();
    fetchNrpsMembersMock.mockResolvedValue([
      TEACHER_MEMBER,
      {
        userId: 's1',
        givenName: '',
        familyName: '',
        email: 'a@s.edu',
        roles: [],
        status: '',
      },
      {
        userId: 's2',
        givenName: '',
        familyName: '',
        email: 'b@s.edu',
        roles: [],
        status: '',
      },
      {
        userId: 's3',
        givenName: '',
        familyName: '',
        email: 'c@s.edu',
        roles: [],
        status: '',
      },
    ]);
    fetchClassStudentsMock.mockImplementation(
      async (_t, _i, _s, classId: string) =>
        classId === 'cl-A'
          ? [{ email: 'a@s.edu' }, { email: 'b@s.edu' }, { email: 'c@s.edu' }] // 3
          : [{ email: 'a@s.edu' }, { email: 'b@s.edu' }] // 2 — within one
    );
    const res = await callSuggest({ auth: TEACHER, data: base });
    expect(res.suggestion?.classlinkClassId).toBe('cl-A');
    expect(res.ambiguous).toBe(true);
  });

  it('enforces the trust anchor before any network call', async () => {
    sessionDoc = { exists: true, data: () => ({ teacherUid: 'someone-else' }) };
    await expect(callSuggest({ auth: TEACHER, data: base })).rejects.toThrow(
      /Not the teacher/
    );
    expect(fetchNrpsMembersMock).not.toHaveBeenCalled();
  });

  it('says ClassLink was unavailable when it could not confirm any candidate', async () => {
    seenSession();
    taught.ids = new Set();
    taught.uncertain = true;
    const res = await callSuggest({ auth: TEACHER, data: base });
    expect(res.suggestion).toBeNull();
    expect(res.reason).toBe('classlink-unavailable');
    expect(fetchNrpsMembersMock).not.toHaveBeenCalled();
  });

  it('ignores candidates the caller does NOT own (no OneRoster fetch fishing)', async () => {
    seenSession();
    // The teacher owns neither cl-A nor cl-B — they passed foreign class ids.
    ownedRosters = ['cl-mine'];
    const res = await callSuggest({ auth: TEACHER, data: base });
    expect(res.suggestion).toBeNull();
    expect(res.reason).toBe('no-owned-candidates');
    // Crucially, no roster fetch (or even NRPS) runs for the foreign classes.
    expect(fetchClassStudentsMock).not.toHaveBeenCalled();
    expect(fetchNrpsMembersMock).not.toHaveBeenCalled();
  });

  it('never fetches a roster-doc class ClassLink says the caller does not teach', async () => {
    seenSession();
    ownedRosters = ['cl-A', 'cl-B'];
    taught.ids = new Set(['cl-A']);
    fetchNrpsMembersMock.mockResolvedValue([
      TEACHER_MEMBER,
      { ...TEACHER_MEMBER, userId: 's1', email: 'a@s.edu', roles: [] },
    ]);
    fetchClassStudentsMock.mockResolvedValue([{ email: 'a@s.edu' }]);
    const res = await callSuggest({ auth: TEACHER, data: base });
    expect(res.suggestion?.classlinkClassId).toBe('cl-A');
    const fetched = fetchClassStudentsMock.mock.calls.map(
      (c) => c[3] as string
    );
    expect(fetched).toEqual(['cl-A']);
  });

  it('degrades to null (not a thrown error) when the NRPS token mint fails', async () => {
    seenSession();
    const { getAgsAccessToken } = await import('./ags');
    vi.mocked(getAgsAccessToken).mockRejectedValueOnce(new Error('token down'));
    const res = await callSuggest({ auth: TEACHER, data: base });
    expect(res.suggestion).toBeNull();
    expect(res.reason).toBe('nrps-token-failed');
  });
});

describe('input validation', () => {
  it('rejects a sessionId that could escape its Firestore collection path', async () => {
    await expect(
      callLink({
        auth: TEACHER,
        data: {
          contextId: 'ctx-1',
          sessionId: 'quiz_sessions/other/evil',
          kind: 'quiz',
          classlinkClassId: 'cl-1',
        },
      })
    ).rejects.toThrow(/required/);
  });

  it('rejects an unrecognized kind instead of silently coercing to quiz', async () => {
    await expect(
      callLink({
        auth: TEACHER,
        data: {
          contextId: 'ctx-1',
          sessionId: 'S1',
          kind: 'bogus',
          classlinkClassId: 'cl-1',
        },
      })
    ).rejects.toThrow(/quiz.*va/);
  });
});
