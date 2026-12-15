import React, { useMemo } from 'react';
import { Inbox } from 'lucide-react';
import { useAuth } from '@/context/useAuth';
import type { ClassRoster, PeriodAccess } from '@/types';
import { todaysBell } from '@/hooks/usePeriodAccess';
import type { AssignedClass, AssignedStatus } from '@/utils/assignedStatus';
import type { EpochWindow } from '@/utils/periodPlan';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { AssignedSplit } from './AssignedSplit.tsx';
import {
  classHeaderLine,
  stillOpen,
  type SplitClass,
} from './assignedSplitModel';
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
    for (const roster of rosters) {
      const known = byId.get(roster.id);
      if (known && roster.students.length > 0)
        known.students = roster.students.length;
    }
    for (const roster of rosters)
      if (!byId.has(roster.id))
        byId.set(roster.id, {
          id: roster.id,
          label: roster.name,
          students: roster.students.length || undefined,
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
          line={classHeaderLine(cls)}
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

/** One class's assignments, newest first (ADR 0018), under the class name, bell and roster size. */
function AssignedClassPane<R extends SplitRow>({
  label,
  line,
  entries,
  host,
}: {
  label: string;
  line: string;
  entries: { r: R; c: AssignedClass }[];
  host: SplitHost<R>;
}): React.ReactElement {
  if (entries.length === 0)
    return (
      <ScaledEmptyState
        icon={Inbox}
        title={`Nothing assigned to ${label}`}
        subtitle=""
      />
    );
  const sorted = [...entries].sort(
    (x, y) => y.r.assignment.createdAt - x.r.assignment.createdAt
  );
  return (
    <>
      <div style={{ marginBottom: 'min(8px, 1.8cqmin)' }}>
        <h3
          className="font-bold text-slate-800 [overflow-wrap:anywhere]"
          style={{
            fontSize: 'calc(min(18px, 5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {label}
        </h3>
        {line && (
          <p
            className="text-slate-500 tabular-nums"
            style={{
              fontSize:
                'calc(min(12.5px, 3.6cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {line}
          </p>
        )}
      </div>
      {sorted.map(({ r, c }, n) => host(r, n, c.key))}
    </>
  );
}
