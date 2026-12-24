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
  label: string;
  trigger: React.ReactNode;
  triggerLabel?: string;
  children: React.ReactNode | ((close: () => void) => React.ReactNode);
  align?: 'start' | 'end';
  width?: number;
  padding?: 'none' | 'sm' | 'md';
  triggerClassName?: string;
  triggerAnchor?: TourAnchorAttrs;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  shrink?: boolean;
  zIndex?: number;
  disabled?: boolean;
}

const GAP = 4;
const EDGE = 8;
const PADDING = { none: '', sm: 'p-1.5', md: 'p-3' } as const;

interface PanelPos {
  left: number;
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
  id?: string;
  label?: string;
  labelledBy?: string;
  anchorRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  children: React.ReactNode;
  align?: 'start' | 'end';
  width?: number;
  padding?: 'none' | 'sm' | 'md';
  maxHeight?: number;
  className?: string;
  zIndex?: number;
  captureEscape?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
}

export const PopoverLayer: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { doc } = usePortalRoot();
  return createPortal(
    <WidgetAccentScope>{children}</WidgetAccentScope>,
    doc.body
  );
};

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
  initialFocusRef,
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

  useLayoutEffect(() => {
    if (!pos || pos.checked || !panelRef.current || !anchorRef.current) return;
    const rect = anchorRef.current.getBoundingClientRect();
    const roomAbove = Math.max(0, rect.top - GAP - EDGE);
    const above = maxHeightCap ? Math.min(roomAbove, maxHeightCap) : roomAbove;
    const el = panelRef.current;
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
    if (placed) (initialFocusRef?.current ?? panelRef.current)?.focus();
  }, [placed, initialFocusRef]);

  useEffect(() => {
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
      e.preventDefault();
      e.stopImmediatePropagation();
      onCloseRef.current();
      anchorRef.current?.focus();
    };
    doc.addEventListener('keydown', onKey, true);
    return () => doc.removeEventListener('keydown', onKey, true);
  }, [captureEscape, doc, anchorRef]);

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
