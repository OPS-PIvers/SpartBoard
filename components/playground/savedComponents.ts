// Save as component: a group of layers kept to reuse, and the edits that put one back on a Frame.
import {
  COMPONENT_FRAME_ID,
  MAX_COMPONENT_PIECES,
  type SavedComponent,
  type Sketch,
  type SketchPiece,
} from '@/types/sketch';
import { childPieces, newSketchId } from '@/utils/sketch';
import {
  absoluteRect,
  growToFit,
  removePieces,
  subtreeIds,
  topmostIds,
} from './sketchOps';

/** What a save writes, before the store adds the id, person and times. */
export type ComponentDraft = Pick<
  SavedComponent,
  'name' | 'w' | 'h' | 'pieces'
>;

export const MAX_COMPONENT_NAME = 80;

// Bytes; matches the connector's cap and leaves room under Firestore's 1 MiB document limit.
const MAX_COMPONENT_BYTES = 800_000;

/** True when a component is too big to store, so a retry can never work. */
export const componentTooLarge = (draft: ComponentDraft): boolean =>
  new TextEncoder().encode(JSON.stringify(draft)).length > MAX_COMPONENT_BYTES;

/** Every Piece of a Frame in the order it is painted, back to front. */
const paintOrder = (s: Sketch, frameId: string): Map<string, number> => {
  const out = new Map<string, number>();
  const walk = (parentId: string | null) => {
    for (const p of childPieces(s.pieces, frameId, parentId)) {
      if (out.has(p.id)) continue;
      out.set(p.id, out.size);
      walk(p.id);
    }
  };
  walk(null);
  return out;
};

/** Drag data type for a saved component dropped on the canvas; the data is its id. */
export const COMPONENT_DRAG_TYPE = 'application/x-playground-component';

const round = (n: number) => Math.round(n);

const withoutLink = (p: SketchPiece): SketchPiece => {
  if (!p.link) return p;
  const rest = { ...p };
  delete rest.link;
  return rest;
};

/** The picked layers and everything inside them, with the top ones placed from the group's top-left corner. */
export function componentFromSelection(
  s: Sketch,
  ids: readonly string[],
  name: string
): ComponentDraft | null {
  const roots = topmostIds(s, ids);
  const rects = roots.flatMap((id) => {
    const r = absoluteRect(s, id);
    return r ? [{ id, r }] : [];
  });
  if (!rects.length) return null;
  const left = Math.min(...rects.map((x) => x.r.x));
  const top = Math.min(...rects.map((x) => x.r.y));
  const right = Math.max(...rects.map((x) => x.r.x + x.r.w));
  const bottom = Math.max(...rects.map((x) => x.r.y + x.r.h));
  const rootRect = new Map(rects.map((x) => [x.id, x.r]));
  const keep = new Set<string>();
  for (const { id } of rects) for (const x of subtreeIds(s, id)) keep.add(x);
  if (keep.size > MAX_COMPONENT_PIECES) return null;
  // Top layers keep the stacking they had on the Frame, back to front.
  const frameId = s.pieces.find((p) => p.id === rects[0].id)?.frameId ?? '';
  const painted = paintOrder(s, frameId);
  const rootOrder = new Map(
    rects
      .map((x) => x.id)
      .sort((a, b) => (painted.get(a) ?? 0) - (painted.get(b) ?? 0))
      .map((id, i) => [id, i])
  );
  const pieces = s.pieces
    .filter((p) => keep.has(p.id))
    .map((p): SketchPiece => {
      const r = rootRect.get(p.id);
      const moved = r
        ? {
            ...p,
            parentId: null,
            order: rootOrder.get(p.id) ?? 0,
            x: round(r.x - left),
            y: round(r.y - top),
            w: round(r.w),
            h: round(r.h),
          }
        : p;
      return withoutLink({ ...moved, frameId: COMPONENT_FRAME_ID });
    });
  return {
    name: name.trim().slice(0, MAX_COMPONENT_NAME) || 'Component',
    w: Math.max(1, round(right - left)),
    h: Math.max(1, round(bottom - top)),
    pieces,
  };
}

/** The component's top layers, lowest first. */
export const componentRoots = (c: Pick<SavedComponent, 'pieces'>) =>
  childPieces(c.pieces, COMPONENT_FRAME_ID, null);

const nextOrder = (s: Sketch, frameId: string, parentId: string | null) =>
  childPieces(s.pieces, frameId, parentId).reduce(
    (m, p) => Math.max(m, p.order + 1),
    0
  );

/** New copies of a saved component's layers, its top-left corner at `at` inside the parent. */
export function placeComponent(
  s: Sketch,
  c: Pick<SavedComponent, 'pieces'>,
  frameId: string,
  parentId: string | null,
  at: { x: number; y: number },
  order = nextOrder(s, frameId, parentId)
): { sketch: Sketch; ids: string[] } {
  const idMap = new Map(c.pieces.map((p) => [p.id, newSketchId()]));
  const roots = componentRoots(c);
  const rootOrder = new Map(roots.map((p, i) => [p.id, order + i]));
  const copies = c.pieces.map((p): SketchPiece => {
    const isRoot = rootOrder.has(p.id);
    const parent = p.parentId ? idMap.get(p.parentId) : undefined;
    return {
      ...p,
      id: idMap.get(p.id) as string,
      frameId,
      parentId: isRoot ? parentId : (parent ?? parentId),
      x: isRoot ? round(at.x + p.x) : p.x,
      y: isRoot ? round(at.y + p.y) : p.y,
      order: rootOrder.get(p.id) ?? p.order,
    };
  });
  // Siblings stacked above the new layers move up to make room.
  const shift = roots.length;
  const others =
    order < nextOrder(s, frameId, parentId)
      ? s.pieces.map((p) =>
          p.frameId === frameId && p.parentId === parentId && p.order >= order
            ? { ...p, order: p.order + shift }
            : p
        )
      : s.pieces;
  return {
    sketch: growToFit({ ...s, pieces: [...others, ...copies] }, parentId),
    ids: roots.map((p) => idMap.get(p.id) as string),
  };
}

/** Swaps one layer for a saved component in the same spot and stacking place. */
export function replaceWithComponent(
  s: Sketch,
  pieceId: string,
  c: Pick<SavedComponent, 'pieces'>
): { sketch: Sketch; ids: string[] } {
  const old = s.pieces.find((p) => p.id === pieceId);
  if (!old) return { sketch: s, ids: [] };
  return placeComponent(
    removePieces(s, [pieceId]),
    c,
    old.frameId,
    old.parentId,
    { x: old.x, y: old.y },
    old.order
  );
}
