import type { ClassRoster, Student, StudentTargetRef } from '@/types';
import { rawClassIdSet } from '@/utils/districtClassMatch';
import {
  resolveStudentTargetRef,
  studentTargetRefKey,
} from '@/utils/studentTargetRef';
import {
  compareLastFirst,
  compareNameText,
  lastFirst,
} from '@/functions/src/shared/studentName';

export interface PickedTargetFields {
  targetMode?: 'class' | 'students';
  targetStudents?: StudentTargetRef[];
  rosterIds?: string[];
  studentTargetClassIds?: string[];
}

export interface PickedClass {
  rosterId: string;
  label: string;
  names: string[];
}

export interface PickedStudents {
  count: number;
  classes: PickedClass[];
  elsewhere: string[];
  unnamed: number;
  wholeClasses?: { rosterId: string; label: string }[];
}

export const ALL_STUDENTS_LABEL = 'All students';

export const hasWholeClasses = (picked: PickedStudents): boolean =>
  (picked.wholeClasses?.length ?? 0) > 0;

export const sessionClassIds = (r: ClassRoster): string[] =>
  [r.classlinkClassId, r.testClassId]
    .map((id) => id?.trim() ?? '')
    .filter((id) => id.length > 0);

function narrowedPicks(
  a: PickedTargetFields,
  rosters: readonly ClassRoster[],
  orgId?: string | null
): PickedStudents | null {
  const narrowed = rawClassIdSet(a.studentTargetClassIds ?? [], orgId);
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

export function pickedStudents(
  a: PickedTargetFields,
  rosters: readonly ClassRoster[],
  orgId?: string | null
): PickedStudents | null {
  if (a.targetMode !== 'students') return narrowedPicks(a, rosters, orgId);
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

export const studentCountLabel = (n: number): string =>
  n === 1 ? '1 student' : `${n} students`;

export const ELSEWHERE_LABEL = 'Not in these classes';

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

export const unnamedLabel = (n: number): string =>
  `${studentCountLabel(n)} not on your class lists`;

export function namesByClassKey(
  picked: PickedStudents,
  periodAccess: Record<string, { rosterId?: string }> | undefined
): Record<string, string[]> {
  const entries = Object.entries(periodAccess ?? {});
  if (entries.length === 0) {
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

export function assignedClassSizes(
  a: PickedTargetFields & {
    excludedTargets?: StudentTargetRef[];
    periodAccess?: Record<string, { rosterId?: string }>;
  },
  rosters: readonly ClassRoster[],
  orgId?: string | null
): Record<string, number> {
  const skipped = new Set((a.excludedTargets ?? []).map(studentTargetRefKey));
  const sizeOf = (rosterId: string): number | null => {
    const roster = rosters.find((r) => r.id === rosterId);
    if (!roster || roster.students.length === 0) return null;
    return roster.students.filter((s) => {
      const ref = resolveStudentTargetRef(s, roster);
      return !ref || !skipped.has(studentTargetRefKey(ref));
    }).length;
  };
  const sizes: Record<string, number> = {};
  for (const [key, row] of Object.entries(a.periodAccess ?? {})) {
    const n = sizeOf(row.rosterId ?? key);
    if (n != null) sizes[key] = n;
  }
  if (a.rosterIds?.length === 1) {
    const n = sizeOf(a.rosterIds[0]);
    if (n != null) sizes[''] = n;
  }
  const picked = pickedStudents(
    {
      ...a,
      targetStudents: a.targetStudents?.filter(
        (ref) => !skipped.has(studentTargetRefKey(ref))
      ),
    },
    rosters,
    orgId
  );
  return picked ? pickedClassSizes(picked, a.periodAccess, sizes) : sizes;
}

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
