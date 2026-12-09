// Drag-to-select on the Playground canvas: which Pieces a selection box picks.
import type { SketchPiece } from '@/types/sketch';
import { childPieces } from '@/utils/sketch';
import type { Rect } from './sketchOps';

/** The box between two points, whichever way it was dragged. */
export const rectFromPoints = (
  a: { x: number; y: number },
  b: { x: number; y: number }
): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y),
});

const touches = (a: Rect, b: Rect) =>
  a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

const encloses = (outer: Rect, inner: Rect) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.w <= outer.x + outer.w &&
  inner.y + inner.h <= outer.y + outer.h;

/** Pieces a box picks in one Frame: a covered container whole, a crossed one opened to its touched children. */
export function marqueePick(
  pieces: readonly SketchPiece[],
  frameId: string,
  box: Rect,
  rectOf: (id: string) => Rect | null
): string[] {
  const hasKids = new Set<string>();
  for (const p of pieces) if (p.parentId) hasKids.add(p.parentId);
  const out: string[] = [];
  const visit = (parentId: string | null) => {
    for (const c of childPieces(pieces, frameId, parentId)) {
      const r = rectOf(c.id);
      if (!r || !touches(box, r)) continue;
      if (!hasKids.has(c.id) || encloses(box, r)) {
        out.push(c.id);
        continue;
      }
      const before = out.length;
      visit(c.id);
      if (out.length === before) out.push(c.id);
    }
  };
  visit(null);
  return out;
}

/** Frames a box drawn on bare canvas covers whole. */
export const framesInBox = (
  frames: readonly { id: string; x: number; y: number; w: number; h: number }[],
  box: Rect
): string[] => frames.filter((f) => encloses(box, f)).map((f) => f.id);
