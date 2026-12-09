import React, { useMemo, useState } from 'react';
import { ChevronDown, Inbox } from 'lucide-react';
import { useAuth } from '@/context/useAuth';
import type { ClassRoster, PeriodAccess } from '@/types';
import { todaysBell } from '@/hooks/usePeriodAccess';
import { tourFieldAttr } from '@/config/tourAnchors';
import type { AssignedClass, AssignedStatus } from '@/utils/assignedStatus';
import type { EpochWindow } from '@/utils/periodPlan';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { AssignedSplit } from './AssignedSplit.tsx';
import { stillOpen, type SplitClass } from './assignedSplitModel';
import {
  studentMatcher,
  type AssignedTargets,
} from '@/utils/assignedStudentSearch';

/** What the Quiz | Class tab needs from any kind's row. */
export interface SplitRow {
  id: string;
  status: AssignedStatus;
  bells: Record<string, EpochWindow | null>;
  assignment: AssignedTargets & {
    createdAt: number;
    periodAccess?: Record<string, PeriodAccess>;
    rosterIds?: string[];
  };
}

/** Renders one row: the whole item (classKey null) or one class of it. */
export type SplitHost<R> = (
  row: R,
  index: number,
  classKey: string | null
) => React.ReactNode;

interface AssignedSplitTabProps<R extends SplitRow> {
  rows: readonly R[];
  titleOf: (r: R) => string;
  rosters: readonly ClassRoster[];
  now: number;
  loading: boolean;
  kindLabel: string;
  searchPlaceholder: string;
  emptyTitle: string;
  emptySub: string;
  tourWidgetType: string;
  host: SplitHost<R>;
}

/** ADR 0018: any kind's Assigned tab as Quiz | Class, each class with one main button. */
export function AssignedSplitTab<R extends SplitRow>({
  rows,
  titleOf,
  rosters,
  now,
  loading,
  kindLabel,
  searchPlaceholder,
  emptyTitle,
  emptySub,
  tourWidgetType,
  host,
}: AssignedSplitTabProps<R>): React.ReactElement {
  const { featurePermissions, canAccessFeature } = useAuth();
  const studentSearch = canAccessFeature('assigned-student-search');
  const alsoMatches = useMemo(
    () =>
      studentSearch
        ? (query: string) => {
            const m = studentMatcher(rosters, query);
            return m ? (it: { row: R }) => m(it.row.assignment) : null;
          }
        : undefined,
    [studentSearch, rosters]
  );
  const items = useMemo(
    () =>
      rows.map((r) => ({
        id: r.id,
        title: titleOf(r),
        status: r.status,
        sortAt: r.assignment.createdAt,
        row: r,
      })),
    [rows, titleOf]
  );
  const { classes, late } = useMemo(() => {
    const byId = new Map<string, SplitClass>();
    const lateIds = new Set<string>();
    for (const r of rows) {
      const a = r.assignment;
      if (r.status.singleLine && !a.periodAccess) {
        // Assigned by roster alone: the roster loop below names the class.
        if (r.status.classes.some(stillOpen))
          for (const id of a.rosterIds ?? []) lateIds.add(id);
        continue;
      }
      for (const c of r.status.classes) {
        const id = classIdOf(a, c.key);
        if (!byId.has(id))
          byId.set(id, {
            id,
            label: c.label || id,
            bell: r.bells[c.key] ?? null,
          });
        if (stillOpen(c)) lateIds.add(id);
      }
    }
    for (const roster of rosters)
      if (!byId.has(roster.id))
        byId.set(roster.id, {
          id: roster.id,
          label: roster.name,
          bell: todaysBell(
            { rosterId: roster.id },
            rosters,
            featurePermissions,
            now
          ),
        });
    return { classes: [...byId.values()], late: lateIds };
  }, [rows, rosters, featurePermissions, now]);

  return (
    <AssignedSplit
      items={items}
      classes={classes}
      stillOpen={late}
      nowMs={now}
      loading={loading}
      kindLabel={kindLabel}
      searchPlaceholder={
        studentSearch ? `${searchPlaceholder} or students` : searchPlaceholder
      }
      alsoMatches={alsoMatches}
      emptyTitle={emptyTitle}
      emptySub={emptySub}
      tourWidgetType={tourWidgetType}
      renderItem={(it) => host(it.row, 0, null)}
      renderClass={(cls) => (
        <AssignedClassPane<R>
          key={cls.id}
          label={cls.label}
          tourWidgetType={tourWidgetType}
          entries={rows.flatMap((r) => {
            const a = r.assignment;
            if (r.status.singleLine && !a.periodAccess) {
              const only = r.status.classes[0];
              return only && a.rosterIds?.includes(cls.id)
                ? [{ r, c: only }]
                : [];
            }
            const c = r.status.classes.find(
              (x) => classIdOf(a, x.key) === cls.id
            );
            return c ? [{ r, c }] : [];
          })}
          host={host}
        />
      )}
    />
  );
}

const classIdOf = (a: SplitRow['assignment'], key: string) =>
  a.periodAccess?.[key]?.rosterId ?? key;

const CLASS_ORDER: Record<AssignedClass['status'], number> = {
  open: 0,
  paused: 0,
  ready: 1,
  scheduled: 2,
  closed: 3,
};

/** One class's assignments: open first, then waiting, then closed; Finished folds away. */
function AssignedClassPane<R extends SplitRow>({
  label,
  entries,
  host,
  tourWidgetType,
}: {
  label: string;
  entries: { r: R; c: AssignedClass }[];
  host: SplitHost<R>;
  tourWidgetType: string;
}): React.ReactElement {
  const [showDone, setShowDone] = useState(false);
  if (entries.length === 0)
    return (
      <ScaledEmptyState
        icon={Inbox}
        title={`Nothing assigned to ${label}`}
        subtitle=""
      />
    );
  const rank = (e: { r: R; c: AssignedClass }) =>
    CLASS_ORDER[e.c.status] -
    (e.c.status === 'closed' && e.r.status.grading === 'needs-grading'
      ? 0.5
      : 0);
  const sorted = [...entries].sort(
    (x, y) =>
      rank(x) - rank(y) || y.r.assignment.createdAt - x.r.assignment.createdAt
  );
  const active = sorted.filter((e) => e.r.status.bucket !== 'done');
  const done = sorted.filter((e) => e.r.status.bucket === 'done');
  return (
    <>
      <h3
        className="font-bold text-slate-800 [overflow-wrap:anywhere]"
        style={{
          fontSize: 'calc(min(18px, 5cqmin) * var(--widget-text-scale, 1))',
          marginBottom: 'min(4px, 1cqmin)',
        }}
      >
        {label}
      </h3>
      {active.map(({ r, c }, n) => host(r, n, c.key))}
      {done.length > 0 && (
        <button
          type="button"
          aria-expanded={showDone}
          onClick={() => setShowDone(!showDone)}
          {...tourFieldAttr(
            'library-shell.assigned-done-section',
            tourWidgetType,
            'class-done'
          )}
          className="flex items-center font-semibold text-slate-500 hover:text-slate-700"
          style={{
            fontSize: 'calc(min(12px, 3.4cqmin) * var(--widget-text-scale, 1))',
            gap: 'min(4px, 1cqmin)',
            paddingTop: 'min(10px, 2.2cqmin)',
          }}
        >
          Finished ({done.length})
          <ChevronDown
            aria-hidden="true"
            className={`transition-transform ${showDone ? 'rotate-180' : ''}`}
            style={{
              width: 'min(13px, 3.6cqmin)',
              height: 'min(13px, 3.6cqmin)',
            }}
          />
        </button>
      )}
      {showDone && done.map(({ r, c }, n) => host(r, active.length + n, c.key))}
    </>
  );
}
