import React, { useMemo, useState } from 'react';
import { ChevronDown, Pause, Plus } from 'lucide-react';
import {
  tourAttr,
  tourFieldAttr,
  type TourAnchorAttrs,
} from '@/config/tourAnchors';
import { GRADEBOOK_KIND_META } from '@/components/gradebook/kindMeta';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { libraryMenuProps } from '@/components/common/library/libraryMenuProps';
import type { LibraryMenuAction } from '@/components/common/library/types';
import { RosterTimeLeft } from '@/components/widgets/QuizWidget/components/monitor/RosterParts';
import type { useCaseloadNow } from '@/hooks/supportStaff/useCaseload';
import {
  caseloadClassChoices,
  caseloadClassKey,
  caseloadProgressText,
  caseloadRowKey,
  caseloadStatusKind,
  caseloadStatusLabel,
  caseloadStudentRows,
  type CaseloadClassChoice,
  type CaseloadStatusKind,
} from '@/utils/supportStaff/caseloadStatus';
import { CaseloadFilters } from './CaseloadFilters';
import { CaseloadProgressMeter } from './CaseloadProgressMeter';
import {
  NO_FILTERS,
  caseloadFiltered,
  filterCaseloadRows,
  type CaseloadFilterState,
} from '@/utils/supportStaff/caseloadFilters';
import { caseloadCompositeId } from '@/utils/supportStaff/caseloadLanding';
import {
  caseloadStudentName,
  type CaseloadClass,
  type CaseloadNowRow,
  type CaseloadRailStudent,
  type CaseloadRunSource,
  type CaseloadSource,
} from '@/utils/supportStaff/caseload';
import { CaseloadMessage } from './CaseloadMessage';
import { AddTimeForm } from './AddTimeForm';
import { CaseloadPaperPrint } from './CaseloadPaperPrint';
import { useRunControls } from './useRunControls';
import { Spinner } from '@/components/common/Spinner';

type Tone = 'alert' | 'success' | 'warn' | 'muted' | 'plain';

const KIND_TONE: Record<CaseloadStatusKind, Tone> = {
  hand: 'alert',
  waiting: 'alert',
  paused: 'warn',
  working: 'success',
  idle: 'warn',
  inProgress: 'plain',
  done: 'plain',
  notStarted: 'plain',
};

const statusOf = (
  r: CaseloadNowRow,
  clock: number
): { label: string; tone: Tone; kind: CaseloadStatusKind } => {
  const kind = caseloadStatusKind(r, clock);
  return { label: caseloadStatusLabel(r, clock), tone: KIND_TONE[kind], kind };
};

const TONE: Record<Tone, string> = {
  alert: 'text-amber-800',
  success: 'text-emerald-700',
  warn: 'text-slate-600',
  plain: 'text-slate-700',
  muted: 'text-slate-400',
};

const CELL = 'px-3 py-3 align-middle';
const WIDE = 'hidden [@container(min-width:36rem)]:table-cell';
const WIDEST = 'hidden [@container(min-width:60rem)]:table-cell';

interface RowProps {
  name: string;
  row: CaseloadNowRow | undefined;
  /** The student's classes with open work, for the Class and Assignment menus. */
  choices: CaseloadClassChoice[];
  /** Teacher names by class, to tell apart classes that share a name. */
  teacherOf: (classKey: string) => string | undefined;
  onPick: (rowKey: string) => void;
  /** Holds the row on its assignment once staff act on it, so a poll doesn't swap it. */
  pin: () => void;
  index: number;
  run: CaseloadRunSource | undefined;
  refresh: () => void;
  onOpenStudent: () => void;
  onOpenWork: (compositeId: string) => void;
  /** The minute clock that turns Working into Idle. */
  clock: number;
  /** What the status cell says when the student has nothing open. */
  emptyLabel: string;
  /** One student's page: a row per assignment, led by its title. */
  single?: boolean;
}

const StatusLabel: React.FC<{
  row: CaseloadNowRow | undefined;
  clock: number;
  emptyLabel: string;
}> = ({ row, clock, emptyLabel }) => {
  if (!row) return <span className={TONE.muted}>{emptyLabel}</span>;
  const s = statusOf(row, clock);
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap ${TONE[s.tone]}`}
    >
      {s.kind === 'paused' && (
        <Pause aria-hidden="true" strokeWidth={2.5} className="h-3.5 w-3.5" />
      )}
      {s.label}
    </span>
  );
};

/** "6 of 10 answered", counted the way the kind's own monitor counts it. */
const ProgressText: React.FC<{ row: CaseloadNowRow | undefined }> = ({
  row,
}) => {
  const text = row ? caseloadProgressText(row.progress) : null;
  if (!row || !text) return null;
  return (
    <span className="flex min-w-[8rem] flex-col gap-1">
      <span className="whitespace-nowrap">{text}</span>
      {row.status !== 'notStarted' && (
        <CaseloadProgressMeter progress={row.progress} />
      )}
    </span>
  );
};

/** The status, as a menu of what can change it when there is anything. */
const StatusCell: React.FC<{
  row: CaseloadNowRow | undefined;
  items: LibraryMenuAction[];
  name: string;
  rowKey: string;
  clock: number;
  emptyLabel: string;
}> = ({ row, items, name, rowKey, clock, emptyLabel }) =>
  items.length === 0 ? (
    <StatusLabel row={row} clock={clock} emptyLabel={emptyLabel} />
  ) : (
    <OverflowMenu
      items={items}
      ariaLabel={`Change status for ${name}`}
      triggerContent={
        <span className="inline-flex items-center gap-1">
          <StatusLabel row={row} clock={clock} emptyLabel={emptyLabel} />
          <ChevronDown aria-hidden="true" className="h-4 w-4 text-slate-400" />
        </span>
      }
      triggerClassName="-mx-2 rounded-lg px-2 py-1 hover:bg-slate-100"
      triggerAnchor={tourFieldAttr('caseload.now-status', 'caseload', rowKey)}
      itemAnchor={(path) =>
        tourFieldAttr(
          'caseload.now-status-item',
          'caseload',
          `${rowKey}-${path}`
        )
      }
    />
  );

/** Time left, with Add time when the work is timed. */
const TimeCell: React.FC<{
  deadline: number | null;
  onAdd: (() => void) | undefined;
  rowKey: string;
}> = ({ deadline, onAdd, rowKey }) => {
  const time =
    deadline !== null ? (
      <span
        className="inline-flex"
        style={{ '--widget-text-scale': 1.3 } as React.CSSProperties}
      >
        <RosterTimeLeft deadline={deadline} />
      </span>
    ) : null;
  if (!onAdd) return time;
  return (
    <button
      type="button"
      onClick={onAdd}
      title="Add time"
      {...tourFieldAttr('caseload.now-time', 'caseload', rowKey)}
      className="-mx-2 inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-2 py-1 hover:bg-slate-100"
    >
      {time}
      <span className="inline-flex items-center gap-0.5 text-sm font-semibold text-brand-blue-primary">
        <Plus aria-hidden="true" className="h-3.5 w-3.5" />
        Add time
      </span>
    </button>
  );
};

const workLabel = (r: CaseloadNowRow): string =>
  r.title || GRADEBOOK_KIND_META[r.kind].label;

/** A cell's value, as a menu of the other open choices when there are any. */
const PickCell: React.FC<{
  label: string;
  items: LibraryMenuAction[];
  ariaLabel: string;
  anchor?: TourAnchorAttrs;
  itemAnchor?: (path: string) => TourAnchorAttrs | undefined;
}> = ({ label, items, ariaLabel, anchor, itemAnchor }) =>
  items.length < 2 ? (
    <>{label}</>
  ) : (
    <OverflowMenu
      items={items}
      ariaLabel={ariaLabel}
      placement="bottom-start"
      destructiveLast={false}
      triggerContent={
        <span className="inline-flex items-center gap-1 text-left [overflow-wrap:anywhere]">
          {label}
          <ChevronDown
            aria-hidden="true"
            className="h-4 w-4 shrink-0 text-slate-400"
          />
        </span>
      }
      triggerClassName="-mx-2 rounded-lg px-2 py-1 hover:bg-slate-100"
      triggerAnchor={anchor}
      itemAnchor={itemAnchor}
    />
  );

/** The Class and Assignment menus for one student's row. */
const usePickers = (p: RowProps) => {
  const { row, choices, teacherOf, onPick, name, index, clock } = p;
  const rowKey = `row-${index + 1}`;
  const current = row ? caseloadClassKey(row) : undefined;
  const classItems: LibraryMenuAction[] = choices.map((c, i) => ({
    id: String(i + 1),
    label: c.className,
    description: teacherOf(c.key),
    checked: c.key === current,
    onClick: () => onPick(caseloadRowKey(c.rows[0])),
  }));
  // Every open assignment, whatever its class, so the menu is there whenever there's a choice.
  const workItems: LibraryMenuAction[] = choices
    .flatMap((c) => c.rows)
    .map((r, i) => ({
      id: String(i + 1),
      label: workLabel(r),
      description: [
        ...(choices.length > 1 ? [r.className] : []),
        GRADEBOOK_KIND_META[r.kind].label,
        statusOf(r, clock).label,
        ...(caseloadProgressText(r.progress)
          ? [caseloadProgressText(r.progress)]
          : []),
      ].join(' · '),
      checked: row !== undefined && caseloadRowKey(r) === caseloadRowKey(row),
      onClick: () => onPick(caseloadRowKey(r)),
    }));
  // The narrow layout repeats a cell under the name; only the wide one carries the tour anchors.
  const classCell = (tagged: boolean) => (
    <PickCell
      label={row?.className ?? ''}
      items={classItems}
      ariaLabel={`${row?.className ?? ''}: select a class for ${name}`}
      anchor={
        tagged
          ? tourFieldAttr('caseload.now-class', 'caseload', rowKey)
          : undefined
      }
      itemAnchor={(path) =>
        tagged
          ? tourFieldAttr(
              'caseload.now-class-item',
              'caseload',
              `${rowKey}-${path}`
            )
          : undefined
      }
    />
  );
  const workCell = (tagged: boolean) => (
    <PickCell
      label={row ? workLabel(row) : ''}
      items={workItems}
      ariaLabel={`${row ? workLabel(row) : ''}: select an assignment for ${name}`}
      anchor={
        tagged
          ? tourFieldAttr('caseload.now-work', 'caseload', rowKey)
          : undefined
      }
      itemAnchor={(path) =>
        tagged
          ? tourFieldAttr(
              'caseload.now-work-item',
              'caseload',
              `${rowKey}-${path}`
            )
          : undefined
      }
    />
  );
  return {
    classCell,
    workCell,
    classMenu: classItems.length > 1,
    workMenu: workItems.length > 1,
  };
};

/** One student: name, what they're on, where they are, and time left. */
const Row: React.FC<
  RowProps & {
    menu: LibraryMenuAction[];
    statusItems?: LibraryMenuAction[];
    onAddTime?: () => void;
    busy?: boolean;
    below?: React.ReactNode;
  }
> = ({
  name,
  row,
  index,
  menu,
  statusItems = [],
  onAddTime,
  busy = false,
  below,
  onOpenStudent,
  onOpenWork,
  ...rest
}) => {
  const { classCell, workCell, classMenu, workMenu } = usePickers({
    name,
    row,
    index,
    onOpenStudent,
    onOpenWork,
    ...rest,
  });
  const { pin, single } = rest;
  const open = () =>
    row ? onOpenWork(caseloadCompositeId(row)) : onOpenStudent();
  const deadline =
    row && row.status === 'inProgress' && !row.paused ? row.deadline : null;
  const rowKey = `row-${index + 1}`;
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  return (
    <>
      <tr
        onClick={open}
        onPointerDownCapture={pin}
        aria-busy={busy || undefined}
        className="group cursor-pointer border-t border-slate-200/70 hover:bg-slate-50"
      >
        <td className={CELL}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              open();
            }}
            {...tourFieldAttr('caseload.now-row', 'caseload', rowKey)}
            className="text-left font-bold text-slate-800 [overflow-wrap:break-word] group-hover:text-brand-blue-primary"
          >
            {single && row ? workLabel(row) : name}
          </button>
          {single && row ? (
            <span className="block text-slate-500">
              {row.className} · {GRADEBOOK_KIND_META[row.kind].label}
            </span>
          ) : (
            <>
              <span
                onClick={workMenu ? stop : undefined}
                className="block text-slate-500 [@container(min-width:36rem)]:hidden"
              >
                {workCell(false)}
              </span>
              <span
                onClick={classMenu ? stop : undefined}
                className="hidden text-slate-500 [@container(min-width:36rem)]:block [@container(min-width:60rem)]:hidden"
              >
                {classCell(false)}
              </span>
            </>
          )}
        </td>
        {!single && (
          <>
            <td
              className={`${CELL} ${WIDEST} whitespace-nowrap text-slate-700`}
              onClick={classMenu ? stop : undefined}
            >
              {classCell(true)}
            </td>
            <td
              className={`${CELL} ${WIDE} text-slate-700`}
              onClick={workMenu ? stop : undefined}
            >
              {workCell(true)}
            </td>
          </>
        )}
        <td className={CELL} onClick={stop}>
          <StatusCell
            row={row}
            items={statusItems}
            name={name}
            rowKey={rowKey}
            clock={rest.clock}
            emptyLabel={rest.emptyLabel}
          />
          <span className="block text-sm text-slate-500 [@container(min-width:60rem)]:hidden">
            <ProgressText row={row} />
          </span>
        </td>
        <td className={`${CELL} ${WIDEST} text-slate-700`}>
          <ProgressText row={row} />
        </td>
        <td className={`${CELL} ${WIDE}`} onClick={stop}>
          <TimeCell deadline={deadline} onAdd={onAddTime} rowKey={rowKey} />
        </td>
        <td className={`${CELL} w-0 text-right`} onClick={stop}>
          {menu.length > 0 && (
            <OverflowMenu
              items={menu}
              ariaLabel={`More for ${name}`}
              {...libraryMenuProps({
                rowKey,
                widgetType: 'caseload',
                archive: true,
              })}
            />
          )}
        </td>
      </tr>
      {below && (
        <tr onPointerDownCapture={pin}>
          <td colSpan={single ? 5 : 7} className="px-3 pb-3">
            {below}
          </td>
        </tr>
      )}
    </>
  );
};

/** Open the work and the student, under every row's ⋯. */
const baseMenu = (p: RowProps): LibraryMenuAction[] => {
  const { row } = p;
  return [
    ...(row
      ? [
          {
            id: 'open-work',
            label: 'Open assignment',
            onClick: () => p.onOpenWork(caseloadCompositeId(row)),
          },
        ]
      : []),
    ...(p.single
      ? []
      : [
          {
            id: 'open-student',
            label: 'Open student',
            onClick: p.onOpenStudent,
          },
        ]),
  ];
};

const RunRow: React.FC<
  RowProps & {
    row: CaseloadNowRow;
    run: CaseloadRunSource;
    kind: 'quiz' | 'writing';
  }
> = (p) => {
  const { row } = p;
  const {
    busy,
    error,
    controls,
    addingTime,
    closeAddTime,
    addTime,
    start,
    paper,
  } = useRunControls(
    p.run,
    {
      teacherUid: row.teacherUid,
      rosterId: row.rosterId,
      kind: p.kind,
      sessionId: row.sessionId,
      studentSourcedId: row.studentSourcedId,
    },
    {
      kind: p.kind,
      status: row.status,
      ended: false,
      locked: row.locked,
      paused: row.paused,
      timed: row.timed,
    },
    p.refresh
  );
  const item = (c: (typeof controls)[number]): LibraryMenuAction => ({
    id: c.field,
    label: c.label,
    onClick: c.onClick,
    ...(c.field === 'end' ? { confirmLabel: 'Submit now' } : {}),
  });
  const statusItems: LibraryMenuAction[] = [
    ...(row.waitingForStart
      ? [{ id: 'start', label: 'Start', onClick: start }]
      : []),
    ...controls.filter((c) => c.field !== 'paper-copy').map(item),
  ];
  const addTimeControl = controls.find((c) => c.field === 'add-time');
  const menu: LibraryMenuAction[] = [
    ...controls.filter((c) => c.field === 'paper-copy').map(item),
    ...baseMenu(p),
  ];
  const below =
    addingTime || error ? (
      <div className="flex flex-col gap-2">
        {addingTime && (
          <AddTimeForm busy={busy} onAdd={addTime} onCancel={closeAddTime} />
        )}
        {error && (
          <p role="alert" className="text-sm text-brand-red-primary">
            {error}
          </p>
        )}
      </div>
    ) : null;
  return (
    <>
      <Row
        {...p}
        menu={menu}
        statusItems={statusItems}
        onAddTime={addTimeControl?.onClick}
        busy={busy}
        below={below}
      />
      {paper && (
        <tr>
          <td colSpan={p.single ? 5 : 7} className="p-0">
            <CaseloadPaperPrint {...paper} />
          </td>
        </tr>
      )}
    </>
  );
};

/** One student's row, showing the open assignment picked in its Class and Assignment menus. */
const StudentRow: React.FC<
  Omit<RowProps, 'row' | 'choices' | 'onPick' | 'pin'> & {
    rows: CaseloadNowRow[];
  }
> = ({ rows, ...rest }) => {
  const [picked, setPicked] = useState<string | null>(null);
  const row =
    rows.find((r) => caseloadRowKey(r) === picked) ??
    rows.find((r) => picked?.startsWith(`${caseloadClassKey(r)}|`)) ??
    rows[0];
  const choices = caseloadClassChoices(rows);
  const pin = () => {
    if (row && picked !== caseloadRowKey(row)) setPicked(caseloadRowKey(row));
  };
  const p: RowProps = { ...rest, row, choices, onPick: setPicked, pin };
  return p.run && row && (row.kind === 'quiz' || row.kind === 'writing') ? (
    <RunRow
      key={caseloadRowKey(row)}
      {...p}
      row={row}
      run={p.run}
      kind={row.kind}
    />
  ) : (
    <Row key={row ? caseloadRowKey(row) : 'none'} {...p} menu={baseMenu(p)} />
  );
};

const teacherNames = (classes: readonly CaseloadClass[]) =>
  new Map(classes.map((c) => [caseloadClassKey(c), c.teacherName]));

const HEAD = 'px-3 pb-2 text-left text-xs font-semibold text-slate-500';

/** Every student in one table, at a glance. */
export const CaseloadOverview: React.FC<{
  source: CaseloadSource;
  students: CaseloadRailStudent[];
  onOpenStudent: (sourcedId: string) => void;
  onOpenWork: (sourcedId: string, compositeId: string) => void;
  /** The page's open-work poll, shared with the student rail. */
  now: ReturnType<typeof useCaseloadNow>;
  /** The minute clock that turns Working into Idle. */
  clock: number;
  /** One student's page: their open assignments, a row each. */
  studentId?: string;
}> = ({
  source,
  students,
  onOpenStudent,
  onOpenWork,
  now,
  clock,
  studentId,
}) => {
  const { state, reload, refresh } = now;
  const [filters, setFilters] = useState<CaseloadFilterState>(NO_FILTERS);
  const filtered = caseloadFiltered(filters);
  const classes = useMemo(() => {
    const byKey = new Map<string, CaseloadClass>();
    for (const s of students)
      for (const c of s.classes) byKey.set(caseloadClassKey(c), c);
    return [...byKey.values()].sort((a, b) =>
      a.className.localeCompare(b.className, undefined, { numeric: true })
    );
  }, [students]);
  const allRows = useMemo(
    () => (state.status === 'ready' ? state.data.rows : []),
    [state]
  );
  const list = useMemo(() => {
    const rows = filterCaseloadRows(allRows, filters, clock);
    return students
      .filter(
        (s) =>
          filters.classKey === null ||
          s.classes.some((c) => caseloadClassKey(c) === filters.classKey)
      )
      .map((s) => ({
        s,
        name: caseloadStudentName(s),
        rows: caseloadStudentRows(rows, s.sourcedId, clock),
        teachers: teacherNames(s.classes),
      }))
      .filter(
        (x) =>
          x.rows.length > 0 ||
          (filters.kind === null && filters.status === null)
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [allRows, clock, filters, students]);
  const single = studentId !== undefined;
  const entries = single
    ? list
        .filter((x) => x.s.sourcedId === studentId)
        .flatMap((x) =>
          x.rows.map((r) => ({ ...x, rows: [r], key: caseloadRowKey(r) }))
        )
    : list.map((x) => ({ ...x, key: x.s.sourcedId }));

  if (state.status === 'loading')
    return (
      <div className="flex justify-center py-16">
        <Spinner size="ml" tone="brand" label="Loading" />
      </div>
    );
  if (state.status === 'error')
    return (
      <CaseloadMessage
        title="Open work didn't load."
        action={{
          label: 'Try again',
          onClick: reload,
          anchor: tourAttr('caseload.retry'),
        }}
      />
    );

  return (
    <div style={{ containerType: 'inline-size' }}>
      <CaseloadFilters
        value={filters}
        onChange={setFilters}
        classes={classes}
        rows={allRows}
      />
      {entries.length === 0 && (filtered || single) && (
        <p className="py-8 text-center text-slate-500">
          {filtered
            ? single
              ? 'No assignments match these filters.'
              : 'No students match these filters.'
            : 'Nothing open right now.'}
        </p>
      )}
      <table className="w-full border-collapse text-[15px]">
        <thead>
          <tr>
            <th className={HEAD}>{single ? 'Assignment' : 'Student'}</th>
            {!single && (
              <>
                <th className={`${HEAD} ${WIDEST}`}>Class</th>
                <th className={`${HEAD} ${WIDE}`}>Assignment</th>
              </>
            )}
            <th className={HEAD}>Status</th>
            <th className={`${HEAD} ${WIDEST}`}>Progress</th>
            <th className={`${HEAD} ${WIDE}`}>Time left</th>
            <th className={HEAD}>
              <span className="sr-only">More</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {entries.map(({ s, name, rows, teachers, key }, i) => (
            <StudentRow
              key={key}
              single={single}
              name={name}
              rows={rows}
              teacherOf={(key) => teachers.get(key)}
              index={i}
              run={source.run}
              refresh={refresh}
              clock={clock}
              emptyLabel="Nothing open"
              onOpenStudent={() => onOpenStudent(s.sourcedId)}
              onOpenWork={(id) => onOpenWork(s.sourcedId, id)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
};
