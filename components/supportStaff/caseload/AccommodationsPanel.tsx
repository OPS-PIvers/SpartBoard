import type React from 'react';
import { useAuth } from '@/context/useAuth';
import { SharedAccommodationsEditor } from '@/components/supportStaff/SharedAccommodationsEditor';
import { caseloadStudentName } from '@/utils/supportStaff/caseload';
import { SPEECH_TO_TEXT_FEATURE } from '@/utils/speechToText/types';
import type { CaseloadStudentPanelProps } from './studentPanels';

export const AccommodationsPanel: React.FC<CaseloadStudentPanelProps> = ({
  student,
  classlinkClassId,
  className,
}) => {
  const { canAccessFeature } = useAuth();
  return (
    <SharedAccommodationsEditor
      studentSourcedId={student.sourcedId}
      studentName={caseloadStudentName(student)}
      classNames={{ [classlinkClassId]: className }}
      readAloudAvailable={canAccessFeature('quiz-read-aloud')}
      speechToTextAvailable={canAccessFeature(SPEECH_TO_TEXT_FEATURE)}
    />
  );
};
