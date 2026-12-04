// D22 rulers along the top and left of the canvas, counted from the selected Frame's corner.
import React from 'react';
import { rulerStep, type View } from './canvasGeometry';
import type { Rect } from './sketchOps';

const SIZE = 20;
// A count label within this many screen px of a marked edge is hidden, so the edge's own number reads.
const LABEL_CLEAR = 28;

interface Props {
  view: View;
  width: number;
  height: number;
  origin: { x: number; y: number };
  /** Frame edges in canvas coordinates, marked with short ticks. */
  frames?: readonly Rect[];
  /** The selection's box in canvas coordinates, shaded with its edges numbered. */
  selection?: Rect | null;
}

const ticks = (from: number, to: number, step: number) => {
  const out: number[] = [];
  for (let v = Math.ceil(from / step) * step; v <= to; v += step) out.push(v);
  return out;
};

export const Rulers: React.FC<Props> = ({
  view,
  width,
  height,
  origin,
  frames = [],
  selection = null,
}) => {
  const step = rulerStep(view.zoom);
  const xFrom = -view.x / view.zoom - origin.x;
  const xTo = (width - view.x) / view.zoom - origin.x;
  const yFrom = -view.y / view.zoom - origin.y;
  const yTo = (height - view.y) / view.zoom - origin.y;
  const sx = (v: number) => (v + origin.x) * view.zoom + view.x;
  const sy = (v: number) => (v + origin.y) * view.zoom + view.y;
  // Canvas coordinates to screen.
  const cx = (c: number) => c * view.zoom + view.x;
  const cy = (c: number) => c * view.zoom + view.y;
  const round = (n: number) => Math.round(n);

  const xMarks = selection
    ? [cx(selection.x), cx(selection.x + selection.w)]
    : [];
  const yMarks = selection
    ? [cy(selection.y), cy(selection.y + selection.h)]
    : [];
  const clear = (marks: number[], at: number) =>
    marks.every((m) => Math.abs(m - at) >= LABEL_CLEAR);
  const frameX = [...new Set(frames.flatMap((f) => [cx(f.x), cx(f.x + f.w)]))];
  const frameY = [...new Set(frames.flatMap((f) => [cy(f.y), cy(f.y + f.h)]))];

  return (
    <div
      aria-hidden
      data-sketch-picture="exclude"
      data-testid="playground-rulers"
      className="pointer-events-none absolute inset-0 text-[10px] tabular-nums text-slate-500"
    >
      <div
        className="absolute left-0 right-0 top-0 overflow-hidden border-b border-slate-300 bg-white/90"
        style={{ height: SIZE }}
      >
        {selection && (
          <div
            className="absolute top-0 h-full bg-brand-blue-primary/15"
            style={{ left: xMarks[0], width: xMarks[1] - xMarks[0] }}
          />
        )}
        {ticks(xFrom, xTo, step).map((v) => (
          <div
            key={v}
            className="absolute top-0 h-full border-l border-slate-300 pl-0.5"
            style={{ left: sx(v) }}
          >
            {clear(xMarks, sx(v)) ? v : null}
          </div>
        ))}
        {frameX.map((x) => (
          <div
            key={`f${x}`}
            data-ruler-mark="frame"
            className="absolute bottom-0 h-2 w-px bg-slate-700"
            style={{ left: x }}
          />
        ))}
        {selection &&
          xMarks.map((x, i) => (
            <div
              key={`s${i}`}
              data-ruler-mark="selection"
              className="absolute top-0 h-full w-0.5 bg-brand-blue-primary"
              style={{ left: x - 1 }}
            >
              <span
                className={`absolute top-0 bg-white px-0.5 font-semibold text-brand-blue-primary ${i === 0 ? 'right-full' : 'left-full'}`}
              >
                {round(
                  (i === 0 ? selection.x : selection.x + selection.w) - origin.x
                )}
              </span>
            </div>
          ))}
      </div>
      <div
        className="absolute bottom-0 left-0 top-0 overflow-hidden border-r border-slate-300 bg-white/90"
        style={{ width: SIZE }}
      >
        {selection && (
          <div
            className="absolute left-0 w-full bg-brand-blue-primary/15"
            style={{ top: yMarks[0], height: yMarks[1] - yMarks[0] }}
          />
        )}
        {ticks(yFrom, yTo, step).map((v) => (
          <div
            key={v}
            className="absolute left-0 w-full border-t border-slate-300"
            style={{ top: sy(v) }}
          >
            {clear(yMarks, sy(v)) && (
              <span className="absolute left-0.5 top-0 origin-top-left -rotate-90 translate-y-6">
                {v}
              </span>
            )}
          </div>
        ))}
        {frameY.map((y) => (
          <div
            key={`f${y}`}
            data-ruler-mark="frame"
            className="absolute right-0 h-px w-2 bg-slate-700"
            style={{ top: y }}
          />
        ))}
        {selection &&
          yMarks.map((y, i) => (
            <div
              key={`s${i}`}
              data-ruler-mark="selection"
              className="absolute left-0 h-0.5 w-full bg-brand-blue-primary"
              style={{ top: y - 1 }}
            >
              <span
                className={`absolute left-0.5 top-0 origin-top-left -rotate-90 bg-white px-0.5 font-semibold text-brand-blue-primary ${i === 0 ? '-translate-y-0.5' : 'translate-y-7'}`}
              >
                {round(
                  (i === 0 ? selection.y : selection.y + selection.h) - origin.y
                )}
              </span>
            </div>
          ))}
      </div>
      <div
        className="absolute left-0 top-0 border-b border-r border-slate-300 bg-white"
        style={{ width: SIZE, height: SIZE }}
      />
    </div>
  );
};
