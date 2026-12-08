import React from 'react';
import { ChevronDown } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

/** A labelled select styled like the app's other menu buttons; the list itself is the app's own (utils/selectMenu.ts). */
export const PageSelect: React.FC<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  anchor: TourAnchorAttrs;
  maxWidthClass?: string;
  children: React.ReactNode;
}> = ({
  label,
  value,
  onChange,
  anchor,
  maxWidthClass = 'max-w-[18rem]',
  children,
}) => (
  <label className="flex min-w-0 items-center gap-2 text-sm">
    <span className="font-semibold text-slate-700">{label}</span>
    <span className={`relative min-w-0 ${maxWidthClass}`}>
      <select
        {...anchor}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-10 w-full min-w-0 cursor-pointer appearance-none truncate rounded-lg border border-brand-blue-primary/40 bg-white py-1.5 pl-3 pr-9 text-sm font-semibold text-brand-blue-dark shadow-xs hover:bg-brand-blue-lighter/40 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
      >
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-blue-primary"
        aria-hidden
      />
    </span>
  </label>
);
