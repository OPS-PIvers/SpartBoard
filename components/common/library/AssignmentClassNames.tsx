import React from 'react';
import { Popover } from '@/components/common/Popover';
import { classCountLabel, uniqueClassNames } from './assignmentClassLabels';
import {
  hasWholeClasses,
  studentCountLabel,
  type PickedStudents,
} from '@/utils/assignedStudents';
import { PickedStudentGroups } from './PickedStudentNames';

interface AssignmentClassNamesProps {
  names: readonly (string | null | undefined)[];
  /** A run that went to picked students lists them too. */
  picked?: PickedStudents | null;
}

/** "N classes" in an assignment row; tap it to list every class in full. */
export const AssignmentClassNames: React.FC<AssignmentClassNamesProps> = ({
  names,
  picked = null,
}) => {
  const list = uniqueClassNames(names);
  if (list.length === 0 && !picked) return null;
  const label =
    !picked || hasWholeClasses(picked)
      ? classCountLabel(list.length)
      : list.length > 0
        ? `${classCountLabel(list.length)} · ${studentCountLabel(picked.count)}`
        : studentCountLabel(picked.count);
  if (picked)
    return (
      <Popover
        triggerLabel={label}
        label="Students"
        triggerClassName="touch-target-expand"
        trigger={
          <span
            data-testid="assignment-class-names"
            className="font-semibold underline decoration-current/40 underline-offset-2 hover:decoration-current"
          >
            {label}
          </span>
        }
      >
        <PickedStudentGroups picked={picked} />
      </Popover>
    );
  return (
    <Popover
      triggerLabel={label}
      label="Classes"
      triggerClassName="touch-target-expand"
      trigger={
        <span
          data-testid="assignment-class-names"
          className="font-semibold underline decoration-current/40 underline-offset-2 hover:decoration-current"
        >
          {label}
        </span>
      }
    >
      <ul className="divide-y divide-slate-200/70">
        {list.map((name) => (
          <li
            key={name}
            className="py-1.5 font-semibold text-slate-700 [overflow-wrap:anywhere] first:pt-0 last:pb-0"
          >
            {name}
          </li>
        ))}
      </ul>
    </Popover>
  );
};
