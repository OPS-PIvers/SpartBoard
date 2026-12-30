import { Button } from '@/components/common/Button';
import { isImeComposing } from '@/utils/imeComposing';
import React, {
  useState,
  useRef,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import { openSelectMenu } from '@/utils/selectMenu';
import { useTranslation } from 'react-i18next';
import {
  X,
  Settings,
  Minus,
  Pencil,
  Camera,
  Maximize,
  Minimize2,
  Copy,
  Highlighter,
  LayoutTemplate,
  LayoutGrid,
  Lock,
  Pin,
  Link,
  Unlink,
  MoreHorizontal,
  Video,
} from 'lucide-react';

import {
  widgetRefRegistry,
  getWidgetOverride,
  setWidgetOverride,
  subscribeWidgetOverride,
} from './widgetRefRegistry';
import { getBoxSelection, useIsBoxSelected } from './boxSelectionStore';
import { setGroupDragPositions } from './groupDragPositions';
import { setAlignmentGuides } from './alignmentGuidesStore';
import {
  computeGuides,
  EMPTY_GUIDES,
  GUIDE_SNAP_PX,
  snapEdge,
  snapMove,
  type GuideRect,
} from '@/utils/alignmentGuides';
import { WidgetData, WidgetType, GlobalStyle, Path } from '@/types';
import { SNAP_LAYOUTS, SnapZone } from '@/config/snapLayouts';
import {
  resolveBaseTextScale,
  resolveWindowBackgroundHex,
} from '@/config/widgetAppearance';
import { POSITION_AWARE_WIDGETS } from '@/config/widgetDefaults';
import { calculateSnapBounds, SNAP_LAYOUT_CONSTANTS } from '@/utils/layoutMath';
import { isEscapeFromWidgetInput } from '@/utils/domHelpers';
import { getLocalIsoDate } from '@/utils/localDate';
import { needsUseStamp } from '@/utils/widgetUse';
import { auth } from '@/config/firebase';
import { clampWidgetToWorld, getWorldBounds } from '@/utils/zoomPanMath';
import { useScreenshot } from '@/hooks/useScreenshot';
import { useWindowSize } from '@/hooks/useWindowSize';
import {
  useDashboardActions,
  useDashboardCanvasSelector,
  useDashboardCanvasStateGetter,
} from '@/context/dashboardCanvasStore';
import { GlassCard } from './GlassCard';
import { WINDOW_RADIUS_PX } from '@/utils/windowRadius';
import { WidgetHostContext } from './WidgetHostContext';
import {
  WidgetPageAnnotationContext,
  type PageAnnotationHost,
} from './widgetPageAnnotation';
import {
  markSettingsClosedByGesture,
  consumeSettingsJustClosed,
} from '@/components/settings/settingsCloseSignal';
import { markSettingsOpenedLocally } from '@/components/settings/settingsOpenSignal';
import { useClickOutside } from '@/hooks/useClickOutside';
import { useHasOpenModal } from './modalStore';
import { AnnotationCanvas } from './AnnotationCanvas';
import { IconButton } from '@/components/common/IconButton';
import { WidgetAnnotateToolbar } from './WidgetAnnotateToolbar';
import { WIDGET_PALETTE } from '@/config/colors';
import { Z_INDEX } from '@/config/zIndex';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { useTourRunning } from '@/components/tours/tourState';
import { getWidgetMinSize, hasExplicitMinSize } from '@/config/widgetEnvelopes';
import {
  ConnectPickOverlay,
  ConnectionWidgetHighlight,
  ConnectToolbarButton,
  ConnectionBadge,
  ConnectionCloseWarning,
} from '@/components/connections/WidgetConnectionControls';
import { SectionLabel } from '@/components/common/SectionLabel';

const SCREENSHOT_BLACKLIST: WidgetType[] = ['webcam', 'embed'];

const GRID_COLS = 10;
const GRID_ROWS = 10;

const EMPTY_OCCUPIED_CELLS: ReadonlySet<string> = new Set();

const INTERACTIVE_ELEMENTS_SELECTOR =
  'button, input, textarea, select, canvas, iframe, label, a, summary, [role="button"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="switch"], .cursor-pointer, [contenteditable="true"]';

const SCROLLABLE_ELEMENTS_SELECTOR =
  '.overflow-y-auto, .overflow-auto, .overflow-x-auto, [data-scrollable="true"], [style*="overflow:auto"], [style*="overflow: auto"], [style*="overflow-y:auto"], [style*="overflow-y: auto"], [style*="overflow-x:auto"], [style*="overflow-x: auto"]';

const DRAG_BLOCKING_SELECTOR = `${INTERACTIVE_ELEMENTS_SELECTOR}, .resize-handle, [draggable="true"], [data-no-drag="true"]`;

const TOUCH_GESTURE_BLOCKING_SELECTOR = `${DRAG_BLOCKING_SELECTOR}, ${SCROLLABLE_ELEMENTS_SELECTOR}`;

const topOwnElementAt = (
  windowEl: HTMLElement | null,
  x: number,
  y: number
): Element | null => {
  const top = document
    .elementsFromPoint(x, y)
    .find(
      (el) =>
        !el.matches(
          '[data-inner-edge-strip], [data-corner-blocker], .resize-handle'
        )
    );
  return top && top !== windowEl && windowEl?.contains(top) ? top : null;
};

const ownControlOf = (
  windowEl: HTMLElement | null,
  el: Element | null | undefined
): HTMLElement | null => {
  const found = el?.closest<HTMLElement>(INTERACTIVE_ELEMENTS_SELECTOR) ?? null;
  return found && found !== windowEl && windowEl?.contains(found)
    ? found
    : null;
};

const focusOnMount = (el: HTMLElement | null) =>
  el?.focus({ preventScroll: true });

const GROUP_BRAND_RGB = '67, 86, 160';

const DRAG_CLICK_THRESHOLD_PX = 25;
const INVISIBLE_EDGE_PAD = 20;
const PINNED_TOOLTIP_SESSION_KEY = 'spart_pinned_tip_shown';
const PINNED_TOOLTIP_DURATION_MS = 3500;
const INNER_EDGE_PAD = 16;
const INNER_EDGE_CORNER_INSET = 24;
const RESIZE_PRIORITY_INSET = 16;
const RESIZE_TAP_SLOP_PX = 5;

interface DraggableWindowProps {
  widget: WidgetData;
  children: React.ReactNode;
  title: string;
  style?: React.CSSProperties;
  isSpotlighted?: boolean;
  skipCloseConfirmation?: boolean;
  headerActions?: React.ReactNode;
  globalStyle: GlobalStyle;
  alignmentGuides?: boolean;
}

const RESIZE_ARC_CORNER = 24;
const RESIZE_ARC_MIN_RADIUS = 12;
const RESIZE_ARC_INSET = 3.5;

const resizeArcPath = (cornerRadiusPx: number): string => {
  const outer = Math.max(cornerRadiusPx, RESIZE_ARC_MIN_RADIUS);
  const r = outer - RESIZE_ARC_INSET;
  const center = RESIZE_ARC_CORNER - outer;
  const point = (deg: number) => {
    const t = (deg * Math.PI) / 180;
    return `${(center + r * Math.cos(t)).toFixed(2)} ${(center + r * Math.sin(t)).toFixed(2)}`;
  };
  return `M ${point(12)} A ${r} ${r} 0 0 1 ${point(78)}`;
};

const ResizeHandleArc = ({
  cornerRadiusPx,
  className,
  style,
}: {
  cornerRadiusPx: number;
  className?: string;
  style?: React.CSSProperties;
}) => (
  <svg
    width="36"
    height="36"
    viewBox="0 0 36 36"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    style={style}
    aria-hidden="true"
    data-testid="resize-handle-arc"
  >
    <path
      d={resizeArcPath(cornerRadiusPx)}
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
    />
  </svg>
);

export interface KeyboardActionDetail {
  widgetId: string;
  key: string;
  shiftKey: boolean;
}

const collectGuideRects = (
  widgets: readonly WidgetData[],
  selfId: string,
  spotlightId: string | undefined
): GuideRect[] => {
  const rects: GuideRect[] = [];
  for (const w of widgets) {
    if (w.id === selfId || w.id === spotlightId) continue;
    if (w.minimized || w.maximized) continue;
    const el = widgetRefRegistry.get(w.id);
    if (!el || el.offsetWidth === 0) continue;
    const x = parseFloat(el.style.left);
    const y = parseFloat(el.style.top);
    const width = parseFloat(el.style.width);
    const height = parseFloat(el.style.height);
    if (![x, y, width, height].every(Number.isFinite)) continue;
    rects.push({ x, y, w: width, h: height });
  }
  return rects;
};

const MAX_BAR_REVEAL_PX = 56;
const MAX_BAR_HIDE_MS = 800;

export const DraggableWindow: React.FC<DraggableWindowProps> = ({
  widget,
  children,
  title,
  style,
  isSpotlighted = false,
  skipCloseConfirmation = false,
  headerActions,
  globalStyle,
  alignmentGuides = false,
}) => {
  const { t } = useTranslation();
  const { w: effectiveMinW, h: effectiveMinH } = getWidgetMinSize(widget.type);
  const renderMinW = hasExplicitMinSize(widget.type)
    ? effectiveMinW
    : undefined;
  const renderMinH = hasExplicitMinSize(widget.type)
    ? effectiveMinH
    : undefined;
  const {
    updateWidget,
    removeWidget,
    undoWidgets,
    duplicateWidget,
    bringToFront,
    addToast,
    resetWidgetSize,
    setSelectedWidgetId,
    updateWidgets,
    ungroupWidgets,
    setGroupBuildMode,
    setSelectedWidgetIds,
    recordWidgetSnapshot,
  } = useDashboardActions();
  const isSelectedWidget = useDashboardCanvasSelector(
    (s) => s.selectedWidgetId === widget.id
  );
  const isActiveBoardReadOnly = useDashboardCanvasSelector(
    (s) => s.isActiveBoardReadOnly
  );
  const zoom = useDashboardCanvasSelector((s) => s.zoom);
  const groupBuildMode = useDashboardCanvasSelector((s) => s.groupBuildMode);
  const getCanvasState = useDashboardCanvasStateGetter();

  const closeWidget = React.useCallback(() => {
    const boardId = getCanvasState().activeDashboard?.id;
    removeWidget(widget.id);
    addToast(t('widgetWindow.closedToast'), 'info', {
      label: t('widgetWindow.undo'),
      onClick: () => undoWidgets(boardId),
    });
  }, [removeWidget, addToast, t, undoWidgets, widget.id, getCanvasState]);

  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const hasOpenModal = useHasOpenModal();
  const showTools = isSelectedWidget && !hasOpenModal && !isActiveBoardReadOnly;

  const isInGroup = !!widget.groupId;
  const isGroupActive = useDashboardCanvasSelector(
    (s) =>
      !!widget.groupId &&
      (s.activeDashboard?.widgets.some(
        (w) => w.groupId === widget.groupId && w.id === s.selectedWidgetId
      ) ??
        false)
  );
  const isBoxSelected = useIsBoxSelected(widget.id);
  const isGroupBuildSelected = useDashboardCanvasSelector(
    (s) => s.groupBuildMode && s.selectedWidgetIds.includes(widget.id)
  );
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [tempTitle, setTempTitle] = useState(widget.customTitle ?? title);

  const [showSnapMenu, setShowSnapMenu] = useState(false);
  const windowSize = useWindowSize(showSnapMenu);
  const [snapPreviewZone, setSnapPreviewZone] = useState<
    SnapZone | 'maximize' | 'minimize' | null
  >(null);
  const snapPreviewZoneRef = useRef<SnapZone | 'maximize' | 'minimize' | null>(
    null
  );
  const [customGrid, setCustomGrid] = useState<{
    start: { col: number; row: number } | null;
    end: { col: number; row: number } | null;
    selecting: boolean;
  }>({ start: null, end: null, selecting: false });
  const customGridRef = useRef(customGrid);
  // eslint-disable-next-line react-hooks/refs -- intentional render-body ref sync (CLAUDE.md: "assign refs directly in render body"); react-hooks/refs v7 incorrectly cascades this as an error when any setState is called during render
  customGridRef.current = customGrid;
  const snapMenuDashboard = useDashboardCanvasSelector((s) =>
    showSnapMenu ? s.activeDashboard : null
  );
  const occupiedCells = useMemo(() => {
    if (!snapMenuDashboard) return EMPTY_OCCUPIED_CELLS;
    const set = new Set<string>();

    const { PADDING } = SNAP_LAYOUT_CONSTANTS;
    const safeWidth = Math.max(1, windowSize.width - PADDING * 2);
    const safeHeight = Math.max(1, windowSize.height - PADDING * 2);

    for (const w of snapMenuDashboard.widgets) {
      if (w.id === widget.id) continue;
      if (w.minimized || w.maximized) continue;

      const nx = (w.x - PADDING) / safeWidth;
      const ny = (w.y - PADDING) / safeHeight;
      const nr = (w.x + w.w - PADDING) / safeWidth;
      const nb = (w.y + w.h - PADDING) / safeHeight;

      const c0 = Math.max(
        0,
        Math.min(GRID_COLS - 1, Math.floor(nx * GRID_COLS))
      );
      const r0 = Math.max(
        0,
        Math.min(GRID_ROWS - 1, Math.floor(ny * GRID_ROWS))
      );
      const c1 = Math.max(
        0,
        Math.min(GRID_COLS - 1, Math.ceil(nr * GRID_COLS) - 1)
      );
      const r1 = Math.max(
        0,
        Math.min(GRID_ROWS - 1, Math.ceil(nb * GRID_ROWS) - 1)
      );

      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) set.add(`${c},${r}`);
      }
    }
    return set;
  }, [snapMenuDashboard, widget.id, windowSize]);

  const splitLayout = useMemo(
    () => SNAP_LAYOUTS.find((l) => l.id === 'split-half'),
    []
  );
  const leftHalfZone = useMemo(
    () => splitLayout?.zones.find((z) => z.id === 'left-half') ?? null,
    [splitLayout]
  );
  const rightHalfZone = useMemo(
    () => splitLayout?.zones.find((z) => z.id === 'right-half') ?? null,
    [splitLayout]
  );

  const gridLayout = useMemo(
    () => SNAP_LAYOUTS.find((l) => l.id === 'grid-2x2'),
    []
  );
  const topLeftZone = useMemo(
    () => gridLayout?.zones.find((z) => z.id === 'top-left') ?? null,
    [gridLayout]
  );
  const topRightZone = useMemo(
    () => gridLayout?.zones.find((z) => z.id === 'top-right') ?? null,
    [gridLayout]
  );
  const bottomLeftZone = useMemo(
    () => gridLayout?.zones.find((z) => z.id === 'bottom-left') ?? null,
    [gridLayout]
  );
  const bottomRightZone = useMemo(
    () => gridLayout?.zones.find((z) => z.id === 'bottom-right') ?? null,
    [gridLayout]
  );

  const verticalSplitLayout = useMemo(
    () => SNAP_LAYOUTS.find((l) => l.id === 'split-vertical'),
    []
  );
  const topHalfZone = useMemo(
    () => verticalSplitLayout?.zones.find((z) => z.id === 'top') ?? null,
    [verticalSplitLayout]
  );

  if (!showTools && showSnapMenu) {
    setShowSnapMenu(false);
    setSnapPreviewZone(null);
    // eslint-disable-next-line react-hooks/refs -- intentional render-body ref sync inside "adjust state while rendering" block; false positive from react-hooks/refs v7
    snapPreviewZoneRef.current = null;
  }

  const dragState = useRef<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);

  const [showMaxMenu, setShowMaxMenu] = useState(false);
  const maxMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showMaxMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!maxMenuRef.current?.contains(e.target as Node)) {
        setShowMaxMenu(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isEscapeFromWidgetInput(e)) return;
        e.stopPropagation();
        setShowMaxMenu(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [showMaxMenu]);
  const [isScreenRecording, setIsScreenRecording] = useState(false);
  useEffect(() => {
    const onState = (e: Event) => {
      const detail = (e as CustomEvent<{ isRecording?: boolean }>).detail;
      setIsScreenRecording(Boolean(detail?.isRecording));
    };
    window.addEventListener('spart-screen-record-state', onState);
    return () =>
      window.removeEventListener('spart-screen-record-state', onState);
  }, []);

  const [isAnnotating, setIsAnnotating] = useState(false);
  const [annotationColor, setAnnotationColor] = useState(
    widget.annotation?.color ?? WIDGET_PALETTE[0]
  );
  const [annotationWidth, _setAnnotationWidth] = useState(
    widget.annotation?.width ?? 4
  );
  const [pageAnnotationHost, setPageAnnotationHost] =
    useState<PageAnnotationHost | null>(null);
  const pageAnnotationValue = useMemo(
    () => ({
      isAnnotating,
      color: annotationColor,
      width: annotationWidth,
      setHost: setPageAnnotationHost,
    }),
    [isAnnotating, annotationColor, annotationWidth]
  );

  const windowRef = useRef<HTMLDivElement>(null);
  const stripPressRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = windowRef.current;
    if (el) widgetRefRegistry.set(widget.id, el);
    return () => {
      widgetRefRegistry.delete(widget.id);
      setWidgetOverride(widget.id, null);
    };
  }, [widget.id]);

  const activeGestureCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    return () => {
      activeGestureCleanupRef.current?.();
      activeGestureCleanupRef.current = null;
    };
  }, []);

  const overrideSubscribe = useCallback(
    (cb: () => void) => subscribeWidgetOverride(widget.id, cb),
    [widget.id]
  );
  const overrideSnapshot = useCallback(
    () => getWidgetOverride(widget.id),
    [widget.id]
  );
  const overrideServerSnapshot = useCallback(() => undefined, []);
  const override = useSyncExternalStore(
    overrideSubscribe,
    overrideSnapshot,
    overrideServerSnapshot
  );

  const menuRef = useRef<HTMLDivElement>(null);
  const toolbarFocusPendingRef = useRef(false);
  const snapMenuRef = useRef<HTMLDivElement>(null);
  const snapButtonRef = useRef<HTMLButtonElement>(null);
  const dragDistanceRef = useRef(0);

  const groupSiblingsRef = useRef<
    Array<{
      id: string;
      startX: number;
      startY: number;
      startW: number;
      startH: number;
      el: HTMLDivElement;
    }>
  >([]);
  const groupDragDeltaRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const groupDragActiveRef = useRef(false);

  const isCancellingTitleRef = useRef(false);

  const hasCommittedTitleRef = useRef(false);
  if (isEditingTitle) {
    // eslint-disable-next-line react-hooks/refs -- intentional render-body ref reset for stale-flag prevention (CLAUDE.md pattern); false positive from react-hooks/refs v7
    hasCommittedTitleRef.current = false;
    // A cancel flag left over from an Escape that fired no blur must not swallow this session's save.
    // eslint-disable-next-line react-hooks/refs -- same render-body ref reset as above
    isCancellingTitleRef.current = false;
  }

  const saveTitle = useCallback(() => {
    if (isCancellingTitleRef.current) {
      isCancellingTitleRef.current = false;
      return;
    }
    if (hasCommittedTitleRef.current) {
      return;
    }
    hasCommittedTitleRef.current = true;
    if (tempTitle.trim()) {
      updateWidget(widget.id, { customTitle: tempTitle.trim() });
    } else {
      updateWidget(widget.id, { customTitle: null });
      setTempTitle(title);
    }
    setIsEditingTitle(false);
  }, [tempTitle, title, widget.id, updateWidget]);

  const stateRef = useRef({ isEditingTitle, saveTitle });
  // eslint-disable-next-line react-hooks/refs -- intentional render-body ref sync for stale-closure prevention (CLAUDE.md pattern); false positive from react-hooks/refs v7
  stateRef.current = { isEditingTitle, saveTitle };

  const handleCloseTools = useCallback(() => {
    setSelectedWidgetId(null);
    const { isEditingTitle, saveTitle } = stateRef.current;
    if (isEditingTitle) {
      saveTitle();
    }
  }, [setSelectedWidgetId]);

  useClickOutside(menuRef, handleCloseTools, [windowRef, snapMenuRef]);
  useClickOutside(snapMenuRef, () => setShowSnapMenu(false));

  const contentRef = useRef<HTMLDivElement>(null);

  const innerEdgePointerRef = useRef<{ x: number; y: number } | null>(null);
  const innerEdgeRafRef = useRef<number | null>(null);
  const innerEdgeStripsCacheRef = useRef<NodeListOf<HTMLElement> | null>(null);

  const dateStr = getLocalIsoDate();
  const fileName = `Classroom-${widget.type.charAt(0).toUpperCase() + widget.type.slice(1)}-${dateStr}`;

  const handleScreenshotSuccess = useCallback(() => {
    addToast(t('widgetWindow.screenshotSaved'), 'success');
  }, [addToast, t]);

  const handleScreenshotError = useCallback(
    (err: unknown) => {
      console.error('Screenshot error:', err);
      addToast(t('widgetWindow.screenshotFailed'), 'error');
    },
    [addToast, t]
  );

  const { takeScreenshot, isFlashing, isCapturing } = useScreenshot(
    contentRef,
    fileName,
    {
      onSuccess: handleScreenshotSuccess,
      onError: handleScreenshotError,
    }
  );

  const isMaximized = widget.maximized ?? false;
  const [prevIsMaximized, setPrevIsMaximized] = useState(isMaximized);
  const [maxBarShown, setMaxBarShown] = useState(false);
  const tourRunning = useTourRunning();
  const maxBarVisible = maxBarShown || tourRunning;
  if (isMaximized !== prevIsMaximized) {
    setPrevIsMaximized(isMaximized);
    if (!isMaximized) {
      setShowMaxMenu(false);
      setMaxBarShown(false);
    }
  }
  useEffect(() => {
    if (!isMaximized) return;
    let hideTimer = 0;
    const onPointer = (e: PointerEvent) => {
      const inBar = maxMenuRef.current?.contains(e.target as Node) ?? false;
      if (e.clientY <= MAX_BAR_REVEAL_PX || inBar) {
        window.clearTimeout(hideTimer);
        hideTimer = 0;
        setMaxBarShown(true);
      } else if (!hideTimer) {
        hideTimer = window.setTimeout(() => {
          hideTimer = 0;
          setMaxBarShown(false);
        }, MAX_BAR_HIDE_MS);
      }
    };
    window.addEventListener('pointermove', onPointer);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.clearTimeout(hideTimer);
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [isMaximized]);
  const isLocked = (widget.isLocked ?? false) || isActiveBoardReadOnly;
  const isPinned = widget.isPinned ?? false;

  const [pinnedHover, setPinnedHover] = useState(false);
  const [pinnedHoverWasPinned, setPinnedHoverWasPinned] = useState(isPinned);
  if (pinnedHoverWasPinned !== isPinned) {
    setPinnedHoverWasPinned(isPinned);
    if (!isPinned && pinnedHover) setPinnedHover(false);
  }
  const [pinnedTooltipPos, setPinnedTooltipPos] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const pinnedTooltipTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const pinnedTooltipShownThisMountRef = useRef(false);

  const maybeShowPinnedTooltip = useCallback(
    (clientX: number, clientY: number) => {
      let alreadyShown: boolean;
      try {
        alreadyShown =
          sessionStorage.getItem(PINNED_TOOLTIP_SESSION_KEY) === 'true';
        if (!alreadyShown) {
          sessionStorage.setItem(PINNED_TOOLTIP_SESSION_KEY, 'true');
        }
      } catch {
        alreadyShown = pinnedTooltipShownThisMountRef.current;
      }
      if (alreadyShown) return;
      pinnedTooltipShownThisMountRef.current = true;

      setPinnedTooltipPos({ x: clientX, y: clientY });
      if (pinnedTooltipTimeoutRef.current) {
        clearTimeout(pinnedTooltipTimeoutRef.current);
      }
      pinnedTooltipTimeoutRef.current = setTimeout(() => {
        setPinnedTooltipPos(null);
        pinnedTooltipTimeoutRef.current = null;
      }, PINNED_TOOLTIP_DURATION_MS);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (pinnedTooltipTimeoutRef.current) {
        clearTimeout(pinnedTooltipTimeoutRef.current);
      }
    };
  }, []);

  const innerEdgeStripsActive =
    !isMaximized && !isAnnotating && !isPinned && !isLocked;

  const handleInnerEdgePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!innerEdgeStripsActive) return;
      innerEdgePointerRef.current = { x: e.clientX, y: e.clientY };
      if (innerEdgeRafRef.current !== null) return;
      innerEdgeRafRef.current = requestAnimationFrame(() => {
        innerEdgeRafRef.current = null;
        const pos = innerEdgePointerRef.current;
        if (!pos) return;
        let strips = innerEdgeStripsCacheRef.current;
        if (!strips || strips.length === 0) {
          strips =
            contentRef.current?.querySelectorAll<HTMLElement>(
              '[data-inner-edge-strip]'
            ) ?? null;
          innerEdgeStripsCacheRef.current = strips;
        }
        if (!strips || strips.length === 0) return;
        const windowEl = windowRef.current;
        const hasInteractiveBeneath =
          ownControlOf(windowEl, topOwnElementAt(windowEl, pos.x, pos.y)) !==
          null;
        strips.forEach((s) => {
          s.style.pointerEvents = hasInteractiveBeneath ? 'none' : 'auto';
        });
      });
    },
    [innerEdgeStripsActive]
  );

  useEffect(() => {
    innerEdgeStripsCacheRef.current = null;
    if (!innerEdgeStripsActive && innerEdgeRafRef.current !== null) {
      cancelAnimationFrame(innerEdgeRafRef.current);
      innerEdgeRafRef.current = null;
    }
  }, [innerEdgeStripsActive]);

  useEffect(() => {
    return () => {
      if (innerEdgeRafRef.current !== null) {
        cancelAnimationFrame(innerEdgeRafRef.current);
      }
    };
  }, []);
  const canScreenshot = !SCREENSHOT_BLACKLIST.includes(widget.type);

  const isFromPortaledOverlay = (e: React.PointerEvent): boolean => {
    const target =
      e.target instanceof Element
        ? e.target
        : ((e.target as Node).parentElement ?? null);
    return Boolean(target?.closest('[role="dialog"], [role="menu"]'));
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    toolbarFocusPendingRef.current = false;
    if (isFromPortaledOverlay(e)) return;
    if (groupBuildMode) {
      e.stopPropagation();
      e.preventDefault();
      setSelectedWidgetIds((prev) =>
        prev.includes(widget.id)
          ? prev.filter((id) => id !== widget.id)
          : [...prev, widget.id]
      );
      return;
    }
    bringToFront(widget.id);
    const targetEl =
      e.target instanceof Element ? e.target : (e.target as Node).parentElement;
    if (!targetEl?.closest('[contenteditable="true"]')) {
      const card = e.currentTarget as HTMLElement;
      card.dataset.pointerFocus = '';
      card.focus();
    }
  };

  const handleMaximizeToggle = useCallback(() => {
    if (isLocked) return;
    const newMaximized = !isMaximized;
    if (isPinned && newMaximized) return;
    updateWidget(widget.id, { maximized: newMaximized, flipped: false });
    if (newMaximized) {
      bringToFront(widget.id);
    }
  }, [isLocked, isPinned, isMaximized, widget.id, updateWidget, bringToFront]);

  const handleSnapToZone = useCallback(
    (zone: SnapZone) => {
      if (isLocked || isPinned) return;
      const { x, y, w, h } = calculateSnapBounds(zone);

      updateWidget(widget.id, {
        x,
        y,
        w,
        h,
        maximized: false, // Ensure we break out of maximize state
        minimized: false,
      });

      setShowSnapMenu(false);
      handleCloseTools();
    },
    [isLocked, isPinned, widget.id, updateWidget, handleCloseTools]
  );

  const getCellFromPointer = (
    e: React.PointerEvent,
    el: HTMLElement
  ): { col: number; row: number } => {
    const rect = el.getBoundingClientRect();
    const col = Math.max(
      0,
      Math.min(
        GRID_COLS - 1,
        Math.floor(((e.clientX - rect.left) / rect.width) * GRID_COLS)
      )
    );
    const row = Math.max(
      0,
      Math.min(
        GRID_ROWS - 1,
        Math.floor(((e.clientY - rect.top) / rect.height) * GRID_ROWS)
      )
    );
    return { col, row };
  };

  const handleCustomGridApply = useCallback(
    (
      start: { col: number; row: number },
      end: { col: number; row: number }
    ) => {
      const c0 = Math.min(start.col, end.col);
      const c1 = Math.max(start.col, end.col);
      const r0 = Math.min(start.row, end.row);
      const r1 = Math.max(start.row, end.row);
      const zone: SnapZone = {
        id: 'custom',
        x: c0 / GRID_COLS,
        y: r0 / GRID_ROWS,
        w: (c1 - c0 + 1) / GRID_COLS,
        h: (r1 - r0 + 1) / GRID_ROWS,
      };
      handleSnapToZone(zone);
      setCustomGrid({ start: null, end: null, selecting: false });
    },
    [handleSnapToZone]
  );

  const stampUse = () => {
    const uid = auth.currentUser?.uid;
    const now = Date.now();
    if (!uid || widget.transient || !needsUseStamp(widget.lastUse, uid, now)) {
      return;
    }
    updateWidget(
      widget.id,
      { lastUse: { uid, at: now } },
      { skipHistory: true }
    );
  };

  const focusToolbar = () => {
    toolbarFocusPendingRef.current = false;
    menuRef.current
      ?.querySelector<HTMLElement>('button')
      ?.focus({ preventScroll: true });
  };
  const cancelClose = () => {
    setShowConfirm(false);
    windowRef.current?.focus({ preventScroll: true });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    stampUse();
    const target = e.target as HTMLElement;
    const isInput =
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName || '') ||
      target?.isContentEditable;

    if (!(target instanceof Node && e.currentTarget.contains(target))) return;

    if (isInput) {
      if (e.key === 'Escape') {
        e.nativeEvent.stopImmediatePropagation();
        e.stopPropagation();
        target.blur();
      }
      return;
    }

    if (e.key === 'Escape' && !e.shiftKey && !e.altKey && !e.ctrlKey) {
      if (isLocked) {
        if (showConfirm) {
          e.preventDefault();
          e.stopPropagation();
          cancelClose();
        } else if (widget.flipped && !isActiveBoardReadOnly) {
          e.preventDefault();
          e.stopPropagation();
          updateWidget(widget.id, { flipped: false });
        } else if (isAnnotating) {
          e.preventDefault();
          e.stopPropagation();
          setIsAnnotating(false);
        }
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (showConfirm) {
        cancelClose();
      } else if (widget.flipped) {
        updateWidget(widget.id, { flipped: false });
      } else if (isAnnotating) {
        setIsAnnotating(false);
      } else {
        updateWidget(widget.id, { minimized: true, flipped: false });
      }
      return;
    }

    if (
      e.key === 'Enter' &&
      target === e.currentTarget &&
      target.matches(':focus-visible') &&
      !e.shiftKey &&
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !isActiveBoardReadOnly &&
      !groupBuildMode &&
      !hasOpenModal &&
      !isMaximized
    ) {
      e.preventDefault();
      if (showTools) {
        focusToolbar();
      } else {
        toolbarFocusPendingRef.current = true;
        setSelectedWidgetId(widget.id);
      }
      return;
    }

    if (e.key === 'Delete' && !e.shiftKey && !e.altKey && !e.ctrlKey) {
      if (isLocked) return;
      e.preventDefault();
      e.stopPropagation();
      if (skipCloseConfirmation) {
        closeWidget();
      } else {
        setShowConfirm(true);
        handleCloseTools();
      }
      return;
    }

    if (e.altKey) {
      switch (e.key.toLowerCase()) {
        case 's': // Settings
          if (isLocked) break;
          e.preventDefault();
          if (!widget.flipped) markSettingsOpenedLocally(widget.id);
          updateWidget(widget.id, { flipped: !widget.flipped });
          handleCloseTools();
          break;
        case 'd': // Draw tool — isLocked (not isActiveBoardReadOnly) because
          if (isLocked) break;
          e.preventDefault();
          setIsAnnotating((prev) => !prev);
          handleCloseTools();
          break;
        case 'm': // Maximize/Restore
          e.preventDefault();
          handleMaximizeToggle();
          break;
        case 'r': // Reset size
          if (isLocked || isPinned) break;
          e.preventDefault();
          resetWidgetSize(widget.id);
          break;
        case 'p': // Pin/Unpin position
          if (isLocked) break;
          e.preventDefault();
          e.stopPropagation();
          if (!isPinned) setShowSnapMenu(false);
          updateWidget(widget.id, { isPinned: !isPinned });
          handleCloseTools();
          break;
      }
    }
  };

  const clearLongPressTimer = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleDragStart = (e: React.PointerEvent) => {
    if (isFromPortaledOverlay(e)) return;
    if (isMaximized) return;
    if (isLocked || isPinned) return;

    const target = e.target as HTMLElement;
    const isInteractive = target.closest(DRAG_BLOCKING_SELECTOR);
    if (isInteractive) return;

    if (e.pointerType === 'touch' || e.pointerType === 'pen') {
      if (target.closest(SCROLLABLE_ELEMENTS_SELECTOR)) return;
    }

    if (isAnnotating) return;

    if ((e.pointerType === 'touch' || e.pointerType === 'pen') && !e.isPrimary)
      return;

    clearLongPressTimer();
    if (twoFingerLongPressTimer.current) {
      clearTimeout(twoFingerLongPressTimer.current);
      twoFingerLongPressTimer.current = null;
    }

    if (widget.flipped) {
      markSettingsClosedByGesture(widget.id);
      updateWidget(widget.id, { flipped: false });
    }

    e.preventDefault();

    setIsDragging(true);
    dragState.current = {
      x: widget.x,
      y: widget.y,
      w: resolvedW,
      h: resolvedH,
    };
    dragDistanceRef.current = 0;

    const boxIds = getBoxSelection();
    const isBoxDrag = boxIds.length > 1 && boxIds.includes(widget.id);
    const dashboardAtPointerDown = getCanvasState().activeDashboard;
    const boxGroupIds = new Set(
      isBoxDrag
        ? (dashboardAtPointerDown?.widgets ?? [])
            .filter((w) => boxIds.includes(w.id) && w.groupId)
            .map((w) => w.groupId)
        : []
    );
    const inBoxDrag = (w: WidgetData) =>
      boxIds.includes(w.id) || (!!w.groupId && boxGroupIds.has(w.groupId));
    const hasGroup = !!widget.groupId || isBoxDrag;
    if (hasGroup && dashboardAtPointerDown) {
      groupSiblingsRef.current = dashboardAtPointerDown.widgets
        .filter(
          (w) =>
            ((!!widget.groupId && w.groupId === widget.groupId) ||
              (isBoxDrag && inBoxDrag(w))) &&
            w.id !== widget.id &&
            !w.minimized &&
            !w.isLocked &&
            !w.isPinned
        )
        .map((w) => {
          const el = widgetRefRegistry.get(w.id);
          return el
            ? {
                id: w.id,
                startX: w.x,
                startY: w.y,
                startW: w.w,
                startH: w.h,
                el,
              }
            : null;
        })
        .filter(Boolean) as typeof groupSiblingsRef.current;
    } else {
      groupSiblingsRef.current = [];
    }

    const isGroupDrag = groupSiblingsRef.current.length > 0;
    groupDragActiveRef.current = isGroupDrag;
    if (isGroupDrag) recordWidgetSnapshot();

    const guideOthers =
      alignmentGuides && !hasGroup && dashboardAtPointerDown
        ? collectGuideRects(
            dashboardAtPointerDown.widgets,
            widget.id,
            dashboardAtPointerDown.settings?.spotlightWidgetId ?? undefined
          )
        : null;

    document.body.classList.add('is-dragging-widget');
    const initialMouseX = e.clientX;
    const initialMouseY = e.clientY;

    const targetElement = e.currentTarget as HTMLElement;
    try {
      targetElement.setPointerCapture(e.pointerId);
    } catch (_err) {
      console.warn('Failed to set pointer capture:', _err);
    }

    let dragAnimationFrame: number | null = null;

    activeGestureCleanupRef.current = () => {
      if (dragAnimationFrame !== null) {
        cancelAnimationFrame(dragAnimationFrame);
        dragAnimationFrame = null;
      }
      document.body.classList.remove('is-dragging-widget');
      if (guideOthers) setAlignmentGuides(EMPTY_GUIDES);
      if (groupSiblingsRef.current.length > 0) {
        for (const sib of groupSiblingsRef.current) {
          setWidgetOverride(sib.id, null);
        }
        groupSiblingsRef.current = [];
        groupDragDeltaRef.current = { x: 0, y: 0 };
        setGroupDragPositions(null);
      }
      groupDragActiveRef.current = false;
    };

    const onPointerMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== e.pointerId) return;

      if (moveEvent.pointerType === 'mouse' && moveEvent.buttons === 0) {
        onPointerUp(moveEvent);
        return;
      }

      if (dragAnimationFrame !== null) {
        cancelAnimationFrame(dragAnimationFrame);
      }

      dragAnimationFrame = requestAnimationFrame(() => {
        if (activeTouchCount.current > 1) {
          setSnapPreviewZone(null);
          snapPreviewZoneRef.current = null;
          if (guideOthers) setAlignmentGuides(EMPTY_GUIDES);
          return;
        }

        dragDistanceRef.current = Math.sqrt(
          Math.pow(moveEvent.clientX - initialMouseX, 2) +
            Math.pow(moveEvent.clientY - initialMouseY, 2)
        );

        if (!hasGroup) {
          const screenW = window.innerWidth;
          const screenH = window.innerHeight;
          const threshold = SNAP_LAYOUT_CONSTANTS.EDGE_THRESHOLD;

          const isLeftEdge = moveEvent.clientX <= threshold;
          const isRightEdge = moveEvent.clientX >= screenW - threshold;
          const isTopEdge = moveEvent.clientY <= threshold;
          const isBottomEdge = moveEvent.clientY >= screenH - threshold;

          let newZone: SnapZone | 'maximize' | 'minimize' | null = null;

          if (isLeftEdge && isTopEdge) {
            newZone = topLeftZone;
          } else if (isRightEdge && isTopEdge) {
            newZone = topRightZone;
          } else if (isLeftEdge && isBottomEdge) {
            newZone = bottomLeftZone;
          } else if (isRightEdge && isBottomEdge) {
            newZone = bottomRightZone;
          } else if (isLeftEdge) {
            newZone = leftHalfZone;
          } else if (isRightEdge) {
            newZone = rightHalfZone;
          } else if (isTopEdge) {
            newZone = topHalfZone;
          } else if (isBottomEdge) {
            newZone = 'minimize';
          }

          if (snapPreviewZoneRef.current !== newZone) {
            snapPreviewZoneRef.current = newZone;
            setSnapPreviewZone(newZone);
          }
        }

        const deltaX = (moveEvent.clientX - initialMouseX) / zoom;
        const deltaY = (moveEvent.clientY - initialMouseY) / zoom;

        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const guidesOn =
          !!guideOthers && !moveEvent.altKey && !snapPreviewZoneRef.current;
        const snapped = guidesOn
          ? snapMove(
              {
                x: widget.x + deltaX,
                y: widget.y + deltaY,
                w: resolvedW,
                h: resolvedH,
              },
              guideOthers,
              GUIDE_SNAP_PX / zoom
            )
          : { x: widget.x + deltaX, y: widget.y + deltaY };
        const { x: newX, y: newY } = clampWidgetToWorld(
          snapped.x,
          snapped.y,
          resolvedW,
          resolvedH,
          vw,
          vh
        );
        if (guideOthers) {
          setAlignmentGuides(
            guidesOn
              ? computeGuides(
                  { x: newX, y: newY, w: resolvedW, h: resolvedH },
                  guideOthers
                )
              : EMPTY_GUIDES
          );
        }

        if (!POSITION_AWARE_WIDGETS.has(widget.type) && windowRef.current) {
          windowRef.current.style.left = `${newX}px`;
          windowRef.current.style.top = `${newY}px`;
          if (dragState.current) {
            dragState.current.x = newX;
            dragState.current.y = newY;
          }
        } else if (groupDragActiveRef.current) {
          updateWidget(widget.id, { x: newX, y: newY }, { joinHistory: true });
        } else {
          updateWidget(widget.id, { x: newX, y: newY });
        }

        if (groupSiblingsRef.current.length > 0) {
          groupDragDeltaRef.current = { x: deltaX, y: deltaY };
          const live = new Map([[widget.id, { x: newX, y: newY }]]);
          for (const sib of groupSiblingsRef.current) {
            const { x: sibX, y: sibY } = clampWidgetToWorld(
              sib.startX + deltaX,
              sib.startY + deltaY,
              sib.startW,
              sib.startH,
              vw,
              vh
            );
            sib.el.style.left = `${sibX}px`;
            sib.el.style.top = `${sibY}px`;
            setWidgetOverride(sib.id, { x: sibX, y: sibY });
            live.set(sib.id, { x: sibX, y: sibY });
          }
          setGroupDragPositions(live);
        }
      });
    };

    const onPointerUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== e.pointerId) return;

      if (dragAnimationFrame !== null) {
        cancelAnimationFrame(dragAnimationFrame);
      }

      setIsDragging(false);
      document.body.classList.remove('is-dragging-widget');
      if (guideOthers) setAlignmentGuides(EMPTY_GUIDES);
      targetElement.removeEventListener('pointermove', onPointerMove);
      targetElement.removeEventListener('pointerup', onPointerUp);
      targetElement.removeEventListener('pointercancel', onPointerUp);
      targetElement.removeEventListener(
        'lostpointercapture',
        onLostPointerCapture
      );

      try {
        if (targetElement.hasPointerCapture(e.pointerId)) {
          targetElement.releasePointerCapture(e.pointerId);
        }
      } catch (_err) {
        // Ignore capture release errors
      }

      const finalSnapZone = snapPreviewZoneRef.current;
      if (finalSnapZone) {
        if (finalSnapZone === 'maximize') {
          handleMaximizeToggle();
        } else if (finalSnapZone === 'minimize') {
          updateWidget(widget.id, { minimized: true, flipped: false });
          handleCloseTools();
        } else {
          handleSnapToZone(finalSnapZone);
        }
        setSnapPreviewZone(null);
        snapPreviewZoneRef.current = null;
      } else {
        if (
          !POSITION_AWARE_WIDGETS.has(widget.type) &&
          dragState.current &&
          (dragState.current.x !== widget.x || dragState.current.y !== widget.y)
        ) {
          const finalPos = { x: dragState.current.x, y: dragState.current.y };
          if (groupDragActiveRef.current) {
            updateWidget(widget.id, finalPos, { joinHistory: true });
          } else {
            updateWidget(widget.id, finalPos);
          }
        }
      }

      if (groupSiblingsRef.current.length > 0) {
        const { x: deltaX, y: deltaY } = groupDragDeltaRef.current;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        updateWidgets(
          groupSiblingsRef.current.map((sib) => {
            const c = clampWidgetToWorld(
              sib.startX + deltaX,
              sib.startY + deltaY,
              sib.startW,
              sib.startH,
              vw,
              vh
            );
            return { id: sib.id, changes: { x: c.x, y: c.y } };
          }),
          { joinHistory: true }
        );
        for (const sib of groupSiblingsRef.current) {
          setWidgetOverride(sib.id, null);
        }
        groupSiblingsRef.current = [];
        groupDragDeltaRef.current = { x: 0, y: 0 };
        setGroupDragPositions(null);
      }
      groupDragActiveRef.current = false;

      activeGestureCleanupRef.current = null;
    };

    const onLostPointerCapture = (lostEvent: PointerEvent) => {
      if (lostEvent.pointerId !== e.pointerId) return;
      onPointerUp(lostEvent);
    };

    targetElement.addEventListener('pointermove', onPointerMove);
    targetElement.addEventListener('pointerup', onPointerUp);
    targetElement.addEventListener('pointercancel', onPointerUp);
    targetElement.addEventListener('lostpointercapture', onLostPointerCapture);
  };

  const controlUnderStrip = (x: number, y: number): HTMLElement | null => {
    const windowEl = windowRef.current;
    const top = topOwnElementAt(windowEl, x, y);
    const start = top?.matches('iframe, canvas') ? top.parentElement : top;
    const control = ownControlOf(windowEl, start);
    return control?.isContentEditable ? null : control;
  };

  const handleInnerDragStart = (e: React.PointerEvent<HTMLElement>) => {
    const control = controlUnderStrip(e.clientX, e.clientY);
    stripPressRef.current = control;
    if (control) return;
    handleDragStart(e);
  };

  const handleSurfaceDragStart = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-inner-edge-strip]')) return;
    handleDragStart(e);
  };

  const handleInnerStripClick = (e: React.MouseEvent<HTMLElement>) => {
    const control = controlUnderStrip(e.clientX, e.clientY);
    if (!control || control !== stripPressRef.current) return;
    e.stopPropagation();
    if (control.matches(':disabled')) return;
    control.focus({ preventScroll: true });
    if (control instanceof HTMLSelectElement) {
      openSelectMenu(control);
      return;
    }
    control.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        clientX: e.clientX,
        clientY: e.clientY,
      })
    );
  };

  const handleResizeStart = (
    e: React.PointerEvent,
    direction: string,
    force = false
  ) => {
    stripPressRef.current = null;
    if (isMaximized) return;
    if (isLocked || isPinned) return;
    if (widget.groupId) {
      stripPressRef.current = controlUnderStrip(e.clientX, e.clientY);
      return;
    }

    const windowEl = windowRef.current;
    let inPriorityZone = false;
    if (windowEl) {
      const rect = windowEl.getBoundingClientRect();
      const eastOk =
        !direction.includes('e') ||
        e.clientX >= rect.right - RESIZE_PRIORITY_INSET;
      const westOk =
        !direction.includes('w') ||
        e.clientX <= rect.left + RESIZE_PRIORITY_INSET;
      const southOk =
        !direction.includes('s') ||
        e.clientY >= rect.bottom - RESIZE_PRIORITY_INSET;
      const northOk =
        !direction.includes('n') ||
        e.clientY <= rect.top + RESIZE_PRIORITY_INSET;
      inPriorityZone = eastOk && westOk && southOk && northOk;
    }
    const gripIsVisible = direction === 'se';
    if (!force && !(inPriorityZone && gripIsVisible)) {
      stripPressRef.current = controlUnderStrip(e.clientX, e.clientY);
    }

    e.stopPropagation();
    e.preventDefault();

    clearLongPressTimer();
    if (twoFingerLongPressTimer.current) {
      clearTimeout(twoFingerLongPressTimer.current);
      twoFingerLongPressTimer.current = null;
    }

    const closeSettings = () => {
      if (!widget.flipped) return;
      markSettingsClosedByGesture(widget.id);
      updateWidget(widget.id, { flipped: false });
    };
    if (!stripPressRef.current) closeSettings();

    setIsResizing(true);
    dragState.current = {
      x: widget.x,
      y: widget.y,
      w: resolvedW,
      h: resolvedH,
    };

    document.body.classList.add('is-dragging-widget');
    const startW = resolvedW;
    const startH = resolvedH;
    const startX = e.clientX;
    const startY = e.clientY;
    const startPosX = widget.x;
    const startPosY = widget.y;
    let hasMoved = false;

    const resizeDashboard = alignmentGuides
      ? getCanvasState().activeDashboard
      : null;
    const guideOthers = resizeDashboard
      ? collectGuideRects(
          resizeDashboard.widgets,
          widget.id,
          resizeDashboard.settings?.spotlightWidgetId ?? undefined
        )
      : null;
    const guideEdges = {
      x: direction.includes('e')
        ? ('end' as const)
        : direction.includes('w')
          ? ('start' as const)
          : null,
      y: direction.includes('s')
        ? ('end' as const)
        : direction.includes('n')
          ? ('start' as const)
          : null,
    };

    const targetElement = e.currentTarget as HTMLElement;
    try {
      targetElement.setPointerCapture(e.pointerId);
    } catch (_err) {
      console.warn('Failed to set pointer capture:', _err);
    }

    let resizeAnimationFrame: number | null = null;

    activeGestureCleanupRef.current = () => {
      if (resizeAnimationFrame !== null) {
        cancelAnimationFrame(resizeAnimationFrame);
        resizeAnimationFrame = null;
      }
      document.body.classList.remove('is-dragging-widget');
      if (guideOthers) setAlignmentGuides(EMPTY_GUIDES);
    };

    const onPointerMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== e.pointerId) return;

      if (moveEvent.pointerType === 'mouse' && moveEvent.buttons === 0) {
        onPointerUp(moveEvent);
        return;
      }

      if (stripPressRef.current) {
        const travel = Math.hypot(
          moveEvent.clientX - startX,
          moveEvent.clientY - startY
        );
        if (travel < RESIZE_TAP_SLOP_PX) return;
        stripPressRef.current = null;
        closeSettings();
      }

      hasMoved = true;

      if (resizeAnimationFrame !== null) {
        cancelAnimationFrame(resizeAnimationFrame);
      }

      resizeAnimationFrame = requestAnimationFrame(() => {
        let dx = (moveEvent.clientX - startX) / zoom;
        let dy = (moveEvent.clientY - startY) / zoom;
        const guidesOn = !!guideOthers && !moveEvent.altKey;
        if (guidesOn) {
          const th = GUIDE_SNAP_PX / zoom;
          if (guideEdges.x === 'end') {
            const edge = startPosX + startW + dx;
            dx += snapEdge(edge, 'x', guideOthers, th) - edge;
          } else if (guideEdges.x === 'start') {
            const edge = startPosX + dx;
            dx += snapEdge(edge, 'x', guideOthers, th) - edge;
          }
          if (guideEdges.y === 'end') {
            const edge = startPosY + startH + dy;
            dy += snapEdge(edge, 'y', guideOthers, th) - edge;
          } else if (guideEdges.y === 'start') {
            const edge = startPosY + dy;
            dy += snapEdge(edge, 'y', guideOthers, th) - edge;
          }
        }

        let newW = startW;
        let newH = startH;
        let newX = startPosX;
        let newY = startPosY;

        if (direction.includes('e')) {
          newW = Math.max(effectiveMinW, startW + dx);
        }
        if (direction.includes('w')) {
          const potentialW = startW - dx;
          if (potentialW >= effectiveMinW) {
            newW = potentialW;
            newX = startPosX + dx;
          }
        }
        if (direction.includes('s')) {
          newH = Math.max(effectiveMinH, startH + dy);
        }
        if (direction.includes('n')) {
          const potentialH = startH - dy;
          if (potentialH >= effectiveMinH) {
            newH = potentialH;
            newY = startPosY + dy;
          }
        }

        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const clamped = clampWidgetToWorld(newX, newY, newW, newH, vw, vh);
        if (direction.includes('w')) newW -= clamped.x - newX;
        if (direction.includes('n')) newH -= clamped.y - newY;
        newX = clamped.x;
        newY = clamped.y;
        const wb = getWorldBounds(vw, vh);
        const availableW = Math.max(0, wb.maxX - newX);
        const availableH = Math.max(0, wb.maxY - newY);
        newW = Math.max(
          Math.min(effectiveMinW, availableW),
          Math.min(newW, availableW)
        );
        newH = Math.max(
          Math.min(effectiveMinH, availableH),
          Math.min(newH, availableH)
        );
        if (guideOthers) {
          setAlignmentGuides(
            guidesOn
              ? computeGuides(
                  { x: newX, y: newY, w: newW, h: newH },
                  guideOthers,
                  guideEdges
                )
              : EMPTY_GUIDES
          );
        }

        if (!POSITION_AWARE_WIDGETS.has(widget.type) && windowRef.current) {
          windowRef.current.style.width = `${newW}px`;
          windowRef.current.style.height = `${newH}px`;
          windowRef.current.style.left = `${newX}px`;
          windowRef.current.style.top = `${newY}px`;
          if (dragState.current) {
            dragState.current.w = newW;
            dragState.current.h = newH;
            dragState.current.x = newX;
            dragState.current.y = newY;
          }
        } else {
          updateWidget(widget.id, {
            w: newW,
            h: newH,
            x: newX,
            y: newY,
          });
        }
      });
    };

    const onPointerUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== e.pointerId) return;

      if (resizeAnimationFrame !== null) {
        cancelAnimationFrame(resizeAnimationFrame);
      }

      setIsResizing(false);
      document.body.classList.remove('is-dragging-widget');
      if (guideOthers) setAlignmentGuides(EMPTY_GUIDES);
      targetElement.removeEventListener('pointermove', onPointerMove);
      targetElement.removeEventListener('pointerup', onPointerUp);
      targetElement.removeEventListener('pointercancel', onPointerUp);
      targetElement.removeEventListener(
        'lostpointercapture',
        onLostPointerCapture
      );

      try {
        if (targetElement.hasPointerCapture(e.pointerId)) {
          targetElement.releasePointerCapture(e.pointerId);
        }
      } catch (_err) {
        // Ignore capture release errors
      }

      if (
        !POSITION_AWARE_WIDGETS.has(widget.type) &&
        dragState.current &&
        hasMoved &&
        (dragState.current.w !== widget.w ||
          dragState.current.h !== widget.h ||
          dragState.current.x !== widget.x ||
          dragState.current.y !== widget.y)
      ) {
        updateWidget(widget.id, {
          w: dragState.current.w,
          h: dragState.current.h,
          x: dragState.current.x,
          y: dragState.current.y,
        });
      }

      activeGestureCleanupRef.current = null;
    };

    const onLostPointerCapture = (lostEvent: PointerEvent) => {
      if (lostEvent.pointerId !== e.pointerId) return;
      onPointerUp(lostEvent);
    };

    targetElement.addEventListener('pointermove', onPointerMove);
    targetElement.addEventListener('pointerup', onPointerUp);
    targetElement.addEventListener('pointercancel', onPointerUp);
    targetElement.addEventListener('lostpointercapture', onLostPointerCapture);
  };

  const resizeCornerRadiusPx = parseFloat(
    WINDOW_RADIUS_PX[globalStyle.windowBorderRadius] ?? WINDOW_RADIUS_PX['2xl']
  );
  const transparency = isSpotlighted
    ? 1
    : (widget.transparency ?? globalStyle.windowTransparency);
  const isSelected =
    !isMaximized && (showTools || isDragging || isResizing || widget.flipped);

  const handleWidgetClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (groupBuildMode) return;
    const target = e.target as HTMLElement;
    const isInteractive = target.closest(INTERACTIVE_ELEMENTS_SELECTOR);
    if (isInteractive) return;
    if (target.closest('[data-no-drag="true"]')) return;

    if (!isEditingTitle && dragDistanceRef.current < DRAG_CLICK_THRESHOLD_PX) {
      if (showTools) {
        handleCloseTools();
      } else {
        setSelectedWidgetId(widget.id);
      }
    }
    dragDistanceRef.current = 0;
  };

  const [snapMenuStyle, setSnapMenuStyle] = useState<React.CSSProperties>({
    position: 'fixed',
    visibility: 'hidden',
  });

  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({
    position: 'fixed',
    visibility: 'hidden',
  });

  const onToolbarShown = useEffectEvent(() => {
    if (toolbarFocusPendingRef.current) focusToolbar();
  });
  const toolbarShown = showTools && menuStyle.visibility === 'visible';
  useEffect(() => {
    if (toolbarShown) onToolbarShown();
  }, [toolbarShown]);

  const updatePositionRef = useRef<(() => void) | null>(null);

  const toolbarReservationRef = useRef<{
    side: 'above' | 'below';
    height: number;
    gap: number;
  } | null>(null);

  useLayoutEffect(() => {
    if (showTools && windowRef.current) {
      const updatePosition = () => {
        const rect = windowRef.current?.getBoundingClientRect();
        const menuEl = menuRef.current;
        if (!rect || !menuEl) return;

        if (isMaximized) {
          setMenuStyle({
            position: 'fixed',
            top: '24px',
            right: '24px',
            zIndex: Z_INDEX.toolMenu,
            visibility: 'visible',
          });
          return;
        }

        const MARGIN = 8;
        const menuHeight = menuEl.offsetHeight;
        const menuWidth = menuEl.offsetWidth;

        const effectiveLeft = rect.left;
        const effectiveTop = rect.top;
        const effectiveWidth = rect.width;
        const effectiveHeight = rect.height;
        const effectiveBottom = effectiveTop + effectiveHeight;

        const reservation = toolbarReservationRef.current;
        const reservedAbove =
          reservation?.side === 'above'
            ? reservation.height + reservation.gap
            : 0;
        const reservedBelow =
          reservation?.side === 'below'
            ? reservation.height + reservation.gap
            : 0;
        const spaceAbove = effectiveTop - reservedAbove;
        const spaceBelow = window.innerHeight - effectiveBottom - reservedBelow;
        const needed = menuHeight + MARGIN;
        const fitsAbove = spaceAbove >= needed;
        const fitsBelow = spaceBelow >= needed;
        let showBelow: boolean;
        if (reservation?.side === 'above') {
          showBelow = fitsBelow || (!fitsAbove && spaceBelow >= spaceAbove);
        } else if (reservation?.side === 'below') {
          showBelow = !fitsAbove && (fitsBelow || spaceBelow >= spaceAbove);
        } else {
          showBelow = !fitsAbove && spaceBelow >= spaceAbove;
        }
        const rawTopPos = showBelow
          ? effectiveBottom + reservedBelow + MARGIN
          : effectiveTop - reservedAbove - menuHeight - MARGIN;
        const clampedTop = Math.max(
          MARGIN,
          Math.min(rawTopPos, window.innerHeight - menuHeight - MARGIN)
        );

        const idealLeft = effectiveLeft + effectiveWidth / 2 - menuWidth / 2;
        const clampedLeft = Math.max(
          MARGIN,
          Math.min(idealLeft, window.innerWidth - menuWidth - MARGIN)
        );

        setMenuStyle({
          position: 'fixed',
          top: clampedTop,
          left: clampedLeft,
          zIndex: Z_INDEX.toolMenu,
          visibility: 'visible',
        });
      };

      updatePositionRef.current = updatePosition;
      updatePosition();
      window.addEventListener('resize', updatePosition);
      return () => {
        updatePositionRef.current = null;
        window.removeEventListener('resize', updatePosition);
      };
    } else {
      setMenuStyle({ position: 'fixed', visibility: 'hidden' });
    }
    return undefined;
  }, [
    showTools,
    widget.x,
    widget.y,
    widget.w,
    widget.h,
    widget.flipped,
    widget.customTitle,
    isMaximized,
    zoom,
    isEditingTitle,
    title,
  ]);

  const updateSnapMenuPositionRef = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    if (showSnapMenu && snapButtonRef.current) {
      const updatePosition = () => {
        const buttonRect = snapButtonRef.current?.getBoundingClientRect();
        const menuEl = snapMenuRef.current;
        if (!buttonRect || !menuEl) return;

        const MARGIN = 8;
        const menuHeight = menuEl.offsetHeight;
        const menuWidth = menuEl.offsetWidth;

        const idealTop = buttonRect.bottom + 8;
        const idealLeft =
          buttonRect.left + buttonRect.width / 2 - menuWidth / 2;

        const spaceBelow = window.innerHeight - buttonRect.bottom;
        const spaceAbove = buttonRect.top;

        let clampedTop = idealTop;
        if (spaceBelow < menuHeight + MARGIN && spaceAbove > spaceBelow) {
          clampedTop = buttonRect.top - menuHeight - 8;
        }

        clampedTop = Math.max(
          MARGIN,
          Math.min(clampedTop, window.innerHeight - menuHeight - MARGIN)
        );

        const clampedLeft = Math.max(
          MARGIN,
          Math.min(idealLeft, window.innerWidth - menuWidth - MARGIN)
        );

        setSnapMenuStyle({
          position: 'fixed',
          top: clampedTop,
          left: clampedLeft,

          visibility: 'visible',
        });
      };

      updateSnapMenuPositionRef.current = updatePosition;
      updatePosition();
      window.addEventListener('resize', updatePosition);
      return () => {
        updateSnapMenuPositionRef.current = null;
        window.removeEventListener('resize', updatePosition);
      };
    } else {
      setSnapMenuStyle({ position: 'fixed', visibility: 'hidden' });
    }
    return undefined;
  }, [showSnapMenu]);

  useEffect(() => {
    if (!showSnapMenu) return;
    const handlePan = () => updateSnapMenuPositionRef.current?.();
    window.addEventListener('board-pan', handlePan);
    return () => window.removeEventListener('board-pan', handlePan);
  }, [showSnapMenu]);

  useEffect(() => {
    if (!showTools) return;
    const handlePan = () => updatePositionRef.current?.();
    window.addEventListener('board-pan', handlePan);
    return () => window.removeEventListener('board-pan', handlePan);
  }, [showTools]);

  useEffect(() => {
    const widgetId = widget.id;
    const handleReservation = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          widgetId: string;
          side: 'above' | 'below' | null;
          height?: number;
          gap?: number;
        }>
      ).detail;
      if (!detail || detail.widgetId !== widgetId) return;
      const next =
        detail.side === null
          ? null
          : {
              side: detail.side,
              height: detail.height ?? 0,
              gap: detail.gap ?? 0,
            };
      const current = toolbarReservationRef.current;
      const unchanged =
        (current === null && next === null) ||
        (current !== null &&
          next !== null &&
          current.side === next.side &&
          current.height === next.height &&
          current.gap === next.gap);
      if (unchanged) return;
      toolbarReservationRef.current = next;
      updatePositionRef.current?.();
    };
    window.addEventListener('widget-toolbar-reservation', handleReservation);
    return () => {
      window.removeEventListener(
        'widget-toolbar-reservation',
        handleReservation
      );
    };
  }, [widget.id]);

  useEffect(() => {
    const handleCustomKeyboard = (e: Event) => {
      const { widgetId, key, shiftKey } = (
        e as CustomEvent<KeyboardActionDetail>
      ).detail;
      if (widgetId !== widget.id || shiftKey) return;

      if (key === 'Escape') {
        if (showConfirm) {
          setShowConfirm(false);
        } else if (!consumeSettingsJustClosed(widget.id)) {
          if (widget.flipped && !isActiveBoardReadOnly) {
            updateWidget(widget.id, { flipped: false });
          } else if (isAnnotating) {
            setIsAnnotating(false);
          } else if (!isLocked) {
            updateWidget(widget.id, { minimized: true, flipped: false });
            addToast(t('widgetWindow.minimizedToast'), 'info', {
              label: t('widgetWindow.undo'),
              onClick: () => updateWidget(widget.id, { minimized: false }),
            });
          }
        }
      } else if (key === 'Pin') {
        if (!isLocked) {
          const nextPinned = !isPinned;
          if (nextPinned) setShowSnapMenu(false);
          updateWidget(widget.id, { isPinned: nextPinned });
          handleCloseTools();
        }
      } else if (key === 'Delete') {
        if (!isLocked) {
          if (skipCloseConfirmation) {
            closeWidget();
          } else {
            setShowConfirm(true);
            handleCloseTools();
          }
        }
      }
    };

    window.addEventListener('widget-keyboard-action', handleCustomKeyboard);
    return () =>
      window.removeEventListener(
        'widget-keyboard-action',
        handleCustomKeyboard
      );
  }, [
    closeWidget,
    widget.id,
    widget.flipped,
    showConfirm,
    isAnnotating,
    isActiveBoardReadOnly,
    isLocked,
    isPinned,
    skipCloseConfirmation,
    removeWidget,
    updateWidget,
    handleCloseTools,
    addToast,
    t,
  ]);

  const twoFingerLongPressTimer = useRef<NodeJS.Timeout | null>(null);
  const longPressTimer = useRef<NodeJS.Timeout | null>(null);
  const longPressStartPos = useRef<{ x: number; y: number } | null>(null);
  const longPressMoved = useRef(0);
  const activeTouchCount = useRef(0);

  const isUnmountedRef = useRef(false);
  useEffect(() => {
    return () => {
      isUnmountedRef.current = true;
    };
  }, []);

  const handleWidgetPointerDown = (e: React.PointerEvent) => {
    if (isFromPortaledOverlay(e)) return;
    stampUse();
    if (e.pointerType !== 'mouse') {
      activeTouchCount.current++;

      const target = e.target as HTMLElement;
      if (target.closest(TOUCH_GESTURE_BLOCKING_SELECTOR)) return;

      if (activeTouchCount.current === 2) {
        clearLongPressTimer();
        twoFingerLongPressTimer.current = setTimeout(() => {
          twoFingerLongPressTimer.current = null;
          if (isUnmountedRef.current) return;
          if (activeTouchCount.current >= 2) {
            setIsAnnotating((prev) => !prev);
            handleCloseTools();
          }
        }, 600);
      }

      if (activeTouchCount.current === 1) {
        longPressStartPos.current = { x: e.clientX, y: e.clientY };
        longPressMoved.current = 0;
        longPressTimer.current = setTimeout(() => {
          longPressTimer.current = null;
          if (isUnmountedRef.current) return;
          const LONG_PRESS_MOVE_TOLERANCE_PX = 15;
          if (
            activeTouchCount.current === 1 &&
            longPressMoved.current < LONG_PRESS_MOVE_TOLERANCE_PX
          ) {
            if (canScreenshot && !isCapturing) {
              void takeScreenshot();
              handleCloseTools();
            }
          }
        }, 600);
      }
    }
  };

  const handleWidgetPointerMove = (e: React.PointerEvent) => {
    if (
      (e.pointerType === 'touch' || e.pointerType === 'pen') &&
      longPressTimer.current &&
      longPressStartPos.current
    ) {
      const dx = e.clientX - longPressStartPos.current.x;
      const dy = e.clientY - longPressStartPos.current.y;
      longPressMoved.current = Math.sqrt(dx * dx + dy * dy);
    }
  };

  const handleWidgetPointerUp = () => {
    activeTouchCount.current = Math.max(0, activeTouchCount.current - 1);
    clearLongPressTimer();
    if (activeTouchCount.current < 2 && twoFingerLongPressTimer.current) {
      clearTimeout(twoFingerLongPressTimer.current);
      twoFingerLongPressTimer.current = null;
    }
  };

  /* eslint-disable react-hooks/refs */
  const shouldUseDragState =
    (isDragging || isResizing) &&
    !POSITION_AWARE_WIDGETS.has(widget.type) &&
    dragState.current;

  const universalStyleClasses = widget.fontFamily
    ? `font-${widget.fontFamily}`
    : '';

  const rawW =
    shouldUseDragState && dragState.current
      ? dragState.current.w
      : (override?.w ?? widget.w);
  const rawH =
    shouldUseDragState && dragState.current
      ? dragState.current.h
      : (override?.h ?? widget.h);
  const resolvedW =
    renderMinW !== undefined ? Math.max(renderMinW, rawW) : rawW;
  const resolvedH =
    renderMinH !== undefined ? Math.max(renderMinH, rawH) : rawH;

  const content = (
    <GlassCard
      globalStyle={globalStyle}
      ref={windowRef}
      tabIndex={0}
      role="group"
      aria-label={widget.customTitle ?? title}
      data-widget-id={widget.id}
      data-draggable-window=""
      {...tourAttr('widget.window', widget.id, widget.type)}
      onPointerDown={handlePointerDown}
      onClick={handleWidgetClick}
      onKeyDown={handleKeyDown}
      onBlur={(e) => {
        if (e.target === e.currentTarget)
          delete e.currentTarget.dataset.pointerFocus;
      }}
      onPointerDownCapture={handleWidgetPointerDown}
      onPointerMoveCapture={handleWidgetPointerMove}
      onPointerUpCapture={handleWidgetPointerUp}
      onPointerCancelCapture={handleWidgetPointerUp}
      onContextMenu={(e) => e.preventDefault()}
      transparency={transparency}
      disableBlur={isDragging || isResizing}
      selected={isSelected}
      cornerRadius={isMaximized ? 'none' : undefined}
      className={`absolute select-none widget group focus-visible:outline-2 focus-visible:outline-blue-500 data-pointer-focus:outline-none! ${
        isMaximized
          ? 'border-none shadow-none! outline-none!'
          : 'focus-visible:outline-offset-2'
      } ${isGroupActive || isGroupBuildSelected ? 'ring-2 ring-brand-blue-light/60' : ''}`}
      bgHex={resolveWindowBackgroundHex(widget.backgroundColor)}
      style={{
        left: isMaximized
          ? 0
          : shouldUseDragState && dragState.current
            ? dragState.current.x
            : (override?.x ?? widget.x),
        top: isMaximized
          ? 0
          : shouldUseDragState && dragState.current
            ? dragState.current.y
            : (override?.y ?? widget.y),
        width: isMaximized ? '100vw' : resolvedW,
        height: isMaximized ? '100vh' : resolvedH,
        /* eslint-enable react-hooks/refs */
        zIndex: isMaximized ? Z_INDEX.maximized : widget.z,
        display: 'flex',
        flexDirection: 'column',
        containerType: 'size',
        opacity: widget.minimized ? 0 : 1,
        pointerEvents: widget.minimized ? 'none' : 'auto',
        touchAction: 'none', // Critical for preventing scroll interference
        ...style, // Merge custom styles
      }}
    >
      {isMaximized && (
        <div
          data-testid="maximized-focus-outline"
          className="absolute inset-0 hidden border-2 border-blue-500 pointer-events-none group-[&:focus-visible:not([data-pointer-focus])]:block"
          style={{ zIndex: Z_INDEX.widgetControl }}
        />
      )}

      {isBoxSelected && !isMaximized && (
        <div
          data-testid="box-selected-outline"
          style={{
            position: 'absolute',
            inset: -3,
            border: '2px solid rgb(59, 130, 246)',
            borderRadius: 'inherit',
            zIndex: 20,
            pointerEvents: 'none',
          }}
        />
      )}

      {/* Group indicator dot */}
      {isInGroup && !isMaximized && (
        <div
          style={{
            position: 'absolute',
            top: 6,
            left: 6,
            width: 8,
            height: 8,
            borderRadius: '50%',
            background: `rgba(${GROUP_BRAND_RGB}, 0.7)`,
            border: '1.5px solid rgba(255,255,255,0.6)',
            zIndex: 10,
            pointerEvents: 'none',
          }}
        />
      )}

      {/* Pinned indicator glyph — always-on, brightens on edge/corner hover.
          Informational only (pointerEvents: none); unpin still happens via the toolbar pin button. */}
      {isPinned && !isMaximized && (
        <div
          data-testid="pinned-indicator"
          role="img"
          aria-label={t('widgetWindow.pinnedIndicator')}
          style={{
            position: 'absolute',
            top: 6,
            left: isInGroup ? 22 : 6,
            opacity: pinnedHover ? 1 : 0.4,
            transition: 'opacity 150ms ease-out',
            pointerEvents: 'none',
            zIndex: 11,
            color: '#d97706', // amber-600 — matches the toolbar pin button when active
          }}
        >
          <Pin className="w-3.5 h-3.5" />
        </div>
      )}

      <ConnectPickOverlay widget={widget} />
      <ConnectionWidgetHighlight widgetId={widget.id} />
      {!isMaximized && !isAnnotating && (
        <ConnectionBadge
          widget={widget}
          onResizeStart={(e) => handleResizeStart(e, 'ne', true)}
        />
      )}

      {/* Group-build mode selection overlay */}
      {groupBuildMode && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 20,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: isGroupBuildSelected
              ? `rgba(${GROUP_BRAND_RGB}, 0.15)`
              : 'rgba(0,0,0,0.05)',
            borderRadius: 'inherit',
            pointerEvents: 'none',
          }}
        >
          {isGroupBuildSelected && (
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                background: `rgba(${GROUP_BRAND_RGB}, 0.8)`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'white',
                fontSize: 18,
                fontWeight: 'bold',
              }}
            >
              ✓
            </div>
          )}
        </div>
      )}

      {/* Widget Content (always visible) */}
      <div
        data-testid="drag-surface"
        className={`h-full w-full flex flex-col rounded-[inherit] overflow-hidden ${universalStyleClasses}`}
        onPointerDown={handleSurfaceDragStart}
        style={{ touchAction: 'none' }}
      >
        {showConfirm && (
          <div
            className="absolute inset-0 z-confirm-overlay bg-slate-900/95 flex flex-col items-center justify-center p-4 text-center animate-in fade-in duration-200 backdrop-blur-xs rounded-[inherit]"
            role="alertdialog"
            aria-labelledby={`dialog-title-${widget.id}`}
            aria-describedby={`dialog-desc-${widget.id}`}
          >
            <p
              id={`dialog-title-${widget.id}`}
              className="text-white font-semibold mb-4 text-sm"
            >
              {t('widgetWindow.closeWidget')}
            </p>
            <ConnectionCloseWarning widgetId={widget.id} />
            <div className="flex gap-2">
              <button
                {...tourAttr(
                  'widget.close-confirm.cancel',
                  widget.id,
                  widget.type
                )}
                onClick={(e) => {
                  e.stopPropagation();
                  cancelClose();
                }}
                ref={focusOnMount}
                className="px-3 py-1.5 rounded-lg bg-slate-700 text-white text-xs font-bold hover:bg-slate-600 transition-colors"
              >
                {t('common.cancel')}
              </button>
              <Button
                {...tourAttr(
                  'widget.close-confirm.confirm',
                  widget.id,
                  widget.type
                )}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!isLocked) closeWidget();
                }}
                disabled={isLocked}
                type="button"
                variant="danger-solid"
                textCase="sentence"
                size="sm"
              >
                {t('widgetWindow.close')}
              </Button>
            </div>
          </div>
        )}

        <div
          ref={contentRef}
          className="widget-text-scope flex-1 overflow-hidden relative p-0"
          style={
            {
              '--widget-text-scale': resolveBaseTextScale(widget.baseTextSize),
            } as React.CSSProperties
          }
          onPointerMove={
            innerEdgeStripsActive ? handleInnerEdgePointerMove : undefined
          }
        >
          {/* Flash Overlay */}
          {isFlashing && (
            <div
              data-screenshot="flash"
              className="absolute inset-0 bg-white z-widget-internal-overlay animate-out fade-out duration-300 pointer-events-none isFlashing"
            />
          )}
          <WidgetHostContext.Provider value={windowRef}>
            <WidgetPageAnnotationContext.Provider value={pageAnnotationValue}>
              {children}
            </WidgetPageAnnotationContext.Provider>
          </WidgetHostContext.Provider>

          {/* Inner edge drag zones — invisible grab strips along the inside perimeter
              so users can drag full-interactive widgets (embed, text, etc.) from within
              the visible widget boundary instead of only from outside it.
              Uses handleInnerDragStart which checks elementsFromPoint before dragging
              so that interactive elements beneath (buttons, inputs) remain clickable. */}
          {innerEdgeStripsActive && (
            <>
              {/* Top */}
              <div
                aria-hidden="true"
                data-inner-edge-strip="top"
                style={{
                  position: 'absolute',
                  top: 0,
                  left: INNER_EDGE_CORNER_INSET,
                  right: INNER_EDGE_CORNER_INSET,
                  height: INNER_EDGE_PAD,
                  zIndex: Z_INDEX.widgetResize,
                  touchAction: 'none',
                  cursor: 'grab',
                  pointerEvents: 'auto',
                }}
                onPointerDown={handleInnerDragStart}
                onClick={handleInnerStripClick}
              />
              {/* Bottom */}
              <div
                aria-hidden="true"
                data-inner-edge-strip="bottom"
                style={{
                  position: 'absolute',
                  bottom: 0,
                  left: INNER_EDGE_CORNER_INSET,
                  right: INNER_EDGE_CORNER_INSET,
                  height: INNER_EDGE_PAD,
                  zIndex: Z_INDEX.widgetResize,
                  touchAction: 'none',
                  cursor: 'grab',
                  pointerEvents: 'auto',
                }}
                onPointerDown={handleInnerDragStart}
                onClick={handleInnerStripClick}
              />
              {/* Left */}
              <div
                aria-hidden="true"
                data-inner-edge-strip="left"
                style={{
                  position: 'absolute',
                  left: 0,
                  top: INNER_EDGE_CORNER_INSET,
                  bottom: INNER_EDGE_CORNER_INSET,
                  width: INNER_EDGE_PAD,
                  zIndex: Z_INDEX.widgetResize,
                  touchAction: 'none',
                  cursor: 'grab',
                  pointerEvents: 'auto',
                }}
                onPointerDown={handleInnerDragStart}
                onClick={handleInnerStripClick}
              />
              {/* Right */}
              <div
                aria-hidden="true"
                data-inner-edge-strip="right"
                style={{
                  position: 'absolute',
                  right: 0,
                  top: INNER_EDGE_CORNER_INSET,
                  bottom: INNER_EDGE_CORNER_INSET,
                  width: INNER_EDGE_PAD,
                  zIndex: Z_INDEX.widgetResize,
                  touchAction: 'none',
                  cursor: 'grab',
                  pointerEvents: 'auto',
                }}
                onPointerDown={handleInnerDragStart}
                onClick={handleInnerStripClick}
              />
            </>
          )}

          {isAnnotating && (
            <>
              {!pageAnnotationHost && (
                <AnnotationCanvas
                  className="absolute inset-0 z-40 pointer-events-auto"
                  paths={widget.annotation?.paths ?? []}
                  color={annotationColor}
                  width={annotationWidth}
                  /* eslint-disable react-hooks/refs -- resolvedW/resolvedH are
                   derived from dragState.current (see the disable block
                   above); this second, distant usage falls outside that
                   directive's line range. */
                  canvasWidth={isMaximized ? window.innerWidth : resolvedW}
                  canvasHeight={isMaximized ? window.innerHeight : resolvedH}
                  /* eslint-enable react-hooks/refs */
                  onPathsChange={(newPaths: Path[]) => {
                    updateWidget(widget.id, {
                      annotation: {
                        mode: 'window',
                        paths: newPaths,
                        color: annotationColor,
                        width: annotationWidth,
                      },
                    });
                  }}
                />
              )}
              <WidgetAnnotateToolbar
                widgetId={widget.id}
                widgetType={widget.type}
                /* eslint-disable react-hooks/refs -- resolvedW derives from dragState.current, as above. */
                availableWidth={isMaximized ? window.innerWidth : resolvedW}
                /* eslint-enable react-hooks/refs */
                color={annotationColor}
                onColorChange={setAnnotationColor}
                onUndo={() => {
                  if (pageAnnotationHost) {
                    pageAnnotationHost.undo();
                    return;
                  }
                  const paths = widget.annotation?.paths ?? [];
                  if (paths.length > 0) {
                    updateWidget(widget.id, {
                      annotation: {
                        ...widget.annotation,
                        mode: 'window',
                        paths: paths.slice(0, -1),
                      },
                    });
                  }
                }}
                onClearAll={() => {
                  if (pageAnnotationHost) {
                    pageAnnotationHost.clearAll();
                    if (widget.annotation?.paths?.length) {
                      updateWidget(widget.id, {
                        annotation: { ...widget.annotation, paths: [] },
                      });
                    }
                    return;
                  }
                  updateWidget(widget.id, {
                    annotation: {
                      mode: 'window',
                      paths: [],
                      color: annotationColor,
                      width: annotationWidth,
                    },
                  });
                }}
                onDone={() => setIsAnnotating(false)}
              />
            </>
          )}
        </div>
      </div>

      {/* Resize Handles (Corners Only)
          Rendered as siblings of `drag-surface` so they aren't clipped by its
          `overflow: hidden`, allowing each handle to extend ~12px outside the
          widget bounds for a 36×36 effective hit zone (12 outside + 24 inside).
          The visible SE arc follows the frame corner radius.
          Hidden when maximized or annotating to mirror the outer drag strips
          and avoid intercepting annotation strokes near the corners. */}
      {!isLocked && !isPinned && !isMaximized && !isAnnotating && (
        <>
          <div
            onPointerDown={(e) => handleResizeStart(e, 'nw')}
            onClick={handleInnerStripClick}
            className="resize-handle cursor-nw-resize z-widget-resize"
            style={{
              position: 'absolute',
              top: -12,
              left: -12,
              width: 36,
              height: 36,
              touchAction: 'none',
            }}
          />
          <div
            onPointerDown={(e) => handleResizeStart(e, 'ne')}
            onClick={handleInnerStripClick}
            className="resize-handle cursor-ne-resize z-widget-resize"
            style={{
              position: 'absolute',
              top: -12,
              right: -12,
              width: 36,
              height: 36,
              touchAction: 'none',
            }}
          />
          <div
            onPointerDown={(e) => handleResizeStart(e, 'sw')}
            onClick={handleInnerStripClick}
            className="resize-handle cursor-sw-resize z-widget-resize"
            style={{
              position: 'absolute',
              bottom: -12,
              left: -12,
              width: 36,
              height: 36,
              touchAction: 'none',
            }}
          />
          <div
            {...tourAttr('widget.resize-handle', widget.id, widget.type)}
            onPointerDown={(e) => handleResizeStart(e, 'se')}
            onClick={handleInnerStripClick}
            className="resize-handle group/resize cursor-se-resize z-widget-resize"
            style={{
              position: 'absolute',
              bottom: -12,
              right: -12,
              width: 36,
              height: 36,
              touchAction: 'none',
            }}
          >
            <ResizeHandleArc
              cornerRadiusPx={resizeCornerRadiusPx}
              className={`pointer-events-none absolute inset-0 transition-colors ${
                isResizing
                  ? 'text-brand-blue-primary'
                  : 'text-slate-400 group-hover/resize:text-brand-blue-primary'
              }`}
              style={{ opacity: isSelected || isResizing ? 1 : transparency }}
            />
          </div>
        </>
      )}

      {/* Invisible edge grab zones — extend INVISIBLE_EDGE_PAD px outside the widget's visual
          bounds so users can reliably grab and drag widgets whose content fills edge-to-edge.
          No visual appearance; only the pointer hit area is expanded. */}
      {!isMaximized && !isAnnotating && !isPinned && !isLocked && (
        <>
          {/* Top */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: -INVISIBLE_EDGE_PAD,
              left: 0,
              right: 0,
              height: INVISIBLE_EDGE_PAD,
              touchAction: 'none',
              cursor: 'grab',
            }}
            onPointerDown={handleDragStart}
          />
          {/* Bottom */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              bottom: -INVISIBLE_EDGE_PAD,
              left: 0,
              right: 0,
              height: INVISIBLE_EDGE_PAD,
              touchAction: 'none',
              cursor: 'grab',
            }}
            onPointerDown={handleDragStart}
          />
          {/* Left */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: -INVISIBLE_EDGE_PAD,
              top: 0,
              bottom: 0,
              width: INVISIBLE_EDGE_PAD,
              touchAction: 'none',
              cursor: 'grab',
            }}
            onPointerDown={handleDragStart}
          />
          {/* Right */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              right: -INVISIBLE_EDGE_PAD,
              top: 0,
              bottom: 0,
              width: INVISIBLE_EDGE_PAD,
              touchAction: 'none',
              cursor: 'grab',
            }}
            onPointerDown={handleDragStart}
          />
        </>
      )}

      {/* Pinned blocker zones — mirror the unpinned resize/edge geometry but with `not-allowed`
          cursor and no drag/resize logic. Brighten the corner glyph on hover and surface a one-time
          per-session tooltip on the first attempt to grab a pinned widget. */}
      {isPinned && !isMaximized && !isAnnotating && (
        <>
          {/* Corner blockers (mirror resize handles at -12/36×36) */}
          {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => {
            const positionStyles: React.CSSProperties =
              corner === 'nw'
                ? { top: -12, left: -12 }
                : corner === 'ne'
                  ? { top: -12, right: -12 }
                  : corner === 'sw'
                    ? { bottom: -12, left: -12 }
                    : { bottom: -12, right: -12 };
            return (
              <div
                key={`pinned-corner-${corner}`}
                data-testid={`pinned-blocker-${corner}`}
                data-corner-blocker
                aria-hidden="true"
                onPointerEnter={() => setPinnedHover(true)}
                onPointerLeave={() => setPinnedHover(false)}
                onPointerDown={(e) => {
                  stripPressRef.current = controlUnderStrip(
                    e.clientX,
                    e.clientY
                  );
                  if (!stripPressRef.current)
                    maybeShowPinnedTooltip(e.clientX, e.clientY);
                }}
                onClick={handleInnerStripClick}
                style={{
                  position: 'absolute',
                  width: 36,
                  height: 36,
                  cursor: 'not-allowed',
                  touchAction: 'none',
                  zIndex: Z_INDEX.widgetResize,
                  ...positionStyles,
                }}
              />
            );
          })}
          {/* Edge blockers (mirror invisible edge grab zones) */}
          {(['top', 'bottom', 'left', 'right'] as const).map((edge) => {
            const positionStyles: React.CSSProperties =
              edge === 'top'
                ? {
                    top: -INVISIBLE_EDGE_PAD,
                    left: 0,
                    right: 0,
                    height: INVISIBLE_EDGE_PAD,
                  }
                : edge === 'bottom'
                  ? {
                      bottom: -INVISIBLE_EDGE_PAD,
                      left: 0,
                      right: 0,
                      height: INVISIBLE_EDGE_PAD,
                    }
                  : edge === 'left'
                    ? {
                        left: -INVISIBLE_EDGE_PAD,
                        top: 0,
                        bottom: 0,
                        width: INVISIBLE_EDGE_PAD,
                      }
                    : {
                        right: -INVISIBLE_EDGE_PAD,
                        top: 0,
                        bottom: 0,
                        width: INVISIBLE_EDGE_PAD,
                      };
            return (
              <div
                key={`pinned-edge-${edge}`}
                data-testid={`pinned-blocker-${edge}`}
                aria-hidden="true"
                onPointerEnter={() => setPinnedHover(true)}
                onPointerLeave={() => setPinnedHover(false)}
                onPointerDown={(e) => {
                  maybeShowPinnedTooltip(e.clientX, e.clientY);
                }}
                style={{
                  position: 'absolute',
                  cursor: 'not-allowed',
                  touchAction: 'none',
                  ...positionStyles,
                }}
              />
            );
          })}
        </>
      )}

      {/* Drag-to-Edge Visual Preview Overlay */}
      {snapPreviewZone &&
        typeof document !== 'undefined' &&
        // allow-popover: snap preview overlay, not an anchored panel
        createPortal(
          <div
            data-testid="snap-preview"
            className="fixed z-snap-preview bg-brand-blue-primary/20 border-2 border-brand-blue-light/50 backdrop-blur-[2px] rounded-2xl transition-all duration-200 ease-out pointer-events-none"
            style={
              snapPreviewZone === 'maximize'
                ? { top: 0, left: 0, width: '100vw', height: '100vh' }
                : snapPreviewZone === 'minimize'
                  ? {
                      bottom: 'env(safe-area-inset-bottom, 0px)',
                      left: '50%',
                      width: 'min(400px, 80vw)',
                      height: '12px',
                      transform: 'translateX(-50%)',
                      borderRadius: '12px 12px 0 0',
                    }
                  : (() => {
                      const bounds = calculateSnapBounds(snapPreviewZone);
                      return {
                        top: bounds.y,
                        left: bounds.x,
                        width: bounds.w,
                        height: bounds.h,
                      };
                    })()
            }
          />,
          document.body
        )}

      {/* Maximized top bar: restore + a kebab with the actions still useful
          full-screen. It slides down near the top edge so content stays full-bleed. */}
      {isMaximized && !maxBarVisible && !showMaxMenu && (
        <button // no-tour-anchor: hover handle that only appears on a maximized widget
          type="button"
          aria-label={t('widgetWindow.showControls')}
          data-max-bar-handle=""
          className="absolute inset-x-0 top-0 z-widget-control mx-auto flex h-11 w-24 cursor-pointer justify-center pt-1.5 [-webkit-tap-highlight-color:transparent]"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setMaxBarShown(true);
          }}
        >
          <span className="h-1 w-10 rounded-full bg-slate-400/60" />
        </button>
      )}
      {isMaximized && (
        <div
          ref={maxMenuRef}
          data-max-bar=""
          className={`absolute inset-x-0 top-0 z-widget-control mx-auto flex w-fit flex-col items-center gap-2 pt-3 transition-[translate,opacity] duration-200 ease-out motion-reduce:transition-none focus-within:pointer-events-auto focus-within:translate-y-0 focus-within:opacity-100 ${
            maxBarVisible || showMaxMenu
              ? 'pointer-events-auto translate-y-0 opacity-100'
              : 'pointer-events-none -translate-y-full opacity-0'
          }`}
        >
          {showMaxMenu && (
            <div
              data-settings-exclude
              className="order-last flex flex-row gap-1.5 p-1.5 bg-white/90 backdrop-blur-xl rounded-2xl border border-slate-200 shadow-2xl animate-in fade-in slide-in-from-top-2 duration-200"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <IconButton
                icon={<Settings className="w-4 h-4" />}
                label={
                  widget.flipped
                    ? t('widgetWindow.closeSettings')
                    : t('widgetWindow.settings')
                }
                data-settings-opener={widget.id}
                {...tourAttr('widget.settings-opener', widget.id, widget.type)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (isLocked) return;
                  if (!widget.flipped) markSettingsOpenedLocally(widget.id);
                  updateWidget(widget.id, { flipped: !widget.flipped });
                  setShowMaxMenu(false);
                }}
                size="lg"
                variant="glass"
                active={widget.flipped}
                disabled={isLocked}
              />
              {canScreenshot && (
                <IconButton
                  {...tourAttr(
                    'widget.max-menu.screenshot',
                    widget.id,
                    widget.type
                  )}
                  icon={<Camera className="w-4 h-4" />}
                  label={t('widgetWindow.takeScreenshotLongPress')}
                  onClick={(e) => {
                    e.stopPropagation();
                    void takeScreenshot();
                    setShowMaxMenu(false);
                  }}
                  disabled={isCapturing}
                  size="lg"
                  variant="glass"
                />
              )}
              <IconButton
                {...tourAttr(
                  'widget.max-menu.annotate',
                  widget.id,
                  widget.type
                )}
                icon={<Highlighter className="w-4 h-4" />}
                label={t('widgetWindow.annotate')}
                onClick={(e) => {
                  e.stopPropagation();
                  setIsAnnotating(!isAnnotating);
                  setShowMaxMenu(false);
                }}
                size="lg"
                variant="glass"
                active={isAnnotating}
                disabled={isLocked}
              />
              <IconButton
                {...tourAttr('widget.max-menu.record', widget.id, widget.type)}
                icon={<Video className="w-4 h-4" />}
                label={
                  isScreenRecording
                    ? t('widgetWindow.stopRecording')
                    : t('widgetWindow.recordScreen')
                }
                onClick={(e) => {
                  e.stopPropagation();
                  window.dispatchEvent(
                    new CustomEvent('spart-screen-record-toggle')
                  );
                  setShowMaxMenu(false);
                }}
                size="lg"
                variant="glass"
                active={isScreenRecording}
                className={
                  isScreenRecording ? 'bg-red-500/20! text-red-600!' : ''
                }
              />
            </div>
          )}
          <div className="flex items-center gap-3">
            <IconButton
              icon={<MoreHorizontal className="w-6 h-6" />}
              label={t('widgetWindow.moreActions')}
              {...tourAttr('widget.more-actions', widget.id, widget.type)}
              onClick={(e) => {
                e.stopPropagation();
                if (!showMaxMenu)
                  window.dispatchEvent(
                    new CustomEvent('spart-screen-record-query')
                  );
                setShowMaxMenu((v) => !v);
              }}
              size="xl"
              variant="brand-ghost"
              active={showMaxMenu}
              className="shadow-2xl bg-white/90! hover:bg-white! backdrop-blur-md border border-slate-200"
            />
            <IconButton
              icon={<Minimize2 className="w-6 h-6" />}
              label={t('widgetWindow.restore')}
              {...tourAttr('widget.restore', widget.id, widget.type)}
              onClick={(e) => {
                e.stopPropagation();
                handleMaximizeToggle();
              }}
              size="xl"
              variant="brand-ghost"
              className="shadow-2xl bg-white/90! hover:bg-white! backdrop-blur-md border border-slate-200"
            />
          </div>
        </div>
      )}

      {/* Pinned tooltip — appears once per session near the cursor on the first attempt
          to drag/resize a pinned widget. Auto-dismisses; portalled so transforms/overflow
          on parent layers can't clip it. */}
      {pinnedTooltipPos &&
        typeof document !== 'undefined' &&
        // allow-popover: pinned tooltip, not an anchored panel
        createPortal(
          <div
            data-testid="pinned-tooltip"
            role="status"
            aria-live="polite"
            style={{
              position: 'fixed',
              left: pinnedTooltipPos.x + 12,
              top: pinnedTooltipPos.y + 12,
              pointerEvents: 'none',
              zIndex: Z_INDEX.tooltip,
            }}
            className="bg-slate-900/90 text-white text-xs px-2 py-1 rounded-sm shadow-lg backdrop-blur-xs whitespace-nowrap"
          >
            {t('widgetWindow.pinnedTooltip')}
          </div>,
          document.body
        )}
    </GlassCard>
  );

  return (
    <>
      {(isMaximized || isSpotlighted) && typeof document !== 'undefined'
        ? // allow-popover: maximized window layer, not an anchored panel
          createPortal(content, document.body)
        : content}

      {/* TOOL MENU PORTAL — suppressed while maximized; the bottom-right FAB
          cluster provides the relevant actions full-screen instead. */}
      {showTools &&
        !isMaximized &&
        typeof document !== 'undefined' &&
        // allow-popover: widget toolbar, not an anchored panel
        createPortal(
          <div
            ref={menuRef}
            data-settings-exclude
            {...tourAttr('widget.toolbar', widget.id, widget.type)}
            style={menuStyle}
            className={`flex items-center gap-1.5 p-1.5 bg-white/40 backdrop-blur-xl rounded-full border border-white/50 shadow-2xl font-${globalStyle.fontFamily}`}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center min-w-0 px-2">
              {isEditingTitle ? (
                <input
                  autoFocus
                  data-widget-portal=""
                  aria-label={title}
                  {...tourAttr('widget.title-input', widget.id, widget.type)}
                  type="text"
                  value={tempTitle}
                  onChange={(e) => setTempTitle(e.target.value)}
                  onBlur={saveTitle}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !isImeComposing(e)) saveTitle();
                    if (e.key === 'Escape') {
                      setTempTitle(widget.customTitle ?? title);
                      isCancellingTitleRef.current = true;
                      setIsEditingTitle(false);
                      e.nativeEvent.stopImmediatePropagation();
                    }
                    e.stopPropagation();
                  }}
                  className="text-xxs font-bold text-slate-800 bg-white/50 border border-white/50 rounded-full px-3 py-1 outline-hidden w-32 shadow-xs"
                />
              ) : (
                <div className="flex items-center gap-1">
                  <div
                    className="flex items-center gap-2 group/title cursor-text px-2"
                    {...tourAttr('widget.title', widget.id, widget.type)}
                    onClick={() => {
                      if (isLocked) return;
                      setTempTitle(widget.customTitle ?? title);
                      setIsEditingTitle(true);
                    }}
                  >
                    <SectionLabel
                      as="span"
                      tracking="wider"
                      tone="strong"
                      block={false}
                      className="truncate max-w-[100px]"
                    >
                      {widget.customTitle ?? title}
                    </SectionLabel>
                    <Pencil className="w-2.5 h-2.5 text-slate-400 opacity-0 group-hover/title:opacity-100 transition-opacity" />
                  </div>
                  <div className="flex items-center gap-1 -mr-1">
                    <IconButton
                      data-settings-opener={widget.id}
                      {...tourAttr(
                        'widget.settings-opener',
                        widget.id,
                        widget.type
                      )}
                      onClick={() => {
                        if (isLocked) return;
                        if (!widget.flipped)
                          markSettingsOpenedLocally(widget.id);
                        updateWidget(widget.id, {
                          flipped: !widget.flipped,
                        });
                        handleCloseTools();
                      }}
                      icon={<Settings className="w-3.5 h-3.5" />}
                      label={
                        widget.flipped
                          ? `${t('widgetWindow.closeSettings')} (Alt+S)`
                          : `${t('widgetWindow.settings')} (Alt+S)`
                      }
                      size="sm"
                      variant="glass"
                      active={widget.flipped}
                      disabled={isLocked}
                      className={
                        widget.flipped
                          ? 'bg-brand-blue-lighter/60! text-brand-blue-primary!'
                          : ''
                      }
                    />
                  </div>
                </div>
              )}

              <div className="h-4 w-px bg-slate-300/50 mx-1" />

              <div className="flex items-center gap-1">
                <IconButton
                  onClick={() => {
                    if (isLocked) return;
                    const nextPinned = !isPinned;
                    if (nextPinned) setShowSnapMenu(false);
                    updateWidget(widget.id, { isPinned: nextPinned });
                    handleCloseTools();
                  }}
                  icon={<Pin className="w-3.5 h-3.5" />}
                  {...tourAttr('widget.pin', widget.id, widget.type)}
                  label={
                    isPinned
                      ? `${t('widgetWindow.unpin')} (Alt+P)`
                      : `${t('widgetWindow.pin')} (Alt+P)`
                  }
                  size="sm"
                  variant="glass"
                  active={isPinned}
                  disabled={isLocked}
                  className={isPinned ? 'bg-amber-500/20! text-amber-600!' : ''}
                />
                {headerActions && (
                  <div className="flex items-center text-slate-700">
                    {headerActions}
                  </div>
                )}
                {canScreenshot && (
                  <IconButton
                    {...tourAttr('widget.screenshot', widget.id, widget.type)}
                    onClick={() => {
                      void takeScreenshot();
                      let shownTips: string[] = [];
                      try {
                        const raw = localStorage.getItem('spart_shown_tips');
                        const parsed: unknown = raw ? JSON.parse(raw) : [];
                        if (
                          Array.isArray(parsed) &&
                          parsed.every((v) => typeof v === 'string')
                        ) {
                          shownTips = parsed;
                        }
                      } catch {
                        // Corrupted storage value — treat as empty
                      }
                      if (!shownTips.includes('screenshot-gesture')) {
                        shownTips.push('screenshot-gesture');
                        try {
                          localStorage.setItem(
                            'spart_shown_tips',
                            JSON.stringify(shownTips)
                          );
                        } catch {
                          // Storage blocked — still show the tip this once
                        }
                        setTimeout(() => {
                          addToast(
                            t('widgetWindow.screenshotGestureProTip'),
                            'info'
                          );
                        }, 1200);
                      }
                    }}
                    disabled={isCapturing}
                    icon={<Camera className="w-3.5 h-3.5" />}
                    label={t('widgetWindow.takeScreenshotLongPress')}
                    size="sm"
                    variant="glass"
                  />
                )}
                <IconButton
                  onClick={() => {
                    setIsAnnotating(!isAnnotating);
                    handleCloseTools();
                  }}
                  icon={<Highlighter className="w-3.5 h-3.5" />}
                  label={`${t('widgetWindow.annotate')} (Alt+D)`}
                  {...tourAttr('widget.annotate', widget.id, widget.type)}
                  size="sm"
                  variant="glass"
                  active={isAnnotating}
                  disabled={isLocked}
                  className={
                    isAnnotating
                      ? 'bg-brand-blue-lighter! text-brand-blue-primary!'
                      : ''
                  }
                />
                <IconButton
                  onClick={() => {
                    if (isLocked) return;
                    duplicateWidget(widget.id);
                  }}
                  icon={<Copy className="w-3.5 h-3.5" />}
                  label={t('widgetWindow.duplicate')}
                  {...tourAttr('widget.duplicate', widget.id, widget.type)}
                  size="sm"
                  variant="glass"
                  disabled={isLocked}
                />

                {/* Group / Ungroup button */}
                {!isLocked &&
                  !isPinned &&
                  (widget.groupId ? (
                    <IconButton
                      {...tourAttr('widget.ungroup', widget.id, widget.type)}
                      onClick={() => {
                        if (widget.groupId) ungroupWidgets(widget.groupId);
                        handleCloseTools();
                      }}
                      icon={<Unlink className="w-3.5 h-3.5" />}
                      label={t('widgetWindow.group.ungroup')}
                      size="sm"
                      variant="glass"
                      className="text-blue-600!"
                    />
                  ) : (
                    <IconButton
                      {...tourAttr('widget.group-with', widget.id, widget.type)}
                      onClick={() => {
                        setSelectedWidgetIds([widget.id]);
                        setGroupBuildMode(true);
                        handleCloseTools();
                      }}
                      icon={<Link className="w-3.5 h-3.5" />}
                      label={t('widgetWindow.group.groupWith')}
                      size="sm"
                      variant="glass"
                    />
                  ))}

                {!isLocked && (
                  <ConnectToolbarButton
                    widget={widget}
                    onAction={handleCloseTools}
                  />
                )}

                {/* NEW: Snap Layouts Button & Popover */}
                <div className="relative flex items-center">
                  <IconButton
                    ref={snapButtonRef}
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowSnapMenu(!showSnapMenu);
                    }}
                    icon={<LayoutTemplate className="w-3.5 h-3.5" />}
                    label={t('widgetWindow.snapLayout')}
                    {...tourAttr('widget.snap-layout', widget.id, widget.type)}
                    size="sm"
                    variant="glass"
                    active={showSnapMenu}
                    disabled={isPinned || isLocked}
                  />
                  {showSnapMenu &&
                    typeof document !== 'undefined' &&
                    createPortal(
                      <div
                        ref={snapMenuRef}
                        className="fixed z-modal p-3 bg-white/95 backdrop-blur-xl rounded-2xl border border-slate-200 shadow-2xl w-72 animate-in slide-in-from-top-2 fade-in duration-200"
                        style={snapMenuStyle}
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center gap-2 mb-2 px-1">
                          <LayoutTemplate className="w-3.5 h-3.5 text-brand-blue-primary" />
                          <SectionLabel as="span" weight="black" block={false}>
                            {t('widgetWindow.chooseLayout')}
                          </SectionLabel>
                        </div>

                        <div className="grid grid-cols-4 gap-1.5">
                          {SNAP_LAYOUTS.map((layout) => (
                            <div
                              key={layout.id}
                              className="group relative p-1 rounded-lg hover:bg-slate-100 transition-colors border border-transparent hover:border-slate-200"
                            >
                              <div className="relative w-full h-7 bg-slate-50 rounded-md overflow-hidden">
                                {layout.zones.map((zone) => (
                                  <button
                                    key={zone.id}
                                    {...tourFieldAttr(
                                      'widget.snap-layout.option',
                                      widget.type,
                                      `${layout.id}-${zone.id}`
                                    )}
                                    data-tour-widget={widget.id}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleSnapToZone(zone);
                                    }}
                                    className="absolute bg-slate-300 hover:bg-brand-blue-primary transition rounded-[2px] border border-white/50 active:scale-90"
                                    style={{
                                      left: `${zone.x * 100}%`,
                                      top: `${zone.y * 100}%`,
                                      width: `${zone.w * 100}%`,
                                      height: `${zone.h * 100}%`,
                                    }}
                                    title={`${t('widgetWindow.snapTo')} ${t(`widgetWindow.layouts.${layout.nameKey}`)}`}
                                    aria-label={`${t('widgetWindow.snapTo')} ${t(`widgetWindow.layouts.${layout.nameKey}`)} - ${zone.id}`}
                                  />
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="my-2 border-t border-slate-200" />

                        <div className="flex items-center gap-2 mb-1.5 px-1">
                          <LayoutGrid className="w-3.5 h-3.5 text-brand-blue-primary" />
                          <SectionLabel as="span" weight="black" block={false}>
                            Custom Size
                          </SectionLabel>
                          {customGrid.start && customGrid.end && (
                            <span className="ml-auto text-xxs font-bold text-brand-blue-primary">
                              {Math.abs(
                                customGrid.end.col - customGrid.start.col
                              ) + 1}{' '}
                              ×{' '}
                              {Math.abs(
                                customGrid.end.row - customGrid.start.row
                              ) + 1}
                            </span>
                          )}
                        </div>

                        <div
                          {...tourAttr(
                            'widget.snap-layout.custom-grid',
                            widget.id,
                            widget.type
                          )}
                          className="rounded-lg overflow-hidden select-none touch-none cursor-crosshair"
                          style={{
                            display: 'grid',
                            gridTemplateColumns: `repeat(${GRID_COLS}, 1fr)`,
                            gap: '2px',
                            padding: '2px',
                            background: '#f1f5f9',
                          }}
                          onPointerDown={(e) => {
                            e.currentTarget.setPointerCapture(e.pointerId);
                            const cell = getCellFromPointer(e, e.currentTarget);
                            setCustomGrid({
                              start: cell,
                              end: cell,
                              selecting: true,
                            });
                          }}
                          onPointerMove={(e) => {
                            if (!customGridRef.current.selecting) return;
                            const cell = getCellFromPointer(e, e.currentTarget);
                            setCustomGrid((prev) => ({ ...prev, end: cell }));
                          }}
                          onPointerUp={() => {
                            const g = customGridRef.current;
                            if (g.selecting && g.start && g.end) {
                              handleCustomGridApply(g.start, g.end);
                            } else {
                              setCustomGrid({
                                start: null,
                                end: null,
                                selecting: false,
                              });
                            }
                          }}
                        >
                          {Array.from(
                            { length: GRID_COLS * GRID_ROWS },
                            (_, i) => {
                              const col = i % GRID_COLS;
                              const row = Math.floor(i / GRID_COLS);
                              const selected =
                                customGrid.start !== null &&
                                customGrid.end !== null &&
                                col >=
                                  Math.min(
                                    customGrid.start.col,
                                    customGrid.end.col
                                  ) &&
                                col <=
                                  Math.max(
                                    customGrid.start.col,
                                    customGrid.end.col
                                  ) &&
                                row >=
                                  Math.min(
                                    customGrid.start.row,
                                    customGrid.end.row
                                  ) &&
                                row <=
                                  Math.max(
                                    customGrid.start.row,
                                    customGrid.end.row
                                  );
                              const isOccupied = occupiedCells.has(
                                `${col},${row}`
                              );
                              const cellClassName = selected
                                ? 'bg-brand-blue-light'
                                : isOccupied
                                  ? 'bg-brand-blue-primary'
                                  : 'bg-slate-300';
                              return (
                                <div
                                  key={i}
                                  className={`rounded-[2px] transition-colors ${cellClassName}`}
                                  style={{ height: '14px' }}
                                  aria-label={
                                    isOccupied
                                      ? 'Cell occupied by another widget'
                                      : undefined
                                  }
                                />
                              );
                            }
                          )}
                        </div>
                        <p className="text-xxs text-slate-500 text-center mt-1">
                          Drag to set custom size
                        </p>
                      </div>,
                      document.body
                    )}
                </div>
                <IconButton
                  {...tourAttr('widget.maximize', widget.id, widget.type)}
                  onClick={handleMaximizeToggle}
                  icon={
                    isMaximized ? (
                      <Minimize2 className="w-3.5 h-3.5" />
                    ) : (
                      <Maximize className="w-3.5 h-3.5" />
                    )
                  }
                  label={
                    isMaximized
                      ? `${t('widgetWindow.restore')} (Alt+M)`
                      : `${t('widgetWindow.maximize')} (Alt+M)`
                  }
                  size="sm"
                  variant="glass"
                  disabled={isLocked || (isPinned && !isMaximized)}
                />
                <IconButton
                  {...tourAttr('widget.minimize', widget.id, widget.type)}
                  onClick={() => {
                    if (isLocked) return;
                    updateWidget(widget.id, {
                      minimized: true,
                      flipped: false,
                    });
                  }}
                  icon={<Minus className="w-3.5 h-3.5" />}
                  label={`${t('widgetWindow.minimize')} (Esc)`}
                  size="sm"
                  variant="glass"
                  disabled={isLocked}
                />
                {isLocked ? (
                  <div
                    role="img"
                    aria-label="Widget is locked by admin"
                    title="Widget is locked by admin"
                    className="flex items-center justify-center w-7 h-7 rounded-lg bg-amber-500/20 text-amber-400"
                  >
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  </div>
                ) : (
                  <IconButton
                    onClick={() => {
                      if (skipCloseConfirmation) {
                        closeWidget();
                      } else {
                        setShowConfirm(true);
                        handleCloseTools();
                      }
                    }}
                    icon={<X className="w-3.5 h-3.5" />}
                    label={t('widgetWindow.close')}
                    {...tourAttr('widget.close', widget.id, widget.type)}
                    size="sm"
                    variant="danger"
                    className="hover:bg-red-500/20!"
                  />
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
