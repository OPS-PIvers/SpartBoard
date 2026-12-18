import React, { useState } from 'react';
import { tourAttr } from '@/config/tourAnchors';
import {
  dateText,
  LEARNER_STATE_LABELS,
  learnerCycle,
  learnerState,
} from '@/config/professionalLearningDelivery';
import { matchesSearch } from '@/config/professionalLearning';
import { ListFilterBar } from '../ListFilterBar';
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
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const { modules, paths, mine, progress } = data;
  const ids = new Set(
    (mine ?? [])
      .map((a) => a.moduleId)
      .filter((id) => (modules?.has(id) ?? false) || (paths?.has(id) ?? false))
  );
  const rows = [...ids]
    .map((id) => {
      const path = paths?.get(id);
      const item = path ?? modules?.get(id);
      const cycle = learnerCycle(mine ?? [], id, progress?.get(id), now);
      const dueAt = cycle.dueAt;
      const state = path
        ? pathState(path, progress ?? new Map(), dueAt, now)
        : learnerState(cycle.progress, dueAt, now);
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
  const shown = rows.filter(
    (r) =>
      (!status || r.state === status) &&
      matchesSearch(search, r.item?.title, r.item?.objective)
  );
  return (
    <div className="flex flex-col gap-4">
      <ListFilterBar
        search={search}
        onSearch={setSearch}
        placeholder="Search required learning"
        anchor={tourAttr('learning.required-search')}
        clearAnchor={tourAttr('learning.required-search-clear')}
        filters={[
          {
            value: status,
            onChange: setStatus,
            options: [
              { value: '', label: 'All statuses' },
              ...(['not-started', 'in-progress', 'overdue'] as const).map(
                (v) => ({ value: v, label: LEARNER_STATE_LABELS[v] })
              ),
            ],
            label: 'Status',
            anchor: tourAttr('learning.required-status'),
          },
        ]}
      />
      {shown.length === 0 ? (
        <EmptyState
          title="No matching learning"
          line="Change the search or filters to see more."
        />
      ) : (
        <ModuleList>
          {shown.map(({ item, isPath, dueAt, state }) =>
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
      )}
    </div>
  );
};
