import { SectionLabel } from '@/components/common/SectionLabel';
import { Button } from '@/components/common/Button';
import React, { useMemo } from 'react';
import { CalendarClock, Pencil, Trash2 } from 'lucide-react';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { libraryMenuProps } from '../libraryMenuProps';
import { PANEL_GRID } from './assignedGrid';
import { Modal } from '@/components/common/Modal';
import type { HeldStudent } from '@/utils/assignedStatus';
import type { StudentName } from '@/hooks/useAssignmentPseudonyms';
import type { ClassRoster, PassHold } from '@/types';
import type { PassDocs } from '@/utils/heldStudentTime';
import { useMinuteClock } from '@/hooks/useMinuteClock';
import { useHeldEditor, type HeldEditor } from './useHeldEditor';
import {
  heldCountLabel,
  heldRows,
  useHeldPeople,
  useHeldStudentNames,
  type HeldRun,
} from './heldStudentsData';
import { Popover } from '@/components/common/Popover';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export interface HeldStudentEditTarget {
  teacherUid: string;
  assignmentId: string;
  hold: PassHold | null | undefined;
  dueAt?: number | null;
  docs?: PassDocs;
  noun?: string;
}

export const HeldStudentsList: React.FC<{
  students: readonly HeldStudent[];
  names: ReadonlyMap<string, StudentName> | null;
  fontSize?: string;
  rowColumns?: boolean;
  edit?: HeldStudentEditTarget | null;
  editor?: HeldEditor | null;
  onError?: (message: string) => void;
}> = ({
  students,
  names,
  fontSize = '14px',
  rowColumns = false,
  edit,
  editor,
  onError,
}) => {
  const own = useHeldEditor(students, editor ? null : edit, onError);
  const ed = editor ?? own;
  return (
    <>
      {!editor && own?.dialog}
      <ul className="divide-y divide-slate-200" style={{ fontSize }}>
        {heldRows(students, names).map((r) => {
          const menu = ed && (
            // no-tour-anchor: rows exist only for real scheduled students, so no tour can count on one
            <OverflowMenu
              items={[
                {
                  id: 'edit',
                  label: 'Edit time',
                  icon: Pencil,
                  disabled: ed.busy === r.uid,
                  onClick: () => ed.onEdit(r.uid, r.name),
                },
                {
                  id: 'remove',
                  label: 'Remove time',
                  icon: Trash2,
                  destructive: true,
                  disabled: ed.busy === r.uid,
                  onClick: () => ed.onRemove(r.uid, r.name),
                },
              ]}
              ariaLabel={`Actions for ${r.name}`}
              {...libraryMenuProps({ widgetType: '', archive: true })}
            />
          );
          const time = (
            <span
              className="inline-flex items-center text-slate-600 tabular-nums"
              style={{ gap: '0.35em' }}
            >
              <CalendarClock
                aria-hidden
                className="shrink-0"
                style={{ width: '1.05em', height: '1.05em' }}
              />
              {r.time}
            </span>
          );
          const name = (
            <span className="min-w-0 font-semibold text-slate-800 [overflow-wrap:anywhere]">
              {r.name}
            </span>
          );
          return rowColumns ? (
            <li
              key={r.uid}
              className={PANEL_GRID}
              style={{
                columnGap: 'var(--asg-gap)',
                rowGap: '0.15em',
                padding: '0.3em 0',
              }}
            >
              <span
                className="min-w-0"
                style={{ paddingLeft: 'min(14px, 3.2cqmin)' }}
              >
                {name}
              </span>
              <span
                className="col-span-2 min-w-0 [@container(max-width:600px)]:col-span-full [@container(max-width:600px)]:row-start-2"
                style={{ paddingLeft: 'min(14px, 3.2cqmin)' }}
              >
                {time}
              </span>
              <span className="flex justify-end [@container(max-width:600px)]:col-start-2 [@container(max-width:600px)]:row-start-1">
                <span
                  className="flex justify-center"
                  style={{ width: 'var(--asg-ic)' }}
                >
                  {menu}
                </span>
              </span>
            </li>
          ) : (
            <li
              key={r.uid}
              className="flex items-center justify-between"
              style={{ gap: '0.75em', padding: '0.45em 0' }}
            >
              <span className="flex min-w-0 flex-col" style={{ gap: '0.15em' }}>
                {name}
                {time}
              </span>
              {menu}
            </li>
          );
        })}
      </ul>
    </>
  );
};

const isLater = (s: HeldStudent, nowMs: number) =>
  s.from != null && s.from > nowMs;

const HeldGroups: React.FC<{
  students: readonly HeldStudent[];
  names: ReadonlyMap<string, StudentName> | null;
  nowMs: number;
  fontSize?: string;
  editor: HeldEditor | null;
}> = ({ students, nowMs, ...list }) => (
  <div className="flex flex-col gap-3">
    {[
      {
        heading: 'Let in',
        students: students.filter((s) => !isLater(s, nowMs)),
      },
      {
        heading: 'Scheduled for later',
        students: students.filter((s) => isLater(s, nowMs)),
      },
    ]
      .filter((g) => g.students.length > 0)
      .map((g) => (
        <div key={g.heading}>
          <SectionLabel as="p" size="xs" tracking="wide">
            {g.heading}
          </SectionLabel>
          <HeldStudentsList students={g.students} {...list} />
        </div>
      ))}
  </div>
);

export const HeldPopover: React.FC<{
  students: readonly HeldStudent[];
  names: ReadonlyMap<string, StudentName> | null;
  anchor?: TourAnchorAttrs;
  edit?: HeldStudentEditTarget | null;
  onError?: (message: string) => void;
}> = ({ students, names, anchor, edit, onError }) => {
  const nowMs = useMinuteClock();
  const label = heldCountLabel(students, nowMs);
  const editor = useHeldEditor(students, edit, onError);
  return (
    <>
      {editor?.dialog}
      <Popover
        triggerLabel={label}
        label={label}
        triggerClassName="touch-target-expand relative min-w-0 text-left"
        triggerAnchor={anchor}
        width={360}
        trigger={
          <span className="min-w-0 font-semibold text-brand-blue-primary underline decoration-current/40 underline-offset-2 hover:decoration-current">
            {label}
          </span>
        }
      >
        {(close) => (
          <HeldGroups
            students={students}
            names={names}
            nowMs={nowMs}
            fontSize="13px"
            editor={
              editor && {
                ...editor,
                onEdit: (uid, name) => {
                  close();
                  editor.onEdit(uid, name);
                },
                onRemove: (uid, name) => {
                  close();
                  editor.onRemove(uid, name);
                },
              }
            }
          />
        )}
      </Popover>
    </>
  );
};

export const AssignedHeldStudents: React.FC<{
  run: HeldRun;
  students: readonly HeldStudent[];
  anchor?: TourAnchorAttrs;
  edit?: HeldStudentEditTarget | null;
  onError?: (message: string) => void;
}> = ({ run, students, anchor, edit, onError }) => {
  const names = useHeldStudentNames(run, true);
  return (
    <HeldPopover
      students={students}
      names={names}
      anchor={anchor}
      edit={edit}
      onError={onError}
    />
  );
};

const HeldStudentsDialog: React.FC<{
  classLabel: string | null;
  students: readonly HeldStudent[];
  names: ReadonlyMap<string, StudentName> | null;
  accent?: string;
  edit?: HeldStudentEditTarget | null;
  onError?: (message: string) => void;
  onClose: () => void;
}> = ({ classLabel, students, names, accent, edit, onError, onClose }) => {
  const nowMs = useMinuteClock();
  const editor = useHeldEditor(students, edit, onError);
  return (
    <Modal
      accent={accent}
      isOpen
      onClose={onClose}
      title={classLabel ? `${classLabel} is closed` : 'Every class is closed'}
      zIndex="z-modal-deep"
      maxWidth="max-w-md"
      contentClassName="px-6 pb-4"
      footer={
        <div className="flex justify-center">
          {/* no-tour-anchor: OK only dismisses this notice */}
          <Button
            type="button"
            onClick={onClose}
            textCase="sentence"
            shape="xl"
          >
            OK
          </Button>
        </div>
      }
    >
      {editor?.dialog}
      {students.some((s) => isLater(s, nowMs)) && (
        <p className="mb-2 text-sm text-slate-700">
          Any student scheduled for later is saved.
        </p>
      )}
      <HeldGroups
        students={students}
        names={names}
        nowMs={nowMs}
        editor={editor}
      />
    </Modal>
  );
};

export const AssignedHeldDialog: React.FC<{
  run: HeldRun;
  classKey: string | null;
  classLabel: string | null;
  periodAccess: Readonly<Record<string, { rosterId?: string }>> | undefined;
  rosters: readonly ClassRoster[];
  students: readonly HeldStudent[];
  accent?: string;
  edit?: HeldStudentEditTarget | null;
  onError?: (message: string) => void;
  onClose: () => void;
}> = ({ run, classKey, periodAccess, rosters, students, ...rest }) => {
  const classRosters = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(periodAccess ?? {}).map(([k, r]) => [k, r.rosterId])
      ),
    [periodAccess]
  );
  const { people, names } = useHeldPeople(run, students, rosters, classRosters);
  const inClass =
    classKey == null
      ? students
      : people?.filter((p) => p.classKey == null || p.classKey === classKey);
  if (!inClass?.length) return null;
  return <HeldStudentsDialog names={names} students={inClass} {...rest} />;
};
