import React, { useId, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { ClassRoster } from '@/types';
import { AnchoredPanel } from '@/components/common/Popover';
import { IconButton } from '@/components/common/IconButton';
import { SearchField } from '@/components/common/SearchField';
import { TextLinkButton } from '@/components/common/TextLinkButton';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { studentTargetRefKey } from '@/utils/studentTargetRef';
import { compareNameText, lastFirst } from '@/utils/studentName';
import {
  QUIZ_PASSWORD_MAX_LENGTH,
  type AssignPasswordsValue,
} from '@/utils/quizPasswords';
import { StepRowLabel, StepSubRows, StepToggleRow } from './QuizStepRows';
import { isTargetableRow, rosterStudentRows } from './useRosterStudentRows';
import { usePickMenu } from './usePickMenu';

const FIELD =
  'h-8 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-800 focus:border-brand-blue-primary focus:outline-hidden';

interface PasswordStudent {
  key: string;
  name: string;
}

/** Every signed-in student in the picked classes, Last, First, once each. */
function passwordStudents(rosters: readonly ClassRoster[]): PasswordStudent[] {
  const out = new Map<string, PasswordStudent>();
  for (const roster of rosters) {
    const byId = new Map(roster.students.map((s) => [s.id, s]));
    for (const row of rosterStudentRows(roster, '').filter(isTargetableRow)) {
      const key = studentTargetRefKey(row.ref);
      const s = byId.get(row.studentId);
      if (!out.has(key))
        out.set(key, {
          key,
          name: s ? lastFirst(s) || row.name : row.name,
        });
    }
  }
  return [...out.values()].sort((a, b) => compareNameText(a.name, b.name));
}

/** "Require a password": the class password and any student's own one (flag `assignment-passwords`). */
export const QuizPasswordRows: React.FC<{
  value: AssignPasswordsValue;
  onChange: (next: AssignPasswordsValue) => void;
  /** The picked classes; their students can get their own password. */
  rosters: readonly ClassRoster[];
}> = ({ value, onChange, rosters }) => {
  const classId = useId();
  const students = passwordStudents(rosters);
  const nameOf = new Map(students.map((s) => [s.key, s.name]));
  const added = Object.keys(value.students);
  const hasAny = value.everyone !== '' || added.length > 0;
  const [open, setOpen] = useState(hasAny);
  const on = open || hasAny;

  return (
    <>
      <StepToggleRow
        label="Require a password"
        anchor={tourAttr('assign-password.toggle')}
        checked={on}
        onChange={(next) => {
          setOpen(next);
          if (!next) onChange({ everyone: '', students: {} });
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
                className={`${FIELD} w-44`}
              />
              {/* Keeps the box in line with the student boxes, which end with a remove button. */}
              <span className="w-7 shrink-0" aria-hidden />
            </div>
          </div>
          {added
            .map((key) => ({ key, name: nameOf.get(key) ?? 'Student' }))
            .sort((a, b) => compareNameText(a.name, b.name))
            .map(({ key, name }, i) => (
              <div
                key={key}
                className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1"
              >
                <span className="min-w-32 flex-1 text-sm text-slate-700 wrap-break-word">
                  {name}
                </span>
                <div className="ml-auto flex items-center gap-2">
                  <input
                    type="text"
                    aria-label={`Password for ${name}`}
                    value={value.students[key] ?? ''}
                    onChange={(e) =>
                      onChange({
                        ...value,
                        students: { ...value.students, [key]: e.target.value },
                      })
                    }
                    maxLength={QUIZ_PASSWORD_MAX_LENGTH}
                    autoComplete="off"
                    spellCheck={false}
                    {...tourFieldAttr(
                      'assign-password.student',
                      'assign',
                      `row-${i + 1}`
                    )}
                    className={`${FIELD} w-44`}
                  />
                  <IconButton
                    icon={<X className="h-4 w-4" aria-hidden />}
                    label={`Remove ${name}`}
                    size="sm"
                    variant="danger-hover"
                    {...tourFieldAttr(
                      'assign-password.remove',
                      'assign',
                      `row-${i + 1}`
                    )}
                    onClick={() => {
                      const next = { ...value.students };
                      delete next[key];
                      onChange({ ...value, students: next });
                    }}
                  />
                </div>
              </div>
            ))}
          <AddStudentButton
            students={students.filter((s) => !(s.key in value.students))}
            onAdd={(key) =>
              onChange({
                ...value,
                students: { ...value.students, [key]: '' },
              })
            }
          />
          {added.length > 0 && (
            <p className="text-xxs text-slate-500">
              A student&apos;s own password replaces the class password.
            </p>
          )}
        </StepSubRows>
      )}
    </>
  );
};

const AddStudentButton: React.FC<{
  students: PasswordStudent[];
  onAdd: (key: string) => void;
}> = ({ students, onAdd }) => {
  const { open, setOpen, rootRef, onKeyDown } = usePickMenu();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const shown = query
    ? students.filter((s) => s.name.toLowerCase().includes(query))
    : students;
  return (
    <div ref={rootRef} className="relative" onKeyDown={onKeyDown}>
      <TextLinkButton
        ref={triggerRef}
        onClick={() => setOpen(!open)}
        disabled={students.length === 0}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        anchor={tourAttr('assign-password.add-student')}
        tone="brand"
        size="sm"
        icon={Plus}
      >
        Add a student password
      </TextLinkButton>
      {open && (
        <AnchoredPanel
          id={menuId}
          label="Students"
          anchorRef={triggerRef}
          onClose={() => setOpen(false)}
          width={288}
          padding="sm"
        >
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder="Search students"
            anchor={tourAttr('assign-password.search')}
            size="sm"
            className="m-1"
          />
          <div className="max-h-64 overflow-y-auto pb-1">
            {shown.map((s, i) => (
              <button
                key={s.key}
                type="button"
                {...tourFieldAttr(
                  'assign-password.pick',
                  'assign',
                  `row-${i + 1}`
                )}
                onClick={() => {
                  onAdd(s.key);
                  setSearch('');
                  setOpen(false);
                }}
                className="block w-full rounded-md px-2 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-100"
              >
                {s.name}
              </button>
            ))}
            {shown.length === 0 && (
              <p className="px-2 py-1.5 text-sm text-slate-500">
                No students found
              </p>
            )}
          </div>
        </AnchoredPanel>
      )}
    </div>
  );
};
