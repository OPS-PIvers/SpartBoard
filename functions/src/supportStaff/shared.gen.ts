// Generated from utils/supportStaff/contract.ts by tests/supportStaffSharedCopy.test.ts; rerun it with UPDATE_SUPPORT_STAFF_SHARED_COPY=1.
// Support staff shared contract (docs/plans/SUPPORT_STAFF.md); copied into functions/src/supportStaff/shared.gen.ts.

export const SUPPORT_STAFF_FEATURE_ID = 'support-staff';
/** C24: gates the run controls; ANDed with `support-staff`. */
export const SUPPORT_STAFF_RUN_FEATURE_ID = 'support-staff-run';

/** C7: what Support staff can do to one student's Quiz or Writing work. */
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

/** C10: the last run action on a student's response, written only by the run callables. */
export interface SupportRunMark {
  action: SupportRunAction;
  at: number;
  /** The Support staff member's display name, for the teacher's monitor. */
  byName: string;
}

/** Quiz: one student's pause and added time, written only by the run callables. */
export interface SupportRunState {
  /** Set while Support staff hold this student's attempt. */
  pausedAt?: number | null;
  /** Time added to this attempt's limit, pauses included. */
  extraMs?: number;
}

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
/** C15: one pointer per Support note or reply. The text is a file in the writer's Drive, never here. */
export const SUPPORT_NOTES_COLLECTION = 'support_notes';
/** C17: one doc per reader with the time they last opened each student's notes. */
export const SUPPORT_NOTES_SEEN_COLLECTION = 'support_notes_seen';

/** C25: one doc per held student, keyed by their pseudonymous uid. Functions write it; the quiz join rule reads it. */
export const SUPPORT_START_HOLDS_COLLECTION = 'support_start_holds';

/** C25: the Classes where an adult starts this student's quizzes, and the quizzes already started. No names. */
export interface SupportStartHoldDoc {
  studentSourcedId: string;
  /** ClassLink class id to true. */
  classes: Record<string, true>;
  /** Quiz session id to the time an adult pressed Start. */
  started: Record<string, number>;
  updatedAt: number;
  schoolYear: string;
}

/** Every support staff collection; each doc carries `schoolYear` and is purged at the rollover (S12). */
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
  /** Each class the student is shared in, sorted by class name; absent from older servers. */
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

/** S14/S15: the standing accommodation fields a shared set holds (the Edit Class accommodations editor's fields). */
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
  /** Lowercased email of whoever last set or cleared this setting (S17). */
  byEmail: string;
  at: number;
}

/** `support_accommodations/{supportAccommodationsId}`: written only by functions. */
export interface SupportAccommodationsDoc {
  studentSourcedId: string;
  /** Null for the student-wide set. */
  classlinkClassId: string | null;
  /** Only the keys in `SUPPORT_ACCOMMODATION_KEYS`; values are `StudentOverride` fields. */
  override: Partial<Record<SupportAccommodationKey, unknown>>;
  /** Class adjustments only: student-wide settings this Class turns off. */
  cleared: SupportAccommodationKey[];
  changes: Partial<Record<SupportAccommodationKey, SupportAccommodationChange>>;
  /** Class adjustments only: the teacher's roster defaults were carried in once (S15). */
  carriedIn: boolean;
  /** C25, Class adjustments only: an adult starts this student's quizzes in this Class. */
  startHold?: boolean;
  /** Who last switched `startHold`. */
  startHoldChange?: SupportAccommodationChange;
  updatedAt: number;
  schoolYear: string;
}

type SetLike = Pick<SupportAccommodationsDoc, 'override'> &
  Partial<Pick<SupportAccommodationsDoc, 'cleared' | 'changes'>>;

/** True when the Class's own value (or its clear) decides this setting: it was set after the student-wide one (S15). */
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

/** S14/S15: the student-wide set and the Class's adjustments, the latest edit to each setting winning. */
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

/** Who last changed each setting the merged set shows (S17). */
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

/** S16: a picture (in the author's own Drive, shared by link) or a reading passage. */
export interface StudentVersionStimulus {
  id: string;
  type: 'image' | 'text';
  /** image only; the url is rebuilt from it server-side. */
  driveFileId?: string;
  /** text only: the passage. */
  text?: string;
}

/** What a Student version replaces; `text` null keeps the wording, empty `stimuli` keeps the stimuli. */
export interface StudentVersionContent {
  text: string | null;
  stimuli: StudentVersionStimulus[];
}

/** One doc per (teacher, quiz, question, student, author) at `studentVersionId`. Functions write it; clients never read it. */
export interface StudentVersionDoc extends StudentVersionContent {
  teacherUid: string;
  quizId: string;
  questionId: string;
  studentSourcedId: string;
  /** The Class the author acted through (staff grants are per Class). */
  classlinkClassId: string;
  authorEmail: string;
  updatedAt: number;
  schoolYear: string;
}

export const STUDENT_VERSION_MAX_TEXT = 4000;
export const STUDENT_VERSION_MAX_STIMULI = 4;

/** S16: when two authors wrote one student's question, the latest save wins (ties go to the lower email). */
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

/** What the student app gets, by question id: no author, no ids beyond the stimulus ids. */
export type StudentVersionServed = Record<
  string,
  { text: string | null; stimuli: StudentVersionServedStimulus[] }
>;

/** Direct-render url of a link-shared Drive picture (as `driveImageUrl` builds it). */
export const studentVersionImageUrl = (driveFileId: string) =>
  `https://lh3.googleusercontent.com/d/${driveFileId}`;

/** One Student version as the teacher or staff editor lists it. */
export interface StudentVersionRow extends StudentVersionContent {
  id: string;
  questionId: string;
  studentSourcedId: string;
  classlinkClassId: string;
  authorEmail: string;
  updatedAt: number;
  /** The one the student gets (latest wins). */
  inUse: boolean;
}

/** C24: Support notes ride their own preview flag, ANDed with `support-staff`. */
export const SUPPORT_NOTES_FEATURE_ID = 'support-notes';

/** The writer's Drive folder for note files, under the app folder. */
export const SUPPORT_NOTES_DRIVE_FOLDER = 'Caseload';
export const SUPPORT_NOTE_MAX_TEXT = 4000;

/** `support_notes/{autoId}`: functions write it and clients never read it. No note text, title or name (C15). */
export interface SupportNotePointer {
  driveFileId: string;
  writerUid: string;
  writerEmail: string;
  /** ClassLink student `sourcedId`. */
  studentSourcedId: string;
  /** `supportNoteClassKey` of each Class the note was written through. */
  classKeys: string[];
  /** Uids of the teachers the writer chose (C14). */
  readerUids: string[];
  /** The note this one replies to; null for a note. */
  replyTo: string | null;
  at: number;
  /** Last time the writer changed the text; null when never. */
  editedAt: number | null;
  schoolYear: string;
}

/** Every field a pointer may hold; a test fails if a write adds another. */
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

/** listSupportNotesV1 row. `text` null means the file is gone or the writer's Drive can't be read. */
export interface SupportNoteRow {
  id: string;
  replyTo: string | null;
  writerEmail: string;
  /** "Last, First", read at call time. */
  writerName: string;
  mine: boolean;
  at: number;
  editedAt: number | null;
  /** Written or changed by someone else since the caller last opened this student's notes. */
  unread: boolean;
  readerUids: string[];
  text: string | null;
}

export interface SupportNotesResult {
  notes: SupportNoteRow[];
  /** Teachers the caller can choose as readers of a new note. */
  teacherUids: string[];
  /** Display names for every teacher uid above and on a row, read at call time. */
  teacherNames: Record<string, string>;
  /** The caller has the stored Drive access a note needs. */
  driveConnected: boolean;
}

export interface SaveSupportNoteInput {
  studentSourcedId: string;
  driveFileId: string;
  /** Chosen teachers; absent means all of them. Ignored on a reply. */
  teacherUids?: string[];
  replyTo?: string;
}

export interface EditSupportNoteInput {
  id: string;
  /** The new text, already saved as a new file in the writer's Drive. */
  driveFileId: string;
}

/** editSupportNoteV1 and deleteSupportNoteV1: the writer's file the client can now trash. */
export interface SupportNoteFileResult {
  oldFileId: string;
}

/** A note or reply time for ordering: its last edit, or when it was written. */
export const supportNoteActivity = (n: {
  at: number;
  editedAt: number | null;
}): number => n.editedAt ?? n.at;

/** getSupportNotesLatestV1: each student's newest readable message, for the Student supports table. */
export interface SupportNotesLatest {
  students: Record<
    string,
    { latest: SupportNoteRow; threads: number; unread: number }
  >;
}

/** A staff display name ("Jordan Lee") as "Lee, Jordan"; falls back to the email's name part, never the whole email. */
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

/** getSupportNotesUnreadV1: unread notes per student, for the Caseload and Student supports rails. */
export interface SupportNotesUnread {
  caseload: Record<string, number>;
  supports: Record<string, number>;
}
