import React from 'react';
import { useTranslation } from 'react-i18next';
import { Undo2 } from 'lucide-react';
import { tourTypeAttr } from '@/config/tourAnchors';

interface PaperScoreNoteProps {
  onClearOverride: () => void;
}

/** Beside the grader's Score box once the teacher overrides a bubbled paper score. */
export const PaperScoreNote: React.FC<PaperScoreNoteProps> = ({
  onClearOverride,
}) => {
  const { t } = useTranslation();
  const label = t('quizMediaResponse.grading.paper.clearOverride');
  return (
    <button
      type="button"
      onClick={onClearOverride}
      {...tourTypeAttr('quiz-grading.clear-paper-override', 'quiz')}
      aria-label={label}
      title={label}
      className="touch-target-expand relative rounded-sm p-1 text-brand-red-primary transition-colors hover:bg-brand-red-lighter/40 hover:text-brand-red-dark focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <Undo2 aria-hidden className="h-5 w-5" />
    </button>
  );
};
