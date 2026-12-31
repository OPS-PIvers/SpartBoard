import { fetchAssignmentStudentNames } from '@/hooks/useAssignmentPseudonyms';
import {
  compareNameText,
  lastFirstOrUnnamed,
} from '@/functions/src/shared/studentName';

export interface PaperNoPinRecord {
  studentUid: string;
  classId: string;
  pin: string;
  classPeriod: string;
}

export async function paperNoPinRecordNames(
  records: readonly PaperNoPinRecord[],
  {
    assignmentId,
    orgId,
    teacherUid,
  }: {
    assignmentId: string;
    orgId: string | null | undefined;
    teacherUid: string;
  }
): Promise<string> {
  const byUid = await fetchAssignmentStudentNames(
    assignmentId,
    [...new Set(records.map((r) => r.classId))],
    orgId,
    teacherUid
  );
  return records
    .map((r) => lastFirstOrUnnamed(byUid.get(r.studentUid)))
    .sort(compareNameText)
    .join('; ');
}
