import React from 'react';
import { ArrowLeft } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export const PageHeader: React.FC<{
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  onBack: () => void;
  anchor: TourAnchorAttrs;
  backLabel?: string;
  titleId?: string;
  actions?: React.ReactNode;
  printable?: boolean;
}> = ({
  title,
  icon: Icon,
  onBack,
  anchor,
  backLabel = 'Back',
  titleId,
  actions,
  printable = false,
}) => (
  <header
    className={`flex h-14 shrink-0 items-center gap-3 bg-brand-blue-primary px-4 text-white shadow-xs md:h-16 ${printable ? 'print:h-auto print:bg-white print:px-0 print:pb-2 print:text-slate-900 print:shadow-none' : ''}`}
  >
    <button
      type="button"
      onClick={onBack}
      {...anchor}
      className={`relative touch-target-expand -ml-1.5 rounded-lg p-1.5 hover:bg-white/20 ${printable ? 'print:hidden' : ''}`}
      aria-label={backLabel}
      title={backLabel}
    >
      <ArrowLeft className="h-5 w-5" aria-hidden />
    </button>
    <Icon
      className={`hidden h-5 w-5 text-white/70 md:block ${printable ? 'print:hidden' : ''}`}
      aria-hidden
    />
    <h1
      id={titleId}
      className="min-w-0 flex-1 truncate text-base font-bold md:text-lg"
    >
      {title}
    </h1>
    {printable && (
      <span className="hidden text-sm text-slate-600 print:inline">
        {new Date().toLocaleDateString(undefined, { dateStyle: 'long' })}
      </span>
    )}
    {actions}
  </header>
);
