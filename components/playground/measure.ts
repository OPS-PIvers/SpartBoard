import type { Rect } from './sketchOps';

export interface Mark {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  value: number;
}

/** Gaps between two rects, or the insets when one holds the other. */
export function measureMarks(a: Rect, b: Rect): Mark[] {
  const marks: Mark[] = [];
  const contains = (o: Rect, i: Rect) =>
    i.x >= o.x &&
    i.y >= o.y &&
    i.x + i.w <= o.x + o.w &&
    i.y + i.h <= o.y + o.h;
  const [outer, inner] = contains(b, a)
    ? [b, a]
    : contains(a, b)
      ? [a, b]
      : [null, null];
  if (outer && inner) {
    const cy = inner.y + inner.h / 2;
    const cx = inner.x + inner.w / 2;
    marks.push({
      x1: outer.x,
      y1: cy,
      x2: inner.x,
      y2: cy,
      value: inner.x - outer.x,
    });
    marks.push({
      x1: inner.x + inner.w,
      y1: cy,
      x2: outer.x + outer.w,
      y2: cy,
      value: outer.x + outer.w - inner.x - inner.w,
    });
    marks.push({
      x1: cx,
      y1: outer.y,
      x2: cx,
      y2: inner.y,
      value: inner.y - outer.y,
    });
    marks.push({
      x1: cx,
      y1: inner.y + inner.h,
      x2: cx,
      y2: outer.y + outer.h,
      value: outer.y + outer.h - inner.y - inner.h,
    });
    return marks.filter((m) => m.value > 0);
  }
  const cy = (Math.max(a.y, b.y) + Math.min(a.y + a.h, b.y + b.h)) / 2;
  const cx = (Math.max(a.x, b.x) + Math.min(a.x + a.w, b.x + b.w)) / 2;
  if (a.x + a.w <= b.x)
    marks.push({
      x1: a.x + a.w,
      y1: cy,
      x2: b.x,
      y2: cy,
      value: b.x - a.x - a.w,
    });
  else if (b.x + b.w <= a.x)
    marks.push({
      x1: b.x + b.w,
      y1: cy,
      x2: a.x,
      y2: cy,
      value: a.x - b.x - b.w,
    });
  if (a.y + a.h <= b.y)
    marks.push({
      x1: cx,
      y1: a.y + a.h,
      x2: cx,
      y2: b.y,
      value: b.y - a.y - a.h,
    });
  else if (b.y + b.h <= a.y)
    marks.push({
      x1: cx,
      y1: b.y + b.h,
      x2: cx,
      y2: a.y,
      value: a.y - b.y - b.h,
    });
  return marks;
}
