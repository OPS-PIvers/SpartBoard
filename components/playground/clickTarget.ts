// Which Piece a click on the canvas selects, so clicks land on what a person sees.
import type { SketchPiece } from '@/types/sketch';

const NO_BG =
  /^bg-(transparent|none|\[(transparent|rgba\([^)]*,0\)|#0000|#00000000)\]|.*\/0)$/;
// A border width class; a colour alone draws nothing.
const BORDER_WIDTH = /^border(-[xytrblse])?(-([1-9]\d*|\[[^\]]+\]))?$/;

/** True when a Piece paints something of its own: a fill, a border or a shadow. */
export const drawsBox = (p: SketchPiece): boolean => {
  if (p.kind !== 'box') return true;
  const s = p.style ?? {};
  const bg = !!s.bg && !NO_BG.test(s.bg);
  const border =
    !!s.border &&
    !/\bborder-transparent\b/.test(s.border) &&
    s.border.split(/\s+/).some((t) => BORDER_WIDTH.test(t));
  const shadow = !!s.shadow && !/^shadow-none$/.test(s.shadow);
  return bg || border || shadow;
};

const isLeaf = (p: SketchPiece) => p.kind === 'text' || p.kind === 'icon';

/** A button's label or icon selects the button; an empty spot in an unpainted box passes to the nearest painted one. */
export function clickTarget(
  pieces: readonly SketchPiece[],
  piece: SketchPiece,
  opts: { onEmpty: boolean; deep: boolean }
): SketchPiece {
  if (opts.deep) return piece;
  const byId = (id: string | null) =>
    id ? pieces.find((p) => p.id === id) : undefined;
  const parent = byId(piece.parentId);
  if (isLeaf(piece) && parent?.kind === 'box' && drawsBox(parent)) {
    const kids = pieces.filter((p) => p.parentId === parent.id);
    if (kids.length <= 2 && kids.every(isLeaf)) return parent;
  }
  if (opts.onEmpty && !drawsBox(piece)) {
    for (let up = parent; up; up = byId(up.parentId)) {
      if (drawsBox(up)) return up;
    }
  }
  return piece;
}
