// D16: Tell Claude notes and arrows, drawn over the canvas and never part of a Frame's layout.
import React, { useRef } from 'react';
import type { SketchInstruction } from '@/types/sketch';
import {
  type ArrowIns,
  type NoteIns,
  arrowBounds,
  arrowFrame,
  arrowPolygon,
  calloutColors,
  fromLocal,
  noteEdgePoint,
  noteSidePoints,
  textAngle,
} from './calloutGeometry';

const HANDLE_BLUE = '#2563eb';
const ROTATE_GREEN = '#16a34a';
const ADJUST_YELLOW = '#facc15';

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export type InstructionPart =
  | { type: 'body' }
  | { type: 'resize'; handle: ResizeHandle }
  | { type: 'pointer'; index: number }
  | { type: 'new-pointer'; from: { x: number; y: number } }
  | { type: 'tail' }
  | { type: 'tip' }
  | { type: 'width' }
  | { type: 'rotate' }
  | { type: 'adjust' };

interface Props {
  instructions: SketchInstruction[];
  selectedId: string | null;
  editingId: string | null;
  zoom: number;
  onPointerDown: (
    e: React.PointerEvent,
    ins: SketchInstruction,
    part: InstructionPart
  ) => void;
  onTextChange: (id: string, text: string) => void;
  onEdit: (id: string | null) => void;
}

const RESIZE_HANDLES: ResizeHandle[] = [
  'nw',
  'n',
  'ne',
  'e',
  'se',
  's',
  'sw',
  'w',
];
const RESIZE_CURSOR: Record<ResizeHandle, string> = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
};

const handleAt = (n: NoteIns, h: ResizeHandle) => ({
  x: h.includes('w') ? n.x : h.includes('e') ? n.x + n.w : n.x + n.w / 2,
  y: h.includes('n') ? n.y : h.includes('s') ? n.y + n.h : n.y + n.h / 2,
});

/** Text typed straight onto a note or arrow. */
const CalloutText: React.FC<{
  ins: SketchInstruction;
  editing: boolean;
  fontSize: number;
  onTextChange: Props['onTextChange'];
  onEdit: Props['onEdit'];
}> = ({ ins, editing, fontSize, onTextChange, onEdit }) => {
  const text = ins.text ?? '';
  const style = { fontSize, lineHeight: 1.2, color: calloutColors(ins).text };
  if (editing) {
    return (
      <textarea
        // no-tour-anchor: the text typed onto a note or arrow on the canvas
        aria-label={
          ins.kind === 'note' ? 'Note for Claude' : 'Arrow for Claude'
        }
        defaultValue={text}
        // autoFocus would scroll the canvas to the box.
        ref={(el) => {
          if (el && document.activeElement !== el) {
            el.focus({ preventScroll: true });
            el.select();
          }
        }}
        rows={1}
        placeholder="Type here"
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') e.currentTarget.blur();
        }}
        onBlur={(e) => {
          if (e.target.value !== text) onTextChange(ins.id, e.target.value);
          onEdit(null);
        }}
        className="pointer-events-auto max-h-full w-full resize-none overflow-hidden bg-transparent text-center font-semibold placeholder:text-current placeholder:opacity-60 focus:outline-hidden [field-sizing:content]"
        style={style}
      />
    );
  }
  return (
    <div
      className="w-full whitespace-pre-wrap break-words text-center font-semibold"
      style={style}
    >
      {text || (
        <span data-sketch-picture="exclude" className="opacity-60">
          Type here
        </span>
      )}
    </div>
  );
};

/** Click once to select, click again (or double-click) to type. */
function useEditClick(selected: boolean, onEdit: () => void) {
  const down = useRef<{ x: number; y: number; was: boolean } | null>(null);
  return {
    onPointerDownCapture: (e: React.PointerEvent) => {
      down.current = { x: e.clientX, y: e.clientY, was: selected };
    },
    onClick: (e: React.MouseEvent) => {
      const d = down.current;
      if (
        d?.was &&
        Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4 &&
        e.detail === 1
      )
        onEdit();
    },
    onDoubleClick: onEdit,
  };
}

const Note: React.FC<{
  note: NoteIns;
  selected: boolean;
  editing: boolean;
  zoom: number;
  onPointerDown: Props['onPointerDown'];
  onTextChange: Props['onTextChange'];
  onEdit: Props['onEdit'];
}> = ({
  note,
  selected,
  editing,
  zoom,
  onPointerDown,
  onTextChange,
  onEdit,
}) => {
  const t = 1 / zoom;
  const pointers = note.pointers ?? [];
  const sides = noteSidePoints(note, 16 * t);
  const pts = [
    { x: note.x, y: note.y },
    { x: note.x + note.w, y: note.y + note.h },
    ...pointers,
    ...(selected ? sides : []),
  ];
  const pad = 30 * t;
  const left = Math.min(...pts.map((p) => p.x)) - pad;
  const top = Math.min(...pts.map((p) => p.y)) - pad;
  const w = Math.max(...pts.map((p) => p.x)) - left + pad;
  const h = Math.max(...pts.map((p) => p.y)) - top + pad;
  const L = (p: { x: number; y: number }) => ({ x: p.x - left, y: p.y - top });
  const click = useEditClick(selected, () => onEdit(note.id));
  const head = 16;
  const { fill } = calloutColors(note);
  return (
    <div
      data-instruction-id={note.id}
      className="absolute"
      style={{ left, top, width: w, height: h, pointerEvents: 'none' }}
    >
      <svg className="absolute inset-0 overflow-visible" width={w} height={h}>
        {pointers.map((p, i) => {
          const from = L(noteEdgePoint(note, p));
          const tip = L(p);
          const len = Math.hypot(tip.x - from.x, tip.y - from.y);
          if (len < 2) return null;
          const ux = (tip.x - from.x) / len;
          const uy = (tip.y - from.y) / len;
          const hl = Math.min(head, len);
          const bx = tip.x - ux * hl;
          const by = tip.y - uy * hl;
          return (
            <g key={i}>
              <line
                x1={from.x}
                y1={from.y}
                x2={tip.x}
                y2={tip.y}
                stroke="transparent"
                strokeWidth={16 * t}
                style={{ pointerEvents: 'stroke', cursor: 'move' }}
                onPointerDown={(e) => onPointerDown(e, note, { type: 'body' })}
              />
              <line
                x1={from.x}
                y1={from.y}
                x2={bx}
                y2={by}
                stroke={fill}
                strokeWidth={4}
                strokeLinecap="round"
                pointerEvents="none"
              />
              <polygon
                points={[
                  [tip.x, tip.y],
                  [bx - uy * hl * 0.55, by + ux * hl * 0.55],
                  [bx + uy * hl * 0.55, by - ux * hl * 0.55],
                ]
                  .map((q) => q.join(','))
                  .join(' ')}
                fill={fill}
                pointerEvents="none"
              />
            </g>
          );
        })}
      </svg>
      <div
        {...click}
        className={`absolute flex items-center justify-center overflow-hidden px-3 py-2 shadow-md ${
          editing ? 'cursor-text' : 'cursor-move'
        }`}
        style={{
          left: note.x - left,
          top: note.y - top,
          width: note.w,
          height: note.h,
          background: fill,
          pointerEvents: 'auto',
        }}
        onPointerDown={(e) => onPointerDown(e, note, { type: 'body' })}
      >
        <CalloutText
          ins={note}
          editing={editing}
          fontSize={20}
          onTextChange={onTextChange}
          onEdit={onEdit}
        />
      </div>
      {selected && (
        <svg
          data-sketch-picture="exclude"
          className="absolute inset-0 overflow-visible"
          width={w}
          height={h}
        >
          <rect
            x={note.x - left}
            y={note.y - top}
            width={note.w}
            height={note.h}
            fill="none"
            stroke="#475569"
            strokeWidth={t}
            pointerEvents="none"
          />
          {RESIZE_HANDLES.map((hd) => {
            const p = L(handleAt(note, hd));
            return (
              <circle
                key={hd}
                data-testid={`note-resize-${hd}`}
                cx={p.x}
                cy={p.y}
                r={5 * t}
                fill="white"
                stroke="#475569"
                strokeWidth={1.5 * t}
                style={{ pointerEvents: 'all', cursor: RESIZE_CURSOR[hd] }}
                onPointerDown={(e) =>
                  onPointerDown(e, note, { type: 'resize', handle: hd })
                }
              />
            );
          })}
          {sides.map((sp, i) => {
            const p = L(sp);
            return (
              <circle
                key={i}
                data-testid="note-add-arrow"
                cx={p.x}
                cy={p.y}
                r={6 * t}
                fill={HANDLE_BLUE}
                stroke="white"
                strokeWidth={2 * t}
                style={{ pointerEvents: 'all', cursor: 'crosshair' }}
                onPointerDown={(e) =>
                  onPointerDown(e, note, { type: 'new-pointer', from: sp })
                }
              >
                <title>Drag to add an arrow</title>
              </circle>
            );
          })}
          {pointers.map((pt, i) => {
            const p = L(pt);
            const r = 6 * t;
            return (
              <polygon
                key={i}
                data-testid="note-arrow-tip"
                points={`${p.x},${p.y - r} ${p.x + r},${p.y} ${p.x},${p.y + r} ${p.x - r},${p.y}`}
                fill={ADJUST_YELLOW}
                stroke="#475569"
                strokeWidth={t}
                style={{ pointerEvents: 'all', cursor: 'crosshair' }}
                onPointerDown={(e) =>
                  onPointerDown(e, note, { type: 'pointer', index: i })
                }
              >
                <title>Drag into the note to remove this arrow</title>
              </polygon>
            );
          })}
        </svg>
      )}
    </div>
  );
};

const Arrow: React.FC<{
  arrow: ArrowIns;
  selected: boolean;
  editing: boolean;
  zoom: number;
  onPointerDown: Props['onPointerDown'];
  onTextChange: Props['onTextChange'];
  onEdit: Props['onEdit'];
}> = ({
  arrow,
  selected,
  editing,
  zoom,
  onPointerDown,
  onTextChange,
  onEdit,
}) => {
  const t = 1 / zoom;
  const f = arrowFrame(arrow);
  const b = arrowBounds(arrow);
  const pad = 60 * t;
  const left = b.x - pad;
  const top = b.y - pad;
  const w = b.w + pad * 2;
  const h = b.h + pad * 2;
  const at = (u: number, v: number) => {
    const p = fromLocal(f, u, v);
    return { x: p.x - left, y: p.y - top };
  };
  const poly = arrowPolygon(f)
    .map((p) => `${p.x - left},${p.y - top}`)
    .join(' ');
  const half = f.thickness / 2;
  const textW = Math.max(40, f.len - f.head * 0.5);
  const textC = at((f.len - f.head * 0.5) / 2, 0);
  const textH = Math.max(f.shaftW, f.thickness * 0.8);
  const fontSize = Math.min(40, Math.max(12, f.shaftW * 0.3));
  const click = useEditClick(selected, () => onEdit(arrow.id));
  const { fill } = calloutColors(arrow);
  const outline = [at(0, -half), at(f.len, -half), at(f.len, half), at(0, half)]
    .map((p) => `${p.x},${p.y}`)
    .join(' ');
  const handle = (
    key: string,
    p: { x: number; y: number },
    part: InstructionPart,
    cursor: string,
    fill = 'white'
  ) => (
    <circle
      key={key}
      data-testid={`arrow-${key}`}
      cx={p.x}
      cy={p.y}
      r={5.5 * t}
      fill={fill}
      stroke="#475569"
      strokeWidth={1.5 * t}
      style={{ pointerEvents: 'all', cursor }}
      onPointerDown={(e) => onPointerDown(e, arrow, part)}
    />
  );
  const rotBase = at(f.len / 2, -half);
  const rot = at(f.len / 2, -half - 28 * t);
  const adj = at(f.len - f.head, -f.shaftW / 2);
  const r = 6 * t;
  return (
    <div
      data-instruction-id={arrow.id}
      className="absolute"
      style={{ left, top, width: w, height: h, pointerEvents: 'none' }}
    >
      <svg className="absolute inset-0 overflow-visible" width={w} height={h}>
        <polygon
          {...click}
          points={poly}
          fill={fill}
          style={{ pointerEvents: 'all', cursor: editing ? 'text' : 'move' }}
          onPointerDown={(e) => onPointerDown(e, arrow, { type: 'body' })}
        />
      </svg>
      <div
        className="absolute flex items-center justify-center"
        style={{
          left: textC.x - textW / 2,
          top: textC.y - textH / 2,
          width: textW,
          height: textH,
          transform: `rotate(${textAngle(f.angle)}rad)`,
          pointerEvents: 'none',
        }}
      >
        <CalloutText
          ins={arrow}
          editing={editing}
          fontSize={fontSize}
          onTextChange={onTextChange}
          onEdit={onEdit}
        />
      </div>
      {selected && (
        <svg
          data-sketch-picture="exclude"
          className="absolute inset-0 overflow-visible"
          width={w}
          height={h}
        >
          <polygon
            points={outline}
            fill="none"
            stroke="#475569"
            strokeWidth={t}
            pointerEvents="none"
          />
          <line
            x1={rotBase.x}
            y1={rotBase.y}
            x2={rot.x}
            y2={rot.y}
            stroke="#475569"
            strokeWidth={t}
            pointerEvents="none"
          />
          {handle('tail', at(0, 0), { type: 'tail' }, 'crosshair')}
          {handle('tip', at(f.len, 0), { type: 'tip' }, 'crosshair')}
          {handle(
            'width-a',
            at(f.len / 2, -half),
            { type: 'width' },
            'ns-resize'
          )}
          {handle(
            'width-b',
            at(f.len / 2, half),
            { type: 'width' },
            'ns-resize'
          )}
          {handle('rotate', rot, { type: 'rotate' }, 'grab', ROTATE_GREEN)}
          <polygon
            data-testid="arrow-adjust"
            points={`${adj.x},${adj.y - r} ${adj.x + r},${adj.y} ${adj.x},${adj.y + r} ${adj.x - r},${adj.y}`}
            fill={ADJUST_YELLOW}
            stroke="#475569"
            strokeWidth={t}
            style={{ pointerEvents: 'all', cursor: 'move' }}
            onPointerDown={(e) => onPointerDown(e, arrow, { type: 'adjust' })}
          />
        </svg>
      )}
    </div>
  );
};

export const InstructionsLayer: React.FC<Props> = ({
  instructions,
  selectedId,
  editingId,
  zoom,
  onPointerDown,
  onTextChange,
  onEdit,
}) => (
  <>
    {instructions.map((ins) => {
      const common = {
        selected: ins.id === selectedId,
        editing: ins.id === editingId,
        zoom,
        onPointerDown,
        onTextChange,
        onEdit,
      };
      return ins.kind === 'note' ? (
        <Note key={ins.id} note={ins} {...common} />
      ) : (
        <Arrow key={ins.id} arrow={ins} {...common} />
      );
    })}
  </>
);
