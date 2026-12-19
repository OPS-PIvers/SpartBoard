import { SNAP_LAYOUT_CONSTANTS } from './layoutMath';

export const REFERENCE_VIEWPORT = { w: 1920, h: 1080 } as const;

export const MIN_PIXEL_W = 100;
export const MIN_PIXEL_H = 60;

export type StretchBehavior = 'fill' | 'preserve-aspect';

export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ProportionalRect {
  xProp: number;
  yProp: number;
  wProp: number;
  hProp: number;
}

export const getSafeViewport = (vpW: number, vpH: number) => {
  const { PADDING } = SNAP_LAYOUT_CONSTANTS;
  return {
    safeW: Math.max(1, vpW - PADDING * 2),
    safeH: Math.max(1, vpH - PADDING * 2),
    padding: PADDING,
  };
};

export const pixelToProp = (
  rect: PixelRect,
  vpW: number,
  vpH: number
): ProportionalRect => {
  const { safeW, safeH, padding } = getSafeViewport(vpW, vpH);
  return {
    xProp: (rect.x - padding) / safeW,
    yProp: (rect.y - padding) / safeH,
    wProp: rect.w / safeW,
    hProp: rect.h / safeH,
  };
};

export const propToPixel = (
  prop: ProportionalRect,
  vpW: number,
  vpH: number
): PixelRect => {
  const { safeW, safeH, padding } = getSafeViewport(vpW, vpH);
  return {
    x: padding + prop.xProp * safeW,
    y: padding + prop.yProp * safeH,
    w: prop.wProp * safeW,
    h: prop.hProp * safeH,
  };
};

export const fitAspectInside = (
  outer: PixelRect,
  aspectRatio: number
): PixelRect => {
  if (!Number.isFinite(aspectRatio) || aspectRatio <= 0) return outer;
  const outerAspect = outer.w / Math.max(1, outer.h);
  if (outerAspect > aspectRatio) {
    const fittedW = outer.h * aspectRatio;
    return {
      x: outer.x + (outer.w - fittedW) / 2,
      y: outer.y,
      w: fittedW,
      h: outer.h,
    };
  }
  const fittedH = outer.w / aspectRatio;
  return {
    x: outer.x,
    y: outer.y + (outer.h - fittedH) / 2,
    w: outer.w,
    h: fittedH,
  };
};

export const applyMinSize = (
  rect: PixelRect,
  minW = MIN_PIXEL_W,
  minH = MIN_PIXEL_H
): PixelRect => ({
  x: rect.x,
  y: rect.y,
  w: Math.max(rect.w, minW),
  h: Math.max(rect.h, minH),
});

export const applyMinSizePreserveAspect = (
  rect: PixelRect,
  minW = MIN_PIXEL_W,
  minH = MIN_PIXEL_H
): PixelRect => {
  if (rect.w <= 0 || rect.h <= 0) return applyMinSize(rect, minW, minH);
  const scale = Math.max(1, minW / rect.w, minH / rect.h);
  const w = rect.w * scale;
  const h = rect.h * scale;
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
};

export interface ComputeWidgetPixelRectInput {
  xProp: number;
  yProp: number;
  wProp: number;
  hProp: number;
  aspectRatio?: number;
}

export const computeWidgetPixelRect = (
  widget: ComputeWidgetPixelRectInput,
  vpW: number,
  vpH: number,
  stretchBehavior: StretchBehavior = 'preserve-aspect',
  minW = MIN_PIXEL_W,
  minH = MIN_PIXEL_H
): PixelRect => {
  const outer = propToPixel(widget, vpW, vpH);
  let rect = outer;
  const { aspectRatio } = widget;
  const aspectFitted =
    stretchBehavior === 'preserve-aspect' &&
    typeof aspectRatio === 'number' &&
    Number.isFinite(aspectRatio) &&
    aspectRatio > 0;
  if (aspectFitted) {
    rect = fitAspectInside(outer, aspectRatio);
  }
  rect = aspectFitted
    ? applyMinSizePreserveAspect(rect, minW, minH)
    : applyMinSize(rect, minW, minH);
  return {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    w: Math.round(rect.w),
    h: Math.round(rect.h),
  };
};
