// Support staff grant checks (docs/plans/SUPPORT_STAFF.md, ADR 0015); every staff callable gates through these.
import { HttpsError } from 'firebase-functions/v2/https';
import type { Firestore, WriteBatch } from 'firebase-admin/firestore';
import {
  SUPPORT_STAFF_CASELOAD_COLLECTION,
  SUPPORT_STAFF_FEATURE_ID,
  SUPPORT_STAFF_GRANTS_COLLECTION,
  SUPPORT_STAFF_LOG_COLLECTION,
  schoolYearOf,
  type SupportStaffGrant,
  type SupportStaffLogEntry,
} from './shared.gen';

const str = (v: unknown): v is string => typeof v === 'string' && v !== '';

/** A stored grant that gives access now: approved and from this school year (S10, S12). */
export function liveGrant(
  data: unknown,
  now: number
): SupportStaffGrant | null {
  if (typeof data !== 'object' || data === null) return null;
  const g = data as Partial<SupportStaffGrant>;
  if (
    !str(g.staffEmail) ||
    !str(g.teacherUid) ||
    !str(g.rosterId) ||
    !str(g.classlinkClassId) ||
    !str(g.studentSourcedId) ||
    g.approval !== 'approved' ||
    g.schoolYear !== schoolYearOf(now)
  ) {
    return null;
  }
  return g as SupportStaffGrant;
}

/** Every live grant a staff member holds, across all teachers. */
export async function loadStaffGrants(
  db: Firestore,
  staffEmail: string,
  now: number
): Promise<SupportStaffGrant[]> {
  const snap = await db
    .collection(SUPPORT_STAFF_GRANTS_COLLECTION)
    .where('staffEmail', '==', staffEmail.trim().toLowerCase())
    .get();
  return snap.docs
    .map((d) => liveGrant(d.data(), now))
    .filter((g): g is SupportStaffGrant => g !== null);
}

/** True when someone added this staff member this school year: a live grant or an admin by-student entry. */
export async function hasSupportStaffCaseload(
  db: Firestore,
  staffEmail: string,
  now: number
): Promise<boolean> {
  const [grants, snap] = await Promise.all([
    loadStaffGrants(db, staffEmail, now),
    db
      .collection(SUPPORT_STAFF_CASELOAD_COLLECTION)
      .where('staffEmail', '==', staffEmail.trim().toLowerCase())
      .get(),
  ]);
  if (grants.length > 0) return true;
  const year = schoolYearOf(now);
  return snap.docs.some((d) => d.get('schoolYear') === year);
}

/** The ClassLink student ids a staff member may see in one teacher's Class (S3). Empty means none. */
export async function attachedStudentIds(
  db: Firestore,
  staffEmail: string,
  teacherUid: string,
  classlinkClassId: string,
  now: number
): Promise<Set<string>> {
  const snap = await db
    .collection(SUPPORT_STAFF_GRANTS_COLLECTION)
    .where('staffEmail', '==', staffEmail.trim().toLowerCase())
    .where('teacherUid', '==', teacherUid)
    .where('classlinkClassId', '==', classlinkClassId)
    .get();
  const ids = new Set<string>();
  for (const d of snap.docs) {
    const g = liveGrant(d.data(), now);
    if (g) ids.add(g.studentSourcedId);
  }
  return ids;
}

/** Throws permission-denied unless the staff member holds a live grant for this student in this Class. */
export async function assertAttached(
  db: Firestore,
  staffEmail: string,
  teacherUid: string,
  classlinkClassId: string,
  studentSourcedId: string,
  now: number
): Promise<void> {
  const ids = await attachedStudentIds(
    db,
    staffEmail,
    teacherUid,
    classlinkClassId,
    now
  );
  if (!ids.has(studentSourcedId)) {
    throw new HttpsError('permission-denied', 'Not attached to this student.');
  }
}

/** S24 gate: the caller passes the `support-staff` preview flag. */
export async function assertSupportStaffFeature(
  db: Firestore,
  email: string | null,
  uid: string
): Promise<void> {
  // Lazy: featureGrant pulls heavy deps a staff callable otherwise doesn't need.
  const { isGlobalFeatureGranted } = await import('../featureGrant');
  if (
    !(await isGlobalFeatureGranted(db, SUPPORT_STAFF_FEATURE_ID, email, uid))
  ) {
    throw new HttpsError('permission-denied', 'Support staff is not on.');
  }
}

/** S22: queue one record entry on a batch; `schoolYear` is stamped here. */
export function addLogEntry(
  db: Firestore,
  batch: WriteBatch,
  entry: Omit<SupportStaffLogEntry, 'schoolYear'>
): void {
  batch.create(db.collection(SUPPORT_STAFF_LOG_COLLECTION).doc(), {
    ...entry,
    schoolYear: schoolYearOf(entry.at),
  });
}
