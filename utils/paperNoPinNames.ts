import {
  buildPinToExportNameMap,
  resolvePinName,
} from '@/components/widgets/QuizWidget/utils/quizScoreboard';
import { fetchAssignmentStudentNames } from '@/hooks/useAssignmentPseudonyms';
import type { ClassRoster } from '@/types';
import {
  compareNameText,
  lastFirst,
  UNNAMED_STUDENT,
} from '@/utils/studentName';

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
    rosters,
  }: {
    assignmentId: string;
    orgId: string | null | undefined;
    teacherUid: string;
    rosters: ClassRoster[];
  }
): Promise<string> {
  const byUid = await fetchAssignmentStudentNames(
    assignmentId,
    [...new Set(records.map((r) => r.classId))],
    orgId,
    teacherUid
  );
  const byPin = buildPinToExportNameMap(
    rosters,
    rosters.map((r) => r.name)
  );
  return records
    .map((r) => {
      const listed = lastFirst(byUid.get(r.studentUid));
      if (listed) return listed;
      const onRoster = r.classPeriod
        ? resolvePinName(byPin, r.classPeriod, r.pin)
        : undefined;
      return onRoster ?? UNNAMED_STUDENT;
    })
    .sort(compareNameText)
    .join('; ');
}
