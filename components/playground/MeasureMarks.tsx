// D22 Alt-to-measure: distances from the selected Piece to the one under the pointer.
import React from 'react';
import { measureMarks } from './measure';
import type { Rect } from './sketchOps';

export const MeasureMarks: React.FC<{ a?: Rect; b?: Rect; zoom: number }> = ({
  a,
  b,
  zoom,
}) => {
  if (!a || !b) return null;
  const t = 1 / zoom;
  return (
    <>
      <div
        aria-hidden
        className="absolute pointer-events-none border-rose-500"
        style={{
          left: b.x,
          top: b.y,
          width: b.w,
          height: b.h,
          borderWidth: t,
          borderStyle: 'dashed',
        }}
      />
      {measureMarks(a, b).map((m) => {
        const horizontal = m.y1 === m.y2;
        return (
          <React.Fragment key={`${m.x1}-${m.y1}-${m.x2}-${m.y2}`}>
            <div
              aria-hidden
              className="absolute pointer-events-none bg-rose-500"
              style={
                horizontal
                  ? {
                      left: m.x1,
                      top: m.y1 - t / 2,
                      width: m.x2 - m.x1,
                      height: t,
                    }
                  : {
                      left: m.x1 - t / 2,
                      top: m.y1,
                      width: t,
                      height: m.y2 - m.y1,
                    }
              }
            />
            <div
              className="absolute pointer-events-none rounded-sm bg-rose-500 px-1 text-white tabular-nums"
              style={{
                left: (m.x1 + m.x2) / 2,
                top: (m.y1 + m.y2) / 2,
                fontSize: 11 * t,
                transform: 'translate(-50%, -50%)',
              }}
            >
              {Math.round(m.value)}
            </div>
          </React.Fragment>
        );
      })}
    </>
  );
};
