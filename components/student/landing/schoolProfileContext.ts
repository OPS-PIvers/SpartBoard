import { createContext } from 'react';
import type { AssignmentSummary } from '@/hooks/useStudentAssignments';

/** True when this browser failed the school Chrome profile check, so rows that need it lock. */
export const SchoolProfileBlockedContext = createContext(false);

/** Whether this student has to be in a school Chrome profile to open the assignment. */
export const needsSchoolProfile = (
  a: Pick<AssignmentSummary, 'needsSchoolProfile' | 'override'>
): boolean =>
  a.needsSchoolProfile === true && a.override?.skipSchoolProfile !== true;
