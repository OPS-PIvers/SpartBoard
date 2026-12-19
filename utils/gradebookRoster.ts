import type { ClassRoster, ClassRosterMeta, Student } from '@/types';
import {
  resolveStudentTargetRef,
  studentTargetRefKey,
} from '@/utils/studentTargetRef';

export interface GradebookRosterEntry {
  refKey: string;
  studentUid: string;
}

export interface GradebookRosterJoin {
  studentUidByStudentId: Map<string, string>;
  studentByUid: Map<string, Student>;
  unmatchedStudentIds: string[];
  unrosteredUids: string[];
}

export function isGradebookRoster(
  roster: Pick<ClassRosterMeta, 'classlinkClassId' | 'testClassId'>
): boolean {
  return Boolean(roster.classlinkClassId) || Boolean(roster.testClassId);
}

export function joinGradebookRoster(
  roster: Pick<ClassRoster, 'students' | 'testClassId'>,
  entries: readonly GradebookRosterEntry[]
): GradebookRosterJoin {
  const uidByRefKey = new Map<string, string>();
  for (const e of entries) uidByRefKey.set(e.refKey, e.studentUid);

  const studentUidByStudentId = new Map<string, string>();
  const studentByUid = new Map<string, Student>();
  const unmatchedStudentIds: string[] = [];
  for (const student of roster.students) {
    const ref = resolveStudentTargetRef(student, roster);
    const uid = ref ? uidByRefKey.get(studentTargetRefKey(ref)) : undefined;
    if (!uid || studentByUid.has(uid)) {
      unmatchedStudentIds.push(student.id);
      continue;
    }
    studentUidByStudentId.set(student.id, uid);
    studentByUid.set(uid, student);
  }
  const unrosteredUids = entries
    .map((e) => e.studentUid)
    .filter((uid) => !studentByUid.has(uid));
  return {
    studentUidByStudentId,
    studentByUid,
    unmatchedStudentIds,
    unrosteredUids,
  };
}
