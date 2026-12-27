/* eslint-disable @typescript-eslint/require-await -- mock handlers return
   Promise-shaped values without awaiting, matching the async production APIs. */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHmac } from 'node:crypto';
import axios from 'axios';

let authUser: { email?: string; emailVerified?: boolean } | null = null;
let orgIdForDomain: string | null = 'orono';
let lastCustomTokenArgs: { uid: string; claims: unknown } | null = null;
let courseLinkDoc: {
  classlinkClassId?: string;
  classlinkOrgId?: string;
  teacherUid?: string;
} | null = null;

const firestoreWrites: Array<{ path: string; data: Record<string, unknown> }> =
  [];
const firestoreDeletes: Array<{ path: string }> = [];
let transactionCount = 0;

interface DocSnapshotMock {
  exists: boolean;
  data: () => unknown;
}
interface DocRefMock {
  get: () => Promise<DocSnapshotMock>;
  set: (data: Record<string, unknown>, opts?: unknown) => Promise<void>;
  delete: () => Promise<void>;
}
interface TxMock {
  get: (ref: DocRefMock) => Promise<DocSnapshotMock>;
  set: (ref: DocRefMock, data: Record<string, unknown>, opts?: unknown) => void;
  delete: (ref: DocRefMock) => void;
}
const gradeSyncDocs = new Map<string, Record<string, unknown>>();
let failGradeSyncWrite = false;
const submissionsByPath = new Map<string, Record<string, unknown>[]>();

vi.mock('./firebaseAdmin', () => {
  return {
    apps: [{ name: '[DEFAULT]' }],
    initializeApp: vi.fn(),
    firestore: vi.fn(() => ({
      collectionGroup: () => ({
        where: () => ({
          where: () => ({
            get: async () => {
              if (!orgIdForDomain) return { empty: true, docs: [] };
              return {
                empty: false,
                docs: [
                  {
                    ref: {
                      path: `organizations/${orgIdForDomain}/domains/d`,
                      parent: { parent: { id: orgIdForDomain } },
                    },
                  },
                ],
              };
            },
          }),
        }),
      }),
      collection: (path: string) => {
        const makeQuery = (
          filters: Array<{ field: string; value: unknown }>,
          cap: number | null
        ) => ({
          where: (field: string, _op: string, value: unknown) =>
            makeQuery([...filters, { field, value }], cap),
          limit: (n: number) => makeQuery(filters, n),
          get: async () => {
            const all = submissionsByPath.get(path) ?? [];
            let matched = all.filter((d) =>
              filters.every((f) => d[f.field] === f.value)
            );
            if (cap !== null) matched = matched.slice(0, cap);
            return {
              empty: matched.length === 0,
              docs: matched.map((d) => ({ data: () => d })),
            };
          },
        });
        return makeQuery([], null);
      },
      doc: (path: string): DocRefMock => ({
        get: async () => {
          if (path.startsWith('classroom_course_links/')) {
            return {
              exists: courseLinkDoc !== null,
              data: () => courseLinkDoc,
            };
          }
          const seeded = gradeSyncDocs.get(path);
          return {
            exists: seeded !== undefined,
            data: () => seeded,
          };
        },
        set: async (data: Record<string, unknown>) => {
          if (failGradeSyncWrite && path.startsWith('classroom_grade_links/')) {
            throw new Error('simulated firestore write failure');
          }
          firestoreWrites.push({ path, data });
        },
        delete: async () => {
          firestoreDeletes.push({ path });
        },
      }),
      runTransaction: async <T>(
        updateFn: (tx: TxMock) => Promise<T>
      ): Promise<T> => {
        transactionCount += 1;
        const tx: TxMock = {
          get: (ref) => ref.get(),
          set: (ref, txData, opts) => {
            void ref.set(txData, opts);
          },
          delete: (ref) => {
            void ref.delete();
          },
        };
        return updateFn(tx);
      },
    })),
    auth: vi.fn(() => ({
      getUser: async () => {
        if (!authUser) throw new Error('auth/user-not-found');
        return authUser;
      },
      createCustomToken: async (uid: string, claims: unknown) => {
        lastCustomTokenArgs = { uid, claims };
        return `custom-token-for-${uid}`;
      },
    })),
  };
});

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
    onCall: (_options: unknown, handler: unknown) => handler,
    HttpsError,
  };
});

vi.mock('firebase-functions/params', () => ({
  defineSecret: () => ({ value: () => 'test-hmac-secret' }),
}));

const finalPlanMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const ownedSessionMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('./gradebook/finalScorePush', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('./gradebook/finalScorePush')>();
  return {
    ...actual,
    finalScorePushPlan: (...args: unknown[]) => finalPlanMock(...args),
    readOwnedPushSession: (...args: unknown[]) => ownedSessionMock(...args),
  };
});

import {
  classroomAddonLoginV1,
  createClassroomAttachment,
  verifyClassroomTeacherV1,
  assignToClassroomV1,
  linkClassroomCourse,
  unlinkClassroomCourse,
  pushClassroomGradesForAssignment,
  pushClassroomFinalGradesForAssignment,
  classroomAddonNet,
  dueAtToClassroomDue,
} from './classroomAddonAuth';

const callLogin = classroomAddonLoginV1 as unknown as (req: {
  data: unknown;
}) => Promise<{
  role: string;
  studentRole: boolean;
  customToken?: string;
  submissionId?: string;
}>;

const STUDENT_CTX = {
  ok: true,
  status: 200,
  context: {
    courseId: 'C1',
    itemId: 'I1',
    supportsStudentWork: true,
    studentContext: { submissionId: 'SUB123' },
  },
};

const VALID_STUDENT_INFO = {
  sub: 'google-sub-1',
  email: 'kid@orono.k12.mn.us',
  email_verified: true,
};

const OWN_TOKEN = {
  ok: true,
  status: 200,
  info: { aud: 'test-hmac-secret', azp: 'test-hmac-secret', expires_in: 3000 },
};

const baseData = {
  accessToken: 'at',
  courseId: 'C1',
  itemId: 'I1',
  itemType: 'courseWork',
};

beforeEach(() => {
  orgIdForDomain = 'orono';
  lastCustomTokenArgs = null;
  courseLinkDoc = null;
  firestoreWrites.length = 0;
  firestoreDeletes.length = 0;
  transactionCount = 0;
  gradeSyncDocs.clear();
  submissionsByPath.clear();
  failGradeSyncWrite = false;
  vi.restoreAllMocks();
  vi.spyOn(classroomAddonNet, 'fetchTokenInfo').mockResolvedValue(OWN_TOKEN);
});

describe('classroomAddonLoginV1 (spike)', () => {
  it('mints a studentRole token when getAddOnContext returns studentContext', async () => {
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue(
      STUDENT_CTX
    );
    vi.spyOn(classroomAddonNet, 'fetchUserInfo').mockResolvedValue(
      VALID_STUDENT_INFO
    );

    const res = await callLogin({ data: baseData });

    expect(res.role).toBe('student');
    expect(res.studentRole).toBe(true);
    expect(res.customToken).toBeTruthy();
    expect(res.submissionId).toBe('SUB123');
    expect(lastCustomTokenArgs?.claims).toEqual({
      studentRole: true,
      orgId: 'orono',
      classIds: ['classroom:C1'],
      firstName: 'Student',
    });
  });

  it('bridges to the ClassLink sourcedId uid + classId when the course is linked and the student is in the roster', async () => {
    courseLinkDoc = {
      classlinkClassId: 'CL-SECTION-1',
      classlinkOrgId: 'orono',
    };
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue(
      STUDENT_CTX
    );
    vi.spyOn(classroomAddonNet, 'fetchUserInfo').mockResolvedValue(
      VALID_STUDENT_INFO
    );
    const studentsSpy = vi
      .spyOn(classroomAddonNet, 'fetchClassStudents')
      .mockResolvedValue([
        { sourcedId: 'SID-OTHER', email: 'nope@orono.k12.mn.us' },
        {
          sourcedId: 'SID-XYZ',
          email: 'kid@orono.k12.mn.us',
          givenName: 'Kid',
          familyName: 'One',
        },
      ]);

    const res = await callLogin({ data: baseData });

    expect(res.role).toBe('student');
    expect(res.studentRole).toBe(true);
    expect(studentsSpy).toHaveBeenCalledWith(
      'test-hmac-secret',
      'test-hmac-secret',
      'test-hmac-secret',
      'CL-SECTION-1'
    );
    const expectedUid = createHmac('sha256', 'test-hmac-secret')
      .update('sid:SID-XYZ')
      .digest('hex');
    expect(lastCustomTokenArgs?.uid).toBe(expectedUid);
    expect(lastCustomTokenArgs?.claims).toEqual({
      studentRole: true,
      orgId: 'orono',
      classIds: ['CL-SECTION-1', 'classroom:C1'],
      firstName: 'Student',
    });
    expect(JSON.stringify(lastCustomTokenArgs?.claims)).toBe(
      '{"studentRole":true,"orgId":"orono","classIds":["CL-SECTION-1","classroom:C1"],"firstName":"Student"}'
    );
  });

  it('adds the district-qualified ClassLink id for a student outside Orono', async () => {
    orgIdForDomain = 'lakeview';
    courseLinkDoc = { classlinkClassId: 'CL-SECTION-1' };
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue(
      STUDENT_CTX
    );
    vi.spyOn(classroomAddonNet, 'fetchUserInfo').mockResolvedValue(
      VALID_STUDENT_INFO
    );
    vi.spyOn(classroomAddonNet, 'fetchClassStudents').mockResolvedValue([
      { sourcedId: 'SID-XYZ', email: 'kid@orono.k12.mn.us' },
    ]);

    await callLogin({ data: baseData });

    expect(lastCustomTokenArgs?.claims).toEqual({
      studentRole: true,
      orgId: 'lakeview',
      classIds: ['CL-SECTION-1', 'classroom:C1', 'lakeview:CL-SECTION-1'],
      firstName: 'Student',
    });
  });

  it('falls back to the nameless pseudonym when linked but the student is not in the roster', async () => {
    courseLinkDoc = {
      classlinkClassId: 'CL-SECTION-1',
      classlinkOrgId: 'orono',
    };
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue(
      STUDENT_CTX
    );
    vi.spyOn(classroomAddonNet, 'fetchUserInfo').mockResolvedValue(
      VALID_STUDENT_INFO
    );
    vi.spyOn(classroomAddonNet, 'fetchClassStudents').mockResolvedValue([
      { sourcedId: 'SID-OTHER', email: 'someone-else@orono.k12.mn.us' },
    ]);

    const res = await callLogin({ data: baseData });

    expect(res.studentRole).toBe(true);
    const fallbackUid = createHmac('sha256', 'test-hmac-secret')
      .update('classroom-sub:google-sub-1')
      .digest('hex');
    expect(lastCustomTokenArgs?.uid).toBe(fallbackUid);
    expect(lastCustomTokenArgs?.claims).toEqual({
      studentRole: true,
      orgId: 'orono',
      classIds: ['classroom:C1'],
      firstName: 'Student',
    });
  });

  it('does NOT mint a student token for a teacher launch', async () => {
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue({
      ok: true,
      status: 200,
      context: { courseId: 'C1', itemId: 'I1', teacherContext: {} },
    });
    const userInfoSpy = vi
      .spyOn(classroomAddonNet, 'fetchUserInfo')
      .mockResolvedValue(VALID_STUDENT_INFO);

    const res = await callLogin({ data: baseData });

    expect(res.role).toBe('teacher');
    expect(res.studentRole).toBe(false);
    expect(res.customToken).toBeUndefined();
    expect(lastCustomTokenArgs).toBeNull();
    expect(userInfoSpy).not.toHaveBeenCalled();
  });

  it('returns unknown (no token) when neither context is present', async () => {
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue({
      ok: true,
      status: 200,
      context: { courseId: 'C1', itemId: 'I1' },
    });

    const res = await callLogin({ data: baseData });

    expect(res.role).toBe('unknown');
    expect(res.studentRole).toBe(false);
    expect(lastCustomTokenArgs).toBeNull();
  });

  it('rejects when getAddOnContext fails (bad/expired access token)', async () => {
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue({
      ok: false,
      status: 401,
      context: null,
    });

    await expect(callLogin({ data: baseData })).rejects.toMatchObject({
      code: 'unauthenticated',
    });
    expect(lastCustomTokenArgs).toBeNull();
  });

  it('rejects an unregistered email domain (never mints an empty orgId)', async () => {
    orgIdForDomain = null;
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue(
      STUDENT_CTX
    );
    vi.spyOn(classroomAddonNet, 'fetchUserInfo').mockResolvedValue({
      sub: 'google-sub-2',
      email: 'kid@unknown-school.org',
      email_verified: true,
    });

    await expect(callLogin({ data: baseData })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(lastCustomTokenArgs).toBeNull();
  });

  it('rejects a student context with no submissionId', async () => {
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue({
      ok: true,
      status: 200,
      context: {
        courseId: 'C1',
        itemId: 'I1',
        studentContext: {},
      },
    });

    await expect(callLogin({ data: baseData })).rejects.toMatchObject({
      code: 'failed-precondition',
    });
    expect(lastCustomTokenArgs).toBeNull();
  });

  it('requires accessToken, courseId, and itemId', async () => {
    await expect(
      callLogin({ data: { courseId: 'C1', itemId: 'I1' } })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(
      callLogin({ data: { accessToken: 'at', itemId: 'I1' } })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });

  it('forwards attachmentId to getAddOnContext (the student view requires it)', async () => {
    const ctxSpy = vi
      .spyOn(classroomAddonNet, 'fetchAddOnContext')
      .mockResolvedValue(STUDENT_CTX);
    vi.spyOn(classroomAddonNet, 'fetchUserInfo').mockResolvedValue(
      VALID_STUDENT_INFO
    );

    await callLogin({ data: { ...baseData, attachmentId: 'ATT1' } });

    expect(ctxSpy).toHaveBeenCalledWith(
      'at',
      'C1',
      'courseWork',
      'I1',
      undefined,
      'ATT1'
    );
  });

  it('persists a PII-free grade-sync key keyed by the student pseudonym', async () => {
    courseLinkDoc = {
      classlinkClassId: 'CL-SECTION-1',
      classlinkOrgId: 'orono',
      teacherUid: 'teacher-123',
    };
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue(
      STUDENT_CTX
    );
    vi.spyOn(classroomAddonNet, 'fetchUserInfo').mockResolvedValue(
      VALID_STUDENT_INFO
    );
    vi.spyOn(classroomAddonNet, 'fetchClassStudents').mockResolvedValue([
      {
        sourcedId: 'SID-XYZ',
        email: 'kid@orono.k12.mn.us',
        givenName: 'Kid',
        familyName: 'One',
      },
    ]);

    await callLogin({ data: { ...baseData, attachmentId: 'ATT1' } });

    const expectedUid = createHmac('sha256', 'test-hmac-secret')
      .update('sid:SID-XYZ')
      .digest('hex');

    const gradeWrite = firestoreWrites.find((w) =>
      w.path.startsWith('classroom_grade_links/')
    );
    expect(gradeWrite).toBeDefined();
    expect(gradeWrite?.path).toBe(
      `classroom_grade_links/${expectedUid}/submissions/SUB123`
    );
    expect(gradeWrite?.data).toMatchObject({
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'SUB123',
      teacherUid: 'teacher-123',
      googleUserId: 'google-sub-1',
    });

    const serialized = JSON.stringify(gradeWrite?.data);
    expect(serialized).not.toContain('kid@orono.k12.mn.us');
    expect(serialized).not.toMatch(/givenName|familyName|email|name/i);
  });

  it('logs (does NOT throw) when the grade-sync key write fails — login still succeeds', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    failGradeSyncWrite = true;
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue(
      STUDENT_CTX
    );
    vi.spyOn(classroomAddonNet, 'fetchUserInfo').mockResolvedValue(
      VALID_STUDENT_INFO
    );
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const res = await callLogin({
      data: { ...baseData, attachmentId: 'ATT1' },
    });

    expect(res.studentRole).toBe(true);
    expect(res.customToken).toBeDefined();
    expect(
      firestoreWrites.some((w) => w.path.startsWith('classroom_grade_links/'))
    ).toBe(false);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('grade_sync_key_persist_failed'),
      expect.anything()
    );
  });
});

const callAttach = createClassroomAttachment as unknown as (req: {
  data: unknown;
}) => Promise<{ attachmentId: string }>;

const TEACHER_CTX = {
  ok: true,
  status: 200,
  context: { courseId: 'C1', itemId: 'I1', teacherContext: {} },
};

const attachData = {
  accessToken: 'teacher-at',
  courseId: 'C1',
  itemId: 'I1',
  itemType: 'courseWork',
  addOnToken: 'addon-tok',
  origin: 'https://spartboard.web.app',
  quizCode: 'ABC123',
  title: 'SpartBoard: My Quiz',
};

describe('createClassroomAttachment (spike)', () => {
  it('creates an attachment for a teacher launch and returns its id', async () => {
    const ctxSpy = vi
      .spyOn(classroomAddonNet, 'fetchAddOnContext')
      .mockResolvedValue(TEACHER_CTX);
    const createSpy = vi
      .spyOn(classroomAddonNet, 'createAttachment')
      .mockResolvedValue({ ok: true, status: 200, id: 'ATT123' });

    const res = await callAttach({ data: attachData });

    expect(res.attachmentId).toBe('ATT123');
    expect(ctxSpy).toHaveBeenCalledWith(
      'teacher-at',
      'C1',
      'courseWork',
      'I1',
      'addon-tok'
    );
    const body = createSpy.mock.calls[0][5];
    expect(body.teacherViewUri.uri).toBe(
      'https://spartboard.web.app/classroom-addon/teacher?code=ABC123&kind=quiz'
    );
    expect(body.studentViewUri.uri).toContain('code=ABC123');
    expect(body.studentViewUri.uri).toBe(
      'https://spartboard.web.app/classroom-addon/student?code=ABC123&kind=quiz'
    );
    expect(body.title).toBe('SpartBoard: My Quiz');
    expect(body.studentWorkReviewUri?.uri).toBe(body.teacherViewUri.uri);
    expect(body.maxPoints).toBe(100);
  });

  it('builds a video-activity studentViewUri (?kind=va&sessionId=) and respects the supplied maxPoints', async () => {
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue(
      TEACHER_CTX
    );
    const createSpy = vi
      .spyOn(classroomAddonNet, 'createAttachment')
      .mockResolvedValue({ ok: true, status: 200, id: 'ATT-VA' });

    const data = {
      ...attachData,
      kind: 'va',
      sessionId: 'sess_AB-12',
      maxPoints: 50,
    };
    delete (data as Record<string, unknown>).quizCode;
    const res = await callAttach({ data });

    expect(res.attachmentId).toBe('ATT-VA');
    const body = createSpy.mock.calls[0][5] as {
      studentViewUri: { uri: string };
      teacherViewUri: { uri: string };
      studentWorkReviewUri?: { uri: string };
      maxPoints?: number;
    };
    expect(body.studentViewUri.uri).toBe(
      'https://spartboard.web.app/classroom-addon/student?kind=va&sessionId=sess_AB-12'
    );
    expect(body.teacherViewUri.uri).toBe(
      'https://spartboard.web.app/classroom-addon/teacher?kind=va&sessionId=sess_AB-12'
    );
    expect(body.studentViewUri.uri).not.toContain('code=');
    expect(body.studentWorkReviewUri?.uri).toBe(body.teacherViewUri.uri);
    expect(body.maxPoints).toBe(50);
  });

  it('leaves the points off when the quiz has nothing scored', async () => {
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue(
      TEACHER_CTX
    );
    const createSpy = vi
      .spyOn(classroomAddonNet, 'createAttachment')
      .mockResolvedValue({ ok: true, status: 200, id: 'ATT0' });
    await callAttach({ data: { ...attachData, maxPoints: 0 } });
    expect(createSpy.mock.calls[0][5]).not.toHaveProperty('maxPoints');
  });

  it('throws when the required identifier for the chosen kind is missing', async () => {
    const ctxSpy = vi.spyOn(classroomAddonNet, 'fetchAddOnContext');
    const createSpy = vi.spyOn(classroomAddonNet, 'createAttachment');

    const vaData = { ...attachData, kind: 'va' };
    delete (vaData as Record<string, unknown>).quizCode;
    await expect(callAttach({ data: vaData })).rejects.toMatchObject({
      code: 'invalid-argument',
    });
    const quizData = { ...attachData, kind: 'quiz' };
    delete (quizData as Record<string, unknown>).quizCode;
    await expect(callAttach({ data: quizData })).rejects.toMatchObject({
      code: 'invalid-argument',
    });
    expect(ctxSpy).not.toHaveBeenCalled();
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('requires a quizCode and rejects a malformed one', async () => {
    const ctxSpy = vi
      .spyOn(classroomAddonNet, 'fetchAddOnContext')
      .mockResolvedValue(TEACHER_CTX);
    const createSpy = vi.spyOn(classroomAddonNet, 'createAttachment');

    await expect(
      callAttach({ data: { ...attachData, quizCode: 'a/../b' } })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(ctxSpy).not.toHaveBeenCalled();
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('defaults the title when none is supplied', async () => {
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue(
      TEACHER_CTX
    );
    const createSpy = vi
      .spyOn(classroomAddonNet, 'createAttachment')
      .mockResolvedValue({ ok: true, status: 200, id: 'ATT123' });

    const data = { ...attachData };
    delete (data as Record<string, unknown>).title;
    await callAttach({ data });

    const body = createSpy.mock.calls[0][5] as { title: string };
    expect(body.title.length).toBeGreaterThan(0);
  });

  it('refuses to create an attachment for a STUDENT launch', async () => {
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue(
      STUDENT_CTX
    );
    const createSpy = vi
      .spyOn(classroomAddonNet, 'createAttachment')
      .mockResolvedValue({ ok: true, status: 200, id: 'ATT123' });

    await expect(callAttach({ data: attachData })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('rejects when getAddOnContext fails (bad/expired teacher token)', async () => {
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue({
      ok: false,
      status: 401,
      context: null,
    });
    const createSpy = vi.spyOn(classroomAddonNet, 'createAttachment');

    await expect(callAttach({ data: attachData })).rejects.toMatchObject({
      code: 'unauthenticated',
    });
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('rejects an origin that is not in the allowlist', async () => {
    const ctxSpy = vi.spyOn(classroomAddonNet, 'fetchAddOnContext');

    await expect(
      callAttach({
        data: { ...attachData, origin: 'https://evil.example.com' },
      })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(ctxSpy).not.toHaveBeenCalled();
  });

  it('requires accessToken, courseId, itemId, addOnToken, and origin', async () => {
    for (const missing of [
      'accessToken',
      'courseId',
      'itemId',
      'addOnToken',
      'origin',
      'quizCode',
    ] as const) {
      const data = { ...attachData };
      delete (data as Record<string, unknown>)[missing];
      await expect(callAttach({ data })).rejects.toMatchObject({
        code: 'invalid-argument',
      });
    }
  });

  it('surfaces an error when the attachment create call fails', async () => {
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue(
      TEACHER_CTX
    );
    vi.spyOn(classroomAddonNet, 'createAttachment').mockResolvedValue({
      ok: false,
      status: 500,
      id: null,
    });

    await expect(callAttach({ data: attachData })).rejects.toMatchObject({
      code: 'internal',
    });
  });
});

const callLink = linkClassroomCourse as unknown as (req: {
  data: unknown;
  auth?: { uid: string } | null;
}) => Promise<{ ok: boolean; courseId: string }>;

const linkData = {
  accessToken: 'teacher-courses-token',
  courseId: 'C1',
  classlinkClassId: 'CL-SECTION-1',
  classlinkOrgId: 'orono',
  rosterId: 'roster-1',
};

function findLinkWrite() {
  return firestoreWrites.find((w) => w.path === 'classroom_course_links/C1');
}

describe('linkClassroomCourse (course-squatting fix)', () => {
  it('writes the link for a verified teacher of the course', async () => {
    const verifySpy = vi
      .spyOn(classroomAddonNet, 'verifyTeacherOfCourse')
      .mockResolvedValue({ ok: true, status: 200, isTeacher: true });

    const res = await callLink({
      data: linkData,
      auth: { uid: 'teacher-1' },
    });

    expect(res).toMatchObject({ ok: true, courseId: 'C1' });
    expect(verifySpy).toHaveBeenCalledWith('teacher-courses-token', 'C1');
    const write = findLinkWrite();
    expect(write?.data).toMatchObject({
      classlinkClassId: 'CL-SECTION-1',
      classlinkOrgId: 'orono',
      teacherUid: 'teacher-1',
      rosterId: 'roster-1',
    });
    expect(typeof write?.data.createdAt).toBe('number');
    expect(typeof write?.data.updatedAt).toBe('number');
  });

  it('performs the no-hijack check + write inside a transaction (TOCTOU fix)', async () => {
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: true,
      status: 200,
      isTeacher: true,
    });

    await callLink({ data: linkData, auth: { uid: 'teacher-1' } });

    expect(transactionCount).toBe(1);
    expect(findLinkWrite()?.data.teacherUid).toBe('teacher-1');
  });

  it('refuses to link a course the caller does not teach (squat attempt)', async () => {
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: true,
      status: 404,
      isTeacher: false,
    });

    await expect(
      callLink({ data: linkData, auth: { uid: 'squatter' } })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(findLinkWrite()).toBeUndefined();
  });

  it('always records teacherUid from the authenticated caller, never the client payload', async () => {
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: true,
      status: 200,
      isTeacher: true,
    });

    await callLink({
      data: { ...linkData, teacherUid: 'victim-teacher' },
      auth: { uid: 'real-caller' },
    });

    expect(findLinkWrite()?.data.teacherUid).toBe('real-caller');
  });

  it('refuses to overwrite a link owned by a different teacher (no hijack)', async () => {
    courseLinkDoc = {
      classlinkClassId: 'CL-OTHER',
      teacherUid: 'original-teacher',
    };
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: true,
      status: 200,
      isTeacher: true,
    });

    await expect(
      callLink({ data: linkData, auth: { uid: 'co-teacher' } })
    ).rejects.toMatchObject({ code: 'already-exists' });
    expect(findLinkWrite()).toBeUndefined();
  });

  it('lets the SAME teacher re-link (update) without resetting createdAt', async () => {
    courseLinkDoc = {
      classlinkClassId: 'CL-OLD',
      teacherUid: 'teacher-1',
      createdAt: 111,
    } as Record<string, unknown>;
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: true,
      status: 200,
      isTeacher: true,
    });

    await callLink({ data: linkData, auth: { uid: 'teacher-1' } });

    const write = findLinkWrite();
    expect(write?.data.teacherUid).toBe('teacher-1');
    expect(write?.data.classlinkClassId).toBe('CL-SECTION-1');
    expect(write?.data.createdAt).toBeUndefined();
    expect(typeof write?.data.updatedAt).toBe('number');
  });

  it("refuses a ClassLink class that is not on the caller's verified list", async () => {
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: true,
      status: 200,
      isTeacher: true,
    });
    gradeSyncDocs.set('verified_classes/teacher-1', {
      ids: ['CL-OTHER'],
      classlinkAt: 1,
    });

    await expect(
      callLink({ data: linkData, auth: { uid: 'teacher-1' } })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(findLinkWrite()).toBeUndefined();
  });

  it("links a ClassLink class that is on the caller's verified list", async () => {
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: true,
      status: 200,
      isTeacher: true,
    });
    gradeSyncDocs.set('verified_classes/teacher-1', {
      ids: ['CL-SECTION-1'],
      classlinkAt: 1,
    });

    await callLink({ data: linkData, auth: { uid: 'teacher-1' } });
    expect(findLinkWrite()?.data.classlinkClassId).toBe('CL-SECTION-1');
  });

  it('links a roster with no ClassLink class whatever the verified list holds', async () => {
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: true,
      status: 200,
      isTeacher: true,
    });
    gradeSyncDocs.set('verified_classes/teacher-1', {
      ids: [],
      classlinkAt: 1,
    });

    await callLink({
      data: { ...linkData, classlinkClassId: undefined },
      auth: { uid: 'teacher-1' },
    });
    expect(findLinkWrite()?.data.classlinkClassId).toBeNull();
  });

  it('fails closed when the teacher check is unverifiable (never links on an unverifiable token)', async () => {
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: false,
      status: 401,
      isTeacher: false,
    });

    await expect(
      callLink({ data: linkData, auth: { uid: 'teacher-1' } })
    ).rejects.toMatchObject({ code: 'unauthenticated' });
    expect(findLinkWrite()).toBeUndefined();
  });

  it('distinguishes a 404 (not a teacher → permission-denied) from an unverifiable non-404 (→ fail closed)', async () => {
    const verifySpy = vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse');

    verifySpy.mockResolvedValueOnce({
      ok: true,
      status: 404,
      isTeacher: false,
    });
    await expect(
      callLink({ data: linkData, auth: { uid: 'teacher-1' } })
    ).rejects.toMatchObject({ code: 'permission-denied' });

    verifySpy.mockResolvedValueOnce({
      ok: false,
      status: 403,
      isTeacher: false,
    });
    await expect(
      callLink({ data: linkData, auth: { uid: 'teacher-1' } })
    ).rejects.toMatchObject({ code: 'unauthenticated' });

    verifySpy.mockResolvedValueOnce({
      ok: false,
      status: 503,
      isTeacher: false,
    });
    await expect(
      callLink({ data: linkData, auth: { uid: 'teacher-1' } })
    ).rejects.toMatchObject({ code: 'unauthenticated' });

    verifySpy.mockResolvedValueOnce({ ok: false, status: 0, isTeacher: false });
    await expect(
      callLink({ data: linkData, auth: { uid: 'teacher-1' } })
    ).rejects.toMatchObject({ code: 'unauthenticated' });

    expect(findLinkWrite()).toBeUndefined();
  });

  it('rejects an unauthenticated caller before any Classroom call', async () => {
    const verifySpy = vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse');

    await expect(
      callLink({ data: linkData, auth: null })
    ).rejects.toMatchObject({ code: 'unauthenticated' });
    expect(verifySpy).not.toHaveBeenCalled();
    expect(findLinkWrite()).toBeUndefined();
  });

  it('requires accessToken and courseId', async () => {
    await expect(
      callLink({
        data: { ...linkData, accessToken: '' },
        auth: { uid: 'teacher-1' },
      })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(
      callLink({
        data: { ...linkData, courseId: '' },
        auth: { uid: 'teacher-1' },
      })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});

const callUnlink = unlinkClassroomCourse as unknown as (req: {
  data: unknown;
  auth?: { uid: string } | null;
}) => Promise<{ ok: boolean; courseId: string; removed: boolean }>;

const unlinkData = {
  accessToken: 'teacher-courses-token',
  courseId: 'C1',
};

function findLinkDelete() {
  return firestoreDeletes.find((d) => d.path === 'classroom_course_links/C1');
}

describe('unlinkClassroomCourse (correction path)', () => {
  it('removes a link the caller owns (verified teacher), inside a transaction', async () => {
    courseLinkDoc = {
      classlinkClassId: 'CL-SECTION-1',
      teacherUid: 'teacher-1',
    };
    const verifySpy = vi
      .spyOn(classroomAddonNet, 'verifyTeacherOfCourse')
      .mockResolvedValue({ ok: true, status: 200, isTeacher: true });

    const res = await callUnlink({
      data: unlinkData,
      auth: { uid: 'teacher-1' },
    });

    expect(res).toMatchObject({ ok: true, courseId: 'C1', removed: true });
    expect(verifySpy).toHaveBeenCalledWith('teacher-courses-token', 'C1');
    expect(transactionCount).toBe(1);
    expect(findLinkDelete()).toBeDefined();
  });

  it('lets a verified CO-TEACHER remove a departed teacher’s link (documented takeover)', async () => {
    courseLinkDoc = {
      classlinkClassId: 'CL-SECTION-1',
      teacherUid: 'departed-teacher',
    };
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: true,
      status: 200,
      isTeacher: true,
    });

    const res = await callUnlink({
      data: unlinkData,
      auth: { uid: 'co-teacher' },
    });

    expect(res).toMatchObject({ ok: true, removed: true });
    expect(findLinkDelete()).toBeDefined();
  });

  it('refuses a caller who does not teach the course (no delete)', async () => {
    courseLinkDoc = {
      classlinkClassId: 'CL-SECTION-1',
      teacherUid: 'teacher-1',
    };
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: true,
      status: 404,
      isTeacher: false,
    });

    await expect(
      callUnlink({ data: unlinkData, auth: { uid: 'not-a-teacher' } })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(findLinkDelete()).toBeUndefined();
  });

  it('fails closed when the teacher course-list check errors (never unlinks on an unverifiable token)', async () => {
    courseLinkDoc = { teacherUid: 'teacher-1' };
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: false,
      status: 401,
      isTeacher: false,
    });

    await expect(
      callUnlink({ data: unlinkData, auth: { uid: 'teacher-1' } })
    ).rejects.toMatchObject({ code: 'unauthenticated' });
    expect(findLinkDelete()).toBeUndefined();
  });

  it('rejects an unauthenticated caller before any Classroom call', async () => {
    const verifySpy = vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse');

    await expect(
      callUnlink({ data: unlinkData, auth: null })
    ).rejects.toMatchObject({ code: 'unauthenticated' });
    expect(verifySpy).not.toHaveBeenCalled();
    expect(findLinkDelete()).toBeUndefined();
  });

  it('is idempotent: unlinking a course with no existing link is a no-op (removed:false)', async () => {
    courseLinkDoc = null;
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: true,
      status: 200,
      isTeacher: true,
    });

    const res = await callUnlink({
      data: unlinkData,
      auth: { uid: 'teacher-1' },
    });

    expect(res).toMatchObject({ ok: true, removed: false });
    expect(findLinkDelete()).toBeUndefined();
  });

  it('requires accessToken and courseId', async () => {
    const verifySpy = vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse');

    await expect(
      callUnlink({
        data: { ...unlinkData, accessToken: '' },
        auth: { uid: 'teacher-1' },
      })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(
      callUnlink({
        data: { ...unlinkData, courseId: '' },
        auth: { uid: 'teacher-1' },
      })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(verifySpy).not.toHaveBeenCalled();
  });
});

describe('classroomAddonNet.fetchAddOnContext URL construction', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('GETs the /addOnContext REST path (not the literal method name)', async () => {
    let calledUrl = '';
    const fetchMock = vi.fn(async (url: unknown) => {
      calledUrl = url as string;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          courseId: 'C1',
          itemId: 'I1',
          teacherContext: {},
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    await classroomAddonNet.fetchAddOnContext(
      'tok',
      'C1',
      'courseWork',
      'I1',
      'addon-tok'
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(calledUrl).toContain(
      'https://classroom.googleapis.com/v1/courses/C1/courseWork/I1/addOnContext'
    );
    expect(calledUrl).not.toContain('/getAddOnContext');
    expect(calledUrl).toContain('addOnToken=addon-tok');
  });

  it('sends attachmentId (and no addOnToken) for a student-view launch', async () => {
    let calledUrl = '';
    const fetchMock = vi.fn(async (url: unknown) => {
      calledUrl = url as string;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          courseId: 'C1',
          itemId: 'I1',
          studentContext: { submissionId: 'S1' },
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    await classroomAddonNet.fetchAddOnContext(
      'tok',
      'C1',
      'courseWork',
      'I1',
      undefined,
      'ATT1'
    );

    expect(calledUrl).toContain('/courseWork/I1/addOnContext');
    expect(calledUrl).toContain('attachmentId=ATT1');
    expect(calledUrl).not.toContain('addOnToken');
  });
});

describe('classroomAddonNet.patchStudentSubmissionGrade URL construction', () => {
  it('issues the correct PATCH URL, updateMask, and body (real seam)', async () => {
    let calledUrl = '';
    let calledInit: { method?: string; body?: string } = {};
    const fetchMock = vi.fn(async (url: unknown, init: unknown) => {
      calledUrl = url as string;
      calledInit = init as { method?: string; body?: string };
      return { ok: true, status: 200, json: async () => ({}) };
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await classroomAddonNet.patchStudentSubmissionGrade(
      'tok',
      'C1',
      'I1',
      'ATT1',
      'SUB123',
      8
    );

    expect(result).toEqual({ ok: true, status: 200 });
    expect(calledUrl).toBe(
      'https://classroom.googleapis.com/v1/courses/C1/courseWork/I1' +
        '/addOnAttachments/ATT1/studentSubmissions/SUB123?updateMask=pointsEarned'
    );
    expect(calledInit.method).toBe('PATCH');
    expect(JSON.parse(calledInit.body ?? '{}')).toEqual({ pointsEarned: 8 });
    vi.unstubAllGlobals();
  });
});

describe('classroomAddonNet.verifyTeacherOfCourse (real seam)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists courses?teacherId=me and maps a found course → isTeacher:true', async () => {
    let calledUrl = '';
    const fetchMock = vi.fn(async (url: unknown) => {
      calledUrl = url as string;
      return {
        ok: true,
        status: 200,
        json: async () => ({ courses: [{ id: 'C0' }, { id: 'C1' }] }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await classroomAddonNet.verifyTeacherOfCourse('tok', 'C1');

    expect(res).toEqual({ ok: true, status: 200, isTeacher: true });
    expect(calledUrl).toContain('https://classroom.googleapis.com/v1/courses?');
    expect(calledUrl).toContain('teacherId=me');
    expect(calledUrl).not.toContain('/teachers/me');
    expect(calledUrl).toContain('courseStates=ACTIVE');
    expect(calledUrl).toContain('courseStates=ARCHIVED');
  });

  it('maps a fully-enumerated list WITHOUT the course → isTeacher:false (ok:true)', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ courses: [{ id: 'OTHER' }] }), // no nextPageToken
    }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await classroomAddonNet.verifyTeacherOfCourse('tok', 'C1');

    expect(res).toEqual({ ok: true, status: 200, isTeacher: false });
  });

  it('paginates: finds the course on a later page (follows nextPageToken)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ courses: [{ id: 'A' }], nextPageToken: 'p2' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ courses: [{ id: 'C1' }] }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const res = await classroomAddonNet.verifyTeacherOfCourse('tok', 'C1');

    expect(res).toEqual({ ok: true, status: 200, isTeacher: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('fails closed (ok:false) on a non-2xx response (e.g. 403 missing scope)', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 403,
      json: async () => ({}),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await classroomAddonNet.verifyTeacherOfCourse('tok', 'C1');

    expect(res).toEqual({ ok: false, status: 403, isTeacher: false });
  });

  it('fails closed (ok:false, status 0) on a network failure', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('network down');
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await classroomAddonNet.verifyTeacherOfCourse('tok', 'C1');

    expect(res).toEqual({ ok: false, status: 0, isTeacher: false });
  });
});

const callPushBatch = pushClassroomGradesForAssignment as unknown as (req: {
  data: unknown;
  auth?: { uid: string } | null;
}) => Promise<{
  results: Array<{
    pseudonymUid: string;
    ok: boolean;
    status?: number;
    reason?: string;
  }>;
  pushed: number;
  skipped: number;
  failed: number;
}>;

const batchData = {
  courseId: 'C1',
  itemId: 'I1',
  attachmentId: 'ATT1',
  accessToken: 'teacher-token',
  grades: [
    { pseudonymUid: 'pseudo-A', pointsEarned: 8 },
    { pseudonymUid: 'pseudo-B', pointsEarned: 5 },
  ],
};

function seedSubmission(
  pseudonymUid: string,
  doc: {
    courseId: string;
    itemId: string;
    attachmentId: string;
    submissionId: string;
    teacherUid?: string;
    googleUserId?: string;
  }
) {
  const path = `classroom_grade_links/${pseudonymUid}/submissions`;
  const list = submissionsByPath.get(path) ?? [];
  list.push(doc);
  submissionsByPath.set(path, list);
}

describe('pushClassroomGradesForAssignment (batch)', () => {
  it('PATCHes every matched submission with the caller-supplied add-on token', async () => {
    courseLinkDoc = {
      classlinkClassId: 'CL-SECTION-1',
      classlinkOrgId: 'orono',
      teacherUid: 'teacher-123',
    };
    seedSubmission('pseudo-A', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'SUB-A',
    });
    seedSubmission('pseudo-B', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'SUB-B',
    });
    const patchSpy = vi
      .spyOn(classroomAddonNet, 'patchStudentSubmissionGrade')
      .mockResolvedValue({ ok: true, status: 200 });

    const res = await callPushBatch({
      data: batchData,
      auth: { uid: 'teacher-123' },
    });

    expect(res.pushed).toBe(2);
    expect(res.skipped).toBe(0);
    expect(res.results).toHaveLength(2);
    expect(res.results.every((r) => r.ok)).toBe(true);
    expect(patchSpy).toHaveBeenCalledTimes(2);
    expect(patchSpy).toHaveBeenCalledWith(
      'teacher-token',
      'C1',
      'I1',
      'ATT1',
      'SUB-A',
      8
    );
    expect(patchSpy).toHaveBeenCalledWith(
      'teacher-token',
      'C1',
      'I1',
      'ATT1',
      'SUB-B',
      5
    );
  });

  it('rounds fractional scores before PATCHing', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    seedSubmission('pseudo-A', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'SUB-A',
    });
    const patchSpy = vi
      .spyOn(classroomAddonNet, 'patchStudentSubmissionGrade')
      .mockResolvedValue({ ok: true, status: 200 });

    const res = await callPushBatch({
      data: {
        ...batchData,
        grades: [{ pseudonymUid: 'pseudo-A', pointsEarned: 7.6 }],
      },
      auth: { uid: 'teacher-123' },
    });

    expect(res.pushed).toBe(1);
    expect(patchSpy).toHaveBeenCalledWith(
      'teacher-token',
      'C1',
      'I1',
      'ATT1',
      'SUB-A',
      8
    );
  });

  it('refuses a caller whose uid is not the linking teacher (no PATCH)', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    const patchSpy = vi.spyOn(classroomAddonNet, 'patchStudentSubmissionGrade');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(
      callPushBatch({ data: batchData, auth: { uid: 'someone-else' } })
    ).rejects.toMatchObject({ code: 'permission-denied' });

    expect(patchSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('grade_push_denied')
    );
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('reason=teacher_mismatch')
    );
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('caller=someone-else')
    );
  });

  it('refuses an unauthenticated caller (no request.auth)', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    const patchSpy = vi.spyOn(classroomAddonNet, 'patchStudentSubmissionGrade');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(
      callPushBatch({ data: batchData, auth: null })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(patchSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('grade_push_denied')
    );
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('caller=(unauthenticated)')
    );
  });

  it('refuses when no course link exists (cannot establish the owning teacher)', async () => {
    courseLinkDoc = null;
    const patchSpy = vi.spyOn(classroomAddonNet, 'patchStudentSubmissionGrade');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(
      callPushBatch({ data: batchData, auth: { uid: 'teacher-123' } })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(patchSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('grade_push_denied')
    );
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('reason=no_course_link')
    );
  });

  it('skips a student with no matching submission and still pushes the others', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    seedSubmission('pseudo-A', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'SUB-A',
    });
    const patchSpy = vi
      .spyOn(classroomAddonNet, 'patchStudentSubmissionGrade')
      .mockResolvedValue({ ok: true, status: 200 });

    const res = await callPushBatch({
      data: batchData,
      auth: { uid: 'teacher-123' },
    });

    expect(res.pushed).toBe(1);
    expect(res.skipped).toBe(1);
    const a = res.results.find((r) => r.pseudonymUid === 'pseudo-A');
    const b = res.results.find((r) => r.pseudonymUid === 'pseudo-B');
    expect(a?.ok).toBe(true);
    expect(b?.ok).toBe(false);
    expect(b?.reason).toBeTruthy();
    expect(patchSpy).toHaveBeenCalledTimes(1);
    expect(patchSpy).toHaveBeenCalledWith(
      'teacher-token',
      'C1',
      'I1',
      'ATT1',
      'SUB-A',
      8
    );
  });

  it('does NOT match a submission for a different attachment (filtered by attachmentId)', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    seedSubmission('pseudo-A', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'OTHER-ATT',
      submissionId: 'SUB-OTHER',
    });
    const patchSpy = vi.spyOn(classroomAddonNet, 'patchStudentSubmissionGrade');

    const res = await callPushBatch({
      data: {
        ...batchData,
        grades: [{ pseudonymUid: 'pseudo-A', pointsEarned: 8 }],
      },
      auth: { uid: 'teacher-123' },
    });

    expect(res.pushed).toBe(0);
    expect(res.skipped).toBe(1);
    expect(patchSpy).not.toHaveBeenCalled();
  });

  it('records ok:false for an upstream PATCH failure without aborting the batch', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    seedSubmission('pseudo-A', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'SUB-A',
    });
    seedSubmission('pseudo-B', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'SUB-B',
    });
    vi.spyOn(
      classroomAddonNet,
      'patchStudentSubmissionGrade'
    ).mockImplementation(
      async (
        _token: string,
        _courseId: string,
        _itemId: string,
        _attachmentId: string,
        submissionId: string
      ) =>
        submissionId === 'SUB-A'
          ? { ok: false, status: 403 }
          : { ok: true, status: 200 }
    );

    const res = await callPushBatch({
      data: batchData,
      auth: { uid: 'teacher-123' },
    });

    expect(res.pushed).toBe(1);
    expect(res.skipped).toBe(0);
    expect(res.failed).toBe(1);
    const a = res.results.find((r) => r.pseudonymUid === 'pseudo-A');
    const b = res.results.find((r) => r.pseudonymUid === 'pseudo-B');
    expect(a?.ok).toBe(false);
    expect(a?.status).toBe(403);
    expect(b?.ok).toBe(true);
  });

  it('clamps pointsEarned to a supplied maxPoints (defense-in-depth)', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    seedSubmission('pseudo-A', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'SUB-A',
    });
    const patchSpy = vi
      .spyOn(classroomAddonNet, 'patchStudentSubmissionGrade')
      .mockResolvedValue({ ok: true, status: 200 });

    const res = await callPushBatch({
      data: {
        ...batchData,
        maxPoints: 20,
        grades: [{ pseudonymUid: 'pseudo-A', pointsEarned: 999 }],
      },
      auth: { uid: 'teacher-123' },
    });

    expect(res.pushed).toBe(1);
    expect(patchSpy).toHaveBeenCalledWith(
      'teacher-token',
      'C1',
      'I1',
      'ATT1',
      'SUB-A',
      20
    );
  });

  it('rejects (invalid-argument) when accessToken is missing, before any PATCH', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    seedSubmission('pseudo-A', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'SUB-A',
    });
    const patchSpy = vi.spyOn(classroomAddonNet, 'patchStudentSubmissionGrade');

    await expect(
      callPushBatch({
        data: { ...batchData, accessToken: '' },
        auth: { uid: 'teacher-123' },
      })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(patchSpy).not.toHaveBeenCalled();
  });

  it('validates the input shape before any auth/network work', async () => {
    const patchSpy = vi.spyOn(classroomAddonNet, 'patchStudentSubmissionGrade');

    await expect(
      callPushBatch({
        data: { ...batchData, courseId: '' },
        auth: { uid: 'teacher-123' },
      })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(
      callPushBatch({
        data: { ...batchData, attachmentId: '' },
        auth: { uid: 'teacher-123' },
      })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(
      callPushBatch({
        data: { ...batchData, accessToken: '' },
        auth: { uid: 'teacher-123' },
      })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(
      callPushBatch({
        data: { ...batchData, grades: [] },
        auth: { uid: 'teacher-123' },
      })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(
      callPushBatch({
        data: { ...batchData, grades: 'nope' },
        auth: { uid: 'teacher-123' },
      })
    ).rejects.toMatchObject({ code: 'invalid-argument' });

    expect(patchSpy).not.toHaveBeenCalled();
  });

  it('records malformed grade entries (bad pseudonymUid / negative score) as failed (not skipped) but pushes valid ones', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    seedSubmission('pseudo-A', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'SUB-A',
    });
    const patchSpy = vi
      .spyOn(classroomAddonNet, 'patchStudentSubmissionGrade')
      .mockResolvedValue({ ok: true, status: 200 });

    const res = await callPushBatch({
      data: {
        ...batchData,
        grades: [
          { pseudonymUid: 'pseudo-A', pointsEarned: 8 },
          { pseudonymUid: '', pointsEarned: 5 },
          { pseudonymUid: 'pseudo-C', pointsEarned: -3 },
        ],
      },
      auth: { uid: 'teacher-123' },
    });

    expect(res.pushed).toBe(1);
    expect(res.skipped).toBe(0);
    expect(res.failed).toBe(2);
    expect(patchSpy).toHaveBeenCalledTimes(1);
    expect(patchSpy).toHaveBeenCalledWith(
      'teacher-token',
      'C1',
      'I1',
      'ATT1',
      'SUB-A',
      8
    );
  });
});

describe('dueAtToClassroomDue', () => {
  it('returns null for absent/invalid input', () => {
    expect(dueAtToClassroomDue(null)).toBeNull();
    expect(dueAtToClassroomDue(undefined)).toBeNull();
    expect(dueAtToClassroomDue(0)).toBeNull();
    expect(dueAtToClassroomDue(-5)).toBeNull();
    expect(dueAtToClassroomDue(Number.NaN)).toBeNull();
  });

  it('with no time flag (date-only) emits end-of-day 23:59 on the UTC date', () => {
    const dueAt = Date.UTC(2026, 5, 10, 0, 0, 0);
    expect(dueAtToClassroomDue(dueAt)).toEqual({
      dueDate: { year: 2026, month: 6, day: 10 },
      dueTime: { hours: 23, minutes: 59 },
    });
  });

  it('with no time flag, the FLAG (not the value) decides — a timed epoch still emits 23:59', () => {
    const dueAt = Date.UTC(2026, 5, 10, 18, 30, 0);
    expect(dueAtToClassroomDue(dueAt, false)).toEqual({
      dueDate: { year: 2026, month: 6, day: 10 },
      dueTime: { hours: 23, minutes: 59 },
    });
  });

  it('with the time flag, passes the epoch UTC time-of-day through verbatim', () => {
    const dueAt = Date.UTC(2026, 5, 10, 18, 30, 0);
    expect(dueAtToClassroomDue(dueAt, true)).toEqual({
      dueDate: { year: 2026, month: 6, day: 10 },
      dueTime: { hours: 18, minutes: 30 },
    });
  });

  it('with the time flag, emits a UTC-midnight epoch verbatim (the 7pm-CDT regression)', () => {
    const dueAt = Date.UTC(2026, 5, 11, 0, 0, 0);
    expect(dueAtToClassroomDue(dueAt, true)).toEqual({
      dueDate: { year: 2026, month: 6, day: 11 },
      dueTime: { hours: 0, minutes: 0 },
    });
  });
});

const callAssign = assignToClassroomV1 as unknown as (req: {
  data: unknown;
  auth?: { uid: string } | null;
}) => Promise<{
  courseWorkId: string;
  attachmentId: string | null;
  mode: 'addon' | 'link';
  maxPoints: number;
  dueAt: number | null;
}>;

const assignQuizData = {
  accessToken: 'teacher-at',
  courseId: 'C1',
  origin: 'https://spartboard.web.app',
  kind: 'quiz',
  quizCode: 'ABC123',
  sessionId: 'S1',
  title: 'SpartBoard: My Quiz',
  maxPoints: 20,
  dueAt: Date.UTC(2026, 5, 10, 0, 0, 0),
};

function seedSession(
  collection: 'quiz_sessions' | 'video_activity_sessions',
  sessionId: string,
  teacherUid: string,
  classIds?: string[]
) {
  gradeSyncDocs.set(`${collection}/${sessionId}`, {
    teacherUid,
    ...(classIds ? { classIds } : {}),
  });
}

function stubAssignHappyPath() {
  vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
    ok: true,
    status: 200,
    isTeacher: true,
  });
  vi.spyOn(classroomAddonNet, 'checkUserCapability').mockResolvedValue({
    ok: true,
    status: 200,
    allowed: true,
  });
  const createCourseWork = vi
    .spyOn(classroomAddonNet, 'createCourseWork')
    .mockResolvedValue({ ok: true, status: 200, id: 'CW123' });
  const createAttachment = vi
    .spyOn(classroomAddonNet, 'createAttachment')
    .mockResolvedValue({ ok: true, status: 200, id: 'ATT123' });
  return { createCourseWork, createAttachment };
}

describe('assignToClassroomV1 (partner-first assign)', () => {
  it('creates courseWork (with due date) + a TOKEN-LESS add-on attachment for an eligible quiz', async () => {
    seedSession('quiz_sessions', 'S1', 'teacher-1');
    const { createCourseWork, createAttachment } = stubAssignHappyPath();

    const res = await callAssign({
      data: assignQuizData,
      auth: { uid: 'teacher-1' },
    });

    expect(res).toMatchObject({
      courseWorkId: 'CW123',
      attachmentId: 'ATT123',
      mode: 'addon',
      maxPoints: 20,
    });

    const cwBody = createCourseWork.mock.calls[0]?.[2];
    expect(cwBody).toMatchObject({
      workType: 'ASSIGNMENT',
      state: 'PUBLISHED',
      maxPoints: 20,
      assigneeMode: 'ALL_STUDENTS',
      dueDate: { year: 2026, month: 6, day: 10 },
      dueTime: { hours: 23, minutes: 59 },
    });
    expect(cwBody?.materials).toBeUndefined();

    const [, courseIdArg, itemTypeArg, itemIdArg, tokenArg, bodyArg] =
      createAttachment.mock.calls[0];
    expect(courseIdArg).toBe('C1');
    expect(itemTypeArg).toBe('courseWork');
    expect(itemIdArg).toBe('CW123');
    expect(tokenArg).toBeNull();
    expect(bodyArg).toMatchObject({
      maxPoints: 20,
      studentViewUri: {
        uri: 'https://spartboard.web.app/classroom-addon/student?code=ABC123&kind=quiz',
      },
      studentWorkReviewUri: {
        uri: 'https://spartboard.web.app/classroom-addon/teacher?code=ABC123&kind=quiz',
      },
    });

    expect(transactionCount).toBe(1);
    const linkWrite = firestoreWrites.find(
      (w) => w.path === 'classroom_course_links/C1'
    );
    expect(linkWrite?.data).toMatchObject({ teacherUid: 'teacher-1' });
  });

  it('leaves the points off when every section is not scored', async () => {
    const { createCourseWork, createAttachment } = stubAssignHappyPath();
    const assign = async (session: object) => {
      gradeSyncDocs.set('quiz_sessions/S1', {
        teacherUid: 'teacher-1',
        publicQuestions: [{ id: 'q1' }],
        ...session,
      });
      const data = { ...assignQuizData, maxPoints: undefined };
      await callAssign({ data, auth: { uid: 'teacher-1' } });
      return [
        createCourseWork.mock.lastCall?.[2].maxPoints,
        createAttachment.mock.lastCall?.[5].maxPoints,
      ];
    };
    const section = { id: 's', questionIds: ['q1'], notScored: true };
    expect(await assign({ sections: [section] })).toEqual([
      undefined,
      undefined,
    ]);
    expect(
      await assign({ sections: [{ ...section, awardPoints: 2 }] })
    ).toEqual([100, 100]);
    expect(
      await assign({ sections: [{ ...section, notScored: false }] })
    ).toEqual([100, 100]);
    expect(await assign({})).toEqual([100, 100]);
  });

  it('passes the chosen due TIME through to courseWork when dueHasTime is set', async () => {
    seedSession('quiz_sessions', 'S1', 'teacher-1');
    const { createCourseWork } = stubAssignHappyPath();

    await callAssign({
      data: {
        ...assignQuizData,
        dueAt: Date.UTC(2026, 5, 10, 20, 30, 0),
        dueHasTime: true,
      },
      auth: { uid: 'teacher-1' },
    });

    const cwBody = createCourseWork.mock.calls[0]?.[2];
    expect(cwBody).toMatchObject({
      dueDate: { year: 2026, month: 6, day: 10 },
      dueTime: { hours: 20, minutes: 30 },
    });
  });

  it('establishes classlinkClassId on the course link from the session ClassLink class (Item D)', async () => {
    seedSession('quiz_sessions', 'S1', 'teacher-1', ['CL-SECTION-9']);
    stubAssignHappyPath();

    await callAssign({ data: assignQuizData, auth: { uid: 'teacher-1' } });

    const linkWrite = firestoreWrites.find(
      (w) => w.path === 'classroom_course_links/C1'
    );
    expect(linkWrite?.data).toMatchObject({
      teacherUid: 'teacher-1',
      classlinkClassId: 'CL-SECTION-9',
    });
  });

  it("does not copy a session class that is not on the caller's verified list", async () => {
    seedSession('quiz_sessions', 'S1', 'teacher-1', ['CL-SECTION-9']);
    gradeSyncDocs.set('verified_classes/teacher-1', {
      ids: ['CL-OTHER'],
      classlinkAt: 1,
    });
    stubAssignHappyPath();

    const res = await callAssign({
      data: assignQuizData,
      auth: { uid: 'teacher-1' },
    });

    expect(res.mode).toBe('addon');
    const linkWrite = firestoreWrites.find(
      (w) => w.path === 'classroom_course_links/C1'
    );
    expect(linkWrite?.data.teacherUid).toBe('teacher-1');
    expect(linkWrite?.data.classlinkClassId).toBeUndefined();
  });

  it("copies a session class that is on the caller's verified list", async () => {
    seedSession('quiz_sessions', 'S1', 'teacher-1', ['CL-SECTION-9']);
    gradeSyncDocs.set('verified_classes/teacher-1', {
      ids: ['CL-SECTION-9'],
      classlinkAt: 1,
    });
    stubAssignHappyPath();

    await callAssign({ data: assignQuizData, auth: { uid: 'teacher-1' } });

    expect(
      firestoreWrites.find((w) => w.path === 'classroom_course_links/C1')?.data
    ).toMatchObject({ classlinkClassId: 'CL-SECTION-9' });
  });

  it('filters classroom:<courseId> entries when choosing the ClassLink class', async () => {
    seedSession('quiz_sessions', 'S1', 'teacher-1', [
      'classroom:C1',
      'CL-REAL',
    ]);
    stubAssignHappyPath();

    await callAssign({ data: assignQuizData, auth: { uid: 'teacher-1' } });

    expect(
      firestoreWrites.find((w) => w.path === 'classroom_course_links/C1')?.data
    ).toMatchObject({ classlinkClassId: 'CL-REAL' });
  });

  it('does NOT overwrite an existing classlinkClassId (a Sidebar link wins)', async () => {
    courseLinkDoc = {
      teacherUid: 'teacher-1',
      classlinkClassId: 'CL-EXISTING',
    };
    seedSession('quiz_sessions', 'S1', 'teacher-1', ['CL-DIFFERENT']);
    stubAssignHappyPath();

    await callAssign({ data: assignQuizData, auth: { uid: 'teacher-1' } });

    const linkWrite = firestoreWrites.find(
      (w) => w.path === 'classroom_course_links/C1'
    );
    expect(linkWrite?.data.teacherUid).toBe('teacher-1');
    expect(linkWrite?.data.classlinkClassId).toBeUndefined();
  });

  it('fills a missing classlinkClassId on an existing same-teacher link', async () => {
    courseLinkDoc = { teacherUid: 'teacher-1' };
    seedSession('quiz_sessions', 'S1', 'teacher-1', ['CL-FILL']);
    stubAssignHappyPath();

    await callAssign({ data: assignQuizData, auth: { uid: 'teacher-1' } });

    expect(
      firestoreWrites.find((w) => w.path === 'classroom_course_links/C1')?.data
    ).toMatchObject({ classlinkClassId: 'CL-FILL' });
  });

  it('does NOT capture a classlinkClassId for a MULTI-section assignment (ambiguous)', async () => {
    seedSession('quiz_sessions', 'S1', 'teacher-1', ['CL-A', 'CL-B']);
    stubAssignHappyPath();

    await callAssign({ data: assignQuizData, auth: { uid: 'teacher-1' } });

    const linkWrite = firestoreWrites.find(
      (w) => w.path === 'classroom_course_links/C1'
    );
    expect(linkWrite?.data.teacherUid).toBe('teacher-1');
    expect(linkWrite?.data.classlinkClassId).toBeUndefined();
  });

  it('uses the VA student/launch URIs for a kind=va assign', async () => {
    seedSession('video_activity_sessions', 'VA1', 'teacher-1');
    const { createAttachment } = stubAssignHappyPath();

    await callAssign({
      data: {
        ...assignQuizData,
        kind: 'va',
        sessionId: 'VA1',
        quizCode: undefined,
      },
      auth: { uid: 'teacher-1' },
    });

    const bodyArg = createAttachment.mock.calls[0][5];
    expect(bodyArg.studentViewUri.uri).toBe(
      'https://spartboard.web.app/classroom-addon/student?kind=va&sessionId=VA1'
    );
  });

  it('INELIGIBLE teacher → courseWork carries a Link Material, no attachment, mode:link', async () => {
    seedSession('quiz_sessions', 'S1', 'teacher-1');
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: true,
      status: 200,
      isTeacher: true,
    });
    vi.spyOn(classroomAddonNet, 'checkUserCapability').mockResolvedValue({
      ok: true,
      status: 200,
      allowed: false,
    });
    const cwSpy = vi
      .spyOn(classroomAddonNet, 'createCourseWork')
      .mockResolvedValue({ ok: true, status: 200, id: 'CW123' });
    const attachSpy = vi.spyOn(classroomAddonNet, 'createAttachment');

    const res = await callAssign({
      data: assignQuizData,
      auth: { uid: 'teacher-1' },
    });

    expect(res).toMatchObject({ mode: 'link', attachmentId: null });
    const cwBody = cwSpy.mock.calls[0][2];
    expect(cwBody.materials).toEqual([
      {
        link: {
          url: 'https://spartboard.web.app/quiz?code=ABC123',
          title: 'SpartBoard: My Quiz',
        },
      },
    ]);
    expect(attachSpy).not.toHaveBeenCalled();
    expect(
      firestoreWrites.find((w) => w.path === 'classroom_course_links/C1')
    ).toBeUndefined();
  });

  it('SAFETY NET: optimistic-eligible but attachment fails → replaces it with a link assignment, mode:link', async () => {
    seedSession('quiz_sessions', 'S1', 'teacher-1');
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: true,
      status: 200,
      isTeacher: true,
    });
    vi.spyOn(classroomAddonNet, 'checkUserCapability').mockResolvedValue({
      ok: false,
      status: 0,
      allowed: null,
    });
    const cwSpy = vi
      .spyOn(classroomAddonNet, 'createCourseWork')
      .mockResolvedValueOnce({ ok: true, status: 200, id: 'CW123' })
      .mockResolvedValueOnce({ ok: true, status: 200, id: 'CW124' });
    vi.spyOn(classroomAddonNet, 'createAttachment').mockResolvedValue({
      ok: false,
      status: 403,
      id: null,
    });
    const deleteSpy = vi
      .spyOn(classroomAddonNet, 'deleteCourseWork')
      .mockResolvedValue({ ok: true, status: 200 });

    const res = await callAssign({
      data: assignQuizData,
      auth: { uid: 'teacher-1' },
    });

    expect(res).toMatchObject({
      mode: 'link',
      attachmentId: null,
      courseWorkId: 'CW124',
    });
    expect(cwSpy.mock.calls[0][2].materials).toBeUndefined();
    expect(cwSpy.mock.calls[1][2].materials).toEqual([
      {
        link: {
          url: 'https://spartboard.web.app/quiz?code=ABC123',
          title: 'SpartBoard: My Quiz',
        },
      },
    ]);
    expect(deleteSpy).toHaveBeenCalledWith('teacher-at', 'C1', 'CW123');
  });

  it('fails and removes the empty assignment when the link assignment is refused too', async () => {
    seedSession('quiz_sessions', 'S1', 'teacher-1');
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: true,
      status: 200,
      isTeacher: true,
    });
    vi.spyOn(classroomAddonNet, 'checkUserCapability').mockResolvedValue({
      ok: true,
      status: 200,
      allowed: true,
    });
    vi.spyOn(classroomAddonNet, 'createCourseWork')
      .mockResolvedValueOnce({ ok: true, status: 200, id: 'CW123' })
      .mockResolvedValueOnce({ ok: false, status: 503, id: null });
    vi.spyOn(classroomAddonNet, 'createAttachment').mockResolvedValue({
      ok: false,
      status: 403,
      id: null,
    });
    const deleteSpy = vi
      .spyOn(classroomAddonNet, 'deleteCourseWork')
      .mockResolvedValue({ ok: true, status: 200 });
    await expect(
      callAssign({ data: assignQuizData, auth: { uid: 'teacher-1' } })
    ).rejects.toMatchObject({ code: 'internal' });
    expect(deleteSpy).toHaveBeenCalledWith('teacher-at', 'C1', 'CW123');
  });

  it('rejects an unauthenticated caller before any Classroom call', async () => {
    const verifySpy = vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse');
    await expect(
      callAssign({ data: assignQuizData, auth: null })
    ).rejects.toMatchObject({ code: 'unauthenticated' });
    expect(verifySpy).not.toHaveBeenCalled();
  });

  it('GATE 1: refuses to assign a session the caller does not own', async () => {
    seedSession('quiz_sessions', 'S1', 'another-teacher');
    const verifySpy = vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse');
    await expect(
      callAssign({ data: assignQuizData, auth: { uid: 'teacher-1' } })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(verifySpy).not.toHaveBeenCalled();
  });

  it('GATE 1: refuses when the session does not exist', async () => {
    await expect(
      callAssign({ data: assignQuizData, auth: { uid: 'teacher-1' } })
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('GATE 2: refuses a course the caller does not teach (404 → permission-denied)', async () => {
    seedSession('quiz_sessions', 'S1', 'teacher-1');
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: true,
      status: 404,
      isTeacher: false,
    });
    const cwSpy = vi.spyOn(classroomAddonNet, 'createCourseWork');
    await expect(
      callAssign({ data: assignQuizData, auth: { uid: 'teacher-1' } })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(cwSpy).not.toHaveBeenCalled();
  });

  it('GATE 2: fails CLOSED on an unverifiable teacher check (401 → unauthenticated, no create)', async () => {
    seedSession('quiz_sessions', 'S1', 'teacher-1');
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: false,
      status: 401,
      isTeacher: false,
    });
    const cwSpy = vi.spyOn(classroomAddonNet, 'createCourseWork');
    await expect(
      callAssign({ data: assignQuizData, auth: { uid: 'teacher-1' } })
    ).rejects.toMatchObject({ code: 'unauthenticated' });
    expect(cwSpy).not.toHaveBeenCalled();
  });

  it('does NOT re-point a course link owned by a different teacher (no-hijack)', async () => {
    seedSession('quiz_sessions', 'S1', 'teacher-1');
    courseLinkDoc = { teacherUid: 'original-teacher' };
    stubAssignHappyPath();

    const res = await callAssign({
      data: assignQuizData,
      auth: { uid: 'teacher-1' },
    });

    expect(res).toMatchObject({ mode: 'addon', attachmentId: 'ATT123' });
    expect(
      firestoreWrites.find((w) => w.path === 'classroom_course_links/C1')
    ).toBeUndefined();
  });

  it('rejects a malformed quizCode (never relayed into a stored URI)', async () => {
    seedSession('quiz_sessions', 'S1', 'teacher-1');
    stubAssignHappyPath();
    await expect(
      callAssign({
        data: { ...assignQuizData, quizCode: 'a/../b' },
        auth: { uid: 'teacher-1' },
      })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });

  it('rejects a foreign origin', async () => {
    seedSession('quiz_sessions', 'S1', 'teacher-1');
    await expect(
      callAssign({
        data: { ...assignQuizData, origin: 'https://evil.example.com' },
        auth: { uid: 'teacher-1' },
      })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});

describe('classroomAddonNet partner-first URL construction', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('createCourseWork POSTs /courses/{id}/courseWork with the body', async () => {
    let calledUrl = '';
    let calledInit: { method?: string; body?: string } = {};
    const fetchMock = vi.fn(async (url: unknown, init: unknown) => {
      calledUrl = url as string;
      calledInit = init as { method?: string; body?: string };
      return { ok: true, status: 200, json: async () => ({ id: 'CW9' }) };
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await classroomAddonNet.createCourseWork('tok', 'C1', {
      title: 'T',
      workType: 'ASSIGNMENT',
      state: 'PUBLISHED',
      maxPoints: 10,
    });

    expect(res).toEqual({ ok: true, status: 200, id: 'CW9' });
    expect(calledUrl).toBe(
      'https://classroom.googleapis.com/v1/courses/C1/courseWork'
    );
    expect(calledInit.method).toBe('POST');
    expect(JSON.parse(calledInit.body ?? '{}')).toMatchObject({
      workType: 'ASSIGNMENT',
    });
  });

  it('checkUserCapability GETs /userProfiles/me:checkUserCapability and reads allowed', async () => {
    let calledUrl = '';
    const fetchMock = vi.fn(async (url: unknown) => {
      calledUrl = url as string;
      return { ok: true, status: 200, json: async () => ({ allowed: true }) };
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await classroomAddonNet.checkUserCapability(
      'tok',
      'CREATE_ADD_ON_ATTACHMENT'
    );

    expect(res).toEqual({ ok: true, status: 200, allowed: true });
    expect(calledUrl).toContain(
      'https://classroom.googleapis.com/v1/userProfiles/me:checkUserCapability'
    );
    expect(calledUrl).toContain('capability=CREATE_ADD_ON_ATTACHMENT');
    expect(calledUrl).toContain('previewVersion=V1_20240930_PREVIEW');
  });

  it('checkUserCapability maps a non-2xx to allowed:null (optimistic caller)', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 403,
      json: async () => ({}),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await classroomAddonNet.checkUserCapability('tok', 'X');
    expect(res).toEqual({ ok: false, status: 403, allowed: null });
  });
});

describe('classroomAddonNet final-grade seam URL construction', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('listCourseWorkSubmissionId GETs studentSubmissions?userId= and returns the id + state', async () => {
    let calledUrl = '';
    const fetchMock = vi.fn(async (url: unknown) => {
      calledUrl = url as string;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          studentSubmissions: [{ id: 'CW-SUB-1', state: 'TURNED_IN' }],
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await classroomAddonNet.listCourseWorkSubmissionId(
      'tok',
      'C1',
      'CW1',
      'google-user-9'
    );

    expect(res).toEqual({
      ok: true,
      status: 200,
      submissionId: 'CW-SUB-1',
      state: 'TURNED_IN',
    });
    expect(calledUrl).toBe(
      'https://classroom.googleapis.com/v1/courses/C1/courseWork/CW1' +
        '/studentSubmissions?userId=google-user-9'
    );
    expect(calledUrl).not.toContain('addOnAttachments');
  });

  it('listCourseWorkSubmissionId returns submissionId:null when the student has no submission', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({}), // no studentSubmissions
    }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await classroomAddonNet.listCourseWorkSubmissionId(
      'tok',
      'C1',
      'CW1',
      'google-user-9'
    );
    expect(res).toEqual({
      ok: true,
      status: 200,
      submissionId: null,
      state: null,
    });
  });

  it('patchCourseWorkAssignedGrade PATCHes draftGrade+assignedGrade with the right updateMask + body', async () => {
    let calledUrl = '';
    let calledInit: { method?: string; body?: string } = {};
    const fetchMock = vi.fn(async (url: unknown, init: unknown) => {
      calledUrl = url as string;
      calledInit = init as { method?: string; body?: string };
      return { ok: true, status: 200, json: async () => ({}) };
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await classroomAddonNet.patchCourseWorkAssignedGrade(
      'tok',
      'C1',
      'CW1',
      'CW-SUB-1',
      17
    );

    expect(res).toEqual({ ok: true, status: 200 });
    expect(calledUrl).toBe(
      'https://classroom.googleapis.com/v1/courses/C1/courseWork/CW1' +
        '/studentSubmissions/CW-SUB-1?updateMask=draftGrade,assignedGrade'
    );
    expect(calledInit.method).toBe('PATCH');
    expect(JSON.parse(calledInit.body ?? '{}')).toEqual({
      draftGrade: 17,
      assignedGrade: 17,
    });
  });

  it('returnCourseWorkSubmission POSTs the :return action', async () => {
    let calledUrl = '';
    let calledInit: { method?: string } = {};
    const fetchMock = vi.fn(async (url: unknown, init: unknown) => {
      calledUrl = url as string;
      calledInit = init as { method?: string };
      return { ok: true, status: 200, json: async () => ({}) };
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await classroomAddonNet.returnCourseWorkSubmission(
      'tok',
      'C1',
      'CW1',
      'CW-SUB-1'
    );

    expect(res).toEqual({ ok: true, status: 200 });
    expect(calledUrl).toBe(
      'https://classroom.googleapis.com/v1/courses/C1/courseWork/CW1' +
        '/studentSubmissions/CW-SUB-1:return'
    );
    expect(calledInit.method).toBe('POST');
  });

  it('returnCourseWorkSubmission reports ok:false (non-fatal) when the work is not TURNED_IN', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 400, // FAILED_PRECONDITION — add-on work never turned in
      json: async () => ({}),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await classroomAddonNet.returnCourseWorkSubmission(
      'tok',
      'C1',
      'CW1',
      'CW-SUB-1'
    );
    expect(res).toEqual({ ok: false, status: 400 });
  });
});

const callPushFinalBatch =
  pushClassroomFinalGradesForAssignment as unknown as (req: {
    data: unknown;
    auth?: { uid: string } | null;
  }) => Promise<{
    results: Array<{
      pseudonymUid: string;
      ok: boolean;
      status?: number;
      reason?: string;
    }>;
    pushed: number;
    skipped: number;
    failed: number;
  }>;

function stubFinalGradeSeamsHappy() {
  const listSpy = vi
    .spyOn(classroomAddonNet, 'listCourseWorkSubmissionId')
    .mockImplementation(async (_t, _c, _cw, googleUserId: string) => ({
      ok: true,
      status: 200,
      submissionId: `CW-${googleUserId}`,
      state: 'TURNED_IN',
    }));
  const patchSpy = vi
    .spyOn(classroomAddonNet, 'patchCourseWorkAssignedGrade')
    .mockResolvedValue({ ok: true, status: 200 });
  const returnSpy = vi
    .spyOn(classroomAddonNet, 'returnCourseWorkSubmission')
    .mockResolvedValue({ ok: true, status: 200 });
  return { listSpy, patchSpy, returnSpy };
}

const finalBatchData = { ...batchData, maxPoints: 100 };

describe('pushClassroomFinalGradesForAssignment (final batch)', () => {
  it('resolves the courseWork submission by googleUserId, patches assignedGrade, and returns it', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    seedSubmission('pseudo-A', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'ADDON-SUB-A',
      googleUserId: 'guser-A',
    });
    seedSubmission('pseudo-B', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'ADDON-SUB-B',
      googleUserId: 'guser-B',
    });
    const { listSpy, patchSpy, returnSpy } = stubFinalGradeSeamsHappy();

    const res = await callPushFinalBatch({
      data: finalBatchData,
      auth: { uid: 'teacher-123' },
    });

    expect(res.pushed).toBe(2);
    expect(res.skipped).toBe(0);
    expect(res.failed).toBe(0);
    expect(listSpy).toHaveBeenCalledWith(
      'teacher-token',
      'C1',
      'I1',
      'guser-A'
    );
    expect(listSpy).toHaveBeenCalledWith(
      'teacher-token',
      'C1',
      'I1',
      'guser-B'
    );
    expect(patchSpy).toHaveBeenCalledWith(
      'teacher-token',
      'C1',
      'I1',
      'CW-guser-A',
      8
    );
    expect(patchSpy).toHaveBeenCalledWith(
      'teacher-token',
      'C1',
      'I1',
      'CW-guser-B',
      5
    );
    expect(returnSpy).toHaveBeenCalledTimes(2);
  });

  it('SKIPS .return for work that is not TURNED_IN, but still lands the grade', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    seedSubmission('pseudo-A', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'ADDON-SUB-A',
      googleUserId: 'guser-A',
    });
    vi.spyOn(classroomAddonNet, 'listCourseWorkSubmissionId').mockResolvedValue(
      {
        ok: true,
        status: 200,
        submissionId: 'CW-SUB-A',
        state: 'CREATED', // never turned in → .return would be guaranteed to fail
      }
    );
    const patchSpy = vi
      .spyOn(classroomAddonNet, 'patchCourseWorkAssignedGrade')
      .mockResolvedValue({ ok: true, status: 200 });
    const returnSpy = vi.spyOn(classroomAddonNet, 'returnCourseWorkSubmission');

    const res = await callPushFinalBatch({
      data: {
        ...finalBatchData,
        grades: [{ pseudonymUid: 'pseudo-A', pointsEarned: 8 }],
      },
      auth: { uid: 'teacher-123' },
    });

    expect(res.pushed).toBe(1);
    expect(res.failed).toBe(0);
    expect(patchSpy).toHaveBeenCalledTimes(1);
    expect(returnSpy).not.toHaveBeenCalled();
  });

  it('still counts a push as success when a TURNED_IN .return fails (non-fatal)', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    seedSubmission('pseudo-A', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'ADDON-SUB-A',
      googleUserId: 'guser-A',
    });
    vi.spyOn(classroomAddonNet, 'listCourseWorkSubmissionId').mockResolvedValue(
      {
        ok: true,
        status: 200,
        submissionId: 'CW-SUB-A',
        state: 'TURNED_IN',
      }
    );
    vi.spyOn(
      classroomAddonNet,
      'patchCourseWorkAssignedGrade'
    ).mockResolvedValue({ ok: true, status: 200 });
    const returnSpy = vi
      .spyOn(classroomAddonNet, 'returnCourseWorkSubmission')
      .mockResolvedValue({ ok: false, status: 400 });

    const res = await callPushFinalBatch({
      data: {
        ...finalBatchData,
        grades: [{ pseudonymUid: 'pseudo-A', pointsEarned: 8 }],
      },
      auth: { uid: 'teacher-123' },
    });

    expect(res.pushed).toBe(1);
    expect(res.failed).toBe(0);
    expect(returnSpy).toHaveBeenCalledTimes(1);
  });

  it('requires a positive maxPoints (rejects invalid-argument when absent)', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    const listSpy = vi.spyOn(classroomAddonNet, 'listCourseWorkSubmissionId');
    await expect(
      callPushFinalBatch({ data: batchData, auth: { uid: 'teacher-123' } })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(
      callPushFinalBatch({
        data: { ...finalBatchData, maxPoints: 0 },
        auth: { uid: 'teacher-123' },
      })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(listSpy).not.toHaveBeenCalled();
  });

  it('records a real FAILURE when the courseWork submission lookup fails (ok:false)', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    seedSubmission('pseudo-A', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'ADDON-SUB-A',
      googleUserId: 'guser-A',
    });
    vi.spyOn(classroomAddonNet, 'listCourseWorkSubmissionId').mockResolvedValue(
      {
        ok: false,
        status: 500,
        submissionId: null,
        state: null,
      }
    );
    const patchSpy = vi.spyOn(
      classroomAddonNet,
      'patchCourseWorkAssignedGrade'
    );

    const res = await callPushFinalBatch({
      data: {
        ...finalBatchData,
        grades: [{ pseudonymUid: 'pseudo-A', pointsEarned: 8 }],
      },
      auth: { uid: 'teacher-123' },
    });

    expect(res.pushed).toBe(0);
    expect(res.skipped).toBe(0);
    expect(res.failed).toBe(1);
    expect(res.results[0]?.reason).toBe('submission lookup failed');
    expect(patchSpy).not.toHaveBeenCalled();
  });

  it('skips (needs relaunch) a key with no captured googleUserId — never lists/patches', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    seedSubmission('pseudo-A', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'ADDON-SUB-A',
    });
    const listSpy = vi.spyOn(classroomAddonNet, 'listCourseWorkSubmissionId');
    const patchSpy = vi.spyOn(
      classroomAddonNet,
      'patchCourseWorkAssignedGrade'
    );

    const res = await callPushFinalBatch({
      data: {
        ...finalBatchData,
        grades: [{ pseudonymUid: 'pseudo-A', pointsEarned: 8 }],
      },
      auth: { uid: 'teacher-123' },
    });

    expect(res.pushed).toBe(0);
    expect(res.skipped).toBe(1);
    expect(res.failed).toBe(0);
    expect(res.results[0]?.reason).toBe('needs relaunch');
    expect(listSpy).not.toHaveBeenCalled();
    expect(patchSpy).not.toHaveBeenCalled();
  });

  it('skips a student who never opened the attachment (no grade-sync key)', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    seedSubmission('pseudo-A', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'ADDON-SUB-A',
      googleUserId: 'guser-A',
    });
    stubFinalGradeSeamsHappy();

    const res = await callPushFinalBatch({
      data: finalBatchData,
      auth: { uid: 'teacher-123' },
    });

    expect(res.pushed).toBe(1);
    expect(res.skipped).toBe(1);
    const b = res.results.find((r) => r.pseudonymUid === 'pseudo-B');
    expect(b?.reason).toBe('no matching submission');
  });

  it('records a real FAILURE (not skip) when the PATCH fails, without aborting the batch', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    seedSubmission('pseudo-A', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'ADDON-SUB-A',
      googleUserId: 'guser-A',
    });
    seedSubmission('pseudo-B', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'ADDON-SUB-B',
      googleUserId: 'guser-B',
    });
    vi.spyOn(
      classroomAddonNet,
      'listCourseWorkSubmissionId'
    ).mockImplementation(async (_t, _c, _cw, googleUserId: string) => ({
      ok: true,
      status: 200,
      submissionId: `CW-${googleUserId}`,
      state: 'TURNED_IN',
    }));
    vi.spyOn(
      classroomAddonNet,
      'patchCourseWorkAssignedGrade'
    ).mockImplementation(async (_t, _c, _cw, submissionId: string) =>
      submissionId === 'CW-guser-A'
        ? { ok: false, status: 403 }
        : { ok: true, status: 200 }
    );
    const returnSpy = vi
      .spyOn(classroomAddonNet, 'returnCourseWorkSubmission')
      .mockResolvedValue({ ok: true, status: 200 });

    const res = await callPushFinalBatch({
      data: finalBatchData,
      auth: { uid: 'teacher-123' },
    });

    expect(res.pushed).toBe(1);
    expect(res.skipped).toBe(0);
    expect(res.failed).toBe(1);
    const a = res.results.find((r) => r.pseudonymUid === 'pseudo-A');
    expect(a?.ok).toBe(false);
    expect(a?.status).toBe(403);
    expect(returnSpy).toHaveBeenCalledTimes(1);
  });

  it('refuses a caller who is not the linking teacher (no lookup/patch)', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    const listSpy = vi.spyOn(classroomAddonNet, 'listCourseWorkSubmissionId');

    await expect(
      callPushFinalBatch({ data: finalBatchData, auth: { uid: 'impostor' } })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(listSpy).not.toHaveBeenCalled();
  });

  it('clamps the grade to a supplied maxPoints (defense-in-depth)', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    seedSubmission('pseudo-A', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'ADDON-SUB-A',
      googleUserId: 'guser-A',
    });
    const { patchSpy } = stubFinalGradeSeamsHappy();

    await callPushFinalBatch({
      data: {
        ...batchData,
        maxPoints: 20,
        grades: [{ pseudonymUid: 'pseudo-A', pointsEarned: 999 }],
      },
      auth: { uid: 'teacher-123' },
    });

    expect(patchSpy).toHaveBeenCalledWith(
      'teacher-token',
      'C1',
      'I1',
      'CW-guser-A',
      20
    );
  });

  it('validates input shape (missing ids / token / empty grades) before any work', async () => {
    courseLinkDoc = { teacherUid: 'teacher-123' };
    const listSpy = vi.spyOn(classroomAddonNet, 'listCourseWorkSubmissionId');
    for (const patch of [
      { courseId: '' },
      { itemId: '' },
      { attachmentId: '' },
      { accessToken: '' },
      { grades: [] },
    ]) {
      await expect(
        callPushFinalBatch({
          data: { ...finalBatchData, ...patch },
          auth: { uid: 'teacher-123' },
        })
      ).rejects.toMatchObject({ code: 'invalid-argument' });
    }
    expect(listSpy).not.toHaveBeenCalled();
  });
});

describe('verifyClassroomTeacherV1', () => {
  const callVerify = verifyClassroomTeacherV1 as unknown as (req: {
    auth?: { uid: string; token: Record<string, unknown> };
    data: unknown;
  }) => Promise<{ classIds: string[] }>;
  const auth = { uid: 'teacher-uid', token: { email: 't@x.org' } };
  const data = {
    accessToken: 'teacher-at',
    courseId: 'C1',
    itemId: 'I1',
    itemType: 'courseWork',
    addOnToken: 'addon-tok',
  };
  afterEach(() => {
    vi.restoreAllMocks();
    gradeSyncDocs.clear();
    courseLinkDoc = null;
  });

  it('records the course for a teacher launch and returns its class id', async () => {
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue(
      TEACHER_CTX
    );
    const res = await callVerify({ auth, data });
    expect(res.classIds).toEqual(['classroom:C1']);
    const write = firestoreWrites.find(
      (w) => w.path === 'verified_classes/teacher-uid'
    );
    expect(write?.data.lms).toEqual(['classroom:C1']);
  });

  it("adds the linked ClassLink class only when it is on the caller's list", async () => {
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue(
      TEACHER_CTX
    );
    courseLinkDoc = { classlinkClassId: 'CL-9', teacherUid: 'someone' };
    gradeSyncDocs.set('verified_classes/teacher-uid', {
      ids: ['CL-1'],
      classlinkAt: 1,
    });
    expect((await callVerify({ auth, data })).classIds).toEqual([
      'classroom:C1',
    ]);
    gradeSyncDocs.set('verified_classes/teacher-uid', {
      ids: ['CL-9'],
      classlinkAt: 1,
    });
    expect((await callVerify({ auth, data })).classIds).toEqual([
      'CL-9',
      'classroom:C1',
    ]);
  });

  it('adds a linked class qualified with the teacher district when its raw id is listed', async () => {
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue(
      TEACHER_CTX
    );
    orgIdForDomain = 'lakeview';
    authUser = { email: 't@lakeview.org', emailVerified: true };
    gradeSyncDocs.set('verified_classes/teacher-uid', {
      ids: ['CL-9'],
      classlinkAt: 1,
    });
    try {
      courseLinkDoc = { classlinkClassId: 'lakeview:CL-9', teacherUid: 'x' };
      expect((await callVerify({ auth, data })).classIds).toEqual([
        'lakeview:CL-9',
        'classroom:C1',
      ]);
      courseLinkDoc = { classlinkClassId: 'other:CL-9', teacherUid: 'x' };
      expect((await callVerify({ auth, data })).classIds).toEqual([
        'classroom:C1',
      ]);
    } finally {
      orgIdForDomain = 'orono';
      authUser = null;
    }
  });

  it('keeps the linked class for a teacher ClassLink has not answered for yet', async () => {
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue(
      TEACHER_CTX
    );
    courseLinkDoc = { classlinkClassId: 'CL-9', teacherUid: 'someone' };
    expect((await callVerify({ auth, data })).classIds).toEqual([
      'CL-9',
      'classroom:C1',
    ]);
  });

  it('refuses a student launch and a signed-out caller', async () => {
    vi.spyOn(classroomAddonNet, 'fetchAddOnContext').mockResolvedValue(
      STUDENT_CTX
    );
    await expect(callVerify({ auth, data })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(callVerify({ data })).rejects.toMatchObject({
      code: 'unauthenticated',
    });
  });
});

describe('final-score pushes (AB-389)', () => {
  const finalData = {
    courseId: 'C1',
    itemId: 'I1',
    attachmentId: 'ATT1',
    accessToken: 'teacher-token',
    source: 'final-scores',
    sessionId: 'S1',
    kind: 'quiz',
    grades: [{ pseudonymUid: 'pseudo-A', pointsEarned: 99 }],
    maxPoints: 1000,
  };
  const linkedSession = {
    teacherUid: 'teacher-123',
    classroomAttachments: [
      { courseId: 'C1', itemId: 'I1', attachmentId: 'ATT1', maxPoints: 20 },
    ],
  };

  beforeEach(() => {
    finalPlanMock.mockReset();
    ownedSessionMock.mockReset();
    courseLinkDoc = { teacherUid: 'teacher-123' };
    seedSubmission('pseudo-A', {
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      submissionId: 'SUB-A',
    });
  });

  it('pushes the server plan on the session attachment scale', async () => {
    ownedSessionMock.mockResolvedValue(linkedSession);
    finalPlanMock.mockResolvedValue({
      plan: {
        entries: [{ pseudonymUid: 'pseudo-A', pointsEarned: 15 }],
        missing: [],
        awaiting: 2,
        excluded: 0,
      },
      maxPoints: 20,
      studentUids: ['pseudo-A'],
    });
    const patchSpy = vi
      .spyOn(classroomAddonNet, 'patchStudentSubmissionGrade')
      .mockResolvedValue({ ok: true, status: 200 });

    const res = (await callPushBatch({
      data: finalData,
      auth: { uid: 'teacher-123' },
    })) as Awaited<ReturnType<typeof callPushBatch>> & { awaiting?: number };

    expect(ownedSessionMock).toHaveBeenCalledWith(
      expect.anything(),
      'quiz',
      'S1',
      'teacher-123'
    );
    expect(finalPlanMock.mock.calls[0][1]).toMatchObject({
      kind: 'quiz',
      sessionId: 'S1',
      ownerUid: 'teacher-123',
      maxPoints: 20,
    });
    expect(patchSpy).toHaveBeenCalledWith(
      'teacher-token',
      'C1',
      'I1',
      'ATT1',
      'SUB-A',
      15
    );
    expect(res).toMatchObject({ pushed: 1, awaiting: 2 });
  });

  it("refuses a session the caller doesn't own", async () => {
    ownedSessionMock.mockResolvedValue(null);
    const patchSpy = vi.spyOn(classroomAddonNet, 'patchStudentSubmissionGrade');
    await expect(
      callPushBatch({ data: finalData, auth: { uid: 'teacher-123' } })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(finalPlanMock).not.toHaveBeenCalled();
    expect(patchSpy).not.toHaveBeenCalled();
  });

  it('refuses an attachment the session is not linked to', async () => {
    ownedSessionMock.mockResolvedValue({
      ...linkedSession,
      classroomAttachments: [
        { courseId: 'C1', itemId: 'I1', attachmentId: 'OTHER', maxPoints: 20 },
      ],
    });
    await expect(
      callPushBatch({ data: finalData, auth: { uid: 'teacher-123' } })
    ).rejects.toMatchObject({ code: 'failed-precondition' });
    expect(finalPlanMock).not.toHaveBeenCalled();
  });

  it('sends final grades on the Publish path with the session scale', async () => {
    ownedSessionMock.mockResolvedValue(linkedSession);
    finalPlanMock.mockResolvedValue({
      plan: { entries: [], missing: [], awaiting: 1, excluded: 0 },
      maxPoints: 20,
      studentUids: [],
    });
    const res = (await callPushFinalBatch({
      data: { ...finalData, maxPoints: undefined },
      auth: { uid: 'teacher-123' },
    })) as { pushed: number; results: unknown[]; awaiting?: number };
    expect(res).toMatchObject({ pushed: 0, results: [], awaiting: 1 });
  });
});

describe('classroomAddonNet.fetchClassStudents pagination', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('follows OneRoster offsets so students past the first page are returned', async () => {
    const mk = (from: number, n: number) =>
      Array.from({ length: n }, (_, i) => ({ sourcedId: `s${from + i}` }));
    const get = vi
      .spyOn(axios, 'get')
      .mockResolvedValueOnce({ data: { users: mk(0, 200) } })
      .mockResolvedValueOnce({ data: { users: mk(200, 30) } });
    const students = await classroomAddonNet.fetchClassStudents(
      'https://t.example',
      'id',
      'secret',
      'c1'
    );
    expect(students).toHaveLength(230);
    expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls[1][1]?.params).toEqual({
      limit: '200',
      offset: '200',
    });
  });

  it('stops paging once the time budget is spent', async () => {
    const page = Array.from({ length: 200 }, (_, i) => ({
      sourcedId: `s${i}`,
    }));
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const get = vi.spyOn(axios, 'get').mockImplementation(async () => {
      now += 13_000;
      return { data: { users: page } };
    });
    const students = await classroomAddonNet.fetchClassStudents(
      'https://t.example',
      'id',
      'secret',
      'c1'
    );
    expect(get).toHaveBeenCalledTimes(2);
    expect(students).toHaveLength(400);
  });

  it('keeps earlier pages when a later page fails', async () => {
    const page = Array.from({ length: 200 }, (_, i) => ({
      sourcedId: `s${i}`,
    }));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(axios, 'get')
      .mockResolvedValueOnce({ data: { users: page } })
      .mockRejectedValueOnce(new Error('timeout'));
    const students = await classroomAddonNet.fetchClassStudents(
      'https://t.example',
      'id',
      'secret',
      'c1'
    );
    expect(students).toHaveLength(200);
  });

  it('still throws when the first page fails', async () => {
    vi.spyOn(axios, 'get').mockRejectedValueOnce(new Error('down'));
    await expect(
      classroomAddonNet.fetchClassStudents(
        'https://t.example',
        'id',
        'secret',
        'c1'
      )
    ).rejects.toThrow('down');
  });

  it('stops at the page cap when the server ignores offset', async () => {
    const page = Array.from({ length: 200 }, (_, i) => ({
      sourcedId: `s${i}`,
    }));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const get = vi
      .spyOn(axios, 'get')
      .mockResolvedValue({ data: { users: page } });
    await classroomAddonNet.fetchClassStudents(
      'https://t.example',
      'id',
      'secret',
      'c1'
    );
    expect(get).toHaveBeenCalledTimes(10);
  });
});

describe('Google token audience and owner checks', () => {
  const linkAs = (token: Record<string, unknown>) =>
    (
      linkClassroomCourse as unknown as (req: {
        data: unknown;
        auth: { uid: string; token: Record<string, unknown> };
      }) => Promise<unknown>
    )({ data: linkData, auth: { uid: 'teacher-1', token } });

  function studentLaunch() {
    const ctx = vi
      .spyOn(classroomAddonNet, 'fetchAddOnContext')
      .mockResolvedValue(STUDENT_CTX);
    vi.spyOn(classroomAddonNet, 'fetchUserInfo').mockResolvedValue(
      VALID_STUDENT_INFO
    );
    return ctx;
  }

  it('refuses a student token issued to another OAuth client', async () => {
    const ctx = studentLaunch();
    vi.spyOn(classroomAddonNet, 'fetchTokenInfo').mockResolvedValue({
      ok: true,
      status: 200,
      info: {
        aud: 'other-addon-client',
        azp: 'other-addon-client',
        expires_in: 3000,
      },
    });
    await expect(callLogin({ data: baseData })).rejects.toMatchObject({
      code: 'unauthenticated',
    });
    expect(ctx).not.toHaveBeenCalled();
    expect(lastCustomTokenArgs).toBeNull();
  });

  it('refuses a token with no audience', async () => {
    studentLaunch();
    vi.spyOn(classroomAddonNet, 'fetchTokenInfo').mockResolvedValue({
      ok: true,
      status: 200,
      info: { expires_in: 3000 },
    });
    await expect(callLogin({ data: baseData })).rejects.toMatchObject({
      code: 'unauthenticated',
    });
    expect(lastCustomTokenArgs).toBeNull();
  });

  it('refuses a token whose azp is another client', async () => {
    studentLaunch();
    vi.spyOn(classroomAddonNet, 'fetchTokenInfo').mockResolvedValue({
      ok: true,
      status: 200,
      info: { aud: 'test-hmac-secret', azp: 'other', expires_in: 3000 },
    });
    await expect(callLogin({ data: baseData })).rejects.toMatchObject({
      code: 'unauthenticated',
    });
  });

  it('fails closed when Google cannot be asked', async () => {
    studentLaunch();
    vi.spyOn(classroomAddonNet, 'fetchTokenInfo').mockResolvedValue({
      ok: false,
      status: 0,
      info: null,
    });
    await expect(callLogin({ data: baseData })).rejects.toMatchObject({
      code: 'unavailable',
    });
    expect(lastCustomTokenArgs).toBeNull();
  });

  it('refuses a token Google rejects', async () => {
    studentLaunch();
    vi.spyOn(classroomAddonNet, 'fetchTokenInfo').mockResolvedValue({
      ok: false,
      status: 400,
      info: null,
    });
    await expect(callLogin({ data: baseData })).rejects.toMatchObject({
      code: 'unauthenticated',
    });
  });

  it('refuses a foreign teacher token on course link before any write', async () => {
    const verify = vi
      .spyOn(classroomAddonNet, 'verifyTeacherOfCourse')
      .mockResolvedValue({ ok: true, status: 200, isTeacher: true });
    vi.spyOn(classroomAddonNet, 'fetchTokenInfo').mockResolvedValue({
      ok: true,
      status: 200,
      info: { aud: 'other-app', expires_in: 3000 },
    });
    await expect(
      callLink({ data: linkData, auth: { uid: 'anon-1' } })
    ).rejects.toMatchObject({ code: 'unauthenticated' });
    expect(verify).not.toHaveBeenCalled();
    expect(findLinkWrite()).toBeUndefined();
  });

  it("refuses a teacher token for another Google account than the caller's", async () => {
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: true,
      status: 200,
      isTeacher: true,
    });
    vi.spyOn(classroomAddonNet, 'fetchTokenInfo').mockResolvedValue({
      ok: true,
      status: 200,
      info: { ...OWN_TOKEN.info, sub: 'google-other' },
    });
    await expect(
      linkAs({ firebase: { identities: { 'google.com': ['google-me'] } } })
    ).rejects.toMatchObject({ code: 'failed-precondition' });
    expect(findLinkWrite()).toBeUndefined();
  });

  it('falls back to email when the caller has no Google identity', async () => {
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: true,
      status: 200,
      isTeacher: true,
    });
    vi.spyOn(classroomAddonNet, 'fetchTokenInfo').mockResolvedValue({
      ok: true,
      status: 200,
      info: { ...OWN_TOKEN.info, email: 'Other@orono.k12.mn.us' },
    });
    await expect(linkAs({ email: 'me@orono.k12.mn.us' })).rejects.toMatchObject(
      { code: 'failed-precondition' }
    );
  });

  it("links with the caller's own token", async () => {
    vi.spyOn(classroomAddonNet, 'verifyTeacherOfCourse').mockResolvedValue({
      ok: true,
      status: 200,
      isTeacher: true,
    });
    vi.spyOn(classroomAddonNet, 'fetchTokenInfo').mockResolvedValue({
      ok: true,
      status: 200,
      info: {
        ...OWN_TOKEN.info,
        sub: 'google-me',
        email: 'ME@orono.k12.mn.us',
      },
    });
    await expect(
      linkAs({
        email: 'me@orono.k12.mn.us',
        firebase: { identities: { 'google.com': ['google-me'] } },
      })
    ).resolves.toMatchObject({ ok: true });
  });
});
