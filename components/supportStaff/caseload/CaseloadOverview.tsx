import React, { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { GRADEBOOK_KIND_META } from '@/components/gradebook/kindMeta';
import { AssignedClassRow } from '@/components/common/library/assigned/AssignedClassRow';
import type { AccessBadge } from '@/components/common/library/assigned/assignedWording';
import type { LibraryMenuAction } from '@/components/common/library/types';
import { RosterTimeLeft } from '@/components/widgets/QuizWidget/components/monitor/RosterParts';
import { useCaseloadNow } from '@/hooks/supportStaff/useCaseload';
import { caseloadCompositeId } from '@/utils/supportStaff/caseloadLanding';
import {
  caseloadStudentName,
  type CaseloadNowRow,
  type CaseloadRailStudent,
  type CaseloadRunSource,
  type CaseloadSource,
} from '@/utils/supportStaff/caseload';
import { CaseloadMessage } from './CaseloadMessage';
import { AddTimeForm } from './AddTimeForm';
import { useRunControls } from './useRunControls';

const LOW_TIME_MS = 5 * 60_000;

/** Lower comes first: whoever needs an adult soonest. */
const needRank = (r: CaseloadNowRow, at: number): number => {
  if (r.handRaised) return 0;
  if (r.waitingForStart) return 1;
  if (
    r.status === 'inProgress' &&
    r.deadline !== null &&
    r.deadline - at < LOW_TIME_MS
  )
    return 2;
  if (r.paused) return 3;
  if (r.status === 'inProgress') return 4;
  if (r.status === 'notStarted') return 5;
  return 6;
};

const badgeOf = (r: CaseloadNowRow): AccessBadge => {
  if (r.handRaised) return { label: 'Hand raised', tone: 'info', dot: true };
  if (r.waitingForStart) return { label: 'Waiting for Start', tone: 'info' };
  if (r.status === 'inProgress' && r.paused)
    return { label: 'Paused', tone: 'warn' };
  if (r.status === 'inProgress')
    return { label: 'Working', tone: 'success', dot: true };
  if (r.status === 'done') return { label: 'Submitted', tone: 'neutral' };
  return { label: 'Not started', tone: 'scheduled' };
};

const answered = (r: CaseloadNowRow): string =>
  r.status === 'inProgress' && r.answered !== null
    ? `${r.answered} answered`
    : '';

interface RowCtx {
  run: CaseloadRunSource | undefined;
  refresh: () => void;
  onOpenStudent: (sid: string) => void;
  onOpenWork: (sid: string, compositeId: string) => void;
}

interface WorkRowProps {
  ctx: RowCtx;
  /** The student's name, or the assignment on a row opened from "more open". */
  title: string;
  row: CaseloadNowRow;
  tourIndex: number;
  /** The "2 more open" count after the status sentence. */
  extra?: React.ReactNode;
  /** The title already names the assignment. */
  titleIsWork?: boolean;
}

const openWork = (p: WorkRowProps) => () =>
  p.ctx.onOpenWork(p.row.studentSourcedId, caseloadCompositeId(p.row));

const detailFor = (p: WorkRowProps): string =>
  [
    p.titleIsWork ? '' : p.row.title || GRADEBOOK_KIND_META[p.row.kind].label,
    answered(p.row),
  ]
    .filter(Boolean)
    .join(' · ');

const metaFor = (p: WorkRowProps): React.ReactNode => {
  const deadline =
    p.row.status === 'inProgress' && !p.row.paused ? p.row.deadline : null;
  if (deadline === null && !p.extra) return null;
  return (
    <span
      className="inline-flex items-center"
      style={
        { gap: '0.6em', '--widget-text-scale': 1.15 } as React.CSSProperties
      }
    >
      {deadline !== null && <RosterTimeLeft deadline={deadline} />}
      {p.extra}
    </span>
  );
};

const openStudentItem = (p: WorkRowProps): LibraryMenuAction => ({
  id: 'open-student',
  label: 'Open student',
  onClick: () => p.ctx.onOpenStudent(p.row.studentSourcedId),
});

/** Every row sits in a box, so each one keeps its hairline. */
const ROW = 'border-b border-slate-200/60 last:border-b-0';

const PlainWorkRow: React.FC<WorkRowProps> = (p) => (
  <AssignedClassRow
    title={p.title}
    badge={badgeOf(p.row)}
    detail={detailFor(p)}
    main={{ label: 'Open', onClick: openWork(p) }}
    menuActions={p.titleIsWork ? [] : [openStudentItem(p)]}
    meta={metaFor(p)}
    tourIndex={p.tourIndex}
    tourWidgetType="caseload"
  />
);

const RunWorkRow: React.FC<
  WorkRowProps & { run: CaseloadRunSource; kind: 'quiz' | 'writing' }
> = (p) => {
  const { row } = p;
  const { busy, error, controls, addingTime, closeAddTime, addTime, start } =
    useRunControls(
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
      p.ctx.refresh
    );
  const resume = controls.find((c) => c.field === 'resume');
  // One button by state: Start, Resume, else Open.
  const main = row.waitingForStart
    ? { label: 'Start', onClick: start }
    : resume
      ? { label: resume.label, onClick: resume.onClick }
      : null;
  const menu: LibraryMenuAction[] = [
    ...(main ? [{ id: 'open', label: 'Open', onClick: openWork(p) }] : []),
    ...controls
      .filter((c) => !(main && c === resume))
      .map((c): LibraryMenuAction => ({
        id: c.field,
        label: c.label,
        onClick: c.onClick,
        ...(c.field === 'end' ? { confirmLabel: 'Submit now' } : {}),
      })),
    ...(p.titleIsWork ? [] : [openStudentItem(p)]),
  ];
  return (
    <div className={ROW}>
      <AssignedClassRow
        title={p.title}
        badge={badgeOf(row)}
        detail={detailFor(p)}
        main={main ?? { label: 'Open', onClick: openWork(p) }}
        menuActions={menu}
        busy={busy}
        meta={metaFor(p)}
        tourIndex={p.tourIndex}
        tourWidgetType="caseload"
      />
      {(addingTime || error) && (
        <div className="flex flex-col gap-2 px-1 pb-3">
          {addingTime && (
            <AddTimeForm busy={busy} onAdd={addTime} onCancel={closeAddTime} />
          )}
          {error && (
            <p role="alert" className="text-sm text-brand-red-primary">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

const WorkRow: React.FC<WorkRowProps> = (p) =>
  p.ctx.run && (p.row.kind === 'quiz' || p.row.kind === 'writing') ? (
    <RunWorkRow {...p} run={p.ctx.run} kind={p.row.kind} />
  ) : (
    <PlainWorkRow {...p} />
  );

/** One student's most urgent open work, with the rest behind a count. */
const StudentRow: React.FC<{
  ctx: RowCtx;
  name: string;
  rows: CaseloadNowRow[];
  tourIndex: number;
}> = ({ ctx, name, rows, tourIndex }) => {
  const [open, setOpen] = useState(false);
  const [first, ...more] = rows;
  return (
    <div className={ROW}>
      <WorkRow
        ctx={ctx}
        title={name}
        row={first}
        tourIndex={tourIndex}
        extra={
          more.length > 0 && (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              {...tourFieldAttr(
                'caseload.now-more',
                'caseload',
                `row-${tourIndex + 1}`
              )}
              className="relative z-[1] font-semibold text-brand-blue-primary hover:underline"
            >
              {more.length} more open
            </button>
          )
        }
      />
      {open &&
        more.map((m) => (
          <div
            key={`${m.kind}:${m.sessionId}`}
            className="border-t border-slate-200/60 pl-6"
          >
            <WorkRow
              ctx={ctx}
              title={m.title || GRADEBOOK_KIND_META[m.kind].label}
              row={m}
              tourIndex={tourIndex}
              titleIsWork
            />
          </div>
        ))}
    </div>
  );
};

/** Every student on one list, whoever needs an adult first. */
export const CaseloadOverview: React.FC<{
  source: CaseloadSource;
  students: CaseloadRailStudent[];
  onOpenStudent: (sourcedId: string) => void;
  onOpenWork: (sourcedId: string, compositeId: string) => void;
}> = ({ source, students, onOpenStudent, onOpenWork }) => {
  const { state, reload, refresh } = useCaseloadNow(source, true);
  const groups = useMemo(() => {
    if (state.status !== 'ready') return [];
    const { rows, at } = state.data;
    const rank = (list: CaseloadNowRow[]) =>
      list[0] ? needRank(list[0], at) : 9;
    return students
      .map((s) => ({
        s,
        name: caseloadStudentName(s),
        rows: rows
          .filter((r) => r.studentSourcedId === s.sourcedId)
          .sort((a, b) => needRank(a, at) - needRank(b, at)),
      }))
      .sort(
        (a, b) => rank(a.rows) - rank(b.rows) || a.name.localeCompare(b.name)
      );
  }, [state, students]);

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

  const ctx: RowCtx = { run: source.run, refresh, onOpenStudent, onOpenWork };
  return (
    <div
      className="border-t border-slate-200/60"
      style={{ containerType: 'inline-size' }}
    >
      {groups.map(({ s, name, rows }, i) =>
        rows.length > 0 ? (
          <StudentRow
            key={s.sourcedId}
            ctx={ctx}
            name={name}
            rows={rows}
            tourIndex={i}
          />
        ) : (
          <div key={s.sourcedId} className={ROW}>
            <AssignedClassRow
              title={name}
              badge={{ label: 'Nothing open', tone: 'neutral' }}
              detail=""
              main={{
                label: 'Open',
                onClick: () => onOpenStudent(s.sourcedId),
              }}
              menuActions={[]}
              tourIndex={i}
              tourWidgetType="caseload"
            />
          </div>
        )
      )}
    </div>
  );
};
