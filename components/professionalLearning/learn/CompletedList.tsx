import React from 'react';
import { dateText } from '@/config/professionalLearningDelivery';
import type { LearnerData } from '../useLearnerData';
import { EmptyState, ModuleList, ModuleRow } from './ModuleRow';

interface Props {
  data: LearnerData;
  onOpen: (moduleId: string) => void;
}

/** Modules the signed-in person completed, newest first. */
export const CompletedList: React.FC<Props> = ({ data, onOpen }) => {
  const rows = [...(data.progress?.values() ?? [])]
    .filter((p) => p.state === 'completed')
    .map((p) => ({ progress: p, module: data.modules?.get(p.moduleId) }))
    .sort(
      (a, b) => (b.progress.completedAt ?? 0) - (a.progress.completedAt ?? 0)
    );

  if (rows.length === 0) {
    return (
      <EmptyState
        title="Nothing completed yet"
        line="Finished modules appear here."
      />
    );
  }
  return (
    <ModuleList>
      {rows.map(({ progress, module }) =>
        module ? (
          <ModuleRow
            key={module.id}
            module={module}
            state="completed"
            meta={
              progress.completedAt !== null
                ? [`Completed ${dateText(progress.completedAt)}`]
                : []
            }
            onOpen={() => onOpen(module.id)}
          />
        ) : null
      )}
    </ModuleList>
  );
};
