import React, { useMemo, useState } from 'react';
import {
  ChevronRight,
  Hand,
  Loader2,
  Pause,
  Play,
  Printer,
  RotateCcw,
  Send,
  TimerReset,
  Unlock,
  type LucideIcon,
} from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { GRADEBOOK_KIND_META } from '@/components/gradebook/kindMeta';
import { RosterTimeLeft } from '@/components/widgets/QuizWidget/components/monitor/RosterParts';
import { useCaseloadNow } from '@/hooks/supportStaff/useCaseload';
import { caseloadCompositeId } from '@/utils/supportStaff/caseloadLanding';
import {
  caseloadStudentName,
  caseloadWorkWhen,
  type CaseloadNowRow,
  type CaseloadRailStudent,
  type CaseloadRunSource,
  type CaseloadSource,
} from '@/utils/supportStaff/caseload';
import { CaseloadMessage } from './CaseloadMessage';
import { AddTimeForm } from './AddTimeForm';
import { useRunControls, type RunControlField } from './useRunControls';

/** The three layouts on offer while Paul picks one. */
export type OverviewLayout = 'students' | 'work' | 'list';

const ICONS: Record<RunControlField, LucideIcon> = {
  reopen: RotateCcw,
  unlock: Unlock,
  pause: Pause,
  resume: Play,
  'add-time': TimerReset,
  end: Send,
  'paper-copy': Printer,
};

const LOW_TIME_MS = 5 * 60_000;

/** Lower comes first: whoever needs an adult soonest. */
const needRank = (r: CaseloadNowRow, now: number): number => {
  if (r.handRaised) return 0;
  if (r.waitingForStart) return 1;
  if (
    r.status === 'inProgress' &&
    r.deadline !== null &&
    r.deadline - now < LOW_TIME_MS
  )
    return 2;
  if (r.paused) return 3;
  if (r.status === 'inProgress') return 4;
  if (r.status === 'notStarted') return 5;
  return 6;
};

const rowKey = (r: CaseloadNowRow) =>
  `${r.studentSourcedId}|${r.kind}:${r.sessionId}`;

/** Status words for one student on one piece of work. */
const NowStatus: React.FC<{ row: CaseloadNowRow }> = ({ row }) => {
  const parts: React.ReactNode[] = [];
  if (row.handRaised)
    parts.push(
      <span
        key="hand"
        className="inline-flex items-center gap-1 font-semibold text-amber-700"
      >
        <Hand aria-hidden className="h-4 w-4" />
        Hand raised
      </span>
    );
  if (row.waitingForStart)
    parts.push(
      <span key="wait" className="font-semibold text-amber-700">
        Waiting for Start
      </span>
    );
  else if (row.status === 'notStarted')
    parts.push(
      <span key="ns" className="text-slate-500">
        Not started
      </span>
    );
  if (row.status === 'inProgress') {
    if (row.paused)
      parts.push(
        <span key="paused" className="font-semibold text-amber-700">
          Paused
        </span>
      );
    else if (row.deadline !== null)
      parts.push(<RosterTimeLeft key="time" deadline={row.deadline} />);
    parts.push(
      <span key="ans" className="tabular-nums text-slate-600">
        {row.answered !== null ? `${row.answered} answered` : 'Started'}
      </span>
    );
  }
  if (row.status === 'done')
    parts.push(
      <span key="done" className="font-semibold text-emerald-700">
        Submitted
      </span>
    );
  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
      style={{ '--widget-text-scale': 1.27 } as React.CSSProperties}
    >
      {parts}
    </div>
  );
};

/** One-tap run controls for one student's Quiz or Writing work. */
const NowControls: React.FC<{
  run: CaseloadRunSource;
  row: CaseloadNowRow;
  name: string;
  refresh: () => void;
}> = ({ run, row, name, refresh }) => {
  const kind = row.kind === 'quiz' || row.kind === 'writing' ? row.kind : null;
  const [confirming, setConfirming] = useState(false);
  const { busy, error, controls, addingTime, closeAddTime, addTime, start } =
    useRunControls(
      run,
      {
        teacherUid: row.teacherUid,
        rosterId: row.rosterId,
        kind: kind ?? 'quiz',
        sessionId: row.sessionId,
        studentSourcedId: row.studentSourcedId,
      },
      {
        kind: kind ?? 'quiz',
        status: row.status,
        ended: false,
        locked: row.locked,
        paused: row.paused,
        timed: row.timed,
      },
      refresh
    );
  if (!kind) return null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {row.waitingForStart && (
          <button
            type="button"
            disabled={busy}
            onClick={start}
            {...tourFieldAttr('caseload.now-action', 'caseload', 'start')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-brand-blue-primary px-3 text-sm font-semibold text-white disabled:opacity-50"
          >
            <Play aria-hidden className="h-4 w-4" />
            Start
          </button>
        )}
        {controls.map((c) => {
          const Icon = ICONS[c.field];
          const ask = c.field === 'end' && confirming;
          return (
            <button
              key={c.field}
              type="button"
              disabled={busy}
              onClick={() => {
                if (c.field === 'end' && !confirming) {
                  setConfirming(true);
                  return;
                }
                setConfirming(false);
                c.onClick();
              }}
              onBlur={() => c.field === 'end' && setConfirming(false)}
              {...tourFieldAttr('caseload.now-action', 'caseload', c.field)}
              aria-label={ask ? `Submit now for ${name}` : undefined}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold disabled:opacity-50 ${
                ask
                  ? 'border-brand-red-primary bg-brand-red-primary text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon aria-hidden className="h-4 w-4" />
              {ask ? 'Submit now' : c.label}
            </button>
          );
        })}
      </div>
      {addingTime && (
        <AddTimeForm busy={busy} onAdd={addTime} onCancel={closeAddTime} />
      )}
      {error && (
        <p role="alert" className="text-sm text-brand-red-primary">
          {error}
        </p>
      )}
    </div>
  );
};

interface OverviewProps {
  source: CaseloadSource;
  students: CaseloadRailStudent[];
  layout: OverviewLayout;
  now: number;
  onOpenStudent: (sourcedId: string) => void;
  onOpenWork: (sourcedId: string, compositeId: string) => void;
}

/** Every student's open work on one screen, with the run controls one tap away. */
export const CaseloadOverview: React.FC<OverviewProps> = ({
  source,
  students,
  layout,
  now,
  onOpenStudent,
  onOpenWork,
}) => {
  const { state, reload, refresh } = useCaseloadNow(source, true);
  const byId = useMemo(
    () => new Map(students.map((s) => [s.sourcedId, s])),
    [students]
  );
  const rows = useMemo(
    () =>
      state.status === 'ready'
        ? [...state.data.rows].sort(
            (a, b) =>
              needRank(a, state.data.at) - needRank(b, state.data.at) ||
              caseloadStudentName(byId.get(a.studentSourcedId)).localeCompare(
                caseloadStudentName(byId.get(b.studentSourcedId))
              )
          )
        : [],
    [state, byId]
  );

  if (state.status === 'loading')
    return (
      <div className="flex justify-center py-16">
        <Loader2
          className="h-6 w-6 animate-spin text-brand-blue-primary"
          aria-label="Loading"
        />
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

  const nameOf = (sid: string) => caseloadStudentName(byId.get(sid));
  const ctx: RowCtx = {
    run: source.run,
    refresh,
    now,
    at: state.data.at,
    nameOf,
    onOpenStudent,
    onOpenWork,
  };

  if (layout === 'students')
    return <ByStudent ctx={ctx} rows={rows} students={students} />;
  if (rows.length === 0)
    return (
      <CaseloadMessage
        title="No open work"
        body="Your students' open assignments show here."
      />
    );
  if (layout === 'work') return <ByWork ctx={ctx} rows={rows} />;
  return <OneList ctx={ctx} rows={rows} />;
};

interface RowCtx {
  run: CaseloadRunSource | undefined;
  refresh: () => void;
  /** The page's clock, for due dates. */
  now: number;
  /** When the rows arrived, for ranking by time left. */
  at: number;
  nameOf: (sid: string) => string;
  onOpenStudent: (sid: string) => void;
  onOpenWork: (sid: string, compositeId: string) => void;
}

/** "Quiz · Period 3 Math · Due Dec 2" under a work title. */
const workMeta = (row: CaseloadNowRow, now: number) =>
  [
    GRADEBOOK_KIND_META[row.kind].label,
    row.className,
    caseloadWorkWhen({ openAt: null, dueAt: row.dueAt }, now),
  ]
    .filter(Boolean)
    .join(' · ');

const WorkTitle: React.FC<{
  ctx: RowCtx;
  row: CaseloadNowRow;
  index: number;
  meta?: boolean;
}> = ({ ctx, row, index, meta = true }) => {
  const Icon = GRADEBOOK_KIND_META[row.kind].icon;
  return (
    <button
      type="button"
      onClick={() =>
        ctx.onOpenWork(row.studentSourcedId, caseloadCompositeId(row))
      }
      {...tourFieldAttr('caseload.now-work', 'caseload', `row-${index}`)}
      className="group flex min-w-0 items-start gap-2 rounded-md text-left focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
    >
      <Icon aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
      <span className="min-w-0">
        <span className="block break-words font-semibold text-slate-900 group-hover:underline">
          {row.title || GRADEBOOK_KIND_META[row.kind].label}
        </span>
        {meta && (
          <span className="block text-sm text-slate-500">
            {workMeta(row, ctx.now)}
          </span>
        )}
      </span>
    </button>
  );
};

const StudentName: React.FC<{
  ctx: RowCtx;
  sid: string;
  index: number;
  big?: boolean;
}> = ({ ctx, sid, index, big = false }) => (
  <button
    type="button"
    onClick={() => ctx.onOpenStudent(sid)}
    {...tourFieldAttr('caseload.now-student', 'caseload', `row-${index}`)}
    className={`inline-flex min-h-[32px] min-w-0 items-center gap-1 rounded-md text-left font-bold text-slate-900 hover:underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary ${
      big ? 'text-lg' : 'text-base'
    }`}
  >
    <span className="min-w-0 break-words">{ctx.nameOf(sid)}</span>
    <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-slate-400" />
  </button>
);

/** Option A: one block per student, each listing that student's open work. */
const ByStudent: React.FC<{
  ctx: RowCtx;
  rows: CaseloadNowRow[];
  students: CaseloadRailStudent[];
}> = ({ ctx, rows, students }) => {
  const groups = students
    .map((s) => ({
      s,
      rows: rows.filter((r) => r.studentSourcedId === s.sourcedId),
    }))
    .sort(
      (a, b) =>
        (a.rows.length
          ? Math.min(...a.rows.map((r) => needRank(r, ctx.at)))
          : 9) -
        (b.rows.length
          ? Math.min(...b.rows.map((r) => needRank(r, ctx.at)))
          : 9)
    );
  let n = 0;
  return (
    <div style={{ containerType: 'inline-size' }}>
      <div className="grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-slate-200 bg-slate-200 [@container(min-width:48rem)]:grid-cols-2 [@container(min-width:80rem)]:grid-cols-3">
        {groups.map(({ s, rows: mine }, i) => (
          <section
            key={s.sourcedId}
            className="flex flex-col gap-3 bg-white p-4"
          >
            <StudentName ctx={ctx} sid={s.sourcedId} index={i} big />
            {mine.length === 0 ? (
              <p className="text-sm text-slate-500">No open work</p>
            ) : (
              <ul className="flex flex-col divide-y divide-slate-100">
                {mine.map((row) => {
                  const index = n++;
                  return (
                    <li
                      key={rowKey(row)}
                      className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0"
                    >
                      <WorkTitle ctx={ctx} row={row} index={index} />
                      <NowStatus row={row} />
                      {ctx.run && (
                        <NowControls
                          run={ctx.run}
                          row={row}
                          name={ctx.nameOf(row.studentSourcedId)}
                          refresh={ctx.refresh}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  );
};

/** Option B: one section per assignment, with each student on it below. */
const ByWork: React.FC<{ ctx: RowCtx; rows: CaseloadNowRow[] }> = ({
  ctx,
  rows,
}) => {
  const groups: CaseloadNowRow[][] = [];
  const at = new Map<string, number>();
  for (const r of rows) {
    const k = `${r.teacherUid}|${r.kind}:${r.sessionId}`;
    const i = at.get(k);
    if (i === undefined) {
      at.set(k, groups.length);
      groups.push([r]);
    } else groups[i].push(r);
  }
  let n = 0;
  return (
    <div className="flex flex-col gap-6">
      {groups.map((group) => {
        const head = group[0];
        const Icon = GRADEBOOK_KIND_META[head.kind].icon;
        return (
          <section key={rowKey(head)} className="flex flex-col gap-2">
            <div className="flex items-start gap-2">
              <Icon
                aria-hidden
                className="mt-1 h-5 w-5 shrink-0 text-slate-500"
              />
              <div className="min-w-0">
                <h3 className="break-words text-base font-bold text-slate-900">
                  {head.title || GRADEBOOK_KIND_META[head.kind].label}
                </h3>
                <p className="text-sm text-slate-500">
                  {workMeta(head, ctx.now)}
                </p>
              </div>
            </div>
            <ul className="divide-y divide-slate-200 border-y border-slate-200 bg-white">
              {group.map((row) => {
                const index = n++;
                return (
                  <li
                    key={rowKey(row)}
                    className="flex flex-wrap items-center gap-x-6 gap-y-2 px-3 py-3"
                  >
                    <div className="min-w-0 flex-[1_1_12rem]">
                      <StudentName
                        ctx={ctx}
                        sid={row.studentSourcedId}
                        index={index}
                      />
                    </div>
                    <div className="min-w-0 flex-[1_1_10rem]">
                      <NowStatus row={row} />
                    </div>
                    {ctx.run && (
                      <NowControls
                        run={ctx.run}
                        row={row}
                        name={ctx.nameOf(row.studentSourcedId)}
                        refresh={ctx.refresh}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
};

/** Option C: one list, whoever needs an adult first. */
const OneList: React.FC<{ ctx: RowCtx; rows: CaseloadNowRow[] }> = ({
  ctx,
  rows,
}) => (
  <ul className="divide-y divide-slate-200 border-y border-slate-200 bg-white">
    {rows.map((row, index) => (
      <li
        key={rowKey(row)}
        className="flex flex-wrap items-center gap-x-6 gap-y-2 px-3 py-3"
      >
        <div className="flex min-w-0 flex-[1_1_14rem] flex-col">
          <StudentName ctx={ctx} sid={row.studentSourcedId} index={index} />
          <WorkTitle ctx={ctx} row={row} index={index} meta={false} />
        </div>
        <div className="min-w-0 flex-[1_1_10rem]">
          <NowStatus row={row} />
        </div>
        {ctx.run && (
          <NowControls
            run={ctx.run}
            row={row}
            name={ctx.nameOf(row.studentSourcedId)}
            refresh={ctx.refresh}
          />
        )}
      </li>
    ))}
  </ul>
);
