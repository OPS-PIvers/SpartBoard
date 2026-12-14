// A dark hover-and-focus bubble beside a control; prefer the control's title unless the hint must show on focus too.
import React from 'react';
import { pieceMarker } from '@/utils/pieceMarker';

export interface TooltipProps {
  /** The words in the bubble. */
  text: React.ReactNode;
  /** The control the bubble belongs to. */
  children: React.ReactNode;
  side?: 'top' | 'bottom';
  /** `wide` wraps at 14rem; the default stays on one line. */
  width?: 'auto' | 'wide';
  /** `caps` is the Dock label look: tiny bold capitals with an arrow. */
  look?: 'plain' | 'caps';
  /** Set it and point the control's aria-describedby at it. */
  id?: string;
  /** Layout classes for the wrapper. */
  className?: string;
}

const LOOK = {
  plain:
    'shadow-lg z-10 text-xs font-medium normal-case tracking-normal rounded-lg',
  caps: 'shadow-2xl z-modal text-xxs font-black uppercase tracking-widest rounded-lg border border-white/10 scale-90 group-hover/tip:scale-100 group-focus-within/tip:scale-100',
};

const gap = (look: 'plain' | 'caps', side: 'top' | 'bottom', wide: boolean) => {
  if (look === 'caps') return side === 'top' ? 'mb-3' : 'mt-3';
  if (wide) return side === 'top' ? 'mb-1.5' : 'mt-1.5';
  return side === 'top' ? 'mb-1' : 'mt-1';
};

export const Tooltip: React.FC<TooltipProps> = ({
  text,
  children,
  side = 'bottom',
  width = 'auto',
  look = 'plain',
  id,
  className = '',
}) => {
  const wide = width === 'wide';
  return (
    <span
      {...pieceMarker('Tooltip', { side, width, look })}
      className={`group/tip relative inline-flex ${className}`}
    >
      {children}
      <span
        id={id}
        role="tooltip"
        className={`pointer-events-none absolute left-1/2 -translate-x-1/2 ${side === 'top' ? 'bottom-full' : 'top-full'} ${gap(look, side, wide)} ${wide ? 'w-56 px-2.5 py-2' : 'whitespace-nowrap px-2 py-1'} bg-slate-800 text-white opacity-0 transition group-hover/tip:opacity-100 group-focus-within/tip:opacity-100 ${LOOK[look]}`}
      >
        {text}
        {look === 'caps' && (
          <span
            aria-hidden
            className={`absolute left-1/2 -translate-x-1/2 border-4 border-transparent ${side === 'top' ? 'top-full border-t-slate-800' : 'bottom-full border-b-slate-800'}`}
          />
        )}
      </span>
    </span>
  );
};
