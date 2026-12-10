import React from 'react';
import { SquareArrowOutUpRight } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';

/** Left on the page while a dialog is open in its own window. */
export const PoppedOutNotice: React.FC<{
  title: string;
  onBringBack: () => void;
  /** The browser refused the new window. */
  blocked?: boolean;
}> = ({ title, onBringBack, blocked = false }) => (
  <div
    role="status"
    className="fixed bottom-6 left-1/2 z-toast flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-2xl border border-slate-200 bg-white py-2.5 pr-2.5 pl-4 text-sm text-slate-700 shadow-xl"
  >
    <SquareArrowOutUpRight
      className="h-4 w-4 shrink-0 text-brand-blue-primary"
      aria-hidden
    />
    <span className="min-w-0">
      {blocked
        ? 'Your browser blocked the new window. Allow pop-ups for this site and try again.'
        : title
          ? `${title} is open in another window.`
          : 'Open in another window.'}
    </span>
    <button
      type="button"
      onClick={onBringBack}
      {...tourAttr('modal.popped-out-return')}
      className="shrink-0 rounded-xl border border-slate-200 px-3 py-1.5 font-semibold text-brand-blue-primary hover:border-brand-blue-light"
    >
      {blocked ? 'OK' : 'Move back here'}
    </button>
  </div>
);
