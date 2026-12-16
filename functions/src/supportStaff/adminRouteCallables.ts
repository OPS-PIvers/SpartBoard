// Callables and the nightly refresh for the support staff admin route (S7-S10, S13).
import {
  onCall,
  HttpsError,
  type CallableRequest,
} from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions';
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'crypto';
import type { Firestore } from 'firebase-admin/firestore';
import * as admin from '../firebaseAdmin';
import '../functionsInit';
import {
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
} from '../secrets';
import { ALLOWED_ORIGINS } from '../classlinkShared';
import { assertViewAsAllowed } from '../viewAsGuard';
import { IS_DEV_PROJECT } from '../devDriveWriteGuard';
import { isDistrictStaffEmail } from '../districtStaff';
import { readSyncSettings } from '../classlinkRosterSync';
import { mapWithConcurrency } from '../utils/mapWithConcurrency';
import { addLogEntry, assertSupportStaffFeature } from './grants';
import { compareLastFirst, lastFirst } from '../studentName.gen';
import {
  deleteCaseloadGrants,
  expandCaseload,
  liveAdminRouteDeps,
  readNoticeSetting,
  removeCaseload,
  respondToRequests,
  resolveAdminScope,
  scopeCovers,
  staffClassLinkStudents,
  withMockClasses,
  type AdminRouteDeps,
  type AdminScope,
  type CaseloadStudent,
} from './adminRoute';
import {
  SUPPORT_STAFF_CASELOAD_COLLECTION,
  SUPPORT_STAFF_GRANTS_COLLECTION,
  SUPPORT_STAFF_SETTINGS_DOC,
  schoolYearOf,
  supportStaffCaseloadId,
  type SupportStaffCaseloadEntry,
  type SupportStaffGrant,
  type SupportStaffRequestRow,
  type SupportStaffCaseloadRow,
  type SupportStaffCaseloadClass,
} from './shared.gen';

const SECRETS = [
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
];
const EMAIL_RE = /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/;
const MAX_SEARCH_RESULTS = 25;
const MAX_SUGGESTED = 300;
const MAX_LISTED = 500;
// A building admin's rows are filtered after the read, so one page scans a wider slice.
const MAX_SCANNED_FOR_BUILDING = 1000;
const LIST_READ_PAGE = 100;
// Firestore caps an `in` filter at 30 values.
const IN_CHUNK = 30;
// A building admin's list cursor is sealed, so it never names an entry outside their scope.
const CURSOR_TTL_MS = 15 * 60 * 1000;
const MAX_CURSOR_LENGTH = 2000;
// Save the nightly refresh's place this often, so a timeout never repeats the slice.
const SYNC_CHECKPOINT_EVERY = 50;
const MAX_RESPOND = 200;
// Leaves the rest of the 540 s timeout for the orphan sweep and saving the cursor.
const SYNC_BUDGET_MS = 7 * 60 * 1000;
// The orphan sweep stops here, 30 s before the timeout; the next night resumes after its last grant.
const ORPHAN_SWEEP_DEADLINE_MS = 510 * 1000;
const ORPHAN_SWEEP_PAGE = 300;
// Server-only: where the nightly refresh stopped, so the next night starts there.
const SYNC_RUNS_COLLECTION = 'support_staff_sync_runs';
const SYNC_CURSOR_DOC = 'caseload';
const ORPHAN_CURSOR_DOC = 'caseload-orphans';

let depsOverride: AdminRouteDeps | null = null;
/** Tests swap in fake ClassLink and Auth lookups. */
export function __setAdminRouteDeps(d: AdminRouteDeps | null): void {
  depsOverride = d;
}

function deps(): AdminRouteDeps {
  if (depsOverride) return depsOverride;
  const live = liveAdminRouteDeps(
    {
      classlinkClientId: CLASSLINK_CLIENT_ID.value(),
      classlinkClientSecret: CLASSLINK_CLIENT_SECRET.value(),
      tenantUrl: CLASSLINK_TENANT_URL.value(),
    },
    async (uid) => {
      try {
        const u = await admin.auth().getUser(uid);
        return u.email?.toLowerCase() ?? null;
      } catch (err) {
        // Only a missing account means "no teacher"; any other error must not prune.
        if ((err as { code?: unknown }).code === 'auth/user-not-found')
          return null;
        throw err;
      }
    }
  );
  return withMockClasses(admin.firestore(), live, IS_DEV_PROJECT);
}

/** A verified staff caller who passes the `support-staff` flag. */
async function staffCaller(
  db: Firestore,
  request: CallableRequest
): Promise<{ uid: string; email: string }> {
  if (!request.auth)
    throw new HttpsError('unauthenticated', 'Sign in required.');
  const t = request.auth.token;
  const email = typeof t.email === 'string' ? t.email.trim().toLowerCase() : '';
  if (!email || t.email_verified !== true || t.studentRole === true) {
    throw new HttpsError('permission-denied', 'Staff account required.');
  }
  await assertSupportStaffFeature(db, email, request.auth.uid);
  return { uid: request.auth.uid, email };
}

async function adminCaller(
  db: Firestore,
  request: CallableRequest
): Promise<{ email: string; scope: AdminScope }> {
  const { email } = await staffCaller(db, request);
  return { email, scope: await resolveAdminScope(db, email) };
}

const str = (v: unknown, max = 200): string =>
  typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : '';

function gradeOf(s: CaseloadStudent): string | null {
  return s.grades[0] ?? null;
}

/** Fetches a student the caller may act on, or throws. */
async function studentInScope(
  d: AdminRouteDeps,
  scope: AdminScope,
  sourcedId: string
): Promise<CaseloadStudent> {
  const student = await d.fetchStudent(sourcedId);
  if (!student) throw new HttpsError('not-found', 'Student not found.');
  if (!scopeCovers(scope, student)) {
    throw new HttpsError(
      'permission-denied',
      'Student is not in your building.'
    );
  }
  return student;
}

const callableOpts = {
  cors: ALLOWED_ORIGINS,
  secrets: SECRETS,
  invoker: 'public' as const,
  timeoutSeconds: 120,
};

export const findSupportStaffStudentsV1 = onCall(
  callableOpts,
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    const db = admin.firestore();
    const { scope } = await adminCaller(db, request);
    const query = str((request.data as { query?: unknown } | null)?.query, 60);
    if (query.length < 2) return { students: [] };
    const found = await deps().searchStudents(query);
    const students = found
      .filter((s) => scopeCovers(scope, s))
      .sort(compareLastFirst)
      .slice(0, MAX_SEARCH_RESULTS)
      .map((s) => ({
        sourcedId: s.sourcedId,
        name: lastFirst(s),
        grade: gradeOf(s),
      }));
    return { students };
  }
);

/** Staff first: the students in the staff member's own ClassLink classes, to pre-select them. */
export const suggestSupportStaffCaseloadV1 = onCall(
  callableOpts,
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    const db = admin.firestore();
    const { scope } = await adminCaller(db, request);
    const staffEmail = str(
      (request.data as { staffEmail?: unknown } | null)?.staffEmail,
      320
    ).toLowerCase();
    if (!EMAIL_RE.test(staffEmail))
      throw new HttpsError('invalid-argument', 'Enter a staff email.');
    const found = await staffClassLinkStudents(deps(), scope, staffEmail);
    if (!found) return { students: [], classLink: false };
    const students = found
      .sort(compareLastFirst)
      .slice(0, MAX_SUGGESTED)
      .map((s) => ({
        sourcedId: s.sourcedId,
        name: lastFirst(s),
        grade: gradeOf(s),
      }));
    return { students, classLink: true };
  }
);

export interface CaseloadListPage {
  items: Array<{
    id: string;
    entry: SupportStaffCaseloadEntry;
    student: CaseloadStudent | null;
  }>;
  /** Pass back as `after` for the next page; null once every entry is read. */
  nextCursor: string | null;
}

/** One page of this year's caseload in id order that the caller's scope may see. */
export async function readCaseloadPage(
  db: Firestore,
  d: AdminRouteDeps,
  scope: AdminScope,
  year: string,
  after: string | null
): Promise<CaseloadListPage> {
  const maxScan =
    scope.kind === 'building' ? MAX_SCANNED_FOR_BUILDING : MAX_LISTED;
  const items: CaseloadListPage['items'] = [];
  let cursor = after;
  let scanned = 0;
  while (scanned < maxScan) {
    const size = Math.min(LIST_READ_PAGE, maxScan - scanned);
    let q = db
      .collection(SUPPORT_STAFF_CASELOAD_COLLECTION)
      .where('schoolYear', '==', year)
      .orderBy('__name__')
      .limit(size);
    if (cursor) q = q.startAfter(cursor);
    const snap = await q.get();
    const students = new Map<string, CaseloadStudent | null>();
    await mapWithConcurrency(snap.docs, 8, async (doc) => {
      const sid = (doc.data() as SupportStaffCaseloadEntry).studentSourcedId;
      try {
        students.set(doc.id, await d.fetchStudent(sid));
      } catch {
        students.set(doc.id, null);
      }
    });
    for (const doc of snap.docs) {
      scanned += 1;
      cursor = doc.id;
      const student = students.get(doc.id) ?? null;
      // A building admin sees only students their buildings serve; an unreadable student is left out for them.
      if (
        scope.kind === 'building' &&
        (!student || !scopeCovers(scope, student))
      )
        continue;
      items.push({
        id: doc.id,
        entry: doc.data() as SupportStaffCaseloadEntry,
        student,
      });
      if (items.length >= MAX_LISTED) return { items, nextCursor: cursor };
    }
    if (snap.size < size) return { items, nextCursor: null };
  }
  return { items, nextCursor: cursor };
}

type CaseloadClassInfo = {
  classes: number;
  waiting: number;
  declined: number;
  classList: SupportStaffCaseloadClass[];
};

/** Admin grant counts and class names for the listed entries only, so a page never reads every grant. */
export async function caseloadClassInfo(
  db: Firestore,
  ids: string[],
  year: string,
  teacherName: (uid: string) => Promise<string>
): Promise<Map<string, CaseloadClassInfo>> {
  const grants = new Map<string, Partial<SupportStaffGrant>[]>();
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += IN_CHUNK)
    chunks.push(ids.slice(i, i + IN_CHUNK));
  await mapWithConcurrency(chunks, 4, async (chunk) => {
    const snap = await db
      .collection(SUPPORT_STAFF_GRANTS_COLLECTION)
      .where('caseloadId', 'in', chunk)
      .get();
    for (const g of snap.docs) {
      const data = g.data() as Partial<SupportStaffGrant>;
      if (data.route !== 'admin' || data.schoolYear !== year) continue;
      if (!data.caseloadId) continue;
      grants.set(data.caseloadId, [
        ...(grants.get(data.caseloadId) ?? []),
        data,
      ]);
    }
  });
  const all = [...grants.values()].flat();
  const rosterPaths = [
    ...new Set(
      all
        .filter((g) => g.teacherUid && g.rosterId)
        .map((g) => `users/${g.teacherUid}/rosters/${g.rosterId}`)
    ),
  ];
  const uids = [
    ...new Set(all.map((g) => g.teacherUid).filter((u): u is string => !!u)),
  ];
  const classNames = new Map<string, string>();
  const teachers = new Map<string, string>();
  await Promise.all([
    mapWithConcurrency(rosterPaths, 8, async (path) => {
      const snap = await db.doc(path).get();
      const name: unknown = snap.get('name');
      classNames.set(path, typeof name === 'string' && name ? name : 'Class');
    }),
    mapWithConcurrency(uids, 8, async (uid) => {
      teachers.set(uid, await teacherName(uid).catch(() => ''));
    }),
  ]);
  const out = new Map<string, CaseloadClassInfo>();
  for (const [id, list] of grants) {
    const info: CaseloadClassInfo = {
      classes: 0,
      waiting: 0,
      declined: 0,
      classList: [],
    };
    for (const g of list) {
      if (g.approval === 'approved') info.classes += 1;
      else if (g.approval === 'pending') info.waiting += 1;
      else if (g.approval === 'declined') info.declined += 1;
      else continue;
      info.classList.push({
        className:
          classNames.get(`users/${g.teacherUid}/rosters/${g.rosterId}`) ??
          'Class',
        teacherName: teachers.get(g.teacherUid ?? '') ?? '',
        approval: g.approval,
      });
    }
    info.classList.sort(
      (a, b) =>
        a.className.localeCompare(b.className, undefined, { numeric: true }) ||
        a.teacherName.localeCompare(b.teacherName)
    );
    out.set(id, info);
  }
  return out;
}

async function authTeacherName(uid: string): Promise<string> {
  try {
    const user = await admin.auth().getUser(uid);
    return user.displayName || user.email?.split('@')[0] || '';
  } catch {
    return '';
  }
}

/** The AES-256-GCM key for list cursors, derived from a secret the callables already hold. */
export function caseloadCursorKey(secret: string): Buffer {
  return createHmac('sha256', secret)
    .update('support-staff-caseload-cursor')
    .digest();
}

export function sealCaseloadCursor(
  key: Buffer,
  email: string,
  after: string,
  now: number
): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([
    cipher.update(
      JSON.stringify({ a: after, e: email, x: now + CURSOR_TTL_MS }),
      'utf8'
    ),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

/** The entry id a sealed cursor resumes after, or null when it is forged, expired or someone else's. */
export function openCaseloadCursor(
  key: Buffer,
  email: string,
  token: string,
  now: number
): string | null {
  try {
    const buf = Buffer.from(token, 'base64url');
    if (buf.length <= 28) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    const raw = Buffer.concat([
      decipher.update(buf.subarray(28)),
      decipher.final(),
    ]).toString('utf8');
    const v = JSON.parse(raw) as { a?: unknown; e?: unknown; x?: unknown };
    if (
      typeof v.a !== 'string' ||
      !v.a ||
      v.a.includes('/') ||
      v.e !== email ||
      typeof v.x !== 'number' ||
      v.x < now
    )
      return null;
    return v.a;
  } catch {
    return null;
  }
}

/** A page for the caller: district admins page by raw id, building admins only by a sealed cursor. */
export async function listCaseloadForCaller(
  db: Firestore,
  d: AdminRouteDeps,
  scope: AdminScope,
  email: string,
  year: string,
  rawAfter: string | null,
  key: Buffer,
  now: number
): Promise<CaseloadListPage> {
  let after: string | null = null;
  if (rawAfter) {
    if (scope.kind === 'district') {
      after = rawAfter.includes('/') ? null : rawAfter;
    } else {
      after = openCaseloadCursor(key, email, rawAfter, now);
    }
    if (!after) throw new HttpsError('invalid-argument', 'Bad cursor.');
  }
  const page = await readCaseloadPage(db, d, scope, year, after);
  return {
    items: page.items,
    nextCursor:
      page.nextCursor && scope.kind === 'building'
        ? sealCaseloadCursor(key, email, page.nextCursor, now)
        : page.nextCursor,
  };
}

export const listSupportStaffCaseloadV1 = onCall(
  callableOpts,
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    const db = admin.firestore();
    const { email, scope } = await adminCaller(db, request);
    const after =
      str(
        (request.data as { after?: unknown } | null)?.after,
        MAX_CURSOR_LENGTH
      ) || null;
    const now = Date.now();
    const year = schoolYearOf(now);
    const [page, notice] = await Promise.all([
      listCaseloadForCaller(
        db,
        deps(),
        scope,
        email,
        year,
        after,
        caseloadCursorKey(CLASSLINK_CLIENT_SECRET.value()),
        now
      ),
      readNoticeSetting(db),
    ]);
    const counts = await caseloadClassInfo(
      db,
      page.items.map((i) => i.id),
      year,
      authTeacherName
    );
    const rows: SupportStaffCaseloadRow[] = page.items.map(
      ({ id, entry: e, student }) => ({
        id,
        staffEmail: e.staffEmail,
        studentSourcedId: e.studentSourcedId,
        studentName: student ? lastFirst(student) : null,
        grade: student ? gradeOf(student) : null,
        addedByEmail: e.addedByEmail,
        addedAt: e.addedAt,
        ...(counts.get(id) ?? {
          classes: 0,
          waiting: 0,
          declined: 0,
          classList: [],
        }),
      })
    );
    return {
      entries: rows,
      notice,
      district: scope.kind === 'district',
      nextCursor: page.nextCursor,
    };
  }
);

export const addSupportStaffCaseloadV1 = onCall(
  callableOpts,
  async (request) => {
    await assertViewAsAllowed(request);
    const db = admin.firestore();
    const { email, scope } = await adminCaller(db, request);
    const raw = (request.data ?? {}) as {
      staffEmail?: unknown;
      studentSourcedId?: unknown;
    };
    const staffEmail = str(raw.staffEmail).toLowerCase();
    const studentSourcedId = str(raw.studentSourcedId);
    if (!EMAIL_RE.test(staffEmail) || !studentSourcedId) {
      throw new HttpsError(
        'invalid-argument',
        'Staff email and student are required.'
      );
    }
    // S9: support staff never attach themselves.
    if (staffEmail === email) {
      throw new HttpsError(
        'permission-denied',
        'Ask another admin to add you.'
      );
    }
    if (!(await isDistrictStaffEmail(db, staffEmail))) {
      throw new HttpsError(
        'failed-precondition',
        'That address is not district staff.'
      );
    }
    const d = deps();
    await studentInScope(d, scope, studentSourcedId);
    const now = Date.now();
    const id = supportStaffCaseloadId(staffEmail, studentSourcedId);
    const ref = db.collection(SUPPORT_STAFF_CASELOAD_COLLECTION).doc(id);
    const entry: SupportStaffCaseloadEntry = {
      staffEmail,
      studentSourcedId,
      buildingId:
        scope.kind === 'building' ? (scope.buildingIds[0] ?? null) : null,
      addedByEmail: email,
      addedAt: now,
      schoolYear: schoolYearOf(now),
    };
    const created = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (
        snap.exists &&
        (snap.get('schoolYear') as unknown) === entry.schoolYear
      )
        return false;
      tx.set(ref, entry);
      return true;
    });
    if (created) {
      const batch = db.batch();
      addLogEntry(db, batch, {
        action: 'caseload-added',
        actorEmail: email,
        at: now,
        staffEmail,
        teacherUid: null,
        classlinkClassId: null,
        studentSourcedId,
        detail: { scope: scope.kind },
      });
      await batch.commit();
    }
    const stored = created
      ? entry
      : ((await ref.get()).data() as SupportStaffCaseloadEntry);
    let result = { added: 0, removed: 0 };
    let expanded = true;
    try {
      result = await expandCaseload(
        db,
        d,
        id,
        stored,
        await readNoticeSetting(db),
        email,
        now,
        'add'
      );
    } catch (err) {
      // The entry stands; the nightly refresh expands it once ClassLink answers.
      expanded = false;
      logger.warn('addSupportStaffCaseloadV1 expansion deferred', String(err));
    }
    return { id, created, expanded, classes: result.added };
  }
);

export const removeSupportStaffCaseloadV1 = onCall(
  callableOpts,
  async (request) => {
    await assertViewAsAllowed(request);
    const db = admin.firestore();
    const { email, scope } = await adminCaller(db, request);
    const id = str((request.data as { id?: unknown } | null)?.id, 400);
    if (!id || id.includes('/'))
      throw new HttpsError('invalid-argument', 'id is required.');
    const snap = await db
      .collection(SUPPORT_STAFF_CASELOAD_COLLECTION)
      .doc(id)
      .get();
    if (!snap.exists) return { removed: 0 };
    if (scope.kind === 'building') {
      const e = snap.data() as SupportStaffCaseloadEntry;
      // A student ClassLink no longer knows falls back to the building the entry was added for.
      const student = await deps().fetchStudent(e.studentSourcedId);
      const covered = student
        ? scopeCovers(scope, student)
        : e.buildingId !== null && scope.buildingIds.includes(e.buildingId);
      if (!covered) {
        throw new HttpsError(
          'permission-denied',
          'Student is not in your building.'
        );
      }
    }
    const removed = await removeCaseload(db, id, email, Date.now());
    return { removed };
  }
);

/** S10 org setting; district admins only (rules keep building admins from writing it directly). */
export const setSupportStaffNoticeV1 = onCall(callableOpts, async (request) => {
  await assertViewAsAllowed(request);
  const db = admin.firestore();
  const { email, scope } = await adminCaller(db, request);
  if (scope.kind !== 'district') {
    throw new HttpsError('permission-denied', 'District admins only.');
  }
  const raw = (request.data as { teacherNotice?: unknown } | null)
    ?.teacherNotice;
  if (raw !== 'notice' && raw !== 'approval' && raw !== 'silent') {
    throw new HttpsError('invalid-argument', 'Unknown setting.');
  }
  await db
    .collection('admin_settings')
    .doc(SUPPORT_STAFF_SETTINGS_DOC)
    .set(
      { teacherNotice: raw, updatedBy: email, updatedAt: Date.now() },
      { merge: true }
    );
  return { teacherNotice: raw };
});

/** S10: the calling teacher's admin-added grants that wait on approval or carry an undismissed notice. */
export const listSupportStaffRequestsV1 = onCall(
  callableOpts,
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    const db = admin.firestore();
    const { uid } = await staffCaller(db, request);
    const now = Date.now();
    const snap = await db
      .collection(SUPPORT_STAFF_GRANTS_COLLECTION)
      .where('teacherUid', '==', uid)
      .where('route', '==', 'admin')
      .get();
    const year = schoolYearOf(now);
    const requests: SupportStaffRequestRow[] = [];
    for (const d of snap.docs) {
      const g = d.data() as Partial<SupportStaffGrant>;
      const approval = g.approval;
      if (g.schoolYear !== year || !approval) continue;
      if (approval === 'declined') continue;
      if (approval === 'approved' && g.teacherNoticePending !== true) continue;
      requests.push({
        grantId: d.id,
        staffEmail: g.staffEmail ?? '',
        rosterId: g.rosterId ?? '',
        classlinkClassId: g.classlinkClassId ?? '',
        studentSourcedId: g.studentSourcedId ?? '',
        approval,
        addedByEmail: g.addedByEmail ?? '',
        addedAt: g.addedAt ?? 0,
      });
    }
    return { requests };
  }
);

export const respondSupportStaffRequestsV1 = onCall(
  callableOpts,
  async (request) => {
    await assertViewAsAllowed(request);
    const db = admin.firestore();
    const { uid, email } = await staffCaller(db, request);
    const raw = (request.data ?? {}) as {
      grantIds?: unknown;
      decision?: unknown;
    };
    const decision = raw.decision;
    if (
      decision !== 'approve' &&
      decision !== 'decline' &&
      decision !== 'dismiss'
    ) {
      throw new HttpsError('invalid-argument', 'Unknown decision.');
    }
    const ids = Array.isArray(raw.grantIds)
      ? [
          ...new Set(
            raw.grantIds.filter(
              (x): x is string =>
                typeof x === 'string' && x !== '' && !x.includes('/')
            )
          ),
        ]
      : [];
    if (ids.length === 0 || ids.length > MAX_RESPOND) {
      throw new HttpsError('invalid-argument', 'grantIds is required.');
    }
    return respondToRequests(db, uid, email, ids, decision, Date.now());
  }
);

export interface CaseloadSyncSummary {
  entries: number;
  added: number;
  removed: number;
  errors: number;
  budgetExhausted: boolean;
  orphanSweepCut: boolean;
}

/** S8: re-expands every caseload entry of this school year against ClassLink, going on from where the last run stopped. */
export async function runCaseloadSync(
  db: Firestore,
  d: AdminRouteDeps,
  now: () => number
): Promise<CaseloadSyncSummary> {
  const started = now();
  const year = schoolYearOf(started);
  const summary: CaseloadSyncSummary = {
    entries: 0,
    added: 0,
    removed: 0,
    errors: 0,
    budgetExhausted: false,
    orphanSweepCut: false,
  };
  const cursorRef = db.collection(SYNC_RUNS_COLLECTION).doc(SYNC_CURSOR_DOC);
  const [snap, notice, cursorSnap] = await Promise.all([
    db
      .collection(SUPPORT_STAFF_CASELOAD_COLLECTION)
      .where('schoolYear', '==', year)
      .get(),
    readNoticeSetting(db),
    cursorRef.get(),
  ]);
  const savedAfter: unknown = cursorSnap.get('after');
  const after =
    cursorSnap.get('schoolYear') === year && typeof savedAfter === 'string'
      ? savedAfter
      : null;
  // Id order, starting after last night's stop and wrapping round, so a long tail still gets its turn.
  const sorted = [...snap.docs].sort((a, b) => (a.id < b.id ? -1 : 1));
  const startAt = after ? sorted.findIndex((doc) => doc.id > after) : 0;
  const ordered =
    startAt > 0
      ? [...sorted.slice(startAt), ...sorted.slice(0, startAt)]
      : sorted;
  let lastDone: string | null = null;
  let checkpointed = false;
  for (const doc of ordered) {
    if (now() - started > SYNC_BUDGET_MS) {
      summary.budgetExhausted = true;
      break;
    }
    summary.entries += 1;
    lastDone = doc.id;
    try {
      const r = await expandCaseload(
        db,
        d,
        doc.id,
        doc.data() as SupportStaffCaseloadEntry,
        notice,
        'classlink-sync',
        now()
      );
      summary.added += r.added;
      summary.removed += r.removed;
    } catch (err) {
      summary.errors += 1;
      logger.warn('syncSupportStaffCaseloads entry failed', {
        id: doc.id,
        err: String(err),
      });
    }
    if (summary.entries % SYNC_CHECKPOINT_EVERY === 0) {
      await cursorRef.set({
        after: doc.id,
        schoolYear: year,
        updatedAt: now(),
      });
      checkpointed = true;
    }
  }
  if (summary.budgetExhausted && lastDone !== null) {
    await cursorRef.set({
      after: lastDone,
      schoolYear: year,
      updatedAt: now(),
    });
  } else if (after !== null || checkpointed) {
    await cursorRef.delete();
  }
  // Backstop for S13: admin grants whose entry is gone (a removal that raced an expansion). Runs every night.
  const live = new Set(snap.docs.map((d) => d.id));
  const orphanCursorRef = db
    .collection(SYNC_RUNS_COLLECTION)
    .doc(ORPHAN_CURSOR_DOC);
  const savedGrant: unknown = (await orphanCursorRef.get()).get('after');
  const resumed = typeof savedGrant === 'string' ? savedGrant : null;
  const checked = new Set<string>();
  let grantCursor: string | null = resumed;
  for (;;) {
    let q = db
      .collection(SUPPORT_STAFF_GRANTS_COLLECTION)
      .where('route', '==', 'admin')
      .orderBy('__name__')
      .limit(ORPHAN_SWEEP_PAGE);
    if (grantCursor) q = q.startAfter(grantCursor);
    const page = await q.get();
    for (const g of page.docs) {
      if (now() - started > ORPHAN_SWEEP_DEADLINE_MS) {
        summary.orphanSweepCut = true;
        if (grantCursor !== null)
          await orphanCursorRef.set({ after: grantCursor, updatedAt: now() });
        return summary;
      }
      grantCursor = g.id;
      const caseloadId: unknown = g.get('caseloadId');
      const addedAt: unknown = g.get('addedAt');
      if (
        typeof caseloadId !== 'string' ||
        live.has(caseloadId) ||
        checked.has(caseloadId) ||
        typeof addedAt !== 'number' ||
        addedAt >= started
      )
        continue;
      checked.add(caseloadId);
      // A just-created entry isn't in this run's snapshot; re-check before deleting.
      const entry = await db
        .collection(SUPPORT_STAFF_CASELOAD_COLLECTION)
        .doc(caseloadId)
        .get();
      if (entry.exists) continue;
      summary.removed += await deleteCaseloadGrants(
        db,
        caseloadId,
        'classlink-sync',
        now(),
        'caseload-missing'
      );
    }
    if (page.size < ORPHAN_SWEEP_PAGE) break;
  }
  if (resumed !== null) await orphanCursorRef.delete();
  return summary;
}

// 03:00 Central: after the 02:30 roster sync and before the 03:30 year purge.
export const syncSupportStaffCaseloads = onSchedule(
  {
    schedule: '0 3 * * *',
    timeZone: 'America/Chicago',
    timeoutSeconds: 540,
    memory: '256MiB',
    maxInstances: 1,
    secrets: SECRETS,
  },
  async () => {
    const db = admin.firestore();
    // The ClassLink sync kill switch stops this step too.
    if (!(await readSyncSettings(db)).enabled) return;
    const summary = await runCaseloadSync(db, deps(), () => Date.now());
    logger.info('syncSupportStaffCaseloads', summary);
  }
);
