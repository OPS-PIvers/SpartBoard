// The app's anchored panel: a trigger button that opens a portalled panel below it, flipped above when only that side fits.
import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { WidgetAccentScope } from '@/components/common/WidgetAccentScope';
import { useClickOutside } from '@/hooks/useClickOutside';
import { Z_INDEX } from '@/config/zIndex';
import { scrollMovesAnchor } from '@/utils/domHelpers';
import { pieceMarker } from '@/utils/pieceMarker';
import { useCloseOnHostResize } from './useCloseOnHostResize';
import { usePortalRoot } from './portalRoot';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export interface PopoverProps {
  /** Names the panel for screen readers. */
  label: string;
  /** The trigger's content; it becomes the button that opens the panel. */
  trigger: React.ReactNode;
  /** Names the trigger when its content is only an icon or a badge. */
  triggerLabel?: string;
  /** The panel, or a function given a close callback for panels whose buttons open something else. */
  children: React.ReactNode | ((close: () => void) => React.ReactNode);
  /** `end` lines the panel's right edge up with the trigger's; `start` its left edge. */
  align?: 'start' | 'end';
  /** Panel width in px. */
  width?: number;
  /** `none` for panels with their own header and footer bands. */
  padding?: 'none' | 'sm' | 'md';
  /** Classes for the trigger button, such as a button look or a larger tap area. */
  triggerClassName?: string;
  triggerAnchor?: TourAnchorAttrs;
  /** Controlled open state; leave both unset to let the popover keep its own. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Lets the trigger shrink and wrap, such as a name in a table cell. */
  shrink?: boolean;
  /** Stacking order of the panel. */
  zIndex?: number;
  disabled?: boolean;
}

const GAP = 4;
const EDGE = 8;
const PADDING = { none: '', sm: 'p-1.5', md: 'p-3' } as const;

interface PanelPos {
  left: number;
  /** Below the trigger: `top`; flipped above it: `bottom`, both in viewport px. */
  top?: number;
  bottom?: number;
  maxHeight: number;
  checked: boolean;
}

export const POPOVER_PANEL_CLASS =
  'overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white text-sm shadow-lg focus:outline-hidden';

/** A button that opens a small panel beside it: Escape, a click outside or a scroll that moves it closes the panel. */
export const Popover: React.FC<PopoverProps> = ({
  label,
  trigger,
  triggerLabel,
  children,
  align = 'end',
  width = 340,
  padding = 'md',
  triggerClassName = '',
  triggerAnchor,
  open: openProp,
  onOpenChange,
  shrink = false,
  zIndex = Z_INDEX.popover,
  disabled,
}) => {
  const { doc, win } = usePortalRoot();
  const [ownOpen, setOwnOpen] = useState(false);
  const open = openProp ?? ownOpen;
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOwnOpen(next);
    onOpenChange?.(next);
  };
  const [pos, setPos] = useState<PanelPos | null>(null);
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const setOpenRef = useRef(setOpen);
  useLayoutEffect(() => {
    setOpenRef.current = setOpen;
  });

  const ignoreRefs = useMemo(() => [panelRef], []);
  useClickOutside(
    wrapperRef,
    () => open && setOpenRef.current(false),
    ignoreRefs
  );
  useCloseOnHostResize(open, wrapperRef, () => setOpenRef.current(false));

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const wanted = align === 'start' ? rect.left : rect.right - width;
    const left = Math.max(
      EDGE,
      Math.min(wanted, win.innerWidth - width - EDGE)
    );
    setPos({
      left,
      top: rect.bottom + GAP,
      maxHeight: Math.max(0, win.innerHeight - rect.bottom - GAP - EDGE),
      checked: false,
    });
  }, [open, width, align, win]);

  // Flip above the trigger when the panel overflows below and there is more room above.
  useLayoutEffect(() => {
    if (!pos || pos.checked || !panelRef.current || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const above = Math.max(0, rect.top - GAP - EDGE);
    const el = panelRef.current;
    // Borders sit inside maxHeight (border-box) but outside scrollHeight.
    const overflows =
      el.scrollHeight + el.offsetHeight - el.clientHeight > pos.maxHeight;
    setPos(
      overflows && above > pos.maxHeight
        ? {
            left: pos.left,
            bottom: win.innerHeight - rect.top + GAP,
            maxHeight: above,
            checked: true,
          }
        : { ...pos, checked: true }
    );
  }, [pos, win]);

  const placed = Boolean(pos);
  useEffect(() => {
    if (open && placed) panelRef.current?.focus();
  }, [open, placed]);

  useEffect(() => {
    if (!open) return undefined;
    // Only scrolls that move the trigger close it; scrolling the panel or an unrelated pane doesn't.
    const close = (e: Event) => {
      if (scrollMovesAnchor(e, triggerRef.current)) setOpenRef.current(false);
    };
    const closeOnResize = () => setOpenRef.current(false);
    win.addEventListener('scroll', close, true);
    win.addEventListener('resize', closeOnResize);
    return () => {
      win.removeEventListener('scroll', close, true);
      win.removeEventListener('resize', closeOnResize);
    };
  }, [open, win]);

  const closePanel = () => setOpen(false);
  const closeAndFocus = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <span
      ref={wrapperRef}
      {...pieceMarker('Popover', { label, align, width, padding })}
      className={`inline-flex ${shrink ? 'min-w-0' : 'shrink-0'}`}
    >
      {/* no-tour-anchor: the caller passes triggerAnchor */}
      <button
        {...triggerAnchor}
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={triggerLabel}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open);
        }}
        className={
          triggerClassName ||
          'inline-flex rounded-full focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary'
        }
      >
        {trigger}
      </button>
      {open &&
        pos &&
        createPortal(
          <WidgetAccentScope>
            <div
              ref={panelRef}
              role="dialog"
              aria-label={label}
              tabIndex={-1}
              onKeyDown={(e) => {
                if (e.key !== 'Escape') return;
                // Portalled to <body>: keep Escape away from DashboardView's handler.
                e.stopPropagation();
                closeAndFocus();
              }}
              onClick={(e) => e.stopPropagation()}
              style={{
                position: 'fixed',
                top: pos.top,
                bottom: pos.bottom,
                left: pos.left,
                maxHeight: pos.maxHeight,
                width,
                maxWidth: 'calc(100vw - 16px)',
                zIndex,
              }}
              className={`${POPOVER_PANEL_CLASS} ${PADDING[padding]}`}
            >
              {typeof children === 'function' ? children(closePanel) : children}
            </div>
          </WidgetAccentScope>,
          doc.body
        )}
    </span>
  );
};
