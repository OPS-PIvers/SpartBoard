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

// Dev has no ClassLink: tests flip this to blank the tenant URL.
const classlink = { on: true };
vi.mock('firebase-functions/params', () => ({
  defineSecret: (name: string) => ({
    value: () =>
      name === 'CLASSLINK_TENANT_URL'
        ? classlink.on
          ? 'https://tenant.example'
          : ''
        : `secret:${name}`,
  }),
}));

let rosters: { id: string; data: Record<string, unknown> }[] = [];
const courseLinks = new Map<string, Record<string, unknown>>();

vi.mock('../firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: vi.fn(() => ({
    collection: (name: string) => {
      if (name === 'lti_course_links') {
        return {
          doc: (ctx: string) => ({
            _ctx: ctx,
            get: async () => ({
              exists: courseLinks.has(ctx),
              data: () => courseLinks.get(ctx),
            }),
          }),
          where: (field: string, _op: string, value: string) => {
            const q = {
              limit: () => q,
              get: async () => ({
                docs: [...courseLinks]
                  .filter(([, v]) => v[field] === value)
                  .map(([id, v]) => ({ id, data: () => v, ref: { _ctx: id } })),
              }),
            };
            return q;
          },
        };
      }
      if (name === 'users') {
        return {
          doc: () => ({
            collection: () => ({
              get: async () => ({
                docs: rosters.map((r) => ({ id: r.id, data: () => r.data })),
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
        set: (ref: { _ctx: string }, data: Record<string, unknown>) => void;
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

vi.mock('./config', async (orig) => ({
  ...(await orig<typeof import('./config')>()),
  getLtiPlatformConfig: vi
    .fn()
    .mockResolvedValue({ clientId: 'client-1', tokenUrl: 'https://lms/token' }),
}));

vi.mock('./ags', () => ({
  getAgsAccessToken: vi.fn().mockResolvedValue('nrps-token'),
}));

const { fetchNrpsMembershipMock, fetchClassStudentsMock, testMembershipMock } =
  vi.hoisted(() => ({
    fetchNrpsMembershipMock: vi.fn(),
    fetchClassStudentsMock: vi.fn(),
    testMembershipMock: vi.fn(),
  }));
vi.mock('../studentAssignmentTargets', () => ({
  loadTestClassMembership: testMembershipMock,
}));
const allowedTest = vi.hoisted(() => ({ ids: ['mock-p1'] as string[] }));
vi.mock('../verifiedClasses', () => ({
  loadAuthorizedTestClassIds: vi.fn(async () => allowedTest.ids),
}));
vi.mock('./nrps', () => ({ fetchNrpsMembership: fetchNrpsMembershipMock }));
// ClassLink's answer for the caller; roster docs alone never prove a class is taught.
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
      taught: new Set(ids.filter((id) => taught.ids?.has(id) ?? true)),
      uncertain: taught.uncertain,
    })
  )
);
vi.mock('./taughtClasses', () => ({ taughtClassLinkClassIds: taughtMock }));
vi.mock('../classroomAddonAuth', () => ({
  classroomAddonNet: { fetchClassStudents: fetchClassStudentsMock },
}));

import {
  activeLearnerEmails,
  isActiveInstructor,
  ltiLinkSectionByUrlV1,
  parseSchoologyCourseUrl,
} from './linkSectionByUrl';

type Req = {
  auth?: { uid: string; token: Record<string, unknown> };
  data: unknown;
};
const call = ltiLinkSectionByUrlV1 as unknown as (
  r: Req
) => Promise<Record<string, unknown>>;

const INSTRUCTOR =
  'http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor';
const LEARNER = 'http://purl.imsglobal.org/vocab/lis/v2/membership#Learner';
const URL_OK = 'https://orono.schoology.com/course/7660186912/materials';
const TEACHER = {
  uid: 'teacher-1',
  token: { email: 'T@orono.k12.mn.us', email_verified: true },
};

const member = (
  email: string,
  role: string,
  status = 'Active'
): Record<string, unknown> => ({
  userId: `${email}-sub`,
  givenName: '',
  familyName: '',
  email,
  roles: [role],
  status,
});

beforeEach(() => {
  allowedTest.ids = ['mock-p1'];
  classlink.on = true;
  taught.ids = null;
  taught.uncertain = false;
  taughtMock.mockClear();
  // An org admin's test class with one of the section's learners.
  testMembershipMock.mockReset().mockResolvedValue({
    authorized: true,
    membership: new Map([
      ['a@school.edu', 'mock-p1'],
      ['x@school.edu', 'mock-p1'],
    ]),
  });
  rosters = [
    { id: 'r-1', data: { classlinkClassId: 'cl-1', classlinkOrgId: 'org' } },
    { id: 'r-2', data: { classlinkClassId: 'cl-2' } },
    { id: 'r-test', data: { testClassId: 'mock-p1' } },
  ];
  courseLinks.clear();
  fetchNrpsMembershipMock.mockReset().mockResolvedValue({
    contextTitle: 'Biology · P2',
    members: [
      member('t@orono.k12.mn.us', INSTRUCTOR),
      member('a@school.edu', LEARNER),
      member('b@school.edu', LEARNER),
    ],
  });
  fetchClassStudentsMock
    .mockReset()
    .mockImplementation(
      async (_t: string, _i: string, _s: string, classId: string) =>
        classId === 'cl-1'
          ? [{ email: 'A@school.edu' }, { email: 'b@school.edu' }]
          : [{ email: 'b@school.edu' }, { email: 'z@school.edu' }]
    );
});

describe('parseSchoologyCourseUrl', () => {
  it.each([
    [URL_OK, '7660186912'],
    ['orono.schoology.com/course/7660186912', '7660186912'],
    ['https://app.schoology.com/course/123/updates?x=1', '123'],
    ['  https://schoology.com/course/9/  ', '9'],
    [
      'https://orono.schoology.com/course/8497573101/grades#csm_section_nid=8497641327',
      '8497641327',
    ],
    [
      'https://orono.schoology.com/course/8497573101/grades#csm_section_nid=8497573101',
      '8497573101',
    ],
    ['https://orono.schoology.com/course/1/grades?csm_section_nid=22', '22'],
    [
      'https://orono.schoology.com/course/1/grades#x=1&csm_section_nid=22',
      '22',
    ],
    ['https://orono.schoology.com/course/1/grades#csm_section_nid=2x', '1'],
  ])('%s → %s', (url, id) => {
    expect(parseSchoologyCourseUrl(url)).toBe(id);
  });

  it.each([
    'https://evil.test/course/123',
    'https://schoology.com.evil.test/course/123',
    'http://orono.schoology.com/course/123',
    'https://orono.schoology.com:8080/course/123',
    'https://orono.schoology.com/course/12a3',
    'https://orono.schoology.com/group/123',
    'https://orono.schoology.com/group/1#csm_section_nid=22',
    'https://orono.schoology.com/course/../course/123x',
    'javascript:alert(1)',
    '',
  ])('rejects %s', (url) => {
    expect(parseSchoologyCourseUrl(url)).toBeNull();
  });
});

describe('roster helpers', () => {
  it('ignores an inactive instructor and inactive learners', () => {
    const members = [
      member('t@orono.k12.mn.us', INSTRUCTOR, 'Inactive'),
      member('a@school.edu', LEARNER, 'Inactive'),
      member('b@school.edu', LEARNER),
    ] as never;
    expect(isActiveInstructor(members, 'T@orono.k12.mn.us')).toBe(false);
    expect([...activeLearnerEmails(members)]).toEqual(['b@school.edu']);
  });

  it('does not treat a learner with the caller email as a teacher', () => {
    const members = [member('t@orono.k12.mn.us', LEARNER)] as never;
    expect(isActiveInstructor(members, 't@orono.k12.mn.us')).toBe(false);
  });
});

describe('ltiLinkSectionByUrlV1', () => {
  it('ignores a roster naming a class ClassLink says the caller does not teach', async () => {
    rosters.push({ id: 'r-foreign', data: { classlinkClassId: 'cl-foreign' } });
    taught.ids = new Set(['cl-1', 'cl-2']);
    const res = await call({ auth: TEACHER, data: { url: URL_OK } });
    expect(taughtMock.mock.calls[0][2]).toBe('T@orono.k12.mn.us');
    expect(
      (res.suggestions as { rosterId: string }[]).map((s) => s.rosterId)
    ).not.toContain('r-foreign');
    await expect(
      call({ auth: TEACHER, data: { url: URL_OK, rosterId: 'r-foreign' } })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    const fetched = fetchClassStudentsMock.mock.calls.map(
      (c) => c[3] as string
    );
    expect(fetched).not.toContain('cl-foreign');
    expect(courseLinks.size).toBe(0);
  });

  it('says so when ClassLink could not confirm the chosen class', async () => {
    taught.ids = new Set(['cl-2']);
    taught.uncertain = true;
    await expect(
      call({ auth: TEACHER, data: { url: URL_OK, rosterId: 'r-1' } })
    ).rejects.toMatchObject({ code: 'unavailable' });
    expect(courseLinks.size).toBe(0);
  });

  it('rejects signed-out and student callers', async () => {
    await expect(call({ data: { url: URL_OK } })).rejects.toThrow(/Sign in/);
    await expect(
      call({
        auth: { uid: 's', token: { studentRole: true } },
        data: { url: URL_OK },
      })
    ).rejects.toThrow(/Teacher account/);
  });

  it('rejects an unverified or non-district email before any NRPS read', async () => {
    for (const token of [
      { email: 'T@orono.k12.mn.us' },
      { email: 'T@orono.k12.mn.us', email_verified: false },
      { email: 'T@school.edu', email_verified: true },
    ]) {
      await expect(
        call({ auth: { uid: 'teacher-1', token }, data: { url: URL_OK } })
      ).rejects.toThrow(/Teacher account/);
    }
    expect(fetchNrpsMembershipMock).not.toHaveBeenCalled();
  });

  it('rejects a link that is not a Schoology course', async () => {
    await expect(
      call({ auth: TEACHER, data: { url: 'https://evil.test/course/1' } })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(fetchNrpsMembershipMock).not.toHaveBeenCalled();
  });

  it('reads NRPS from the URL built from the section id', async () => {
    await call({ auth: TEACHER, data: { url: URL_OK } });
    expect(fetchNrpsMembershipMock.mock.calls[0][0]).toBe(
      'https://lti-service.svc.schoology.com/lti-service/tool/8409082949/services/names-roles/v2p0/membership/7660186912'
    );
  });

  it('requires the caller to be an instructor of the section', async () => {
    fetchNrpsMembershipMock.mockResolvedValue({
      contextTitle: null,
      members: [member('a@school.edu', LEARNER)],
    });
    await expect(
      call({ auth: TEACHER, data: { url: URL_OK } })
    ).rejects.toThrow(/isn’t listed as a teacher/);
  });

  it('ranks the caller’s classes by overlap, without emails', async () => {
    const res = await call({ auth: TEACHER, data: { url: URL_OK } });
    expect(res).toEqual({
      contextId: '7660186912',
      contextTitle: 'Biology · P2',
      learnerCount: 2,
      suggestions: [
        { rosterId: 'r-1', overlap: 2 },
        { rosterId: 'r-2', overlap: 1 },
        { rosterId: 'r-test', overlap: 1 },
      ],
      linkedRosterId: null,
    });
    expect(JSON.stringify(res)).not.toContain('@');
    expect(courseLinks.size).toBe(0);
  });

  it('links the section to an owned roster with overlap', async () => {
    const res = await call({
      auth: TEACHER,
      data: { url: URL_OK, rosterId: 'r-1' },
    });
    expect(res).toMatchObject({ ok: true, contextId: '7660186912' });
    expect(courseLinks.get('7660186912')).toMatchObject({
      teacherUid: 'teacher-1',
      classlinkClassId: 'cl-1',
      classlinkOrgId: 'org',
      rosterId: 'r-1',
      contextTitle: 'Biology · P2',
      linkedBy: 'url',
    });
  });

  it('refuses a class with no overlap', async () => {
    fetchClassStudentsMock.mockResolvedValue([{ email: 'z@school.edu' }]);
    await expect(
      call({ auth: TEACHER, data: { url: URL_OK, rosterId: 'r-2' } })
    ).rejects.toThrow(/None of this Schoology course/);
    expect(courseLinks.size).toBe(0);
  });

  it('refuses a roster the caller does not own', async () => {
    await expect(
      call({ auth: TEACHER, data: { url: URL_OK, rosterId: 'someone-elses' } })
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('links an admin test class by its member emails', async () => {
    const res = await call({
      auth: TEACHER,
      data: { url: URL_OK, rosterId: 'r-test' },
    });
    expect(res).toMatchObject({ ok: true, overlap: 1 });
    expect(testMembershipMock).toHaveBeenCalledWith(
      expect.anything(),
      'T@orono.k12.mn.us',
      ['mock-p1']
    );
    expect(courseLinks.get('7660186912')).toMatchObject({
      classlinkClassId: null,
      testClassId: 'mock-p1',
      rosterId: 'r-test',
    });
  });

  it('refuses a test class when the caller is not a test-class admin', async () => {
    testMembershipMock.mockResolvedValue({
      authorized: false,
      membership: new Map(),
    });
    await expect(
      call({ auth: TEACHER, data: { url: URL_OK, rosterId: 'r-test' } })
    ).rejects.toThrow(/None of this Schoology course/);
  });

  it('ignores a roster naming a test class the caller is not authorized for', async () => {
    allowedTest.ids = [];
    testMembershipMock.mockClear();
    await expect(
      call({ auth: TEACHER, data: { url: URL_OK, rosterId: 'r-test' } })
    ).rejects.toThrow();
    expect(testMembershipMock).not.toHaveBeenCalled();
    expect(courseLinks.size).toBe(0);
  });

  it('matches only test classes when ClassLink is not set up', async () => {
    classlink.on = false;
    const res = await call({ auth: TEACHER, data: { url: URL_OK } });
    expect(res.suggestions).toEqual([{ rosterId: 'r-test', overlap: 1 }]);
    expect(fetchClassStudentsMock).not.toHaveBeenCalled();
  });

  it("gives a co-teacher their own link without touching the other teacher's", async () => {
    courseLinks.set('7660186912', {
      teacherUid: 'teacher-2',
      contextId: '7660186912',
      rosterId: 'their-roster',
    });
    const res = await call({
      auth: TEACHER,
      data: { url: URL_OK, rosterId: 'r-1' },
    });
    expect(res).toMatchObject({ ok: true, contextId: '7660186912' });
    expect(courseLinks.get('7660186912')).toEqual({
      teacherUid: 'teacher-2',
      contextId: '7660186912',
      rosterId: 'their-roster',
    });
    expect(courseLinks.get('7660186912~teacher-1')).toMatchObject({
      teacherUid: 'teacher-1',
      contextId: '7660186912',
      rosterId: 'r-1',
      linkedBy: 'url',
    });
    const preview = await call({ auth: TEACHER, data: { url: URL_OK } });
    expect(preview.linkedRosterId).toBe('r-1');
  });

  it("does not show another teacher's class as the caller's link", async () => {
    courseLinks.set('7660186912', {
      teacherUid: 'teacher-2',
      rosterId: 'their-roster',
    });
    const preview = await call({ auth: TEACHER, data: { url: URL_OK } });
    expect(preview.linkedRosterId).toBeNull();
  });

  it('lets the same teacher re-link and keeps an earlier title', async () => {
    courseLinks.set('7660186912', {
      teacherUid: 'teacher-1',
      rosterId: 'r-2',
      contextTitle: 'Old title',
    });
    fetchNrpsMembershipMock.mockResolvedValue({
      contextTitle: null,
      members: [
        member('t@orono.k12.mn.us', INSTRUCTOR),
        member('a@school.edu', LEARNER),
      ],
    });
    const preview = await call({ auth: TEACHER, data: { url: URL_OK } });
    expect(preview.linkedRosterId).toBe('r-2');
    await call({ auth: TEACHER, data: { url: URL_OK, rosterId: 'r-1' } });
    expect(courseLinks.get('7660186912')).toMatchObject({
      rosterId: 'r-1',
      contextTitle: 'Old title',
    });
  });

  it("replaces the class's earlier section link", async () => {
    courseLinks.set('8497631489', {
      teacherUid: 'teacher-1',
      rosterId: 'r-1',
      contextTitle: 'Biology B (S2)',
    });
    courseLinks.set('8497000000', { teacherUid: 'teacher-1', rosterId: 'r-2' });
    const res = await call({
      auth: TEACHER,
      data: { url: URL_OK, rosterId: 'r-1' },
    });
    expect(res).toMatchObject({
      replaced: ['Biology B (S2)'],
      replacedIds: ['8497631489'],
    });
    expect(courseLinks.has('8497631489')).toBe(false);
    expect(courseLinks.has('8497000000')).toBe(true);
    expect(courseLinks.get('7660186912')).toMatchObject({ rosterId: 'r-1' });
  });

  it('reports an unreadable course plainly', async () => {
    fetchNrpsMembershipMock.mockRejectedValue(new Error('404'));
    await expect(
      call({ auth: TEACHER, data: { url: URL_OK } })
    ).rejects.toMatchObject({ code: 'failed-precondition' });
  });
});
