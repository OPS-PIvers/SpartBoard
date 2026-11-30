import React from 'react';
import { useTranslation } from 'react-i18next';
import { FileScan, Undo2 } from 'lucide-react';
import { tourTypeAttr } from '@/config/tourAnchors';

interface PaperScoreNoteProps {
  score: number;
  maxPoints: number;
  /** The typed score differs from the bubbled one. */
  overridden: boolean;
  onClearOverride: () => void;
}

/** Under the grader's Score box: the bubbled paper score, and Clear override once the teacher changes it. */
export const PaperScoreNote: React.FC<PaperScoreNoteProps> = ({
  score,
  maxPoints,
  overridden,
  onClearOverride,
}) => {
  const { t } = useTranslation();
  const tp = (key: string, params?: Record<string, unknown>) =>
    t(`quizMediaResponse.grading.paper.${key}`, params);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-600">
      <span className="inline-flex items-center gap-1.5 font-semibold">
        <FileScan aria-hidden className="h-4 w-4" />
        {overridden ? (
          <span className="line-through">
            {tp('paperScore', { points: score, max: maxPoints })}
          </span>
        ) : (
          tp('scoredOnPaper')
        )}
      </span>
      {overridden && (
        <button
          type="button"
          onClick={onClearOverride}
          {...tourTypeAttr('quiz-grading.clear-paper-override', 'quiz')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <Undo2 aria-hidden className="h-3.5 w-3.5" />
          {tp('clearOverride')}
        </button>
      )}
    </div>
  );
};
