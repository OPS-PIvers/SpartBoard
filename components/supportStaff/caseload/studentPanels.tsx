import type React from 'react';
import type { CaseloadStudent } from '@/utils/supportStaff/caseload';

export interface CaseloadStudentPanelProps {
  student: CaseloadStudent;
  teacherUid: string;
  rosterId: string;
  classlinkClassId: string;
}

/** Editors shown under a student on the Caseload page; slices 3 (accommodations) and 4 (Student versions) add theirs here. */
export const CASELOAD_STUDENT_PANELS: readonly {
  id: string;
  Panel: React.FC<CaseloadStudentPanelProps>;
}[] = [];
