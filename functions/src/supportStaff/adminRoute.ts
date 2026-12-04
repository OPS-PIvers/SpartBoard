// Support staff admin route (S7-S10, S13): by-student caseload entries, their expansion into grants, and the nightly refresh.
import axios from 'axios';
import { HttpsError } from 'firebase-functions/v2/https';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import {
  OPERATOR_ORG_ID,
  isLiveAdmin,
  isRevokedMemberStatus,
  isSiteSuperAdmin,
} from '../authz';
import { buildingIdVariants } from '../buildingIds';
import {
  CLASSLINK_TIMEOUT_MS,
  ONEROSTER_BASE,
  getOAuthHeaders,
} from '../classlinkShared';
import { fetchOneRosterPages } from '../oneRosterPages';
import { loadTeacherClassIds, loadTeacherClasses } from '../studentIdentity';
import { addLogEntry } from './grants';
import {
  SUPPORT_STAFF_CASELOAD_COLLECTION,
  SUPPORT_STAFF_GRANTS_COLLECTION,
  SUPPORT_STAFF_LOG_COLLECTION,
  SUPPORT_STAFF_SETTINGS_DOC,
  adminGrantApproval,
  readTeacherNotice,
  schoolYearOf,
  supportStaffGrantId,
  type SupportStaffCaseloadEntry,
  type SupportStaffGrant,
  type SupportStaffLogEntry,
  type SupportStaffTeacherNotice,
} from './shared.gen';

/** A ClassLink student as the admin tool sees it; the name is never stored. */
export interface CaseloadStudent {
  sourcedId: string;
  givenName: string;
  familyName: string;
  grades: string[];
}

/** ClassLink and Auth lookups, injected so the decisions are testable without either. */
export interface AdminRouteDeps {
  fetchStudent: (sourcedId: string) => Promise<CaseloadStudent | null>;
  /** Every class ClassLink enrolls the student in. Throws on an outage or a truncated list. */
  studentClassIds: (sourcedId: string) => Promise<string[]>;
  /** Classes ClassLink says this address teaches; null when it is not a ClassLink staff user. */
  teacherClassIds: (email: string) => Promise<ReadonlySet<string> | null>;
  /** The same classes with their titles; null when it is not a ClassLink staff user. */
  teacherClasses: (email: string) => Promise<StaffClass[] | null>;
  searchStudents: (query: string) => Promise<CaseloadStudent[]>;
  /** Students ClassLink enrolls in a class. Throws on an outage or a truncated list. */
  classStudents: (classId: string) => Promise<CaseloadStudent[]>;
  emailForUid: (uid: string) => Promise<string | null>;
  /** Mock classes whose members include this `test:` key's email. */
  testClassIds?: (studentKey: string) => Promise<string[]>;
  /** Whether this roster owner may hold a mock class; absent means anyone may. */
  mockRosterOwner?: (email: string) => Promise<boolean>;
}

export interface StaffClass {
  sourcedId: string;
  title: string;
}

export const TEST_KEY_PREFIX = 'test:';

// ---------- Building scope (S9) ----------

/** "K" is 0 and pre-K is -1; null for anything else that isn't a grade number. */
export function gradeNumber(raw: string): number | null {
  const t = raw.trim().toUpperCase();
  if (t === 'PK' || t === 'PR' || t === 'PREK' || t === 'PRE-K' || t === 'IT')
    return -1;
  if (t === 'K' || t === 'KG' || t === 'TK') return 0;
  if (!/^\d{1,2}$/.test(t)) return null;
  const n = Number(t);
  return n <= 13 ? n : null;
}

/** A building's `grades` label ("K-2", "9-12", "PK") as an inclusive range; null when unreadable. */
export function gradeRange(label: string): [number, number] | null {
  const parts = label.split(/\s*[-–]\s*/);
  if (parts.length > 2) return null;
  const lo = gradeNumber(parts[0] ?? '');
  const hi = gradeNumber(parts[1] ?? parts[0] ?? '');
  if (lo === null || hi === null || hi < lo) return null;
  return [lo, hi];
}

/** True when any of the student's ClassLink grades falls in any of the ranges. */
export function studentInGrades(
  grades: readonly string[],
  ranges: readonly [number, number][]
): boolean {
  return grades.some((g) => {
    const n = gradeNumber(g);
    return n !== null && ranges.some(([lo, hi]) => n >= lo && n <= hi);
  });
}

export type AdminScope =
  | { kind: 'district' }
  | { kind: 'building'; buildingIds: string[]; ranges: [number, number][] };

/** District (super or domain) admins act on any student; building admins on students whose grade their buildings serve. */
export async function resolveAdminScope(
  db: Firestore,
  emailLower: string
): Promise<AdminScope> {
  if (await isSiteSuperAdmin(db, emailLower)) return { kind: 'district' };
  const member = await db
    .doc(`organizations/${OPERATOR_ORG_ID}/members/${emailLower}`)
    .get();
  const roleId: unknown = member.get('roleId');
  if (
    member.exists &&
    !isRevokedMemberStatus(member.get('status')) &&
    (roleId === 'super_admin' || roleId === 'domain_admin')
  ) {
    return { kind: 'district' };
  }
  const buildingIds: unknown = member.get('buildingIds');
  if (
    !member.exists ||
    isRevokedMemberStatus(member.get('status')) ||
    roleId !== 'building_admin' ||
    !Array.isArray(buildingIds) ||
    buildingIds.length === 0
  ) {
    throw new HttpsError('permission-denied', 'Admins only.');
  }
  const ids = buildingIds.filter((b): b is string => typeof b === 'string');
  const refs = [...new Set(ids.flatMap((b) => buildingIdVariants(b)))].map(
    (b) => db.doc(`organizations/${OPERATOR_ORG_ID}/buildings/${b}`)
  );
  const snaps = refs.length > 0 ? await db.getAll(...refs) : [];
  const ranges = snaps
    .map((s) => {
      const label: unknown = s.get('grades');
      return typeof label === 'string' ? gradeRange(label) : null;
    })
    .filter((r): r is [number, number] => r !== null);
  return { kind: 'building', buildingIds: ids, ranges };
}

export function scopeCovers(
  scope: AdminScope,
  student: CaseloadStudent
): boolean {
  return (
    scope.kind === 'district' || studentInGrades(student.grades, scope.ranges)
  );
}

// ---------- Staff first ----------

/** Caps ClassLink requests for staff who teach many sections. */
export const MAX_STAFF_CLASSES = 30;

const CASELOAD_TITLE = /\bcase\s*load\b/i;

/** Students in the staff member's own ClassLink classes that this admin may add; null when they aren't ClassLink staff. */
export async function staffClassLinkStudents(
  deps: AdminRouteDeps,
  scope: AdminScope,
  staffEmail: string
): Promise<CaseloadStudent[] | null> {
  const classes = await deps.teacherClasses(staffEmail);
  if (!classes) return null;
  // A case manager's "Caseload" class is their caseload; their other sections are not.
  const caseload = classes.filter((c) => CASELOAD_TITLE.test(c.title));
  const lists = await Promise.all(
    (caseload.length > 0 ? caseload : classes)
      .slice(0, MAX_STAFF_CLASSES)
      .map((c) => deps.classStudents(c.sourcedId))
  );
  const byId = new Map<string, CaseloadStudent>();
  for (const s of lists.flat())
    if (scopeCovers(scope, s)) byId.set(s.sourcedId, s);
  return [...byId.values()];
}

// ---------- Expansion (S8) ----------

export interface ExpandResult {
  added: number;
  removed: number;
}

type GrantTarget = Pick<
  SupportStaffGrant,
  | 'staffEmail'
  | 'teacherUid'
  | 'rosterId'
  | 'classlinkClassId'
  | 'studentSourcedId'
>;

/** Grants a caseload entry should hold now: one per teacher roster of each of the student's Classes that ClassLink confirms the teacher teaches. */
async function desiredGrants(
  db: Firestore,
  deps: AdminRouteDeps,
  entry: SupportStaffCaseloadEntry
): Promise<Map<string, GrantTarget>> {
  const out = new Map<string, GrantTarget>();
  const isTest = entry.studentSourcedId.startsWith(TEST_KEY_PREFIX);
  // A mock-class student is matched by testClassId; there is no ClassLink to confirm the teacher.
  const testIds = deps.testClassIds;
  if (isTest && !testIds) return out;
  const classIds =
    isTest && testIds
      ? await testIds(entry.studentSourcedId)
      : await deps.studentClassIds(entry.studentSourcedId);
  const field = isTest ? 'testClassId' : 'classlinkClassId';
  const taughtCache = new Map<string, ReadonlySet<string> | null>();
  for (const classId of classIds) {
    const rosters = await db
      .collectionGroup('rosters')
      .where(field, '==', classId)
      .get();
    for (const roster of rosters.docs) {
      const teacherUid = roster.ref.parent.parent?.id;
      if (!teacherUid || roster.ref.parent.parent?.parent.id !== 'users')
        continue;
      let taught = taughtCache.get(teacherUid);
      if (taught === undefined) {
        const email = await deps.emailForUid(teacherUid);
        // Roster docs are client-written: ClassLink must confirm the owner teaches the class.
        taught =
          !email || email.toLowerCase() === entry.staffEmail
            ? null
            : isTest
              ? ((await deps.mockRosterOwner?.(email)) ?? true)
                ? new Set(classIds)
                : null
              : await deps.teacherClassIds(email);
        taughtCache.set(teacherUid, taught);
      }
      if (!taught?.has(classId)) continue;
      const id = supportStaffGrantId(
        entry.staffEmail,
        teacherUid,
        roster.id,
        entry.studentSourcedId
      );
      out.set(id, {
        staffEmail: entry.staffEmail,
        teacherUid,
        rosterId: roster.id,
        classlinkClassId: classId,
        studentSourcedId: entry.studentSourcedId,
      });
    }
  }
  return out;
}

type TxOp = (tx: Transaction) => void;

/** Commits ops in transactions of at most 200 ops (400 writes), each aborting if the caseload entry is gone or replaced. */
async function commitWhileEntryLive(
  db: Firestore,
  caseloadId: string,
  entry: SupportStaffCaseloadEntry,
  ops: TxOp[]
): Promise<boolean> {
  const ref = db.collection(SUPPORT_STAFF_CASELOAD_COLLECTION).doc(caseloadId);
  for (let i = 0; i < ops.length; i += 200) {
    const chunk = ops.slice(i, i + 200);
    const live = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (
        !snap.exists ||
        snap.get('addedAt') !== entry.addedAt ||
        snap.get('schoolYear') !== entry.schoolYear
      )
        return false;
      chunk.forEach((op) => op(tx));
      return true;
    });
    if (!live) return false;
  }
  return true;
}

const logOp =
  (db: Firestore, entry: Omit<SupportStaffLogEntry, 'schoolYear'>): TxOp =>
  (tx) =>
    tx.create(db.collection(SUPPORT_STAFF_LOG_COLLECTION).doc(), {
      ...entry,
      schoolYear: schoolYearOf(entry.at),
    });

/** Brings one caseload entry's admin grants in line with ClassLink. Throws before any write when a lookup fails, so an outage never prunes. */
export async function expandCaseload(
  db: Firestore,
  deps: AdminRouteDeps,
  caseloadId: string,
  entry: SupportStaffCaseloadEntry,
  notice: SupportStaffTeacherNotice,
  actorEmail: string,
  now: number,
  via: 'add' | 'sync' = 'sync'
): Promise<ExpandResult> {
  const desired = await desiredGrants(db, deps, entry);
  const year = schoolYearOf(now);
  const grants = db.collection(SUPPORT_STAFF_GRANTS_COLLECTION);
  const [existingSnap, targets] = await Promise.all([
    grants.where('caseloadId', '==', caseloadId).get(),
    desired.size > 0
      ? db.getAll(...[...desired.keys()].map((id) => grants.doc(id)))
      : Promise.resolve([]),
  ]);
  const existing = existingSnap.docs.filter(
    (d) => d.get('schoolYear') === year
  );
  // An empty class list is only believed when ClassLink no longer knows the student.
  if (
    desired.size === 0 &&
    existing.length > 0 &&
    (await deps.fetchStudent(entry.studentSourcedId)) !== null
  ) {
    throw new Error('ClassLink listed no classes for a known student');
  }
  const ops: TxOp[] = [];
  let added = 0;
  let removed = 0;
  for (const snap of targets) {
    // A teacher-added grant wins and a declined or self-removed admin grant stays; last year's doc counts as absent.
    if (snap.exists && snap.get('schoolYear') === year) continue;
    const g = desired.get(snap.id);
    if (!g) continue;
    const grant: SupportStaffGrant = {
      ...g,
      route: 'admin',
      caseloadId,
      addedByEmail: entry.addedByEmail,
      addedAt: now,
      schoolYear: year,
      ...adminGrantApproval(notice),
    };
    ops.push((tx) => tx.set(snap.ref, grant));
    ops.push(
      logOp(db, {
        action: 'grant-added',
        actorEmail,
        at: now,
        staffEmail: g.staffEmail,
        teacherUid: g.teacherUid,
        classlinkClassId: g.classlinkClassId,
        studentSourcedId: g.studentSourcedId,
        detail: { route: 'admin', approval: grant.approval, via },
      })
    );
    added += 1;
  }
  for (const snap of existing) {
    if (desired.has(snap.id)) continue;
    const g = snap.data() as Partial<SupportStaffGrant>;
    ops.push((tx) => tx.delete(snap.ref));
    ops.push(
      logOp(db, {
        action: 'grant-removed',
        actorEmail,
        at: now,
        staffEmail: g.staffEmail ?? entry.staffEmail,
        teacherUid: g.teacherUid ?? null,
        classlinkClassId: g.classlinkClassId ?? null,
        studentSourcedId: entry.studentSourcedId,
        detail: { route: 'admin', reason: 'class-dropped', via },
      })
    );
    removed += 1;
  }
  if (ops.length === 0) return { added, removed };
  const live = await commitWhileEntryLive(db, caseloadId, entry, ops);
  return live ? { added, removed } : { added: 0, removed: 0 };
}

/** S13: removing a caseload entry removes every grant expanded from it. The entry goes first, so a running expansion aborts. */
export async function removeCaseload(
  db: Firestore,
  caseloadId: string,
  actorEmail: string,
  now: number
): Promise<number> {
  const ref = db.collection(SUPPORT_STAFF_CASELOAD_COLLECTION).doc(caseloadId);
  const entry = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const e = snap.data() as SupportStaffCaseloadEntry;
    tx.delete(ref);
    logOp(db, {
      action: 'caseload-removed',
      actorEmail,
      at: now,
      staffEmail: e.staffEmail,
      teacherUid: null,
      classlinkClassId: null,
      studentSourcedId: e.studentSourcedId,
      detail: {},
    })(tx);
    return e;
  });
  if (!entry) return 0;
  return deleteCaseloadGrants(
    db,
    caseloadId,
    actorEmail,
    now,
    'caseload-removed'
  );
}

/** Deletes every grant carrying `caseloadId`, 200 at a time, with a record entry each. */
export async function deleteCaseloadGrants(
  db: Firestore,
  caseloadId: string,
  actorEmail: string,
  now: number,
  reason: string
): Promise<number> {
  const snap = await db
    .collection(SUPPORT_STAFF_GRANTS_COLLECTION)
    .where('caseloadId', '==', caseloadId)
    .get();
  for (let i = 0; i < snap.docs.length; i += 200) {
    const batch = db.batch();
    for (const d of snap.docs.slice(i, i + 200)) {
      const g = d.data() as Partial<SupportStaffGrant>;
      batch.delete(d.ref);
      addLogEntry(db, batch, {
        action: 'grant-removed',
        actorEmail,
        at: now,
        staffEmail: g.staffEmail ?? null,
        teacherUid: g.teacherUid ?? null,
        classlinkClassId: g.classlinkClassId ?? null,
        studentSourcedId: g.studentSourcedId ?? null,
        detail: { route: 'admin', reason },
      });
    }
    await batch.commit();
  }
  return snap.size;
}

export async function readNoticeSetting(
  db: Firestore
): Promise<SupportStaffTeacherNotice> {
  const snap = await db
    .collection('admin_settings')
    .doc(SUPPORT_STAFF_SETTINGS_DOC)
    .get();
  return readTeacherNotice(snap.data());
}

// ---------- Teacher answers (S10) ----------

export type RequestDecision = 'approve' | 'decline' | 'dismiss';

/** The Class's own teacher approves or declines a pending admin grant, or dismisses a Notice; other grants are skipped. */
export async function respondToRequests(
  db: Firestore,
  teacherUid: string,
  teacherEmail: string,
  grantIds: readonly string[],
  decision: RequestDecision,
  now: number
): Promise<{ changed: number }> {
  const refs = grantIds.map((id) =>
    db.collection(SUPPORT_STAFF_GRANTS_COLLECTION).doc(id)
  );
  return db.runTransaction(async (tx) => {
    const snaps = await tx.getAll(...refs);
    let changed = 0;
    for (const snap of snaps) {
      const g = snap.data() as Partial<SupportStaffGrant> | undefined;
      if (
        !g ||
        g.teacherUid !== teacherUid ||
        g.route !== 'admin' ||
        g.schoolYear !== schoolYearOf(now)
      )
        continue;
      if (decision === 'dismiss') {
        if (g.teacherNoticePending === true) {
          tx.update(snap.ref, { teacherNoticePending: false });
          changed += 1;
        }
        continue;
      }
      if (g.approval !== 'pending') continue;
      const approval = decision === 'approve' ? 'approved' : 'declined';
      tx.update(snap.ref, { approval, teacherNoticePending: false });
      tx.create(db.collection(SUPPORT_STAFF_LOG_COLLECTION).doc(), {
        action: approval === 'approved' ? 'grant-approved' : 'grant-declined',
        actorEmail: teacherEmail,
        at: now,
        staffEmail: g.staffEmail ?? null,
        teacherUid,
        classlinkClassId: g.classlinkClassId ?? null,
        studentSourcedId: g.studentSourcedId ?? null,
        detail: { route: 'admin' },
        schoolYear: schoolYearOf(now),
      });
      changed += 1;
    }
    return { changed };
  });
}

// ---------- Live ClassLink deps ----------

export interface ClassLinkCreds {
  classlinkClientId: string;
  classlinkClientSecret: string;
  tenantUrl: string;
}

interface OneRosterStudentUser {
  sourcedId?: string;
  givenName?: string;
  familyName?: string;
  role?: string;
  status?: string;
  grades?: unknown;
}

function toStudent(
  u: OneRosterStudentUser | undefined
): CaseloadStudent | null {
  if (!u?.sourcedId || u.status === 'tobedeleted') return null;
  if (u.role !== undefined && u.role !== 'student') return null;
  return {
    sourcedId: u.sourcedId,
    givenName: u.givenName ?? '',
    familyName: u.familyName ?? '',
    grades: Array.isArray(u.grades)
      ? u.grades.filter((g): g is string => typeof g === 'string')
      : [],
  };
}

/** Letters, spaces, apostrophes and hyphens only, so the OneRoster filter can't be broken out of. */
export function safeNameQuery(raw: string): string | null {
  const q = raw.trim().replace(/\s+/g, ' ');
  if (q.length < 2 || q.length > 60) return null;
  return /^[\p{L} '-]+$/u.test(q) ? q.replace(/'/g, "''") : null;
}

export function liveAdminRouteDeps(
  creds: ClassLinkCreds,
  getEmailForUid: (uid: string) => Promise<string | null>
): AdminRouteDeps {
  const base = `${creds.tenantUrl.replace(/\/$/, '')}${ONEROSTER_BASE}`;
  const get = async <T>(url: string, params: Record<string, string> = {}) => {
    const res = await axios.get<T>(url, {
      params,
      headers: getOAuthHeaders(
        url,
        params,
        'GET',
        creds.classlinkClientId,
        creds.classlinkClientSecret
      ),
      timeout: CLASSLINK_TIMEOUT_MS,
    });
    return res.data;
  };
  return {
    fetchStudent: async (sourcedId) => {
      try {
        const data = await get<{ user?: OneRosterStudentUser }>(
          `${base}/students/${encodeURIComponent(sourcedId)}`
        );
        const s = toStudent(data?.user);
        return s?.sourcedId === sourcedId ? s : null;
      } catch (err) {
        if (axios.isAxiosError(err) && err.response?.status === 404)
          return null;
        throw err;
      }
    },
    studentClassIds: async (sourcedId) => {
      const classes = await fetchOneRosterPages<{ sourcedId?: string }>(
        `${base}/students/${encodeURIComponent(sourcedId)}/classes`,
        'classes',
        creds
      );
      if (!classes) throw new Error('student class list truncated');
      return classes
        .map((c) => c.sourcedId)
        .filter((id): id is string => typeof id === 'string' && id !== '');
    },
    teacherClassIds: (email) => loadTeacherClassIds(email, creds),
    teacherClasses: async (email) =>
      (await loadTeacherClasses(email, creds))?.map((c) => ({
        sourcedId: c.sourcedId,
        title: typeof c.title === 'string' ? c.title : '',
      })) ?? null,
    searchStudents: async (query) => {
      const q = safeNameQuery(query);
      if (!q) return [];
      const words = q.split(' ');
      const longest = words.reduce((a, b) => (b.length > a.length ? b : a));
      const params = {
        filter: `familyName~'${longest}' OR givenName~'${longest}'`,
        limit: '100',
      };
      const data = await get<{ users?: OneRosterStudentUser[] }>(
        `${base}/students`,
        params
      );
      const lower = words.map((w) => w.replace(/''/g, "'").toLowerCase());
      return (Array.isArray(data?.users) ? data.users : [])
        .map(toStudent)
        .filter((s): s is CaseloadStudent => s !== null)
        .filter((s) => {
          const name = `${s.givenName} ${s.familyName}`.toLowerCase();
          return lower.every((w) => name.includes(w));
        });
    },
    classStudents: async (classId) => {
      const users = await fetchOneRosterPages<OneRosterStudentUser>(
        `${base}/classes/${encodeURIComponent(classId)}/students`,
        'users',
        creds,
        true
      );
      if (!users) throw new Error('class student list truncated');
      return users
        .map(toStudent)
        .filter((s): s is CaseloadStudent => s !== null);
    },
    emailForUid: getEmailForUid,
  };
}

/** Adds the mock classes (`organizations/orono/testClasses`) so the tool can be tried without ClassLink; unless `open`, only an admin's roster counts. */
export function withMockClasses(
  db: Firestore,
  base: AdminRouteDeps,
  open = true
): AdminRouteDeps {
  const members = async (): Promise<Map<string, string[]>> => {
    const snap = await db
      .collection(`organizations/${OPERATOR_ORG_ID}/testClasses`)
      .get();
    const out = new Map<string, string[]>();
    for (const doc of snap.docs) {
      const emails: unknown = doc.get('memberEmails');
      if (!Array.isArray(emails)) continue;
      for (const e of emails) {
        if (typeof e !== 'string' || !e) continue;
        const key = TEST_KEY_PREFIX + e.toLowerCase();
        out.set(key, [...(out.get(key) ?? []), doc.id]);
      }
    }
    return out;
  };
  const mockStudent = (key: string): CaseloadStudent => ({
    sourcedId: key,
    givenName: key.slice(TEST_KEY_PREFIX.length).split('@')[0] ?? key,
    familyName: '',
    grades: [],
  });
  const safely = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await fn();
    } catch {
      return fallback;
    }
  };
  return {
    ...base,
    fetchStudent: async (id) =>
      id.startsWith(TEST_KEY_PREFIX)
        ? (await members()).has(id)
          ? mockStudent(id)
          : null
        : base.fetchStudent(id),
    searchStudents: async (query) => {
      const q = query.trim().toLowerCase();
      const mock = [...(await members()).keys()]
        .filter((k) => k.includes(q))
        .map(mockStudent);
      return [...mock, ...(await safely(() => base.searchStudents(query), []))];
    },
    testClassIds: async (key) => (await members()).get(key) ?? [],
    ...(open ? {} : { mockRosterOwner: (email) => isLiveAdmin(db, email) }),
  };
}
