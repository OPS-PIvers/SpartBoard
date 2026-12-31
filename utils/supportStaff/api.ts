import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type { Student } from '@/types';
import {
  testStudentKey,
  type SupportStaffListEntry,
  type SupportStaffLogRow,
} from '@/functions/src/shared/supportStaff';

const call = <Req, Res>(name: string) =>
  httpsCallable<Req, Res>(functions, name, { timeout: 120_000 });

export const addSupportStaff = (input: {
  rosterId: string;
  staffEmail: string;
  studentIds: string[];
}) =>
  call<typeof input, { added: number; skipped: string[] }>('addSupportStaffV1')(
    input
  ).then((r) => r.data);

export const removeSupportStaff = (input: {
  rosterId: string;
  staffEmail: string;
  teacherUid?: string;
  studentIds?: string[];
}) =>
  call<typeof input, { removed: number; kept: number }>('removeSupportStaffV1')(
    input
  ).then((r) => r.data);

export const suggestSupportStaffStudents = (input: {
  rosterId: string;
  staffEmail: string;
}) =>
  call<typeof input, { studentIds: string[] }>('suggestSupportStaffStudentsV1')(
    input
  ).then((r) => r.data.studentIds);

export const listSupportStaff = (rosterId: string) =>
  call<{ rosterId: string }, { staff: SupportStaffListEntry[] }>(
    'listSupportStaffV1'
  )({ rosterId }).then((r) => r.data.staff);

export const listSupportStaffLog = (rosterId: string) =>
  call<{ rosterId: string }, { entries: SupportStaffLogRow[] }>(
    'listSupportStaffLogV1'
  )({ rosterId }).then((r) => r.data.entries);

export const listStudentSupportLog = (studentSourcedId: string) =>
  call<{ studentSourcedId: string }, { entries: SupportStaffLogRow[] }>(
    'listSupportStaffLogV1'
  )({ studentSourcedId }).then((r) => r.data.entries);

export function supportStaffStudentKey(
  student: Pick<Student, 'classLinkSourcedId' | 'email'>,
  isTestClass: boolean
): string | null {
  if (isTestClass) return student.email ? testStudentKey(student.email) : null;
  return student.classLinkSourcedId ?? null;
}
