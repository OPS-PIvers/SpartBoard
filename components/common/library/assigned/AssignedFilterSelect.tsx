import React from 'react';
import { ChevronDown } from 'lucide-react';
// The Assigned tab's filter select, in the app's closed look.

const FIELD_CLASS =
  'w-full min-w-0 cursor-pointer appearance-none truncate rounded-lg border bg-white text-slate-700 transition-colors hover:bg-slate-50 focus-visible:border-brand-blue-primary focus-visible:outline-hidden';
const FIELD_STYLE: React.CSSProperties = {
  height: 'min(32px, 8.5cqmin)',
  paddingLeft: 'min(10px, 2.2cqmin)',
  paddingRight:
    'calc(min(10px, 2.2cqmin) + min(14px, 4cqmin) + min(4px, 1cqmin))',
  fontSize: 'calc(min(12.5px, 3.6cqmin) * var(--widget-text-scale, 1))',
};
const CHEVRON_STYLE: React.CSSProperties = {
  width: 'min(14px, 4cqmin)',
  height: 'min(14px, 4cqmin)',
  right: 'min(10px, 2.2cqmin)',
};
const fieldTone = (on: boolean) =>
  on
    ? 'border-brand-blue-primary bg-brand-blue-lighter font-bold text-brand-blue-primary hover:bg-brand-blue-lighter'
    : 'border-slate-300';

/** A filter select in the app's own closed look, matching the Library filters. */
export const FilterSelect: React.FC<
  React.SelectHTMLAttributes<HTMLSelectElement> & {
    active: boolean;
    maxWidth?: string;
  }
> = ({ active, maxWidth, className, style, ...props }) => (
  <div className="relative min-w-0" style={{ maxWidth }}>
    <select
      {...props}
      className={`${FIELD_CLASS} ${fieldTone(active)}${className ? ` ${className}` : ''}`}
      style={{ ...FIELD_STYLE, ...style }}
    />
    <ChevronDown
      aria-hidden="true"
      style={CHEVRON_STYLE}
      className={`pointer-events-none absolute top-1/2 -translate-y-1/2 ${active ? 'text-brand-blue-primary' : 'text-slate-400'}`}
    />
  </div>
);
