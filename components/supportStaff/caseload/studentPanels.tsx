import type React from 'react';
import type {
  CaseloadSource,
  CaseloadStudent,
  CaseloadWorkItem,
} from '@/utils/supportStaff/caseload';
import { AccommodationsPanel } from './AccommodationsPanel';
import { StudentVersionsPanel } from './StudentVersionsPanel';

export interface CaseloadStudentPanelProps {
  student: CaseloadStudent;
  teacherUid: string;
  rosterId: string;
  classlinkClassId: string;
  className: string;
  source: CaseloadSource;
  /** This student's assigned work in the Class. */
  work: CaseloadWorkItem[];
}

/** Editors shown under a student on the Caseload page. */
export const CASELOAD_STUDENT_PANELS: readonly {
  id: string;
  Panel: React.FC<CaseloadStudentPanelProps>;
}[] = [
  { id: 'student-versions', Panel: StudentVersionsPanel },
  { id: 'accommodations', Panel: AccommodationsPanel },
];
