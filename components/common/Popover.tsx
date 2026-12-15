// The app's anchored panel: a trigger button that opens a portalled panel below it, flipped above when only that side fits.
import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { WidgetAccentScope } from '@/components/common/WidgetAccentScope';
import { useClickOutside } from '@/hooks/useClickOutside';
import { Z_INDEX } from '@/config/zIndex';
import { isEscapeFromWidgetInput, scrollMovesAnchor } from '@/utils/domHelpers';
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
  /** Classes added to the trigger button, such as a button look or a larger tap area. */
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
  /** Below the anchor: `top`; flipped above it: `bottom`, both in viewport px. */
  top?: number;
  bottom?: number;
  maxHeight: number;
  checked: boolean;
}

const TRIGGER_CLASS =
  'inline-flex rounded-full focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary';

export const POPOVER_PANEL_CLASS =
  'overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white text-sm shadow-lg focus:outline-hidden';

const focusables = (panel: HTMLElement | null): HTMLElement[] =>
  Array.from(
    panel?.querySelectorAll<HTMLElement>(
      'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
    ) ?? []
  );

export interface AnchoredPanelProps {
  /** For the trigger's aria-controls. */
  id?: string;
  /** Names the panel for screen readers; or point `labelledBy` at a heading inside it. */
  label?: string;
  labelledBy?: string;
  /** The element the panel hangs from. */
  anchorRef: RefObject<HTMLElement | null>;
  /** Escape, a click outside, a resize or a scroll that moves the anchor calls it. */
  onClose: () => void;
  children: React.ReactNode;
  align?: 'start' | 'end';
  width?: number;
  padding?: 'none' | 'sm' | 'md';
  /** Caps the panel's height in px; it never grows past the viewport. */
  maxHeight?: number;
  /** Layout classes for the panel, such as a flex column for a fixed header. */
  className?: string;
  zIndex?: number;
  /** Escape anywhere closes it first, ahead of a host window's own Escape handler. */
  captureEscape?: boolean;
}

/** Portals caller-placed popover content to the right document's <body> with its widget's accent. */
export const PopoverLayer: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { doc } = usePortalRoot();
  return createPortal(
    <WidgetAccentScope>{children}</WidgetAccentScope>,
    doc.body
  );
};

/** The panel a Popover opens, for callers whose anchor is not a plain trigger button. */
export const AnchoredPanel: React.FC<AnchoredPanelProps> = ({
  id,
  label,
  labelledBy,
  anchorRef,
  onClose,
  children,
  align = 'end',
  width = 340,
  padding = 'md',
  maxHeight: maxHeightCap,
  className = '',
  zIndex = Z_INDEX.popover,
  captureEscape = false,
}) => {
  const { doc, win } = usePortalRoot();
  const [pos, setPos] = useState<PanelPos | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  });
  const close = () => onCloseRef.current();

  const ignoreRefs = useMemo(() => [anchorRef], [anchorRef]);
  useClickOutside(panelRef, () => onCloseRef.current(), ignoreRefs);
  useCloseOnHostResize(true, anchorRef, () => onCloseRef.current());

  useLayoutEffect(() => {
    if (!anchorRef.current) return;
    const rect = anchorRef.current.getBoundingClientRect();
    const wanted = align === 'start' ? rect.left : rect.right - width;
    const left = Math.max(
      EDGE,
      Math.min(wanted, win.innerWidth - width - EDGE)
    );
    const room = Math.max(0, win.innerHeight - rect.bottom - GAP - EDGE);
    setPos({
      left,
      top: rect.bottom + GAP,
      maxHeight: maxHeightCap ? Math.min(room, maxHeightCap) : room,
      checked: false,
    });
  }, [anchorRef, width, align, win, maxHeightCap]);

  // Flip above the anchor when the panel overflows below and there is more room above.
  useLayoutEffect(() => {
    if (!pos || pos.checked || !panelRef.current || !anchorRef.current) return;
    const rect = anchorRef.current.getBoundingClientRect();
    const roomAbove = Math.max(0, rect.top - GAP - EDGE);
    const above = maxHeightCap ? Math.min(roomAbove, maxHeightCap) : roomAbove;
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
  }, [pos, win, anchorRef, maxHeightCap]);

  const placed = Boolean(pos);
  useEffect(() => {
    if (placed) panelRef.current?.focus();
  }, [placed]);

  useEffect(() => {
    // Only scrolls that move the anchor close it; scrolling the panel or an unrelated pane doesn't.
    const closeOnScroll = (e: Event) => {
      if (scrollMovesAnchor(e, anchorRef.current)) onCloseRef.current();
    };
    const closeOnResize = () => onCloseRef.current();
    win.addEventListener('scroll', closeOnScroll, true);
    win.addEventListener('resize', closeOnResize);
    return () => {
      win.removeEventListener('scroll', closeOnScroll, true);
      win.removeEventListener('resize', closeOnResize);
    };
  }, [win, anchorRef]);

  useEffect(() => {
    if (!captureEscape) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isEscapeFromWidgetInput(e)) return;
      // Capture phase wins over the host's own document or window Escape handler.
      e.preventDefault();
      e.stopImmediatePropagation();
      onCloseRef.current();
      anchorRef.current?.focus();
    };
    doc.addEventListener('keydown', onKey, true);
    return () => doc.removeEventListener('keydown', onKey, true);
  }, [captureEscape, doc, anchorRef]);

  // The panel sits at the end of <body>, so carry Tab between the anchor and the panel by hand.
  useEffect(() => {
    const anchor = anchorRef.current;
    if (!anchor) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.shiftKey) return;
      const first = focusables(panelRef.current)[0];
      if (!first) return;
      e.preventDefault();
      first.focus();
    };
    anchor.addEventListener('keydown', onKey);
    return () => anchor.removeEventListener('keydown', onKey);
  }, [anchorRef]);

  const onPanelTab = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = focusables(panelRef.current);
    const active = doc.activeElement;
    const atEdge = e.shiftKey
      ? active === items[0] || active === panelRef.current
      : active === items[items.length - 1];
    if (!atEdge) return;
    close();
    anchorRef.current?.focus();
    // Shift+Tab lands on the anchor; forward Tab lets the browser carry on from it.
    if (e.shiftKey) e.preventDefault();
  };

  if (!pos) return null;
  return createPortal(
    <WidgetAccentScope>
      <div
        ref={panelRef}
        id={id}
        role="dialog"
        aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy}
        tabIndex={-1}
        data-click-outside-ignore="true"
        onKeyDown={(e) => {
          if (e.key === 'Tab') onPanelTab(e);
          if (e.key !== 'Escape') return;
          // Portalled to <body>: keep Escape away from DashboardView's handler.
          e.stopPropagation();
          close();
          anchorRef.current?.focus();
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
        className={`${POPOVER_PANEL_CLASS} ${PADDING[padding]} ${className}`}
      >
        {children}
      </div>
    </WidgetAccentScope>,
    doc.body
  );
};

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
  const [ownOpen, setOwnOpen] = useState(false);
  const open = openProp ?? ownOpen;
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOwnOpen(next);
    onOpenChange?.(next);
  };
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closePanel = () => setOpen(false);

  return (
    <span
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
        className={`${TRIGGER_CLASS}${triggerClassName ? ` ${triggerClassName}` : ''}`}
      >
        {trigger}
      </button>
      {open && (
        <AnchoredPanel
          label={label}
          anchorRef={triggerRef}
          onClose={closePanel}
          align={align}
          width={width}
          padding={padding}
          zIndex={zIndex}
        >
          {typeof children === 'function' ? children(closePanel) : children}
        </AnchoredPanel>
      )}
    </span>
  );
};
