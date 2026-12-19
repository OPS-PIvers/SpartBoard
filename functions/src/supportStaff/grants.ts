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

export async function assertSupportStaffFeature(
  db: Firestore,
  email: string | null,
  uid: string
): Promise<void> {
  const { isGlobalFeatureGranted } = await import('../featureGrant');
  if (
    !(await isGlobalFeatureGranted(db, SUPPORT_STAFF_FEATURE_ID, email, uid))
  ) {
    throw new HttpsError('permission-denied', 'Support staff is not on.');
  }
}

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
