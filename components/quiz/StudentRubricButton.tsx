import React, { Suspense, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Table2 } from 'lucide-react';
import type {
  Rubric,
  RubricLevelOrder,
  WrittenAnswerRubricScore,
} from '@/types';
import { tourAttr } from '@/config/tourAnchors';
import { lazyNamed } from '@/utils/lazyNamed';

const RubricTableModal = lazyNamed(
  () => import('@/components/widgets/QuizWidget/components/RubricTableModal'),
  'RubricTableModal'
);

const withPublishedExamples = (
  rubric: Rubric,
  examples: Record<string, string[]> | undefined
): Rubric =>
  examples
    ? {
        ...rubric,
        criteria: rubric.criteria.map((c) =>
          c.guide && examples[c.id]
            ? { ...c, guide: { ...c.guide, examples: examples[c.id] } }
            : c
        ),
      }
    : rubric;

export const StudentRubricButton: React.FC<{
  rubric: Rubric;
  scores: WrittenAnswerRubricScore[];
  examples?: Record<string, string[]>;
  light?: boolean;
}> = ({ rubric, scores, examples, light = true }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [order, setOrder] = useState<RubricLevelOrder>('high-first');
  const shown = useMemo(
    () => withPublishedExamples(rubric, examples),
    [rubric, examples]
  );
  const scoreMap = useMemo(
    () => new Map(scores.map((s) => [s.criterionId, s])),
    [scores]
  );
  if (!Array.isArray(rubric?.criteria) || rubric.criteria.length === 0) {
    return null;
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        {...tourAttr('student.quiz.rubric-view')}
        className={`touch-target-expand inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 ${
          light
            ? 'text-brand-blue-primary hover:bg-slate-100 focus-visible:outline-brand-blue-primary'
            : 'text-sky-300 hover:bg-white/10 focus-visible:outline-sky-300'
        }`}
      >
        <Table2 className="h-3.5 w-3.5" aria-hidden />
        {t('quizStudent.rubric.view', 'View rubric')}
      </button>
      {open && (
        <Suspense fallback={null}>
          <RubricTableModal
            rubric={shown}
            order={order}
            onOrderChange={() =>
              setOrder((o) => (o === 'high-first' ? 'low-first' : 'high-first'))
            }
            scores={scoreMap}
            onClose={() => setOpen(false)}
            forStudent
          />
        </Suspense>
      )}
    </>
  );
};
