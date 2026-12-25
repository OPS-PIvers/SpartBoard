import type { ClassRoster, RandomConfig, RandomGroup, Student } from '@/types';
import { combineRosterNames } from '@/utils/rosterNameLists';
import { getLocalIsoDate } from '@/utils/localDate';

function groupStudentIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const ids: string[] = [];
  for (const group of value as unknown[]) {
    if (typeof group !== 'object' || group === null) continue;
    const studentIds = (group as RandomGroup).studentIds;
    if (Array.isArray(studentIds)) ids.push(...studentIds);
  }
  return ids;
}

export function inferRandomRosterId(
  config: Pick<RandomConfig, 'lastResult' | 'jigsawHomeGroups'>,
  rosters: Pick<ClassRoster, 'id' | 'students'>[]
): string | null {
  const ids = [
    ...groupStudentIds(config.lastResult),
    ...groupStudentIds(config.jigsawHomeGroups),
  ];
  if (ids.length === 0) return null;
  let best: { id: string; hits: number } | null = null;
  for (const r of rosters) {
    const own = new Set(r.students.map((s) => s.id));
    const hits = ids.filter((id) => own.has(id)).length;
    if (hits > (best?.hits ?? 0)) best = { id: r.id, hits };
  }
  return best && best.hits * 2 > ids.length ? best.id : null;
}

export function presentRosterStudents(
  roster: Pick<ClassRoster, 'students' | 'groups' | 'absent'>,
  poolGroupId: string | null
): Student[] {
  const absentIds =
    roster.absent?.date === getLocalIsoDate()
      ? new Set(roster.absent.studentIds)
      : new Set<string>();
  const pool = poolGroupId
    ? roster.groups?.find((g) => g.id === poolGroupId)
    : undefined;
  const inPool = pool ? new Set(pool.studentIds) : null;
  return roster.students.filter(
    (s) => !absentIds.has(s.id) && (!inPool || inPool.has(s.id))
  );
}

export const randomStudentNames = (
  config: Pick<RandomConfig, 'firstNames' | 'lastNames'>,
  classStudents: Student[] | null
): string[] =>
  classStudents
    ? classStudents.map((s) => `${s.firstName} ${s.lastName}`.trim())
    : combineRosterNames(config.firstNames ?? '', config.lastNames ?? '');
