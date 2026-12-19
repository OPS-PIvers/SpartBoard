import type { ClassRoster, Student, StudentTargetRef } from '@/types';
import type { PickedTargetFields } from '@/utils/assignedStudents';
import {
  resolveStudentTargetRef,
  studentTargetRefKey,
} from '@/utils/studentTargetRef';

export interface AssignedTargets extends PickedTargetFields {
  periodAccess?: Record<string, { rosterId?: string }>;
  excludedTargets?: StudentTargetRef[];
}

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

export function studentMatcher(
  rosters: readonly ClassRoster[],
  query: string
): StudentMatcher | null {
  const q = fold(query);
  if (!q) return null;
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
