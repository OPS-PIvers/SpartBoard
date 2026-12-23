import { useContext } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { DashboardContext } from '@/context/DashboardContextValue';
import type { ClassRoster, StudentTargetRef } from '@/types';
import {
  classStudentRows,
  studentTargetRefKey,
} from '@/utils/studentTargetRef';
import { skippedInScope } from './assignStepper/ModificationsView.helpers';

export const excludedStudentCount = (
  assignment: unknown,
  rosters: ClassRoster[]
): number => {
  if (typeof assignment !== 'object' || assignment === null) return 0;
  const { excludedTargets, rosterIds } = assignment as {
    excludedTargets?: StudentTargetRef[];
    rosterIds?: string[];
  };
  if (!excludedTargets?.length || !rosterIds?.length) return 0;
  const rows = classStudentRows({ rosters, selectedRosterIds: rosterIds });
  return new Set(skippedInScope(excludedTargets, rows).map(studentTargetRefKey))
    .size;
};

export const useExcludedStudentCount = (assignment: unknown): number => {
  const enabled =
    useContext(AuthContext)?.canAccessFeature?.('excluded-student-count') ===
    true;
  const rosters = useContext(DashboardContext)?.rosters;
  return enabled && rosters ? excludedStudentCount(assignment, rosters) : 0;
};
