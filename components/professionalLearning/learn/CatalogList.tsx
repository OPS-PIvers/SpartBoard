import React, { useState } from 'react';
import { tourAttr } from '@/config/tourAnchors';
import { ListFilterBar } from '../ListFilterBar';
import {
  MANDATORY_TOPICS,
  PELSB_CATEGORIES,
} from '@/config/professionalLearningModules';
import { licensureStatus } from '@/config/professionalLearningLicensure';
import {
  EMPTY_FILTERS,
  NEEDED_TOPICS,
  catalogFits,
  filterCatalog,
  learnerState,
  type CatalogFilters,
  type CatalogSort,
} from '@/config/professionalLearningDelivery';
import { pathState } from '@/config/professionalLearningPaths';
import type { LearnerData } from '../useLearnerData';
import { EmptyState, ModuleList, ModuleRow } from './ModuleRow';

const SORTS: { value: CatalogSort; label: string }[] = [
  { value: 'title', label: 'Title' },
  { value: 'hours', label: 'Most hours' },
  { value: 'newest', label: 'Newest' },
];

interface Props {
  data: LearnerData;
  now: number;
  onOpen: (moduleId: string) => void;
  onOpenPath: (pathId: string) => void;
}

/** Published Catalog modules and paths for the signed-in person's position and building level (L13), with search and filters (L10). */
export const CatalogList: React.FC<Props> = ({
  data,
  now,
  onOpen,
  onOpenPath,
}) => {
  const [f, setF] = useState<CatalogFilters>(EMPTY_FILTERS);
  const [kind, setKind] = useState('');
  const set = (patch: Partial<CatalogFilters>) =>
    setF((prev) => ({ ...prev, ...patch }));
  const { facts } = data;
  const pool = [
    ...(data.modules?.values() ?? []),
    ...(data.paths?.values() ?? []),
  ].filter((m) => m.catalog && (!facts || catalogFits(m, facts)));
  const tags = [...new Set(pool.flatMap((m) => m.tags))].sort();
  const needed = data.licensure
    ? licensureStatus(data.licensure, data.records ?? []).topicsNeeded
    : null;
  const shown = filterCatalog(pool, f, needed ?? []).filter(
    (m) => !kind || (kind === 'path') === 'nodes' in m
  );

  if (pool.length === 0) {
    return (
      <EmptyState
        title="No modules yet"
        line="Modules appear here once they are published."
      />
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <ListFilterBar
        search={f.search}
        onSearch={(search) => set({ search })}
        placeholder="Search modules and paths"
        anchor={tourAttr('learning.catalog-search')}
        clearAnchor={tourAttr('learning.catalog-search-clear')}
        filters={[
          {
            value: kind,
            onChange: setKind,
            options: [
              { value: '', label: 'Modules and paths' },
              { value: 'module', label: 'Modules' },
              { value: 'path', label: 'Paths' },
            ],
            label: 'Type',
            anchor: tourAttr('learning.catalog-type'),
          },
          {
            value: f.category,
            onChange: (category) => set({ category }),
            options: [
              { value: '', label: 'All categories' },
              ...PELSB_CATEGORIES.map((c) => ({
                value: c.id,
                label: `${c.id} · ${c.label}`,
              })),
            ],
            label: 'Category',
            anchor: tourAttr('learning.catalog-category'),
          },
          {
            value: f.topic,
            onChange: (topic) => set({ topic }),
            options: [
              { value: '', label: 'All topics' },
              ...(needed && needed.length > 0
                ? [{ value: NEEDED_TOPICS, label: 'Topics I still need' }]
                : []),
              ...MANDATORY_TOPICS.map((t) => ({ value: t.id, label: t.label })),
            ],
            label: 'Mandatory topic',
            anchor: tourAttr('learning.catalog-topic'),
          },
          {
            value: f.tag,
            onChange: (tag) => set({ tag }),
            options: [
              { value: '', label: 'All tags' },
              ...tags.map((t) => ({ value: t, label: t })),
            ],
            label: 'Tag',
            disabled: tags.length === 0,
            anchor: tourAttr('learning.catalog-tag'),
          },
          {
            value: f.sort,
            onChange: (sort) => set({ sort: sort as CatalogSort }),
            options: SORTS,
            label: 'Sort',
            anchor: tourAttr('learning.catalog-sort'),
          },
        ]}
      />
      {shown.length === 0 ? (
        <EmptyState
          title="No matching modules"
          line="Change the search or filters to see more."
        />
      ) : (
        <ModuleList>
          {shown.map((m) =>
            'nodes' in m ? (
              <ModuleRow
                key={m.id}
                module={m}
                path
                state={pathState(m, data.progress ?? new Map(), null, now)}
                onOpen={() => onOpenPath(m.id)}
              />
            ) : (
              <ModuleRow
                key={m.id}
                module={m}
                state={learnerState(data.progress?.get(m.id), null, now)}
                onOpen={() => onOpen(m.id)}
              />
            )
          )}
        </ModuleList>
      )}
    </div>
  );
};
