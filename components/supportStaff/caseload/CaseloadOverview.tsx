import React, { useMemo } from 'react';
import { Loader2, Pause } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { GRADEBOOK_KIND_META } from '@/components/gradebook/kindMeta';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { libraryMenuProps } from '@/components/common/library/libraryMenuProps';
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

/** Lower comes first: the work a student most likely needs an adult for. */
const needRank = (r: CaseloadNowRow): number => {
  if (r.handRaised) return 0;
  if (r.waitingForStart) return 1;
  if (r.paused) return 2;
  if (r.status === 'inProgress') return 3;
  if (r.status === 'notStarted') return 4;
  return 5;
};

type Tone = 'info' | 'success' | 'warn' | 'muted' | 'plain';

const statusOf = (r: CaseloadNowRow): { label: string; tone: Tone } => {
  if (r.handRaised) return { label: 'Hand raised', tone: 'info' };
  if (r.waitingForStart) return { label: 'Waiting for Start', tone: 'info' };
  if (r.status === 'inProgress' && r.paused)
    return { label: 'Paused', tone: 'warn' };
  if (r.status === 'inProgress') return { label: 'Working', tone: 'success' };
  if (r.status === 'done') return { label: 'Submitted', tone: 'plain' };
  return { label: 'Not started', tone: 'plain' };
};

const TONE: Record<Tone, string> = {
  info: 'font-semibold text-brand-blue-primary',
  success: 'font-semibold text-emerald-700',
  warn: 'font-semibold text-amber-700',
  plain: 'text-slate-700',
  muted: 'text-slate-400',
};

const CELL = 'px-3 py-3 align-middle';
const WIDE = 'hidden [@container(min-width:36rem)]:table-cell';

interface RowProps {
  name: string;
  row: CaseloadNowRow | undefined;
  index: number;
  run: CaseloadRunSource | undefined;
  refresh: () => void;
  onOpenStudent: () => void;
  onOpenWork: (compositeId: string) => void;
}

const StatusCell: React.FC<{ row: CaseloadNowRow | undefined }> = ({ row }) => {
  if (!row) return <span className={TONE.muted}>Nothing open</span>;
  const s = statusOf(row);
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap ${TONE[s.tone]}`}
    >
      {s.tone === 'warn' && (
        <Pause aria-hidden="true" strokeWidth={2.5} className="h-3.5 w-3.5" />
      )}
      {s.label}
    </span>
  );
};

/** One student: name, what they're on, where they are, and time left. */
const Row: React.FC<
  RowProps & {
    menu: LibraryMenuAction[];
    busy?: boolean;
    below?: React.ReactNode;
  }
> = ({
  name,
  row,
  index,
  menu,
  busy = false,
  below,
  onOpenStudent,
  onOpenWork,
}) => {
  const work = row ? row.title || GRADEBOOK_KIND_META[row.kind].label : '';
  const open = () =>
    row ? onOpenWork(caseloadCompositeId(row)) : onOpenStudent();
  const deadline =
    row && row.status === 'inProgress' && !row.paused ? row.deadline : null;
  return (
    <>
      <tr
        onClick={open}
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
            {...tourFieldAttr(
              'caseload.now-row',
              'caseload',
              `row-${index + 1}`
            )}
            className="text-left font-bold text-slate-800 [overflow-wrap:anywhere] group-hover:text-brand-blue-primary"
          >
            {name}
          </button>
          <span className="block text-slate-500 [@container(min-width:36rem)]:hidden">
            {work}
          </span>
        </td>
        <td className={`${CELL} ${WIDE} text-slate-700`}>{work}</td>
        <td className={CELL}>
          <StatusCell row={row} />
        </td>
        <td className={`${CELL} ${WIDE}`}>
          {deadline !== null && (
            <span
              className="inline-flex"
              style={{ '--widget-text-scale': 1.3 } as React.CSSProperties}
            >
              <RosterTimeLeft deadline={deadline} />
            </span>
          )}
        </td>
        <td
          className={`${CELL} w-0 text-right`}
          onClick={(e) => e.stopPropagation()}
        >
          {menu.length > 0 && (
            <OverflowMenu
              items={menu}
              ariaLabel={`More for ${name}`}
              {...libraryMenuProps({
                rowKey: `row-${index + 1}`,
                widgetType: 'caseload',
                archive: true,
              })}
            />
          )}
        </td>
      </tr>
      {below && (
        <tr>
          <td colSpan={5} className="px-3 pb-3">
            {below}
          </td>
        </tr>
      )}
    </>
  );
};

const openStudentItem = (p: RowProps): LibraryMenuAction => ({
  id: 'open-student',
  label: 'Open student',
  onClick: p.onOpenStudent,
});

const RunRow: React.FC<
  RowProps & {
    row: CaseloadNowRow;
    run: CaseloadRunSource;
    kind: 'quiz' | 'writing';
  }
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
      p.refresh
    );
  const menu: LibraryMenuAction[] = [
    ...(row.waitingForStart
      ? [{ id: 'start', label: 'Start', onClick: start }]
      : []),
    ...controls.map((c): LibraryMenuAction => ({
      id: c.field,
      label: c.label,
      onClick: c.onClick,
      ...(c.field === 'end' ? { confirmLabel: 'Submit now' } : {}),
    })),
    openStudentItem(p),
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
  return <Row {...p} menu={menu} busy={busy} below={below} />;
};

const StudentRow: React.FC<RowProps> = (p) =>
  p.run && p.row && (p.row.kind === 'quiz' || p.row.kind === 'writing') ? (
    <RunRow {...p} row={p.row} run={p.run} kind={p.row.kind} />
  ) : (
    <Row {...p} menu={[openStudentItem(p)]} />
  );

const HEAD = 'px-3 pb-2 text-left text-xs font-semibold text-slate-500';

/** Every student in one table, at a glance. */
export const CaseloadOverview: React.FC<{
  source: CaseloadSource;
  students: CaseloadRailStudent[];
  onOpenStudent: (sourcedId: string) => void;
  onOpenWork: (sourcedId: string, compositeId: string) => void;
}> = ({ source, students, onOpenStudent, onOpenWork }) => {
  const { state, reload, refresh } = useCaseloadNow(source, true);
  const list = useMemo(() => {
    if (state.status !== 'ready') return [];
    const { rows } = state.data;
    return students
      .map((s) => ({
        s,
        name: caseloadStudentName(s),
        row: rows
          .filter((r) => r.studentSourcedId === s.sourcedId)
          .sort((a, b) => needRank(a) - needRank(b))[0],
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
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

  return (
    <div style={{ containerType: 'inline-size' }}>
      <table className="w-full border-collapse text-[15px]">
        <thead>
          <tr>
            <th className={HEAD}>Student</th>
            <th className={`${HEAD} ${WIDE}`}>Assignment</th>
            <th className={HEAD}>Status</th>
            <th className={`${HEAD} ${WIDE}`}>Time left</th>
            <th className={HEAD}>
              <span className="sr-only">More</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {list.map(({ s, name, row }, i) => (
            <StudentRow
              key={s.sourcedId}
              name={name}
              row={row}
              index={i}
              run={source.run}
              refresh={refresh}
              onOpenStudent={() => onOpenStudent(s.sourcedId)}
              onOpenWork={(id) => onOpenWork(s.sourcedId, id)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
};
