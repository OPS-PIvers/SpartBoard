import React, { useId, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { ClassRoster } from '@/types';
import { IconButton } from '@/components/common/IconButton';
import { StudentNameList } from '@/components/common/StudentNameList';
import { TextLinkButton } from '@/components/common/TextLinkButton';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { classStudentRows } from '@/utils/studentTargetRef';
import {
  QUIZ_PASSWORD_MAX_LENGTH,
  newPasswordGroup,
  type AssignPasswordsValue,
  type PasswordGroup,
} from '@/utils/quizPasswords';
import { modificationClassGroups } from './ModificationsView.helpers';
import { StepRowLabel, StepSubRows, StepToggleRow } from './QuizStepRows';
import {
  StudentGroupPickMenu,
  type StudentGroupPickAnchors,
} from './StudentGroupPickMenu';

const FIELD =
  'h-8 w-44 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-800 focus:border-brand-blue-primary focus:outline-hidden';

const pickAnchors = (row: string): StudentGroupPickAnchors => ({
  button: tourFieldAttr('assign-password.students', 'assign', row),
  search: tourAttr('assign-password.search'),
  student: (r) => tourFieldAttr('assign-password.pick', 'assign', r),
  group: (r) => tourFieldAttr('assign-password.class-group', 'assign', r),
  clear: tourAttr('assign-password.students-clear'),
  done: tourAttr('assign-password.students-done'),
});

/** "Require a password": the class password and groups of students with their own one (flag `assignment-passwords`). */
export const QuizPasswordRows: React.FC<{
  value: AssignPasswordsValue;
  onChange: (next: AssignPasswordsValue) => void;
  /** The picked classes; their students can get their own password. */
  rosters: readonly ClassRoster[];
}> = ({ value, onChange, rosters }) => {
  const classId = useId();
  const rosterList = [...rosters];
  const rosterIds = rosterList.map((r) => r.id);
  const rows = classStudentRows({
    rosters: rosterList,
    selectedRosterIds: rosterIds,
  });
  const rowByKey = new Map(rows.map((r) => [r.key, r] as const));
  const classGroups = modificationClassGroups(rosterList, rosterIds, rows);
  const hasAny = value.everyone !== '' || value.groups.length > 0;
  const [open, setOpen] = useState(hasAny);
  const on = open || hasAny;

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
          <div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="min-w-32 flex-1">
              <StepRowLabel text="Class password" htmlFor={classId} />
            </span>
            <div className="ml-auto flex items-center gap-2">
              <input
                id={classId}
                type="text"
                value={value.everyone}
                onChange={(e) =>
                  onChange({ ...value, everyone: e.target.value })
                }
                maxLength={QUIZ_PASSWORD_MAX_LENGTH}
                placeholder="None"
                autoComplete="off"
                spellCheck={false}
                {...tourAttr('assign-password.class')}
                className={FIELD}
              />
              {/* Keeps the box in line with the student boxes, which end with a remove button. */}
              <span className="w-7 shrink-0" aria-hidden />
            </div>
          </div>
          {value.groups.map((group, i) => {
            const row = `row-${i + 1}`;
            const names = group.keys
              .map((k) => {
                const r = rowByKey.get(k);
                return r ? (r.listName ?? r.name) : undefined;
              })
              .filter((n): n is string => !!n);
            return (
              <div key={group.id} className="space-y-1">
                <div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1">
                  <StudentGroupPickMenu
                    rows={rows}
                    classGroups={classGroups}
                    picked={group.keys.filter((k) => rowByKey.has(k))}
                    onChange={(keys) => setGroup(group.id, { keys })}
                    anchors={pickAnchors(row)}
                    showStanding={false}
                  />
                  <div className="ml-auto flex items-center gap-2">
                    <input
                      type="text"
                      aria-label={`Password for student group ${i + 1}`}
                      value={group.password}
                      onChange={(e) =>
                        setGroup(group.id, { password: e.target.value })
                      }
                      maxLength={QUIZ_PASSWORD_MAX_LENGTH}
                      placeholder="Password"
                      autoComplete="off"
                      spellCheck={false}
                      {...tourFieldAttr(
                        'assign-password.student',
                        'assign',
                        row
                      )}
                      className={FIELD}
                    />
                    <IconButton
                      icon={<X className="h-4 w-4" aria-hidden />}
                      label="Remove these students"
                      size="sm"
                      variant="danger-hover"
                      {...tourFieldAttr(
                        'assign-password.remove',
                        'assign',
                        row
                      )}
                      onClick={() =>
                        onChange({
                          ...value,
                          groups: value.groups.filter((g) => g.id !== group.id),
                        })
                      }
                    />
                  </div>
                </div>
                {names.length > 0 && (
                  <StudentNameList names={names} className="text-xs" />
                )}
              </div>
            );
          })}
          <TextLinkButton
            onClick={() =>
              onChange({
                ...value,
                groups: [...value.groups, newPasswordGroup()],
              })
            }
            disabled={rows.length === 0}
            anchor={tourAttr('assign-password.add-student')}
            tone="brand"
            size="sm"
            icon={Plus}
          >
            Add a student password
          </TextLinkButton>
          {value.groups.length > 0 && (
            <p className="text-xxs text-slate-500">
              A student&apos;s own password replaces the class password.
            </p>
          )}
        </StepSubRows>
      )}
    </>
  );
};
