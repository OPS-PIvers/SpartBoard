import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import {
  ANALYTICS_DAY_RANGES,
  ANALYTICS_NUMBER,
  type AnalyticsDayRange,
} from './analyticsTheme';

export const CustomTooltip = ({
  active,
  label,
  payload,
  format = (value) => ANALYTICS_NUMBER.format(value),
  rowsClassName = 'space-y-1',
}: {
  active?: boolean;
  label?: string | number;
  payload?: Array<{ name?: string; value?: number | string }>;
  format?: (value: number) => string;
  rowsClassName?: string;
}) => {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-200 shadow-lg">
      {label != null && <p className="mb-1 text-slate-400">{label}</p>}
      <div className={rowsClassName}>
        {payload.map((entry, idx) => (
          <p key={`${entry.name ?? 'item'}-${idx}`} className="font-medium">
            {entry.name}: {format(Number(entry.value ?? 0))}
          </p>
        ))}
      </div>
    </div>
  );
};

export const DayRangeToggle: React.FC<{
  value: AnalyticsDayRange;
  onChange: (days: AnalyticsDayRange) => void;
  anchor: (label: string) => TourAnchorAttrs;
}> = ({ value, onChange, anchor }) => (
  <SegmentedControl
    size="sm"
    role="radiogroup"
    ariaLabel="Time range"
    value={String(value)}
    onChange={(next) => {
      const picked = ANALYTICS_DAY_RANGES.find((r) => String(r.days) === next);
      if (picked) onChange(picked.days);
    }}
    options={ANALYTICS_DAY_RANGES.map((r) => ({
      value: String(r.days),
      label: `${r.days} days`,
      anchor: anchor(r.label),
    }))}
  />
);
