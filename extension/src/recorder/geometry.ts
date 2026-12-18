import type { WebTourFrame } from '@/types';
import { toUrlPattern } from '@/components/tours/web/studentData';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  w: number;
  h: number;
}

const MARGIN_PX = 200;
const MIN_CROP: Size = { w: 640, h: 360 };

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

export interface CropFraction {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const FULL_CROP: CropFraction = { x: 0, y: 0, w: 1, h: 1 };

export const cropFraction = (crop: Rect, image: Size): CropFraction => {
  const r = (n: number) => Math.round(clamp(n, 0, 1) * 10000) / 10000;
  return {
    x: r(crop.x / image.w),
    y: r(crop.y / image.h),
    w: r(crop.width / image.w),
    h: r(crop.height / image.h),
  };
};

export const blurInOriginal = <
  T extends { xPct: number; yPct: number; wPct: number; hPct: number },
>(
  boxes: readonly T[],
  crop: CropFraction
): T[] =>
  boxes.map((b) => ({
    ...b,
    xPct: crop.x * 100 + b.xPct * crop.w,
    yPct: crop.y * 100 + b.yPct * crop.h,
    wPct: b.wPct * crop.w,
    hPct: b.hPct * crop.h,
  }));

export function cropCss(target: Rect, viewport: Size): Rect {
  const want = {
    w: Math.max(target.width + 2 * MARGIN_PX, MIN_CROP.w),
    h: Math.max(target.height + 2 * MARGIN_PX, MIN_CROP.h),
  };
  const cx = target.x + target.width / 2;
  const cy = target.y + target.height / 2;
  const w = Math.min(want.w, viewport.w);
  const h = Math.min(want.h, viewport.h);
  return {
    x: clamp(cx - w / 2, 0, viewport.w - w),
    y: clamp(cy - h / 2, 0, viewport.h - h),
    width: w,
    height: h,
  };
}

export function cropRect(
  target: Rect | null,
  viewport: Size,
  image: Size
): Rect {
  const full = { x: 0, y: 0, width: image.w, height: image.h };
  if (!target || viewport.w <= 0 || viewport.h <= 0) return full;
  const sx = image.w / viewport.w;
  const sy = image.h / viewport.h;
  const c = cropCss(target, viewport);
  return {
    x: Math.round(c.x * sx),
    y: Math.round(c.y * sy),
    width: Math.round(c.width * sx),
    height: Math.round(c.height * sy),
  };
}

export function pictureTarget(
  target: Rect,
  viewport: Size
): {
  target: { x: number; y: number; w: number; h: number };
  cssW: number;
} | null {
  if (viewport.w <= 0 || viewport.h <= 0) return null;
  const c = cropCss(target, viewport);
  if (c.width <= 0 || c.height <= 0) return null;
  const r = (n: number) => Math.round(clamp(n, 0, 1) * 10000) / 10000;
  const x = r((target.x - c.x) / c.width);
  const y = r((target.y - c.y) / c.height);
  return {
    target: {
      x,
      y,
      w: Math.min(r(target.width / c.width), r(1 - x)),
      h: Math.min(r(target.height / c.height), r(1 - y)),
    },
    cssW: Math.round(c.width),
  };
}

export function toBox(
  target: Rect,
  viewport: Size
): { x: number; y: number; w: number; h: number } | undefined {
  if (viewport.w <= 0 || viewport.h <= 0) return undefined;
  const r = (n: number) => Math.round(clamp(n, 0, 1) * 1000) / 1000;
  return {
    x: r(target.x / viewport.w),
    y: r(target.y / viewport.h),
    w: r(target.width / viewport.w),
    h: r(target.height / viewport.h),
  };
}

export interface FrameInfo {
  frameId: number;
  parentFrameId: number;
  url: string;
}

export function framePath(
  frames: readonly FrameInfo[],
  frameId: number
): WebTourFrame[] | null {
  const byId = new Map(frames.map((f) => [f.frameId, f]));
  const chain: FrameInfo[] = [];
  for (let f = byId.get(frameId); f && f.frameId !== 0;) {
    chain.unshift(f);
    if (chain.length > 10) return null;
    f = byId.get(f.parentFrameId);
  }
  if (frameId !== 0 && chain[0]?.parentFrameId !== 0) return null;
  const out: WebTourFrame[] = [];
  for (const f of chain) {
    const siblings = frames
      .filter((s) => s.parentFrameId === f.parentFrameId)
      .sort((a, b) => a.frameId - b.frameId);
    out.push({
      urlPattern: toUrlPattern(f.url) ?? '*',
      index: siblings.findIndex((s) => s.frameId === f.frameId),
    });
  }
  return out;
}

export const offsetRect = (r: Rect, by: { x: number; y: number }): Rect => ({
  ...r,
  x: r.x + by.x,
  y: r.y + by.y,
});
