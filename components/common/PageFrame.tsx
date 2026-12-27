import React, { useId } from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { FullPageDialog } from '@/components/common/FullPageDialog';
import { PageHeader } from '@/components/common/PageHeader';

export const PageFrame: React.FC<{
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  onBack: () => void;
  backAnchor: TourAnchorAttrs;
  backLabel?: string;
  headerActions?: React.ReactNode;
  rail?: React.ReactNode;
  narrow?: boolean;
  standalone?: boolean;
  fill?: boolean;
  printable?: boolean;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  children: React.ReactNode;
}> = ({
  title,
  icon,
  onBack,
  backAnchor,
  backLabel,
  headerActions,
  rail,
  narrow = false,
  standalone = false,
  fill = false,
  printable = false,
  onKeyDown,
  children,
}) => {
  const titleId = useId();
  const page = (
    <>
      <PageHeader
        title={title}
        icon={icon}
        onBack={onBack}
        anchor={backAnchor}
        backLabel={backLabel}
        titleId={titleId}
        actions={headerActions}
        printable={printable}
      />
      <div
        className={`group/frame flex min-h-0 flex-1 flex-col md:flex-row ${printable ? 'print:block' : ''}`}
      >
        {rail && (
          <div className="contents group-has-[[data-page-bleed=rail]]/frame:hidden">
            {rail}
          </div>
        )}
        {fill ? (
          <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {children}
          </main>
        ) : (
          <main
            className={`min-h-0 min-w-0 flex-1 overflow-y-auto px-4 pt-5 pb-24 has-[[data-page-bleed]]:p-0 md:px-8 ${printable ? 'print:overflow-visible print:p-0' : ''}`}
          >
            <div
              className={`has-[[data-page-bleed]]:flex has-[[data-page-bleed]]:min-h-full has-[[data-page-bleed]]:flex-col ${
                narrow ? 'mx-auto w-full max-w-3xl' : 'w-full'
              }`}
            >
              {children}
            </div>
          </main>
        )}
      </div>
    </>
  );
  return standalone ? (
    <div
      className="flex h-screen h-dvh flex-col overscroll-none bg-slate-50"
      onKeyDown={onKeyDown}
    >
      {page}
    </div>
  ) : (
    <FullPageDialog
      className={`fixed inset-0 z-modal flex flex-col overscroll-none bg-slate-50 ${printable ? 'print:static print:block print:bg-white' : ''}`}
      {...(printable ? { 'data-print-flow': true } : {})}
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
    >
      {page}
    </FullPageDialog>
  );
};

export const PageTitleRow: React.FC<{
  title: string;
  subtitle?: React.ReactNode;
  media?: React.ReactNode;
  actions?: React.ReactNode;
}> = ({ title, subtitle, media, actions }) => (
  <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-3 pb-4">
    {media}
    <div className="min-w-0 flex-1">
      <h2 className="break-words text-xl font-bold text-slate-900">{title}</h2>
      {subtitle !== undefined && (
        <p className="text-sm text-slate-600">{subtitle}</p>
      )}
    </div>
    {actions}
  </div>
);

export const PageList: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <ul className="divide-y divide-slate-200 border-y border-slate-200">
    {children}
  </ul>
);
