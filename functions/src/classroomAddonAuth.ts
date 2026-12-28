import { studentFirstName } from './studentFirstName';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import * as admin from './firebaseAdmin';
import { hmacSha256Hex } from './cryptoHelpers';
import axios from 'axios';
import {
  ALLOWED_ORIGINS,
  ONEROSTER_BASE,
  computeStudentUid,
  getOAuthHeaders,
  normalizeEmailDomain,
  resolveOrgIdForDomain,
  type ClassLinkStudent,
  DEFAULT_CLASSLINK_ORG_ID,
} from './classlinkShared';
import { hasNothingScored } from './quizSectionsChosen';
import { assertViewAsAllowed } from './viewAsGuard';
import { GOOGLE_OAUTH_CLIENT_ID } from './secrets';
import {
  MISSING_LIST_ALLOWS,
  addVerifiedLmsClasses,
  loadVerifiedClassIds,
  missingFromVerified,
  unverifiedClassIds,
} from './verifiedClassList';
import { safeErr } from './safeLog';
import { rawClassIdForUid } from './issuerClassId';
import { expandTokenClassIds } from './studentTokenClassIds';
import {
  finalScorePushPlan,
  parsePushKind,
  parseScopeUids,
  readOwnedPushSession,
  wantsFinalScores,
} from './gradebook/finalScorePush';

const STUDENT_PSEUDONYM_HMAC_SECRET = defineSecret(
  'STUDENT_PSEUDONYM_HMAC_SECRET'
);
const CLASSLINK_CLIENT_ID = defineSecret('CLASSLINK_CLIENT_ID');
const CLASSLINK_CLIENT_SECRET = defineSecret('CLASSLINK_CLIENT_SECRET');
const CLASSLINK_TENANT_URL = defineSecret('CLASSLINK_TENANT_URL');

const CLASSROOM_API = 'https://classroom.googleapis.com/v1';
const USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';
const API_TIMEOUT_MS = 10000;

const GRADE_SYNC_COLLECTION = 'classroom_grade_links';

const DEFAULT_MAX_POINTS = 100;

const CLASSROOM_CAPABILITY_PREVIEW_VERSION = 'V1_20240930_PREVIEW';

const MAX_TEACHER_VERIFY_PAGES = 25;

type ItemType = 'courseWork' | 'courseWorkMaterials' | 'announcements';

interface AddOnContext {
  courseId?: string;
  itemId?: string;
  supportsStudentWork?: boolean;
  studentContext?: { submissionId?: string };
  teacherContext?: Record<string, unknown>;
}

interface GoogleUserInfo {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  hd?: string;
  name?: string;
  given_name?: string;
}

interface CourseLink {
  classlinkClassId?: string;
  classlinkOrgId?: string;
  teacherUid?: string;
}

interface ClassroomAddonLoginData {
  accessToken?: unknown;
  courseId?: unknown;
  itemId?: unknown;
  itemType?: unknown;
  attachmentId?: unknown;
}

type RunnerKind = 'quiz' | 'va';

interface CreateAttachmentData {
  accessToken?: unknown;
  courseId?: unknown;
  itemId?: unknown;
  itemType?: unknown;
  addOnToken?: unknown;
  origin?: unknown;
  kind?: unknown;
  quizCode?: unknown;
  sessionId?: unknown;
  title?: unknown;
  maxPoints?: unknown;
}

interface LinkClassroomCourseData {
  accessToken?: unknown;
  courseId?: unknown;
  classlinkClassId?: unknown;
  classlinkOrgId?: unknown;
  rosterId?: unknown;
}

interface UnlinkClassroomCourseData {
  accessToken?: unknown;
  courseId?: unknown;
}

interface AddOnAttachmentBody {
  title: string;
  teacherViewUri: { uri: string };
  studentViewUri: { uri: string };
  studentWorkReviewUri?: { uri: string };
  maxPoints?: number;
}

interface ClassroomDate {
  year: number;
  month: number;
  day: number;
}

interface ClassroomTimeOfDay {
  hours: number;
  minutes: number;
}

interface CourseWorkLinkMaterial {
  link: { url: string; title?: string };
}

interface CourseWorkBody {
  title: string;
  description?: string;
  workType: 'ASSIGNMENT';
  state: 'PUBLISHED';
  maxPoints?: number;
  dueDate?: ClassroomDate;
  dueTime?: ClassroomTimeOfDay;
  materials?: CourseWorkLinkMaterial[];
  assigneeMode?: 'ALL_STUDENTS';
}

interface AssignToClassroomData {
  accessToken?: unknown;
  courseId?: unknown;
  origin?: unknown;
  kind?: unknown;
  quizCode?: unknown;
  sessionId?: unknown;
  title?: unknown;
  description?: unknown;
  maxPoints?: unknown;
  dueAt?: unknown;
  dueHasTime?: unknown;
}

function bearer(accessToken: string): Record<string, string> {
  return { Authorization: `Bearer ${accessToken}` };
}

export interface GoogleTokenInfo {
  aud?: unknown;
  azp?: unknown;
  sub?: unknown;
  email?: unknown;
  expires_in?: unknown;
}

const TOKENINFO_URL = 'https://oauth2.googleapis.com/tokeninfo';

export function dueAtToClassroomDue(
  dueAtMs: number | null | undefined,
  dueHasTime?: boolean
): { dueDate: ClassroomDate; dueTime: ClassroomTimeOfDay } | null {
  if (
    typeof dueAtMs !== 'number' ||
    !Number.isFinite(dueAtMs) ||
    dueAtMs <= 0
  ) {
    return null;
  }
  const d = new Date(dueAtMs);
  if (Number.isNaN(d.getTime())) return null;
  const dueDate = {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
  if (!dueHasTime) {
    return { dueDate, dueTime: { hours: 23, minutes: 59 } };
  }
  return {
    dueDate,
    dueTime: { hours: d.getUTCHours(), minutes: d.getUTCMinutes() },
  };
}

function buildRunnerContentQuery(
  kind: RunnerKind,
  quizCode: string,
  sessionId: string
): string {
  if (kind === 'va') {
    if (!sessionId || !/^[A-Za-z0-9_-]{1,128}$/.test(sessionId)) {
      throw new HttpsError(
        'invalid-argument',
        'sessionId is required and malformed for a video-activity attachment.'
      );
    }
    return `kind=va&sessionId=${encodeURIComponent(sessionId)}`;
  }
  if (!quizCode || !/^[A-Za-z0-9]{1,16}$/.test(quizCode)) {
    throw new HttpsError(
      'invalid-argument',
      'quizCode is missing or malformed.'
    );
  }
  return `code=${encodeURIComponent(quizCode)}&kind=quiz`;
}

function isItemType(v: unknown): v is ItemType {
  return (
    v === 'courseWork' || v === 'courseWorkMaterials' || v === 'announcements'
  );
}

function isAllowedOrigin(origin: string): boolean {
  return ALLOWED_ORIGINS.some((o) =>
    typeof o === 'string' ? o === origin : o.test(origin)
  );
}

const ONEROSTER_PAGE_LIMIT = 200;
const ONEROSTER_MAX_PAGES = 10;
const ONEROSTER_TOTAL_BUDGET_MS = 15000;

export const classroomAddonNet = {
  async fetchTokenInfo(
    accessToken: string
  ): Promise<{ ok: boolean; status: number; info: GoogleTokenInfo | null }> {
    try {
      const res = await fetch(TOKENINFO_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ access_token: accessToken }).toString(),
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
      if (!res.ok) return { ok: false, status: res.status, info: null };
      return {
        ok: true,
        status: res.status,
        info: (await res.json()) as GoogleTokenInfo,
      };
    } catch (err) {
      console.warn('[classroomAddon] tokeninfo fetch failed:', safeErr(err));
      return { ok: false, status: 0, info: null };
    }
  },

  async fetchAddOnContext(
    accessToken: string,
    courseId: string,
    itemType: ItemType,
    itemId: string,
    addOnToken?: string,
    attachmentId?: string
  ): Promise<{
    ok: boolean;
    status: number;
    context: AddOnContext | null;
  }> {
    const base =
      `${CLASSROOM_API}/courses/${encodeURIComponent(courseId)}` +
      `/${itemType}/${encodeURIComponent(itemId)}/addOnContext`;
    const qs = new URLSearchParams();
    if (addOnToken) qs.set('addOnToken', addOnToken);
    if (attachmentId) qs.set('attachmentId', attachmentId);
    const query = qs.toString();
    const url = query ? `${base}?${query}` : base;
    try {
      const res = await fetch(url, {
        headers: bearer(accessToken),
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
      if (!res.ok) {
        console.warn(
          `[classroomAddon] getAddOnContext ${res.status} ${itemType}/${itemId} ` +
            `(addOnToken=${addOnToken ? 'present' : 'absent'}, attachmentId=${
              attachmentId ? 'present' : 'absent'
            })`
        );
        return { ok: false, status: res.status, context: null };
      }
      return {
        ok: true,
        status: res.status,
        context: (await res.json()) as AddOnContext,
      };
    } catch (err) {
      console.warn(
        '[classroomAddon] getAddOnContext fetch failed (network/timeout):',
        safeErr(err)
      );
      return { ok: false, status: 0, context: null };
    }
  },

  async fetchUserInfo(accessToken: string): Promise<GoogleUserInfo | null> {
    try {
      const res = await fetch(USERINFO_URL, {
        headers: bearer(accessToken),
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
      if (!res.ok) return null;
      return (await res.json()) as GoogleUserInfo;
    } catch (err) {
      console.warn(
        '[classroomAddonLoginV1] userinfo fetch failed:',
        safeErr(err)
      );
      return null;
    }
  },

  async verifyTeacherOfCourse(
    accessToken: string,
    courseId: string
  ): Promise<{ ok: boolean; status: number; isTeacher: boolean }> {
    let pageToken: string | undefined;
    let pages = 0;
    try {
      do {
        const qs = new URLSearchParams({ teacherId: 'me', pageSize: '100' });
        qs.append('courseStates', 'ACTIVE');
        qs.append('courseStates', 'ARCHIVED');
        qs.append('courseStates', 'PROVISIONED');
        if (pageToken) qs.set('pageToken', pageToken);
        const res = await fetch(`${CLASSROOM_API}/courses?${qs.toString()}`, {
          headers: bearer(accessToken),
          signal: AbortSignal.timeout(API_TIMEOUT_MS),
        });
        if (!res.ok) {
          console.warn(`[classroomAddon] verifyTeacherOfCourse ${res.status}`);
          return { ok: false, status: res.status, isTeacher: false };
        }
        const data = (await res.json()) as {
          courses?: Array<{ id?: string }>;
          nextPageToken?: string;
        };
        if ((data.courses ?? []).some((c) => c.id === courseId)) {
          return { ok: true, status: 200, isTeacher: true };
        }
        pageToken = data.nextPageToken;
        pages += 1;
      } while (pageToken && pages < MAX_TEACHER_VERIFY_PAGES);
      return { ok: true, status: 200, isTeacher: false };
    } catch (err) {
      console.warn(
        '[classroomAddon] verifyTeacherOfCourse fetch failed (network/timeout):',
        safeErr(err)
      );
      return { ok: false, status: 0, isTeacher: false };
    }
  },

  async fetchClassStudents(
    tenantUrl: string,
    clientId: string,
    clientSecret: string,
    classId: string
  ): Promise<ClassLinkStudent[]> {
    const cleanTenant = tenantUrl.replace(/\/$/, '');
    const url = `${cleanTenant}${ONEROSTER_BASE}/classes/${encodeURIComponent(
      classId
    )}/students`;
    const out: ClassLinkStudent[] = [];
    const deadline = Date.now() + ONEROSTER_TOTAL_BUDGET_MS;
    for (let page = 0; page < ONEROSTER_MAX_PAGES; page += 1) {
      const remaining = deadline - Date.now();
      if (page > 0 && remaining <= 0) {
        console.warn(
          '[classroomAddon] fetchClassStudents hit the time budget; roster may be partial.'
        );
        break;
      }
      const params = {
        limit: String(ONEROSTER_PAGE_LIMIT),
        offset: String(page * ONEROSTER_PAGE_LIMIT),
      };
      const headers = getOAuthHeaders(
        url,
        params,
        'GET',
        clientId,
        clientSecret
      );
      let batch: ClassLinkStudent[];
      try {
        const res = await axios.get<{ users?: ClassLinkStudent[] }>(url, {
          params,
          headers,
          timeout:
            page === 0 ? API_TIMEOUT_MS : Math.min(API_TIMEOUT_MS, remaining),
        });
        batch = res.data.users ?? [];
      } catch (err) {
        if (page === 0) throw err;
        console.warn(
          '[classroomAddon] fetchClassStudents later page failed; roster may be partial:',
          safeErr(err)
        );
        break;
      }
      out.push(...batch);
      if (batch.length < ONEROSTER_PAGE_LIMIT) break;
      if (page === ONEROSTER_MAX_PAGES - 1) {
        console.warn(
          '[classroomAddon] fetchClassStudents hit the page cap; roster may be partial.'
        );
      }
    }
    return out;
  },

  async createAttachment(
    accessToken: string,
    courseId: string,
    itemType: ItemType,
    itemId: string,
    addOnToken: string | null,
    body: AddOnAttachmentBody
  ): Promise<{ ok: boolean; status: number; id: string | null }> {
    const tokenQuery = addOnToken
      ? `?addOnToken=${encodeURIComponent(addOnToken)}`
      : '';
    const url =
      `${CLASSROOM_API}/courses/${encodeURIComponent(courseId)}` +
      `/${itemType}/${encodeURIComponent(itemId)}/addOnAttachments` +
      tokenQuery;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { ...bearer(accessToken), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
      if (!res.ok) return { ok: false, status: res.status, id: null };
      const json = (await res.json()) as { id?: string };
      return { ok: true, status: res.status, id: json.id ?? null };
    } catch (err) {
      console.warn(
        '[createClassroomAttachment] addOnAttachments create failed:',
        safeErr(err)
      );
      return { ok: false, status: 0, id: null };
    }
  },

  async checkUserCapability(
    accessToken: string,
    capability: string
  ): Promise<{ ok: boolean; status: number; allowed: boolean | null }> {
    const url =
      `${CLASSROOM_API}/userProfiles/me:checkUserCapability` +
      `?capability=${encodeURIComponent(capability)}` +
      `&previewVersion=${encodeURIComponent(CLASSROOM_CAPABILITY_PREVIEW_VERSION)}`;
    try {
      const res = await fetch(url, {
        headers: bearer(accessToken),
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
      if (!res.ok) {
        console.warn(`[assignToClassroom] checkUserCapability ${res.status}`);
        return { ok: false, status: res.status, allowed: null };
      }
      const json = (await res.json()) as { allowed?: boolean };
      return {
        ok: true,
        status: res.status,
        allowed: typeof json.allowed === 'boolean' ? json.allowed : null,
      };
    } catch (err) {
      console.warn(
        '[assignToClassroom] checkUserCapability fetch failed (network/timeout):',
        safeErr(err)
      );
      return { ok: false, status: 0, allowed: null };
    }
  },

  async createCourseWork(
    accessToken: string,
    courseId: string,
    body: CourseWorkBody
  ): Promise<{ ok: boolean; status: number; id: string | null }> {
    const url = `${CLASSROOM_API}/courses/${encodeURIComponent(
      courseId
    )}/courseWork`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { ...bearer(accessToken), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
      if (!res.ok) {
        console.warn(`[assignToClassroom] courseWork.create ${res.status}`);
        return { ok: false, status: res.status, id: null };
      }
      const json = (await res.json()) as { id?: string };
      return { ok: true, status: res.status, id: json.id ?? null };
    } catch (err) {
      console.warn(
        '[assignToClassroom] courseWork.create failed:',
        safeErr(err)
      );
      return { ok: false, status: 0, id: null };
    }
  },

  async deleteCourseWork(
    accessToken: string,
    courseId: string,
    courseWorkId: string
  ): Promise<{ ok: boolean; status: number }> {
    const url =
      `${CLASSROOM_API}/courses/${encodeURIComponent(courseId)}` +
      `/courseWork/${encodeURIComponent(courseWorkId)}`;
    try {
      const res = await fetch(url, {
        method: 'DELETE',
        headers: bearer(accessToken),
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
      if (!res.ok) {
        console.warn(`[assignToClassroom] courseWork.delete ${res.status}`);
      }
      return { ok: res.ok, status: res.status };
    } catch (err) {
      console.warn(
        '[assignToClassroom] courseWork.delete failed:',
        safeErr(err)
      );
      return { ok: false, status: 0 };
    }
  },

  async patchStudentSubmissionGrade(
    accessToken: string,
    courseId: string,
    itemId: string,
    attachmentId: string,
    submissionId: string,
    pointsEarned: number
  ): Promise<{ ok: boolean; status: number }> {
    const url =
      `${CLASSROOM_API}/courses/${encodeURIComponent(courseId)}` +
      `/courseWork/${encodeURIComponent(itemId)}` +
      `/addOnAttachments/${encodeURIComponent(attachmentId)}` +
      `/studentSubmissions/${encodeURIComponent(submissionId)}` +
      `?updateMask=pointsEarned`;
    try {
      const res = await fetch(url, {
        method: 'PATCH',
        headers: { ...bearer(accessToken), 'Content-Type': 'application/json' },
        body: JSON.stringify({ pointsEarned }),
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
      if (!res.ok) {
        console.warn(
          `[pushClassroomGrade] studentSubmissions.patch ${res.status} ` +
            `${courseId}/${itemId}/${attachmentId}/${submissionId}`
        );
        return { ok: false, status: res.status };
      }
      return { ok: true, status: res.status };
    } catch (err) {
      console.warn(
        '[pushClassroomGrade] studentSubmissions.patch failed:',
        safeErr(err)
      );
      return { ok: false, status: 0 };
    }
  },

  async listCourseWorkSubmissionId(
    accessToken: string,
    courseId: string,
    courseWorkId: string,
    googleUserId: string
  ): Promise<{
    ok: boolean;
    status: number;
    submissionId: string | null;
    state: string | null;
  }> {
    const url =
      `${CLASSROOM_API}/courses/${encodeURIComponent(courseId)}` +
      `/courseWork/${encodeURIComponent(courseWorkId)}/studentSubmissions` +
      `?userId=${encodeURIComponent(googleUserId)}`;
    try {
      const res = await fetch(url, {
        headers: bearer(accessToken),
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
      if (!res.ok) {
        console.warn(
          `[pushClassroomFinalGrade] studentSubmissions.list ${res.status} ` +
            `${courseId}/${courseWorkId}`
        );
        return {
          ok: false,
          status: res.status,
          submissionId: null,
          state: null,
        };
      }
      const json = (await res.json()) as {
        studentSubmissions?: Array<{ id?: string; state?: string }>;
      };
      const sub = (json.studentSubmissions ?? [])[0];
      return {
        ok: true,
        status: res.status,
        submissionId: typeof sub?.id === 'string' ? sub.id : null,
        state: typeof sub?.state === 'string' ? sub.state : null,
      };
    } catch (err) {
      console.warn(
        '[pushClassroomFinalGrade] studentSubmissions.list failed:',
        safeErr(err)
      );
      return { ok: false, status: 0, submissionId: null, state: null };
    }
  },

  async patchCourseWorkAssignedGrade(
    accessToken: string,
    courseId: string,
    courseWorkId: string,
    submissionId: string,
    grade: number
  ): Promise<{ ok: boolean; status: number }> {
    const url =
      `${CLASSROOM_API}/courses/${encodeURIComponent(courseId)}` +
      `/courseWork/${encodeURIComponent(courseWorkId)}` +
      `/studentSubmissions/${encodeURIComponent(submissionId)}` +
      `?updateMask=draftGrade,assignedGrade`;
    try {
      const res = await fetch(url, {
        method: 'PATCH',
        headers: { ...bearer(accessToken), 'Content-Type': 'application/json' },
        body: JSON.stringify({ draftGrade: grade, assignedGrade: grade }),
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
      if (!res.ok) {
        console.warn(
          `[pushClassroomFinalGrade] studentSubmissions.patch ${res.status} ` +
            `${courseId}/${courseWorkId}/${submissionId}`
        );
        return { ok: false, status: res.status };
      }
      return { ok: true, status: res.status };
    } catch (err) {
      console.warn(
        '[pushClassroomFinalGrade] studentSubmissions.patch failed:',
        safeErr(err)
      );
      return { ok: false, status: 0 };
    }
  },

  async returnCourseWorkSubmission(
    accessToken: string,
    courseId: string,
    courseWorkId: string,
    submissionId: string
  ): Promise<{ ok: boolean; status: number }> {
    const url =
      `${CLASSROOM_API}/courses/${encodeURIComponent(courseId)}` +
      `/courseWork/${encodeURIComponent(courseWorkId)}` +
      `/studentSubmissions/${encodeURIComponent(submissionId)}:return`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { ...bearer(accessToken), 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
      if (!res.ok) {
        console.warn(
          `[pushClassroomFinalGrade] studentSubmissions.return ${res.status} ` +
            `${courseId}/${courseWorkId}/${submissionId}`
        );
        return { ok: false, status: res.status };
      }
      return { ok: true, status: res.status };
    } catch (err) {
      console.warn(
        '[pushClassroomFinalGrade] studentSubmissions.return failed:',
        safeErr(err)
      );
      return { ok: false, status: 0 };
    }
  },
};

interface GoogleTokenCaller {
  token?: {
    email?: unknown;
    firebase?: { identities?: Record<string, unknown> };
  };
}

export async function assertOwnGoogleToken(
  accessToken: string,
  caller: GoogleTokenCaller | null | undefined,
  label: string
): Promise<void> {
  const clientId = GOOGLE_OAUTH_CLIENT_ID.value();
  if (!clientId) {
    console.error(`[${label}] Missing GOOGLE_OAUTH_CLIENT_ID.`);
    throw new HttpsError('internal', 'Server configuration missing.');
  }
  const res = await classroomAddonNet.fetchTokenInfo(accessToken);
  if (!res.ok || !res.info) {
    if (res.status === 0 || res.status >= 500) {
      throw new HttpsError('unavailable', "Couldn't reach Google. Try again.");
    }
    throw new HttpsError(
      'unauthenticated',
      "Couldn't confirm your Google sign-in. Sign in again."
    );
  }
  const info = res.info;
  if (
    info.aud !== clientId ||
    (info.azp !== undefined && info.azp !== clientId) ||
    !(Number(info.expires_in) > 0)
  ) {
    console.warn(`[${label}] Refused a Google token from another client.`);
    throw new HttpsError(
      'unauthenticated',
      "Couldn't confirm your Google sign-in. Sign in again."
    );
  }
  const claims = caller?.token;
  if (!claims) return;
  const googleIds = claims.firebase?.identities?.['google.com'];
  const callerSub =
    Array.isArray(googleIds) && typeof googleIds[0] === 'string'
      ? googleIds[0]
      : '';
  const tokenSub = typeof info.sub === 'string' ? info.sub : '';
  const callerEmail =
    typeof claims.email === 'string' ? claims.email.toLowerCase() : '';
  const tokenEmail =
    typeof info.email === 'string' ? info.email.toLowerCase() : '';
  const mismatch =
    callerSub && tokenSub
      ? callerSub !== tokenSub
      : !!callerEmail && !!tokenEmail && callerEmail !== tokenEmail;
  if (mismatch) {
    throw new HttpsError(
      'failed-precondition',
      'Sign in to Google with your SpartBoard account.'
    );
  }
}

export const classroomAddonLoginV1 = onCall(
  {
    memory: '256MiB',
    secrets: [
      GOOGLE_OAUTH_CLIENT_ID,
      STUDENT_PSEUDONYM_HMAC_SECRET,
      CLASSLINK_CLIENT_ID,
      CLASSLINK_CLIENT_SECRET,
      CLASSLINK_TENANT_URL,
    ],
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
  },
  async (request) => {
    await assertViewAsAllowed(request);
    const data = (request.data ?? {}) as ClassroomAddonLoginData;
    const accessToken =
      typeof data.accessToken === 'string' ? data.accessToken : '';
    const courseId = typeof data.courseId === 'string' ? data.courseId : '';
    const itemId = typeof data.itemId === 'string' ? data.itemId : '';
    const itemType: ItemType = isItemType(data.itemType)
      ? data.itemType
      : 'courseWork';
    const attachmentId =
      typeof data.attachmentId === 'string' ? data.attachmentId : '';

    if (!accessToken) {
      throw new HttpsError('invalid-argument', 'accessToken is required.');
    }
    if (!courseId || !itemId) {
      throw new HttpsError(
        'invalid-argument',
        'courseId and itemId are required.'
      );
    }

    const hmacSecret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
    if (!hmacSecret) {
      console.error('[classroomAddonLoginV1] Missing HMAC secret.');
      throw new HttpsError('internal', 'Server configuration missing.');
    }

    await assertOwnGoogleToken(accessToken, null, 'classroomAddonLoginV1');
    const ctxResult = await classroomAddonNet.fetchAddOnContext(
      accessToken,
      courseId,
      itemType,
      itemId,
      undefined,
      attachmentId || undefined
    );
    if (!ctxResult.ok || !ctxResult.context) {
      throw new HttpsError(
        'unauthenticated',
        `Could not validate the Classroom launch (getAddOnContext → ${ctxResult.status}).`
      );
    }
    const ctx = ctxResult.context;
    const isTeacher = !!ctx.teacherContext;
    const isStudent = !!ctx.studentContext;
    const submissionId = ctx.studentContext?.submissionId ?? '';

    if (!isStudent) {
      return {
        role: isTeacher ? ('teacher' as const) : ('unknown' as const),
        studentRole: false,
      };
    }
    if (!submissionId) {
      throw new HttpsError(
        'failed-precondition',
        'No submissionId in the student launch context.'
      );
    }

    const info = await classroomAddonNet.fetchUserInfo(accessToken);
    if (!info || !info.sub || !info.email || info.email_verified === false) {
      throw new HttpsError(
        'unauthenticated',
        'Could not verify the Google identity.'
      );
    }
    const domain = info.hd
      ? '@' + info.hd.toLowerCase()
      : normalizeEmailDomain(info.email);
    if (!domain) {
      throw new HttpsError('unauthenticated', 'Malformed email.');
    }
    const db = admin.firestore();
    const orgId = await resolveOrgIdForDomain(db, domain);
    if (!orgId) {
      console.warn('[classroomAddonLoginV1] rejected_domain');
      throw new HttpsError(
        'permission-denied',
        'This SpartBoard is only available to schools that have signed up.'
      );
    }

    let uid: string | null = null;
    let classIds: string[] = [`classroom:${courseId}`];
    let displayName: string | null = null;
    let linkTeacherUid: string | null = null;
    try {
      const linkSnap = await db.doc(`classroom_course_links/${courseId}`).get();
      const link = linkSnap.exists ? (linkSnap.data() as CourseLink) : null;
      if (typeof link?.teacherUid === 'string' && link.teacherUid) {
        linkTeacherUid = link.teacherUid;
      }
      const tenantUrl = CLASSLINK_TENANT_URL.value();
      const clClientId = CLASSLINK_CLIENT_ID.value();
      const clClientSecret = CLASSLINK_CLIENT_SECRET.value();
      if (link?.classlinkClassId && tenantUrl && clClientId && clClientSecret) {
        const students = await classroomAddonNet.fetchClassStudents(
          tenantUrl,
          clClientId,
          clClientSecret,
          link.classlinkClassId
        );
        const emailLower = info.email.toLowerCase();
        const match = students.find(
          (s) => (s.email ?? '').toLowerCase() === emailLower
        );
        if (match?.sourcedId) {
          uid = computeStudentUid(
            match.sourcedId,
            hmacSecret,
            DEFAULT_CLASSLINK_ORG_ID
          );
          classIds = [link.classlinkClassId, `classroom:${courseId}`];
          const rosterName = [match.givenName, match.familyName]
            .filter((p): p is string => typeof p === 'string' && p.length > 0)
            .join(' ')
            .trim();
          if (rosterName) displayName = rosterName;
        } else {
          console.warn(
            '[classroomAddonLoginV1] linked course but student email not in ' +
              'OneRoster roster; falling back to nameless pseudonym.'
          );
        }
      }
    } catch (err) {
      console.warn(
        '[classroomAddonLoginV1] ClassLink bridge failed; falling back:',
        safeErr(err)
      );
    }

    if (!uid) {
      uid = hmacSha256Hex(`classroom-sub:${info.sub}`, hmacSecret);
    }
    if (!displayName && typeof info.name === 'string') {
      displayName = info.name.trim() || null;
    }

    try {
      await db
        .doc(`${GRADE_SYNC_COLLECTION}/${uid}/submissions/${submissionId}`)
        .set(
          {
            courseId,
            itemId,
            attachmentId: attachmentId || null,
            submissionId,
            googleUserId: info.sub,
            teacherUid: linkTeacherUid,
            updatedAt: Date.now(),
          },
          { merge: true }
        );
    } catch (err) {
      console.warn(
        '[classroomAddonLoginV1] grade_sync_key_persist_failed (non-fatal):',
        safeErr(err)
      );
    }

    let customToken: string;
    try {
      const firstName = studentFirstName(info.given_name, info.name);
      customToken = await admin.auth().createCustomToken(uid, {
        studentRole: true,
        orgId,
        classIds: expandTokenClassIds(orgId, classIds, {
          studentRole: true,
          orgId,
          firstName,
        }),
        firstName,
      });
    } catch (err) {
      console.error(
        '[classroomAddonLoginV1] createCustomToken failed:',
        safeErr(err)
      );
      throw new HttpsError('internal', 'Failed to mint auth token.');
    }

    return {
      role: 'student' as const,
      studentRole: true,
      customToken,
      submissionId,
      ...(displayName ? { displayName } : {}),
    };
  }
);

export const createClassroomAttachment = onCall(
  {
    secrets: [GOOGLE_OAUTH_CLIENT_ID],
    memory: '256MiB',
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
  },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    const data = (request.data ?? {}) as CreateAttachmentData;
    const accessToken =
      typeof data.accessToken === 'string' ? data.accessToken : '';
    const courseId = typeof data.courseId === 'string' ? data.courseId : '';
    const itemId = typeof data.itemId === 'string' ? data.itemId : '';
    const addOnToken =
      typeof data.addOnToken === 'string' ? data.addOnToken : '';
    const origin = typeof data.origin === 'string' ? data.origin : '';
    const quizCode = typeof data.quizCode === 'string' ? data.quizCode : '';
    const sessionId = typeof data.sessionId === 'string' ? data.sessionId : '';
    const rawTitle = typeof data.title === 'string' ? data.title : '';
    const itemType: ItemType = isItemType(data.itemType)
      ? data.itemType
      : 'courseWork';
    const kind: RunnerKind = data.kind === 'va' ? 'va' : 'quiz';
    if (data.kind !== undefined && data.kind !== 'quiz' && data.kind !== 'va') {
      throw new HttpsError('invalid-argument', "kind must be 'quiz' or 'va'.");
    }

    if (!accessToken) {
      throw new HttpsError('invalid-argument', 'accessToken is required.');
    }
    if (!courseId || !itemId) {
      throw new HttpsError(
        'invalid-argument',
        'courseId and itemId are required.'
      );
    }
    if (!addOnToken) {
      throw new HttpsError('invalid-argument', 'addOnToken is required.');
    }
    if (!origin || !isAllowedOrigin(origin)) {
      throw new HttpsError('invalid-argument', 'origin is missing or invalid.');
    }
    await assertOwnGoogleToken(
      accessToken,
      request.auth,
      'createClassroomAttachment'
    );

    const contentQuery = buildRunnerContentQuery(kind, quizCode, sessionId);
    const studentViewUri = `${origin}/classroom-addon/student?${contentQuery}`;
    const teacherViewUri = `${origin}/classroom-addon/teacher?${contentQuery}`;

    const title = (rawTitle || 'SpartBoard activity').slice(0, 200);

    const coercedMaxPoints = Number(data.maxPoints);
    const suppliedMaxPoints =
      data.maxPoints !== undefined &&
      data.maxPoints !== null &&
      Number.isFinite(coercedMaxPoints) &&
      coercedMaxPoints > 0
        ? Math.floor(coercedMaxPoints)
        : data.maxPoints === 0
          ? null
          : DEFAULT_MAX_POINTS;

    const ctxResult = await classroomAddonNet.fetchAddOnContext(
      accessToken,
      courseId,
      itemType,
      itemId,
      addOnToken
    );
    if (!ctxResult.ok || !ctxResult.context) {
      throw new HttpsError(
        'unauthenticated',
        `Could not validate the Classroom launch (getAddOnContext → ${ctxResult.status}).`
      );
    }
    if (!ctxResult.context.teacherContext) {
      throw new HttpsError(
        'permission-denied',
        ctxResult.context.studentContext
          ? 'Students cannot create Classroom attachments.'
          : 'Only a teacher launch can create a Classroom attachment.'
      );
    }

    const body: AddOnAttachmentBody = {
      title,
      teacherViewUri: { uri: teacherViewUri },
      studentViewUri: { uri: studentViewUri },
    };
    if (itemType === 'courseWork') {
      body.studentWorkReviewUri = { uri: teacherViewUri };
      if (suppliedMaxPoints !== null) body.maxPoints = suppliedMaxPoints;
    }
    const createResult = await classroomAddonNet.createAttachment(
      accessToken,
      courseId,
      itemType,
      itemId,
      addOnToken,
      body
    );
    if (!createResult.ok || !createResult.id) {
      console.error(
        '[createClassroomAttachment] create failed, status:',
        createResult.status
      );
      throw new HttpsError(
        'internal',
        'Failed to create the Classroom attachment.'
      );
    }

    return { attachmentId: createResult.id };
  }
);

export const verifyClassroomTeacherV1 = onCall(
  {
    secrets: [GOOGLE_OAUTH_CLIENT_ID],
    memory: '256MiB',
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
  },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    const uid = request.auth?.uid ?? '';
    if (!uid) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    const data = (request.data ?? {}) as Record<string, unknown>;
    const str = (v: unknown): string => (typeof v === 'string' ? v : '');
    const accessToken = str(data.accessToken);
    const courseId = str(data.courseId);
    const itemId = str(data.itemId);
    const addOnToken = str(data.addOnToken);
    const itemType: ItemType = isItemType(data.itemType)
      ? data.itemType
      : 'courseWork';
    if (!accessToken || !courseId || !itemId || !addOnToken) {
      throw new HttpsError('invalid-argument', 'Missing launch details.');
    }
    await assertOwnGoogleToken(
      accessToken,
      request.auth,
      'verifyClassroomTeacherV1'
    );
    const ctxResult = await classroomAddonNet.fetchAddOnContext(
      accessToken,
      courseId,
      itemType,
      itemId,
      addOnToken
    );
    if (!ctxResult.ok || !ctxResult.context) {
      throw new HttpsError(
        'unauthenticated',
        `Could not validate the Classroom launch (getAddOnContext → ${ctxResult.status}).`
      );
    }
    if (!ctxResult.context.teacherContext) {
      throw new HttpsError(
        'permission-denied',
        'Only a teacher launch can assign to this course.'
      );
    }
    const db = admin.firestore();
    const courseClassId = `classroom:${courseId}`;
    await addVerifiedLmsClasses(db, uid, [courseClassId]);
    const [linkSnap, verified] = await Promise.all([
      db.doc(`classroom_course_links/${courseId}`).get(),
      loadVerifiedClassIds(db, uid),
    ]);
    const linked: unknown = linkSnap.exists
      ? (linkSnap.data() as CourseLink | undefined)?.classlinkClassId
      : null;
    const linkedOk =
      typeof linked === 'string' && linked
        ? verified
          ? (await missingFromVerified(db, uid, verified, [linked])).length ===
            0
          : MISSING_LIST_ALLOWS
        : false;
    const classIds =
      typeof linked === 'string' && linked && linkedOk
        ? [linked, courseClassId]
        : [courseClassId];
    return { classIds };
  }
);

export const assignToClassroomV1 = onCall(
  {
    secrets: [GOOGLE_OAUTH_CLIENT_ID],
    memory: '256MiB',
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
  },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    const data = (request.data ?? {}) as AssignToClassroomData;

    const callerUid = request.auth?.uid ?? '';
    if (!callerUid) {
      throw new HttpsError(
        'unauthenticated',
        'You must be signed in to assign to Google Classroom.'
      );
    }

    const accessToken =
      typeof data.accessToken === 'string' ? data.accessToken : '';
    const courseId = typeof data.courseId === 'string' ? data.courseId : '';
    const origin = typeof data.origin === 'string' ? data.origin : '';
    const quizCode = typeof data.quizCode === 'string' ? data.quizCode : '';
    const sessionId = typeof data.sessionId === 'string' ? data.sessionId : '';
    const rawTitle = typeof data.title === 'string' ? data.title : '';
    const rawDescription =
      typeof data.description === 'string' ? data.description : '';

    const kind: RunnerKind = data.kind === 'va' ? 'va' : 'quiz';
    if (data.kind !== undefined && data.kind !== 'quiz' && data.kind !== 'va') {
      throw new HttpsError('invalid-argument', "kind must be 'quiz' or 'va'.");
    }
    if (!accessToken) {
      throw new HttpsError('invalid-argument', 'accessToken is required.');
    }
    if (!courseId) {
      throw new HttpsError('invalid-argument', 'courseId is required.');
    }
    if (!origin || !isAllowedOrigin(origin)) {
      throw new HttpsError('invalid-argument', 'origin is missing or invalid.');
    }
    await assertOwnGoogleToken(
      accessToken,
      request.auth,
      'assignToClassroomV1'
    );
    if (!sessionId || !/^[A-Za-z0-9_-]{1,128}$/.test(sessionId)) {
      throw new HttpsError(
        'invalid-argument',
        'sessionId is required and malformed.'
      );
    }

    const contentQuery = buildRunnerContentQuery(kind, quizCode, sessionId);
    const studentViewUri = `${origin}/classroom-addon/student?${contentQuery}`;
    const teacherViewUri = `${origin}/classroom-addon/teacher?${contentQuery}`;

    const studentLinkUrl =
      kind === 'va'
        ? `${origin}/activity/${encodeURIComponent(sessionId)}`
        : `${origin}/quiz?code=${encodeURIComponent(quizCode)}`;

    const title = (rawTitle || 'SpartBoard activity').slice(0, 200);
    const description = (
      rawDescription ||
      (kind === 'va'
        ? 'Open in SpartBoard to complete this video activity.'
        : 'Open in SpartBoard to complete this quiz.')
    ).slice(0, 1000);

    const coercedMaxPoints = Number(data.maxPoints);
    const suppliedMaxPoints =
      data.maxPoints !== undefined &&
      data.maxPoints !== null &&
      Number.isFinite(coercedMaxPoints) &&
      coercedMaxPoints > 0
        ? Math.floor(coercedMaxPoints)
        : DEFAULT_MAX_POINTS;

    const dueAt =
      typeof data.dueAt === 'number' && Number.isFinite(data.dueAt)
        ? data.dueAt
        : null;
    const due = dueAtToClassroomDue(dueAt, data.dueHasTime === true);

    const db = admin.firestore();

    const sessionCollection =
      kind === 'va' ? 'video_activity_sessions' : 'quiz_sessions';
    const sessionSnap = await db.doc(`${sessionCollection}/${sessionId}`).get();
    const sessionData = sessionSnap.exists
      ? (sessionSnap.data() as {
          teacherUid?: string;
          classIds?: string[];
          sections?: unknown;
          publicQuestions?: unknown;
        })
      : null;
    if (!sessionData || sessionData.teacherUid !== callerUid) {
      throw new HttpsError(
        'permission-denied',
        'You can only assign a SpartBoard session that you own.'
      );
    }
    const maxPoints = hasNothingScored(sessionData) ? 0 : suppliedMaxPoints;

    const realClasslinkClassIds = (sessionData.classIds ?? []).filter(
      (id) =>
        typeof id === 'string' &&
        id &&
        !id.startsWith('classroom:') &&
        !id.startsWith('schoology:')
    );
    const sessionClasslinkClassId =
      realClasslinkClassIds.length === 1 ? realClasslinkClassIds[0] : null;

    const verification = await classroomAddonNet.verifyTeacherOfCourse(
      accessToken,
      courseId
    );
    if (!verification.ok) {
      throw new HttpsError(
        'unauthenticated',
        `Could not verify that you teach this Google Classroom course (status ${verification.status}).`
      );
    }
    if (!verification.isTeacher) {
      throw new HttpsError(
        'permission-denied',
        'You can only assign to a Google Classroom course that you teach.'
      );
    }

    const capability = await classroomAddonNet.checkUserCapability(
      accessToken,
      'CREATE_ADD_ON_ATTACHMENT'
    );
    const eligible = capability.allowed !== false;

    const courseWorkBody: CourseWorkBody = {
      title,
      description,
      workType: 'ASSIGNMENT',
      state: 'PUBLISHED',
      ...(maxPoints > 0 ? { maxPoints } : {}),
      assigneeMode: 'ALL_STUDENTS',
    };
    if (due) {
      courseWorkBody.dueDate = due.dueDate;
      courseWorkBody.dueTime = due.dueTime;
    }
    const linkMaterials: CourseWorkLinkMaterial[] = [
      { link: { url: studentLinkUrl, title } },
    ];
    if (!eligible) courseWorkBody.materials = linkMaterials;

    const cwResult = await classroomAddonNet.createCourseWork(
      accessToken,
      courseId,
      courseWorkBody
    );
    if (!cwResult.ok || !cwResult.id) {
      console.error(
        '[assignToClassroom] courseWork.create failed, status:',
        cwResult.status
      );
      throw new HttpsError(
        'internal',
        'Failed to create the Google Classroom assignment.'
      );
    }
    let courseWorkId = cwResult.id;

    let attachmentId: string | null = null;
    let mode: 'addon' | 'link' = eligible ? 'addon' : 'link';

    if (eligible) {
      const attachmentBody: AddOnAttachmentBody = {
        title,
        teacherViewUri: { uri: teacherViewUri },
        studentViewUri: { uri: studentViewUri },
        studentWorkReviewUri: { uri: teacherViewUri },
        ...(maxPoints > 0 ? { maxPoints } : {}),
      };
      const attach = await classroomAddonNet.createAttachment(
        accessToken,
        courseId,
        'courseWork',
        courseWorkId,
        null,
        attachmentBody
      );
      if (attach.ok && attach.id) {
        attachmentId = attach.id;
      } else {
        console.warn(
          '[assignToClassroom] add-on attachment failed; falling back to Link Material. status:',
          attach.status
        );
        const linked = await classroomAddonNet.createCourseWork(
          accessToken,
          courseId,
          { ...courseWorkBody, materials: linkMaterials }
        );
        await classroomAddonNet.deleteCourseWork(
          accessToken,
          courseId,
          courseWorkId
        );
        if (!linked.ok || !linked.id) {
          console.error(
            '[assignToClassroom] link assignment create failed, status:',
            linked.status
          );
          throw new HttpsError(
            'internal',
            'Failed to create the Google Classroom assignment.'
          );
        }
        courseWorkId = linked.id;
        mode = 'link';
      }
    }

    if (mode === 'addon') {
      const classIsVerified = sessionClasslinkClassId
        ? await unverifiedClassIds(db, callerUid, [sessionClasslinkClassId])
            .then((ids) => ids.length === 0)
            .catch(() => false)
        : false;
      const linkClasslinkClassId =
        classIsVerified && sessionClasslinkClassId
          ? await rawClassIdForUid(db, sessionClasslinkClassId, callerUid)
          : null;
      const ref = db.doc(`classroom_course_links/${courseId}`);
      await db.runTransaction(async (tx) => {
        const existing = await tx.get(ref);
        if (existing.exists) {
          const prior = existing.data() as CourseLink;
          if (
            typeof prior?.teacherUid === 'string' &&
            prior.teacherUid &&
            prior.teacherUid !== callerUid
          ) {
            return;
          }
          const patch: Record<string, unknown> = {
            teacherUid: callerUid,
            updatedAt: Date.now(),
          };
          if (linkClasslinkClassId && !prior.classlinkClassId) {
            patch.classlinkClassId = linkClasslinkClassId;
          }
          tx.set(ref, patch, { merge: true });
          return;
        }
        const payload: Record<string, unknown> = {
          teacherUid: callerUid,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        if (linkClasslinkClassId) {
          payload.classlinkClassId = linkClasslinkClassId;
        }
        tx.set(ref, payload, { merge: true });
      });
    }

    return { courseWorkId, attachmentId, mode, maxPoints, dueAt };
  }
);

export const linkClassroomCourse = onCall(
  {
    secrets: [GOOGLE_OAUTH_CLIENT_ID],
    memory: '256MiB',
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
  },
  async (request) => {
    await assertViewAsAllowed(request);
    const data = (request.data ?? {}) as LinkClassroomCourseData;

    const callerUid = request.auth?.uid ?? '';
    if (!callerUid) {
      throw new HttpsError(
        'unauthenticated',
        'You must be signed in to link a class.'
      );
    }

    const accessToken =
      typeof data.accessToken === 'string' ? data.accessToken : '';
    const courseId = typeof data.courseId === 'string' ? data.courseId : '';
    if (!accessToken) {
      throw new HttpsError(
        'invalid-argument',
        'accessToken is required (your Google Classroom courses token).'
      );
    }
    if (!courseId) {
      throw new HttpsError('invalid-argument', 'courseId is required.');
    }
    const classlinkClassId =
      typeof data.classlinkClassId === 'string' ? data.classlinkClassId : null;
    const classlinkOrgId =
      typeof data.classlinkOrgId === 'string' ? data.classlinkOrgId : null;
    const rosterId = typeof data.rosterId === 'string' ? data.rosterId : null;

    await assertOwnGoogleToken(
      accessToken,
      request.auth,
      'linkClassroomCourse'
    );
    const verification = await classroomAddonNet.verifyTeacherOfCourse(
      accessToken,
      courseId
    );
    if (!verification.ok) {
      throw new HttpsError(
        'unauthenticated',
        `Could not verify that you teach this Google Classroom course (status ${verification.status}).`
      );
    }
    if (!verification.isTeacher) {
      console.warn(
        `[linkClassroomCourse] uid=${callerUid} is not a teacher of course ${courseId}.`
      );
      throw new HttpsError(
        'permission-denied',
        'You can only link a Google Classroom course that you teach.'
      );
    }

    const db = admin.firestore();
    if (
      classlinkClassId &&
      (await unverifiedClassIds(db, callerUid, [classlinkClassId])).length > 0
    ) {
      throw new HttpsError(
        'permission-denied',
        'You can only link a class you teach in ClassLink.'
      );
    }
    const ref = db.doc(`classroom_course_links/${courseId}`);

    await db.runTransaction(async (tx) => {
      const existing = await tx.get(ref);
      if (existing.exists) {
        const prior = existing.data() as CourseLink;
        if (
          typeof prior?.teacherUid === 'string' &&
          prior.teacherUid &&
          prior.teacherUid !== callerUid
        ) {
          console.warn(
            `[linkClassroomCourse] course ${courseId} already linked by a ` +
              `different teacher; refusing to overwrite.`
          );
          throw new HttpsError(
            'already-exists',
            'This Google Classroom course is already linked by another teacher.'
          );
        }
      }

      const payload: Record<string, unknown> = {
        classlinkClassId,
        classlinkOrgId,
        teacherUid: callerUid,
        rosterId,
        updatedAt: Date.now(),
      };
      if (!existing.exists) payload.createdAt = Date.now();
      tx.set(ref, payload, { merge: true });
    });

    return { ok: true, courseId };
  }
);

export const unlinkClassroomCourse = onCall(
  {
    secrets: [GOOGLE_OAUTH_CLIENT_ID],
    memory: '256MiB',
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
  },
  async (request) => {
    await assertViewAsAllowed(request);
    const data = (request.data ?? {}) as UnlinkClassroomCourseData;

    const callerUid = request.auth?.uid ?? '';
    if (!callerUid) {
      throw new HttpsError(
        'unauthenticated',
        'You must be signed in to unlink a class.'
      );
    }

    const accessToken =
      typeof data.accessToken === 'string' ? data.accessToken : '';
    const courseId = typeof data.courseId === 'string' ? data.courseId : '';
    if (!accessToken) {
      throw new HttpsError(
        'invalid-argument',
        'accessToken is required (your Google Classroom courses token).'
      );
    }
    if (!courseId) {
      throw new HttpsError('invalid-argument', 'courseId is required.');
    }

    await assertOwnGoogleToken(
      accessToken,
      request.auth,
      'unlinkClassroomCourse'
    );
    const verification = await classroomAddonNet.verifyTeacherOfCourse(
      accessToken,
      courseId
    );
    if (!verification.ok) {
      throw new HttpsError(
        'unauthenticated',
        `Could not verify that you teach this Google Classroom course (status ${verification.status}).`
      );
    }
    if (!verification.isTeacher) {
      console.warn(
        `[unlinkClassroomCourse] uid=${callerUid} is not a teacher of course ${courseId}.`
      );
      throw new HttpsError(
        'permission-denied',
        'You can only unlink a Google Classroom course that you teach.'
      );
    }

    const db = admin.firestore();
    const ref = db.doc(`classroom_course_links/${courseId}`);

    const removed = await db.runTransaction(async (tx) => {
      const existing = await tx.get(ref);
      if (!existing.exists) return false;
      const prior = existing.data() as CourseLink;
      const priorUid =
        typeof prior?.teacherUid === 'string' ? prior.teacherUid : '';
      if (priorUid && priorUid !== callerUid) {
        console.warn(
          `[unlinkClassroomCourse] course ${courseId} link owned by ` +
            `${priorUid} removed by verified co-teacher ${callerUid}.`
        );
      }
      tx.delete(ref);
      return true;
    });

    return { ok: true, courseId, removed };
  }
);

const MAX_BATCH_GRADES = 500;

interface BatchGradeEntryInput {
  pseudonymUid?: unknown;
  pointsEarned?: unknown;
}

interface PushBatchData {
  courseId?: unknown;
  itemId?: unknown;
  attachmentId?: unknown;
  accessToken?: unknown;
  grades?: unknown;
  maxPoints?: unknown;
}

interface BatchGradeResult {
  pseudonymUid: string;
  ok: boolean;
  status?: number;
  reason?: string;
}

interface GradeSyncEntry {
  submissionId: string | null;
  googleUserId: string | null;
}

async function resolveGradeSyncEntry(
  db: admin.firestore.Firestore,
  pseudonymUid: string,
  courseId: string,
  itemId: string,
  attachmentId: string
): Promise<GradeSyncEntry | null> {
  const snap = await db
    .collection(`${GRADE_SYNC_COLLECTION}/${pseudonymUid}/submissions`)
    .where('attachmentId', '==', attachmentId)
    .limit(1)
    .get();
  if (snap.empty) return null;
  const key = snap.docs[0].data() as {
    courseId?: string;
    itemId?: string;
    submissionId?: string;
    googleUserId?: string;
  };
  if (key.courseId !== courseId || key.itemId !== itemId) return null;
  return {
    submissionId:
      typeof key.submissionId === 'string' && key.submissionId
        ? key.submissionId
        : null,
    googleUserId:
      typeof key.googleUserId === 'string' && key.googleUserId
        ? key.googleUserId
        : null,
  };
}

interface FinalScoreGrades {
  grades: BatchGradeEntryInput[];
  maxPoints: number;
  awaiting: number;
}

async function finalScoreGrades(
  db: admin.firestore.Firestore,
  callerUid: string,
  data: { sessionId: string; kind?: unknown },
  target: { courseId: string; itemId: string; attachmentId: string }
): Promise<FinalScoreGrades> {
  const kind = parsePushKind(data.kind);
  const session = await readOwnedPushSession(
    db,
    kind,
    data.sessionId,
    callerUid
  );
  if (!session) {
    throw new HttpsError(
      'permission-denied',
      'Only the teacher who linked this Classroom course can push grades for it.'
    );
  }
  const links = [
    ...(Array.isArray(session.classroomAttachments)
      ? (session.classroomAttachments as unknown[])
      : []),
    session.classroomAttachment,
  ];
  const link = links.find((l) => {
    const a = (l ?? {}) as Record<string, unknown>;
    return (
      a.attachmentId === target.attachmentId &&
      a.courseId === target.courseId &&
      a.itemId === target.itemId
    );
  }) as { maxPoints?: unknown } | undefined;
  const maxPoints = Number(link?.maxPoints);
  if (!link || !Number.isFinite(maxPoints) || maxPoints <= 0) {
    throw new HttpsError(
      'failed-precondition',
      'This assignment is not linked to that Classroom attachment.'
    );
  }
  const { plan } = await finalScorePushPlan(db, {
    kind,
    sessionId: data.sessionId,
    ownerUid: callerUid,
    maxPoints,
    session,
    scopeUids: parseScopeUids(data),
  });
  if (plan.entries.length > MAX_BATCH_GRADES) {
    throw new HttpsError(
      'invalid-argument',
      `grades exceeds the maximum batch size of ${MAX_BATCH_GRADES}.`
    );
  }
  return {
    grades: plan.entries,
    maxPoints: Math.floor(maxPoints),
    awaiting: plan.awaiting,
  };
}

export const pushClassroomGradesForAssignment = onCall(
  {
    secrets: [GOOGLE_OAUTH_CLIENT_ID],
    memory: '256MiB',
    cors: ALLOWED_ORIGINS,
  },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    const data = (request.data ?? {}) as PushBatchData;

    const courseId = typeof data.courseId === 'string' ? data.courseId : '';
    const itemId = typeof data.itemId === 'string' ? data.itemId : '';
    const attachmentId =
      typeof data.attachmentId === 'string' ? data.attachmentId : '';
    const accessToken =
      typeof data.accessToken === 'string' ? data.accessToken : '';

    if (!courseId || !itemId || !attachmentId) {
      throw new HttpsError(
        'invalid-argument',
        'courseId, itemId, and attachmentId are required.'
      );
    }
    if (!accessToken) {
      throw new HttpsError(
        'invalid-argument',
        'accessToken is required (the teacher add-on token to PATCH grades with).'
      );
    }
    await assertOwnGoogleToken(
      accessToken,
      request.auth,
      'pushClassroomGradesForAssignment'
    );
    const db = admin.firestore();
    const fromFinal = wantsFinalScores(request.data)
      ? await finalScoreGrades(db, request.auth?.uid ?? '', request.data, {
          courseId,
          itemId,
          attachmentId,
        })
      : null;
    if (
      !fromFinal &&
      (!Array.isArray(data.grades) || data.grades.length === 0)
    ) {
      throw new HttpsError(
        'invalid-argument',
        'grades must be a non-empty array.'
      );
    }
    if (!fromFinal && (data.grades as unknown[]).length > MAX_BATCH_GRADES) {
      throw new HttpsError(
        'invalid-argument',
        `grades exceeds the maximum batch size of ${MAX_BATCH_GRADES}.`
      );
    }
    const rawGrades = fromFinal
      ? fromFinal.grades
      : (data.grades as BatchGradeEntryInput[]);

    const coercedMaxPoints = Number(data.maxPoints);
    const maxPointsCap = fromFinal
      ? fromFinal.maxPoints
      : data.maxPoints !== undefined &&
          data.maxPoints !== null &&
          Number.isFinite(coercedMaxPoints) &&
          coercedMaxPoints > 0
        ? Math.floor(coercedMaxPoints)
        : Number.POSITIVE_INFINITY;

    const callerUid = request.auth?.uid ?? '';
    const linkSnap = await db.doc(`classroom_course_links/${courseId}`).get();
    const link = linkSnap.exists ? (linkSnap.data() as CourseLink) : null;
    const teacherUid =
      typeof link?.teacherUid === 'string' ? link.teacherUid : '';
    if (!teacherUid || !callerUid || callerUid !== teacherUid) {
      const denyReason = !teacherUid ? 'no_course_link' : 'teacher_mismatch';
      console.warn(
        `[pushClassroomGradesForAssignment] grade_push_denied ` +
          `reason=${denyReason} course=${courseId} ` +
          `caller=${callerUid || '(unauthenticated)'}.`
      );
      throw new HttpsError(
        'permission-denied',
        'Only the teacher who linked this Classroom course can push grades for it.'
      );
    }

    const results: BatchGradeResult[] = await Promise.all(
      rawGrades.map(async (entry): Promise<BatchGradeResult> => {
        const pseudonymUid =
          typeof entry?.pseudonymUid === 'string' ? entry.pseudonymUid : '';
        const pointsEarnedRaw =
          typeof entry?.pointsEarned === 'number' ? entry.pointsEarned : NaN;

        if (!pseudonymUid) {
          return {
            pseudonymUid: '',
            ok: false,
            reason: 'missing pseudonymUid',
          };
        }
        if (!Number.isFinite(pointsEarnedRaw) || pointsEarnedRaw < 0) {
          return { pseudonymUid, ok: false, reason: 'invalid pointsEarned' };
        }
        const pointsEarned = Math.min(
          maxPointsCap,
          Math.round(pointsEarnedRaw)
        );

        try {
          const keyEntry = await resolveGradeSyncEntry(
            db,
            pseudonymUid,
            courseId,
            itemId,
            attachmentId
          );
          const submissionId = keyEntry?.submissionId ?? null;
          if (!submissionId) {
            return {
              pseudonymUid,
              ok: false,
              reason: 'no matching submission',
            };
          }
          const patchResult =
            await classroomAddonNet.patchStudentSubmissionGrade(
              accessToken,
              courseId,
              itemId,
              attachmentId,
              submissionId,
              pointsEarned
            );
          return {
            pseudonymUid,
            ok: patchResult.ok,
            status: patchResult.status,
            ...(patchResult.ok ? {} : { reason: 'upstream PATCH failed' }),
          };
        } catch (err) {
          console.warn(
            '[pushClassroomGradesForAssignment] entry failed (non-fatal):',
            safeErr(err)
          );
          return { pseudonymUid, ok: false, reason: 'lookup error' };
        }
      })
    );

    const pushed = results.filter((r) => r.ok).length;
    const skipped = results.filter(
      (r) => !r.ok && r.reason === 'no matching submission'
    ).length;
    const failed = results.length - pushed - skipped;
    return {
      results,
      pushed,
      skipped,
      failed,
      ...(fromFinal ? { awaiting: fromFinal.awaiting } : {}),
    };
  }
);

const FINAL_PUSH_BENIGN_SKIPS = new Set([
  'no matching submission',
  'needs relaunch',
]);

export const pushClassroomFinalGradesForAssignment = onCall(
  {
    secrets: [GOOGLE_OAUTH_CLIENT_ID],
    memory: '256MiB',
    cors: ALLOWED_ORIGINS,
  },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    const data = (request.data ?? {}) as PushBatchData;

    const courseId = typeof data.courseId === 'string' ? data.courseId : '';
    const itemId = typeof data.itemId === 'string' ? data.itemId : '';
    const attachmentId =
      typeof data.attachmentId === 'string' ? data.attachmentId : '';
    const accessToken =
      typeof data.accessToken === 'string' ? data.accessToken : '';

    if (!courseId || !itemId || !attachmentId) {
      throw new HttpsError(
        'invalid-argument',
        'courseId, itemId, and attachmentId are required.'
      );
    }
    if (!accessToken) {
      throw new HttpsError(
        'invalid-argument',
        'accessToken is required (a classroom.coursework.students teacher token).'
      );
    }
    await assertOwnGoogleToken(
      accessToken,
      request.auth,
      'pushClassroomFinalGradesForAssignment'
    );
    const db = admin.firestore();
    const fromFinal = wantsFinalScores(request.data)
      ? await finalScoreGrades(db, request.auth?.uid ?? '', request.data, {
          courseId,
          itemId,
          attachmentId,
        })
      : null;
    if (
      !fromFinal &&
      (!Array.isArray(data.grades) || data.grades.length === 0)
    ) {
      throw new HttpsError(
        'invalid-argument',
        'grades must be a non-empty array.'
      );
    }
    if (!fromFinal && (data.grades as unknown[]).length > MAX_BATCH_GRADES) {
      throw new HttpsError(
        'invalid-argument',
        `grades exceeds the maximum batch size of ${MAX_BATCH_GRADES}.`
      );
    }
    const rawGrades = fromFinal
      ? fromFinal.grades
      : (data.grades as BatchGradeEntryInput[]);

    const coercedMaxPoints = fromFinal
      ? fromFinal.maxPoints
      : Number(data.maxPoints);
    if (!Number.isFinite(coercedMaxPoints) || coercedMaxPoints <= 0) {
      throw new HttpsError(
        'invalid-argument',
        'maxPoints is required and must be a positive number for a final-grade push.'
      );
    }
    const maxPointsCap = Math.floor(coercedMaxPoints);

    const callerUid = request.auth?.uid ?? '';
    const linkSnap = await db.doc(`classroom_course_links/${courseId}`).get();
    const link = linkSnap.exists ? (linkSnap.data() as CourseLink) : null;
    const teacherUid =
      typeof link?.teacherUid === 'string' ? link.teacherUid : '';
    if (!teacherUid || !callerUid || callerUid !== teacherUid) {
      console.warn(
        `[pushClassroomFinalGradesForAssignment] caller is not the linking ` +
          `teacher (course=${courseId}, linked=${teacherUid ? 'yes' : 'no'}).`
      );
      throw new HttpsError(
        'permission-denied',
        'Only the teacher who linked this Classroom course can push grades for it.'
      );
    }

    const results: BatchGradeResult[] = await Promise.all(
      rawGrades.map(async (entry): Promise<BatchGradeResult> => {
        const pseudonymUid =
          typeof entry?.pseudonymUid === 'string' ? entry.pseudonymUid : '';
        const pointsEarnedRaw =
          typeof entry?.pointsEarned === 'number' ? entry.pointsEarned : NaN;

        if (!pseudonymUid) {
          return {
            pseudonymUid: '',
            ok: false,
            reason: 'missing pseudonymUid',
          };
        }
        if (!Number.isFinite(pointsEarnedRaw) || pointsEarnedRaw < 0) {
          return { pseudonymUid, ok: false, reason: 'invalid pointsEarned' };
        }
        const grade = Math.min(maxPointsCap, Math.round(pointsEarnedRaw));

        try {
          const keyEntry = await resolveGradeSyncEntry(
            db,
            pseudonymUid,
            courseId,
            itemId,
            attachmentId
          );
          if (!keyEntry) {
            return {
              pseudonymUid,
              ok: false,
              reason: 'no matching submission',
            };
          }
          if (!keyEntry.googleUserId) {
            return { pseudonymUid, ok: false, reason: 'needs relaunch' };
          }

          const lookup = await classroomAddonNet.listCourseWorkSubmissionId(
            accessToken,
            courseId,
            itemId,
            keyEntry.googleUserId
          );
          if (!lookup.ok) {
            return {
              pseudonymUid,
              ok: false,
              status: lookup.status,
              reason: 'submission lookup failed',
            };
          }
          if (!lookup.submissionId) {
            return {
              pseudonymUid,
              ok: false,
              reason: 'no matching submission',
            };
          }

          const patchResult =
            await classroomAddonNet.patchCourseWorkAssignedGrade(
              accessToken,
              courseId,
              itemId,
              lookup.submissionId,
              grade
            );
          if (!patchResult.ok) {
            return {
              pseudonymUid,
              ok: false,
              status: patchResult.status,
              reason: 'upstream PATCH failed',
            };
          }

          if (lookup.state === 'TURNED_IN') {
            await classroomAddonNet.returnCourseWorkSubmission(
              accessToken,
              courseId,
              itemId,
              lookup.submissionId
            );
          }
          return { pseudonymUid, ok: true, status: patchResult.status };
        } catch (err) {
          console.warn(
            '[pushClassroomFinalGradesForAssignment] entry failed (non-fatal):',
            safeErr(err)
          );
          return { pseudonymUid, ok: false, reason: 'lookup error' };
        }
      })
    );

    const pushed = results.filter((r) => r.ok).length;
    const skipped = results.filter(
      (r) =>
        !r.ok && r.reason !== undefined && FINAL_PUSH_BENIGN_SKIPS.has(r.reason)
    ).length;
    const failed = results.length - pushed - skipped;
    return {
      results,
      pushed,
      skipped,
      failed,
      ...(fromFinal ? { awaiting: fromFinal.awaiting } : {}),
    };
  }
);
