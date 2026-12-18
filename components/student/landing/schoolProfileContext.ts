import { createContext } from 'react';
import type { AssignmentSummary } from '@/hooks/useStudentAssignments';

export const SchoolProfileBlockedContext = createContext(false);

export const needsSchoolProfile = (
  a: Pick<AssignmentSummary, 'needsSchoolProfile' | 'override'>
): boolean =>
  a.needsSchoolProfile === true && a.override?.skipSchoolProfile !== true;
