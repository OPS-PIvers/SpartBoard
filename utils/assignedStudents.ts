import type { ClassRoster, Student, StudentTargetRef } from '@/types';
import {
  resolveStudentTargetRef,
  studentTargetRefKey,
} from '@/utils/studentTargetRef';
import {
  compareLastFirst,
  compareNameText,
  lastFirst,
} from '@/utils/studentName';

/** The targeting fields every assignment kind shares. */
export interface PickedTargetFields {
  targetMode?: 'class' | 'students';
  targetStudents?: StudentTargetRef[];
  rosterIds?: string[];
  /** Session class ids a class run narrowed to its picked students (Assign's per-class picks). */
  studentTargetClassIds?: string[];
}

export interface PickedClass {
  rosterId: string;
  label: string;
  names: string[];
}

/** The students a picked-only run reaches, named from the teacher's class lists. */
export interface PickedStudents {
  count: number;
  /** The run's classes with picked students, in run order; names "Last, First" by last name. */
  classes: PickedClass[];
  /** Picked students whose class list is not one of the run's classes now. */
  elsewhere: string[];
  /** Picked students no class list names any more. */
  unnamed: number;
  /** Run classes that went to every student, beside narrowed ones in a class run. */
  wholeClasses?: { rosterId: string; label: string }[];
}

export const ALL_STUDENTS_LABEL = 'All students';

/** True when some of the run's classes went to every student, so picks are not the run's total. */
export const hasWholeClasses = (picked: PickedStudents): boolean =>
  (picked.wholeClasses?.length ?? 0) > 0;

const sessionClassIds = (r: ClassRoster): string[] =>
  [r.classlinkClassId, r.testClassId]
    .map((id) => id?.trim() ?? '')
    .filter((id) => id.length > 0);

/** A class run's narrowed classes: only their picked students, named from those class lists. */
function narrowedPicks(
  a: PickedTargetFields,
  rosters: readonly ClassRoster[]
): PickedStudents | null {
  const narrowed = new Set(a.studentTargetClassIds ?? []);
  if (narrowed.size === 0 || !a.targetStudents?.length) return null;
  const wanted = new Set(a.targetStudents.map(studentTargetRefKey));
  const runIds = a.rosterIds ?? [];
  const found = new Set<string>();
  const classes: PickedClass[] = [];
  const wholeClasses: { rosterId: string; label: string }[] = [];
  for (const id of runIds) {
    const roster = rosters.find((r) => r.id === id);
    if (!roster) continue;
    if (!sessionClassIds(roster).some((c) => narrowed.has(c))) {
      wholeClasses.push({ rosterId: id, label: roster.name });
      continue;
    }
    const rows: Student[] = [];
    for (const s of roster.students) {
      const ref = resolveStudentTargetRef(s, roster);
      if (!ref) continue;
      const key = studentTargetRefKey(ref);
      if (!wanted.has(key) || found.has(key)) continue;
      found.add(key);
      rows.push(s);
    }
    if (rows.length > 0)
      classes.push({
        rosterId: id,
        label: roster.name,
        names: sortNames(rows),
      });
  }
  if (classes.length === 0) return null;
  return {
    count: found.size,
    classes,
    elsewhere: [],
    unnamed: 0,
    wholeClasses,
  };
}

const sortNames = (rows: Student[]): string[] =>
  rows.slice().sort(compareLastFirst).map(lastFirst);

/** Null unless the run went to picked students; each one is listed once, under the first run class that has them. */
export function pickedStudents(
  a: PickedTargetFields,
  rosters: readonly ClassRoster[]
): PickedStudents | null {
  if (a.targetMode !== 'students') return narrowedPicks(a, rosters);
  if (!a.targetStudents?.length) return null;
  const wanted = new Set(a.targetStudents.map(studentTargetRefKey));
  const runIds = a.rosterIds ?? [];
  const ordered = [
    ...runIds
      .map((id) => rosters.find((r) => r.id === id))
      .filter((r): r is ClassRoster => !!r),
    ...rosters.filter((r) => !runIds.includes(r.id)),
  ];
  const found = new Set<string>();
  const inRun = new Map<string, Student[]>();
  const other: Student[] = [];
  for (const roster of ordered) {
    const run = runIds.includes(roster.id);
    for (const s of roster.students) {
      const ref = resolveStudentTargetRef(s, roster);
      if (!ref) continue;
      const key = studentTargetRefKey(ref);
      if (!wanted.has(key) || found.has(key)) continue;
      found.add(key);
      if (!run) other.push(s);
      else inRun.set(roster.id, [...(inRun.get(roster.id) ?? []), s]);
    }
  }
  const classes = ordered
    .filter((r) => inRun.has(r.id))
    .map((r) => ({
      rosterId: r.id,
      label: r.name,
      names: sortNames(inRun.get(r.id) ?? []),
    }));
  return {
    count: wanted.size,
    classes,
    elsewhere: sortNames(other),
    unnamed: wanted.size - found.size,
  };
}

/** "1 student" or "N students". */
export const studentCountLabel = (n: number): string =>
  n === 1 ? '1 student' : `${n} students`;

export const ELSEWHERE_LABEL = 'Not in these classes';

/** Every group to list: the run's classes, then picks outside them. */
export function pickedGroups(
  picked: PickedStudents
): { label: string; names: string[] }[] {
  const whole = (picked.wholeClasses ?? []).map((c) => ({
    label: c.label,
    names: [ALL_STUDENTS_LABEL],
  }));
  const groups = [...whole, ...picked.classes];
  return picked.elsewhere.length > 0
    ? [...groups, { label: ELSEWHERE_LABEL, names: picked.elsewhere }]
    : groups;
}

/** "2 students not on your class lists", for picks no roster names. */
export const unnamedLabel = (n: number): string =>
  `${studentCountLabel(n)} not on your class lists`;

/** Picked names per Assigned-tab class key; a single-line run lists everyone under ''. */
export function namesByClassKey(
  picked: PickedStudents,
  periodAccess: Record<string, { rosterId?: string }> | undefined
): Record<string, string[]> {
  const entries = Object.entries(periodAccess ?? {});
  if (entries.length === 0) {
    // One line covers whole classes too, so it names no one.
    if (hasWholeClasses(picked)) return {};
    const all = picked.classes.flatMap((c) => c.names);
    return { '': all.sort(compareNameText) };
  }
  const out: Record<string, string[]> = {};
  for (const [key, row] of entries) {
    const c = picked.classes.find((x) => x.rosterId === (row.rosterId ?? key));
    if (c) out[key] = c.names;
  }
  return out;
}

/** Class sizes for a picked run: the picks placed in each class, or every pick on a single line; whole classes keep `classSizes`. */
export function pickedClassSizes(
  picked: PickedStudents,
  periodAccess: Record<string, { rosterId?: string }> | undefined,
  classSizes: Record<string, number> = {}
): Record<string, number> {
  const whole = new Set((picked.wholeClasses ?? []).map((c) => c.rosterId));
  const out: Record<string, number> = {};
  for (const [key, row] of Object.entries(periodAccess ?? {}))
    if (whole.has(row.rosterId ?? key) && key in classSizes)
      out[key] = classSizes[key];
  if (whole.size === 0) out[''] = picked.count;
  for (const [key, names] of Object.entries(
    namesByClassKey(picked, periodAccess)
  ))
    if (key) out[key] = names.length;
  return out;
}

/** Groups no Assigned-tab class row shows: run classes without a row, then picks outside the run. */
export function unplacedGroups(
  picked: PickedStudents,
  periodAccess: Record<string, { rosterId?: string }> | undefined
): { label: string; names: string[] }[] {
  const entries = Object.entries(periodAccess ?? {});
  const shown = new Set(entries.map(([key, row]) => row.rosterId ?? key));
  const classes =
    entries.length === 0
      ? []
      : picked.classes.filter((c) => !shown.has(c.rosterId));
  return picked.elsewhere.length > 0
    ? [...classes, { label: ELSEWHERE_LABEL, names: picked.elsewhere }]
    : classes;
}
