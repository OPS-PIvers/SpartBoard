import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export const ModToggle: React.FC<{
  on: boolean;
  onChange: (on: boolean) => void;
  anchor: TourAnchorAttrs;
}> = ({ on, onChange, anchor }) => (
  <button
    type="button"
    onClick={() => onChange(!on)}
    aria-pressed={on}
    title={on ? 'Hide levels' : 'Show levels'}
    {...anchor}
    className={`whitespace-nowrap rounded-md border border-brand-gray-lighter font-sans font-semibold transition-colors ${
      on
        ? 'bg-brand-blue-lighter text-brand-blue-dark'
        : 'bg-white text-brand-gray-primary hover:text-brand-gray-dark'
    }`}
    style={{
      fontSize: 'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
      padding: 'min(3px, 0.8cqmin) min(8px, 2cqmin)',
    }}
  >
    Mod
  </button>
);
