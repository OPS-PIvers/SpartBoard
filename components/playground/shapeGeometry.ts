// Geometry for wireframe shape Pieces: stroke shapes and where a line or arrow runs.
import type { ShapeDirection, ShapePiece } from '@/types/sketch';

export const DEFAULT_SHAPE_THICKNESS = 2;

export const isStrokeShape = (shape: ShapePiece['shape']): boolean =>
  shape === 'line' || shape === 'arrow';

export type Point = [number, number];

/** Start and end of a line or arrow crossing a w x h box, inset by pad. */
export function shapeEnds(
  direction: ShapeDirection,
  w: number,
  h: number,
  pad: number
): [Point, Point] {
  const l = pad;
  const r = Math.max(pad, w - pad);
  const t = pad;
  const b = Math.max(pad, h - pad);
  const cx = w / 2;
  const cy = h / 2;
  switch (direction) {
    case 'right':
      return [
        [l, cy],
        [r, cy],
      ];
    case 'left':
      return [
        [r, cy],
        [l, cy],
      ];
    case 'down':
      return [
        [cx, t],
        [cx, b],
      ];
    case 'up':
      return [
        [cx, b],
        [cx, t],
      ];
    case 'down-right':
      return [
        [l, t],
        [r, b],
      ];
    case 'up-right':
      return [
        [l, b],
        [r, t],
      ];
    case 'down-left':
      return [
        [r, t],
        [l, b],
      ];
    case 'up-left':
      return [
        [r, b],
        [l, t],
      ];
  }
}
