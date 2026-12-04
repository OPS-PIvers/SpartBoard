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
    const direction = piece.direction ?? 'right';
    const [a, b] = shapeEnds(direction, w, h, half);
    // Unit vector from the whole box, so a tiny arrow still knows its way.
    const [a0, b0] = shapeEnds(direction, Math.max(w, 1), Math.max(h, 1), 0);
    const full = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]) || 1;
    const ux = (b0[0] - a0[0]) / full;
    const uy = (b0[1] - a0[1]) / full;
    const cross = uy === 0 ? h : ux === 0 ? w : Infinity;
    const headLen =
      shape === 'arrow' ? Math.min(Math.max(10, sw * 4), full * 0.5) : 0;
    const halfW = Math.min(headLen / 2, cross / 2);
    const end: Point = [b[0] - ux * headLen * 0.8, b[1] - uy * headLen * 0.8];
    body = (
      <>
        <line
          x1={a[0]}
          y1={a[1]}
          x2={shape === 'arrow' ? end[0] : b[0]}
          y2={shape === 'arrow' ? end[1] : b[1]}
          stroke={color}
          strokeWidth={sw}
          vectorEffect="non-scaling-stroke"
          strokeLinecap={shape === 'arrow' ? 'butt' : 'round'}
        />
        {shape === 'arrow' && (
          <polygon
            fill={color}
            points={pts([
              b,
              [
                b[0] - ux * headLen - uy * halfW,
                b[1] - uy * headLen + ux * halfW,
              ],
              [
                b[0] - ux * headLen + uy * halfW,
                b[1] - uy * headLen - ux * halfW,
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
      vectorEffect: 'non-scaling-stroke' as const,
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
      width="100%"
      height="100%"
      preserveAspectRatio="none"
      viewBox={`0 0 ${w} ${h}`}
      className="block overflow-visible"
      aria-hidden
    >
      {body}
    </svg>
  );
};
