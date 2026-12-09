// Resizing several selected Pieces or Frames together through one box around them all.

import type { Sketch, SketchPiece, TextRun } from '@/types/sketch';
import type { Rect } from './sketchOps';
import { pieceZoom, withZoom } from '@/utils/pieceStyle';

export type GroupHandle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export const isCornerHandle = (h: GroupHandle) => h.length === 2;

/** The group box after a handle drag: corners keep the shape unless `free`, sides stretch one way. */
export function groupBoxAfterDrag(
  box: Rect,
  h: GroupHandle,
  dx: number,
  dy: number,
  free: boolean,
  min: number | { w: number; h: number }
): Rect {
  // A side never shrinks below `min`, or below its start when it began smaller.
  const minW = Math.min(typeof min === 'number' ? min : min.w, box.w);
  const minH = Math.min(typeof min === 'number' ? min : min.h, box.h);
  let w = box.w;
  let hh = box.h;
  if (h.includes('e')) w = box.w + dx;
  if (h.includes('w')) w = box.w - dx;
  if (h.includes('s')) hh = box.h + dy;
  if (h.includes('n')) hh = box.h - dy;
  if (isCornerHandle(h) && !free) {
    const sx = box.w > 0 ? w / box.w : 1;
    const sy = box.h > 0 ? hh / box.h : 1;
    const floor = Math.max(
      box.w > 0 ? minW / box.w : 0,
      box.h > 0 ? minH / box.h : 0
    );
    const s = Math.max(floor, Math.max(sx, sy));
    w = box.w * s;
    hh = box.h * s;
  } else {
    w = Math.max(minW, w);
    hh = Math.max(minH, hh);
  }
  return {
    x: h.includes('w') ? box.x + box.w - w : box.x,
    y: h.includes('n') ? box.y + box.h - hh : box.y,
    w,
    h: hh,
  };
}

/** Where `r` lands when `from` is stretched onto `to`. */
export function mapRect(r: Rect, from: Rect, to: Rect): Rect {
  const sx = from.w > 0 ? to.w / from.w : 1;
  const sy = from.h > 0 ? to.h / from.h : 1;
  return {
    x: to.x + (r.x - from.x) * sx,
    y: to.y + (r.y - from.y) * sy,
    w: r.w * sx,
    h: r.h * sy,
  };
}

const NAMED_TEXT_PX: Record<string, number> = {
  'text-xs': 12,
  'text-sm': 14,
  'text-base': 16,
  'text-lg': 18,
  'text-xl': 20,
  'text-2xl': 24,
  'text-3xl': 30,
  'text-4xl': 36,
  'text-5xl': 48,
  'text-6xl': 60,
  'text-7xl': 72,
  'text-8xl': 96,
  'text-9xl': 128,
};

/** The font size in px a single text-size class sets, or null when it isn't one. */
export function textSizePx(cls: string): number | null {
  if (cls in NAMED_TEXT_PX) return NAMED_TEXT_PX[cls];
  const m = /^text-\[(\d*\.?\d+)(px|rem)\]$/.exec(cls);
  if (!m) return null;
  return m[2] === 'rem' ? Number(m[1]) * 16 : Number(m[1]);
}

const ARBITRARY_PX = /^(leading|tracking)-\[(-?\d*\.?\d+)px\]$/;

const NAMED_LEADING = /^leading-(\d+)$/;

const roundPx = (n: number) => Math.round(n * 10) / 10;

/** A style value with its font size (and pixel line height or spacing) scaled by `s`; `basePx` stands in when it has none. */
export function scaleTextClasses(
  value: string | undefined,
  s: number,
  basePx: number | null
): string | undefined {
  const tokens = (value ?? '').split(/\s+/).filter(Boolean);
  let sized = false;
  const out = tokens.map((cls) => {
    const px = textSizePx(cls);
    if (px !== null) {
      sized = true;
      return `text-[${roundPx(px * s)}px]`;
    }
    // A size we can't read, such as `text-sm/6` or `text-[1em]`, stays as it is.
    if (
      /^text-\[(?!#|rgb|hsl|oklch|color)[^\]]+\]$|^text-[a-z0-9]+\/\S+$/.test(
        cls
      )
    )
      sized = true;
    const m = ARBITRARY_PX.exec(cls);
    if (m) return `${m[1]}-[${roundPx(Number(m[2]) * s)}px]`;
    // A fixed Tailwind line height such as leading-5 is 0.25rem a step.
    const lead = NAMED_LEADING.exec(cls);
    if (lead) return `leading-[${roundPx(Number(lead[1]) * 4 * s)}px]`;
    return cls;
  });
  if (!sized && basePx) out.push(`text-[${roundPx(basePx * s)}px]`);
  return out.length ? out.join(' ') : undefined;
}

function scaleTextPiece(
  p: SketchPiece,
  s: number,
  basePx: number | null,
  linePx: number | null = null
): SketchPiece {
  // A real component can't take a font size, so it zooms as a whole.
  if (p.kind === 'component') {
    const { turn: _turn, ...rest } = p.style ?? {};
    const turn = withZoom(p.style?.turn, pieceZoom(p.style) * s);
    return { ...p, style: turn ? { ...rest, turn } : rest };
  }
  if (p.kind !== 'text') return p;
  const style = { ...p.style };
  // Firestore refuses undefined, so a key is set only when it has a value.
  const textSize = scaleTextClasses(style.textSize, s, basePx);
  if (textSize) style.textSize = textSize;
  if (style.leading) style.leading = scaleTextClasses(style.leading, s, null);
  // An inherited fixed line height would stay put while the letters grow.
  else if (linePx) style.leading = `leading-[${roundPx(linePx * s)}px]`;
  if (style.tracking)
    style.tracking = scaleTextClasses(style.tracking, s, null);
  const scaled: SketchPiece = { ...p, style };
  if (!p.runs) return scaled;
  const runs: TextRun[] = p.runs.map((r) =>
    r.style?.textSize
      ? {
          ...r,
          style: {
            ...r.style,
            textSize: scaleTextClasses(r.style.textSize, s, null),
          },
        }
      : r
  );
  return { ...scaled, runs };
}

/** One selected Piece with no selected ancestor: where it sat in the Frame and its parent's inner corner. */
export interface GroupItem {
  id: string;
  abs0: Rect;
  parentAbs: { x: number; y: number };
}

/** The selected Pieces with no selected ancestor, so nothing is scaled twice. */
export function topSelected(
  pieces: readonly SketchPiece[],
  ids: readonly string[]
): string[] {
  const chosen = new Set(ids);
  const byId = new Map(pieces.map((p) => [p.id, p]));
  return ids.filter((id) => {
    let parent = byId.get(id)?.parentId ?? null;
    while (parent) {
      if (chosen.has(parent)) return false;
      parent = byId.get(parent)?.parentId ?? null;
    }
    return true;
  });
}

/** Lays the group out in `box1` from `base` (the Pieces as the drag began); proportional also scales nested Pieces and text. */
export function resizePieceGroup(
  sketch: Sketch,
  base: readonly SketchPiece[],
  items: readonly GroupItem[],
  box0: Rect,
  box1: Rect,
  opts: {
    proportional: boolean;
    /** Text Pieces' drawn font size at the start, for text whose size is inherited. */
    fontPx?: ReadonlyMap<string, number>;
    /** Text Pieces' drawn line height at the start, for text whose line height is inherited. */
    linePx?: ReadonlyMap<string, number>;
    /** Pieces that keep their own size while stretching, such as components that hug their content. */
    keepsSize?: (p: SketchPiece) => boolean;
  }
): Sketch {
  const baseById = new Map(base.map((p) => [p.id, p]));
  const s = box0.w > 0 ? box1.w / box0.w : 1;
  const updates = new Map<string, SketchPiece>();
  const scaleDescendants = (parentId: string, s: number) => {
    for (const c of base) {
      if (c.parentId !== parentId) continue;
      if (s === 1) {
        updates.set(c.id, c);
        scaleDescendants(c.id, s);
        continue;
      }
      updates.set(
        c.id,
        scaleTextPiece(
          {
            ...c,
            x: Math.round(c.x * s),
            y: Math.round(c.y * s),
            w: Math.max(1, Math.round(c.w * s)),
            h: Math.max(1, Math.round(c.h * s)),
          },
          s,
          opts.fontPx?.get(c.id) ?? null,
          opts.linePx?.get(c.id) ?? null
        )
      );
      scaleDescendants(c.id, s);
    }
  };
  for (const item of items) {
    const p = baseById.get(item.id);
    if (!p) continue;
    let r = mapRect(item.abs0, box0, box1);
    if (!opts.proportional && opts.keepsSize?.(p)) {
      // A stretch can't change its drawn size, so it moves by its middle.
      r = {
        x: r.x + r.w / 2 - item.abs0.w / 2,
        y: r.y + r.h / 2 - item.abs0.h / 2,
        w: item.abs0.w,
        h: item.abs0.h,
      };
    }
    let next: SketchPiece = {
      ...p,
      x: Math.round(r.x - item.parentAbs.x),
      y: Math.round(r.y - item.parentAbs.y),
      w: Math.max(4, Math.round(r.w)),
      h: Math.max(4, Math.round(r.h)),
    };
    // Stretching puts nested Pieces back as they began, in case Shift changed mid-drag.
    const k = opts.proportional ? s : 1;
    if (k !== 1)
      next = scaleTextPiece(
        next,
        k,
        opts.fontPx?.get(p.id) ?? null,
        opts.linePx?.get(p.id) ?? null
      );
    scaleDescendants(p.id, k);
    updates.set(p.id, next);
  }
  if (!updates.size) return sketch;
  return {
    ...sketch,
    pieces: sketch.pieces.map((p) => updates.get(p.id) ?? p),
  };
}
