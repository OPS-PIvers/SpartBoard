// Screen/canvas conversions and DOM measurement for the Playground canvas.
import type { Rect } from './sketchOps';

export interface View {
  x: number;
  y: number;
  zoom: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;
export const GRID_PX = 8;

export const clampZoom = (z: number) =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/** The stops the zoom buttons and shortcuts walk through. */
export const ZOOM_STEPS = [
  0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4,
] as const;

/** The next stop above (dir 1) or below (dir -1) the current zoom. */
export const stepZoom = (zoom: number, dir: 1 | -1): number => {
  const next =
    dir > 0
      ? ZOOM_STEPS.find((s) => s > zoom * 1.01)
      : [...ZOOM_STEPS].reverse().find((s) => s < zoom * 0.99);
  return next ?? (dir > 0 ? MAX_ZOOM : MIN_ZOOM);
};

/** Zoom factor for one Ctrl+wheel event: a mouse notch moves about 10%, a trackpad pinch stays continuous. */
export const wheelZoomFactor = (deltaY: number, deltaMode = 0): number => {
  const px =
    deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  return Math.exp(-Math.max(-0.1, Math.min(0.1, px * 0.01)));
};

/** Canvas point under a viewport-relative screen point. */
export const toCanvas = (v: View, sx: number, sy: number) => ({
  x: (sx - v.x) / v.zoom,
  y: (sy - v.y) / v.zoom,
});

/** Zooms around a fixed screen point. */
export const zoomAt = (
  v: View,
  nextZoom: number,
  sx: number,
  sy: number
): View => {
  const zoom = clampZoom(nextZoom);
  const c = toCanvas(v, sx, sy);
  return { zoom, x: sx - c.x * zoom, y: sy - c.y * zoom };
};

/** Screen point the zoom buttons hold still: the selection's centre when it is on screen, else the view centre. */
export const zoomFocus = (
  v: View,
  w: number,
  h: number,
  sel: Rect | null
): { x: number; y: number } => {
  if (sel) {
    const x = (sel.x + sel.w / 2) * v.zoom + v.x;
    const y = (sel.y + sel.h / 2) * v.zoom + v.y;
    if (x >= 0 && x <= w && y >= 0 && y <= h) return { x, y };
  }
  return { x: w / 2, y: h / 2 };
};

/** A view that shows `r` inside a viewport of `w` x `h` with a margin. */
export const fitView = (
  r: Rect,
  w: number,
  h: number,
  margin = 48,
  maxZoom = 1
): View => {
  const zoom = clampZoom(
    Math.min(
      (w - margin * 2) / Math.max(r.w, 1),
      (h - margin * 2) / Math.max(r.h, 1),
      maxZoom
    )
  );
  return {
    zoom,
    x: (w - r.w * zoom) / 2 - r.x * zoom,
    y: (h - r.h * zoom) / 2 - r.y * zoom,
  };
};

/** Grid spacing in canvas units that keeps lines at least 6 screen px apart; it is also the snap step. */
export const gridStep = (zoom: number) => {
  let step = GRID_PX;
  while (step * zoom < 6) step *= 4;
  return step;
};

export const snapToGrid = (n: number, step = GRID_PX) =>
  Math.round(n / step) * step;

/** A Piece's rect in its Frame's coordinates, measured from the page so rows and columns are exact. */
export function measurePiece(
  frameBody: HTMLElement | null,
  id: string,
  zoom: number
): Rect | null {
  if (!frameBody) return null;
  const el = frameBody.querySelector<HTMLElement>(
    `[data-piece-id="${CSS.escape(id)}"]`
  );
  if (!el) return null;
  const f = frameBody.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return {
    x: (r.left - f.left) / zoom,
    y: (r.top - f.top) / zoom,
    w: r.width / zoom,
    h: r.height / zoom,
  };
}

/** A linked Piece's box as drawn, in its Frame's own view or its Packed preview, and the other leaf Pieces beside it. */
export function measureLinkSource(
  frameBody: HTMLElement | null,
  id: string,
  zoom: number
): { rect: Rect; others: Rect[] } | null {
  if (!frameBody) return null;
  const sel = CSS.escape(id);
  const el = frameBody.querySelector<HTMLElement>(
    `[data-piece-id="${sel}"], [data-preview-piece-id="${sel}"]`
  );
  if (!el) return null;
  const f = frameBody.getBoundingClientRect();
  const toRect = (n: Element): Rect => {
    const r = n.getBoundingClientRect();
    return {
      x: (r.left - f.left) / zoom,
      y: (r.top - f.top) / zoom,
      w: r.width / zoom,
      h: r.height / zoom,
    };
  };
  const any = '[data-piece-id], [data-preview-piece-id]';
  const others = [...frameBody.querySelectorAll(any)]
    .filter(
      (n) =>
        n !== el && !n.contains(el) && !el.contains(n) && !n.querySelector(any)
    )
    .map(toRect);
  return { rect: toRect(el), others };
}

/** Like measurePiece, but from inside the Piece's border, where its children are placed. */
export function measurePieceInner(
  frameBody: HTMLElement | null,
  id: string,
  zoom: number
): Rect | null {
  const r = measurePiece(frameBody, id, zoom);
  const el = frameBody?.querySelector<HTMLElement>(
    `[data-piece-id="${CSS.escape(id)}"]`
  );
  if (!r || !el) return r;
  return { ...r, x: r.x + el.clientLeft, y: r.y + el.clientTop };
}

/** Ruler tick spacing in canvas units that keeps ticks at least ~60 screen px apart. */
export const rulerStep = (zoom: number) => {
  for (const s of [5, 10, 20, 50, 100, 200, 500, 1000, 2000])
    if (s * zoom >= 60) return s;
  return 5000;
};

/** The smallest rect around all of `rects`, or null for none. */
export const unionRect = (rects: readonly Rect[]): Rect | null => {
  if (!rects.length) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const x2 = Math.max(...rects.map((r) => r.x + r.w));
  const y2 = Math.max(...rects.map((r) => r.y + r.h));
  return { x, y, w: x2 - x, h: y2 - y };
};

/** The view for a two-finger gesture: the canvas point under the first midpoint follows the fingers, scaled by their spread. */
export const pinchView = (
  v0: View,
  mid0: { x: number; y: number },
  spread0: number,
  mid: { x: number; y: number },
  spread: number
): View => {
  const zoom = clampZoom(v0.zoom * (spread / Math.max(spread0, 1)));
  const c = toCanvas(v0, mid0.x, mid0.y);
  return { zoom, x: mid.x - c.x * zoom, y: mid.y - c.y * zoom };
};
