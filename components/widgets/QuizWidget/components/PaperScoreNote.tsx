import React from 'react';
import { useTranslation } from 'react-i18next';
import { Undo2 } from 'lucide-react';
import { tourTypeAttr } from '@/config/tourAnchors';

interface PaperScoreNoteProps {
  onClearOverride: () => void;
}

/** Under the grader's Score box once the teacher overrides a bubbled paper score. */
export const PaperScoreNote: React.FC<PaperScoreNoteProps> = ({
  onClearOverride,
}) => {
  const { t } = useTranslation();
  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={onClearOverride}
        {...tourTypeAttr('quiz-grading.clear-paper-override', 'quiz')}
        className="touch-target-expand relative inline-flex items-center gap-1 rounded-sm text-sm font-bold text-brand-red-primary hover:text-brand-red-dark hover:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <Undo2 aria-hidden className="h-3.5 w-3.5" />
        {t('quizMediaResponse.grading.paper.clearOverride')}
      </button>
    </div>
  );
};
