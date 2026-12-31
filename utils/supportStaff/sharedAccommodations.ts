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
} from '@/functions/src/shared/supportStaff';

export type SharedSet = Pick<
  SupportAccommodationsDoc,
  'override' | 'cleared' | 'changes' | 'carriedIn' | 'startHold'
>;
export interface SharedPair {
  wide: SharedSet | null;
  cls: SharedSet | null;
}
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

export const rosterSupportClassId = (
  roster: Pick<ClassRoster, 'classlinkClassId' | 'testClassId'>
): string | null => roster.classlinkClassId ?? roster.testClassId ?? null;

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

export function sharedStudentOverride(
  file: StudentOverride | undefined,
  pair: SharedPair
): StudentOverride {
  const shared = mergeSupportAccommodations(pair.wide, pair.cls);
  const classSettings = pair.cls?.carriedIn ? {} : standingOnly(file);
  for (const key of Object.keys(pair.cls?.changes ?? {}))
    delete classSettings[key];
  return {
    ...withoutStanding(file),
    ...shared,
    ...classSettings,
  } as StudentOverride;
}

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

export const sharedChanges = (pair: SharedPair | undefined): ChangesByKey =>
  pair ? mergeSupportAccommodationChanges(pair.wide, pair.cls) : {};

export interface AccommodationsPatch {
  set: Partial<Record<SupportAccommodationKey, unknown>>;
  clear: SupportAccommodationKey[];
}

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

export interface SetStartHoldInput {
  studentSourcedId: string;
  classlinkClassId: string;
  teacherUid: string | null;
  on: boolean;
}

export async function setStartHold(input: SetStartHoldInput): Promise<void> {
  await httpsCallable(functions, 'setCaseloadStartHoldV1')(input);
  notifySaved();
}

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

export async function startHeldStudent(input: {
  sessionId: string;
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

export async function pushTeacherEdits(
  roster: ClassRoster,
  sets: TeacherSharedSets | null,
  before: Record<string, StudentOverride>,
  after: Record<string, StudentOverride>
): Promise<{ sent: number; failedStudentIds: string[] }> {
  const classId = rosterSupportClassId(roster);
  const byStudent = classId ? sets?.[classId] : undefined;
  if (!classId || !byStudent) return { sent: 0, failedStudentIds: [] };
  let sent = 0;
  const failedStudentIds: string[] = [];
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
      failedStudentIds.push(student.id);
    }
  }
  return { sent, failedStudentIds };
}
