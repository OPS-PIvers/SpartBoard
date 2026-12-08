// Keeps a Frame's top Pieces inside its rounded corners, while one hanging past the Frame shows whole.
import type { SketchFrame, SketchPiece } from '@/types/sketch';

/** A Frame's size and corner radius, for clipping its top Pieces. */
export interface FrameBox {
  w: number;
  h: number;
  radius: number;
  /** Clips Pieces that hang past the Frame too, as when another view covers it. */
  all?: boolean;
}

/** The corner radius FrameView draws a Frame's body with. */
export const frameRadius = (f: SketchFrame): number =>
  f.content.kind === 'widget'
    ? f.showChrome
      ? 16
      : 0
    : f.content.kind === 'shell' && f.content.shell === 'fill'
      ? 0
      : 12;

/** Clips a top Piece to its Frame's rounded box when it sits inside; one hanging past it shows whole. */
export function frameClipPath(
  p: Pick<SketchPiece, 'x' | 'y' | 'w' | 'h'>,
  f: FrameBox
): string | undefined {
  const inside =
    p.x >= -0.5 &&
    p.y >= -0.5 &&
    p.x + p.w <= f.w + 0.5 &&
    p.y + p.h <= f.h + 0.5;
  if (!f.all && (!inside || !f.radius)) return undefined;
  const n = (v: number) => Math.round(v * 100) / 100;
  return `inset(${n(-p.y)}px ${n(p.x + p.w - f.w)}px ${n(p.y + p.h - f.h)}px ${n(-p.x)}px round ${f.radius}px)`;
}
