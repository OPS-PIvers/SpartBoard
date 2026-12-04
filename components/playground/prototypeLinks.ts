// Pure helpers for Playground prototype links: following a link in a Packed Frame and drawing connectors.
import type { PieceLinkOpen, Sketch } from '@/types/sketch';
import { absoluteRect, type Rect } from './sketchOps';

export interface PackedOverlay {
  frameId: string;
  open: Exclude<PieceLinkOpen, 'view'>;
  /** The clicked Piece's box in the Frame's design pixels, where a menu opens under. */
  anchor: { x: number; y: number; w: number; h: number };
}

/** Which Frame a Packed Frame shows, and what is open on top of it. */
export interface PackedNav {
  page: string;
  overlay: PackedOverlay | null;
}

const MENU_GAP = 4;

/** Where a click on a linked Piece leads. */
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

/** A menu sits under its Piece, kept inside the Frame. */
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

/** A curve from a Piece's side to the near side of the target box. */
export function connectorPath(from: Rect, to: Rect): string {
  const right = to.x >= from.x + from.w / 2;
  const a = { x: right ? from.x + from.w : from.x, y: from.y + from.h / 2 };
  const b = {
    x: right ? to.x : to.x + to.w,
    y: Math.min(Math.max(a.y, to.y + 16), to.y + to.h - 16),
  };
  return curve(a, b);
}

export const curve = (a: Point, b: Point): string => {
  const bend = Math.max(40, Math.abs(b.x - a.x) / 2) * (b.x >= a.x ? 1 : -1);
  return `M ${a.x} ${a.y} C ${a.x + bend} ${a.y}, ${b.x - bend} ${b.y}, ${b.x} ${b.y}`;
};

/** A Piece's box in canvas coordinates. */
export function pieceCanvasRect(s: Sketch, id: string): Rect | null {
  const p = s.pieces.find((x) => x.id === id);
  const f = p && s.frames.find((x) => x.id === p.frameId);
  const r = absoluteRect(s, id);
  return f && r ? { ...r, x: r.x + f.x, y: r.y + f.y } : null;
}

export interface LinkDrag {
  pieceId: string;
  to: Point;
  /** The Frame under the pointer, which the link will open. */
  target: string | null;
}
