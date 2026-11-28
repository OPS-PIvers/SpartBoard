import React from 'react';
import { useDashboard } from '@/context/useDashboard';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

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
    <select
      {...anchor}
      aria-label="Class"
      value={value ?? ''}
      disabled={disabled === true || rosters.length === 0}
      onChange={(e) => {
        if (e.target.value) onChange(e.target.value);
      }}
      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50"
    >
      <option value="" disabled>
        {rosters.length === 0 ? 'No classes yet' : 'Select class'}
      </option>
      {rosters.map((roster) => (
        <option key={roster.id} value={roster.id}>
          {`${roster.name} (${roster.studentCount})`}
        </option>
      ))}
    </select>
  );
};
