// Support staff teacher route (S7, S11, S13, S22): add, remove and list staff on a teacher's Class, and read the record.
import { HttpsError } from 'firebase-functions/v2/https';
import type { Firestore, Query } from 'firebase-admin/firestore';
import { isLiveAdmin } from '../authz';
import {
  normalizeEmailDomain,
  resolveOrgIdForDomain,
} from '../classlinkShared';
import { isDistrictStaffEmail } from '../districtStaff';
import {
  addLogEntry,
  assertSupportStaffFeature,
  loadStaffGrants,
} from './grants';
import {
  SUPPORT_STAFF_GRANTS_COLLECTION,
  SUPPORT_STAFF_LOG_COLLECTION,
  SUPPORT_STAFF_MAX_STUDENTS_PER_CALL,
  schoolYearOf,
  supportStaffGrantId,
  testStudentKey,
  type SupportStaffGrant,
  type SupportStaffListEntry,
  type SupportStaffLogEntry,
  type SupportStaffLogRow,
} from './shared.gen';

export interface SupportStaffCaller {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  anonymous: boolean;
  studentRole: boolean;
  /** ID-token claims, so a deactivated admin fails isLiveAdmin. */
  claims?: unknown;
}

export interface SupportStaffDeps {
  now: () => number;
  /** ClassLink sourcedIds of the class's students, or null when the caller doesn't teach it (loadTaughtClassEnrollment). */
  taughtClassEnrollment: (
    teacherEmail: string,
    classId: string
  ) => Promise<Set<string> | null>;
  /** Dev: any teacher who owns a mock-class roster may use it; elsewhere only admins (as focus F3). */
  mockClassesOpen: () => boolean;
  /** ClassLink sourcedIds of the students in the staff member's own classes, except `skipClassId`; null when not ClassLink staff. */
  staffClassStudents: (
    staffEmail: string,
    skipClassId: string
  ) => Promise<Set<string> | null>;
}

const bad = (message: string): never => {
  throw new HttpsError('invalid-argument', message);
};
const denied = (message: string): never => {
  throw new HttpsError('permission-denied', message);
};

const grantsCol = (db: Firestore) =>
  db.collection(SUPPORT_STAFF_GRANTS_COLLECTION);

const EMAIL = /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/;
// No "/", no "__" (the grant id separator) and not "." or "..".
const ID = /^(?!\.\.?$)(?!.*__)[^/]{1,200}$/;

function readId(v: unknown, label: string): string {
  if (typeof v !== 'string' || !ID.test(v)) bad(`Missing ${label}.`);
  return v as string;
}

function readEmail(v: unknown): string {
  const e = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (!EMAIL.test(e) || e.length > 320) bad('Enter a staff email.');
  return e;
}

function readStudentIds(v: unknown, required: boolean): string[] | null {
  if (v === undefined || v === null) {
    if (required) bad('Select at least one student.');
    return null;
  }
  if (!Array.isArray(v) || v.length === 0) bad('Select at least one student.');
  const list = v as unknown[];
  if (list.length > SUPPORT_STAFF_MAX_STUDENTS_PER_CALL)
    bad('Too many students.');
  const ids = list.map((x) => readId(x, 'student'));
  return [...new Set(ids)];
}

/** A signed-in, verified, non-student, non-anonymous caller with the support-staff flag; returns the lowercased email. */
async function requireStaffCaller(
  db: Firestore,
  caller: SupportStaffCaller | null
): Promise<string> {
  if (
    !caller ||
    caller.anonymous ||
    caller.studentRole ||
    !caller.emailVerified ||
    !caller.email
  ) {
    throw new HttpsError('unauthenticated', 'Sign in with a staff account.');
  }
  const email = caller.email.trim().toLowerCase();
  await assertSupportStaffFeature(db, email, caller.uid);
  return email;
}

interface OwnedClass {
  rosterId: string;
  classId: string;
  kind: 'classlink' | 'test';
  orgId: string;
}

/** The caller's own roster as a ClassLink (or mock test) Class; hand-made rosters are refused (S11). */
async function loadOwnedClass(
  db: Firestore,
  caller: SupportStaffCaller,
  email: string,
  rosterId: string,
  deps: SupportStaffDeps
): Promise<OwnedClass> {
  const domain = normalizeEmailDomain(email);
  const orgId = domain ? await resolveOrgIdForDomain(db, domain) : null;
  if (!orgId) denied('Your account is not part of a school on SpartBoard.');
  const snap = await db.doc(`users/${caller.uid}/rosters/${rosterId}`).get();
  if (!snap.exists) throw new HttpsError('not-found', 'That class is gone.');
  const r = snap.data() ?? {};
  if (r.origin === 'classlink' && typeof r.classlinkClassId === 'string') {
    if (!ID.test(r.classlinkClassId)) denied('Only ClassLink classes.');
    return {
      rosterId,
      classId: r.classlinkClassId,
      kind: 'classlink',
      orgId: orgId as string,
    };
  }
  if (typeof r.testClassId === 'string' && ID.test(r.testClassId)) {
    // As focus F3: the caller must be an org member, and mock classes are open on dev or to admins.
    const member = await db
      .doc(`organizations/${orgId}/members/${email}`)
      .get();
    if (
      !member.exists ||
      (!deps.mockClassesOpen() &&
        !(await isLiveAdmin(db, email, caller.claims)))
    )
      denied('Only ClassLink classes.');
    return {
      rosterId,
      classId: r.testClassId,
      kind: 'test',
      orgId: orgId as string,
    };
  }
  return denied('Only ClassLink classes.');
}

/** Student keys enrolled in the Class right now: ClassLink sourcedIds, or test keys for a mock class. */
async function classEnrollment(
  db: Firestore,
  email: string,
  cls: OwnedClass,
  deps: SupportStaffDeps
): Promise<Set<string>> {
  if (cls.kind === 'test') {
    const doc = await db
      .doc(`organizations/${cls.orgId}/testClasses/${cls.classId}`)
      .get();
    const raw: unknown = doc.data()?.memberEmails;
    const emails = Array.isArray(raw)
      ? raw.filter((e): e is string => typeof e === 'string' && e.length > 0)
      : [];
    return new Set(emails.map(testStudentKey));
  }
  const enrolled = await deps.taughtClassEnrollment(email, cls.classId);
  if (!enrolled) denied('ClassLink does not list you as this class’s teacher.');
  return enrolled as Set<string>;
}

/** Live and pending grants on one roster this school year. */
async function rosterGrants(
  db: Firestore,
  teacherUid: string,
  rosterId: string,
  now: number
) {
  const snap = await grantsCol(db)
    .where('teacherUid', '==', teacherUid)
    .where('rosterId', '==', rosterId)
    .get();
  const year = schoolYearOf(now);
  return snap.docs
    .map((d) => ({ id: d.id, ref: d.ref, data: d.data() as SupportStaffGrant }))
    .filter((g) => g.data.schoolYear === year);
}

/** Staff email from input, checked to be district staff in the Class's org. */
async function readClassStaff(
  db: Firestore,
  raw: unknown,
  callerEmail: string,
  cls: OwnedClass
): Promise<string> {
  const staffEmail = readEmail(raw);
  if (staffEmail === callerEmail) bad('You already see this class.');
  const staffDomain = normalizeEmailDomain(staffEmail);
  const staffOrg = staffDomain
    ? await resolveOrgIdForDomain(db, staffDomain)
    : null;
  if (staffOrg !== cls.orgId || !(await isDistrictStaffEmail(db, staffEmail)))
    bad('That email is not a staff member in your district.');
  return staffEmail;
}

/** Students in this Class who are also in the staff member's own ClassLink classes, to pre-select them. */
export async function handleSuggestSupportStaffStudents(
  db: Firestore,
  caller: SupportStaffCaller | null,
  input: unknown,
  deps: SupportStaffDeps
): Promise<{ studentIds: string[] }> {
  const email = await requireStaffCaller(db, caller);
  const data = (input ?? {}) as Record<string, unknown>;
  const rosterId = readId(data.rosterId, 'class');
  const cls = await loadOwnedClass(
    db,
    caller as SupportStaffCaller,
    email,
    rosterId,
    deps
  );
  const staffEmail = await readClassStaff(db, data.staffEmail, email, cls);
  if (cls.kind === 'test') return { studentIds: [] };
  const enrolled = await classEnrollment(db, email, cls, deps);
  const theirs = await deps.staffClassStudents(staffEmail, cls.classId);
  if (!theirs) return { studentIds: [] };
  return { studentIds: [...enrolled].filter((id) => theirs.has(id)).sort() };
}

export async function handleAddSupportStaff(
  db: Firestore,
  caller: SupportStaffCaller | null,
  input: unknown,
  deps: SupportStaffDeps
): Promise<{ added: number; skipped: string[] }> {
  const email = await requireStaffCaller(db, caller);
  const c = caller as SupportStaffCaller;
  const data = (input ?? {}) as Record<string, unknown>;
  const rosterId = readId(data.rosterId, 'class');
  const requested = readStudentIds(data.studentIds, true) as string[];
  const cls = await loadOwnedClass(db, c, email, rosterId, deps);
  const staffEmail = await readClassStaff(db, data.staffEmail, email, cls);

  const enrolled = await classEnrollment(db, email, cls, deps);
  // A student ClassLink no longer lists is skipped and named back by id; the client has the names.
  const skipped = requested.filter((id) => !enrolled.has(id));
  const studentIds = requested.filter((id) => enrolled.has(id));
  if (studentIds.length === 0) return { added: 0, skipped };

  const now = deps.now();
  const year = schoolYearOf(now);
  const refs = studentIds.map((sid) =>
    grantsCol(db).doc(supportStaffGrantId(staffEmail, c.uid, rosterId, sid))
  );
  const existing = await db.getAll(...refs);
  const batch = db.batch();
  let added = 0;
  existing.forEach((snap, i) => {
    const prev = snap.data() as Partial<SupportStaffGrant> | undefined;
    const current = snap.exists && prev?.schoolYear === year;
    // A teacher grant already there is left as it is; an admin one (any approval) becomes the teacher's own.
    if (current && prev?.route === 'teacher') return;
    const fromAdmin = current && prev?.route === 'admin';
    const sid = studentIds[i];
    const grant: SupportStaffGrant = {
      staffEmail,
      teacherUid: c.uid,
      rosterId,
      classlinkClassId: cls.classId,
      studentSourcedId: sid,
      route: 'teacher',
      approval: 'approved',
      caseloadId: null,
      addedByEmail: email,
      addedAt: now,
      schoolYear: year,
    };
    batch.set(refs[i], grant);
    addLogEntry(db, batch, {
      action: 'grant-added',
      actorEmail: email,
      at: now,
      staffEmail,
      teacherUid: c.uid,
      classlinkClassId: cls.classId,
      studentSourcedId: sid,
      detail: fromAdmin
        ? { route: 'teacher', from: 'admin', was: prev?.approval ?? null }
        : { route: 'teacher' },
    });
    added++;
  });
  if (added > 0) await batch.commit();
  return { added, skipped };
}

export async function handleRemoveSupportStaff(
  db: Firestore,
  caller: SupportStaffCaller | null,
  input: unknown,
  deps: SupportStaffDeps
): Promise<{ removed: number; kept: number }> {
  const email = await requireStaffCaller(db, caller);
  const c = caller as SupportStaffCaller;
  const data = (input ?? {}) as Record<string, unknown>;
  const teacherUid =
    data.teacherUid === undefined ? c.uid : readId(data.teacherUid, 'teacher');
  const rosterId = readId(data.rosterId, 'class');
  const staffEmail = readEmail(data.staffEmail);
  const only = readStudentIds(data.studentIds, false);

  const isTeacher = teacherUid === c.uid;
  const isSelf = staffEmail === email;
  const isAdmin = await isLiveAdmin(db, email, c.claims);
  if (!isTeacher && !isSelf && !isAdmin)
    denied('Only the class teacher can remove staff.');

  const now = deps.now();
  const targets = (await rosterGrants(db, teacherUid, rosterId, now)).filter(
    (g) =>
      g.data.staffEmail === staffEmail &&
      (only === null || only.includes(g.data.studentSourcedId))
  );
  // S13: the teacher removes only teacher-added grants; staff remove themselves; admins remove any.
  const allowed = targets.filter(
    (g) => isSelf || isAdmin || g.data.route === 'teacher'
  );
  if (targets.length > 0 && allowed.length === 0)
    denied('Only an admin can remove staff an admin added.');

  const batch = db.batch();
  for (const g of allowed) {
    // Staff leaving an admin grant decline it, so the nightly caseload sync doesn't recreate it.
    const decline = isSelf && !isAdmin && g.data.route === 'admin';
    if (decline) batch.update(g.ref, { approval: 'declined' });
    else batch.delete(g.ref);
    addLogEntry(db, batch, {
      action: decline ? 'grant-declined' : 'grant-removed',
      actorEmail: email,
      at: now,
      staffEmail,
      teacherUid,
      classlinkClassId: g.data.classlinkClassId,
      studentSourcedId: g.data.studentSourcedId,
      detail: { route: g.data.route },
    });
  }
  if (allowed.length > 0) await batch.commit();
  return { removed: allowed.length, kept: targets.length - allowed.length };
}

export async function handleListSupportStaff(
  db: Firestore,
  caller: SupportStaffCaller | null,
  input: unknown,
  deps: SupportStaffDeps
): Promise<{ staff: SupportStaffListEntry[] }> {
  const email = await requireStaffCaller(db, caller);
  const c = caller as SupportStaffCaller;
  const data = (input ?? {}) as Record<string, unknown>;
  const rosterId = readId(data.rosterId, 'class');
  // Ownership and S11: only the teacher of a ClassLink Class sees its staff.
  await loadOwnedClass(db, c, email, rosterId, deps);

  const byStaff = new Map<string, SupportStaffListEntry>();
  for (const { data: g } of await rosterGrants(
    db,
    c.uid,
    rosterId,
    deps.now()
  )) {
    const entry = byStaff.get(g.staffEmail) ?? {
      staffEmail: g.staffEmail,
      students: [],
    };
    entry.students.push({
      studentSourcedId: g.studentSourcedId,
      route: g.route,
      approval: g.approval,
      addedByEmail: g.addedByEmail,
      addedAt: g.addedAt,
    });
    byStaff.set(g.staffEmail, entry);
  }
  const staff = [...byStaff.values()].sort((a, b) =>
    a.staffEmail.localeCompare(b.staffEmail)
  );
  return { staff };
}

const LOG_LIMIT = 300;

/** S22: the teacher of a Class reads its record; a staff member reads their own; an admin reads any. */
export async function handleListSupportStaffLog(
  db: Firestore,
  caller: SupportStaffCaller | null,
  input: unknown,
  deps: SupportStaffDeps
): Promise<{ entries: SupportStaffLogRow[] }> {
  const email = await requireStaffCaller(db, caller);
  const c = caller as SupportStaffCaller;
  const data = (input ?? {}) as Record<string, unknown>;
  let query: Query = db.collection(SUPPORT_STAFF_LOG_COLLECTION);
  let keep: (e: SupportStaffLogEntry) => boolean = () => true;
  if (data.rosterId !== undefined) {
    const rosterId = readId(data.rosterId, 'class');
    const cls = await loadOwnedClass(db, c, email, rosterId, deps);
    query = query
      .where('teacherUid', '==', c.uid)
      .where('classlinkClassId', '==', cls.classId);
  } else if (data.staffEmail !== undefined) {
    const staffEmail = readEmail(data.staffEmail);
    if (staffEmail !== email && !(await isLiveAdmin(db, email, c.claims)))
      denied('You can read only your own record.');
    query = query.where('staffEmail', '==', staffEmail);
  } else if (data.studentSourcedId !== undefined) {
    // C21: one student's record, cut to the caller's own Classes and the Classes their grants cover.
    const sid = readId(data.studentSourcedId, 'student');
    const granted = new Set(
      (await loadStaffGrants(db, email, deps.now()))
        .filter((g) => g.studentSourcedId === sid)
        .map((g) => `${g.teacherUid}/${g.classlinkClassId}`)
    );
    query = query.where('studentSourcedId', '==', sid);
    keep = (e) =>
      e.teacherUid === c.uid ||
      granted.has(`${e.teacherUid}/${e.classlinkClassId}`);
  } else {
    bad('Missing class or staff member.');
  }
  const year = schoolYearOf(deps.now());
  const snap = await query.get();
  // A note is logged once per Class it reaches; the reader sees one line.
  const notes = new Set<unknown>();
  const entries = snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as SupportStaffLogEntry) }))
    .filter((e) => e.schoolYear === year && keep(e))
    .filter((e) => {
      if (e.action !== 'note-written') return true;
      if (notes.has(e.detail.noteId)) return false;
      notes.add(e.detail.noteId);
      return true;
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, LOG_LIMIT);
  return { entries };
}

/** A deleted roster takes its grants with it, so staff never keep access to a class the teacher can no longer see. */
export async function handleRosterDeleted(
  db: Firestore,
  teacherUid: string,
  rosterId: string,
  actorEmail: string,
  now: number
): Promise<number> {
  const snap = await grantsCol(db)
    .where('teacherUid', '==', teacherUid)
    .where('rosterId', '==', rosterId)
    .get();
  // Each grant is a delete plus a record entry; stay under the 500-write batch cap.
  for (let i = 0; i < snap.docs.length; i += 200) {
    const batch = db.batch();
    for (const d of snap.docs.slice(i, i + 200)) {
      const g = d.data() as SupportStaffGrant;
      batch.delete(d.ref);
      addLogEntry(db, batch, {
        action: 'grant-removed',
        actorEmail,
        at: now,
        staffEmail: g.staffEmail,
        teacherUid,
        classlinkClassId: g.classlinkClassId,
        studentSourcedId: g.studentSourcedId,
        detail: { route: g.route, reason: 'class-deleted' },
      });
    }
    await batch.commit();
  }
  return snap.size;
}
