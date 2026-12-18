import React from 'react';
import { dateText, learnerState } from '@/config/professionalLearningDelivery';
import { pathState } from '@/config/professionalLearningPaths';
import type { LearnerData } from '../useLearnerData';
import { EmptyState, ModuleList, ModuleRow } from './ModuleRow';

interface Props {
  data: LearnerData;
  now: number;
  onOpen: (moduleId: string) => void;
  onOpenPath: (pathId: string) => void;
}

/** The modules and paths assigned to the signed-in person that aren't completed, soonest due first (L13). */
export const RequiredList: React.FC<Props> = ({
  data,
  now,
  onOpen,
  onOpenPath,
}) => {
  const { modules, paths, mine, progress } = data;
  const due = new Map<string, number | null>();
  for (const a of mine ?? []) {
    if (!modules?.has(a.moduleId) && !paths?.has(a.moduleId)) continue;
    const prev = due.get(a.moduleId);
    if (prev === undefined || prev === null) due.set(a.moduleId, a.dueAt);
    else if (a.dueAt !== null) due.set(a.moduleId, Math.min(prev, a.dueAt));
  }
  const rows = [...due.entries()]
    .map(([id, dueAt]) => {
      const path = paths?.get(id);
      const item = path ?? modules?.get(id);
      const state = path
        ? pathState(path, progress ?? new Map(), dueAt, now)
        : learnerState(progress?.get(id), dueAt, now);
      return { item, isPath: !!path, dueAt, state };
    })
    .filter((r) => r.item && r.state !== 'completed')
    .sort(
      (a, b) =>
        (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) ||
        (a.item?.title ?? '').localeCompare(b.item?.title ?? '')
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
      {rows.map(({ item, isPath, dueAt, state }) =>
        item ? (
          <ModuleRow
            key={item.id}
            module={item}
            path={isPath}
            state={state}
            meta={dueAt !== null ? [`Due ${dateText(dueAt)}`] : []}
            onOpen={() => (isPath ? onOpenPath(item.id) : onOpen(item.id))}
          />
        ) : null
      )}
    </ModuleList>
  );
};
