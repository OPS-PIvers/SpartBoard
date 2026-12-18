import type { StudentOverride } from '@/types';
import { useStudentAssignmentPointer } from './useStudentAssignmentPointer';

export function useStudentAssignmentOverride(
  studentUid: string | null,
  assignmentId: string | null,
  enabled: boolean
): StudentOverride | undefined {
  const pointer = useStudentAssignmentPointer(
    studentUid,
    assignmentId,
    enabled
  );
  return pointer?.override;
}
