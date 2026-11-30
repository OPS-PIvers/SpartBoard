// Generated from utils/supportStaff/contract.ts by tests/supportStaffSharedCopy.test.ts; rerun it with UPDATE_SUPPORT_STAFF_SHARED_COPY=1.
// Support staff shared contract (docs/plans/SUPPORT_STAFF.md); copied into functions/src/supportStaff/shared.gen.ts.

export const SUPPORT_STAFF_FEATURE_ID = 'support-staff';

/** One doc per (staff member, teacher's Class, student). Functions write it; clients never read it. */
export const SUPPORT_STAFF_GRANTS_COLLECTION = 'support_staff_grants';
/** Admin by-student route (S7-S9): one doc per (staff member, student); the nightly sync expands it into grants. */
export const SUPPORT_STAFF_CASELOAD_COLLECTION = 'support_staff_caseload';
/** S14/S15: student-wide set (classlinkClassId null) and per-Class adjustments, keyed by ClassLink IDs. */
export const SUPPORT_ACCOMMODATIONS_COLLECTION = 'support_accommodations';
/** S16: one doc per (quiz, question, student, author). */
export const STUDENT_VERSIONS_COLLECTION = 'student_versions';
/** S22: append-only record of adds, removals and edits. */
export const SUPPORT_STAFF_LOG_COLLECTION = 'support_staff_log';
/** S23: one doc per staff member with the assignment ids they have opened. */
export const SUPPORT_STAFF_SEEN_COLLECTION = 'support_staff_seen';

/** Every support staff collection; each doc carries `schoolYear` and is purged at the rollover (S12). */
export const SUPPORT_STAFF_COLLECTIONS = [
  SUPPORT_STAFF_GRANTS_COLLECTION,
  SUPPORT_STAFF_CASELOAD_COLLECTION,
  SUPPORT_ACCOMMODATIONS_COLLECTION,
  STUDENT_VERSIONS_COLLECTION,
  SUPPORT_STAFF_LOG_COLLECTION,
  SUPPORT_STAFF_SEEN_COLLECTION,
] as const;

export type SupportStaffRoute = 'teacher' | 'admin';
/** S10: an admin add waits on each teacher when the org setting is Approval. Only `approved` grants give access. */
export type SupportStaffApproval = 'approved' | 'pending' | 'declined';
/** S10 org setting, stored at admin_settings/support_staff `teacherNotice`. */
export type SupportStaffTeacherNotice = 'notice' | 'approval' | 'silent';
export const SUPPORT_STAFF_SETTINGS_DOC = 'support_staff';

export interface SupportStaffGrant {
  /** Lowercased staff email; staff may be added before they ever sign in, so there is no uid. */
  staffEmail: string;
  teacherUid: string;
  rosterId: string;
  classlinkClassId: string;
  /** ClassLink student `sourcedId`. No name is ever stored (S21). */
  studentSourcedId: string;
  route: SupportStaffRoute;
  approval: SupportStaffApproval;
  /** Set on admin-route grants: the caseload doc this grant was expanded from. */
  caseloadId: string | null;
  addedByEmail: string;
  addedAt: number;
  schoolYear: string;
  /** S10 Notice: an admin add the teacher has not dismissed yet. */
  teacherNoticePending?: boolean;
}

/** S10: how an admin add lands on a teacher's Class. */
export function adminGrantApproval(
  notice: SupportStaffTeacherNotice
): Pick<SupportStaffGrant, 'approval' | 'teacherNoticePending'> {
  return notice === 'approval'
    ? { approval: 'pending', teacherNoticePending: false }
    : { approval: 'approved', teacherNoticePending: notice === 'notice' };
}

/** Reads `admin_settings/support_staff`; anything unknown is the Notice default. */
export function readTeacherNotice(data: unknown): SupportStaffTeacherNotice {
  const v =
    typeof data === 'object' && data !== null
      ? (data as { teacherNotice?: unknown }).teacherNotice
      : undefined;
  return v === 'approval' || v === 'silent' ? v : 'notice';
}

/** listSupportStaffRequestsV1: an admin-added grant waiting on the teacher, or a Notice they haven't dismissed. */
export interface SupportStaffRequestRow {
  grantId: string;
  staffEmail: string;
  rosterId: string;
  classlinkClassId: string;
  studentSourcedId: string;
  approval: SupportStaffApproval;
  addedByEmail: string;
  addedAt: number;
}

/** listSupportStaffCaseloadV1: one by-student entry as the admin tool lists it. */
export interface SupportStaffCaseloadRow {
  id: string;
  staffEmail: string;
  studentSourcedId: string;
  /** "Last, First" from ClassLink at read time; null when ClassLink can't name the student. */
  studentName: string | null;
  grade: string | null;
  addedByEmail: string;
  addedAt: number;
  /** Classes where the grant is approved, waiting on the teacher, or declined. */
  classes: number;
  waiting: number;
  declined: number;
}

export interface SupportStaffCaseloadEntry {
  staffEmail: string;
  studentSourcedId: string;
  /** Building the adding admin acted for; null for a district admin (S9). */
  buildingId: string | null;
  addedByEmail: string;
  addedAt: number;
  schoolYear: string;
}

export type SupportStaffLogAction =
  | 'grant-added'
  | 'grant-removed'
  | 'grant-approved'
  | 'grant-declined'
  | 'caseload-added'
  | 'caseload-removed'
  | 'accommodations-changed'
  | 'student-version-saved'
  | 'student-version-removed';

export interface SupportStaffLogEntry {
  action: SupportStaffLogAction;
  actorEmail: string;
  at: number;
  /** The staff member the entry is about; the teacher and that staff member can read it. */
  staffEmail: string | null;
  teacherUid: string | null;
  classlinkClassId: string | null;
  studentSourcedId: string | null;
  /** Short machine detail (changed setting keys, question id); never names or free text. */
  detail: Record<string, string | number | boolean | null>;
  schoolYear: string;
}

/** Firestore doc ids can't contain "/"; these ids never hold one. */
const part = (s: string) => s.replace(/\//g, '_');

export const supportStaffGrantId = (
  staffEmail: string,
  teacherUid: string,
  rosterId: string,
  studentSourcedId: string
) =>
  [teacherUid, rosterId, studentSourcedId, staffEmail.trim().toLowerCase()]
    .map(part)
    .join('__');

export const supportStaffCaseloadId = (
  staffEmail: string,
  studentSourcedId: string
) => [studentSourcedId, staffEmail.trim().toLowerCase()].map(part).join('__');

/** `classlinkClassId` null is the student-wide set. */
export const supportAccommodationsId = (
  studentSourcedId: string,
  classlinkClassId: string | null
) => [studentSourcedId, classlinkClassId ?? '_all'].map(part).join('__');

export const studentVersionId = (
  quizId: string,
  questionId: string,
  studentSourcedId: string,
  authorEmail: string
) =>
  [quizId, questionId, studentSourcedId, authorEmail.trim().toLowerCase()]
    .map(part)
    .join('__');

/** School year label ("2026-27"); it rolls over on 1 August, midnight Central (ADR 0010). */
export function schoolYearOf(ms: number): string {
  const d = new Date(ms - 5 * 60 * 60 * 1000);
  const y = d.getUTCFullYear();
  const start = d.getUTCMonth() >= 7 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** Mock test-class students have no sourcedId; dev grants key them as "test:" plus the lowercased email. */
export const testStudentKey = (email: string) =>
  `test:${email.trim().toLowerCase()}`;

/** Max students one add call may attach. */
export const SUPPORT_STAFF_MAX_STUDENTS_PER_CALL = 200;

/** One student on a staff member's row in listSupportStaffV1. */
export interface SupportStaffListStudent {
  studentSourcedId: string;
  route: SupportStaffRoute;
  approval: SupportStaffApproval;
  addedByEmail: string;
  addedAt: number;
}

/** listSupportStaffV1: one staff member on a teacher's Class, with every student they are attached to there. */
export interface SupportStaffListEntry {
  staffEmail: string;
  students: SupportStaffListStudent[];
}

/** listSupportStaffLogV1 row. */
export interface SupportStaffLogRow extends SupportStaffLogEntry {
  id: string;
}
