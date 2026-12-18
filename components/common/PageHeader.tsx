// The brand bar across the top of a full page (Caseload, Student supports, Professional Learning).
import React from 'react';
import { ArrowLeft } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export const PageHeader: React.FC<{
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  onBack: () => void;
  anchor: TourAnchorAttrs;
  /** The back button's name; "Back" unless it leaves for a named place. */
  backLabel?: string;
  titleId?: string;
  /** Right side of the bar. */
  actions?: React.ReactNode;
}> = ({
  title,
  icon: Icon,
  onBack,
  anchor,
  backLabel = 'Back',
  titleId,
  actions,
}) => (
  <header className="flex h-14 shrink-0 items-center gap-3 bg-brand-blue-primary px-4 text-white shadow-xs md:h-16">
    <button
      type="button"
      onClick={onBack}
      {...anchor}
      className="relative touch-target-expand -ml-1.5 rounded-lg p-1.5 hover:bg-white/20"
      aria-label={backLabel}
      title={backLabel}
    >
      <ArrowLeft className="h-5 w-5" aria-hidden />
    </button>
    <Icon className="hidden h-5 w-5 text-white/70 md:block" aria-hidden />
    <h1 id={titleId} className="min-w-0 flex-1 text-base font-bold md:text-lg">
      {title}
    </h1>
    {actions}
  </header>
);
