// Generated from utils/supportStaff/contract.ts by tests/supportStaffSharedCopy.test.ts; rerun it with UPDATE_SUPPORT_STAFF_SHARED_COPY=1.
export const SUPPORT_STAFF_FEATURE_ID = 'support-staff';
export const SUPPORT_STAFF_RUN_FEATURE_ID = 'support-staff-run';

export const SUPPORT_RUN_ACTIONS = [
  'reopen',
  'unlock',
  'pause',
  'resume',
  'end',
  'add-time',
  'start',
] as const;
export type SupportRunAction = (typeof SUPPORT_RUN_ACTIONS)[number];
export type SupportRunKind = 'quiz' | 'writing';
export const SUPPORT_RUN_MAX_MINUTES = 120;

export interface SupportRunMark {
  action: SupportRunAction;
  at: number;
  byName?: string;
}

export type SupportActors = Record<string, { at: number; name: string }>;

export function namedSupportMark<T extends SupportRunMark>(
  mark: T | null | undefined,
  actor: SupportActors[string] | undefined
): T | null {
  if (!mark) return null;
  return !mark.byName && actor?.at === mark.at
    ? { ...mark, byName: actor.name }
    : mark;
}

export interface SupportRunState {
  pausedAt?: number | null;
  extraMs?: number;
}

export const SUPPORT_STAFF_GRANTS_COLLECTION = 'support_staff_grants';
export const SUPPORT_STAFF_CASELOAD_COLLECTION = 'support_staff_caseload';
export const SUPPORT_ACCOMMODATIONS_COLLECTION = 'support_accommodations';
export const STUDENT_VERSIONS_COLLECTION = 'student_versions';
export const SUPPORT_STAFF_LOG_COLLECTION = 'support_staff_log';
export const SUPPORT_STAFF_SEEN_COLLECTION = 'support_staff_seen';
export const SUPPORT_NOTES_COLLECTION = 'support_notes';
export const SUPPORT_NOTES_SEEN_COLLECTION = 'support_notes_seen';

export const SUPPORT_START_HOLDS_COLLECTION = 'support_start_holds';

export interface SupportStartHoldDoc {
  studentSourcedId: string;
  classes: Record<string, true>;
  started: Record<string, number>;
  updatedAt: number;
  schoolYear: string;
}

export const SUPPORT_STAFF_COLLECTIONS = [
  SUPPORT_STAFF_GRANTS_COLLECTION,
  SUPPORT_STAFF_CASELOAD_COLLECTION,
  SUPPORT_ACCOMMODATIONS_COLLECTION,
  STUDENT_VERSIONS_COLLECTION,
  SUPPORT_STAFF_LOG_COLLECTION,
  SUPPORT_STAFF_SEEN_COLLECTION,
  SUPPORT_NOTES_COLLECTION,
  SUPPORT_NOTES_SEEN_COLLECTION,
  SUPPORT_START_HOLDS_COLLECTION,
] as const;

export type SupportStaffRoute = 'teacher' | 'admin';
export type SupportStaffApproval = 'approved' | 'pending' | 'declined';
export type SupportStaffTeacherNotice = 'notice' | 'approval' | 'silent';
export const SUPPORT_STAFF_SETTINGS_DOC = 'support_staff';

export interface SupportStaffGrant {
  staffEmail: string;
  teacherUid: string;
  rosterId: string;
  classlinkClassId: string;
  studentSourcedId: string;
  route: SupportStaffRoute;
  approval: SupportStaffApproval;
  caseloadId: string | null;
  addedByEmail: string;
  addedAt: number;
  schoolYear: string;
  teacherNoticePending?: boolean;
}

export function adminGrantApproval(
  notice: SupportStaffTeacherNotice
): Pick<SupportStaffGrant, 'approval' | 'teacherNoticePending'> {
  return notice === 'approval'
    ? { approval: 'pending', teacherNoticePending: false }
    : { approval: 'approved', teacherNoticePending: notice === 'notice' };
}

export function readTeacherNotice(data: unknown): SupportStaffTeacherNotice {
  const v =
    typeof data === 'object' && data !== null
      ? (data as { teacherNotice?: unknown }).teacherNotice
      : undefined;
  return v === 'approval' || v === 'silent' ? v : 'notice';
}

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

export interface SupportStaffCaseloadRow {
  id: string;
  staffEmail: string;
  studentSourcedId: string;
  studentName: string | null;
  grade: string | null;
  addedByEmail: string;
  addedAt: number;
  classes: number;
  waiting: number;
  declined: number;
  classList?: SupportStaffCaseloadClass[];
}

export interface SupportStaffCaseloadClass {
  className: string;
  teacherName: string;
  approval: SupportStaffApproval;
}

export interface SupportStaffCaseloadEntry {
  staffEmail: string;
  studentSourcedId: string;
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
  | 'student-version-chosen'
  | 'student-version-removed'
  | 'note-written'
  | 'note-edited'
  | 'note-deleted'
  | 'run-reopen'
  | 'run-unlock'
  | 'run-pause'
  | 'run-resume'
  | 'run-end'
  | 'run-add-time'
  | 'run-paper-copy'
  | 'run-start'
  | 'start-hold-changed';

export interface SupportStaffLogEntry {
  action: SupportStaffLogAction;
  actorEmail: string;
  at: number;
  staffEmail: string | null;
  teacherUid: string | null;
  classlinkClassId: string | null;
  studentSourcedId: string | null;
  detail: Record<string, string | number | boolean | null>;
  schoolYear: string;
}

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

export const supportAccommodationsId = (
  studentSourcedId: string,
  classlinkClassId: string | null
) => [studentSourcedId, classlinkClassId ?? '_all'].map(part).join('__');

export const studentVersionId = (
  teacherUid: string,
  quizId: string,
  questionId: string,
  studentSourcedId: string,
  authorEmail: string
) =>
  [
    teacherUid,
    quizId,
    questionId,
    studentSourcedId,
    authorEmail.trim().toLowerCase(),
  ]
    .map(part)
    .join('__');

export function schoolYearOf(ms: number): string {
  const d = new Date(ms - 5 * 60 * 60 * 1000);
  const y = d.getUTCFullYear();
  const start = d.getUTCMonth() >= 7 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export const testStudentKey = (email: string) =>
  `test:${email.trim().toLowerCase()}`;

export const SUPPORT_STAFF_MAX_STUDENTS_PER_CALL = 200;

export interface SupportStaffListStudent {
  studentSourcedId: string;
  route: SupportStaffRoute;
  approval: SupportStaffApproval;
  addedByEmail: string;
  addedAt: number;
}

export interface SupportStaffListEntry {
  staffEmail: string;
  students: SupportStaffListStudent[];
}

export interface SupportStaffLogRow extends SupportStaffLogEntry {
  id: string;
}

export const SUPPORT_ACCOMMODATION_KEYS = [
  'answerChoices',
  'modifiedQuestions',
  'modificationLevel',
  'timeMultiplier',
  'blockCopyPaste',
  'tabWarningThreshold',
  'tabAwayLimit',
  'readAloud',
  'speechToText',
  'language',
  'supports',
] as const;
export type SupportAccommodationKey =
  (typeof SUPPORT_ACCOMMODATION_KEYS)[number];

export interface SupportAccommodationChange {
  byEmail: string;
  at: number;
}

export interface SupportAccommodationsDoc {
  studentSourcedId: string;
  classlinkClassId: string | null;
  override: Partial<Record<SupportAccommodationKey, unknown>>;
  cleared: SupportAccommodationKey[];
  changes: Partial<Record<SupportAccommodationKey, SupportAccommodationChange>>;
  carriedIn: boolean;
  startHold?: boolean;
  startHoldChange?: SupportAccommodationChange;
  updatedAt: number;
  schoolYear: string;
}

type SetLike = Pick<SupportAccommodationsDoc, 'override'> &
  Partial<Pick<SupportAccommodationsDoc, 'cleared' | 'changes'>>;

function classDecides(
  key: SupportAccommodationKey,
  wide: SetLike | null | undefined,
  cls: SetLike | null | undefined
): boolean {
  if (!cls) return false;
  const classHas =
    cls.override[key] !== undefined || (cls.cleared ?? []).includes(key);
  if (!classHas) return false;
  if (wide?.override[key] === undefined && !wide?.changes?.[key]) return true;
  return (cls.changes?.[key]?.at ?? 0) >= (wide.changes?.[key]?.at ?? 0);
}

export function mergeSupportAccommodations(
  wide: SetLike | null | undefined,
  cls: SetLike | null | undefined
): Partial<Record<SupportAccommodationKey, unknown>> {
  const out: Partial<Record<SupportAccommodationKey, unknown>> = {};
  for (const key of SUPPORT_ACCOMMODATION_KEYS) {
    const value = classDecides(key, wide, cls)
      ? cls?.override[key]
      : wide?.override[key];
    if (value !== undefined) out[key] = value;
  }
  return out;
}

export function mergeSupportAccommodationChanges(
  wide: SetLike | null | undefined,
  cls: SetLike | null | undefined
): Partial<Record<SupportAccommodationKey, SupportAccommodationChange>> {
  const out: Partial<
    Record<SupportAccommodationKey, SupportAccommodationChange>
  > = {};
  for (const key of SUPPORT_ACCOMMODATION_KEYS) {
    const change = classDecides(key, wide, cls)
      ? cls?.changes?.[key]
      : wide?.changes?.[key];
    if (change) out[key] = change;
  }
  return out;
}

export interface StudentVersionStimulus {
  id: string;
  type: 'image' | 'text';
  driveFileId?: string;
  text?: string;
}

export interface StudentVersionContent {
  text: string | null;
  stimuli: StudentVersionStimulus[];
}

export interface StudentVersionDoc extends StudentVersionContent {
  teacherUid: string;
  quizId: string;
  questionId: string;
  studentSourcedId: string;
  classlinkClassId: string;
  authorEmail: string;
  updatedAt: number;
  schoolYear: string;
}

export const STUDENT_VERSION_MAX_TEXT = 4000;
export const STUDENT_VERSION_MAX_STIMULI = 4;

export function pickStudentVersions<
  T extends Pick<
    StudentVersionDoc,
    'questionId' | 'studentSourcedId' | 'authorEmail' | 'updatedAt'
  >,
>(docs: readonly T[]): Map<string, T> {
  const out = new Map<string, T>();
  for (const d of docs) {
    const key = `${d.studentSourcedId}\u0000${d.questionId}`;
    const cur = out.get(key);
    if (
      !cur ||
      d.updatedAt > cur.updatedAt ||
      (d.updatedAt === cur.updatedAt && d.authorEmail < cur.authorEmail)
    ) {
      out.set(key, d);
    }
  }
  return out;
}

export interface StudentVersionServedStimulus {
  id: string;
  type: 'image' | 'text';
  url: string;
  text?: string;
}

export type StudentVersionServed = Record<
  string,
  { text: string | null; stimuli: StudentVersionServedStimulus[] }
>;

export const studentVersionImageUrl = (driveFileId: string) =>
  `https://lh3.googleusercontent.com/d/${driveFileId}`;

export interface StudentVersionRow extends StudentVersionContent {
  id: string;
  questionId: string;
  studentSourcedId: string;
  classlinkClassId: string;
  authorEmail: string;
  updatedAt: number;
  inUse: boolean;
}

export const SUPPORT_NOTES_FEATURE_ID = 'support-notes';

export const SUPPORT_NOTES_DRIVE_FOLDER = 'Caseload';
export const SUPPORT_NOTE_MAX_TEXT = 4000;

export interface SupportNotePointer {
  driveFileId: string;
  writerUid: string;
  writerEmail: string;
  studentSourcedId: string;
  classKeys: string[];
  readerUids: string[];
  replyTo: string | null;
  at: number;
  editedAt: number | null;
  schoolYear: string;
}

export const SUPPORT_NOTE_POINTER_FIELDS = [
  'driveFileId',
  'writerUid',
  'writerEmail',
  'studentSourcedId',
  'classKeys',
  'readerUids',
  'replyTo',
  'at',
  'editedAt',
  'schoolYear',
] as const satisfies readonly (keyof SupportNotePointer)[];

export const supportNoteClassKey = (
  teacherUid: string,
  classlinkClassId: string
) => `${teacherUid}/${classlinkClassId}`;

export interface SupportNoteRow {
  id: string;
  replyTo: string | null;
  writerEmail: string;
  writerName: string;
  mine: boolean;
  at: number;
  editedAt: number | null;
  unread: boolean;
  readerUids: string[];
  text: string | null;
}

export interface SupportNotesResult {
  notes: SupportNoteRow[];
  teacherUids: string[];
  teacherNames: Record<string, string>;
  driveConnected: boolean;
}

export interface SaveSupportNoteInput {
  studentSourcedId: string;
  driveFileId: string;
  teacherUids?: string[];
  replyTo?: string;
}

export interface EditSupportNoteInput {
  id: string;
  driveFileId: string;
}

export interface SupportNoteFileResult {
  oldFileId: string;
}

export const supportNoteActivity = (n: {
  at: number;
  editedAt: number | null;
}): number => n.editedAt ?? n.at;

export interface SupportNotesLatest {
  students: Record<
    string,
    { latest: SupportNoteRow; threads: number; unread: number }
  >;
}

export function staffLastFirst(name: string, email: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2)
    return `${words[words.length - 1]}, ${words.slice(0, -1).join(' ')}`;
  if (words.length === 1) return words[0];
  const parts = email
    .split('@')[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1));
  if (parts.length >= 2)
    return `${parts[parts.length - 1]}, ${parts.slice(0, -1).join(' ')}`;
  return parts[0] ?? 'Staff member';
}

export interface SupportNotesUnread {
  caseload: Record<string, number>;
  supports: Record<string, number>;
}
