import React from 'react';
import { useDashboard } from '@/context/useDashboard';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { Select } from '@/components/common/Select';

interface ImportClassSelectProps {
  value: string | null;
  onChange: (rosterId: string) => void;
  anchor?: TourAnchorAttrs;
  disabled?: boolean;
}

/** Class dropdown beside an import action in widget settings. */
export const ImportClassSelect: React.FC<ImportClassSelectProps> = ({
  value,
  onChange,
  anchor,
  disabled,
}) => {
  const { rosters } = useDashboard();
  return (
    <Select
      anchor={anchor}
      aria-label="Class"
      value={value ?? ''}
      disabled={disabled === true || rosters.length === 0}
      onChange={(value) => {
        if (value) onChange(value);
      }}
      size="sm"
    >
      <option value="" disabled>
        {rosters.length === 0 ? 'No classes yet' : 'Select class'}
      </option>
      {rosters.map((roster) => (
        <option key={roster.id} value={roster.id}>
          {`${roster.name} (${roster.studentCount})`}
        </option>
      ))}
    </Select>
  );
};
