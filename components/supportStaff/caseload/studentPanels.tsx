import type React from 'react';
import type { CaseloadStudent } from '@/utils/supportStaff/caseload';
import { AccommodationsPanel } from './AccommodationsPanel';

export interface CaseloadStudentPanelProps {
  student: CaseloadStudent;
  teacherUid: string;
  rosterId: string;
  classlinkClassId: string;
  className: string;
}

/** Editors shown under a student on the Caseload page; slice 4 (Student versions) adds its own here. */
export const CASELOAD_STUDENT_PANELS: readonly {
  id: string;
  Panel: React.FC<CaseloadStudentPanelProps>;
}[] = [{ id: 'accommodations', Panel: AccommodationsPanel }];
