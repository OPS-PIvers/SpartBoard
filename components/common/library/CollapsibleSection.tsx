import React, { useId, useState } from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { ChevronRight, type LucideIcon } from 'lucide-react';

interface CollapsibleSectionProps {
  label: string;
  icon?: LucideIcon;
  defaultOpen?: boolean;
  summary?: React.ReactNode;
  children: React.ReactNode;
  anchor?: TourAnchorAttrs;
}

export const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  label,
  icon: Icon,
  defaultOpen = false,
  summary,
  children,
  anchor,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const regionId = useId();
  return (
    <div className="border-t border-slate-200/70 pt-3">
      <button
        {...anchor}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={regionId}
        className="group flex w-full items-center justify-between gap-2 rounded-md py-1 transition-colors"
      >
        <span className="flex items-center gap-2 min-w-0">
          <span className="flex items-center gap-2 text-sm font-bold text-brand-blue-dark shrink-0">
            {Icon && (
              <Icon
                aria-hidden="true"
                className="w-4 h-4 text-brand-blue-primary"
              />
            )}
            {label}
          </span>
          {summary && (
            <span className="text-xs text-slate-500 truncate">{summary}</span>
          )}
        </span>
        <ChevronRight
          className={`w-4 h-4 text-slate-400 group-hover:text-brand-blue-primary transition-all ${open ? 'rotate-90' : ''}`}
        />
      </button>
      {open && (
        <div id={regionId} className="space-y-3 pt-2 pl-1">
          {children}
        </div>
      )}
    </div>
  );
};
