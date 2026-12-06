// A format-row button that opens a scrollable popover below it, for settings that don't fit in the row.
import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { useClickOutside } from '@/hooks/useClickOutside';
import { Z_INDEX } from '@/config/zIndex';

interface Props {
  label: string;
  anchor: TourAnchorAttrs;
  icon?: LucideIcon;
  /** Icon only in the row; the label stays the button's name. */
  iconOnly?: boolean;
  /** Panel width in px. */
  width?: number;
  /** Opens the popover each time it changes, e.g. on a double-click. */
  openSignal?: number;
  buttonClassName?: string;
  children: React.ReactNode | ((close: () => void) => React.ReactNode);
}

export const formatButtonClass =
  'relative touch-target-expand inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary aria-expanded:bg-slate-100 aria-pressed:bg-brand-blue-lighter aria-pressed:text-brand-blue-primary';

export const FormatPopover: React.FC<Props> = ({
  label,
  anchor,
  icon: Icon,
  iconOnly = false,
  width = 288,
  openSignal = 0,
  buttonClassName = formatButtonClass,
  children,
}) => {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // A click in a popover opened from this one (in More) keeps this one open.
  useClickOutside(
    panelRef,
    (e) => {
      const t = e.target as Element | null;
      if (!t?.closest?.('[data-format-popover]')) setRect(null);
    },
    [btnRef]
  );

  // Opening from outside (a double-click on the canvas) needs the button's place on screen.
  useLayoutEffect(() => {
    if (openSignal && btnRef.current)
      setRect(btnRef.current.getBoundingClientRect());
  }, [openSignal]);

  const close = () => setRect(null);
  const top = rect ? rect.bottom + 6 : 0;
  return (
    <>
      <button
        {...anchor}
        ref={btnRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={!!rect}
        aria-label={iconOnly ? label : undefined}
        title={label}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setRect((o) => (o ? null : r));
        }}
        className={buttonClassName}
      >
        {Icon && <Icon className="h-4 w-4" aria-hidden />}
        {!iconOnly && <span>{label}</span>}
        {!iconOnly && (
          <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden />
        )}
      </button>
      {rect &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label={label}
            data-format-popover
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                close();
                btnRef.current?.focus();
              }
            }}
            className="fixed overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 pb-4 shadow-lg"
            style={{
              zIndex: Z_INDEX.dropdown + 2000,
              width,
              top,
              left: Math.max(
                8,
                Math.min(rect.left, window.innerWidth - width - 8)
              ),
              maxHeight: `calc(100dvh - ${top + 12}px)`,
            }}
          >
            {typeof children === 'function' ? children(close) : children}
          </div>,
          document.body
        )}
    </>
  );
};
