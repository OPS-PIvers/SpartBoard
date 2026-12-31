import type { ClassRoster, StudentTargetRef } from '@/types';
import type { AvailabilityStudent } from '@/utils/assignAvailability';
import {
  resolveStudentTargetRef,
  studentTargetRefKey,
} from '@/utils/studentTargetRef';
import {
  compareLastFirst,
  lastFirstOrUnnamed,
  type PersonName,
} from '@/functions/src/shared/studentName';

export interface AssignClassesValue {
  classIds: string[];
  studentsByClass: Record<string, StudentTargetRef[]>;
}

export const EMPTY_ASSIGN_CLASSES_VALUE: AssignClassesValue = {
  classIds: [],
  studentsByClass: {},
};

export const studentCountLabel = (n: number): string =>
  `${n} student${n === 1 ? '' : 's'}`;

export function withClassIds(
  value: AssignClassesValue,
  classIds: string[]
): AssignClassesValue {
  const keep = new Set(classIds);
  const studentsByClass: Record<string, StudentTargetRef[]> = {};
  for (const [id, refs] of Object.entries(value.studentsByClass)) {
    if (keep.has(id)) studentsByClass[id] = refs;
  }
  return { classIds, studentsByClass };
}

export function withClassStudents(
  value: AssignClassesValue,
  classId: string,
  refs: StudentTargetRef[] | null
): AssignClassesValue {
  const studentsByClass = { ...value.studentsByClass };
  if (refs && refs.length > 0) studentsByClass[classId] = refs;
  else delete studentsByClass[classId];
  return { ...value, studentsByClass };
}

type ClassLabelRoster = Pick<ClassRoster, 'id' | 'name'> &
  Partial<Pick<ClassRoster, 'studentCount'>>;

const sharesName = (r: ClassLabelRoster, rosters: ClassLabelRoster[]) =>
  rosters.some((o) => o.id !== r.id && o.name === r.name);

export function classLabel(
  r: ClassLabelRoster,
  rosters: ClassLabelRoster[]
): string {
  return sharesName(r, rosters) && r.studentCount !== undefined
    ? `${r.name} (${studentCountLabel(r.studentCount)})`
    : r.name;
}

export function formatClassesValue(
  value: AssignClassesValue,
  rosters: ClassLabelRoster[]
): string {
  const picked = rosters.filter((r) => value.classIds.includes(r.id));
  if (picked.length === 0) return 'No classes (link only)';
  const narrowed = picked.some((r) => value.studentsByClass[r.id]?.length);
  if (!narrowed && picked.length === rosters.length && picked.length > 1) {
    return `All ${picked.length} classes`;
  }
  return picked
    .map((r) => {
      const refs = value.studentsByClass[r.id];
      if (!refs?.length) return classLabel(r, rosters);
      return sharesName(r, rosters) && r.studentCount !== undefined
        ? `${r.name} (${refs.length} of ${studentCountLabel(r.studentCount)})`
        : `${r.name} (${studentCountLabel(refs.length)})`;
    })
    .join(', ');
}

export function studentsToTime(
  value: AssignClassesValue,
  rosters: readonly ClassRoster[]
): AvailabilityStudent[] | undefined {
  const picked = rosters.filter((r) => value.classIds.includes(r.id));
  if (
    picked.length === 0 ||
    picked.some((r) => !value.studentsByClass[r.id]?.length)
  )
    return undefined;
  const seen = new Set<string>();
  const rows: { student: AvailabilityStudent; name: PersonName }[] = [];
  for (const roster of picked) {
    const keys = new Set(
      value.studentsByClass[roster.id].map(studentTargetRefKey)
    );
    for (const student of roster.students) {
      const ref = resolveStudentTargetRef(student, roster);
      if (!ref) continue;
      const key = studentTargetRefKey(ref);
      if (!keys.has(key) || seen.has(key)) continue;
      seen.add(key);
      const standing = roster.defaultOverridesByStudentId?.[student.id];
      rows.push({
        student: {
          key,
          rosterId: roster.id,
          name: lastFirstOrUnnamed(student),
          ...(standing && Object.keys(standing).length > 0
            ? { defaultOverride: standing }
            : {}),
        },
        name: student,
      });
    }
  }
  return rows
    .sort((a, b) => compareLastFirst(a.name, b.name))
    .map((r) => r.student);
}
