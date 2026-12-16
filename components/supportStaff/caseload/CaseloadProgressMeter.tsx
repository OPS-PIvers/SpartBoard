import React from 'react';
import { RosterProgressBar } from '@/components/widgets/QuizWidget/components/monitor/RosterParts';
import { BucketBar } from '@/components/widgets/Flashcards/results/resultsShared';
import type { CaseloadProgress } from '@/utils/supportStaff/caseload';

/** One progress bar for every kind: Flashcards buckets, else done of total. */
export const CaseloadProgressMeter: React.FC<{
  progress: CaseloadProgress | null | undefined;
}> = ({ progress }) => {
  if (!progress) return null;
  if (progress.buckets) return <BucketBar buckets={progress.buckets} />;
  if (progress.total == null || progress.total <= 0) return null;
  const done = Math.min(progress.done, progress.total);
  return (
    <RosterProgressBar
      segments={[
        {
          key: 'done',
          label: 'Done',
          value: done,
          className: 'bg-emerald-500',
        },
        {
          key: 'left',
          label: 'Left',
          value: progress.total - done,
          className: 'bg-transparent',
        },
      ]}
    />
  );
};
