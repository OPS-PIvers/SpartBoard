import React, { useState } from 'react';
import { ChevronLeft, Inbox } from 'lucide-react';
import type { ClassRoster } from '@/types';
import { Button } from '@/components/common/Button';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { SearchField } from '@/components/common/SearchField';
import { Spinner } from '@/components/common/Spinner';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import {
  studentMatcher,
  type AssignedTargets,
} from '@/utils/assignedStudentSearch';
import { assignedDateLabel, rowSentence } from './assignedPageWording';
import {
  assignedPlace,
  rememberAssignedPlace,
  type AssignedPlace,
} from './assignedPlace';
import {
  activeRows,
  homeWords,
  toFinish,
  type HomeRow,
} from './assignedHomeModel';
import { HOME_TEXT } from './assignedHomeText';

export type HomeSlot =
  | { kind: 'now'; onOpen: () => void }
  | { kind: 'finish'; onOpen: () => void }
  | { kind: 'page' };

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
  host: (row: R, index: number, slot: HomeSlot) => React.ReactNode;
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
  const [place, setPlace] = useState<AssignedPlace | null>(() =>
    assignedPlace(tourWidgetType)
  );
  const [all, setAll] = useState(() => place?.from === 'all');
  const [query, setQuery] = useState('');

  const go = (next: AssignedPlace | null) => {
    rememberAssignedPlace(tourWidgetType, next);
    setPlace(next);
  };
  const openPage = (id: string) =>
    go({
      id,
      at: Math.max(now, ...rows.map((r) => r.assignment.createdAt)),
      from: all ? 'all' : 'home',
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

  const back = (label: string, onClick: () => void) => (
    <button
      ref={focusOnMount}
      type="button"
      onClick={onClick}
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
      {label}
    </button>
  );

  const allLabel = `All ${words.plural}`;

  if (page)
    return (
      <Panel key={`page-${page.id}`}>
        {back(all ? allLabel : 'Assigned', () => go(null))}
        {host(page, 0, { kind: 'page' })}
      </Panel>
    );

  if (all) {
    const q = query.trim().toLowerCase();
    const byStudent = studentMatcher(rosters, query);
    const shown = rows
      .filter(
        (r) =>
          !q ||
          titleOf(r).toLowerCase().includes(q) ||
          !!byStudent?.(r.assignment)
      )
      .sort((a, b) => b.assignment.createdAt - a.assignment.createdAt);
    return (
      <Panel key="all">
        {back('Assigned', () => {
          setAll(false);
          setQuery('');
        })}
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder={`Search ${words.plural} or students`}
          anchor={tourTypeAttr('library-shell.assigned-search', tourWidgetType)}
          size="scaled"
        />
        {shown.length === 0 && (
          <p className="text-slate-600" style={HOME_TEXT.body}>
            No matches
          </p>
        )}
        {shown.map((r, i) => {
          const s = rowSentence(r.status, now);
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
              className="flex w-full shrink-0 items-center justify-between rounded-xl border border-slate-200 bg-white text-left hover:border-slate-300 hover:bg-slate-50"
              style={HOME_TEXT.card}
            >
              <span className="min-w-0 flex-1">
                <span
                  className="block font-semibold text-slate-800 [overflow-wrap:anywhere]"
                  style={HOME_TEXT.name}
                >
                  {titleOf(r)}
                </span>
                <span className="block text-slate-600" style={HOME_TEXT.body}>
                  {[s.lead, ...s.detail, s.alsoPaused]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <span
                className="shrink-0 text-slate-500 tabular-nums"
                style={HOME_TEXT.small}
              >
                {assignedDateLabel(r.assignment.createdAt, now)}
              </span>
            </button>
          );
        })}
      </Panel>
    );
  }

  const active = activeRows(rows, now);
  const finish = toFinish(rows, now);

  return (
    <Panel key="home">
      {active.length === 0 && finish.length === 0 && (
        <p className="text-slate-600" style={HOME_TEXT.body}>
          {`No open ${words.plural}`}
        </p>
      )}
      {active.map((row, i) => (
        <React.Fragment key={row.id}>
          {host(row, i, { kind: 'now', onOpen: () => openPage(row.id) })}
        </React.Fragment>
      ))}
      {finish.length > 0 && (
        <section className="flex flex-col" style={HOME_TEXT.stack}>
          <h3
            className="font-bold text-slate-800"
            style={active.length > 0 ? HOME_TEXT.heading : HOME_TEXT.title}
          >
            Grading
          </h3>
          {finish.map((row, i) => (
            <React.Fragment key={row.id}>
              {host(row, active.length + i, {
                kind: 'finish',
                onOpen: () => openPage(row.id),
              })}
            </React.Fragment>
          ))}
        </section>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        textCase="sentence"
        onClick={() => setAll(true)}
        {...tourTypeAttr('library-shell.assigned-all', tourWidgetType)}
        className="self-start"
        style={HOME_TEXT.button}
      >
        {allLabel}
      </Button>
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
