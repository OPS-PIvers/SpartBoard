import React, { useId, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { ClassRoster } from '@/types';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import { Modal } from '@/components/common/Modal';
import { TextField } from '@/components/common/TextField';
import { TextLinkButton } from '@/components/common/TextLinkButton';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import {
  classStudentRows,
  type ClassStudentRow,
} from '@/utils/studentTargetRef';
import {
  QUIZ_PASSWORD_MAX_LENGTH,
  newPasswordGroup,
  type AssignPasswordsValue,
  type PasswordGroup,
} from '@/utils/quizPasswords';
import {
  modificationClassGroups,
  type ModificationClassGroup,
} from './ModificationsView.helpers';
import { StepRowLabel, StepSubRows, StepToggleRow } from './QuizStepRows';
import {
  StudentGroupPickMenu,
  type StudentGroupPickAnchors,
} from './StudentGroupPickMenu';

const pickAnchors = (row: string): StudentGroupPickAnchors => ({
  button: tourFieldAttr('assign-password.students', 'assign', row),
  search: tourAttr('assign-password.search'),
  student: (r) => tourFieldAttr('assign-password.pick', 'assign', r),
  group: (r) => tourFieldAttr('assign-password.class-group', 'assign', r),
  clear: tourAttr('assign-password.students-clear'),
  done: tourAttr('assign-password.students-done'),
});

/** Where student passwords are edited: in the step, or in their own dialog. */
export type QuizPasswordLayout = 'rows' | 'dialog';

/** "Require a password": the class password and groups of students with their own one (flag `assignment-passwords`). */
export const QuizPasswordRows: React.FC<{
  value: AssignPasswordsValue;
  onChange: (next: AssignPasswordsValue) => void;
  /** The picked classes; their students can get their own password. */
  rosters: readonly ClassRoster[];
  layout?: QuizPasswordLayout;
}> = ({ value, onChange, rosters, layout = 'dialog' }) => {
  const classId = useId();
  const rosterList = [...rosters];
  const rosterIds = rosterList.map((r) => r.id);
  const rows = classStudentRows({
    rosters: rosterList,
    selectedRosterIds: rosterIds,
  });
  const classGroups = modificationClassGroups(rosterList, rosterIds, rows);
  const hasAny = value.everyone !== '' || value.groups.length > 0;
  const [open, setOpen] = useState(hasAny);
  const [dialogOpen, setDialogOpen] = useState(false);
  const on = open || hasAny;
  const setCount = value.groups.reduce(
    (n, g) => n + (g.password.trim() ? g.keys.length : 0),
    0
  );

  return (
    <>
      <StepToggleRow
        label="Require a password"
        checked={on}
        anchor={tourAttr('assign-password.toggle')}
        onChange={(next) => {
          setOpen(next);
          if (!next) onChange({ everyone: '', groups: [] });
        }}
      />
      {on && (
        <StepSubRows>
          <PasswordLine
            left={<StepRowLabel text="Class password" htmlFor={classId} />}
          >
            <TextField
              id={classId}
              value={value.everyone}
              onChange={(everyone) => onChange({ ...value, everyone })}
              maxLength={QUIZ_PASSWORD_MAX_LENGTH}
              placeholder="None"
              autoComplete="off"
              spellCheck={false}
              anchor={tourAttr('assign-password.class')}
              className="w-44"
            />
          </PasswordLine>
          {layout === 'rows' ? (
            <StudentPasswordList
              value={value}
              onChange={onChange}
              rows={rows}
              classGroups={classGroups}
            />
          ) : (
            <PasswordLine left={<StepRowLabel text="Student passwords" />}>
              <TextLinkButton
                onClick={() => setDialogOpen(true)}
                disabled={rows.length === 0}
                anchor={tourAttr('assign-password.add-student')}
                tone="brand"
                size="sm"
              >
                {setCount === 0
                  ? 'Add'
                  : setCount === 1
                    ? '1 student'
                    : `${setCount} students`}
              </TextLinkButton>
            </PasswordLine>
          )}
        </StepSubRows>
      )}
      {dialogOpen && (
        <Modal
          isOpen
          onClose={() => setDialogOpen(false)}
          title="Student passwords"
          maxWidth="max-w-lg"
          footer={
            <div className="flex justify-center">
              <Button
                type="button"
                onClick={() => setDialogOpen(false)}
                textCase="sentence"
                {...tourAttr('assign-password.dialog-done')}
              >
                Done
              </Button>
            </div>
          }
        >
          <div className="space-y-2">
            <StudentPasswordList
              value={value}
              onChange={onChange}
              rows={rows}
              classGroups={classGroups}
            />
          </div>
        </Modal>
      )}
    </>
  );
};

/** One line: a label or students button on the left, a password box and its remove button on the right. */
const PasswordLine: React.FC<{
  left: React.ReactNode;
  children: React.ReactNode;
  onRemove?: () => void;
  removeAnchor?: ReturnType<typeof tourFieldAttr>;
}> = ({ left, children, onRemove, removeAnchor }) => (
  <div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1">
    <span className="min-w-32 flex-1">{left}</span>
    <div className="ml-auto flex items-center gap-2">
      {children}
      {onRemove ? (
        <IconButton
          icon={<X className="h-4 w-4" aria-hidden />}
          label="Remove these students"
          size="sm"
          variant="danger-hover"
          {...removeAnchor}
          onClick={onRemove}
        />
      ) : (
        // Keeps boxes in line with rows that end with a remove button.
        <span className="w-7 shrink-0" aria-hidden />
      )}
    </div>
  </div>
);

const namesLabel =
  (rowByKey: Map<string, ClassStudentRow>) => (keys: string[]) => {
    const first = rowByKey.get(keys[0]);
    const name = first ? (first.listName ?? first.name) : '';
    return keys.length > 1 ? `${name} +${keys.length - 1}` : name;
  };

/** Each group of students and their shared password, plus Add. */
const StudentPasswordList: React.FC<{
  value: AssignPasswordsValue;
  onChange: (next: AssignPasswordsValue) => void;
  rows: ClassStudentRow[];
  classGroups: ModificationClassGroup[];
}> = ({ value, onChange, rows, classGroups }) => {
  const rowByKey = new Map(rows.map((r) => [r.key, r] as const));
  // A student picked here leaves any other group, so each has one password.
  const setGroup = (id: string, patch: Partial<PasswordGroup>) => {
    const picked = new Set(patch.keys ?? []);
    onChange({
      ...value,
      groups: value.groups.map((g) =>
        g.id === id
          ? { ...g, ...patch }
          : patch.keys
            ? { ...g, keys: g.keys.filter((k) => !picked.has(k)) }
            : g
      ),
    });
  };
  return (
    <>
      {value.groups.map((group, i) => {
        const row = `row-${i + 1}`;
        return (
          <PasswordLine
            key={group.id}
            left={
              <StudentGroupPickMenu
                rows={rows}
                classGroups={classGroups}
                picked={group.keys.filter((k) => rowByKey.has(k))}
                onChange={(keys) => setGroup(group.id, { keys })}
                anchors={pickAnchors(row)}
                showStanding={false}
                pickedLabel={namesLabel(rowByKey)}
                className="w-full max-w-60"
              />
            }
            onRemove={() =>
              onChange({
                ...value,
                groups: value.groups.filter((g) => g.id !== group.id),
              })
            }
            removeAnchor={tourFieldAttr(
              'assign-password.remove',
              'assign',
              row
            )}
          >
            <TextField
              aria-label={`Password for student group ${i + 1}`}
              value={group.password}
              onChange={(password) => setGroup(group.id, { password })}
              maxLength={QUIZ_PASSWORD_MAX_LENGTH}
              placeholder="Password"
              autoComplete="off"
              spellCheck={false}
              anchor={tourFieldAttr('assign-password.student', 'assign', row)}
              className="w-44"
            />
          </PasswordLine>
        );
      })}
      <TextLinkButton
        onClick={() =>
          onChange({ ...value, groups: [...value.groups, newPasswordGroup()] })
        }
        disabled={rows.length === 0}
        anchor={tourAttr('assign-password.add-group')}
        tone="brand"
        size="sm"
        icon={Plus}
        title="A student's own password replaces the class password."
      >
        Add a student password
      </TextLinkButton>
    </>
  );
};
