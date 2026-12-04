// D16: Instructions for Claude, drawn over the canvas and never part of a Frame's layout.
import React from 'react';
import type { SketchInstruction } from '@/types/sketch';

interface Props {
  instructions: SketchInstruction[];
  selectedId: string | null;
  zoom: number;
  onPointerDown: (
    e: React.PointerEvent,
    ins: SketchInstruction,
    part: 'body' | 'resize' | 'start' | 'end'
  ) => void;
  onTextChange: (id: string, text: string) => void;
}

export const InstructionsLayer: React.FC<Props> = ({
  instructions,
  selectedId,
  zoom,
  onPointerDown,
  onTextChange,
}) => {
  const t = 1 / zoom;
  return (
    <>
      {instructions.map((ins) => {
        const selected = ins.id === selectedId;
        if (ins.kind === 'note') {
          return (
            <div
              key={ins.id}
              data-instruction-id={ins.id}
              className={`absolute flex flex-col rounded-lg bg-amber-100 shadow-md ${
                selected ? 'ring-2 ring-amber-500' : 'ring-1 ring-amber-300'
              }`}
              style={{ left: ins.x, top: ins.y, width: ins.w, height: ins.h }}
            >
              <div
                className="h-5 shrink-0 cursor-grab active:cursor-grabbing rounded-t-lg"
                onPointerDown={(e) => onPointerDown(e, ins, 'body')}
                aria-hidden
              />
              <textarea
                // no-tour-anchor: a note's own text box on the canvas, nothing a tour walks to
                aria-label="Instruction for Claude"
                key={ins.text}
                defaultValue={ins.text}
                placeholder="Tell Claude what to do"
                onBlur={(e) => {
                  if (e.target.value !== ins.text)
                    onTextChange(ins.id, e.target.value);
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onPointerDown(e, ins, 'body');
                }}
                className="min-h-0 flex-1 resize-none bg-transparent px-2 pb-2 text-sm text-slate-900 placeholder:text-amber-700/70 focus:outline-hidden"
              />
              <div
                className="absolute -right-1 -bottom-1 h-3 w-3 cursor-nwse-resize"
                onPointerDown={(e) => onPointerDown(e, ins, 'resize')}
                aria-hidden
              />
            </div>
          );
        }
        const dx = ins.toX - ins.x;
        const dy = ins.toY - ins.y;
        const len = Math.hypot(dx, dy) || 1;
        const head = 12 * t;
        const ux = dx / len;
        const uy = dy / len;
        const left = Math.min(ins.x, ins.toX) - 20 * t;
        const top = Math.min(ins.y, ins.toY) - 20 * t;
        const w = Math.abs(dx) + 40 * t;
        const h = Math.abs(dy) + 40 * t;
        const p = (x: number, y: number) => `${x - left},${y - top}`;
        const hx = ins.toX - ux * head;
        const hy = ins.toY - uy * head;
        return (
          <svg
            key={ins.id}
            data-instruction-id={ins.id}
            className="absolute overflow-visible"
            style={{ left, top, width: w, height: h, pointerEvents: 'none' }}
          >
            <line
              x1={ins.x - left}
              y1={ins.y - top}
              x2={ins.toX - left}
              y2={ins.toY - top}
              stroke="transparent"
              strokeWidth={14 * t}
              style={{ pointerEvents: 'stroke', cursor: 'move' }}
              onPointerDown={(e) => onPointerDown(e, ins, 'body')}
            />
            <line
              x1={ins.x - left}
              y1={ins.y - top}
              x2={hx - left}
              y2={hy - top}
              stroke={selected ? 'rgb(217 119 6)' : 'rgb(245 158 11)'}
              strokeWidth={3 * t}
              strokeLinecap="round"
              pointerEvents="none"
            />
            <polygon
              points={[
                p(ins.toX, ins.toY),
                p(hx - uy * head * 0.6, hy + ux * head * 0.6),
                p(hx + uy * head * 0.6, hy - ux * head * 0.6),
              ].join(' ')}
              fill={selected ? 'rgb(217 119 6)' : 'rgb(245 158 11)'}
              pointerEvents="none"
            />
            {selected &&
              (['start', 'end'] as const).map((end) => (
                <circle
                  key={end}
                  cx={(end === 'start' ? ins.x : ins.toX) - left}
                  cy={(end === 'start' ? ins.y : ins.toY) - top}
                  r={6 * t}
                  fill="white"
                  stroke="rgb(217 119 6)"
                  strokeWidth={2 * t}
                  style={{ pointerEvents: 'all', cursor: 'crosshair' }}
                  onPointerDown={(e) => onPointerDown(e, ins, end)}
                />
              ))}
          </svg>
        );
      })}
    </>
  );
};
