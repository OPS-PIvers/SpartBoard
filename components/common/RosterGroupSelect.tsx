import React from 'react';
import type { ClassRoster } from '@/types';
import {
  countRosterGroupMembers,
  groupMakerGroups,
} from '@/utils/rosterGroups';
import { Select } from '@/components/common/Select';

interface RosterGroupSelectProps {
  roster: ClassRoster | undefined;
  /** `null` means the whole class. */
  value: string | null;
  onChange: (groupId: string | null) => void;
  /** Label for the "no group" option, in the caller's own i18n convention. */
  wholeClassLabel: string;
  id?: string;
  ariaLabel?: string;
}

/**
 * Pool picker for widgets with no class chip to hang a submenu off
 * (docs/plans/shipped/ROSTER_GROUPS_INTEGRATION.md D8/D22).
 *
 * A teacher-only surface, so the group name is shown; the widget's front face
 * must still show a count instead. Renders nothing when the class has no
 * saved groups, so it can be mounted unconditionally.
 */
export const RosterGroupSelect: React.FC<RosterGroupSelectProps> = ({
  roster,
  value,
  onChange,
  wholeClassLabel,
  id,
  ariaLabel,
}) => {
  const groups = groupMakerGroups(roster);
  if (groups.length === 0) return null;
  return (
    <Select
      id={id}
      aria-label={ariaLabel}
      value={value ?? ''}
      onChange={(value) => onChange(value || null)}
    >
      <option value="">{wholeClassLabel}</option>
      {groups.map((group) => (
        <option key={group.id} value={group.id}>
          {`${group.name} (${countRosterGroupMembers(roster, group.id) ?? 0})`}
        </option>
      ))}
    </Select>
  );
};
