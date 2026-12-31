import type {
  PieceLinkOpen,
  Sketch,
} from '@/functions/src/shared/sketch/types';
import { absoluteRect, type Rect } from './sketchOps';

export interface PackedOverlay {
  frameId: string;
  open: Exclude<PieceLinkOpen, 'view'>;
  anchor: { x: number; y: number; w: number; h: number };
}

export interface PackedNav {
  page: string;
  overlay: PackedOverlay | null;
  live?: boolean;
}

const MENU_GAP = 4;

export function followLink(
  nav: PackedNav,
  link: { frameId: string; open: PieceLinkOpen },
  anchor: PackedOverlay['anchor']
): PackedNav {
  if (link.open === 'view' || link.frameId === nav.page)
    return { page: link.frameId, overlay: null };
  return {
    page: nav.page,
    overlay: { frameId: link.frameId, open: link.open, anchor },
  };
}

export function menuPosition(
  anchor: PackedOverlay['anchor'],
  size: { w: number; h: number },
  frame: { w: number; h: number }
): { x: number; y: number } {
  const below = anchor.y + anchor.h + MENU_GAP;
  const y =
    below + size.h <= frame.h
      ? below
      : Math.max(0, anchor.y - MENU_GAP - size.h);
  const x = Math.min(Math.max(0, anchor.x), Math.max(0, frame.w - size.w));
  return { x, y };
}

type Point = { x: number; y: number };

const GUTTER = 28;
const CORNER = 12;
const INSET = 16;

export function connectorPoints(
  from: Rect,
  source: Rect,
  to: Rect,
  obstacles: readonly Rect[] = []
): Point[] {
  const cy = from.y + from.h / 2;
  const endY = Math.min(Math.max(cy, to.y + INSET), to.y + to.h - INSET);
  const sourceRight = source.x + source.w;
  const toRight = to.x + to.w;
  if (to.x >= sourceRight || toRight <= source.x) {
    const right = to.x >= sourceRight;
    const a = { x: right ? from.x + from.w : from.x, y: cy };
    const midX = right ? (sourceRight + to.x) / 2 : (toRight + source.x) / 2;
    return [
      a,
      { x: midX, y: cy },
      { x: midX, y: endY },
      { x: right ? to.x : toRight, y: endY },
    ];
  }
  const crossed = (toRight: boolean) =>
    obstacles.filter(
      (o) =>
        o.y < cy &&
        o.y + o.h > cy &&
        (toRight ? o.x >= from.x + from.w - 0.5 : o.x + o.w <= from.x + 0.5)
    ).length;
  const rightCost = crossed(true);
  const leftCost = crossed(false);
  const right =
    rightCost !== leftCost
      ? rightCost < leftCost
      : sourceRight - (from.x + from.w) <= from.x - source.x;
  const a = { x: right ? from.x + from.w : from.x, y: cy };
  const gx = right
    ? Math.max(sourceRight, toRight) + GUTTER
    : Math.min(source.x, to.x) - GUTTER;
  return [
    a,
    { x: gx, y: cy },
    { x: gx, y: endY },
    { x: right ? toRight : to.x, y: endY },
  ];
}

export function roundedPath(points: readonly Point[]): string {
  const pts = points.filter(
    (p, i) => i === 0 || p.x !== points[i - 1].x || p.y !== points[i - 1].y
  );
  if (!pts.length) return '';
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [p, c, n] = [pts[i - 1], pts[i], pts[i + 1]];
    const lenIn = Math.hypot(c.x - p.x, c.y - p.y);
    const lenOut = Math.hypot(n.x - c.x, n.y - c.y);
    const r = Math.min(CORNER, lenIn / 2, lenOut / 2);
    const inX = c.x - ((c.x - p.x) / lenIn) * r;
    const inY = c.y - ((c.y - p.y) / lenIn) * r;
    const outX = c.x + ((n.x - c.x) / lenOut) * r;
    const outY = c.y + ((n.y - c.y) / lenOut) * r;
    d += ` L ${inX} ${inY} Q ${c.x} ${c.y}, ${outX} ${outY}`;
  }
  const last = pts[pts.length - 1];
  return pts.length > 1 ? `${d} L ${last.x} ${last.y}` : d;
}

export const connectorPath = (
  from: Rect,
  source: Rect,
  to: Rect,
  obstacles: readonly Rect[] = []
): string => roundedPath(connectorPoints(from, source, to, obstacles));

export const curve = (a: Point, b: Point): string => {
  const bend = Math.max(40, Math.abs(b.x - a.x) / 2) * (b.x >= a.x ? 1 : -1);
  return `M ${a.x} ${a.y} C ${a.x + bend} ${a.y}, ${b.x - bend} ${b.y}, ${b.x} ${b.y}`;
};

export function pieceCanvasRect(s: Sketch, id: string): Rect | null {
  const p = s.pieces.find((x) => x.id === id);
  const f = p && s.frames.find((x) => x.id === p.frameId);
  const r = absoluteRect(s, id);
  return f && r ? { ...r, x: r.x + f.x, y: r.y + f.y } : null;
}

export interface LinkDrag {
  pieceId: string;
  to: Point;
  target: string | null;
}
