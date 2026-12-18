import { ZOOM_MIN } from './zoomMapping';

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface Point {
  x: number;
  y: number;
}

export const getWorldBounds = (vw: number, vh: number): Bounds => {
  const xPad = (vw * (1 / ZOOM_MIN - 1)) / 2;
  const yPad = (vh * (1 / ZOOM_MIN - 1)) / 2;
  return { minX: -xPad, maxX: vw + xPad, minY: -yPad, maxY: vh + yPad };
};

export const getPanRange = (zoom: number, vw: number, vh: number): Bounds => {
  const halfX = Math.max(0, (vw * (zoom / ZOOM_MIN - 1)) / 2);
  const halfY = Math.max(0, (vh * (zoom / ZOOM_MIN - 1)) / 2);
  return { minX: -halfX, maxX: halfX, minY: -halfY, maxY: halfY };
};

export const clampPan = (
  pan: Point,
  zoom: number,
  vw: number,
  vh: number
): Point => {
  const r = getPanRange(zoom, vw, vh);
  return {
    x: Math.min(r.maxX, Math.max(r.minX, pan.x)),
    y: Math.min(r.maxY, Math.max(r.minY, pan.y)),
  };
};

export const clampWidgetToWorld = (
  x: number,
  y: number,
  w: number,
  h: number,
  vw: number,
  vh: number
): Point => {
  const b = getWorldBounds(vw, vh);
  const worldW = b.maxX - b.minX;
  const worldH = b.maxY - b.minY;
  const cx = w >= worldW ? b.minX : Math.min(b.maxX - w, Math.max(b.minX, x));
  const cy = h >= worldH ? b.minY : Math.min(b.maxY - h, Math.max(b.minY, y));
  return { x: cx, y: cy };
};

export const viewportToWrapper = (
  point: Point,
  zoom: number,
  pan: Point,
  vw: number,
  vh: number
): Point => ({
  x: vw / 2 + (point.x - vw / 2 - pan.x) / zoom,
  y: vh / 2 + (point.y - vh / 2 - pan.y) / zoom,
});

export const computeCursorAnchoredPan = (
  cursor: Point,
  oldZoom: number,
  oldPan: Point,
  newZoom: number,
  vw: number,
  vh: number
): Point => {
  const px =
    cursor.x - vw / 2 - (newZoom * (cursor.x - vw / 2 - oldPan.x)) / oldZoom;
  const py =
    cursor.y - vh / 2 - (newZoom * (cursor.y - vh / 2 - oldPan.y)) / oldZoom;
  return clampPan({ x: px, y: py }, newZoom, vw, vh);
};
