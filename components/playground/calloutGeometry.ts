// Geometry for the Tell Claude note callouts and block arrows, in canvas coordinates.
import type { SketchInstruction } from '@/types/sketch';
import { tokenHex } from '@/config/playgroundTokens';

type Pt = { x: number; y: number };
export type NoteIns = Extract<SketchInstruction, { kind: 'note' }>;
export type ArrowIns = Extract<SketchInstruction, { kind: 'arrow' }>;

export const DEFAULT_THICKNESS = 96;
export const DEFAULT_SHAFT = 0.55;
export const MIN_ARROW_LENGTH = 24;

export const insideNote = (n: NoteIns, p: Pt) =>
  p.x >= n.x && p.x <= n.x + n.w && p.y >= n.y && p.y <= n.y + n.h;

/** Where the line from the note's centre to `tip` leaves the box. */
export function noteEdgePoint(n: NoteIns, tip: Pt): Pt {
  const cx = n.x + n.w / 2;
  const cy = n.y + n.h / 2;
  const dx = tip.x - cx;
  const dy = tip.y - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const sx = dx === 0 ? Infinity : n.w / 2 / Math.abs(dx);
  const sy = dy === 0 ? Infinity : n.h / 2 / Math.abs(dy);
  const s = Math.min(sx, sy, 1);
  return { x: cx + dx * s, y: cy + dy * s };
}

/** Midpoints just outside each side: where a new callout arrow is dragged from. */
export const noteSidePoints = (n: NoteIns, gap: number): Pt[] => [
  { x: n.x + n.w / 2, y: n.y - gap },
  { x: n.x + n.w + gap, y: n.y + n.h / 2 },
  { x: n.x + n.w / 2, y: n.y + n.h + gap },
  { x: n.x - gap, y: n.y + n.h / 2 },
];

export interface ArrowFrame {
  /** Tail centre. */
  ox: number;
  oy: number;
  len: number;
  angle: number;
  thickness: number;
  /** Shaft width, canvas px. */
  shaftW: number;
  head: number;
}

export function arrowFrame(a: ArrowIns): ArrowFrame {
  const len = Math.max(1, Math.hypot(a.toX - a.x, a.toY - a.y));
  const thickness = a.thickness ?? DEFAULT_THICKNESS;
  const shaftW = thickness * (a.shaft ?? DEFAULT_SHAFT);
  const head = Math.min(len, a.head ?? Math.min(thickness * 0.9, len * 0.45));
  return {
    ox: a.x,
    oy: a.y,
    len,
    angle: Math.atan2(a.toY - a.y, a.toX - a.x),
    thickness,
    shaftW,
    head,
  };
}

/** Local (along, across) to canvas. */
export function fromLocal(f: ArrowFrame, u: number, v: number): Pt {
  const c = Math.cos(f.angle);
  const s = Math.sin(f.angle);
  return { x: f.ox + u * c - v * s, y: f.oy + u * s + v * c };
}

/** Canvas to local (along, across). */
export function toLocal(f: ArrowFrame, p: Pt): { u: number; v: number } {
  const c = Math.cos(f.angle);
  const s = Math.sin(f.angle);
  const dx = p.x - f.ox;
  const dy = p.y - f.oy;
  return { u: dx * c + dy * s, v: -dx * s + dy * c };
}

/** The block arrow's outline, tail to tip. */
export function arrowPolygon(f: ArrowFrame): Pt[] {
  const neck = f.len - f.head;
  const s = f.shaftW / 2;
  const t = f.thickness / 2;
  return [
    [0, -s],
    [neck, -s],
    [neck, -t],
    [f.len, 0],
    [neck, t],
    [neck, s],
    [0, s],
  ].map(([u, v]) => fromLocal(f, u, v));
}

export function arrowBounds(a: ArrowIns) {
  const pts = arrowPolygon(arrowFrame(a));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Turns the arrow about its middle so its top handle faces `p`. Shift snaps to 15 degrees. */
export function rotateArrow(a: ArrowIns, p: Pt, snap: boolean): ArrowIns {
  const f = arrowFrame(a);
  const mid = fromLocal(f, f.len / 2, 0);
  let angle = Math.atan2(p.y - mid.y, p.x - mid.x) + Math.PI / 2;
  if (snap) angle = Math.round(angle / (Math.PI / 12)) * (Math.PI / 12);
  const hx = (Math.cos(angle) * f.len) / 2;
  const hy = (Math.sin(angle) * f.len) / 2;
  return {
    ...a,
    x: Math.round(mid.x - hx),
    y: Math.round(mid.y - hy),
    toX: Math.round(mid.x + hx),
    toY: Math.round(mid.y + hy),
  };
}

/** The yellow handle: along the arrow sets the head length, across it sets the shaft width. */
export function adjustArrow(a: ArrowIns, p: Pt): ArrowIns {
  const f = arrowFrame(a);
  const { u, v } = toLocal(f, p);
  const head = Math.round(Math.min(f.len, Math.max(8, f.len - u)));
  const shaft =
    Math.round(
      Math.min(0.95, Math.max(0.1, (2 * Math.abs(v)) / f.thickness)) * 100
    ) / 100;
  return { ...a, head, shaft };
}

/** A side handle: the arrow's width is twice the pointer's distance from the middle line. */
export function widenArrow(a: ArrowIns, p: Pt): ArrowIns {
  const f = arrowFrame(a);
  const { v } = toLocal(f, p);
  return { ...a, thickness: Math.round(Math.max(16, 2 * Math.abs(v))) };
}

/** Text upright: an arrow pointing left gets its text turned half a turn. */
export const textAngle = (angle: number) =>
  Math.cos(angle) < 0 ? angle + Math.PI : angle;

/** Amber, like the Tell Claude button. */
export const DEFAULT_CALLOUT_COLOR = 'bg-amber-500';

/** The fill and a readable text colour for a note or arrow. */
export function calloutColors(ins: SketchInstruction) {
  const fill =
    tokenHex(ins.color) ?? tokenHex(DEFAULT_CALLOUT_COLOR) ?? '#f59e0b';
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(fill);
  const [r, g, b] = m
    ? [m[1], m[2], m[3]].map((h) => parseInt(h, 16) / 255)
    : [0, 0, 0];
  const light = 0.299 * r + 0.587 * g + 0.114 * b > 0.6;
  return { fill, text: light ? '#0f172a' : '#ffffff' };
}
