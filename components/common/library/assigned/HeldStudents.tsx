import { SectionLabel } from '@/components/common/SectionLabel';
import { Button } from '@/components/common/Button';
import React from 'react';
import { CalendarClock, Pencil, Trash2 } from 'lucide-react';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { libraryMenuProps } from '../libraryMenuProps';
import { PANEL_GRID } from './assignedGrid';
import { Modal } from '@/components/common/Modal';
import type { HeldStudent } from '@/utils/assignedStatus';
import type { StudentName } from '@/hooks/useAssignmentPseudonyms';
import type { PassHold } from '@/types';
import type { PassDocs } from '@/utils/heldStudentTime';
import { useHeldEditor, type HeldEditor } from './useHeldEditor';
import {
  heldCountLabel,
  heldRows,
  useHeldStudentNames,
  type HeldRun,
} from './heldStudentsData';
import { BadgePopover } from '@/components/common/BadgePopover';
import { Z_INDEX } from '@/config/zIndex';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

/** Where an edit or removal of a held student's time is written. */
export interface HeldStudentEditTarget {
  teacherUid: string;
  assignmentId: string;
  hold: PassHold | null | undefined;
  dueAt?: number | null;
  /** The run's docs when it is not a quiz. */
  docs?: PassDocs;
  /** What the run is called in the Remove confirm; defaults to quiz. */
  noun?: string;
}

/** Hairline rows of held students and their times, each with a ⋯ menu to edit or remove the time when `edit` is given. */
export const HeldStudentsList: React.FC<{
  students: readonly HeldStudent[];
  names: ReadonlyMap<string, StudentName> | null;
  /** Font size; the Assigned row passes a container-scaled one. */
  fontSize?: string;
  /** Lines the time up under the row's status column. */
  rowColumns?: boolean;
  edit?: HeldStudentEditTarget | null;
  /** Edit and Remove owned by a host, so the edit dialog outlives a popover. */
  editor?: HeldEditor | null;
  /** Reports a failed write, as the caller shows errors. */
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

/** The count on an Assigned row that opens a quick view of who is scheduled and when. */
export const HeldPopover: React.FC<{
  students: readonly HeldStudent[];
  names: ReadonlyMap<string, StudentName> | null;
  anchor?: TourAnchorAttrs;
  /** Gives each row Edit and Remove, where the row has no class list to hold them. */
  edit?: HeldStudentEditTarget | null;
  onError?: (message: string) => void;
}> = ({ students, names, anchor, edit, onError }) => {
  const label = heldCountLabel(students.length);
  const editor = useHeldEditor(students, edit, onError);
  return (
    <>
      {editor?.dialog}
      <BadgePopover
        triggerLabel={label}
        dialogLabel="Scheduled for later"
        triggerClassName="touch-target-expand relative min-w-0 text-left"
        triggerAttrs={anchor}
        panelZIndex={Z_INDEX.popover}
        panelWidth={360}
        panel={(close) => (
          <div>
            <SectionLabel as="p" size="xs" tracking="wide">
              Scheduled for later
            </SectionLabel>
            <HeldStudentsList
              students={students}
              names={names}
              fontSize="13px"
              // The quick view closes so the edit dialog and the confirm sit on top.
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
          </div>
        )}
      >
        <span className="min-w-0 font-semibold text-brand-blue-primary underline decoration-current/40 underline-offset-2 hover:decoration-current">
          {label}
        </span>
      </BadgePopover>
    </>
  );
};

/** The Assigned row's scheduled-for-later count, resolving names itself. */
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

/** Shown after a Close leaves students scheduled for later: who they are and when. */
export const HeldStudentsDialog: React.FC<{
  /** "Period 3", or null when every class closed at once. */
  classLabel: string | null;
  students: readonly HeldStudent[];
  names: ReadonlyMap<string, StudentName> | null;
  accent?: string;
  edit?: HeldStudentEditTarget | null;
  onError?: (message: string) => void;
  onClose: () => void;
}> = ({ classLabel, students, names, accent, edit, onError, onClose }) => (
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
        <Button type="button" onClick={onClose} textCase="sentence" shape="xl">
          OK
        </Button>
      </div>
    }
  >
    <p className="text-sm text-slate-700">
      Any student scheduled for later is saved.
    </p>
    <div className="mt-2">
      <HeldStudentsList
        students={students}
        names={names}
        edit={edit}
        onError={onError}
      />
    </div>
  </Modal>
);

/** The Close notice outside the monitor, resolving names itself. */
export const AssignedHeldDialog: React.FC<{
  run: HeldRun;
  classLabel: string | null;
  students: readonly HeldStudent[];
  accent?: string;
  edit?: HeldStudentEditTarget | null;
  onError?: (message: string) => void;
  onClose: () => void;
}> = ({ run, ...rest }) => {
  const names = useHeldStudentNames(run, true);
  return <HeldStudentsDialog names={names} {...rest} />;
};
