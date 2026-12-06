// Where a new Frame goes: a free spot in the part of the canvas on screen, so it lands in view without moving the view.
import type { SketchFrame } from '@/types/sketch';
import type { Rect } from './sketchOps';

/** The canvas area on screen and its zoom. */
export interface FrameArea {
  rect: Rect;
  zoom: number;
}

export const FRAME_GAP = 80;
// Screen px above a Frame for its name row, and above a new Frame for the selected Frame's bar too.
const LABEL_PX = 28;
const NEW_LABEL_PX = 72;
const EDGE_PX = 24;

/** The old spot: right of every Frame, level with the top one. */
export const besideFrames = (frames: SketchFrame[]) => ({
  x: frames.reduce((m, f) => Math.max(m, f.x + f.w), -FRAME_GAP) + FRAME_GAP,
  y: frames.length ? Math.min(...frames.map((f) => f.y)) : 0,
});

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const shown = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** A spot for a Frame of `size` that clears every Frame and its name, as far in view and as near the middle as it can. */
export function frameSpot(
  frames: SketchFrame[],
  size: { w: number; h: number },
  area?: FrameArea | null
): { x: number; y: number } {
  const beside = besideFrames(frames);
  if (!area || area.rect.w <= 0 || area.rect.h <= 0) return beside;
  const z = area.zoom;
  const label = LABEL_PX / z;
  const top = NEW_LABEL_PX / z;
  const edge = EDGE_PX / z;
  const view: Rect = {
    x: area.rect.x + edge,
    y: area.rect.y + top,
    w: area.rect.w - edge * 2,
    h: area.rect.h - top - edge,
  };
  // Each Frame with its name above it and a gap all round.
  const taken = frames.map((f) => ({
    x: f.x - FRAME_GAP,
    y: f.y - label - FRAME_GAP,
    w: f.w + FRAME_GAP * 2,
    h: f.h + label + FRAME_GAP * 2,
  }));
  const free = (x: number, y: number) => {
    const r = { x, y: y - label, w: size.w, h: size.h + label };
    return !taken.some((t) => overlaps(r, t));
  };
  const fits = (x: number, y: number) =>
    x >= view.x &&
    y >= view.y &&
    x + size.w <= view.x + view.w &&
    y + size.h <= view.y + view.h;
  if (fits(beside.x, beside.y) && free(beside.x, beside.y)) return beside;

  const cx = view.x + view.w / 2;
  const cy = view.y + view.h / 2;
  // About 60 steps across the larger side, on whole tens.
  const step = Math.max(
    10,
    Math.round(Math.max(view.w, view.h, size.w, size.h) / 600) * 10
  );
  const snap = (n: number) => Math.round(n / 10) * 10;
  const x0 = snap(view.x - size.w);
  const x1 = snap(view.x + view.w);
  const y0 = snap(view.y - size.h);
  const y1 = snap(view.y + view.h);
  let best: { x: number; y: number; seen: number; dist: number } | null = null;
  for (let y = y0; y <= y1; y += step) {
    for (let x = x0; x <= x1; x += step) {
      const seen = shown({ x, y, w: size.w, h: size.h }, view);
      if (seen <= 0 || !free(x, y)) continue;
      const dist = Math.hypot(x + size.w / 2 - cx, y + size.h / 2 - cy);
      if (
        !best ||
        seen > best.seen + 1e-6 ||
        (Math.abs(seen - best.seen) <= 1e-6 && dist < best.dist)
      )
        best = { x, y, seen, dist };
    }
  }
  return best ? { x: best.x, y: best.y } : beside;
}

/** Screen px a Frame's name row can take before it reaches the next Frame to its right or that Frame's name. */
export function labelRoom(
  frames: SketchFrame[],
  frame: SketchFrame,
  zoom: number
): number {
  const label = LABEL_PX / zoom;
  const top = frame.y - label;
  let right = Infinity;
  for (const g of frames) {
    if (g.id === frame.id || g.x <= frame.x) continue;
    if (g.y - label < frame.y && g.y + g.h > top) right = Math.min(right, g.x);
  }
  return Math.max(frame.w * zoom, (right - frame.x) * zoom - 12);
}
