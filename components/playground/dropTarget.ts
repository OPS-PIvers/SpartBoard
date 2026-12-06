// Which box a dragged Piece drops into: the one painted at the pointer, never one hidden under it.
import type { SketchPiece } from '@/types/sketch';
import type { Rect } from './sketchOps';

export interface DropBox {
  id: string;
  rect: Rect;
}

/** `hitIds` are the Frame's Piece ids under the pointer, topmost first; null drops onto the Frame. */
export function pieceDropTarget<D extends DropBox>(
  pieces: readonly SketchPiece[],
  hitIds: readonly string[],
  drops: readonly D[],
  moving: ReadonlySet<string>,
  pt: { x: number; y: number }
): D | null {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const dropById = new Map(drops.map((d) => [d.id, d]));
  const inside = (r: Rect) =>
    pt.x >= r.x && pt.y >= r.y && pt.x <= r.x + r.w && pt.y <= r.y + r.h;
  const top = hitIds.find((id) => byId.has(id) && !moving.has(id));
  let cur = top ? byId.get(top) : undefined;
  while (cur) {
    const d = dropById.get(cur.id);
    if (d && inside(d.rect)) return d;
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return null;
}
