import React, { useId, useMemo, useRef, useState } from 'react';
import { AssignedFocusClassContext } from './assignedFilterContext';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Inbox,
  PowerOff,
  Merge,
  Send,
  Trash2,
} from 'lucide-react';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { useDialog } from '@/context/useDialog';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import type { ClassRoster } from '@/types';
import {
  studentMatcher,
  type AssignedTargets,
} from '@/utils/assignedStudentSearch';
import { logError } from '@/utils/logError';
import {
  compareAssigned,
  type AssignedClass,
  type AssignedStatus,
  type ClassStatus,
} from '@/utils/assignedStatus';
import {
  leftOpenKey,
  readLeftOpenDismissals,
  writeLeftOpenDismissals,
} from './leftOpenDismissals';
import { AssignedBulkBar } from './AssignedBulk';
import {
  AssignedBulkRegisterContext,
  AssignedRowSelectContext,
  type AssignedBulkAction,
  type AssignedBulkOps,
  type AssignedBulkUndo,
} from './assignedBulkContext';
import { LibrarySelectToggle } from '../LibrarySelectToggle';
import { SearchField } from '@/components/common/SearchField';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';

export interface AssignedListItem {
  id: string;
  status: AssignedStatus;
  /** A view-only share: no Move to Finished or Publish scores. */
  viewOnly?: boolean;
  /** Scores already published; bulk publish leaves the row out. */
  published?: boolean;
  /** The assignment is still active or paused, even if every class closed by time; bulk publish skips it. */
  inProgress?: boolean;
}

interface AssignedListProps<T extends AssignedListItem> {
  items: readonly T[];
  loading: boolean;
  /** D17: a just-assigned row sits on top of Active. */
  pinnedId?: string | null;
  renderRow: (item: T, index: number) => React.ReactNode;
  /** Turns on the search box. */
  titleOf?: (item: T) => string;
  /** With `rosters`, search also finds an assignment by one of its students' names. */
  targetsOf?: (item: T) => AssignedTargets;
  rosters?: readonly ClassRoster[];
  emptyTitle: string;
  emptySub: string;
  tourWidgetType: string;
  /** D11: renders a class left open (usually `AssignedLeftOpenFlag`); omitted shows no flags. */
  renderLeftOpen?: (
    item: T,
    cls: AssignedClass,
    index: number,
    leaveOpen: () => void
  ) => React.ReactNode;
  /** Turns on selecting several rows. `remove` deletes them and resolves to how many failed. */
  bulk?: {
    remove: (items: T[]) => Promise<number>;
    /** Opens the publish dialog once for these closed rows; resolves true when confirmed, false when cancelled. */
    publish?: (items: T[]) => void | Promise<boolean>;
    /** Rows that can never publish (no scores); they are left out silently. */
    canPublish?: (item: T) => boolean;
    /** Opens the merge dialog for these rows; resolves true once merged, false when cancelled. */
    merge?: (items: T[]) => Promise<boolean>;
  };
}

type StatusFilter = '' | ClassStatus | 'grade' | 'publish';
const STATUS_OPTIONS: [StatusFilter, string][] = [
  ['', 'Any status'],
  ['open', 'Open'],
  ['paused', 'Paused'],
  ['ready', 'Ready'],
  ['closed', 'Closed'],
  ['grade', 'To grade'],
  ['publish', 'To publish'],
];
const FIELD_CLASS =
  'w-full min-w-0 cursor-pointer appearance-none truncate rounded-lg border bg-white text-slate-700 transition-colors hover:bg-slate-50 focus-visible:border-brand-blue-primary focus-visible:outline-hidden';
const FIELD_STYLE: React.CSSProperties = {
  height: 'min(32px, 8.5cqmin)',
  paddingLeft: 'min(10px, 2.2cqmin)',
  paddingRight:
    'calc(min(10px, 2.2cqmin) + min(14px, 4cqmin) + min(4px, 1cqmin))',
  fontSize: 'calc(min(12.5px, 3.6cqmin) * var(--widget-text-scale, 1))',
};
const CHEVRON_STYLE: React.CSSProperties = {
  width: 'min(14px, 4cqmin)',
  height: 'min(14px, 4cqmin)',
  right: 'min(10px, 2.2cqmin)',
};
const fieldTone = (on: boolean) =>
  on
    ? 'border-brand-blue-primary bg-brand-blue-lighter font-bold text-brand-blue-primary hover:bg-brand-blue-lighter'
    : 'border-slate-300';

/** A filter select in the app's own closed look, matching the Library filters. */
const FilterSelect: React.FC<
  React.SelectHTMLAttributes<HTMLSelectElement> & {
    active: boolean;
    maxWidth?: string;
  }
> = ({ active, maxWidth, className, style, ...props }) => (
  <div className="relative min-w-0" style={{ maxWidth }}>
    <select
      {...props}
      className={`${FIELD_CLASS} ${fieldTone(active)}${className ? ` ${className}` : ''}`}
      style={{ ...FIELD_STYLE, ...style }}
    />
    <ChevronDown
      aria-hidden="true"
      style={CHEVRON_STYLE}
      className={`pointer-events-none absolute top-1/2 -translate-y-1/2 ${active ? 'text-brand-blue-primary' : 'text-slate-400'}`}
    />
  </div>
);

const plural = (n: number) => `${n} assignment${n === 1 ? '' : 's'}`;

const LabelWithCount: React.FC<{ label: string; count: number }> = ({
  label,
  count,
}) => (
  <>
    {label}
    <span
      className="rounded-full bg-slate-100 tabular-nums"
      style={{ padding: 'min(1px, 0.3cqmin) min(7px, 1.6cqmin)' }}
    >
      {count}
    </span>
  </>
);

// allow-uppercase-label: the Finished toggle is a button face
const SECTION_CLASS =
  'flex items-center font-bold uppercase tracking-wider text-slate-500';
const SECTION_STYLE: React.CSSProperties = {
  gap: 'min(8px, 2cqmin)',
  fontSize: 'calc(min(11px, 3.2cqmin) * var(--widget-text-scale, 1))',
  padding: 'min(10px, 2.4cqmin) min(6px, 1.4cqmin) min(4px, 1cqmin)',
};

/** The Assigned tab body: an Active section and a Finished section, open until the teacher folds it (ASSIGNED_TAB.md D12, D13). */
export function AssignedList<T extends AssignedListItem>({
  items,
  loading,
  pinnedId,
  renderRow,
  titleOf,
  targetsOf,
  rosters,
  emptyTitle,
  emptySub,
  tourWidgetType,
  renderLeftOpen,
  bulk,
}: AssignedListProps<T>): React.ReactElement {
  const { canAccessFeature } = useAuth();
  const [doneOpen, setDoneOpen] = useState(true);
  const [selectingOn, setSelecting] = useState(false);
  const selecting = !!bulk && selectingOn;
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const { showConfirm } = useDialog();
  const { addToast } = useDashboard();
  // Each row's latest close and move-to-done writes, read only when an action runs.
  const ops = useRef(new Map<string, AssignedBulkOps>());
  const registerFor = (id: string) => (o: AssignedBulkOps | null) => {
    if (o) ops.current.set(id, o);
    else ops.current.delete(id);
  };
  const [dismissed, setDismissed] = useState(readLeftOpenDismissals);
  const leftOpen = useMemo(() => {
    if (!renderLeftOpen) return [];
    const skip = new Set(dismissed);
    return items
      .flatMap((item) =>
        item.status.classes.flatMap((cls) =>
          cls.leftOpenSince != null &&
          !skip.has(leftOpenKey(item.id, cls.key, cls.leftOpenSince))
            ? [{ item, cls, since: cls.leftOpenSince }]
            : []
        )
      )
      .sort((a, b) => a.since - b.since);
  }, [items, dismissed, renderLeftOpen]);
  const leaveOpen = (key: string) => {
    const next = [...readLeftOpenDismissals().filter((k) => k !== key), key];
    writeLeftOpenDismissals(next);
    setDismissed(next);
  };
  const [query, setQuery] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('');
  const classLabels = useMemo(
    () =>
      [...new Set(items.flatMap((i) => i.status.classes.map((c) => c.label)))]
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    [items]
  );
  // A class that no longer exists stops filtering.
  const focusClass = classLabels.includes(classFilter) ? classFilter : '';
  const filtering = !!query.trim() || !!focusClass || !!statusFilter;
  const studentSearch =
    !!targetsOf && !!rosters && canAccessFeature('assigned-student-search');
  const byStudent = useMemo(
    () => (studentSearch && rosters ? studentMatcher(rosters, query) : null),
    [studentSearch, rosters, query]
  );
  const matches = (item: T) => {
    const q = query.trim().toLowerCase();
    if (
      q &&
      titleOf &&
      !titleOf(item).toLowerCase().includes(q) &&
      !(byStudent && targetsOf && byStudent(targetsOf(item)))
    )
      return false;
    const pool = focusClass
      ? item.status.classes.filter((c) => c.label === focusClass)
      : item.status.classes;
    if (focusClass && pool.length === 0) return false;
    // Grading and publishing are per assignment, so a picked class must also hold the work.
    if (statusFilter === 'grade')
      return (
        item.status.grading === 'needs-grading' &&
        (!focusClass || pool.some((c) => c.submitted > 0))
      );
    if (statusFilter === 'publish')
      return (
        item.status.grading === 'scores-unpublished' &&
        (!focusClass || pool.some((c) => c.status === 'closed'))
      );
    if (statusFilter === 'ready')
      return pool.some((c) => c.status === 'ready' || c.status === 'scheduled');
    return !statusFilter || pool.some((c) => c.status === statusFilter);
  };
  const doneId = useId();
  const { active, done } = useMemo(() => {
    const sorted = items
      .filter(matches)
      .sort(
        (a, b) =>
          Number(b.id === pinnedId && b.status.bucket === 'active') -
            Number(a.id === pinnedId && a.status.bucket === 'active') ||
          compareAssigned(a.status, b.status)
      );
    return {
      active: sorted.filter((i) => i.status.bucket === 'active'),
      done: sorted.filter((i) => i.status.bucket === 'done'),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- matches reads only the listed filters
  }, [items, pinnedId, query, focusClass, statusFilter, byStudent]);

  const shown = doneOpen ? [...active, ...done] : active;
  // Only rows on screen count, so a closed Finished section is never acted on.
  const selected = shown.filter((i) => picked.has(i.id));
  const stateOf = (rows: readonly T[]): 'on' | 'off' | 'some' => {
    const n = rows.filter((i) => picked.has(i.id)).length;
    return n === 0 ? 'off' : n === rows.length ? 'on' : 'some';
  };
  const setMany = (rows: readonly T[], on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      for (const r of rows) {
        if (on) next.add(r.id);
        else next.delete(r.id);
      }
      return next;
    });
  const toggleOne = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const stopSelecting = () => {
    setPicked(new Set());
    setSelecting(false);
  };
  const runBulk = async (action: AssignedBulkAction) => {
    if (action.confirm) {
      const { title, message, confirmLabel } = action.confirm;
      const ok = await showConfirm(message, {
        title,
        confirmLabel,
        variant: action.destructive ? 'danger' : undefined,
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      // A run that returns false (cancelled) keeps the selection.
      if ((await action.run()) !== false) setPicked(new Set());
    } finally {
      setBusy(false);
    }
  };
  /** Runs one op on every picked row that has it, then offers one Undo for all. */
  const runOps = async (
    pick: (o: AssignedBulkOps) => (() => Promise<AssignedBulkUndo>) | undefined,
    done: (n: number) => string,
    failed: (n: number) => string
  ) => {
    const fns = selected.flatMap((i) => {
      const o = ops.current.get(i.id);
      const fn = o && pick(o);
      return fn ? [fn] : [];
    });
    if (fns.length === 0) return;
    const results = await Promise.allSettled(fns.map((fn) => fn()));
    const undos = results.flatMap((r) =>
      r.status === 'fulfilled' ? [r.value] : []
    );
    const bad = results.length - undos.length;
    for (const r of results)
      if (r.status === 'rejected') logError('AssignedList.bulk', r.reason);
    // Undo puts back every row whose write can be undone.
    const back = undos.filter((u) => u != null);
    if (undos.length > 0)
      addToast(
        done(undos.length),
        'success',
        back.length > 0
          ? {
              label: 'Undo',
              onClick: () => {
                void Promise.allSettled(back.map((u) => u())).then((rs) => {
                  const k = rs.filter((r) => r.status === 'rejected').length;
                  if (k > 0)
                    addToast(`${plural(k)} could not be undone.`, 'error');
                });
              },
            }
          : undefined
      );
    if (bad > 0) addToast(failed(bad), 'error');
  };
  // Shown from each row's status; rows whose host has no such write are skipped.
  const canClose = selected.some((i) =>
    i.status.classes.some((c) => c.status !== 'closed')
  );
  const canMove = selected.some(
    (i) => i.status.bucket === 'active' && !i.viewOnly
  );
  const isClosed = (i: T) =>
    !i.inProgress && i.status.classes.every((c) => c.status === 'closed');
  // Already-published rows are left out so a bulk run never re-pushes LMS grades.
  const scored = selected.filter(
    (i) => !i.viewOnly && !i.published && (bulk?.canPublish?.(i) ?? true)
  );
  const publishable = scored.filter(isClosed);
  const openSkipped = scored.length - publishable.length;
  const n = selected.length;
  const actions: AssignedBulkAction[] = !bulk
    ? []
    : [
        ...(canClose
          ? [
              {
                id: 'close',
                label: 'Close',
                icon: PowerOff,
                run: () =>
                  runOps(
                    (o) => o.close,
                    (k) => `${plural(k)} closed.`,
                    (k) => `${plural(k)} could not be closed.`
                  ),
              },
            ]
          : []),
        ...(canMove
          ? [
              {
                id: 'move-to-done',
                label: 'Move to Finished',
                icon: CheckCircle2,
                run: () =>
                  runOps(
                    (o) => o.moveToDone,
                    (k) => `${k} moved to Finished.`,
                    (k) => `${plural(k)} could not be moved.`
                  ),
              },
            ]
          : []),
        ...(bulk.publish && publishable.length > 0
          ? [
              {
                id: 'publish',
                label: 'Publish scores',
                icon: Send,
                run: async () => {
                  const confirmed = await bulk.publish?.(publishable);
                  if (confirmed === false) return false;
                  if (openSkipped > 0)
                    addToast(
                      `${plural(openSkipped)} ${openSkipped === 1 ? 'was' : 'were'} skipped. ${openSkipped === 1 ? 'It is' : 'They are'} not closed yet.`,
                      'info'
                    );
                  return undefined;
                },
              },
            ]
          : []),
        ...(bulk.merge && n >= 2
          ? [
              {
                id: 'merge',
                label: 'Merge',
                icon: Merge,
                run: async () => {
                  const merged = await bulk.merge?.(selected);
                  return merged === false ? false : undefined;
                },
              },
            ]
          : []),
        {
          id: 'delete',
          label: 'Delete',
          icon: Trash2,
          destructive: true,
          confirm: {
            title: `Delete ${plural(n)}?`,
            message:
              'Their student responses are deleted too. You cannot undo this.',
            confirmLabel: 'Delete',
          },
          run: async () => {
            const items = selected;
            let bad = items.length;
            try {
              bad = await bulk.remove(items);
            } catch (err) {
              logError('AssignedList.bulkDelete', err);
            }
            const ok = items.length - bad;
            if (ok > 0) addToast(`${plural(ok)} deleted.`, 'success');
            if (bad > 0)
              addToast(`${plural(bad)} could not be deleted.`, 'error');
          },
        },
      ];
  const allState = stateOf(shown);
  const bar = selecting && (
    <AssignedBulkBar
      count={selected.length}
      allState={allState}
      onAll={() => setMany(shown, allState !== 'on')}
      actions={actions}
      busy={busy}
      onRun={(a) => void runBulk(a)}
      onCancel={stopSelecting}
      tourWidgetType={tourWidgetType}
    />
  );
  const wrap = (item: T, node: React.ReactNode) =>
    !bulk ? (
      node
    ) : (
      <AssignedBulkRegisterContext.Provider value={registerFor(item.id)}>
        <AssignedRowSelectContext.Provider
          value={
            selecting
              ? {
                  selected: picked.has(item.id),
                  toggle: () => toggleOne(item.id),
                }
              : null
          }
        >
          {node}
        </AssignedRowSelectContext.Provider>
      </AssignedBulkRegisterContext.Provider>
    );
  const selectToggle = bulk && !selecting && (
    <span className="ml-auto normal-case tracking-normal">
      <LibrarySelectToggle
        selectionMode={false}
        onChange={() => setSelecting(true)}
        anchor={tourTypeAttr('library-shell.assigned-select', tourWidgetType)}
      />
    </span>
  );

  if (loading && items.length === 0) {
    return (
      <div
        className="flex flex-1 flex-col items-center justify-center text-brand-blue-primary/60"
        style={{ gap: 'min(12px, 3cqmin)', padding: 'min(40px, 10cqmin) 0' }}
      >
        <Spinner
          size="ml"
          style={{ width: 'min(28px, 7cqmin)', height: 'min(28px, 7cqmin)' }}
        />
        <span
          style={{
            fontSize: 'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          Loading assignments…
        </span>
      </div>
    );
  }

  const clearFilters = () => {
    setQuery('');
    setClassFilter('');
    setStatusFilter('');
  };
  const toolbar = !selecting && items.length > 0 && (
    <div
      className="flex flex-wrap items-center"
      style={{
        gap: 'min(8px, 2cqmin)',
        padding: 'min(6px, 1.4cqmin)',
      }}
    >
      {titleOf && (
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder={
            studentSearch
              ? 'Search assignments or students'
              : 'Search assignments'
          }
          anchor={tourTypeAttr('library-shell.assigned-search', tourWidgetType)}
          size="scaled"
          className="flex-1"
          style={{ minWidth: 'min(220px, 100%)' }}
        />
      )}
      {classLabels.length > 1 && (
        <FilterSelect
          active={!!focusClass}
          maxWidth="min(180px, 44cqmin)"
          value={focusClass}
          onChange={(e) => setClassFilter(e.target.value)}
          aria-label="Class"
          {...tourTypeAttr(
            'library-shell.assigned-filter-class',
            tourWidgetType
          )}
        >
          <option value="">All classes</option>
          {classLabels.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </FilterSelect>
      )}
      <FilterSelect
        active={!!statusFilter}
        value={statusFilter}
        onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
        aria-label="Status"
        {...tourTypeAttr(
          'library-shell.assigned-filter-status',
          tourWidgetType
        )}
      >
        {STATUS_OPTIONS.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </FilterSelect>
      {filtering && (
        <button
          type="button"
          onClick={clearFilters}
          {...tourTypeAttr(
            'library-shell.assigned-filter-clear',
            tourWidgetType
          )}
          className="rounded-lg font-bold text-brand-blue-primary hover:bg-brand-blue-lighter"
          style={{
            fontSize: 'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
            padding: 'min(6px, 1.4cqmin) min(8px, 2cqmin)',
          }}
        >
          Clear
        </button>
      )}
    </div>
  );

  return (
    <AssignedFocusClassContext.Provider value={focusClass || null}>
      <div className="flex flex-col">
        {bar}
        {renderLeftOpen &&
          leftOpen.map(({ item, cls, since }, i) => {
            const key = leftOpenKey(item.id, cls.key, since);
            return (
              <React.Fragment key={key}>
                {renderLeftOpen(item, cls, i, () => leaveOpen(key))}
              </React.Fragment>
            );
          })}
        {toolbar}
        <SectionLabel
          as="div"
          size="inherit"
          tracking="wider"
          block={false}
          className="flex items-center"
          style={SECTION_STYLE}
        >
          <LabelWithCount label="Active" count={active.length} />
          {selectToggle}
        </SectionLabel>
        {active.length === 0 && filtering ? (
          <p
            className="text-center text-slate-500"
            style={{
              fontSize:
                'calc(min(13px, 3.8cqmin) * var(--widget-text-scale, 1))',
              padding: 'min(20px, 5cqmin) 0',
            }}
          >
            Nothing active matches these filters.
          </p>
        ) : active.length === 0 ? (
          <ScaledEmptyState
            icon={Inbox}
            title={emptyTitle}
            subtitle={emptySub}
          />
        ) : (
          active.map((item, i) => (
            <React.Fragment key={item.id}>
              {wrap(item, renderRow(item, i))}
            </React.Fragment>
          ))
        )}
        {done.length > 0 && (
          <>
            <button
              type="button"
              onClick={() => setDoneOpen((v) => !v)}
              aria-expanded={doneOpen}
              aria-controls={doneId}
              {...tourFieldAttr(
                'library-shell.assigned-done-section',
                tourWidgetType,
                'done'
              )}
              className={`${SECTION_CLASS} rounded-md text-left transition-colors hover:text-brand-blue-primary`}
              style={{ ...SECTION_STYLE, marginTop: 'min(8px, 2cqmin)' }}
            >
              <ChevronRight
                aria-hidden="true"
                className={`transition-transform ${doneOpen ? 'rotate-90' : ''}`}
                style={{
                  width: 'min(14px, 4cqmin)',
                  height: 'min(14px, 4cqmin)',
                }}
              />
              <LabelWithCount label="Finished" count={done.length} />
            </button>
            {doneOpen && (
              <div id={doneId}>
                {done.map((item, i) => (
                  <React.Fragment key={item.id}>
                    {wrap(item, renderRow(item, active.length + i))}
                  </React.Fragment>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </AssignedFocusClassContext.Provider>
  );
}
