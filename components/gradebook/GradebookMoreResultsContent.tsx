import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useFlashcardAssignments } from '@/hooks/useFlashcardAssignments';
import { FlashcardResultsView } from '@/components/widgets/Flashcards/results';
import { MiniAppAssignmentMonitor } from '@/components/widgets/MiniApp/components/MiniAppAssignmentMonitor';
import { WritingResults } from '@/components/widgets/Writing/components/results/WritingResults';
import { Spinner } from '@/components/common/Spinner';
import type { ResultsClass } from '@/utils/gradebook/resultsView';

interface ContentProps {
  sessionId: string;
  title: string;
  gradeStudentUid?: string;
  initialClass?: ResultsClass | null;
  onClose: () => void;
}

const FlashcardContent: React.FC<ContentProps> = ({
  sessionId,
  initialClass,
  onClose,
}) => {
  const { user } = useAuth();
  const { assignments, loading } = useFlashcardAssignments(user?.uid);
  const assignment = assignments.find(
    (a) => (a.sessionId || a.id) === sessionId
  );
  if (assignment)
    return (
      <FlashcardResultsView
        assignment={assignment}
        onBack={onClose}
        screen="results"
        initialClass={initialClass?.key}
      />
    );
  return (
    <div
      role="status"
      className="flex h-full items-center justify-center gap-2 text-slate-500"
    >
      {loading ? (
        <Spinner size="md" />
      ) : (
        <>
          <AlertTriangle className="h-4 w-4" aria-hidden />
          Assignment not found.
        </>
      )}
    </div>
  );
};

const MiniAppContent: React.FC<ContentProps> = ({
  sessionId,
  title,
  initialClass,
  onClose,
}) => {
  const { addToast } = useDashboard();
  return (
    <div className="relative h-full">
      <MiniAppAssignmentMonitor
        assignment={{ sessionId, assignmentName: title }}
        view="results"
        initialClass={initialClass?.key}
        onClose={onClose}
        onMissing={() => {
          addToast('Assignment not found.', 'error');
          onClose();
        }}
      />
    </div>
  );
};

export const GradebookMoreResultsContent: React.FC<
  ContentProps & { kind: 'flashcards' | 'mini-app' | 'writing' }
> = ({ kind, ...props }) => {
  switch (kind) {
    case 'flashcards':
      return <FlashcardContent {...props} />;
    case 'mini-app':
      return <MiniAppContent {...props} />;
    case 'writing':
      return (
        <WritingResults
          sessionId={props.sessionId}
          onBack={props.onClose}
          gradeStudentUid={props.gradeStudentUid}
          initialClass={props.initialClass?.key}
        />
      );
  }
};
