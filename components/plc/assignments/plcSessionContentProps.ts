import type { AssignmentRowView } from '@/components/common/library/assignmentRowOpen';
import type { ResultsClass } from '@/utils/gradebook/resultsView';

export interface PlcSessionContentProps {
  assignmentId: string;
  view: AssignmentRowView;
  gradeStudentUid?: string;
  initialClass?: ResultsClass | null;
  onClose: () => void;
}
