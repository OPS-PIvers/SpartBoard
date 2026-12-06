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

/** A view that shows `r` inside a viewport of `w` x `h` with a margin. */
export const fitView = (r: Rect, w: number, h: number, margin = 48): View => {
  const zoom = clampZoom(
    Math.min(
      (w - margin * 2) / Math.max(r.w, 1),
      (h - margin * 2) / Math.max(r.h, 1),
      1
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
