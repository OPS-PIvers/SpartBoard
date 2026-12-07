// Dragging several layers at once: what a press picks up and how the group leaves and joins rows.
import type { Sketch, SketchPiece } from '@/types/sketch';
import { reparentPiece, topmostIds, type Rect } from './sketchOps';

/** The selected layer a press lands in: the hit Piece itself or the selected layer around it. */
export function selectedAround(
  pieces: readonly SketchPiece[],
  hit: SketchPiece,
  selected: readonly string[]
): string | null {
  if (!selected.length) return null;
  const set = new Set(selected);
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const seen = new Set<string>();
  for (
    let at: SketchPiece | undefined = hit;
    at && !seen.has(at.id);
    at = at.parentId ? byId.get(at.parentId) : undefined
  ) {
    if (set.has(at.id)) return at.id;
    seen.add(at.id);
  }
  return null;
}

/** Lifts the group's layers that sit in a row or column out to the Frame, where they can move freely. */
export function floatGroup(
  s: Sketch,
  ids: readonly string[],
  abs0: ReadonlyMap<string, Rect>
): { sketch: Sketch; floated: string[] } {
  const floated: string[] = [];
  let next = s;
  for (const id of topmostIds(s, ids)) {
    const p = next.pieces.find((x) => x.id === id);
    const parent = p?.parentId
      ? next.pieces.find((x) => x.id === p.parentId)
      : null;
    const abs = abs0.get(id);
    if (!p || !parent?.layout || !abs) continue;
    next = reparentPiece(next, id, null, abs);
    floated.push(id);
  }
  return { sketch: next, floated };
}

/** Drops the group's top layers into one parent (null is the Frame), in their order, at their spots. */
export function dropGroup(
  s: Sketch,
  roots: readonly string[],
  parentId: string | null,
  absAt: ReadonlyMap<string, { x: number; y: number }>,
  opts: { index?: number; row?: boolean } = {}
): Sketch {
  const { index, row } = opts;
  const order = (id: string) => s.pieces.find((p) => p.id === id)?.order ?? 0;
  const sorted = [...roots].sort((a, b) => {
    const pa = absAt.get(a);
    const pb = absAt.get(b);
    if (!pa || !pb) return order(a) - order(b);
    return row ? pa.x - pb.x || pa.y - pb.y : pa.y - pb.y || pa.x - pb.x;
  });
  let next = s;
  sorted.forEach((id, i) => {
    const at = absAt.get(id);
    if (!at) return;
    next = reparentPiece(
      next,
      id,
      parentId,
      at,
      index === undefined ? undefined : index + i
    );
  });
  return next;
}
