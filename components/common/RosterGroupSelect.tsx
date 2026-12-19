import React from 'react';
import type { ClassRoster } from '@/types';
import {
  countRosterGroupMembers,
  groupMakerGroups,
} from '@/utils/rosterGroups';
import { Select } from '@/components/common/Select';

interface RosterGroupSelectProps {
  roster: ClassRoster | undefined;
  value: string | null;
  onChange: (groupId: string | null) => void;
  wholeClassLabel: string;
  id?: string;
  ariaLabel?: string;
}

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
