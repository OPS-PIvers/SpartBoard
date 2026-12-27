/* eslint-disable @typescript-eslint/require-await -- mock async handlers mirror
   the async Admin-SDK / network surface without awaiting anything. */

import { describe, it, expect, vi, beforeEach } from 'vitest';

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
  return {
    onCall: (_options: unknown, handler: unknown) => handler,
    HttpsError,
  };
});

vi.mock('firebase-functions/params', () => ({
  defineSecret: () => ({ value: () => 'test-hmac-secret' }),
}));

let sessionDoc: { exists: boolean; data: () => unknown };
let contextDocs: Array<{ id: string; data: () => unknown }>;
let gradeLinks: Map<string, Record<string, unknown>>;
let lastSessionCollection = '';

vi.mock('../firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: vi.fn(() => ({
    collection: (name: string) => {
      if (name === 'quiz_sessions' || name === 'video_activity_sessions') {
        return {
          doc: () => ({
            get: async () => {
              lastSessionCollection = name;
              return sessionDoc;
            },
          }),
        };
      }
      if (name === 'lti_session_memberships') {
        return {
          doc: () => ({
            collection: () => ({
              get: async () => ({
                empty: contextDocs.length === 0,
                size: contextDocs.length,
                docs: contextDocs,
              }),
            }),
          }),
        };
      }
      throw new Error(`unexpected collection ${name}`);
    },
    doc: (path: string) => ({
      path,
      get: async () => ({
        exists: gradeLinks.has(path),
        data: () => gradeLinks.get(path),
      }),
    }),
    getAll: async (...refs: { path: string }[]) =>
      refs.map((r) => ({
        exists: gradeLinks.has(r.path),
        data: () => gradeLinks.get(r.path),
      })),
  })),
}));

vi.mock('./config', async (orig) => ({
  ...(await orig<typeof import('./config')>()),
  getLtiPlatformConfig: vi.fn().mockResolvedValue({
    clientId: 'client-1',
    deploymentId: 'deployment-1',
    issuer: 'https://schoology.schoology.com',
    tokenUrl: 'https://lms/token',
  }),
}));

const { postScoreMock } = vi.hoisted(() => ({ postScoreMock: vi.fn() }));
vi.mock('./ags', async (orig) => ({
  ...(await orig<typeof import('./ags')>()),
  getAgsAccessToken: vi.fn().mockResolvedValue('ags-access-token'),
  postScore: postScoreMock,
}));

const { featureGrantedMock, resolveUnlaunchedMock, readTeacherLinkMock } =
  vi.hoisted(() => ({
    featureGrantedMock: vi.fn(),
    resolveUnlaunchedMock: vi.fn(),
    readTeacherLinkMock: vi.fn(),
  }));
vi.mock('../featureGrant', () => ({
  isGlobalFeatureGranted: featureGrantedMock,
}));
vi.mock('./unlaunchedScores', async (orig) => ({
  ...(await orig<typeof import('./unlaunchedScores')>()),
  resolveUnlaunchedTarget: resolveUnlaunchedMock,
}));
vi.mock('./courseLinkStore', async (orig) => ({
  ...(await orig<typeof import('./courseLinkStore')>()),
  readTeacherLink: readTeacherLinkMock,
}));

const { signToolJwtMock } = vi.hoisted(() => ({
  signToolJwtMock: vi.fn().mockResolvedValue('signed.jwt.value'),
}));
vi.mock('./toolKey', () => ({ signToolJwt: signToolJwtMock }));

import {
  ltiResolveNamesForAssignmentV1,
  ltiPushGradesForAssignmentV1,
  ltiSignDeepLinkResponseV1,
} from './serviceEndpoints';
import { ltiStudentUid } from './identity';
import { nrpsNet } from './nrps';

interface ResolveResult {
  names: Record<string, { givenName: string; familyName: string }>;
}
const callResolve = ltiResolveNamesForAssignmentV1 as unknown as (req: {
  auth?: { uid: string; token: Record<string, unknown> };
  data: unknown;
}) => Promise<ResolveResult>;

interface PushResult {
  results: Array<{ pseudonymUid: string; ok: boolean; reason?: string }>;
  pushed: number;
  total: number;
}
const callPush = ltiPushGradesForAssignmentV1 as unknown as (req: {
  auth?: { uid: string; token: Record<string, unknown> };
  data: unknown;
}) => Promise<PushResult>;

interface SignResult {
  jwt: string;
  returnUrl: string;
}
const callSign = ltiSignDeepLinkResponseV1 as unknown as (req: {
  auth?: { uid: string; token: Record<string, unknown> };
  data: unknown;
}) => Promise<SignResult>;

const TEACHER = {
  uid: 'teacher-1',
  token: { email: 't@orono.k12.mn.us', email_verified: true },
};

const UNTRUSTED_TOKENS = [
  { email: 'x@orono.k12.mn.us' },
  { email: 'x@gmail.com', email_verified: true },
];

beforeEach(() => {
  vi.clearAllMocks();
  postScoreMock.mockResolvedValue({ ok: true, status: 200, isRedirect: false });
  featureGrantedMock.mockResolvedValue(false);
  resolveUnlaunchedMock.mockResolvedValue(null);
  readTeacherLinkMock.mockResolvedValue(null);
  sessionDoc = { exists: true, data: () => ({ teacherUid: 'teacher-1' }) };
  contextDocs = [];
  gradeLinks = new Map();
  lastSessionCollection = '';
});

async function expectCode(p: Promise<unknown>, code: string) {
  await expect(p).rejects.toMatchObject({ code });
}

describe('ltiResolveNamesForAssignmentV1 — security gate', () => {
  it('rejects an unauthenticated caller', async () => {
    await expectCode(
      callResolve({ data: { sessionId: 's1' } }),
      'unauthenticated'
    );
  });

  it('rejects a studentRole token', async () => {
    await expectCode(
      callResolve({
        auth: { uid: 'kid', token: { studentRole: true } },
        data: { sessionId: 's1' },
      }),
      'permission-denied'
    );
  });

  it('rejects a token with no email (defense-in-depth teacher gate)', async () => {
    await expectCode(
      callResolve({
        auth: { uid: 'teacher-1', token: {} },
        data: { sessionId: 's1' },
      }),
      'permission-denied'
    );
  });

  it('rejects a verified district Google account with no staff member doc', async () => {
    districtStaffMock.mockResolvedValueOnce(false);
    await expectCode(
      callResolve({
        auth: {
          uid: 'teacher-1',
          token: { email: '704522@orono.k12.mn.us', email_verified: true },
        },
        data: { sessionId: 's1' },
      }),
      'permission-denied'
    );
  });

  it('rejects when the session is owned by a different teacher', async () => {
    sessionDoc = { exists: true, data: () => ({ teacherUid: 'someone-else' }) };
    await expectCode(
      callResolve({ auth: TEACHER, data: { sessionId: 's1' } }),
      'permission-denied'
    );
  });

  it('rejects when the session does not exist', async () => {
    sessionDoc = { exists: false, data: () => undefined };
    await expectCode(
      callResolve({ auth: TEACHER, data: { sessionId: 's1' } }),
      'permission-denied'
    );
  });

  it('requires a sessionId', async () => {
    await expectCode(
      callResolve({ auth: TEACHER, data: {} }),
      'invalid-argument'
    );
  });
});

const TEACHER_NRPS = {
  user_id: 'sub-T',
  email: 't@orono.k12.mn.us',
  roles: ['http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor'],
  status: 'Active',
};

describe('ltiResolveNamesForAssignmentV1 — resolution', () => {
  it('returns no names for a section Schoology does not list the caller as teaching', async () => {
    contextDocs = [
      {
        id: 'ctx-1',
        data: () => ({
          contextMembershipsUrl: 'https://lms/m1',
          teacherUid: 'teacher-1',
        }),
      },
    ];
    vi.spyOn(nrpsNet, 'fetchMembershipPage').mockResolvedValue({
      ok: true,
      status: 200,
      members: [
        { ...TEACHER_NRPS, email: 'real.teacher@orono.k12.mn.us' },
        { user_id: 'sub-A', given_name: 'Ada', family_name: 'L' },
      ],
      nextUrl: null,
      isRedirect: false,
    });
    const res = await callResolve({ auth: TEACHER, data: { sessionId: 's1' } });
    expect(res.names).toEqual({});
  });

  it('returns an empty map for a session with no persisted contexts', async () => {
    contextDocs = [];
    const res = await callResolve({ auth: TEACHER, data: { sessionId: 's1' } });
    expect(res.names).toEqual({});
  });

  it('resolves a pre-stamp context only with server-written evidence it is this session', async () => {
    contextDocs = [
      {
        id: 'ctx-1',
        data: () => ({ contextMembershipsUrl: 'https://lms/m1' }),
      },
    ];
    vi.spyOn(nrpsNet, 'fetchMembershipPage').mockResolvedValue({
      ok: true,
      status: 200,
      members: [
        TEACHER_NRPS,
        { user_id: 'sub-A', given_name: 'Ada', family_name: 'L' },
      ],
      nextUrl: null,
      isRedirect: false,
    });
    const uidA = ltiStudentUid('sub-A', 'test-hmac-secret');
    const orphan = await callResolve({
      auth: TEACHER,
      data: { sessionId: 's1' },
    });
    expect(orphan.names[uidA]).toBeUndefined();
    sessionDoc = {
      exists: true,
      data: () => ({
        teacherUid: 'teacher-1',
        ltiAttachment: { resourceLinkId: 'rl-1', contextId: 'ctx-1' },
      }),
    };
    const owned = await callResolve({
      auth: TEACHER,
      data: { sessionId: 's1' },
    });
    expect(owned.names[uidA]).toEqual({ givenName: 'Ada', familyName: 'L' });
  });

  it('maps members onto the response-doc pseudonym uid', async () => {
    contextDocs = [
      {
        id: 'ctx-1',
        data: () => ({
          contextMembershipsUrl: 'https://lms/m1',
          teacherUid: 'teacher-1',
        }),
      },
    ];
    vi.spyOn(nrpsNet, 'fetchMembershipPage').mockResolvedValue({
      ok: true,
      status: 200,
      members: [
        TEACHER_NRPS,
        { user_id: 'sub-A', given_name: 'Ada', family_name: 'L' },
        { user_id: 'sub-B', given_name: 'Bob', family_name: 'H' },
      ],
      nextUrl: null,
      isRedirect: false,
    });

    const res = await callResolve({ auth: TEACHER, data: { sessionId: 's1' } });

    const uidA = ltiStudentUid('sub-A', 'test-hmac-secret');
    const uidB = ltiStudentUid('sub-B', 'test-hmac-secret');
    expect(res.names[uidA]).toEqual({ givenName: 'Ada', familyName: 'L' });
    expect(res.names[uidB]).toEqual({ givenName: 'Bob', familyName: 'H' });
  });

  it('also keys names on the BRIDGED uid so linked-section students are named', async () => {
    contextDocs = [
      {
        id: 'ctx-1',
        data: () => ({
          contextMembershipsUrl: 'https://lms/m1',
          teacherUid: 'teacher-1',
        }),
      },
    ];
    vi.spyOn(nrpsNet, 'fetchMembershipPage').mockResolvedValue({
      ok: true,
      status: 200,
      members: [
        TEACHER_NRPS,
        { user_id: 'sub-A', given_name: 'Ada', family_name: 'L' },
      ],
      nextUrl: null,
      isRedirect: false,
    });
    const subUid = ltiStudentUid('sub-A', 'test-hmac-secret');
    gradeLinks.set(`lti_identity_bridge/${subUid}`, {
      classlinkUid: 'classlink-uid-A',
    });

    const res = await callResolve({ auth: TEACHER, data: { sessionId: 's1' } });

    expect(res.names['classlink-uid-A']).toEqual({
      givenName: 'Ada',
      familyName: 'L',
    });
    expect(res.names[subUid]).toEqual({ givenName: 'Ada', familyName: 'L' });
  });

  it('throws `unavailable` when every context fetch fails (real NRPS outage, not empty)', async () => {
    contextDocs = [
      {
        id: 'ctx-1',
        data: () => ({
          contextMembershipsUrl: 'https://lms/m1',
          teacherUid: 'teacher-1',
        }),
      },
    ];
    vi.spyOn(nrpsNet, 'fetchMembershipPage').mockResolvedValue({
      ok: false,
      status: 403,
      members: [],
      nextUrl: null,
      isRedirect: false,
    });
    await expectCode(
      callResolve({ auth: TEACHER, data: { sessionId: 's1' } }),
      'unavailable'
    );
  });

  it('throws `unavailable` when a context resolves page 1 but hits a refused redirect on page 2 (SSRF guard)', async () => {
    contextDocs = [
      {
        id: 'ctx-1',
        data: () => ({
          contextMembershipsUrl: 'https://lms/m1',
          teacherUid: 'teacher-1',
        }),
      },
    ];
    vi.spyOn(nrpsNet, 'fetchMembershipPage')
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        members: [{ user_id: 'sub-A', given_name: 'Ada', family_name: 'L' }],
        nextUrl: 'https://lms/m1?page=2',
        isRedirect: false,
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 0,
        members: [],
        nextUrl: null,
        isRedirect: true,
      });

    await expectCode(
      callResolve({ auth: TEACHER, data: { sessionId: 's1' } }),
      'unavailable'
    );
  });

  it('resolves a video-activity session against its own collection', async () => {
    contextDocs = [];
    await callResolve({
      auth: TEACHER,
      data: { sessionId: 's1', kind: 'va' },
    });
    expect(lastSessionCollection).toBe('video_activity_sessions');
  });
});

describe('ltiPushGradesForAssignmentV1 — security gate', () => {
  const goodData = {
    sessionId: 's1',
    maxPoints: 20,
    grades: [{ pseudonymUid: 'uid-A', pointsEarned: 18 }],
  };

  it('rejects an unauthenticated caller', async () => {
    await expectCode(callPush({ data: goodData }), 'unauthenticated');
  });

  it('rejects a studentRole token', async () => {
    await expectCode(
      callPush({
        auth: { uid: 'kid', token: { studentRole: true } },
        data: goodData,
      }),
      'permission-denied'
    );
  });

  it('rejects a token with no email', async () => {
    await expectCode(
      callPush({ auth: { uid: 'teacher-1', token: {} }, data: goodData }),
      'permission-denied'
    );
  });

  it('rejects when the session is owned by a different teacher', async () => {
    sessionDoc = {
      exists: true,
      data: () => ({
        teacherUid: 'someone-else',
        ltiAttachment: { resourceLinkId: 'rl-1' },
      }),
    };
    await expectCode(
      callPush({ auth: TEACHER, data: goodData }),
      'permission-denied'
    );
  });

  it('requires sessionId + positive maxPoints', async () => {
    await expectCode(
      callPush({ auth: TEACHER, data: { grades: goodData.grades } }),
      'invalid-argument'
    );
  });

  it('fails precondition when the session has no Schoology attachment', async () => {
    sessionDoc = { exists: true, data: () => ({ teacherUid: 'teacher-1' }) };
    await expectCode(
      callPush({ auth: TEACHER, data: goodData }),
      'failed-precondition'
    );
  });
});

describe('ltiPushGradesForAssignmentV1 — push', () => {
  beforeEach(() => {
    sessionDoc = {
      exists: true,
      data: () => ({
        teacherUid: 'teacher-1',
        ltiAttachment: { resourceLinkId: 'rl-1', contextId: 'ctx-1' },
      }),
    };
  });

  it('resolves each student line item from the session resource link and clamps the score', async () => {
    gradeLinks.set('lti_grade_links/uid-A/resources/rl-1', {
      teacherUid: 'teacher-1',
      sub: 'sub-A',
      ags: { lineitem: 'https://lms/lineitems/1' },
    });

    const res = await callPush({
      auth: TEACHER,
      data: {
        sessionId: 's1',
        maxPoints: 20,
        grades: [{ pseudonymUid: 'uid-A', pointsEarned: 999 }],
      },
    });

    expect(res.pushed).toBe(1);
    expect(res.total).toBe(1);
    expect(postScoreMock).toHaveBeenCalledTimes(1);
    const arg = postScoreMock.mock.calls[0][0] as {
      lineitemUrl: string;
      score: { userId: string; scoreGiven: number; scoreMaximum: number };
    };
    expect(arg.lineitemUrl).toBe('https://lms/lineitems/1');
    expect(arg.score).toMatchObject({
      userId: 'sub-A',
      scoreGiven: 20,
      scoreMaximum: 20,
    });
  });

  it('sets isRedirect:false explicitly on the GradeResult for an ordinary successful push', async () => {
    gradeLinks.set('lti_grade_links/uid-A/resources/rl-1', {
      teacherUid: 'teacher-1',
      sub: 'sub-A',
      ags: { lineitem: 'https://lms/lineitems/1' },
    });

    const res = await callPush({
      auth: TEACHER,
      data: {
        sessionId: 's1',
        maxPoints: 20,
        grades: [{ pseudonymUid: 'uid-A', pointsEarned: 10 }],
      },
    });

    expect(res.results[0]).toHaveProperty('isRedirect', false);
  });

  it('propagates isRedirect:true onto the GradeResult when postScore refuses a redirect (SSRF guard)', async () => {
    gradeLinks.set('lti_grade_links/uid-A/resources/rl-1', {
      teacherUid: 'teacher-1',
      sub: 'sub-A',
      ags: { lineitem: 'https://lms/lineitems/1' },
    });
    postScoreMock.mockResolvedValue({ ok: false, status: 0, isRedirect: true });

    const res = await callPush({
      auth: TEACHER,
      data: {
        sessionId: 's1',
        maxPoints: 20,
        grades: [{ pseudonymUid: 'uid-A', pointsEarned: 10 }],
      },
    });

    expect(res.results[0]).toMatchObject({ ok: false, isRedirect: true });
  });

  it('skips a student who never launched (no grade link)', async () => {
    const res = await callPush({
      auth: TEACHER,
      data: {
        sessionId: 's1',
        maxPoints: 20,
        grades: [{ pseudonymUid: 'never', pointsEarned: 10 }],
      },
    });
    expect(res.pushed).toBe(0);
    expect(res.results[0]).toMatchObject({
      ok: false,
      reason: 'student never launched',
      isRedirect: false,
    });
    expect(postScoreMock).not.toHaveBeenCalled();
  });

  it('does not look for never-launched students when the preview is off', async () => {
    await callPush({
      auth: TEACHER,
      data: {
        sessionId: 's1',
        maxPoints: 20,
        grades: [{ pseudonymUid: 'never', pointsEarned: 10 }],
      },
    });
    expect(featureGrantedMock).toHaveBeenCalledWith(
      expect.anything(),
      'schoology-unopened-scores',
      't@orono.k12.mn.us',
      'teacher-1'
    );
    expect(resolveUnlaunchedMock).not.toHaveBeenCalled();
  });

  it('scores a matched never-launched student on the column Schoology made', async () => {
    featureGrantedMock.mockResolvedValue(true);
    readTeacherLinkMock.mockResolvedValue({ classlinkClassId: 'cl-1' });
    gradeLinks.set('lti_grade_links/uid-A/resources/rl-1', {
      teacherUid: 'teacher-1',
      sub: 'sub-A',
      ags: { lineitem: 'https://lms/lineitems/1' },
    });
    resolveUnlaunchedMock.mockResolvedValue({
      lineitemUrl: 'https://lms/lineitems/1',
      subByUid: new Map([
        ['never', 'sub-N'],
        ['alias-of-A', 'sub-A'],
      ]),
    });

    const res = await callPush({
      auth: TEACHER,
      data: {
        sessionId: 's1',
        maxPoints: 20,
        grades: [
          { pseudonymUid: 'uid-A', pointsEarned: 15 },
          { pseudonymUid: 'never', pointsEarned: 99 },
          { pseudonymUid: 'alias-of-A', pointsEarned: 3 },
          { pseudonymUid: 'stranger', pointsEarned: 7 },
        ],
      },
    });

    expect(resolveUnlaunchedMock).toHaveBeenCalledWith(
      expect.anything(),
      {
        contextId: 'ctx-1',
        resourceLinkId: 'rl-1',
        callerEmail: 't@orono.k12.mn.us',
        classlinkClassId: 'cl-1',
        launchedLineitemUrls: ['https://lms/lineitems/1'],
      },
      'ags-access-token'
    );
    expect(res.pushed).toBe(2);
    expect(postScoreMock).toHaveBeenCalledTimes(2);
    const neverCall = postScoreMock.mock.calls
      .map((c) => c[0] as { score: { userId: string; scoreGiven: number } })
      .find((a) => a.score.userId === 'sub-N');
    expect(neverCall?.score.scoreGiven).toBe(20);
    expect(res.results[2]).toMatchObject({
      ok: false,
      reason: 'student never launched',
    });
    expect(res.results[3]).toMatchObject({
      ok: false,
      reason: 'student never launched',
    });
  });

  it('keeps a never-launched student skipped when the score post fails', async () => {
    featureGrantedMock.mockResolvedValue(true);
    resolveUnlaunchedMock.mockResolvedValue({
      lineitemUrl: 'https://lms/lineitems/1',
      subByUid: new Map([['never', 'sub-N']]),
    });
    postScoreMock.mockResolvedValue({
      ok: false,
      status: 400,
      isRedirect: false,
    });
    const res = await callPush({
      auth: TEACHER,
      data: {
        sessionId: 's1',
        maxPoints: 20,
        grades: [{ pseudonymUid: 'never', pointsEarned: 10 }],
      },
    });
    expect(postScoreMock).toHaveBeenCalled();
    expect(res.pushed).toBe(0);
    expect(res.results[0]).toMatchObject({
      ok: false,
      reason: 'student never launched',
    });
  });

  it('sends no never-launched score once the push is past its time budget', async () => {
    featureGrantedMock.mockResolvedValue(true);
    let clock = 1_000_000;
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => clock);
    resolveUnlaunchedMock.mockImplementation(async () => {
      clock += 100_000;
      return {
        lineitemUrl: 'https://lms/lineitems/1',
        subByUid: new Map([['never', 'sub-N']]),
      };
    });
    try {
      const res = await callPush({
        auth: TEACHER,
        data: {
          sessionId: 's1',
          maxPoints: 20,
          grades: [{ pseudonymUid: 'never', pointsEarned: 10 }],
        },
      });
      expect(resolveUnlaunchedMock).toHaveBeenCalled();
      expect(postScoreMock).not.toHaveBeenCalled();
      expect(res.results[0]).toMatchObject({
        reason: 'student never launched',
      });
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('gives up on a never-launched lookup that hangs', async () => {
    featureGrantedMock.mockResolvedValue(true);
    resolveUnlaunchedMock.mockReturnValue(new Promise<never>(() => {}));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const pending = callPush({
        auth: TEACHER,
        data: {
          sessionId: 's1',
          maxPoints: 20,
          grades: [{ pseudonymUid: 'never', pointsEarned: 10 }],
        },
      });
      await vi.advanceTimersByTimeAsync(30_000);
      const res = await pending;
      expect(postScoreMock).not.toHaveBeenCalled();
      expect(res.results[0]).toMatchObject({
        reason: 'student never launched',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('never scores a PIN student through the roster match', async () => {
    featureGrantedMock.mockResolvedValue(true);
    resolveUnlaunchedMock.mockResolvedValue({
      lineitemUrl: 'https://lms/lineitems/1',
      subByUid: new Map([['pin-1-1234', 'sub-P']]),
    });
    const res = await callPush({
      auth: TEACHER,
      data: {
        sessionId: 's1',
        maxPoints: 20,
        grades: [{ pseudonymUid: 'pin-1-1234', pointsEarned: 10 }],
      },
    });
    expect(postScoreMock).not.toHaveBeenCalled();
    expect(res.results[0]).toMatchObject({ reason: 'student never launched' });
  });

  it('keeps the push working when the roster match fails', async () => {
    featureGrantedMock.mockResolvedValue(true);
    resolveUnlaunchedMock.mockRejectedValue(new Error('nrps down'));
    const res = await callPush({
      auth: TEACHER,
      data: {
        sessionId: 's1',
        maxPoints: 20,
        grades: [{ pseudonymUid: 'never', pointsEarned: 10 }],
      },
    });
    expect(res.pushed).toBe(0);
    expect(res.results[0]).toMatchObject({ reason: 'student never launched' });
  });

  it('sets isRedirect:false on an invalid grade entry (missing/non-numeric pointsEarned)', async () => {
    const res = await callPush({
      auth: TEACHER,
      data: {
        sessionId: 's1',
        maxPoints: 20,
        grades: [{ pseudonymUid: 'uid-A', pointsEarned: 'not-a-number' }],
      },
    });
    expect(res.results[0]).toMatchObject({
      ok: false,
      reason: 'invalid entry',
      isRedirect: false,
    });
    expect(postScoreMock).not.toHaveBeenCalled();
  });

  it('refuses a grade link bound to a different teacher', async () => {
    gradeLinks.set('lti_grade_links/uid-A/resources/rl-1', {
      teacherUid: 'someone-else',
      sub: 'sub-A',
      ags: { lineitem: 'https://lms/lineitems/1' },
    });
    const res = await callPush({
      auth: TEACHER,
      data: {
        sessionId: 's1',
        maxPoints: 20,
        grades: [{ pseudonymUid: 'uid-A', pointsEarned: 10 }],
      },
    });
    expect(res.pushed).toBe(0);
    expect(postScoreMock).not.toHaveBeenCalled();
  });

  it('sets isRedirect:false when the student has no line item on record', async () => {
    gradeLinks.set('lti_grade_links/uid-A/resources/rl-1', {
      teacherUid: 'teacher-1',
      sub: 'sub-A',
      // No `ags.lineitem` — student launched but the deep-link never
      // attached a gradable line item.
    });

    const res = await callPush({
      auth: TEACHER,
      data: {
        sessionId: 's1',
        maxPoints: 20,
        grades: [{ pseudonymUid: 'uid-A', pointsEarned: 10 }],
      },
    });
    expect(res.results[0]).toMatchObject({
      ok: false,
      reason: 'no line item for student',
      isRedirect: false,
    });
    expect(postScoreMock).not.toHaveBeenCalled();
  });

  it('rejects an empty grades array', async () => {
    await expectCode(
      callPush({
        auth: TEACHER,
        data: { sessionId: 's1', maxPoints: 20, grades: [] },
      }),
      'invalid-argument'
    );
  });
});

describe('ltiSignDeepLinkResponseV1 — security gate', () => {
  const goodData = {
    returnUrl: 'https://schoology.schoology.com/lti/deep_link_return',
    kind: 'quiz',
    quizCode: 'ABC123',
    title: 'Fractions Quiz',
  };

  it('rejects an unauthenticated caller', async () => {
    await expectCode(callSign({ data: goodData }), 'unauthenticated');
    expect(signToolJwtMock).not.toHaveBeenCalled();
  });

  it('rejects a studentRole token', async () => {
    await expectCode(
      callSign({
        auth: { uid: 'kid', token: { studentRole: true } },
        data: goodData,
      }),
      'permission-denied'
    );
    expect(signToolJwtMock).not.toHaveBeenCalled();
  });

  it('rejects a token with no email (defense-in-depth teacher gate)', async () => {
    await expectCode(
      callSign({ auth: { uid: 'teacher-1', token: {} }, data: goodData }),
      'permission-denied'
    );
    expect(signToolJwtMock).not.toHaveBeenCalled();
  });

  it.each(UNTRUSTED_TOKENS)(
    'rejects unverified or non-district %o',
    async (token) => {
      await expectCode(
        callSign({ auth: { uid: 'teacher-1', token }, data: goodData }),
        'permission-denied'
      );
      expect(signToolJwtMock).not.toHaveBeenCalled();
    }
  );

  it('signs and returns a JWT for a properly authenticated teacher', async () => {
    const res = await callSign({ auth: TEACHER, data: goodData });
    expect(res).toEqual({
      jwt: 'signed.jwt.value',
      returnUrl: goodData.returnUrl,
    });
    expect(signToolJwtMock).toHaveBeenCalledTimes(1);
  });

  it('binds a quiz link to the signing teacher, not just the join code', async () => {
    await callSign({ auth: TEACHER, data: { ...goodData, teacherUid: 'x' } });
    const signed = JSON.stringify(signToolJwtMock.mock.calls[0]);
    expect(signed).toContain('"quiz_code":"ABC123"');
    expect(signed).toContain('"teacher_uid":"teacher-1"');
  });

  it('still rejects a non-Schoology return URL for an authenticated teacher', async () => {
    await expectCode(
      callSign({
        auth: TEACHER,
        data: { ...goodData, returnUrl: 'https://evil.example.com/return' },
      }),
      'invalid-argument'
    );
    expect(signToolJwtMock).not.toHaveBeenCalled();
  });
});
