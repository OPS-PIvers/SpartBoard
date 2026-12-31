import type {
  SketchFrame,
  SketchPiece,
} from '@/functions/src/shared/sketch/types';

export interface FrameBox {
  w: number;
  h: number;
  radius: number;
  all?: boolean;
}

export const frameRadius = (f: SketchFrame): number =>
  f.content.kind === 'widget'
    ? f.showChrome
      ? 16
      : 0
    : f.content.kind === 'shell' && f.content.shell === 'fill'
      ? 0
      : 12;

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
