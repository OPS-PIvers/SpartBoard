// Shared "Select students" menu for assign steps that group students: Modifications and quiz passwords.
import React, { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, User, Users } from 'lucide-react';
import { AnchoredPanel } from '@/components/common/Popover';
import { Button } from '@/components/common/Button';
import { Checkbox } from '@/components/common/Checkbox';
import { SearchField } from '@/components/common/SearchField';
import { TextLinkButton } from '@/components/common/TextLinkButton';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import type { ClassStudentRow } from '@/utils/studentTargetRef';
import { summarizeOverride } from '@/utils/studentOverrideSummary';
import type { ModificationClassGroup } from './ModificationsView.helpers';
import { usePickMenu } from './usePickMenu';

const studentsLabel = (n: number) => (n === 1 ? '1 student' : `${n} students`);

export interface StudentGroupPickAnchors {
  button: TourAnchorAttrs;
  search: TourAnchorAttrs;
  student: (row: string) => TourAnchorAttrs;
  group: (row: string) => TourAnchorAttrs;
  clear: TourAnchorAttrs;
  done: TourAnchorAttrs;
}

/** A "Select students" menu over the picked classes: saved class groups, then students by class. */
export const StudentGroupPickMenu: React.FC<{
  rows: ClassStudentRow[];
  classGroups: ModificationClassGroup[];
  picked: string[];
  onChange: (keys: string[]) => void;
  anchors: StudentGroupPickAnchors;
  /** Shows each student's standing accommodations beside their name. */
  showStanding?: boolean;
  /** Names the picked students on the button, in place of "N students". */
  pickedLabel?: (keys: string[]) => string;
  /** Classes for the button's wrapper, to set its width. */
  className?: string;
}> = ({
  rows,
  classGroups,
  picked,
  onChange,
  anchors,
  showStanding = true,
  pickedLabel,
  className = 'min-w-44 max-w-60',
}) => {
  const { t } = useTranslation();
  const { open, setOpen, rootRef, onKeyDown } = usePickMenu();
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [search, setSearch] = useState('');
  const pickedSet = new Set(picked);
  const q = search.trim().toLocaleLowerCase();
  const shown = rows.filter(
    (r) => !q || r.name.toLocaleLowerCase().includes(q)
  );
  const byClass = new Map<string, ClassStudentRow[]>();
  for (const row of shown)
    byClass.set(row.rosterName, [...(byClass.get(row.rosterName) ?? []), row]);
  // Tour row numbers follow the order on screen, class by class.
  const rowNumber = new Map(
    [...byClass.values()].flat().map((row, i) => [row.key, i + 1] as const)
  );
  const multiClass = new Set(rows.map((r) => r.rosterId)).size > 1;
  const shownGroups = classGroups.filter(
    (g) => !q || g.name.toLocaleLowerCase().includes(q)
  );
  const exactGroup =
    picked.length > 0
      ? classGroups.find(
          (g) =>
            g.keys.length === picked.length &&
            g.keys.every((k) => pickedSet.has(k))
        )
      : undefined;
  const dupNames = new Set(
    classGroups.map((g) => g.name).filter((n, i, all) => all.indexOf(n) !== i)
  );
  const sectionLabel =
    'truncate px-2 pt-2 pb-0.5 text-xxs font-bold uppercase tracking-widest text-slate-400';

  return (
    <div
      ref={rootRef}
      className={`relative shrink-0 ${className}`}
      onKeyDown={onKeyDown}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        {...anchors.button}
        className={`touch-target-expand flex h-8 w-full items-center gap-2 rounded-lg border px-2.5 text-sm hover:border-slate-400 ${
          picked.length > 0
            ? 'border-brand-blue-primary/50 bg-brand-blue-lighter/40 font-semibold text-brand-blue-dark'
            : 'border-slate-300 bg-white text-slate-700'
        }`}
      >
        {exactGroup ? (
          <Users className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden />
        ) : (
          <User className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden />
        )}
        <span className="min-w-0 flex-1 truncate text-left">
          {exactGroup
            ? exactGroup.name
            : picked.length > 0
              ? (pickedLabel?.(picked) ?? studentsLabel(picked.length))
              : 'Select students'}
        </span>
        <ChevronDown
          className="h-3.5 w-3.5 shrink-0 text-slate-400"
          aria-hidden
        />
      </button>
      {open && (
        <AnchoredPanel
          id={menuId}
          label="Students"
          anchorRef={triggerRef}
          onClose={() => setOpen(false)}
          width={320}
          padding="sm"
        >
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder="Search students"
            anchor={anchors.search}
            size="sm"
            className="m-1"
          />
          <div className="custom-scrollbar max-h-64 overflow-y-auto pb-1">
            {shownGroups.length > 0 && (
              <>
                <div className={sectionLabel}>Groups</div>
                {shownGroups.map((group, groupIndex) => {
                  const added =
                    group.keys.length > 0 &&
                    group.keys.every((k) => pickedSet.has(k));
                  return (
                    <button
                      key={group.id}
                      type="button"
                      disabled={group.keys.length === 0}
                      title={
                        group.keys.length === 0
                          ? 'No one in this group has a school sign-in'
                          : undefined
                      }
                      aria-pressed={added}
                      onClick={() => {
                        const keys = new Set(group.keys);
                        onChange(
                          added
                            ? picked.filter((k) => !keys.has(k))
                            : [
                                ...picked,
                                ...group.keys.filter((k) => !pickedSet.has(k)),
                              ]
                        );
                      }}
                      {...anchors.group(`row-${groupIndex + 1}`)}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Users
                        className="h-4 w-4 shrink-0 text-brand-blue-primary"
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1 truncate font-semibold text-slate-800">
                        {group.name}
                        {dupNames.has(group.name) && (
                          <span className="font-normal text-slate-400">
                            {' '}
                            {group.rosterName}
                          </span>
                        )}
                      </span>
                      <span
                        className={`shrink-0 text-xs ${added ? 'font-bold text-brand-blue-primary' : 'text-slate-400'}`}
                      >
                        {added ? 'Added' : group.keys.length}
                      </span>
                    </button>
                  );
                })}
                {shown.length > 0 && !multiClass && (
                  <div className={sectionLabel}>Students</div>
                )}
              </>
            )}
            {[...byClass.entries()].map(([rosterName, classRows]) => (
              <div key={rosterName}>
                {multiClass && <div className={sectionLabel}>{rosterName}</div>}
                {classRows.map((row) => {
                  const standing =
                    showStanding && row.defaultOverride
                      ? summarizeOverride(row.defaultOverride, t).join(', ')
                      : '';
                  return (
                    <label
                      key={row.key}
                      className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-slate-800 hover:bg-slate-50"
                    >
                      <Checkbox
                        checked={pickedSet.has(row.key)}
                        onChange={() =>
                          onChange(
                            pickedSet.has(row.key)
                              ? picked.filter((k) => k !== row.key)
                              : [...picked, row.key]
                          )
                        }
                        anchor={anchors.student(
                          `row-${rowNumber.get(row.key) ?? 0}`
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {row.name}
                      </span>
                      {standing && (
                        <span
                          className="max-w-[45%] shrink-0 truncate text-xs text-slate-400"
                          title={standing}
                        >
                          {standing}
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            ))}
            {shown.length === 0 && shownGroups.length === 0 && (
              <p className="px-2 py-2 text-sm text-slate-500">
                No students found
              </p>
            )}
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 px-2 pb-0.5 pt-1.5">
            {picked.length > 0 ? (
              <TextLinkButton
                onClick={() => onChange([])}
                anchor={anchors.clear}
                tone="quiet"
                underline
                className="touch-target-expand"
              >
                Clear
              </TextLinkButton>
            ) : (
              <span />
            )}
            <Button
              type="button"
              onClick={() => setOpen(false)}
              {...anchors.done}
              textCase="sentence"
              size="xs"
              className="touch-target-expand"
            >
              Done
            </Button>
          </div>
        </AnchoredPanel>
      )}
    </div>
  );
};
