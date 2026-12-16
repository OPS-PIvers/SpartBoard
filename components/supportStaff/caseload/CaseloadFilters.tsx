import React from 'react';
import { ChevronDown } from 'lucide-react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { GRADEBOOK_KIND_META } from '@/components/gradebook/kindMeta';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { Button } from '@/components/common/Button';
import type { LibraryMenuAction } from '@/components/common/library/types';
import type {
  CaseloadClass,
  CaseloadNowRow,
} from '@/utils/supportStaff/caseload';
import { caseloadClassKey } from '@/utils/supportStaff/caseloadStatus';
import {
  CASELOAD_STATUS_ORDER,
  NO_FILTERS,
  caseloadFiltered,
  caseloadStatusWord,
  type CaseloadFilterState,
} from '@/utils/supportStaff/caseloadFilters';

/** One filter: a menu button that shows its choice. */
const FilterMenu: React.FC<{
  field: string;
  label: string;
  active: boolean;
  items: LibraryMenuAction[];
  ariaLabel: string;
}> = ({ field, label, active, items, ariaLabel }) => (
  <OverflowMenu
    items={items}
    ariaLabel={ariaLabel}
    placement="bottom-start"
    destructiveLast={false}
    triggerContent={
      <span className="inline-flex items-center gap-1.5">
        {label}
        <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0" />
      </span>
    }
    triggerClassName={`inline-flex h-9 items-center rounded-lg border px-3 text-sm font-semibold ${
      active
        ? 'border-brand-blue-primary/40 bg-brand-blue-lighter text-brand-blue-primary'
        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
    }`}
    triggerAnchor={tourFieldAttr('caseload.now-filter', 'caseload', field)}
    itemAnchor={(path) =>
      tourFieldAttr('caseload.now-filter-item', 'caseload', `${field}-${path}`)
    }
  />
);

/** Class, assignment type and status filters above the All students table. */
export const CaseloadFilters: React.FC<{
  value: CaseloadFilterState;
  onChange: (next: CaseloadFilterState) => void;
  classes: readonly CaseloadClass[];
  rows: readonly CaseloadNowRow[];
}> = ({ value, onChange, classes, rows }) => {
  const set = (patch: Partial<CaseloadFilterState>) =>
    onChange({ ...value, ...patch });
  const names = new Map<string, number>();
  for (const c of classes)
    names.set(c.className, (names.get(c.className) ?? 0) + 1);
  const classItems: LibraryMenuAction[] = [
    {
      id: 'all',
      label: 'All classes',
      checked: value.classKey === null,
      onClick: () => set({ classKey: null }),
    },
    ...classes.map((c, i) => ({
      id: String(i + 1),
      label: c.className,
      ...((names.get(c.className) ?? 0) > 1
        ? { description: c.teacherName }
        : {}),
      checked: value.classKey === caseloadClassKey(c),
      onClick: () => set({ classKey: caseloadClassKey(c) }),
    })),
  ];
  const kinds = [...new Set(rows.map((r) => r.kind))].sort((a, b) =>
    GRADEBOOK_KIND_META[a].label.localeCompare(GRADEBOOK_KIND_META[b].label)
  );
  const kindItems: LibraryMenuAction[] = [
    {
      id: 'all',
      label: 'All assignment types',
      checked: value.kind === null,
      onClick: () => set({ kind: null }),
    },
    ...kinds.map((k) => ({
      id: k,
      label: GRADEBOOK_KIND_META[k].label,
      checked: value.kind === k,
      onClick: () => set({ kind: k }),
    })),
  ];
  const statusItems: LibraryMenuAction[] = [
    {
      id: 'all',
      label: 'All statuses',
      checked: value.status === null,
      onClick: () => set({ status: null }),
    },
    ...CASELOAD_STATUS_ORDER.map((k) => ({
      id: k,
      label: caseloadStatusWord(k),
      checked: value.status === k,
      onClick: () => set({ status: k }),
    })),
  ];
  const pickedClass = classes.find(
    (c) => caseloadClassKey(c) === value.classKey
  );
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <FilterMenu
        field="class"
        label={pickedClass?.className ?? 'All classes'}
        active={value.classKey !== null}
        items={classItems}
        ariaLabel="Filter by class"
      />
      <FilterMenu
        field="type"
        label={
          value.kind
            ? GRADEBOOK_KIND_META[value.kind].label
            : 'All assignment types'
        }
        active={value.kind !== null}
        items={kindItems}
        ariaLabel="Filter by assignment type"
      />
      <FilterMenu
        field="status"
        label={value.status ? caseloadStatusWord(value.status) : 'All statuses'}
        active={value.status !== null}
        items={statusItems}
        ariaLabel="Filter by status"
      />
      {caseloadFiltered(value) && (
        <Button
          variant="quiet"
          size="sm"
          textCase="sentence"
          onClick={() => onChange(NO_FILTERS)}
          {...tourFieldAttr('caseload.now-filter', 'caseload', 'clear')}
        >
          Clear filters
        </Button>
      )}
    </div>
  );
};
