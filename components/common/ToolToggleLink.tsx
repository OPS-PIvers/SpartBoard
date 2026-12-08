// A quiet text switch for an editor tool, like "Σ Math" or "á Accents": gray when off, brand blue when on.
import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export const ToolToggleLink: React.FC<{
  /** Omitted for one-shot inserts, which aren't toggles. */
  on?: boolean;
  onClick: () => void;
  anchor: TourAnchorAttrs;
  title?: string;
  children: React.ReactNode;
}> = ({ on, onClick, anchor, title, children }) => (
  <button
    type="button"
    aria-pressed={on}
    onClick={onClick}
    title={title}
    className={`inline-flex items-center gap-1 text-xs font-bold transition-colors ${
      on ? 'text-brand-blue-primary' : 'text-slate-400 hover:text-slate-700'
    }`}
    {...anchor}
  >
    {children}
  </button>
);
