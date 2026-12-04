// S14/S15 client side: shared accommodation sets merged into a teacher's roster defaults, and their callables.
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type { ClassRoster, Student, StudentOverride } from '@/types';
import { resolveStudentTargetRef } from '@/utils/studentTargetRef';
import {
  SUPPORT_ACCOMMODATION_KEYS,
  mergeSupportAccommodationChanges,
  mergeSupportAccommodations,
  type SupportAccommodationChange,
  type SupportAccommodationKey,
  type SupportAccommodationsDoc,
} from './contract';

export type SharedSet = Pick<
  SupportAccommodationsDoc,
  'override' | 'cleared' | 'changes' | 'carriedIn' | 'startHold'
>;
export interface SharedPair {
  wide: SharedSet | null;
  cls: SharedSet | null;
}
/** Class id, then student key: what `getSupportAccommodationsV1` returns a teacher. */
export type TeacherSharedSets = Record<string, Record<string, SharedPair>>;

export interface StaffSharedSets {
  wide: SharedSet | null;
  classes: Array<{
    teacherUid: string;
    classlinkClassId: string;
    cls: SharedSet | null;
  }>;
}

export type ChangesByKey = Partial<
  Record<SupportAccommodationKey, SupportAccommodationChange>
>;

const KEYS = new Set<string>(SUPPORT_ACCOMMODATION_KEYS);

/** The Class id grants use: the ClassLink class, or the mock class slug on dev. */
export const rosterSupportClassId = (
  roster: Pick<ClassRoster, 'classlinkClassId' | 'testClassId'>
): string | null => roster.classlinkClassId ?? roster.testClassId ?? null;

/** The student key grants use: ClassLink sourcedId, or "test:" plus the email. */
export const studentSupportKey = (
  student: Student,
  roster: Pick<ClassRoster, 'testClassId'>
): string | null => {
  const ref = resolveStudentTargetRef(student, roster);
  if (!ref) return null;
  return ref.kind === 'classlink'
    ? ref.sourcedId
    : `test:${ref.email.toLowerCase()}`;
};

const standingOnly = (o: StudentOverride | undefined) => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o ?? {}))
    if (KEYS.has(k) && v !== undefined) out[k] = v;
  return out;
};

const withoutStanding = (o: StudentOverride | undefined) => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o ?? {})) if (!KEYS.has(k)) out[k] = v;
  return out;
};

/** One student's standing accommodations; the roster file acts as the Class's adjustments until carried in (S15). */
export function sharedStudentOverride(
  file: StudentOverride | undefined,
  pair: SharedPair
): StudentOverride {
  const shared = mergeSupportAccommodations(pair.wide, pair.cls);
  const classSettings = pair.cls?.carriedIn ? {} : standingOnly(file);
  // Carry-in skips settings the Class set already has, so they win here too.
  for (const key of Object.keys(pair.cls?.changes ?? {}))
    delete classSettings[key];
  return {
    ...withoutStanding(file),
    ...shared,
    ...classSettings,
  } as StudentOverride;
}

/** The roster with each attached student's defaults replaced by their merged shared set. */
export function withSharedAccommodations(
  roster: ClassRoster,
  sets: TeacherSharedSets | null
): ClassRoster {
  const classId = rosterSupportClassId(roster);
  const byStudent = classId ? sets?.[classId] : undefined;
  if (!byStudent) return roster;
  const next = { ...(roster.defaultOverridesByStudentId ?? {}) };
  let touched = false;
  for (const student of roster.students) {
    const key = studentSupportKey(student, roster);
    const pair = key ? byStudent[key] : undefined;
    if (!pair) continue;
    const merged = sharedStudentOverride(next[student.id], pair);
    if (Object.keys(merged).length > 0) next[student.id] = merged;
    else delete next[student.id];
    touched = true;
  }
  return touched ? { ...roster, defaultOverridesByStudentId: next } : roster;
}

/** Who last changed each setting a student's shared set shows (S17). */
export const sharedChanges = (pair: SharedPair | undefined): ChangesByKey =>
  pair ? mergeSupportAccommodationChanges(pair.wide, pair.cls) : {};

export interface AccommodationsPatch {
  set: Partial<Record<SupportAccommodationKey, unknown>>;
  clear: SupportAccommodationKey[];
}

/** What changed between two standing overrides, as a save patch. */
export function diffStanding(
  before: StudentOverride | undefined,
  after: StudentOverride | undefined
): AccommodationsPatch {
  const a = standingOnly(before);
  const b = standingOnly(after);
  const patch: AccommodationsPatch = { set: {}, clear: [] };
  for (const key of SUPPORT_ACCOMMODATION_KEYS) {
    if (b[key] !== undefined) {
      if (JSON.stringify(a[key]) !== JSON.stringify(b[key]))
        patch.set[key] = b[key];
    } else if (a[key] !== undefined) {
      patch.clear.push(key);
    }
  }
  return patch;
}

export const isEmptyPatch = (p: AccommodationsPatch) =>
  Object.keys(p.set).length === 0 && p.clear.length === 0;

export interface SaveSharedInput {
  studentSourcedId: string;
  classlinkClassId: string | null;
  teacherUid?: string | null;
  set: AccommodationsPatch['set'];
  clear: AccommodationsPatch['clear'];
  carryIn?: boolean;
}

const savedListeners = new Set<() => void>();

/** Called after any shared set saves, from Caseload, Student supports or Edit Class. */
export function onSharedAccommodationsSaved(listener: () => void): () => void {
  savedListeners.add(listener);
  return () => savedListeners.delete(listener);
}

const notifySaved = () => savedListeners.forEach((l) => l());

export async function saveSharedAccommodations(
  input: SaveSharedInput
): Promise<void> {
  await httpsCallable(functions, 'saveSupportAccommodationsV1')(input);
  notifySaved();
}

/** C25: switch "Takes tests with Support staff" for one student in one Class. */
export interface SetStartHoldInput {
  studentSourcedId: string;
  classlinkClassId: string;
  /** The Class's teacher; null when the caller is that teacher. */
  teacherUid: string | null;
  on: boolean;
}

export async function setStartHold(input: SetStartHoldInput): Promise<void> {
  await httpsCallable(functions, 'setCaseloadStartHoldV1')(input);
  notifySaved();
}

/** C25: keys of the not-joined monitor rows whose student waits for an adult's Start in that roster's Class. */
export function heldStudentKeys(
  notJoined: ReadonlyArray<{
    key: string;
    studentUid: string | null;
    rosterId: string | null;
    studentId: string | null;
  }>,
  rosters: readonly ClassRoster[],
  sets: TeacherSharedSets | null,
  startedUids: ReadonlySet<string>
): ReadonlySet<string> {
  const out = new Set<string>();
  if (!sets) return out;
  for (const row of notJoined) {
    if (!row.studentUid || startedUids.has(row.studentUid)) continue;
    const roster = rosters.find((r) => r.id === row.rosterId);
    const student = roster?.students.find((s) => s.id === row.studentId);
    const classId = roster ? rosterSupportClassId(roster) : null;
    const key = roster && student ? studentSupportKey(student, roster) : null;
    if (classId && key && sets[classId]?.[key]?.cls?.startHold === true)
      out.add(row.key);
  }
  return out;
}

/** C25: the teacher's own Start for one student on their own quiz. */
export async function startHeldStudent(input: {
  sessionId: string;
  /** The student's pseudonymous uid, as the monitor row holds it. */
  studentUid: string;
}): Promise<void> {
  await httpsCallable(functions, 'startHeldStudentV1')(input);
}

export async function fetchTeacherSharedSets(): Promise<TeacherSharedSets> {
  const res = await httpsCallable<
    Record<string, never>,
    { classes: TeacherSharedSets }
  >(
    functions,
    'getSupportAccommodationsV1'
  )({});
  return res.data.classes;
}

export async function fetchStaffSharedSets(
  studentSourcedId: string
): Promise<StaffSharedSets> {
  const res = await httpsCallable<
    { studentSourcedId: string },
    StaffSharedSets
  >(
    functions,
    'getSupportAccommodationsV1'
  )({ studentSourcedId });
  return res.data;
}

/** S15: roster file settings for attached students not yet carried in; returns how many were sent. */
export async function carryInRosterDefaults(
  rosters: ClassRoster[],
  sets: TeacherSharedSets,
  failed: Set<string> = new Set()
): Promise<number> {
  let sent = 0;
  for (const roster of rosters) {
    const classId = rosterSupportClassId(roster);
    const byStudent = classId ? sets[classId] : undefined;
    if (!classId || !byStudent) continue;
    for (const student of roster.students) {
      const key = studentSupportKey(student, roster);
      const pair = key ? byStudent[key] : undefined;
      const failKey = `${classId}\u0000${key}`;
      if (!key || !pair || pair.cls?.carriedIn || failed.has(failKey)) continue;
      // Sent even when empty, so the Class is marked carried in and the file stops counting.
      const set = standingOnly(
        roster.defaultOverridesByStudentId?.[student.id]
      );
      try {
        await saveSharedAccommodations({
          studentSourcedId: key,
          classlinkClassId: classId,
          set,
          clear: [],
          carryIn: true,
        });
        sent += 1;
      } catch {
        failed.add(failKey);
      }
    }
  }
  return sent;
}

/** Teacher edits from Edit Class pushed to the Class's shared set, for attached students only. */
export async function pushTeacherEdits(
  roster: ClassRoster,
  sets: TeacherSharedSets | null,
  before: Record<string, StudentOverride>,
  after: Record<string, StudentOverride>
): Promise<{ sent: number; failed: number }> {
  const classId = rosterSupportClassId(roster);
  const byStudent = classId ? sets?.[classId] : undefined;
  if (!classId || !byStudent) return { sent: 0, failed: 0 };
  let sent = 0;
  let failed = 0;
  for (const student of roster.students) {
    const key = studentSupportKey(student, roster);
    if (!key || !byStudent[key]) continue;
    const patch = diffStanding(before[student.id], after[student.id]);
    if (isEmptyPatch(patch)) continue;
    try {
      await saveSharedAccommodations({
        studentSourcedId: key,
        classlinkClassId: classId,
        ...patch,
      });
      sent += 1;
    } catch {
      failed += 1;
    }
  }
  return { sent, failed };
}
