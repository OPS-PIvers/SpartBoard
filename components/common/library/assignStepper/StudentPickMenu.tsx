import { Button } from '@/components/common/Button';
import React, { useId, useRef, useState, type RefObject } from 'react';
import { AnchoredPanel } from '@/components/common/Popover';
import { Checkbox } from '@/components/common/Checkbox';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { ChevronDown, User, Users } from 'lucide-react';
import type { ClassRoster, StudentTargetRef } from '@/types';
import { studentTargetRefKey } from '@/utils/studentTargetRef';
import {
  classLabel,
  studentCountLabel,
  withClassStudents,
  type AssignClassesValue,
} from './assignClassesValue';
import { usePickMenu } from './usePickMenu';
import {
  isTargetableRow,
  rosterGroupMembers,
  rosterStudentRows,
  useRosterStudentRows,
  type StudentRefFor,
} from './useRosterStudentRows';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { SearchField } from '@/components/common/SearchField';
import { TextLinkButton } from '@/components/common/TextLinkButton';

const NO_SIGN_IN_TITLE = 'Individual assignment needs a school sign-in';

/** True when the picks hold every student in the class, each with a school sign-in. */
function coversWholeClass(
  roster: ClassRoster,
  refs: StudentTargetRef[],
  refFor?: StudentRefFor
): boolean {
  const rows = rosterStudentRows(roster, '', refFor);
  if (rows.length === 0 || !rows.every(isTargetableRow)) return false;
  const picked = new Set(refs.map(studentTargetRefKey));
  return rows.every((row) => picked.has(studentTargetRefKey(row.ref)));
}

export interface StudentPickMenuProps {
  rosters: ClassRoster[];
  value: AssignClassesValue;
  onChange: (next: AssignClassesValue) => void;
  /** Live-tour anchor for one class's student menu button, keyed by class id. */
  rowAnchor?: (classId: string, rowIndex: number) => TourAnchorAttrs;
  /** Paper sheets need no sign-in, so the caller can make every student pickable. */
  refFor?: StudentRefFor;
}

/** Under the class picker, one "All students" menu per picked class (D5a). */
export const StudentPickMenu: React.FC<StudentPickMenuProps> = ({
  rosters,
  value,
  onChange,
  rowAnchor,
  refFor,
}) => {
  const picked = rosters.filter((r) => value.classIds.includes(r.id));
  if (picked.length === 0) return null;
  return (
    <div className="space-y-1.5">
      {picked.map((roster, rowIndex) => (
        <ClassStudentRow
          key={roster.id}
          roster={roster}
          label={classLabel(roster, rosters)}
          rowKey={`row-${rowIndex + 1}`}
          anchor={rowAnchor?.(roster.id, rowIndex)}
          refs={value.studentsByClass[roster.id] ?? null}
          refFor={refFor}
          onChange={(refs) =>
            onChange(withClassStudents(value, roster.id, refs))
          }
        />
      ))}
    </div>
  );
};

const ClassStudentRow: React.FC<{
  roster: ClassRoster;
  label: string;
  rowKey: string;
  refs: StudentTargetRef[] | null;
  onChange: (refs: StudentTargetRef[] | null) => void;
  anchor?: TourAnchorAttrs;
  refFor?: StudentRefFor;
}> = ({ roster, label, rowKey, refs, onChange, anchor, refFor }) => {
  // Every student checked is the same as All students, so it saves as the whole class.
  const settle = () => {
    if (refs && coversWholeClass(roster, refs, refFor)) onChange(null);
  };
  const { open, setOpen, rootRef, onKeyDown } = usePickMenu(settle);
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const narrowed = !!refs && refs.length > 0;
  const close = () => {
    settle();
    setOpen(false);
  };

  return (
    <div className="flex items-center justify-between gap-3">
      <span className="min-w-0 text-sm text-slate-700 wrap-anywhere">
        {roster.name}
        {label !== roster.name && (
          <span className="ml-1.5 whitespace-nowrap text-xs text-slate-400">
            {studentCountLabel(roster.studentCount)}
          </span>
        )}
      </span>
      <div
        ref={rootRef}
        className="relative w-44 shrink-0"
        onKeyDown={onKeyDown}
      >
        <button
          {...anchor}
          ref={triggerRef}
          type="button"
          onClick={() => (open ? close() : setOpen(true))}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          {...tourFieldAttr('assign-students.trigger', 'assign', rowKey)}
          aria-label={`${label}: ${narrowed ? studentCountLabel(refs.length) : 'All students'}`}
          className={`flex h-8 w-full items-center gap-2 rounded-lg border px-2.5 text-sm hover:border-slate-400 ${
            narrowed
              ? 'border-brand-blue-primary/50 bg-brand-blue-lighter/40 font-semibold text-brand-blue-dark'
              : 'border-slate-300 bg-white text-slate-700'
          }`}
        >
          <User className="w-3.5 h-3.5 shrink-0 text-slate-500" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-left">
            {narrowed ? studentCountLabel(refs.length) : 'All students'}
          </span>
          <ChevronDown
            className="w-3.5 h-3.5 shrink-0 text-slate-400"
            aria-hidden
          />
        </button>
        {open && (
          <StudentMenu
            id={menuId}
            anchorRef={triggerRef}
            roster={roster}
            refs={refs ?? []}
            refFor={refFor}
            onChange={onChange}
            onDone={close}
          />
        )}
      </div>
    </div>
  );
};

const StudentMenu: React.FC<{
  id: string;
  anchorRef: RefObject<HTMLButtonElement | null>;
  roster: ClassRoster;
  refs: StudentTargetRef[];
  onChange: (refs: StudentTargetRef[] | null) => void;
  onDone: () => void;
  refFor?: StudentRefFor;
}> = ({ id, anchorRef, roster, refs, onChange, onDone, refFor }) => {
  const [search, setSearch] = useState('');
  const rows = useRosterStudentRows(roster, search, refFor);
  const pickedKeys = new Set(refs.map(studentTargetRefKey));
  // Tour keys count only the students who can be picked, so row-1 is the first checkbox.
  const pickableRowKeys = new Map(
    rows
      .filter(isTargetableRow)
      .map((row, i) => [row.studentId, `row-${i + 1}`])
  );
  const groups = roster.groups ?? [];
  const shownRefs = [
    ...new Map(
      rows
        .filter(isTargetableRow)
        .map((row) => [studentTargetRefKey(row.ref), row.ref])
    ).values(),
  ];
  const allShownPicked =
    shownRefs.length > 0 &&
    shownRefs.every((r) => pickedKeys.has(studentTargetRefKey(r)));

  const toggleAllShown = () => {
    const shownKeys = new Set(shownRefs.map(studentTargetRefKey));
    if (allShownPicked) {
      onChange(refs.filter((r) => !shownKeys.has(studentTargetRefKey(r))));
    } else {
      onChange([
        ...refs,
        ...shownRefs.filter((r) => !pickedKeys.has(studentTargetRefKey(r))),
      ]);
    }
  };

  const toggleStudent = (ref: StudentTargetRef) => {
    const key = studentTargetRefKey(ref);
    onChange(
      pickedKeys.has(key)
        ? refs.filter((r) => studentTargetRefKey(r) !== key)
        : [...refs, ref]
    );
  };

  return (
    <AnchoredPanel
      id={id}
      label={roster.name}
      anchorRef={anchorRef}
      onClose={onDone}
      width={288}
      padding="sm"
    >
      <SearchField
        value={search}
        onChange={setSearch}
        placeholder="Search students"
        anchor={tourAttr('assign-students.search')}
        size="sm"
        className="m-1"
      />
      {groups.length > 0 && (
        <>
          <div className="px-2 pt-1.5 pb-0.5 text-xxs font-bold uppercase tracking-widest text-slate-400">
            Groups
          </div>
          {groups.map((group, rowIndex) => {
            const { targetable } = rosterGroupMembers(roster, group, refFor);
            const added =
              targetable.length > 0 &&
              targetable.every((m) =>
                pickedKeys.has(studentTargetRefKey(m.ref))
              );
            return (
              <button
                key={group.id}
                type="button"
                disabled={targetable.length === 0}
                title={targetable.length === 0 ? NO_SIGN_IN_TITLE : undefined}
                aria-pressed={added}
                {...tourFieldAttr(
                  'assign-students.group',
                  'assign',
                  `row-${rowIndex + 1}`
                )}
                onClick={() => {
                  if (added) {
                    const drop = new Set(
                      targetable.map((m) => studentTargetRefKey(m.ref))
                    );
                    onChange(
                      refs.filter((r) => !drop.has(studentTargetRefKey(r)))
                    );
                  } else {
                    onChange([
                      ...refs,
                      ...targetable
                        .filter(
                          (m) => !pickedKeys.has(studentTargetRefKey(m.ref))
                        )
                        .map((m) => m.ref),
                    ]);
                  }
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Users
                  className="w-4 h-4 text-brand-blue-primary"
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate font-semibold text-slate-800">
                  {group.name}
                </span>
                <span
                  className={`text-xs ${added ? 'font-bold text-brand-blue-primary' : 'text-slate-400'}`}
                >
                  {added ? 'Added' : targetable.length}
                </span>
              </button>
            );
          })}
        </>
      )}
      <div className="px-2 pt-2 pb-0.5 text-xxs font-bold uppercase tracking-widest text-slate-400">
        Students
      </div>
      <div className="max-h-48 overflow-y-auto custom-scrollbar">
        {rows.map((row) =>
          isTargetableRow(row) ? (
            <Checkbox
              key={row.studentId}
              fullWidth
              className="rounded-lg px-2 py-1.5 hover:bg-slate-50"
              labelClassName="block truncate font-normal text-slate-800"
              checked={pickedKeys.has(studentTargetRefKey(row.ref))}
              onChange={() => toggleStudent(row.ref)}
              anchor={tourFieldAttr(
                'assign-students.option',
                'assign',
                pickableRowKeys.get(row.studentId) ?? ''
              )}
              label={row.name}
            />
          ) : (
            <Checkbox
              key={row.studentId}
              fullWidth
              className="rounded-lg px-2 py-1.5"
              labelClassName="flex items-center gap-2 font-normal text-slate-400"
              title={NO_SIGN_IN_TITLE}
              disabled
              checked={false}
              onChange={() => undefined}
              label={
                <>
                  <span className="min-w-0 flex-1 truncate">{row.name}</span>
                  <span className="text-xs">No sign-in</span>
                </>
              }
            />
          )
        )}
        {rows.length === 0 && (
          <p className="px-2 py-1.5 text-sm text-slate-400">
            {search.trim() ? 'No matches' : 'No students'}
          </p>
        )}
      </div>
      <div className="mt-1 flex items-center justify-between gap-2 border-t border-slate-100 px-2 pb-0.5 pt-1.5">
        <TextLinkButton
          onClick={toggleAllShown}
          disabled={shownRefs.length === 0}
          anchor={
            allShownPicked
              ? tourAttr('assign-students.clear')
              : tourAttr('assign-students.all')
          }
          tone="brand"
          underline
          className="min-h-8"
        >
          {allShownPicked ? 'Clear' : 'Select all'}
        </TextLinkButton>
        <Button
          type="button"
          onClick={onDone}
          {...tourAttr('assign-students.done')}
          textCase="sentence"
          size="sm"
        >
          Done
        </Button>
      </div>
    </AnchoredPanel>
  );
};
