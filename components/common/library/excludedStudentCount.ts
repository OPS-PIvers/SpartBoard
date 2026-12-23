import type { StudentTargetRef } from '@/types';
import { studentTargetRefKey } from '@/utils/studentTargetRef';

export const excludedStudentCount = (assignment: unknown): number => {
  if (typeof assignment !== 'object' || assignment === null) return 0;
  const { excludedTargets } = assignment as {
    excludedTargets?: StudentTargetRef[];
  };
  return Array.isArray(excludedTargets)
    ? new Set(excludedTargets.map(studentTargetRefKey)).size
    : 0;
};
