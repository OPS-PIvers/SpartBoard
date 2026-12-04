// Draws a wireframe shape Piece as SVG that fills its box, with its token colours.
import React from 'react';
import type { ShapePiece } from '@/types/sketch';
import { tokenColor } from '@/config/playgroundTokens';
import {
  DEFAULT_SHAPE_THICKNESS,
  isStrokeShape,
  shapeEnds,
  type Point,
} from './shapeGeometry';

const pts = (list: Point[]) => list.map(([x, y]) => `${x},${y}`).join(' ');

export const ShapeView: React.FC<{ piece: ShapePiece }> = ({ piece }) => {
  const { w, h, shape } = piece;
  const sw = piece.thickness ?? DEFAULT_SHAPE_THICKNESS;
  const stroke = tokenColor(piece.style?.border);
  const fill = tokenColor(piece.style?.bg);
  const half = sw / 2;
  let body: React.ReactNode;
  if (isStrokeShape(shape)) {
    const color = stroke ?? tokenColor('border-slate-700');
    const head = shape === 'arrow' ? Math.max(10, sw * 4) : 0;
    const [a, b] = shapeEnds(
      piece.direction ?? 'right',
      w,
      h,
      shape === 'arrow' ? Math.max(half, head / 2) : half
    );
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;
    const tipBack = Math.min(head, len);
    // The shaft stops at the arrowhead's base so the stroke never pokes past the tip.
    const end: Point = [b[0] - ux * tipBack * 0.8, b[1] - uy * tipBack * 0.8];
    body = (
      <>
        <line
          x1={a[0]}
          y1={a[1]}
          x2={shape === 'arrow' ? end[0] : b[0]}
          y2={shape === 'arrow' ? end[1] : b[1]}
          stroke={color}
          strokeWidth={sw}
          strokeLinecap={shape === 'arrow' ? 'butt' : 'round'}
        />
        {shape === 'arrow' && (
          <polygon
            fill={color}
            points={pts([
              b,
              [
                b[0] - ux * tipBack - uy * (head / 2),
                b[1] - uy * tipBack + ux * (head / 2),
              ],
              [
                b[0] - ux * tipBack + uy * (head / 2),
                b[1] - uy * tipBack - ux * (head / 2),
              ],
            ])}
          />
        )}
      </>
    );
  } else {
    const paint = {
      fill: fill ?? 'none',
      stroke: stroke ?? 'none',
      strokeWidth: stroke ? sw : 0,
      strokeLinejoin: 'round' as const,
    };
    const inset = stroke ? half : 0;
    const iw = Math.max(0, w - inset * 2);
    const ih = Math.max(0, h - inset * 2);
    body =
      shape === 'ellipse' ? (
        <ellipse cx={w / 2} cy={h / 2} rx={iw / 2} ry={ih / 2} {...paint} />
      ) : shape === 'triangle' ? (
        <polygon
          points={pts([
            [w / 2, inset],
            [w - inset, h - inset],
            [inset, h - inset],
          ])}
          {...paint}
        />
      ) : (
        <polygon
          points={pts([
            [w / 2, inset],
            [w - inset, h / 2],
            [w / 2, h - inset],
            [inset, h / 2],
          ])}
          {...paint}
        />
      );
  }
  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      className="block overflow-visible"
      aria-hidden
    >
      {body}
    </svg>
  );
};
