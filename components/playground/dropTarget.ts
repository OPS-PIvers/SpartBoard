// Which box a dragged Piece drops into: the one painted at the pointer, never one hidden under it.
import type { Rect } from './sketchOps';

export interface DropBox {
  id: string;
  rect: Rect;
}

/** `hitIds` are the Piece ids under the pointer, topmost first; null drops onto the Frame. */
export function pieceDropTarget<D extends DropBox>(
  hitIds: readonly string[],
  drops: readonly D[],
  moving: ReadonlySet<string>,
  pt: { x: number; y: number }
): D | null {
  const dropById = new Map(drops.map((d) => [d.id, d]));
  const inside = (r: Rect) =>
    pt.x >= r.x && pt.y >= r.y && pt.x <= r.x + r.w && pt.y <= r.y + r.h;
  for (const id of hitIds) {
    const d = dropById.get(id);
    if (d && !moving.has(id) && inside(d.rect)) return d;
  }
  return null;
}
