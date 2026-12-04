// D22 rulers along the top and left of the canvas, counted from the selected Frame's corner.
import React from 'react';
import { rulerStep, type View } from './canvasGeometry';

const SIZE = 20;

interface Props {
  view: View;
  width: number;
  height: number;
  origin: { x: number; y: number };
}

const ticks = (from: number, to: number, step: number) => {
  const out: number[] = [];
  for (let v = Math.ceil(from / step) * step; v <= to; v += step) out.push(v);
  return out;
};

export const Rulers: React.FC<Props> = ({ view, width, height, origin }) => {
  const step = rulerStep(view.zoom);
  const xFrom = -view.x / view.zoom - origin.x;
  const xTo = (width - view.x) / view.zoom - origin.x;
  const yFrom = -view.y / view.zoom - origin.y;
  const yTo = (height - view.y) / view.zoom - origin.y;
  const sx = (v: number) => (v + origin.x) * view.zoom + view.x;
  const sy = (v: number) => (v + origin.y) * view.zoom + view.y;
  return (
    <div
      aria-hidden
      data-sketch-picture="exclude"
      className="pointer-events-none absolute inset-0 text-[10px] tabular-nums text-slate-500"
    >
      <div
        className="absolute left-0 right-0 top-0 border-b border-slate-300 bg-white/90"
        style={{ height: SIZE }}
      >
        {ticks(xFrom, xTo, step).map((v) => (
          <div
            key={v}
            className="absolute top-0 h-full border-l border-slate-300 pl-0.5"
            style={{ left: sx(v) }}
          >
            {v}
          </div>
        ))}
      </div>
      <div
        className="absolute bottom-0 left-0 top-0 border-r border-slate-300 bg-white/90"
        style={{ width: SIZE }}
      >
        {ticks(yFrom, yTo, step).map((v) => (
          <div
            key={v}
            className="absolute left-0 w-full border-t border-slate-300"
            style={{ top: sy(v) }}
          >
            <span className="absolute left-0.5 top-0 origin-top-left -rotate-90 translate-y-6">
              {v}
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
