import React, {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { usePortalRoot } from './portalRoot';
import { WidgetAccentScope } from '@/components/common/WidgetAccentScope';
import { MoreHorizontal } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useClickOutside } from '@/hooks/useClickOutside';
import {
  isDomNode,
  isEscapeFromWidgetInput,
  scrollMovesAnchor,
} from '@/utils/domHelpers';
import { Z_INDEX } from '@/config/zIndex';
import type { TourAnchorAttrs, TourAnchorId } from '@/config/tourAnchors';
import { tourFieldAttr } from '@/config/tourAnchors';
import { useCloseOnHostResize } from './useCloseOnHostResize';
import { MenuPanel, MenuRow } from './MenuPanel';
import type { MenuPanelLook } from './menuPanelStyles';

type MenuIcon = React.ComponentType<{
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}>;

export interface OverflowMenuItem {
  label: string;
  /** Stable key and tour field; falls back to the label. */
  id?: string;
  icon?: MenuIcon;
  onClick: () => void;
  destructive?: boolean;
  disabled?: boolean;
  /** Tooltip while disabled. */
  disabledReason?: string;
  /** Tooltip while enabled. */
  title?: string;
  /** Spinner in place of the icon while an async action runs. */
  loading?: boolean;
  /** Shortcut shown at the end of the row, e.g. "Ctrl+D". */
  hint?: string;
  /** Short gray line under the label. */
  description?: string;
  /** Check mark at the end of the row, e.g. the current folder. */
  checked?: boolean;
  /** Asks again in the row with this label before running. */
  confirmLabel?: string;
  /** Leaves the menu open after running. */
  keepOpen?: boolean;
  /** Live-tour anchor; wins over the menu-level tagging. */
  anchor?: TourAnchorAttrs;
  /** Opens these rows in a side menu instead of running `onClick`. */
  submenu?: OverflowMenuItem[];
}

export interface OverflowMenuProps {
  items: OverflowMenuItem[];
  ariaLabel?: string;
  /** Replaces the kebab glyph, e.g. vertical dots or a caret. */
  triggerIcon?: LucideIcon;
  /** Replaces the trigger's default colours and radius. */
  triggerClassName?: string;
  /** Replaces the icon-only trigger with a labelled one, sized by its content. */
  triggerContent?: React.ReactNode;
  /** Trigger box size for the icon-only trigger, or extra styles for a labelled one. */
  triggerStyle?: React.CSSProperties;
  iconStyle?: React.CSSProperties;
  triggerTitle?: string;
  triggerAnchor?: TourAnchorAttrs;
  triggerTestId?: string;
  /** Stretches the trigger to its flex parent's height, e.g. beside a split-button primary. */
  stretch?: boolean;
  /** Tags each row `tourId` / `tourScope` / item id (or `item-N`). */
  tourId?: TourAnchorId;
  tourScope?: string;
  /** Tags rows by position: "1", "2", and "2-1" for a side-menu row. */
  itemAnchor?: (path: string) => TourAnchorAttrs | undefined;
  /** Moves destructive rows to the bottom. */
  destructiveLast?: boolean;
  /** Controlled open state, for a menu opened from elsewhere. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Opens at a point, e.g. a right-click, and draws no trigger. */
  anchorPoint?: { x: number; y: number };
  /** Where the menu opens from its trigger; it still flips when there is no room. */
  placement?: 'bottom-end' | 'bottom-start' | 'top-end';
  /** The panel look; `help` is the larger, rounder Help menu. */
  look?: MenuPanelLook;
  /** A plain note under the rows, e.g. when a board is shared. */
  footer?: React.ReactNode;
  /** Places the menu under this element at its width, e.g. a whole dropdown field around the trigger. */
  fieldRef?: React.RefObject<HTMLElement | null>;
}

const MENU_MIN_WIDTH = 176;
const MENU_MAX_WIDTH = 288;
const SUBMENU_WIDTH = 240;
const MENU_GAP = 4;
const ROW_HEIGHT = 32;
const CHROME_HEIGHT = 10;
const EDGE = 8;
export interface OverflowMenuPanelRow {
  label: string;
  icon?: MenuIcon;
  destructive?: boolean;
  checked?: boolean;
  hint?: string;
  hasSub?: boolean;
}

/** The open menu drawn in place with no trigger or behavior, for the Playground gallery. */
export const OverflowMenuPanel: React.FC<{
  rows: OverflowMenuPanelRow[];
  look?: MenuPanelLook;
}> = ({ rows, look }) => (
  <MenuPanel
    look={look}
    className="w-full"
    style={{ minWidth: MENU_MIN_WIDTH }}
  >
    {rows.map((row, i) => (
      <MenuRow
        key={`${i}-${row.label}`}
        tabIndex={-1}
        label={row.label}
        icon={row.icon}
        destructive={row.destructive}
        hint={row.hint}
        checked={row.checked}
        hasSub={row.hasSub}
        // no-tour-anchor: a still picture of a menu row in the admin Playground gallery
      />
    ))}
  </MenuPanel>
);

const keyOf = (item: OverflowMenuItem) => item.id ?? item.label;
const DESCRIPTION_HEIGHT = 16;
const describedCount = (items: readonly OverflowMenuItem[]) =>
  items.filter((i) => i.description).length;
const menuHeight = (count: number, described = 0) =>
  count * ROW_HEIGHT + described * DESCRIPTION_HEIGHT + CHROME_HEIGHT;
const menuItems = (el: HTMLElement | null) =>
  Array.from(el?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
const focusFirst = (el: HTMLElement | null) =>
  (
    el?.querySelector<HTMLElement>(
      '[role="menuitem"]:not([aria-disabled="true"])'
    ) ?? el?.querySelector<HTMLElement>('[role="menuitem"]')
  )?.focus();

/** The app's one kebab menu: portalled, side menus, busy rows, arrow keys, Escape and Tab. */
export const OverflowMenu: React.FC<OverflowMenuProps> = ({
  items,
  ariaLabel = 'More actions',
  triggerIcon: TriggerIcon = MoreHorizontal,
  triggerClassName = 'rounded-xl text-slate-500 hover:bg-white/70 hover:text-brand-blue-primary',
  triggerContent,
  triggerStyle,
  iconStyle,
  triggerTitle,
  triggerAnchor,
  triggerTestId,
  stretch = false,
  tourId,
  tourScope,
  itemAnchor,
  destructiveLast = true,
  open: openProp,
  onOpenChange,
  anchorPoint,
  placement = 'bottom-end',
  look,
  footer,
  fieldRef,
}) => {
  const { doc, win } = usePortalRoot();
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = (next: boolean | ((v: boolean) => boolean)) => {
    const value = typeof next === 'function' ? next(open) : next;
    if (openProp === undefined) setOpenState(value);
    onOpenChange?.(value);
  };
  const closeOpen = useEffectEvent(() => setOpen(false));
  const [pos, setPos] = useState<{
    top: number;
    left?: number;
    right?: number;
    minWidth: number;
    maxWidth: number;
    maxHeight: number;
  } | null>(null);
  const [sub, setSub] = useState<{
    key: string;
    top: number;
    left?: number;
    right?: number;
    maxHeight: number;
  } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const subRef = useRef<HTMLDivElement>(null);
  const subParentRef = useRef<HTMLElement | null>(null);
  const subCloseTimer = useRef<number | undefined>(undefined);
  const activeSub = open ? sub : null;

  const cancelSubClose = () => window.clearTimeout(subCloseTimer.current);
  // A short grace lets the mouse cross a row on its way into the side menu.
  const closeSubSoon = () => {
    cancelSubClose();
    subCloseTimer.current = window.setTimeout(() => setSub(null), 200);
  };
  useEffect(() => cancelSubClose, []);

  const close = (refocus: boolean) => {
    setOpen(false);
    setSub(null);
    setConfirming(null);
    if (refocus) triggerRef.current?.focus();
  };

  useClickOutside(wrapperRef, () => {
    setOpen(false);
    setSub(null);
    setConfirming(null);
  });

  // Document-level so Escape works wherever focus is; stopPropagation keeps it from minimizing the widget.
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isEscapeFromWidgetInput(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (sub) {
        setSub(null);
        subParentRef.current?.focus();
        return;
      }
      closeOpen();
      setConfirming(null);
      triggerRef.current?.focus();
    };
    doc.addEventListener('keydown', onKeyDown);
    return () => doc.removeEventListener('keydown', onKeyDown);
  }, [open, sub, doc]);

  const ordered = destructiveLast
    ? [...items].sort((a, b) =>
        !!a.destructive === !!b.destructive ? 0 : a.destructive ? 1 : -1
      )
    : items;
  const describedRows = describedCount(ordered);

  useLayoutEffect(() => {
    if (!open) return;
    const rect = anchorPoint
      ? new DOMRect(anchorPoint.x, anchorPoint.y, 0, 0)
      : (fieldRef?.current ?? triggerRef.current)?.getBoundingClientRect();
    if (!rect) return;
    // Right-aligned to the trigger, or left-aligned when that would run off the left edge.
    const leftAlign =
      placement === 'bottom-start' ||
      (anchorPoint !== undefined &&
        rect.left + MENU_MAX_WIDTH < win.innerWidth) ||
      rect.right - EDGE < MENU_MAX_WIDTH;
    const right = Math.max(EDGE, win.innerWidth - rect.right);
    const left = Math.max(EDGE, rect.left);
    const room = leftAlign
      ? win.innerWidth - left - EDGE
      : win.innerWidth - right - EDGE;
    const fieldWidth =
      fieldRef?.current && !anchorPoint ? Math.min(rect.width, room) : 0;
    const minWidth = Math.max(MENU_MIN_WIDTH, fieldWidth);
    const maxWidth = Math.max(
      minWidth,
      Math.min(Math.max(MENU_MAX_WIDTH, fieldWidth), room)
    );
    const h = menuHeight(ordered.length, describedRows);
    const below = rect.bottom + MENU_GAP;
    const spaceBelow = win.innerHeight - below - EDGE;
    const spaceAbove = rect.top - MENU_GAP - EDGE;
    const flip =
      placement === 'top-end' || (h > spaceBelow && spaceAbove > spaceBelow);
    const maxHeight = Math.max(ROW_HEIGHT * 3, flip ? spaceAbove : spaceBelow);
    const top = flip ? rect.top - MENU_GAP - Math.min(h, maxHeight) : below;
    setPos(
      leftAlign
        ? { top, left, minWidth, maxWidth, maxHeight }
        : { top, right, minWidth, maxWidth, maxHeight }
    );
  }, [
    open,
    ordered.length,
    describedRows,
    anchorPoint,
    placement,
    win,
    fieldRef,
  ]);

  // Focus enters the menu once it is placed.
  useEffect(() => {
    if (open && pos) focusFirst(menuRef.current);
  }, [open, pos]);

  useEffect(() => {
    if (!open) return undefined;
    const closeNow = () => {
      closeOpen();
      setSub(null);
      setConfirming(null);
    };
    // Only scrolls that move the trigger close it, so a live tour scrolling its own panels leaves it open.
    const onScroll = (e: Event) => {
      const t = e.target;
      if (
        isDomNode(t) &&
        (menuRef.current?.contains(t) || subRef.current?.contains(t))
      )
        return;
      if (scrollMovesAnchor(e, triggerRef.current)) closeNow();
    };
    // A point menu has no trigger, so the click outside is ours to catch.
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target;
      if (
        !anchorPoint ||
        !isDomNode(t) ||
        menuRef.current?.contains(t) ||
        subRef.current?.contains(t)
      )
        return;
      closeNow();
    };
    win.addEventListener('resize', closeNow);
    win.addEventListener('scroll', onScroll, true);
    if (anchorPoint) doc.addEventListener('pointerdown', onPointerDown);
    return () => {
      win.removeEventListener('resize', closeNow);
      win.removeEventListener('scroll', onScroll, true);
      doc.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open, anchorPoint, win, doc]);

  useCloseOnHostResize(open, wrapperRef, () => {
    setOpen(false);
    setSub(null);
    setConfirming(null);
  });

  // A menu whose rows all went away closes, so its Escape listener lets go.
  if (open && items.length === 0 && openProp === undefined) {
    setOpenState(false);
    setSub(null);
    setConfirming(null);
  }
  if (items.length === 0) return null;

  // Side menu opens right of its row, or left when the right runs off screen.
  const openSub = (item: OverflowMenuItem, row: HTMLElement) => {
    subParentRef.current = row;
    const rect = row.getBoundingClientRect();
    const h = menuHeight(
      item.submenu?.length ?? 0,
      describedCount(item.submenu ?? [])
    );
    const maxHeight = win.innerHeight - EDGE * 2;
    const flip = rect.right + SUBMENU_WIDTH + EDGE > win.innerWidth;
    const edge = flip
      ? { right: win.innerWidth - rect.left - 2 }
      : { left: rect.right - 2 };
    const top = Math.max(
      EDGE,
      Math.min(rect.top - 5, win.innerHeight - Math.min(h, maxHeight) - EDGE)
    );
    setSub({ key: keyOf(item), top, maxHeight, ...edge });
  };

  const anchorFor = (item: OverflowMenuItem, path: string, index: number) =>
    item.anchor ??
    itemAnchor?.(path) ??
    (tourId && tourScope
      ? tourFieldAttr(tourId, tourScope, item.id ?? `item-${index + 1}`)
      : {});

  const run = (item: OverflowMenuItem) => {
    if (item.disabled || item.loading) return;
    const key = keyOf(item);
    if (item.confirmLabel && confirming !== key) {
      setConfirming(key);
      return;
    }
    if (!item.keepOpen || item.confirmLabel) close(true);
    item.onClick();
  };

  const onMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const panel = e.currentTarget;
    // Stops here, ahead of document-level Escape handlers such as a modal's.
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (panel === subRef.current) {
        setSub(null);
        subParentRef.current?.focus();
      } else close(true);
      return;
    }
    if (e.key === 'Tab') {
      // Portalled to <body>, so a native Tab would jump to the end of the page.
      e.preventDefault();
      close(true);
      return;
    }
    if (e.key === 'ArrowLeft' && panel === subRef.current) {
      e.preventDefault();
      setSub(null);
      subParentRef.current?.focus();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    e.stopPropagation();
    const rows = menuItems(panel);
    if (rows.length === 0) return;
    const idx = rows.indexOf(doc.activeElement as HTMLElement);
    const next =
      e.key === 'ArrowDown'
        ? rows[(idx + 1) % rows.length]
        : rows[(idx - 1 + rows.length) % rows.length];
    next?.focus();
  };

  const renderRow = (
    item: OverflowMenuItem,
    path: string,
    index: number,
    inSub: boolean
  ) => {
    const Icon = item.icon;
    const key = keyOf(item);
    const asking = !!item.confirmLabel && confirming === key;
    const blocked = !!item.disabled || !!item.loading;
    const hasSub = !inSub && !!item.submenu && item.submenu.length > 0;
    const expanded = hasSub && activeSub?.key === key;
    return (
      <MenuRow
        key={key}
        aria-disabled={blocked || undefined}
        aria-haspopup={hasSub ? 'menu' : undefined}
        aria-expanded={hasSub ? expanded : undefined}
        title={item.disabled ? item.disabledReason : (item.title ?? item.label)}
        {...anchorFor(item, path, index)}
        onPointerEnter={(e) => {
          if (inSub) return cancelSubClose();
          if (hasSub) {
            cancelSubClose();
            if (e.pointerType === 'mouse' && !blocked)
              openSub(item, e.currentTarget);
          } else if (e.pointerType === 'mouse') closeSubSoon();
        }}
        onKeyDown={(e) => {
          if (hasSub && e.key === 'ArrowRight' && !blocked) {
            e.preventDefault();
            openSub(item, e.currentTarget);
            requestAnimationFrame(() => focusFirst(subRef.current));
          }
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (!hasSub) return run(item);
          if (blocked) return;
          openSub(item, e.currentTarget);
          // Keyboard activation (no pointer) moves focus into the side menu.
          if (e.detail === 0)
            requestAnimationFrame(() => focusFirst(subRef.current));
        }}
        className={expanded ? 'bg-slate-100' : ''}
        destructive={!!item.destructive || asking}
        icon={Icon}
        loading={item.loading}
        label={asking ? (item.confirmLabel ?? item.label) : item.label}
        hint={item.hint}
        description={item.description}
        checked={item.checked}
        hasSub={hasSub}
      />
    );
  };

  const menu =
    open && pos
      ? createPortal(
          <WidgetAccentScope>
            <MenuPanel
              ref={menuRef}
              look={look}
              aria-label={ariaLabel}
              data-click-outside-ignore="true"
              onKeyDown={onMenuKeyDown}
              style={{
                position: 'fixed',
                top: pos.top,
                left: pos.left,
                right: pos.right,
                width: 'max-content',
                minWidth: pos.minWidth,
                maxWidth: pos.maxWidth,
                maxHeight: pos.maxHeight,
                zIndex: Z_INDEX.popover,
              }}
            >
              {ordered.map((item, i) => renderRow(item, `${i + 1}`, i, false))}
              {footer}
            </MenuPanel>
          </WidgetAccentScope>,
          doc.body
        )
      : null;

  const subParent = activeSub
    ? ordered.find((item) => keyOf(item) === activeSub.key)
    : undefined;
  const subParentIndex = subParent ? ordered.indexOf(subParent) : -1;
  const submenu =
    activeSub && subParent?.submenu
      ? createPortal(
          <WidgetAccentScope>
            <MenuPanel
              ref={subRef}
              look={look}
              aria-label={subParent.label}
              data-click-outside-ignore="true"
              onPointerEnter={cancelSubClose}
              onKeyDown={onMenuKeyDown}
              style={{
                position: 'fixed',
                top: activeSub.top,
                left: activeSub.left,
                right: activeSub.right,
                width: 'max-content',
                minWidth: MENU_MIN_WIDTH,
                maxWidth: SUBMENU_WIDTH,
                maxHeight: activeSub.maxHeight,
                zIndex: Z_INDEX.popover,
              }}
            >
              {subParent.submenu.map((child, j) =>
                renderRow(child, `${subParentIndex + 1}-${j + 1}`, j, true)
              )}
            </MenuPanel>
          </WidgetAccentScope>,
          doc.body
        )
      : null;

  if (anchorPoint) {
    return (
      <>
        {menu}
        {submenu}
      </>
    );
  }

  return (
    <div ref={wrapperRef} className={stretch ? 'relative flex' : 'relative'}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        title={triggerTitle ?? (triggerContent == null ? ariaLabel : undefined)}
        {...triggerAnchor}
        data-testid={triggerTestId}
        onClick={(e) => {
          e.stopPropagation();
          setSub(null);
          setConfirming(null);
          setOpen((v) => !v);
        }}
        className={`inline-flex shrink-0 items-center justify-center transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary focus-visible:ring-offset-1 ${triggerClassName}`}
        style={
          triggerContent != null
            ? triggerStyle
            : {
                width: stretch ? 'min(32px, 9cqmin)' : 'min(36px, 10cqmin)',
                height: stretch ? undefined : 'min(36px, 10cqmin)',
                ...triggerStyle,
              }
        }
      >
        {triggerContent ?? (
          <TriggerIcon
            aria-hidden="true"
            style={{
              width: 'min(18px, 5cqmin)',
              height: 'min(18px, 5cqmin)',
              ...iconStyle,
            }}
          />
        )}
      </button>
      {menu}
      {submenu}
    </div>
  );
};
