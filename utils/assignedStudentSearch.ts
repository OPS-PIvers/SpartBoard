import type { ClassRoster, Student, StudentTargetRef } from '@/types';
import type { PickedTargetFields } from '@/utils/assignedStudents';
import {
  resolveStudentTargetRef,
  studentTargetRefKey,
} from '@/utils/studentTargetRef';

/** What an assignment tells us about who it reached. */
export interface AssignedTargets extends PickedTargetFields {
  periodAccess?: Record<string, { rosterId?: string }>;
  /** Students skipped at assign time. */
  excludedTargets?: StudentTargetRef[];
}

/** Tells whether a typed name is one of an assignment's students. */
export type StudentMatcher = (a: AssignedTargets) => boolean;

const fold = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const nameForms = (s: Student): string[] => {
  const first = fold(s.firstName ?? '');
  const last = fold(s.lastName ?? '');
  return [`${first} ${last}`, `${last}, ${first}`, `${last} ${first}`];
};

const sessionClassIds = (r: ClassRoster): string[] =>
  [r.classlinkClassId, r.testClassId]
    .map((id) => id?.trim() ?? '')
    .filter((id) => id.length > 0);

const runRosterIds = (a: AssignedTargets): string[] => [
  ...new Set([
    ...(a.rosterIds ?? []),
    ...Object.entries(a.periodAccess ?? {}).map(
      ([k, row]) => row.rosterId ?? k
    ),
  ]),
];

/**
 * One pass over the class lists per query; each assignment then checks its classes and picks.
 * Null when the query is empty or no student's name holds it.
 */
export function studentMatcher(
  rosters: readonly ClassRoster[],
  query: string
): StudentMatcher | null {
  const q = fold(query);
  if (!q) return null;
  // Per class: the matching students' target keys ('' when a student has no key).
  const hits = new Map<string, Set<string>>();
  for (const r of rosters) {
    for (const s of r.students) {
      if (!nameForms(s).some((f) => f.includes(q))) continue;
      const ref = resolveStudentTargetRef(s, r);
      const set = hits.get(r.id) ?? new Set<string>();
      set.add(ref ? studentTargetRefKey(ref) : '');
      hits.set(r.id, set);
    }
  }
  if (hits.size === 0) return null;
  const byId = new Map(rosters.map((r) => [r.id, r]));
  return (a) => {
    const picks = a.targetStudents?.length
      ? new Set(a.targetStudents.map(studentTargetRefKey))
      : null;
    const skipped = new Set((a.excludedTargets ?? []).map(studentTargetRefKey));
    const reached = (set: Set<string>) =>
      [...set].some((k) => k === '' || !skipped.has(k));
    const picked = (set: Set<string>) =>
      !!picks && [...set].some((k) => k !== '' && picks.has(k));
    // A picked-only run can reach a student on any class list.
    if (a.targetMode === 'students')
      return !!picks && [...hits.values()].some(picked);
    const narrowed = new Set(a.studentTargetClassIds ?? []);
    return runRosterIds(a).some((id) => {
      const set = hits.get(id);
      if (!set) return false;
      const roster = byId.get(id);
      const narrow =
        !!picks &&
        narrowed.size > 0 &&
        !!roster &&
        sessionClassIds(roster).some((c) => narrowed.has(c));
      return narrow ? picked(set) : reached(set);
    });
  };
}
