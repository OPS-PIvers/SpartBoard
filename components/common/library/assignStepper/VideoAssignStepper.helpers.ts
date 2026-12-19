import type { ClassRoster, StudentTargetRef } from '@/types';
import {
  classStudentRows,
  studentTargetRefKey,
} from '@/utils/studentTargetRef';
import type { AssignClassesValue } from './assignClassesValue';

export function initialClassesValue(
  rosters: ClassRoster[],
  classIds: string[],
  students: StudentTargetRef[] = []
): AssignClassesValue {
  const visible = new Set(rosters.filter((r) => !r.loadError).map((r) => r.id));
  const ids = classIds.filter((id) => visible.has(id));
  if (students.length === 0) return { classIds: ids, studentsByClass: {} };
  const byKey = new Map(
    classStudentRows({ rosters, selectedRosterIds: ids }).map((r) => [r.key, r])
  );
  const studentsByClass: Record<string, StudentTargetRef[]> = {};
  for (const ref of students) {
    const row = byKey.get(studentTargetRefKey(ref));
    if (row) (studentsByClass[row.rosterId] ??= []).push(row.ref);
  }
  return {
    classIds: ids.filter((id) => id in studentsByClass),
    studentsByClass,
  };
}
