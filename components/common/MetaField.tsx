// Light metadata rows ("DOK 2", "Learning targets 8P.3.1.1.3"): a small caps label and a plain value that opens a picker.
import React from 'react';
import { ChevronDown } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { MetaInlineContext } from './metaInlineContext';
import { SectionLabel } from './SectionLabel';

export const metaValueClass =
  'flex min-w-0 items-center gap-1 rounded-sm text-left text-sm text-slate-800 hover:text-brand-blue-primary focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40';

export const MetaChevron: React.FC<{ open?: boolean }> = ({ open }) => (
  <ChevronDown
    className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
    aria-hidden
  />
);

/** The small caps label of a metadata row; a span when it names no field. */
const MetaLabel: React.FC<{
  children: React.ReactNode;
  htmlFor?: string;
  className?: string;
}> = ({ children, htmlFor, className }) => (
  <SectionLabel
    as={htmlFor ? 'label' : 'span'}
    htmlFor={htmlFor}
    size="xs"
    tracking="wider"
    block={false}
    className={className}
  >
    {children}
  </SectionLabel>
);

/** One metadata row: label, then its plain value. */
export const MetaItem: React.FC<{
  label: string;
  htmlFor: string;
  children: React.ReactNode;
  /** Overrides the surrounding MetaInlineContext. */
  inline?: boolean;
}> = ({ label, htmlFor, children, inline }) => {
  const contextInline = React.useContext(MetaInlineContext);
  if (inline ?? contextInline) {
    return (
      <div className="flex min-h-8 min-w-0 items-center gap-2 [&_.truncate]:overflow-visible [&_.truncate]:whitespace-normal [&_.truncate]:wrap-break-word">
        <MetaLabel htmlFor={htmlFor} className="shrink-0">
          {label}
        </MetaLabel>
        <div className="flex min-w-0">{children}</div>
      </div>
    );
  }
  return (
    <div className="flex min-h-8 items-center gap-3">
      <MetaLabel htmlFor={htmlFor} className="shrink-0 w-36 max-w-[50%]">
        {label}
      </MetaLabel>
      <div className="flex min-w-0 flex-1">{children}</div>
    </div>
  );
};

export interface MetaSelectOption {
  value: string;
  label: string;
}

/** A native select drawn as a plain metadata value with a chevron, like "DOK 2". */
export const MetaSelect: React.FC<{
  id: string;
  value: string;
  options: readonly MetaSelectOption[];
  onChange: (value: string) => void;
  anchor?: TourAnchorAttrs;
}> = ({ id, value, options, onChange, anchor }) => (
  <span className="relative inline-flex min-w-0 items-center">
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`${metaValueClass} cursor-pointer appearance-none bg-transparent pr-5 field-sizing-content ${value ? '' : 'text-slate-400!'}`}
      {...anchor}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
    <span className="pointer-events-none absolute right-0">
      <MetaChevron />
    </span>
  </span>
);
