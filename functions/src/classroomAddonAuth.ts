/**
 * Google Classroom Add-on SPIKE / de-risk slice. Two callables:
 *   - classroomAddonLoginV1 (student handshake → mints a studentRole token)
 *   - createClassroomAttachment (teacher discovery → creates an attachment)
 * They share the getAddOnContext trust anchor + the `classroomAddonNet` seam.
 *
 * classroomAddonLoginV1 — student handshake.
 *
 * Proves the riskiest part of the integration end-to-end:
 *   client (inside the Classroom student iframe) obtains a Google OAuth access
 *   token via a popup → this CF confirms, via `getAddOnContext`, that the
 *   launching user is a STUDENT on the attachment → mints a Firebase custom
 *   token carrying the SAME `{ studentRole, orgId, classIds }` claim shape as
 *   `studentLoginV1` / `pinLoginV1`, so the existing quiz/VA runners and the
 *   Firestore class-gate rules accept it unchanged.
 *
 * The authoritative trust anchor is `getAddOnContext` (NOT any query param and
 * NOT a launch JWT — Classroom Add-ons have no JWKS). `studentRole` is minted
 * ONLY when the response carries `studentContext`.
 *
 * SPIKE caveats (do NOT ship as-is — human review + hardening required):
 *   - No rate limiting (neither studentLoginV1 nor pinLoginV1 has one to copy).
 *   - Teacher launches are out of scope here: returns `{ role: 'teacher' }`
 *     with no token.
 *   - Shared ClassLink helpers (hmac pseudonym, email-domain→org, OAuth
 *     headers, CORS allowlist, OneRoster base path) now live in
 *     `./classlinkShared` and are imported by both this file and `index.ts`.
 *   - Outbound Google calls go through `classroomAddonNet` so unit tests can
 *     stub them without a live Classroom install. Uses raw `fetch` + Bearer
 *     (mirrors `getDriveHeaders` in index.ts) — no `googleapis` dependency.
 */
import { studentFirstName } from './studentFirstName';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import * as admin from './firebaseAdmin';
import * as CryptoJS from 'crypto-js';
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
import { assertViewAsAllowed } from './viewAsGuard';
// SpartBoard's own web OAuth client; every caller-supplied Google token must be issued to it.
import { GOOGLE_OAUTH_CLIENT_ID } from './secrets';
import {
  MISSING_LIST_ALLOWS,
  addVerifiedLmsClasses,
  loadVerifiedClassIds,
  unverifiedClassIds,
} from './verifiedClassList';
import { safeErr } from './safeLog';
import {
  finalScorePushPlan,
  parsePushKind,
  parseScopeUids,
  readOwnedPushSession,
  wantsFinalScores,
} from './gradebook/finalScorePush';

// Same named secrets as index.ts; Firebase params dedupes by name. The
// CLASSLINK_* secrets power the ClassLink identity bridge: a Classroom student
// is resolved to their OneRoster sourcedId so the minted uid matches their
// ClassLink SSO identity (HMAC("sid:"+sourcedId)) and the teacher monitor shows
// their real name — all PII-free (no name/email persisted).
const STUDENT_PSEUDONYM_HMAC_SECRET = defineSecret(
  'STUDENT_PSEUDONYM_HMAC_SECRET'
);
const CLASSLINK_CLIENT_ID = defineSecret('CLASSLINK_CLIENT_ID');
const CLASSLINK_CLIENT_SECRET = defineSecret('CLASSLINK_CLIENT_SECRET');
const CLASSLINK_TENANT_URL = defineSecret('CLASSLINK_TENANT_URL');

const CLASSROOM_API = 'https://classroom.googleapis.com/v1';
const USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';
// Cap outbound Google calls so a slow/hung response can't pin the function.
const API_TIMEOUT_MS = 10000;

/**
 * Grade-passback key store. Keyed by the student PSEUDONYM (HMAC uid), one
 * sub-doc per Classroom submission:
 *   `classroom_grade_links/{pseudonymUid}/submissions/{submissionId}`
 * Fields: { courseId, itemId, attachmentId, submissionId, googleUserId,
 * teacherUid, updatedAt } — all opaque Classroom/Firebase/Google ids, NEVER a
 * name or email (PII gate). Written transiently during the student handshake;
 * read by pushClassroomGradesForAssignment to resolve the add-on submissionId
 * (draft path) and by pushClassroomFinalGradesForAssignment to resolve the
 * student's `googleUserId` → parent courseWork submission (final path).
 */
const GRADE_SYNC_COLLECTION = 'classroom_grade_links';

/** Default courseWork point value when the teacher doesn't supply one. */
const DEFAULT_MAX_POINTS = 100;

/**
 * Developer-Preview tag required by `userProfiles.checkUserCapability`
 * (the add-on eligibility check is preview-gated). Sent as the `previewVersion`
 * query param; harmless if the project is already off preview.
 */
const CLASSROOM_CAPABILITY_PREVIEW_VERSION = 'V1_20240930_PREVIEW';

/**
 * Runaway guard on `verifyTeacherOfCourse` pagination — a single teacher with
 * >2500 courses is implausible; this caps the loop, it's not an expected limit.
 */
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
  // Full display name (present when the `userinfo.profile` scope is granted —
  // the student view requests it). Used ONLY as a transient watermark label,
  // returned to the student's own client; never persisted (PII gate).
  name?: string;
  given_name?: string;
}

/**
 * `/classroom_course_links/{googleCourseId}` — written by the teacher's
 * "Link to Google Classroom" action. Maps a Google Classroom course to the
 * ClassLink class (section) `sourcedId` so the add-on can resolve students
 * against the existing OneRoster roster + name pipeline.
 */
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
  // Present in the student/teacher VIEW iframes (not discovery); getAddOnContext
  // requires it for those launches.
  attachmentId?: unknown;
}

/**
 * Which student runner the attachment points at. `quiz` (default when absent)
 * → QuizStudentApp via `?code=`; `va` → VideoActivityStudentApp via
 * `?sessionId=`. Kept in sync with the routes agent's pinned contract.
 */
type RunnerKind = 'quiz' | 'va';

interface CreateAttachmentData {
  accessToken?: unknown;
  courseId?: unknown;
  itemId?: unknown;
  itemType?: unknown;
  addOnToken?: unknown;
  origin?: unknown;
  // Which runner the student view should open. Absent → 'quiz' (back-compat).
  kind?: unknown;
  // The join code of the teacher's quiz session; embedded in studentViewUri so
  // the student route hands it to QuizStudentApp (which SSO-auto-joins by code).
  // Required when kind === 'quiz' (or kind absent).
  quizCode?: unknown;
  // The Video Activity session id; embedded in studentViewUri so the student
  // route opens VideoActivityStudentApp. Required when kind === 'va'.
  sessionId?: unknown;
  // Display title for the Classroom attachment card (e.g. "SpartBoard: <quiz>").
  title?: unknown;
  // Optional grade-passback point value for the courseWork attachment. When >0
  // the attachment is created grade-sync capable (studentWorkReviewUri +
  // maxPoints); the DRAFT grade later populates via pushClassroomGrade.
  maxPoints?: unknown;
}

/**
 * Input to `linkClassroomCourse` (the SpartBoard dashboard "Link to Google
 * Classroom" flow). `accessToken` is the teacher's own
 * `classroom.courses.readonly` token — the SAME token that listed their courses
 * client-side — used here to RE-VERIFY teaching authority server-side.
 * `teacherUid` is intentionally absent: it's taken from `request.auth.uid`, not
 * the client, so a caller can never claim to be a different teacher.
 */
interface LinkClassroomCourseData {
  accessToken?: unknown;
  courseId?: unknown;
  classlinkClassId?: unknown;
  classlinkOrgId?: unknown;
  rosterId?: unknown;
}

/**
 * Input to `unlinkClassroomCourse` (the correction path for a wrong/stale
 * course→roster mapping). `accessToken` is the teacher's own
 * `classroom.courses.readonly` token — the SAME token that listed their courses
 * — used here to RE-VERIFY teaching authority server-side before any delete.
 * As with `linkClassroomCourse`, the caller's identity is taken from
 * `request.auth.uid`, never the client payload.
 */
interface UnlinkClassroomCourseData {
  accessToken?: unknown;
  courseId?: unknown;
}

/**
 * `EmbedUri` view-URI objects + title, per addOnAttachments.create.
 *
 * Grade-sync fields (`studentWorkReviewUri` + `maxPoints`) are added together:
 * Classroom rejects `maxPoints` on an attachment that has no
 * `studentWorkReviewUri`. Both are optional so a non-graded attachment (e.g. a
 * material item that doesn't support student work) omits them entirely.
 */
interface AddOnAttachmentBody {
  title: string;
  teacherViewUri: { uri: string };
  studentViewUri: { uri: string };
  studentWorkReviewUri?: { uri: string };
  maxPoints?: number;
}

/** Classroom `Date` (UTC calendar date) — no time component. */
interface ClassroomDate {
  year: number;
  month: number;
  day: number;
}

/** Classroom `TimeOfDay` (UTC). */
interface ClassroomTimeOfDay {
  hours: number;
  minutes: number;
}

/** A courseWork `Material` that is a plain web link (the redirect fallback). */
interface CourseWorkLinkMaterial {
  link: { url: string; title?: string };
}

/**
 * Body for `courses.courseWork.create` — the PARENT assignment SpartBoard owns
 * in the partner-first flow. Because SpartBoard's project creates this
 * courseWork, it (and only it) may set/patch the due date — the exact
 * permission the student-initiated add-on lacks (see the createClassroomAttachment
 * due-date comment).
 */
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

/**
 * Input to `assignToClassroomV1` — the dashboard "Assign to Google Classroom"
 * flow (NOT inside a Classroom iframe). Mirrors CreateAttachmentData's content
 * discriminators (`kind`/`quizCode`/`sessionId`) but adds `dueAt` (now settable,
 * because SpartBoard creates the parent courseWork) and drops the iframe-only
 * `addOnToken`/`itemId`/`itemType` (there is no launch — we create the item).
 */
interface AssignToClassroomData {
  accessToken?: unknown;
  courseId?: unknown;
  origin?: unknown;
  kind?: unknown;
  // Quiz join code — embedded in studentViewUri (kind === 'quiz').
  quizCode?: unknown;
  // SpartBoard session id (== assignmentId). ALWAYS required: it's the doc we
  // verify the caller owns, and (kind === 'va') the studentView discriminator.
  sessionId?: unknown;
  title?: unknown;
  description?: unknown;
  maxPoints?: unknown;
  // Epoch ms (or null). Set as Classroom dueDate/dueTime at create time.
  dueAt?: unknown;
  // Whether `dueAt` encodes a chosen time-of-day (date+time picker) vs a
  // date-only value. Drives `dueAtToClassroomDue`'s verbatim-vs-end-of-day path.
  dueHasTime?: unknown;
}

function bearer(accessToken: string): Record<string, string> {
  return { Authorization: `Bearer ${accessToken}` };
}

/** What Google's tokeninfo says about an access token. */
export interface GoogleTokenInfo {
  aud?: unknown;
  azp?: unknown;
  sub?: unknown;
  email?: unknown;
  expires_in?: unknown;
}

const TOKENINFO_URL = 'https://oauth2.googleapis.com/tokeninfo';

/**
 * Convert a SpartBoard `dueAt` (epoch ms) to Classroom `dueDate` + `dueTime`.
 *
 * Classroom stores `dueDate`/`dueTime` as UTC and renders them in the viewer's
 * local timezone, so a LOCAL-datetime epoch round-trips when we emit its UTC
 * components verbatim. `dueHasTime` says which shape `dueAtMs` is — it CANNOT be
 * inferred from the value, because a real evening pick collides with a legacy
 * date-only value (7pm CDT / 6pm CST both land on exactly UTC midnight):
 *   - `dueHasTime` true: the teacher chose a time (date+time picker → a local
 *     datetime epoch) → emit the epoch's actual UTC hours/minutes, which render
 *     back as that local time in Classroom.
 *   - `dueHasTime` false/absent: a date-only value (legacy/other create paths,
 *     stored as UTC midnight) → emit the UTC calendar date at end-of-day 23:59,
 *     so it renders as that day's end (not the prior evening) for US-Central.
 *
 * Returns null for an absent/invalid due.
 */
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

/**
 * Build the runner-specific content query shared by BOTH the student and teacher
 * add-on view URIs. Validates the per-kind identifier (VA session id charset /
 * quiz join-code charset) and throws `invalid-argument` on a malformed value —
 * never relays arbitrary client text into a stored URI. Shared by
 * createClassroomAttachment (student-initiated) and assignToClassroomV1
 * (teacher-initiated) so both flows mint IDENTICAL launch URIs — any drift would
 * silently break student launch.
 */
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

/** Validate a client-supplied origin against the same allowlist as CORS. */
function isAllowedOrigin(origin: string): boolean {
  return ALLOWED_ORIGINS.some((o) =>
    typeof o === 'string' ? o === origin : o.test(origin)
  );
}

const ONEROSTER_PAGE_LIMIT = 200;
const ONEROSTER_MAX_PAGES = 10;
// Per-class paging budget; three bridged classes must still fit a 60 s callable.
const ONEROSTER_TOTAL_BUDGET_MS = 15000;

/**
 * Seam for the two outbound Google calls. Exported as a mutable object so the
 * unit test can `vi.spyOn(classroomAddonNet, 'fetchAddOnContext')` without a
 * network or a live Classroom install.
 */
export const classroomAddonNet = {
  /** Google's tokeninfo: ok false when Google refuses the token, status 0 when Google can't be reached. */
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
    // REST path segment is `addOnContext` — the method is named getAddOnContext
    // but the `get` is the HTTP verb, not part of the path. A literal
    // `/getAddOnContext` returns a generic HTML 404 from Google's front end.
    const base =
      `${CLASSROOM_API}/courses/${encodeURIComponent(courseId)}` +
      `/${itemType}/${encodeURIComponent(itemId)}/addOnContext`;
    // Iframe-dependent query params: `addOnToken` is present ONLY in the
    // discovery / link-upgrade iframes; `attachmentId` is REQUIRED for every
    // other iframe (student view, teacher view, student-work review). Sending
    // neither yields a 400 "Attachment ID must be specified." Pass whichever
    // the caller has.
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
        // Lean diagnostic: the upstream status + which iframe token we sent is
        // enough to tell the failure modes apart (403 insufficient scope vs
        // Expired/InvalidAddOnToken vs 404 wrong item) without dumping Google's
        // full error body into logs.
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
      // Network failure / timeout / abort → treat as a failed launch
      // validation; the caller turns this into a clean 'unauthenticated'
      // error rather than an unhandled rejection.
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

  /**
   * Verify the access token's owner TEACHES a specific Google Classroom course.
   *
   * IMPORTANT — this does NOT use `courses.teachers.get`
   * (`GET .../teachers/me`): that method requires a roster/profile scope
   * (`classroom.rosters[.readonly]` / `classroom.profile.*`) which NONE of our
   * tokens carry (they hold `classroom.courses.readonly` + the add-on/coursework
   * scopes), so it returns **403 ACCESS_TOKEN_SCOPE_INSUFFICIENT for every
   * caller** — the root cause of the "Could not verify that you teach this
   * course (status 403)" failures in both linkClassroomCourse and
   * assignToClassroomV1. Instead we enumerate the caller's TAUGHT courses via
   * `courses.list?teacherId=me` — which IS covered by `classroom.courses.readonly`
   * (the exact call the dashboard course picker uses) — and check whether
   * `courseId` is among them. `teacherId=me` is teacher-specific, so a student
   * can't pass this gate (preserving the no-squatting invariant the link CF
   * relies on). State-agnostic via repeated `courseStates`
   * (ACTIVE/ARCHIVED/PROVISIONED).
   *
   * Return contract (callers map it to fail-closed semantics):
   *   - course found in the teacher's list → { ok: true,  status: 200, isTeacher: true }
   *   - list fully enumerated, not found    → { ok: true,  status: 200, isTeacher: false }
   *   - any non-2xx (401/403/5xx) / network / timeout
   *                                         → { ok: false, status,      isTeacher: false } (UNVERIFIABLE → fail closed)
   *
   * Seam so tests can stub it without a live Classroom call.
   */
  async verifyTeacherOfCourse(
    accessToken: string,
    courseId: string
  ): Promise<{ ok: boolean; status: number; isTeacher: boolean }> {
    let pageToken: string | undefined;
    let pages = 0;
    try {
      do {
        const qs = new URLSearchParams({ teacherId: 'me', pageSize: '100' });
        // State-agnostic: a teacher of an ACTIVE / ARCHIVED / PROVISIONED course
        // all verify. `courseStates` is repeatable.
        qs.append('courseStates', 'ACTIVE');
        qs.append('courseStates', 'ARCHIVED');
        qs.append('courseStates', 'PROVISIONED');
        if (pageToken) qs.set('pageToken', pageToken);
        const res = await fetch(`${CLASSROOM_API}/courses?${qs.toString()}`, {
          headers: bearer(accessToken),
          signal: AbortSignal.timeout(API_TIMEOUT_MS),
        });
        if (!res.ok) {
          // 401/403/5xx are UNVERIFIABLE → fail closed (never read as "not a
          // teacher"). A 403 here would mean the courses.readonly scope itself
          // is missing/ungranted.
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
      // Enumerated the caller's taught courses without a match → definitively
      // not a teacher of this course (the old 404 outcome).
      return { ok: true, status: 200, isTeacher: false };
    } catch (err) {
      // Network failure / timeout / abort → unverifiable; caller fails closed.
      console.warn(
        '[classroomAddon] verifyTeacherOfCourse fetch failed (network/timeout):',
        safeErr(err)
      );
      return { ok: false, status: 0, isTeacher: false };
    }
  },

  /**
   * Fetch a ClassLink class's students from OneRoster (district creds). Used by
   * the identity bridge to match a Classroom student's verified email →
   * sourcedId. Seam so tests can stub it without a live ClassLink call.
   */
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
        // A later page failing keeps the pages already fetched.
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
    // `null` for the PARTNER-FIRST flow: when our project created the parent
    // courseWork, Google requires NO addOnToken (the creating projects match).
    // The student-initiated discovery flow still passes its real iframe token.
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

  /**
   * Eligibility probe for the partner-first add-on flow:
   * `GET /v1/userProfiles/me:checkUserCapability?capability=…&previewVersion=…`.
   * Returns `allowed: true|false` when Classroom gives a DEFINITIVE answer, or
   * `allowed: null` (with `ok: false`) for any non-2xx / network / preview-off
   * outcome — the caller treats null OPTIMISTICALLY (every current Orono GC
   * teacher already holds the add-on license) but guards with a fallback.
   */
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

  /**
   * `POST /v1/courses/{courseId}/courseWork` — create the PARENT assignment
   * (partner-first). Requires the `classroom.coursework.students` scope. Returns
   * the new courseWork id (the `itemId` the add-on attachment is created under).
   */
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

  /**
   * `PATCH /v1/courses/{courseId}/courseWork/{id}?updateMask=materials` — the
   * safety-net used to convert an empty graded shell into a working redirect
   * assignment when an add-on attachment couldn't be created (ineligible teacher
   * the capability probe missed). Best-effort; the caller logs on failure.
   */
  async patchCourseWorkMaterials(
    accessToken: string,
    courseId: string,
    courseWorkId: string,
    materials: CourseWorkLinkMaterial[]
  ): Promise<{ ok: boolean; status: number }> {
    const url =
      `${CLASSROOM_API}/courses/${encodeURIComponent(courseId)}` +
      `/courseWork/${encodeURIComponent(courseWorkId)}?updateMask=materials`;
    try {
      const res = await fetch(url, {
        method: 'PATCH',
        headers: { ...bearer(accessToken), 'Content-Type': 'application/json' },
        body: JSON.stringify({ materials }),
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
      if (!res.ok) {
        console.warn(
          `[assignToClassroom] courseWork.patch materials ${res.status}`
        );
        return { ok: false, status: res.status };
      }
      return { ok: true, status: res.status };
    } catch (err) {
      console.warn(
        '[assignToClassroom] courseWork.patch materials failed:',
        safeErr(err)
      );
      return { ok: false, status: 0 };
    }
  },

  /**
   * PATCH the DRAFT grade on an add-on student submission. This sets
   * `pointsEarned` on the add-on submission only (a DRAFT grade in Classroom) —
   * it does NOT publish to the gradebook, which is the safe, non-destructive
   * behavior: the teacher still reviews/returns. `updateMask=pointsEarned`
   * scopes the PATCH to that single field.
   */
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

  /**
   * Resolve a student's PARENT courseWork `studentSubmissions` id from their
   * opaque Google `userId` (the `sub` persisted at handshake). Used ONLY by the
   * FINAL-grade push: the add-on `submissionId` drives the DRAFT pointsEarned
   * path, but `courses.courseWork.studentSubmissions.patch`/`.return` need the
   * courseWork submission id — a different resource the docs don't guarantee
   * equals the add-on id. The partner-first teacher OWNS this courseWork, so
   * `studentSubmissions.list?userId=<id>` (covered by `classroom.coursework.students`)
   * returns exactly their submission. Also returns `state` so the caller can
   * decide whether `.return` (which requires TURNED_IN) is worth attempting.
   * Returns `submissionId: null` when the student has no submission yet (→ skip).
   */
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

  /**
   * Set BOTH the draft and assigned grade on a PARENT courseWork submission
   * (`updateMask=draftGrade,assignedGrade`) — `assignedGrade` is the value that
   * lands in the teacher's gradebook. Requires `classroom.coursework.students`
   * (the assign flow already declares + requests it). Separate from the add-on
   * `pointsEarned` PATCH, which only sets a draft on the add-on submission.
   */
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

  /**
   * RETURN a courseWork submission so the assigned grade is released to the
   * student (`studentSubmissions:return`). Best-effort: Classroom only allows a
   * return once the work is TURNED_IN, which an add-on assignment may never be —
   * so the caller treats a failure here as non-fatal (the assignedGrade set
   * above already lands the gradebook value; the return just surfaces it to the
   * student). Requires `classroom.coursework.students`.
   */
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
        // Logged at info level: a not-TURNED_IN return failure is expected for
        // add-on assignments and is non-fatal (the assignedGrade still landed).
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

/** The Firebase caller's claims this file reads when binding a Google token to its owner. */
interface GoogleTokenCaller {
  token?: {
    email?: unknown;
    firebase?: { identities?: Record<string, unknown> };
  };
}

/** Refuses a Google token not issued to SpartBoard's OAuth client, or not the Firebase caller's own account. */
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
    // 1. Trust anchor: confirm the launch + role via getAddOnContext. The
    //    student VIEW iframe carries an `attachmentId` (no addOnToken), and
    //    getAddOnContext requires it — forward it.
    const ctxResult = await classroomAddonNet.fetchAddOnContext(
      accessToken,
      courseId,
      itemType,
      itemId,
      undefined,
      attachmentId || undefined
    );
    if (!ctxResult.ok || !ctxResult.context) {
      // 401/403 → bad/expired access token; other non-2xx → bad launch. The
      // upstream status is logged in fetchAddOnContext; surface it here too so
      // the failure mode is visible client-side.
      throw new HttpsError(
        'unauthenticated',
        `Could not validate the Classroom launch (getAddOnContext → ${ctxResult.status}).`
      );
    }
    const ctx = ctxResult.context;
    const isTeacher = !!ctx.teacherContext;
    const isStudent = !!ctx.studentContext;
    const submissionId = ctx.studentContext?.submissionId ?? '';

    // Mint a studentRole token ONLY for a student launch. Never infer role
    // from a query param; a teacher who opens the student route gets no token.
    if (!isStudent) {
      return {
        role: isTeacher ? ('teacher' as const) : ('unknown' as const),
        studentRole: false,
      };
    }
    if (!submissionId) {
      // Student context without a submissionId shouldn't happen on the student
      // view; guard so we never key a response doc on an empty id.
      throw new HttpsError(
        'failed-precondition',
        'No submissionId in the student launch context.'
      );
    }

    // 2. Resolve org from the VERIFIED Google identity (read transiently from
    //    userinfo — never persisted; PII gate). Never trust a client-supplied
    //    email for the org gate.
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

    // 3. ClassLink identity bridge (best-effort). If this Google course is
    //    linked to a ClassLink class, resolve the student's OneRoster sourcedId
    //    by their VERIFIED email and mint the SAME uid as their ClassLink SSO
    //    login (HMAC("sid:"+sourcedId)) + the real ClassLink classId — so the
    //    existing getPseudonymsForAssignmentV1 monitor resolves their real name
    //    (still PII-free: email is used transiently, only the pseudonym
    //    persists). If anything is missing/unmatched, fall back to a Google-sub
    //    pseudonym scoped to the Google courseId — works, but nameless.
    let uid: string | null = null;
    let classIds: string[] = [`classroom:${courseId}`];
    // Transient display name for the results watermark. Roster-resolved name
    // (ClassLink givenName/familyName) is preferred; the Google userinfo name is
    // the fallback. Returned to the student's OWN client only — never persisted
    // (the claims + grade-sync key stay nameless, preserving the PII gate).
    let displayName: string | null = null;
    // The teacher who linked this course owns the OFFLINE Google creds the
    // grade-passback push uses. Captured here (PII-free — it's a Firebase uid)
    // so it can be persisted alongside the grade-sync key.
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
          // Carry BOTH the ClassLink sourcedId (so the monitor name pipeline and
          // any regular-SSO roster-mate resolve against the same class) AND the
          // courseId-scoped id. The class-gate (firestore.rules) authorizes a
          // response when the session's classIds and the token's classIds
          // overlap; keeping `classroom:<courseId>` on every Classroom token
          // guarantees that overlap for ANY Classroom-verified course member —
          // even one the assignment targeted only by courseId (e.g. it was
          // attached before the course was linked) — honoring the "a bridge
          // failure must NEVER block the student" invariant below.
          classIds = [link.classlinkClassId, `classroom:${courseId}`];
          // Roster-resolved name for the watermark (transient; not persisted).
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
      // A bridge failure must NEVER block the student from taking the quiz —
      // fall back to the nameless pseudonym path.
      console.warn(
        '[classroomAddonLoginV1] ClassLink bridge failed; falling back:',
        safeErr(err)
      );
    }

    // Fallback: deterministic Google-sub pseudonym, namespaced `classroom-sub:`
    // so it can never collide with a ClassLink sourcedId-derived uid.
    //
    // BY-DESIGN LIMITATION (identity continuity): the student's uid is derived
    // from whichever identity wins above — their OneRoster `sourcedId` when the
    // bridge matches, else their Google `sub`. The Google `sub` is stable for the
    // life of the account, but the bridge MATCH keys on the VERIFIED email. If a
    // student's ClassLink/Google email changes (rename, marriage, re-enrollment)
    // AFTER they completed a quiz, a later launch can resolve to a DIFFERENT
    // `sourcedId` (or fall through to the sub path), minting a new uid. Because
    // the quiz response doc is keyed by that uid, prior responses are orphaned
    // under the old uid — they are not lost, but the new session won't see them
    // and the monitor shows the student twice. This is rare and accepted: the
    // alternative (persisting an email→uid map) would put PII at rest, violating
    // the PII gate. Maintainers chasing a "duplicate student / missing prior
    // attempt" report after a roster email change should look here first.
    if (!uid) {
      uid = CryptoJS.HmacSHA256(
        `classroom-sub:${info.sub}`,
        hmacSecret
      ).toString(CryptoJS.enc.Hex);
    }
    // Fall back to the Google userinfo name when the roster bridge didn't
    // resolve one (unlinked course, or student not in the OneRoster roster).
    if (!displayName && typeof info.name === 'string') {
      displayName = info.name.trim() || null;
    }

    // 3b. Persist the PII-free grade-sync key so a later completion can push a
    //     grade back to Classroom WITHOUT a teacher present. Keyed by the
    //     student PSEUDONYM (the HMAC uid that also keys the quiz response doc),
    //     one sub-doc per Classroom submission. Fields are all opaque
    //     Classroom/Firebase/Google IDS — NO name or email is ever written here
    //     (the PII gate). Best-effort: a write failure must not block the
    //     student from taking the quiz.
    //
    //     `googleUserId` (the verified Google account `sub`, an opaque numeric id
    //     — never a name/email) is captured so the FINAL-grade push can resolve
    //     this student's PARENT courseWork `studentSubmissions` id via
    //     `userId=<googleUserId>` (the add-on `submissionId` is the add-on
    //     submission, which only drives the DRAFT pointsEarned path). The teacher
    //     who owns the partner-first courseWork lists by this id, then patches
    //     assignedGrade + returns — the documented way to land a final gradebook
    //     grade, with no extra student-side scope.
    try {
      await db
        .doc(`${GRADE_SYNC_COLLECTION}/${uid}/submissions/${submissionId}`)
        .set(
          {
            courseId,
            itemId,
            attachmentId: attachmentId || null,
            submissionId,
            // Opaque Google account id (sub) — resolves the parent courseWork
            // submission for the final-grade push. Not a name/email (PII gate).
            googleUserId: info.sub,
            // Whoever linked the course owns the offline creds for the push.
            teacherUid: linkTeacherUid,
            updatedAt: Date.now(),
          },
          { merge: true }
        );
    } catch (err) {
      // BY-DESIGN LIMITATION (best-effort persistence): this write is the ONLY
      // record linking the student's pseudonym to their Classroom submissionId.
      // We swallow the error so a transient Firestore hiccup at login never
      // blocks the student from taking the quiz. The downstream cost is silent
      // and deferred: with no key persisted, a later teacher grade push has
      // nothing to resolve and reports this student as 'no matching submission'
      // (see resolveGradeSyncEntry / pushClassroomGradesForAssignment). The
      // student is NOT graded until they relaunch the attachment (which retries
      // this write) and the teacher re-pushes. The tagged marker below lets ops
      // alert on the write-failure RATE — a spike means many students will fail
      // to grade-sync until they relaunch, even though logins look healthy.
      console.warn(
        '[classroomAddonLoginV1] grade_sync_key_persist_failed (non-fatal):',
        safeErr(err)
      );
    }

    // 4. Mint the same claim shape as studentLoginV1 / pinLoginV1.
    let customToken: string;
    try {
      customToken = await admin.auth().createCustomToken(uid, {
        studentRole: true,
        orgId,
        classIds,
        firstName: studentFirstName(info.given_name, info.name),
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
      // Transient watermark label for the student's own results view. Omitted
      // when neither the roster nor userinfo yielded a name.
      ...(displayName ? { displayName } : {}),
    };
  }
);

/**
 * createClassroomAttachment — teacher-discovery spike. Called from the
 * Attachment Setup (discovery) iframe with the teacher's OAuth access token.
 * Confirms via `getAddOnContext` that the launch is a TEACHER, then creates an
 * add-on attachment whose student/teacher view URIs point back at SpartBoard.
 * View URIs are derived from a SERVER-validated origin, never trusted blindly
 * from the client (mirrors the ALLOWED_ORIGINS gate).
 */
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
    // Runner discriminator: absent → 'quiz' (back-compat). Any value other than
    // the two known runners is rejected rather than silently treated as quiz.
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
    // The discovery iframe always carries an addOnToken; create needs it.
    if (!addOnToken) {
      throw new HttpsError('invalid-argument', 'addOnToken is required.');
    }
    // The view URIs are built from this origin, so it must be one of ours —
    // never relay an arbitrary client-supplied origin into a stored URI.
    if (!origin || !isAllowedOrigin(origin)) {
      throw new HttpsError('invalid-argument', 'origin is missing or invalid.');
    }
    await assertOwnGoogleToken(
      accessToken,
      request.auth,
      'createClassroomAttachment'
    );

    // Build the runner-specific content query shared by BOTH view URIs. Each
    // identifier is embedded verbatim into the stored URI, so each is
    // charset-constrained — never relay arbitrary client text into a stored URI.
    // Shared with assignToClassroomV1 so both flows mint identical launch URIs.
    const contentQuery = buildRunnerContentQuery(kind, quizCode, sessionId);
    const studentViewUri = `${origin}/classroom-addon/student?${contentQuery}`;
    // The teacher view carries the SAME content ref so, when a teacher opens the
    // attachment, the iframe can resolve the session and render the grading view
    // in-place (no round-trip to the SpartBoard dashboard).
    const teacherViewUri = `${origin}/classroom-addon/teacher?${contentQuery}`;

    // Title is display-only; cap length and fall back to a sensible default.
    const title = (rawTitle || 'SpartBoard activity').slice(0, 200);

    // Grade-passback point value. Only courseWork items support graded student
    // work, so we only attach grade-sync fields for courseWork. A supplied
    // maxPoints must be a positive integer; otherwise default to 100. Coerce
    // with Number() first so a stringified number from a client (e.g. "20")
    // isn't silently dropped to the default (which would mismatch the scale).
    const coercedMaxPoints = Number(data.maxPoints);
    const suppliedMaxPoints =
      data.maxPoints !== undefined &&
      data.maxPoints !== null &&
      Number.isFinite(coercedMaxPoints) &&
      coercedMaxPoints > 0
        ? Math.floor(coercedMaxPoints)
        : DEFAULT_MAX_POINTS;

    // Trust anchor: confirm the launch context (passing the addOnToken, which
    // is required in the discovery iframe).
    const ctxResult = await classroomAddonNet.fetchAddOnContext(
      accessToken,
      courseId,
      itemType,
      itemId,
      addOnToken
    );
    if (!ctxResult.ok || !ctxResult.context) {
      // The upstream status is logged in fetchAddOnContext; surface it here too
      // so the failure mode (scope vs token vs item) is visible client-side.
      throw new HttpsError(
        'unauthenticated',
        `Could not validate the Classroom launch (getAddOnContext → ${ctxResult.status}).`
      );
    }
    // Only a TEACHER launch may create an attachment. Never infer role from a
    // query param; a student who reaches this route gets no attachment.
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
    // Make the attachment grade-sync capable. `maxPoints` is invalid without
    // `studentWorkReviewUri`, so they're added together. The review URI is the
    // TEACHER grading route (same as teacherViewUri) — NOT the student view:
    // Classroom opens studentWorkReviewUri when a teacher clicks an individual
    // student's submitted work, so it must land on the grader, not the student
    // runner (which would see a teacher launch, mint no student token, and loop
    // back to the sign-in screen). Only courseWork supports graded student work.
    //
    // BOTH the quiz AND video-activity courseWork runners are grade-sync
    // capable: Classroom grade push is wired for each (the teacher monitor for
    // each runner drives pushClassroomGradesForAssignment), so each gradeable
    // slot is actually filled.
    if (itemType === 'courseWork') {
      body.studentWorkReviewUri = { uri: teacherViewUri };
      body.maxPoints = suppliedMaxPoints;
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

    // The due date is intentionally NOT synced here. An add-on cannot set the
    // parent assignment's due date — Google restricts courses.courseWork.patch
    // to the developer project that CREATED the coursework, and add-on
    // attachments live under coursework the teacher created in Classroom's own
    // composer (→ PERMISSION_DENIED). The teacher sets the due date once, in
    // that composer (the screen this add-on iframe is embedded in).
    return { attachmentId: createResult.id };
  }
);

/** Teacher discovery, before a session exists: proves a teacher launch and returns the class ids that session may target. */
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
    // A linked ClassLink class counts only when it is on the caller's own list, once they have one.
    const linkedOk = verified
      ? verified.has(String(linked))
      : MISSING_LIST_ALLOWS;
    const classIds =
      typeof linked === 'string' && linked && linkedOk
        ? [linked, courseClassId]
        : [courseClassId];
    return { classIds };
  }
);

/**
 * assignToClassroomV1 — the TEACHER-INITIATED ("partner-first") assign flow,
 * called from the SpartBoard dashboard (NOT inside a Classroom iframe). Inverts
 * the student-initiated add-on: instead of attaching to a courseWork the teacher
 * built in Classroom's composer, SpartBoard CREATES the courseWork itself, then
 * attaches its own add-on to it.
 *
 * Why this unlocks the due date: Google restricts `courses.courseWork.patch`
 * (and create-time due dates) to the project that CREATED the courseWork. In the
 * student-initiated flow the teacher's composer owns it → PERMISSION_DENIED (see
 * createClassroomAttachment's due-date comment). Here SpartBoard owns it, so it
 * sets `dueDate`/`dueTime` at create time.
 *
 * Two integrity gates, both fail-closed:
 *   1. The caller owns the SpartBoard session being assigned
 *      (`{quiz|video_activity}_sessions/{sessionId}.teacherUid === auth.uid`).
 *   2. The caller teaches the Google course (`verifyTeacherOfCourse`, same trust
 *      anchor as linkClassroomCourse).
 *
 * Eligibility: `checkUserCapability(CREATE_ADD_ON_ATTACHMENT)`. allowed===false →
 * the documented ineligible path (a plain Link-Material redirect, no embedded
 * grade passback). allowed null/unknown → treated as eligible (Orono optimism)
 * with an attachment-failure → Link-Material safety net.
 *
 * Grade passback then works UNCHANGED: the add-on attachment carries `maxPoints`
 * + `studentWorkReviewUri`, so pushClassroomGradesForAssignment PATCHes its
 * studentSubmissions exactly as it does for a student-initiated attachment. This
 * CF ensures `classroom_course_links/{courseId}.teacherUid` so that push is
 * authorized for the assigning teacher.
 *
 * SECURITY NOTE: requesting the `classroom.coursework.students` scope this flow
 * relies on must be DECLARED on the Workspace Marketplace listing first — an
 * undeclared restricted scope reproduces the org-wide "Account Restricted"
 * sign-in outage. The dashboard entry point is gated behind CLASSROOM_ASSIGN_ENABLED
 * (currently ON, admin-only via CLASSROOM_ASSIGN_ADMIN_ONLY) — the scope is
 * declared on the listing; flipping the flag OFF is the one-line rollback.
 */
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

    // The session-ownership gate keys off the authenticated caller, never the
    // client payload.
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
    // sessionId is ALWAYS required — it's the doc we verify the caller owns (and
    // for VA, the studentView discriminator). Same charset as a Firestore id.
    if (!sessionId || !/^[A-Za-z0-9_-]{1,128}$/.test(sessionId)) {
      throw new HttpsError(
        'invalid-argument',
        'sessionId is required and malformed.'
      );
    }

    // Build the runner content query (validates the per-kind identifier). Shared
    // with createClassroomAttachment so student launch URIs stay identical.
    const contentQuery = buildRunnerContentQuery(kind, quizCode, sessionId);
    const studentViewUri = `${origin}/classroom-addon/student?${contentQuery}`;
    const teacherViewUri = `${origin}/classroom-addon/teacher?${contentQuery}`;

    // The plain (non-iframe) launch URL for the ineligible Link-Material path —
    // the canonical join URL each runner already uses on the dashboard.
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

    // maxPoints coercion mirrors createClassroomAttachment (a stringified number
    // from the client isn't dropped to the default).
    const coercedMaxPoints = Number(data.maxPoints);
    const maxPoints =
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

    // GATE 1 — the caller owns the SpartBoard session being assigned. Closes the
    // hole where a teacher could wire their Google course to another teacher's
    // quiz/VA session.
    const sessionCollection =
      kind === 'va' ? 'video_activity_sessions' : 'quiz_sessions';
    const sessionSnap = await db.doc(`${sessionCollection}/${sessionId}`).get();
    const sessionData = sessionSnap.exists
      ? (sessionSnap.data() as { teacherUid?: string; classIds?: string[] })
      : null;
    if (!sessionData || sessionData.teacherUid !== callerUid) {
      throw new HttpsError(
        'permission-denied',
        'You can only assign a SpartBoard session that you own.'
      );
    }

    // Item D — unify class↔course: the SpartBoard assignment already targets a
    // ClassLink class, so capture it on the course link below. This (a) lets the
    // student-identity bridge resolve real names for a course first linked via
    // assign — previously it only got `teacherUid`, so names stayed blank — and
    // (b) enables a reverse lookup (classlinkClassId → googleCourseId) so future
    // assigns can auto-target the course instead of re-asking. The assignment's
    // `classIds` are ClassLink class sourcedIds; synthetic LMS-prefixed entries
    // (`classroom:<courseId>` student-token entries, `schoology:<contextId>` LTI
    // contexts) are NOT real ClassLink ids and are filtered out — capturing one
    // as the link's classlinkClassId would mis-key the OneRoster name bridge.
    //
    // ONLY a single-section assignment is captured: a multi-period assign carries
    // several ClassLink sections but the teacher picks ONE Google course, so
    // there is no non-arbitrary class→course mapping — guessing `classIds[0]`
    // would mis-key the name bridge AND could leave the OTHER section's students
    // unable to pass the class gate. Multi-section stays unlinked (the existing
    // nameless path); the per-section mapping is Item D part 2's job.
    const realClasslinkClassIds = (sessionData.classIds ?? []).filter(
      (id) =>
        typeof id === 'string' &&
        id &&
        !id.startsWith('classroom:') &&
        !id.startsWith('schoology:')
    );
    const sessionClasslinkClassId =
      realClasslinkClassIds.length === 1 ? realClasslinkClassIds[0] : null;

    // GATE 2 — the caller teaches the Google course. Fail CLOSED on any
    // UNVERIFIABLE outcome (network/timeout/401/403/5xx); never create on a token
    // we couldn't get a definitive teacher answer for.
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

    // Eligibility for partner-first add-on attachments. Only a DEFINITIVE
    // `allowed: false` routes to the ineligible (Link-Material) path; an unknown
    // result is treated optimistically (with the attachment-failure net below).
    const capability = await classroomAddonNet.checkUserCapability(
      accessToken,
      'CREATE_ADD_ON_ATTACHMENT'
    );
    const eligible = capability.allowed !== false;

    // Create the parent courseWork (the assignment shell). PUBLISHED →
    // immediately visible to students; ALL_STUDENTS → assigned to the whole class.
    const courseWorkBody: CourseWorkBody = {
      title,
      description,
      workType: 'ASSIGNMENT',
      state: 'PUBLISHED',
      maxPoints,
      assigneeMode: 'ALL_STUDENTS',
    };
    if (due) {
      courseWorkBody.dueDate = due.dueDate;
      courseWorkBody.dueTime = due.dueTime;
    }
    if (!eligible) {
      // Ineligible teacher → the redirect model: carry the plain launch link as
      // a Material (no add-on, no embedded grade passback).
      courseWorkBody.materials = [{ link: { url: studentLinkUrl, title } }];
    }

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
    const courseWorkId = cwResult.id;

    let attachmentId: string | null = null;
    let mode: 'addon' | 'link' = eligible ? 'addon' : 'link';

    if (eligible) {
      const attachmentBody: AddOnAttachmentBody = {
        title,
        teacherViewUri: { uri: teacherViewUri },
        studentViewUri: { uri: studentViewUri },
        // studentWorkReviewUri + maxPoints make the attachment grade-sync capable
        // (the review URI is the TEACHER grader, not the student runner).
        studentWorkReviewUri: { uri: teacherViewUri },
        maxPoints,
      };
      // PARTNER-FIRST: no addOnToken — SpartBoard's project created the parent
      // courseWork, so the creating projects match and Google requires none.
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
        // Optimistic-eligibility miss (teacher actually unlicensed): don't leave
        // an empty graded shell — patch in the plain launch link so the teacher
        // still has a working redirect assignment, and report the degraded mode.
        console.warn(
          '[assignToClassroom] add-on attachment failed; falling back to Link Material. status:',
          attach.status
        );
        await classroomAddonNet.patchCourseWorkMaterials(
          accessToken,
          courseId,
          courseWorkId,
          [{ link: { url: studentLinkUrl, title } }]
        );
        mode = 'link';
      }
    }

    // Ensure the course→teacher link so the existing grade-push CF (gated on
    // classroom_course_links/{courseId}.teacherUid === caller) authorizes this
    // teacher, AND capture the ClassLink class (Item D) so names resolve + a
    // future reverse lookup can auto-target the course. Only the add-on path
    // needs it (the link/redirect model has no embedded grade passback). A link
    // owned by a DIFFERENT teacher is never re-pointed (preserves the no-hijack
    // invariant from linkClassroomCourse), and an EXISTING `classlinkClassId` is
    // never overwritten (a Sidebar-established roster link wins — we only fill
    // the gap when it's missing) so assign can't silently re-route a course.
    if (mode === 'addon') {
      // Capture the session's class only when it is on the caller's own verified list.
      // A failed list read keeps the assign (the courseWork already exists) and drops the class.
      const classIsVerified = sessionClasslinkClassId
        ? await unverifiedClassIds(db, callerUid, [sessionClasslinkClassId])
            .then((ids) => ids.length === 0)
            .catch(() => false)
        : false;
      const linkClasslinkClassId = classIsVerified
        ? sessionClasslinkClassId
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
            // A co-teacher already owns the link → leave it untouched; grade push
            // stays gated to the original linker.
            return;
          }
          const patch: Record<string, unknown> = {
            teacherUid: callerUid,
            updatedAt: Date.now(),
          };
          // Fill the roster link only when missing — never clobber a class the
          // teacher set in the Sidebar (which could re-route the name bridge).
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

/**
 * linkClassroomCourse — server-gated creator of
 * `classroom_course_links/{courseId}`, called from the SpartBoard dashboard's
 * "Link to Google Classroom" flow (NOT inside a Classroom iframe, so there's no
 * getAddOnContext launch to lean on — the trust anchor is a server-side
 * Classroom course-list check instead).
 *
 * WHY THIS EXISTS: the link doc maps a Google courseId → a ClassLink section,
 * and `classroomAddonLoginV1` mints every student's class-gate `classIds` from
 * whatever class this doc names. Firestore rules can only check
 * `teacherUid == auth.uid`; they CANNOT verify the caller actually teaches the
 * Google course. So a client `create` let any authed user squat ANY courseId
 * (first-write-wins → mis-route a victim course's students AND lock the real
 * teacher out, since `update` requires the existing teacherUid). The rules now
 * block client writes; this CF is the only writer.
 *
 * TRUST ANCHOR: a server-side `verifyTeacherOfCourse` check — it enumerates
 * `courses.list?teacherId=me` (covered by `classroom.courses.readonly`) and
 * looks for the exact courseId, rather than `courses.teachers.get`/`teachers/me`
 * (which 403s on the scopes these tokens carry — see that seam's note). A
 * forged/borrowed courseId simply isn't in the caller's list → denied; the check
 * is state-agnostic (ACTIVE/ARCHIVED/PROVISIONED). Any UNVERIFIABLE outcome
 * (401/403/5xx/network) → fail closed (never link). `teacherUid` is taken from
 * `request.auth.uid` (never the client). An existing link owned by a DIFFERENT
 * teacher is never overwritten (`already-exists`), preserving the no-hijack
 * invariant.
 */
export const linkClassroomCourse = onCall(
  {
    secrets: [GOOGLE_OAUTH_CLIENT_ID],
    memory: '256MiB',
    // Public IAM invoker like the other add-on callables: the Firebase Auth
    // check happens IN the callable framework (the ID token is in the request),
    // not at the IAM layer, so the endpoint must be reachable. Auth is still
    // enforced below — an unauthenticated caller is rejected before any work.
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
  },
  async (request) => {
    await assertViewAsAllowed(request);
    const data = (request.data ?? {}) as LinkClassroomCourseData;

    // teacherUid comes from the authenticated caller, never the client payload.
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
    // Link payload. classlinkClassId/OrgId are null for a roster with no
    // ClassLink linkage (it still links to the Google course by id); rosterId
    // ties the link back to the SpartBoard roster the teacher chose.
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
    // TRUST ANCHOR: prove the caller teaches this Google course via
    // verifyTeacherOfCourse (courses.list?teacherId=me). Fail CLOSED on any
    // UNVERIFIABLE outcome (network/timeout/401/403/5xx) — never link on a token
    // we couldn't get a
    // definitive answer for.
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
      // 404 → the caller is DEFINITIVELY not a teacher of this course. Opaque on
      // purpose: don't reveal whether the course exists to someone who doesn't
      // teach it.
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

    // TOCTOU FIX: run the no-hijack check + write inside a single transaction.
    // The old read-then-write was not atomic, so two co-teachers clicking "Link"
    // on the SAME never-linked course within the same window could BOTH pass the
    // "exists?" check and write (last-writer-wins). It was benign (both racers
    // still cleared teacher-verification above, so a non-teaching squatter could
    // never win — it only decided which authorized co-teacher owned the link),
    // but the transaction makes it deterministic: the read locks the doc, so the
    // first writer commits the create and the second's read now sees it and is
    // either merged (same teacher) or rejected with `already-exists` (a different
    // teacher). Teacher verification stays OUTSIDE the transaction — it's a
    // network call, and the transaction body may be retried on contention.
    await db.runTransaction(async (tx) => {
      const existing = await tx.get(ref);
      if (existing.exists) {
        const prior = existing.data() as CourseLink;
        if (
          typeof prior?.teacherUid === 'string' &&
          prior.teacherUid &&
          prior.teacherUid !== callerUid
        ) {
          // A co-teacher may also genuinely teach this course, but silently
          // re-pointing an existing link would re-route the original teacher's
          // students. Preserve the no-hijack invariant — the EXPLICIT correction
          // path for a stale/wrong link is `unlinkClassroomCourse`.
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

      // Admin SDK write — bypasses the now read-only client rules. createdAt is
      // set only on first create; merge:true preserves it (and any other fields)
      // on a same-teacher re-link (e.g. the owner correcting the rosterId).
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

/**
 * unlinkClassroomCourse — server-gated REMOVER of
 * `classroom_course_links/{courseId}`, the correction path the squatting fix
 * deliberately left out. The rules block client deletes and there was no delete
 * CF, so a wrong mapping (a wrong `rosterId`, or a teacher who LEFT the district)
 * was permanent without direct Firestore Console access — and
 * `linkClassroomCourse`'s `already-exists` guard blocks even a legitimate
 * co-teacher from re-pointing it. This CF clears the link so it can be recreated
 * cleanly through `linkClassroomCourse` (which then stamps a fresh owner). The
 * common "wrong rosterId, same teacher" fix doesn't even need this — the owner
 * just re-links the correct roster (the same-teacher merge updates `rosterId`).
 *
 * TRUST ANCHOR: identical to `linkClassroomCourse` — a server-side
 * `verifyTeacherOfCourse` check (enumerates `courses.list?teacherId=me`, covered
 * by `classroom.courses.readonly`). Only a VERIFIED teacher of the
 * Google course may unlink it; any upstream/verification error fails CLOSED
 * (never deletes on an unverifiable token). `request.auth.uid` is the only
 * identity source. Never a client-direct delete.
 *
 * CO-TEACHER TAKEOVER — DOCUMENTED DECISION: a verified teacher of the course
 * who is NOT the current owner (e.g. cleaning up after a colleague left the
 * district) IS permitted to remove the link. This is the deliberate escape
 * hatch the `linkClassroomCourse` no-hijack guard intentionally lacks, and it's
 * safe because:
 *   - it is still gated on SERVER-side teaching verification, so a non-teacher
 *     can NEVER reach the delete (the squatting-fix invariant holds);
 *   - removal is an EXPLICIT, destructive action on the SAME course the caller
 *     provably teaches — NOT a silent re-point during the normal link flow; and
 *   - it only DELETES; it never assigns ownership to the caller. Re-linking goes
 *     back through `linkClassroomCourse`, which re-runs verification and stamps a
 *     fresh `teacherUid`.
 * Each takeover (a different teacher's link being removed) is logged for the
 * audit trail. Restricting unlink to the owner ONLY would re-create the exact
 * "permanent stale link after a teacher leaves" gap this CF exists to close.
 */
export const unlinkClassroomCourse = onCall(
  {
    secrets: [GOOGLE_OAUTH_CLIENT_ID],
    memory: '256MiB',
    // Same public-IAM rationale as linkClassroomCourse: the Firebase Auth check
    // runs in the callable framework, not at IAM; auth is still enforced below.
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
  },
  async (request) => {
    await assertViewAsAllowed(request);
    const data = (request.data ?? {}) as UnlinkClassroomCourseData;

    // Identity comes from the authenticated caller, never the client payload.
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
    // TRUST ANCHOR: prove the caller teaches this Google course via
    // verifyTeacherOfCourse (courses.list?teacherId=me; mirrors
    // linkClassroomCourse). Fail CLOSED on any UNVERIFIABLE outcome
    // (network/timeout/401/403/5xx) — never unlink on a token we couldn't get a
    // definitive answer for.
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
      // Opaque on purpose: don't reveal whether the course exists to someone who
      // doesn't teach it.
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

    // Transactional read-then-delete so the removal is deterministic against a
    // concurrent link/unlink, and so we report whether a doc was actually
    // cleared. Idempotent: a missing link is a no-op (`removed: false`), never an
    // error — a double-click or stale UI shouldn't surface a failure.
    const removed = await db.runTransaction(async (tx) => {
      const existing = await tx.get(ref);
      if (!existing.exists) return false;
      const prior = existing.data() as CourseLink;
      const priorUid =
        typeof prior?.teacherUid === 'string' ? prior.teacherUid : '';
      if (priorUid && priorUid !== callerUid) {
        // Co-teacher takeover (see the documented decision above): a DIFFERENT
        // verified teacher of the SAME course is removing the link. Logged for
        // the audit trail.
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

/** Defensive cap on the batch size — a class is ≤ ~40 students; 500 is generous. */
const MAX_BATCH_GRADES = 500;

interface BatchGradeEntryInput {
  pseudonymUid?: unknown;
  pointsEarned?: unknown;
}

interface PushBatchData {
  courseId?: unknown;
  itemId?: unknown;
  attachmentId?: unknown;
  // Fresh `classroom.addons.teacher` access token minted by the teacher's
  // monitor at push time. Used directly for the DRAFT-grade PATCH.
  accessToken?: unknown;
  grades?: unknown;
  // Optional grade scale (the attachment's frozen maxPoints). When present, the
  // server clamps each pointsEarned to [0, maxPoints] as defense-in-depth
  // against a BUGGY client. The caller is the authorized teacher and supplies
  // both the points and this bound, so it is NOT a trust boundary — just a
  // sanity cap mirroring the client-side clamp in buildQuizClassroomGradeEntries.
  maxPoints?: unknown;
}

/** Per-entry outcome in the batch response. */
interface BatchGradeResult {
  pseudonymUid: string;
  ok: boolean;
  status?: number;
  reason?: string;
}

/** Resolved grade-sync key fields: the add-on submission id (DRAFT path) + the
 * student's opaque Google user id (FINAL path resolves the courseWork submission
 * by it). Either field may be null on an older key written before it existed. */
interface GradeSyncEntry {
  submissionId: string | null;
  googleUserId: string | null;
}

/**
 * Resolve a student's grade-sync entry from the persisted keys for ONE
 * attachment. Queries `classroom_grade_links/{pseudonymUid}/submissions` by
 * `attachmentId` (the key persisted during the student handshake), then verifies
 * courseId/itemId on the matched doc so a stale key from a different course/item
 * can never be used. Returns null when the student never opened the attachment
 * (→ skip, don't fail). PII-free: only opaque ids are read.
 */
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
  // Guard against a stale/cross-item key sharing the same attachmentId value.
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

/** Grades built server side from the gradebook final scores (AB-389). */
interface FinalScoreGrades {
  grades: BatchGradeEntryInput[];
  maxPoints: number;
  awaiting: number;
}

/** The caller must own the session and the attachment must be one of its links; the scale is the session's own. */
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

/**
 * pushClassroomGradesForAssignment — BATCH DRAFT-grade passback for one
 * Classroom-linked assignment. Called by the teacher's quiz / video-activity
 * monitor to publish every student's grade at once. The teacher is PRESENT (they
 * clicked "Push grades"), so the caller supplies a fresh `classroom.addons.teacher`
 * access token; this CF PATCHes the DRAFT grades with it directly. It resolves
 * each student's `submissionId` from the persisted grade-sync keys, then PATCHes
 * per student. A student who never opened the attachment is SKIPPED (no
 * submissionId) and a single upstream PATCH failure is recorded per-entry —
 * neither aborts the batch.
 *
 * (This replaces an earlier offline-token design that minted a STORED refresh
 * token server-side. That token was never provisioned by the normal sign-in or
 * Classroom-attach flows, so the push always failed with `needs-consent:
 * no-stored-token`. Since the teacher is present at push time, a live token is
 * both simpler and guaranteed to carry the add-on teacher scope.)
 *
 * Input (PII-free): { courseId, itemId, attachmentId, accessToken,
 *   grades: Array<{ pseudonymUid, pointsEarned }> }
 *
 * Security hardening: the caller MUST be the linking teacher. We read
 * `classroom_course_links/{courseId}` and require it exists AND
 * `request.auth.uid === link.teacherUid`. A missing link or a uid mismatch
 * (including an unauthenticated caller) → `permission-denied` — we deliberately
 * return the SAME error for "no link" and "wrong caller" so the response never
 * reveals whether a given course is linked. Only after this gate passes do we
 * issue any PATCH.
 */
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

    // Optional server-side clamp bound (defense-in-depth; see PushBatchData).
    // Absent/invalid → no upper clamp (Number.POSITIVE_INFINITY).
    const coercedMaxPoints = Number(data.maxPoints);
    const maxPointsCap = fromFinal
      ? fromFinal.maxPoints
      : data.maxPoints !== undefined &&
          data.maxPoints !== null &&
          Number.isFinite(coercedMaxPoints) &&
          coercedMaxPoints > 0
        ? Math.floor(coercedMaxPoints)
        : Number.POSITIVE_INFINITY;

    // SECURITY GATE: the caller must be the teacher who linked this course.
    // Read the course link and require an exact uid match. A missing link OR a
    // mismatch (incl. unauthenticated) → permission-denied, BEFORE any token
    // mint or PATCH.
    const callerUid = request.auth?.uid ?? '';
    const linkSnap = await db.doc(`classroom_course_links/${courseId}`).get();
    const link = linkSnap.exists ? (linkSnap.data() as CourseLink) : null;
    const teacherUid =
      typeof link?.teacherUid === 'string' ? link.teacherUid : '';
    if (!teacherUid || !callerUid || callerUid !== teacherUid) {
      // Observability for incident response: a denied push is either a missing
      // link (course never linked, or link deleted) or a teacher mismatch (the
      // caller is not the linking teacher — a possible abuse/probing attempt).
      // We log the caller uid + the deny reason so an audit can correlate who
      // attempted to push grades for a course they don't own. This is purely
      // observational; the gate logic above is unchanged — a denied caller still
      // PATCHes nothing. (callerUid/teacherUid are Firebase uids, not PII.)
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

    // The caller-supplied `accessToken` is the linking teacher's own fresh
    // `classroom.addons.teacher` token (minted by their monitor's GIS popup).
    // The security gate above already proved the caller IS that teacher, so we
    // PATCH with it directly — no stored/offline credential is involved.

    // Resolve + PATCH every student concurrently. Each entry has its own
    // try/catch so one student's failure —
    // or a student who never opened the attachment — is recorded per-entry and
    // never aborts the rest. Promise.all preserves input order, so `results`
    // lines up 1:1 with `grades`. MAX_BATCH_GRADES bounds the fan-out.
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
        // Clamp to the attachment scale when supplied (no-op when unbounded).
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
            // Student never opened the attachment → no Classroom submission to
            // grade. Skip, don't fail the batch.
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
          // A per-entry Firestore/lookup error must not abort the rest.
          console.warn(
            '[pushClassroomGradesForAssignment] entry failed (non-fatal):',
            safeErr(err)
          );
          return { pseudonymUid, ok: false, reason: 'lookup error' };
        }
      })
    );

    const pushed = results.filter((r) => r.ok).length;
    // A "skip" is the BENIGN case: the student never opened the attachment, so
    // there's no Classroom submission to grade against. Everything else that
    // isn't `ok` (an upstream PATCH error, a lookup error, a malformed entry) is
    // a real FAILURE the teacher should retry — never fold those into the
    // "not opened yet" count, which would report a failed push as a success.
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

/**
 * Benign per-entry skip reasons for the FINAL push — neither is a failure the
 * teacher should retry: the student either never opened the assignment (no
 * courseWork submission yet) or launched before the `googleUserId` capture
 * shipped (a relaunch fixes it). Everything else not-`ok` is a real failure.
 */
const FINAL_PUSH_BENIGN_SKIPS = new Set([
  'no matching submission',
  'needs relaunch',
]);

/**
 * pushClassroomFinalGradesForAssignment — BATCH FINAL grade passback for one
 * Classroom-linked assignment, powering "Publish = Push" (publishing scores in
 * SpartBoard also lands the grade in the Classroom gradebook). Unlike
 * `pushClassroomGradesForAssignment` (which sets a DRAFT via the add-on
 * `pointsEarned`), this sets the parent courseWork submission's
 * `draftGrade` + `assignedGrade` and RETURNS it — the documented way to land an
 * official gradebook grade. It works because the partner-first assign flow has
 * SpartBoard CREATE the courseWork, so the teacher (verified as the linking
 * teacher) may patch/return its submissions with a `classroom.coursework.students`
 * token (the same scope the assign flow already declares + requests).
 *
 * Per student: resolve the persisted `googleUserId` → look up THEIR parent
 * courseWork submission id (`studentSubmissions.list?userId=…`) → patch the
 * grade → best-effort `.return`. The add-on `submissionId` is deliberately NOT
 * reused here: it identifies the add-on submission, which Google's docs do not
 * guarantee equals the courseWork submission id.
 *
 * Failure isolation: one student's lookup/PATCH error never aborts the batch,
 * and a `.return` failure (add-on work is often never TURNED_IN, which `.return`
 * requires) is NON-fatal — the `assignedGrade` already landed the gradebook
 * value; the return only releases it to the student. Mirrors the draft CF's
 * `{ results, pushed, skipped, failed }` shape so the client seam is identical.
 *
 * Security: identical gate to the draft push — the caller MUST be the linking
 * teacher (`classroom_course_links/{courseId}.teacherUid === auth.uid`); a
 * missing link or uid mismatch → `permission-denied` before any PATCH.
 */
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

    // Unlike the DRAFT push (where maxPoints is an optional sanity cap), the
    // FINAL path writes an irreversible gradebook value, so a valid scale is
    // REQUIRED — we never want an un-clamped assignedGrade. Reject rather than
    // default to no ceiling.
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

    // SECURITY GATE: the caller must be the teacher who linked this course.
    // Same opaque error for "no link" and "wrong caller" (never reveal linkage).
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
            // Student never opened the attachment → nothing to grade. Skip.
            return {
              pseudonymUid,
              ok: false,
              reason: 'no matching submission',
            };
          }
          if (!keyEntry.googleUserId) {
            // Key predates the googleUserId capture → can't resolve the
            // courseWork submission. A relaunch re-writes the key. Benign skip.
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

          // Best-effort RETURN — releases the assignedGrade to the student.
          // `.return` ONLY succeeds on a TURNED_IN submission, and add-on work is
          // often never turned in, so we skip the (guaranteed-to-fail, log-noisy)
          // call unless the submission is actually TURNED_IN. Either way it's
          // non-fatal: the assignedGrade patched above already landed the
          // gradebook value; the return only surfaces it to the student.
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
