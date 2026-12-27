import React from 'react';
import { Modal } from '@/components/common/Modal';
import { PlcQuizSessionContent } from '@/components/plc/assignments/PlcQuizSessionContent';
import { PlcVideoSessionContent } from '@/components/plc/assignments/PlcVideoSessionContent';
import type {
  GradebookResultsKind,
  ResultsClass,
} from '@/utils/gradebook/resultsView';
import { GradebookMoreResultsContent } from './GradebookMoreResultsContent';
import { GradebookGuidedLearningResultsContent } from './GradebookGuidedLearningResultsContent';

export interface GradebookResultsModalProps {
  kind: GradebookResultsKind;
  sessionId: string;
  title: string;
  gradeStudentUid?: string;
  initialClass?: ResultsClass | null;
  onClose: () => void;
}

export const GradebookResultsModal: React.FC<GradebookResultsModalProps> = ({
  kind,
  sessionId,
  title,
  gradeStudentUid,
  initialClass,
  onClose,
}) => (
  <Modal
    isOpen
    onClose={onClose}
    variant="bare"
    maxWidth="max-w-6xl"
    ariaLabel={`${title} results`}
  >
    <div
      className={`w-full h-[88vh] rounded-2xl shadow-2xl overflow-hidden flex flex-col ${
        kind === 'guided-learning' ? 'bg-slate-900' : 'bg-white'
      }`}
    >
      <div className="flex-1 min-h-0" style={{ containerType: 'size' }}>
        {kind === 'quiz' && (
          <PlcQuizSessionContent
            assignmentId={sessionId}
            view="results"
            gradeStudentUid={gradeStudentUid}
            initialClass={initialClass}
            onClose={onClose}
          />
        )}
        {kind === 'video-activity' && (
          <PlcVideoSessionContent
            assignmentId={sessionId}
            view="results"
            gradeStudentUid={gradeStudentUid}
            initialClass={initialClass}
            onClose={onClose}
          />
        )}
        {(kind === 'flashcards' ||
          kind === 'mini-app' ||
          kind === 'writing') && (
          <GradebookMoreResultsContent
            kind={kind}
            sessionId={sessionId}
            title={title}
            gradeStudentUid={gradeStudentUid}
            initialClass={initialClass}
            onClose={onClose}
          />
        )}
        {kind === 'guided-learning' && (
          <GradebookGuidedLearningResultsContent
            sessionId={sessionId}
            initialClass={initialClass}
            onClose={onClose}
          />
        )}
      </div>
    </div>
  </Modal>
);
