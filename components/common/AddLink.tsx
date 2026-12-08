// A quiet "+ Add something" text button under a list, like "+ Also accept" or "+ Add choice".
import React from 'react';
import { Plus } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export const AddLink: React.FC<{
  onClick: () => void;
  anchor: TourAnchorAttrs;
  children: React.ReactNode;
  disabled?: boolean;
  className?: string;
}> = ({ onClick, anchor, children, disabled, className = '' }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className={`inline-flex items-center gap-1 text-xs font-bold text-slate-600 transition-colors hover:text-brand-blue-primary disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    {...anchor}
  >
    <Plus className="h-3.5 w-3.5" aria-hidden />
    {children}
  </button>
);
