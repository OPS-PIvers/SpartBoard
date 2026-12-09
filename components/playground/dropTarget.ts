// Which box a dragged Piece drops into: the one painted at the pointer, never one hidden under it.
import type { Rect } from './sketchOps';

export interface DropBox {
  id: string;
  rect: Rect;
}

// Rounding slack, so a part that fills its box still fits back into it.
const FIT_SLACK = 1;

/** `hitIds` are the Piece ids under the pointer, topmost first; null drops onto the Frame. */
export function pieceDropTarget<D extends DropBox>(
  hitIds: readonly string[],
  drops: readonly D[],
  moving: ReadonlySet<string>,
  pt: { x: number; y: number },
  moved?: Rect
): D | null {
  const dropById = new Map(drops.map((d) => [d.id, d]));
  const inside = (r: Rect) =>
    pt.x >= r.x && pt.y >= r.y && pt.x <= r.x + r.w && pt.y <= r.y + r.h;
  // A box takes only what fits in it, so a part dropped over a same-size part stays its sibling.
  const fits = (r: Rect) =>
    !moved ||
    (moved.x >= r.x - FIT_SLACK &&
      moved.y >= r.y - FIT_SLACK &&
      moved.x + moved.w <= r.x + r.w + FIT_SLACK &&
      moved.y + moved.h <= r.y + r.h + FIT_SLACK);
  for (const id of hitIds) {
    const d = dropById.get(id);
    if (d && !moving.has(id) && inside(d.rect) && fits(d.rect)) return d;
  }
  return null;
}
