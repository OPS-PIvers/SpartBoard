import React from 'react';
import { dateText, learnerState } from '@/config/professionalLearningDelivery';
import type { LearnerData } from '../useLearnerData';
import { EmptyState, ModuleList, ModuleRow } from './ModuleRow';

interface Props {
  data: LearnerData;
  now: number;
  onOpen: (moduleId: string) => void;
}

/** The modules assigned to the signed-in person that aren't completed, soonest due first (L13). */
export const RequiredList: React.FC<Props> = ({ data, now, onOpen }) => {
  const { modules, mine, progress } = data;
  const due = new Map<string, number | null>();
  for (const a of mine ?? []) {
    if (!modules?.has(a.moduleId)) continue;
    const prev = due.get(a.moduleId);
    if (prev === undefined || prev === null) due.set(a.moduleId, a.dueAt);
    else if (a.dueAt !== null) due.set(a.moduleId, Math.min(prev, a.dueAt));
  }
  const rows = [...due.entries()]
    .map(([id, dueAt]) => ({
      module: modules?.get(id),
      dueAt,
      state: learnerState(progress?.get(id), dueAt, now),
    }))
    .filter((r) => r.module && r.state !== 'completed')
    .sort(
      (a, b) =>
        (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) ||
        (a.module?.title ?? '').localeCompare(b.module?.title ?? '')
    );

  if (rows.length === 0) {
    return (
      <EmptyState
        title="Nothing required right now"
        line="Required learning appears here once it is assigned to you."
      />
    );
  }
  return (
    <ModuleList>
      {rows.map(({ module, dueAt, state }) =>
        module ? (
          <ModuleRow
            key={module.id}
            module={module}
            state={state}
            meta={dueAt !== null ? [`Due ${dateText(dueAt)}`] : []}
            onOpen={() => onOpen(module.id)}
          />
        ) : null
      )}
    </ModuleList>
  );
};
