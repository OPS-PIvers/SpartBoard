import React, { useMemo, useState } from 'react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import {
  ALL_GLOBAL_FEATURES,
  FEATURE_DEFAULTS,
} from '@/config/featureDefaults';
import { PREVIEW_USE_TRACKED } from '@/config/previewUseAnchors';
import { SearchField } from '@/components/common/SearchField';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import type { PreviewUsageCounts } from '../access/usePreviewUsage';
import {
  Change,
  EmptyNote,
  GrowBar,
  Section,
  Sparkline,
} from './AnalyticsParts';
import { ANALYTICS_NUMBER, BODY_CELL, HEAD_CELL } from './analyticsTheme';
import type { AnalyticsData } from './analyticsData';
import { useBuildingNames } from './buildingNames';
import { widgetDirection, type WidgetDirection } from './insights';
import { SortIcon } from './SortIcon';
import { WIDGET_LABELS } from './widgetLabels';
import { usageBuildingColumns, type WidgetUsage } from './widgetUsage';

type Filter = 'all' | Exclude<WidgetDirection, 'steady'>;
type View = 'activity' | 'buildings';
type SortKey = 'name' | 'monthly' | 'daily' | 'users' | 'total' | `b:${string}`;

interface Row {
  type: string;
  name: string;
  total: number;
  users: number;
  usage?: WidgetUsage;
  direction: WidgetDirection;
  trend?: (number | null)[];
}

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'growing', label: 'Growing' },
  { value: 'falling', label: 'Falling' },
];

const sortValue = (row: Row, key: SortKey): string | number => {
  if (key === 'name') return row.name;
  if (key === 'total') return row.total;
  if (key === 'users') return row.users;
  if (key === 'monthly' || key === 'daily') return row.usage?.[key] ?? -1;
  return row.usage?.buildings[key.slice(2)] ?? 0;
};

const show = (n: number | undefined) =>
  n === undefined ? '—' : ANALYTICS_NUMBER.format(n);

const PreviewUse: React.FC<{
  usage: Partial<Record<string, PreviewUsageCounts>>;
}> = ({ usage }) => {
  const rows = ALL_GLOBAL_FEATURES.filter(
    (id) =>
      FEATURE_DEFAULTS[id].stage === 'preview' &&
      PREVIEW_USE_TRACKED.has(id) &&
      (usage[id]?.reach ?? 0) > 0
  )
    .map((id) => ({
      id,
      label: FEATURE_DEFAULTS[id].label,
      reach: usage[id]?.reach ?? 0,
      used: usage[id]?.used ?? 0,
    }))
    .sort((a, b) => b.used - a.used || b.reach - a.reach);
  return (
    <Section
      title="Previews in use this week"
      note="Staff who used each preview, out of staff who have it."
    >
      {rows.length === 0 ? (
        <EmptyNote>No preview use to show this week.</EmptyNote>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map((r, i) => (
            <li
              key={r.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-2.5 text-sm md:grid-cols-[18rem_minmax(0,1fr)_6rem]"
            >
              <span className="font-medium text-slate-900 md:row-start-1">
                {r.label}
              </span>
              <GrowBar
                share={r.used / r.reach}
                index={i}
                className="col-span-full row-start-2 h-3 bg-slate-100 md:col-span-1 md:col-start-2 md:row-start-1"
              />
              <span className="col-start-2 row-start-1 text-right text-slate-600 tabular-nums md:col-start-3">
                <b className="text-slate-900">{show(r.used)}</b> of{' '}
                {show(r.reach)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
};

export const WidgetsSection: React.FC<{
  data: AnalyticsData;
  previewUsage: Partial<Record<string, PreviewUsageCounts>>;
  initialFilter: Filter;
  onOpen: (type: string) => void;
}> = ({ data, previewUsage, initialFilter, onOpen }) => {
  const { buildings, nameOf } = useBuildingNames();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [view, setView] = useState<View>('activity');
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({
    key: 'monthly',
    dir: 'desc',
  });
  const { usage, trend, totalInstances, usersByType } = data.widgets;

  const rows = useMemo(
    () =>
      Object.entries(totalInstances).map(([type, total]): Row => ({
        type,
        name: WIDGET_LABELS[type] ?? type,
        total,
        users: usersByType?.[type]?.count ?? 0,
        usage: usage?.[type],
        direction: widgetDirection(usage?.[type]),
        trend: trend?.monthly[type],
      })),
    [totalInstances, usersByType, usage, trend]
  );
  const columns = useMemo(
    () =>
      usageBuildingColumns(
        usage,
        buildings.map((b) => b.id)
      ),
    [usage, buildings]
  );
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter(
        (r) =>
          (filter === 'all' || r.direction === filter) &&
          (!q || r.name.toLowerCase().includes(q))
      )
      .sort((a, b) => {
        const x = sortValue(a, sort.key);
        const y = sortValue(b, sort.key);
        const cmp =
          typeof x === 'string'
            ? x.localeCompare(String(y))
            : x - Number(y) || a.total - b.total;
        return sort.dir === 'asc' ? cmp : -cmp;
      });
  }, [rows, search, filter, sort]);

  const header = (label: string, key: SortKey, className = 'text-right') => {
    const active = sort.key === key;
    return (
      <th
        key={key}
        scope="col"
        aria-sort={
          active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'
        }
        className={`${HEAD_CELL} ${className}`}
      >
        <button
          {...tourFieldAttr('admin.analytics.widget-sort', 'admin', key)}
          type="button"
          onClick={() =>
            setSort((prev) =>
              prev.key === key
                ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
                : { key, dir: key === 'name' ? 'asc' : 'desc' }
            )
          }
          className="inline-flex items-center gap-1 text-inherit transition-colors hover:text-slate-900"
        >
          {label} <SortIcon active={active} dir={sort.dir} />
        </button>
      </th>
    );
  };

  const showBuildings = view === 'buildings' && columns.length > 0;

  return (
    <div className="space-y-4">
      <Section
        title="All widgets"
        note={
          showBuildings
            ? 'Staff with each widget on a board, by building.'
            : 'Growing and falling compare monthly users with 30 days ago.'
        }
        flush
        actions={
          columns.length > 0 && (
            <SegmentedControl
              size="sm"
              role="radiogroup"
              ariaLabel="Table view"
              value={view}
              onChange={setView}
              options={[
                {
                  value: 'activity',
                  label: 'Activity',
                  anchor: tourFieldAttr(
                    'admin.analytics.widget-view',
                    'admin',
                    'activity'
                  ),
                },
                {
                  value: 'buildings',
                  label: 'By building',
                  anchor: tourFieldAttr(
                    'admin.analytics.widget-view',
                    'admin',
                    'buildings'
                  ),
                },
              ]}
            />
          )
        }
      >
        <div className="flex flex-col gap-3 px-4 pb-3 sm:flex-row sm:items-center sm:px-5">
          <SegmentedControl
            size="sm"
            role="radiogroup"
            ariaLabel="Show widgets"
            value={filter}
            onChange={setFilter}
            options={FILTERS.map((f) => ({
              value: f.value,
              label:
                f.value === 'all'
                  ? f.label
                  : `${f.label} (${rows.filter((r) => r.direction === f.value).length})`,
              anchor: tourFieldAttr(
                'admin.analytics.widget-filter',
                'admin',
                f.value
              ),
            }))}
          />
          <SearchField
            anchor={tourAttr('admin.analytics.widget-search')}
            placeholder="Search widgets"
            value={search}
            onChange={setSearch}
            className="sm:ml-auto sm:w-64"
          />
        </div>
        <div className={showBuildings ? 'overflow-x-auto' : ''}>
          <table className="w-full">
            <thead className="border-y border-slate-200 bg-slate-50">
              <tr>
                {header('Widget', 'name', 'pl-4 text-left sm:pl-5')}
                {showBuildings ? (
                  columns.map((id) => header(nameOf(id), `b:${id}`))
                ) : (
                  <>
                    <th
                      scope="col"
                      className={`${HEAD_CELL} hidden text-left md:table-cell`}
                    >
                      Last 6 months
                    </th>
                    {header('Monthly users', 'monthly')}
                    {header(
                      'Daily users',
                      'daily',
                      'hidden text-right sm:table-cell'
                    )}
                    {header(
                      'On a board',
                      'users',
                      'hidden text-right lg:table-cell'
                    )}
                    {header(
                      'Open',
                      'total',
                      'hidden pr-5 text-right lg:table-cell'
                    )}
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((r) => (
                <tr
                  key={r.type}
                  onClick={() => onOpen(r.type)}
                  className="cursor-pointer transition-colors duration-150 hover:bg-slate-50"
                >
                  <td className="py-2.5 pr-3 pl-4 text-sm sm:pl-5">
                    <button
                      {...tourFieldAttr(
                        'admin.analytics.widget-users-toggle',
                        'admin',
                        r.type
                      )}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(r.type);
                      }}
                      className="rounded-sm text-left font-medium text-slate-900 hover:text-brand-blue-primary focus-visible:outline-2 focus-visible:outline-brand-blue-primary"
                    >
                      {r.name}
                    </button>
                    {!showBuildings && r.trend && (
                      <span className="mt-1 block md:hidden">
                        <Sparkline
                          values={r.trend}
                          label={`${r.name}: monthly users, last 26 weeks`}
                        />
                      </span>
                    )}
                  </td>
                  {showBuildings ? (
                    columns.map((id) => (
                      <td key={id} className={`${BODY_CELL} text-right`}>
                        {show(r.usage?.buildings[id] ?? 0)}
                      </td>
                    ))
                  ) : (
                    <>
                      <td className={`${BODY_CELL} hidden md:table-cell`}>
                        {r.trend && (
                          <Sparkline
                            values={r.trend}
                            label={`${r.name}: monthly users, last 26 weeks`}
                          />
                        )}
                      </td>
                      <td className={`${BODY_CELL} text-right`}>
                        <span className="inline-flex items-baseline justify-end gap-2">
                          <Change
                            current={r.usage?.monthly ?? 0}
                            prev={r.usage?.monthlyPrev}
                          />
                          <b className="min-w-8 text-slate-900">
                            {show(r.usage?.monthly)}
                          </b>
                        </span>
                      </td>
                      <td
                        className={`${BODY_CELL} hidden text-right sm:table-cell`}
                      >
                        {show(r.usage?.daily)}
                      </td>
                      <td
                        className={`${BODY_CELL} hidden text-right lg:table-cell`}
                      >
                        {show(r.users)}
                      </td>
                      <td
                        className={`${BODY_CELL} hidden pr-5 text-right lg:table-cell`}
                      >
                        {show(r.total)}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {shown.length === 0 && (
          <p className="px-5 py-8 text-center text-sm text-slate-500">
            No widgets match.
          </p>
        )}
      </Section>
      <PreviewUse usage={previewUsage} />
    </div>
  );
};
