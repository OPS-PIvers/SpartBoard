import { useCallback, useLayoutEffect, useReducer, useRef } from 'react';
import { useWindowSize } from '@/hooks/useWindowSize';
import type { DockPosition } from '@/types';
import type { DrawerPlacement } from '@/components/settings/drawerConstants';

export const BOTTOM_SHEET_BREAKPOINT = 900;

export type { DrawerPlacement };

export interface DrawerRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SelectDrawerSideArgs {
  rect: DrawerRect;
  viewportWidth: number;
  drawerWidth: number;
  dockPosition?: DockPosition;
}

export interface DrawerSideSelection {
  side: 'right' | 'left';
  needsPan: boolean;
}

export const selectDrawerSide = ({
  rect,
  viewportWidth,
  drawerWidth,
  dockPosition = 'bottom',
}: SelectDrawerSideArgs): DrawerSideSelection => {
  const right = rect.left + rect.width;
  const fitsRightDocked =
    rect.left >= 0 && right <= viewportWidth - drawerWidth;
  const fitsLeftDocked = rect.left >= drawerWidth && right <= viewportWidth;

  if (fitsRightDocked && fitsLeftDocked) {
    const side = dockPosition === 'right' ? 'left' : 'right';
    return { side, needsPan: false };
  }
  if (fitsRightDocked) return { side: 'right', needsPan: false };
  if (fitsLeftDocked) return { side: 'left', needsPan: false };
  return { side: 'right', needsPan: true };
};

export const measureWidgetRect = (widgetId: string): DrawerRect | null => {
  if (typeof document === 'undefined') return null;
  const root = document.querySelector(
    `[data-widget-id="${widgetId}"]:not([data-widget-portal])`
  );
  if (!root) return null;
  const r = root.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};

interface ChosenSide {
  key: string;
  selection: DrawerSideSelection;
  rect: DrawerRect | null;
}

export interface UseSettingsDrawerPlacementArgs {
  widgetId: string | null;
  open: boolean;
  drawerWidth: number;
  dockPosition?: DockPosition;
}

export interface SettingsDrawerPlacement {
  placement: DrawerPlacement;
  needsPan: boolean;
  rect: DrawerRect | null;
  announcementKey: string | null;
}

export const useSettingsDrawerPlacement = ({
  widgetId,
  open,
  drawerWidth,
  dockPosition = 'bottom',
}: UseSettingsDrawerPlacementArgs): SettingsDrawerPlacement => {
  const { width: viewportWidth } = useWindowSize();
  const isBottom = viewportWidth > 0 && viewportWidth < BOTTOM_SHEET_BREAKPOINT;

  const selectedForRef = useRef<string | null>(null);

  const [chosen, setChosen] = useReducer(
    (_: ChosenSide | null, next: ChosenSide | null) => next,
    null
  );

  const openKey = open && widgetId ? widgetId : null;

  const select = useCallback(() => {
    if (!openKey || isBottom) {
      selectedForRef.current = null;
      return;
    }
    if (selectedForRef.current === openKey) return;
    selectedForRef.current = openKey;
    const rect = measureWidgetRect(openKey);
    const selection = rect
      ? selectDrawerSide({
          rect,
          viewportWidth: window.innerWidth,
          drawerWidth,
          dockPosition,
        })
      : { side: 'right' as const, needsPan: false };
    setChosen({ key: openKey, selection, rect });
  }, [openKey, isBottom, drawerWidth, dockPosition]);

  useLayoutEffect(() => {
    select();
  }, [select]);

  if (!openKey) {
    return {
      placement: isBottom ? 'bottom' : 'right',
      needsPan: false,
      rect: null,
      announcementKey: null,
    };
  }
  if (isBottom) {
    return {
      placement: 'bottom',
      needsPan: false,
      rect: null,
      announcementKey: null,
    };
  }
  const side = chosen?.key === openKey ? chosen.selection.side : 'right';
  const needsPan = chosen?.key === openKey ? chosen.selection.needsPan : false;
  return {
    placement: side,
    needsPan,
    rect: chosen?.key === openKey ? chosen.rect : null,
    announcementKey:
      side === 'left'
        ? 'widgetSettings.common.dockedLeft'
        : 'widgetSettings.common.dockedRight',
  };
};
