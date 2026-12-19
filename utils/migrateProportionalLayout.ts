import type { Dashboard, WidgetData } from '@/types';
import {
  REFERENCE_VIEWPORT,
  computeWidgetPixelRect,
  getSafeViewport,
  pixelToProp,
} from './proportionalLayout';

export const widgetNeedsProportionalMigration = (w: WidgetData): boolean => {
  if (typeof w.aspectRatio !== 'number') return true;
  if (typeof w.wProp !== 'number') return true;
  if (typeof w.hProp !== 'number') return true;
  if (typeof w.xProp !== 'number') return true;
  if (typeof w.yProp !== 'number') return true;
  if (
    !Number.isFinite(w.wProp) ||
    !Number.isFinite(w.hProp) ||
    !Number.isFinite(w.xProp) ||
    !Number.isFinite(w.yProp)
  ) {
    return true;
  }
  if (
    w.wProp <= 0 ||
    w.wProp > 1.5 ||
    w.hProp <= 0 ||
    w.hProp > 1.5 ||
    Math.abs(w.xProp) > 1.5 ||
    Math.abs(w.yProp) > 1.5
  ) {
    return true;
  }
  if (!Number.isFinite(w.aspectRatio) || w.aspectRatio <= 0) {
    return true;
  }
  return false;
};

export const dashboardNeedsProportionalMigration = (d: Dashboard): boolean =>
  d.widgets.some(widgetNeedsProportionalMigration);

export const migrateWidgetToProportional = (
  widget: WidgetData,
  savedViewportW: number | undefined,
  savedViewportH: number | undefined
): WidgetData => {
  const pixelW = widget.w > 0 && Number.isFinite(widget.w) ? widget.w : 200;
  const pixelH = widget.h > 0 && Number.isFinite(widget.h) ? widget.h : 200;

  const { xProp, yProp, wProp, hProp } = widget;
  const proportionsValid =
    typeof xProp === 'number' &&
    typeof yProp === 'number' &&
    typeof wProp === 'number' &&
    typeof hProp === 'number' &&
    Number.isFinite(xProp) &&
    Number.isFinite(yProp) &&
    Number.isFinite(wProp) &&
    Number.isFinite(hProp) &&
    wProp > 0 &&
    wProp <= 1.5 &&
    hProp > 0 &&
    hProp <= 1.5 &&
    Math.abs(xProp) <= 1.5 &&
    Math.abs(yProp) <= 1.5;
  if (proportionsValid) {
    return {
      ...widget,
      aspectRatio: pixelW / pixelH,
    };
  }

  const vpW =
    typeof savedViewportW === 'number' && savedViewportW >= 300
      ? savedViewportW
      : REFERENCE_VIEWPORT.w;
  const vpH =
    typeof savedViewportH === 'number' && savedViewportH >= 300
      ? savedViewportH
      : REFERENCE_VIEWPORT.h;

  const pixelX = Number.isFinite(widget.x) ? widget.x : 0;
  const pixelY = Number.isFinite(widget.y) ? widget.y : 0;

  const prop = pixelToProp(
    { x: pixelX, y: pixelY, w: pixelW, h: pixelH },
    vpW,
    vpH
  );

  return {
    ...widget,
    xProp: prop.xProp,
    yProp: prop.yProp,
    wProp: prop.wProp,
    hProp: prop.hProp,
    aspectRatio: pixelW / pixelH,
  };
};

export const migrateDashboardWidgets = (
  widgets: WidgetData[],
  savedViewportW: number | undefined,
  savedViewportH: number | undefined
): WidgetData[] => {
  let changed = false;
  const out = widgets.map((w) => {
    if (!widgetNeedsProportionalMigration(w)) return w;
    changed = true;
    return migrateWidgetToProportional(w, savedViewportW, savedViewportH);
  });
  return changed ? out : widgets;
};

export const hydrateWidgetPixels = (
  widget: WidgetData,
  vpW: number,
  vpH: number,
  stretchBehavior: 'fill' | 'preserve-aspect' = 'preserve-aspect'
): WidgetData => {
  if (
    typeof widget.xProp !== 'number' ||
    typeof widget.yProp !== 'number' ||
    typeof widget.wProp !== 'number' ||
    typeof widget.hProp !== 'number'
  ) {
    return widget;
  }
  const rect = computeWidgetPixelRect(
    {
      xProp: widget.xProp,
      yProp: widget.yProp,
      wProp: widget.wProp,
      hProp: widget.hProp,
      aspectRatio: widget.aspectRatio,
    },
    vpW,
    vpH,
    stretchBehavior
  );
  if (
    rect.x === widget.x &&
    rect.y === widget.y &&
    rect.w === widget.w &&
    rect.h === widget.h
  ) {
    return widget;
  }
  return { ...widget, x: rect.x, y: rect.y, w: rect.w, h: rect.h };
};

export { getSafeViewport };
