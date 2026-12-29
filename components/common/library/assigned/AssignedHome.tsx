import React, { useContext, useState } from 'react';
import { ChevronLeft, ChevronRight, Inbox } from 'lucide-react';
import type { ClassRoster } from '@/types';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { SearchField } from '@/components/common/SearchField';
import { Spinner } from '@/components/common/Spinner';
import { AuthContext } from '@/context/AuthContextValue';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import {
  studentMatcher,
  type AssignedTargets,
} from '@/utils/assignedStudentSearch';
import {
  assignedPlace,
  rememberAssignedPlace,
  type AssignedPlace,
} from './assignedPlace';
import {
  assignedDateLabel,
  homeLine,
  homeWords,
  type HomeRow,
} from './assignedHomeModel';
import { HOME_TEXT, TONE } from './assignedHomeText';

export type HomeTabRow = HomeRow & {
  assignment: AssignedTargets;
};

export interface AssignedHomeProps<R extends HomeTabRow> {
  rows: readonly R[];
  titleOf: (r: R) => string;
  rosters: readonly ClassRoster[];
  now: number;
  loading: boolean;
  emptyTitle: string;
  emptySub: string;
  tourWidgetType: string;
  host: (row: R) => React.ReactNode;
}

const focusOnMount = (el: HTMLButtonElement | null) =>
  el?.focus({ preventScroll: true });

export function AssignedHome<R extends HomeTabRow>({
  rows,
  titleOf,
  rosters,
  now,
  loading,
  emptyTitle,
  emptySub,
  tourWidgetType,
  host,
}: AssignedHomeProps<R>): React.ReactElement {
  const words = homeWords(tourWidgetType);
  const orgId = useContext(AuthContext)?.orgId;
  const [place, setPlace] = useState<AssignedPlace | null>(() =>
    assignedPlace(tourWidgetType)
  );
  const [query, setQuery] = useState('');

  const go = (next: AssignedPlace | null) => {
    rememberAssignedPlace(tourWidgetType, next);
    setPlace(next);
  };
  const openPage = (id: string) =>
    go({
      id,
      at: Math.max(now, ...rows.map((r) => r.assignment.createdAt)),
    });

  if (loading && rows.length === 0)
    return (
      <div className="flex flex-1 items-center justify-center text-brand-blue-primary/60">
        <Spinner
          size="ml"
          label="Loading"
          style={{ width: 'min(28px, 7cqmin)', height: 'min(28px, 7cqmin)' }}
        />
      </div>
    );
  if (rows.length === 0)
    return (
      <ScaledEmptyState
        icon={Inbox}
        title={emptyTitle}
        subtitle={emptySub}
        titleClassName="text-slate-700"
        subtitleClassName="text-slate-500"
      />
    );

  const stale =
    !place ||
    place.at < new Date(now).setHours(0, 0, 0, 0) ||
    rows.some((r) => r.assignment.createdAt > place.at);
  const page = place && !stale ? rows.find((r) => r.id === place.id) : null;

  if (page)
    return (
      <Panel key={`page-${page.id}`}>
        <button
          ref={focusOnMount}
          type="button"
          onClick={() => go(null)}
          {...tourTypeAttr('library-shell.assigned-back', tourWidgetType)}
          className="flex shrink-0 items-center self-start rounded-lg font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-800"
          style={{
            ...HOME_TEXT.body,
            gap: 'min(4px, 1cqmin)',
            minHeight: 'min(44px, 11cqmin)',
            paddingRight: 'min(10px, 2.4cqmin)',
          }}
        >
          <ChevronLeft
            aria-hidden="true"
            style={{ width: 'min(20px, 5cqmin)', height: 'min(20px, 5cqmin)' }}
          />
          Assigned
        </button>
        {host(page)}
      </Panel>
    );

  const q = query.trim().toLowerCase();
  const byStudent = studentMatcher(rosters, query, orgId);
  const shown = rows
    .filter(
      (r) =>
        !q ||
        titleOf(r).toLowerCase().includes(q) ||
        !!byStudent?.(r.assignment)
    )
    .sort((a, b) => b.assignment.createdAt - a.assignment.createdAt);
  const sameTitle = new Map<string, number>();
  for (const r of rows)
    sameTitle.set(titleOf(r), (sameTitle.get(titleOf(r)) ?? 0) + 1);

  return (
    <Panel key="list">
      <SearchField
        value={query}
        onChange={setQuery}
        placeholder={`Search ${words.plural}`}
        anchor={tourTypeAttr('library-shell.assigned-search', tourWidgetType)}
        size="scaled"
      />
      {shown.length === 0 && (
        <p className="text-slate-600" style={HOME_TEXT.body}>
          No matches
        </p>
      )}
      <div className="flex flex-col">
        {shown.map((r, i) => {
          const line = homeLine(r.status, now);
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => openPage(r.id)}
              {...tourFieldAttr(
                'library-shell.assigned-open-page',
                tourWidgetType,
                `row-${i + 1}`
              )}
              className="flex w-full shrink-0 items-center justify-between border-b border-slate-200 text-left hover:bg-slate-50"
              style={HOME_TEXT.listRow}
            >
              <span className="min-w-0 flex-1">
                <span
                  className="block font-semibold text-slate-800 [overflow-wrap:anywhere]"
                  style={HOME_TEXT.name}
                >
                  {titleOf(r)}
                </span>
                <span
                  className={`block ${TONE[line.tone]}`}
                  style={HOME_TEXT.body}
                >
                  {line.text}
                </span>
              </span>
              {(sameTitle.get(titleOf(r)) ?? 0) > 1 && (
                <span
                  className="shrink-0 text-slate-600 tabular-nums"
                  style={HOME_TEXT.small}
                >
                  {assignedDateLabel(r.assignment.createdAt, now)}
                </span>
              )}
              <ChevronRight
                aria-hidden="true"
                className="shrink-0 text-slate-500"
                style={{
                  width: 'min(20px, 5cqmin)',
                  height: 'min(20px, 5cqmin)',
                }}
              />
            </button>
          );
        })}
      </div>
    </Panel>
  );
}

const Panel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div
    data-assigned-home=""
    className="flex min-h-0 flex-1 flex-col overflow-y-auto"
    style={{
      gap: 'min(14px, 3cqmin)',
      padding: 'min(18px, 4cqmin) min(24px, 4.5cqmin) min(40px, 8cqmin)',
    }}
  >
    {children}
  </div>
);
