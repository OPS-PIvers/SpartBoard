import React, { useId } from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

/** One Opens or Closes line: a label, a date and a time. */
export const StudentTimeRow: React.FC<{
  label: string;
  value: { day: string; time: string };
  onChange: (next: { day: string; time: string }) => void;
  dateAnchor: TourAnchorAttrs;
  timeAnchor: TourAnchorAttrs;
}> = ({ label, value, onChange, dateAnchor, timeAnchor }) => {
  const id = useId();
  return (
    <div className="flex items-center gap-3 [container-type:inline-size]">
      <label
        htmlFor={id}
        className="w-16 shrink-0 text-sm font-semibold text-slate-700"
      >
        {label}
      </label>
      <div className="flex h-9 min-w-0 flex-1 items-stretch rounded-lg border border-slate-300 bg-white text-sm text-slate-800 focus-within:border-brand-blue-primary [@container(max-width:24rem)]:h-auto [@container(max-width:24rem)]:flex-col">
        <input
          id={id}
          type="date"
          required
          value={value.day}
          onChange={(e) => {
            if (e.target.value) onChange({ ...value, day: e.target.value });
          }}
          {...dateAnchor}
          className="h-9 min-w-0 flex-1 border-r border-slate-200 bg-transparent px-2.5 focus:outline-hidden [@container(max-width:24rem)]:flex-none [@container(max-width:24rem)]:border-r-0 [@container(max-width:24rem)]:border-b"
        />
        <input
          type="time"
          required
          aria-label={`${label} time`}
          value={value.time}
          onChange={(e) => {
            if (e.target.value) onChange({ ...value, time: e.target.value });
          }}
          {...timeAnchor}
          className="h-9 w-32 shrink-0 bg-transparent px-2.5 focus:outline-hidden [@container(max-width:24rem)]:w-full"
        />
      </div>
    </div>
  );
};

