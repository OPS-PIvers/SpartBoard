// Prototype links on the canvas: a connector from each linked Piece to the Frame it opens, and the drag-to-link handle.
import React from 'react';
import { Link2 } from 'lucide-react';
import type { Sketch } from '@/types/sketch';
import type { Rect } from './sketchOps';
import {
  connectorPath,
  curve,
  pieceCanvasRect,
  type LinkDrag,
} from './prototypeLinks';

/** A linked Piece as drawn on the canvas, and the Pieces its connector should steer around. */
export interface LinkSource {
  rect: Rect;
  obstacles: readonly Rect[];
}

interface Props {
  sketch: Sketch;
  /** Pieces whose links are drawn. */
  pieceIds: readonly string[];
  zoom: number;
  drag: LinkDrag | null;
  /** Measured Piece boxes in canvas coordinates; a Piece without one uses its saved layout. */
  sources: ReadonlyMap<string, LinkSource>;
}

export const LinkLayer: React.FC<Props> = ({
  sketch,
  pieceIds,
  zoom,
  drag,
  sources,
}) => {
  const sourceRect = (id: string) =>
    sources.get(id)?.rect ?? pieceCanvasRect(sketch, id);
  const obstacles = (id: string) => sources.get(id)?.obstacles ?? [];
  const frameOf = (id: string) => {
    const p = sketch.pieces.find((x) => x.id === id);
    return p && sketch.frames.find((f) => f.id === p.frameId);
  };
  const lines: { key: string; d: string }[] = [];
  for (const id of pieceIds) {
    if (drag?.pieceId === id) continue;
    const p = sketch.pieces.find((x) => x.id === id);
    const to = p?.link && sketch.frames.find((f) => f.id === p.link?.frameId);
    const from = sourceRect(id);
    const source = frameOf(id);
    if (to && from && source)
      lines.push({
        key: id,
        d: connectorPath(from, source, to, obstacles(id)),
      });
  }
  const dragFrom = drag && sourceRect(drag.pieceId);
  const dragSource = drag && frameOf(drag.pieceId);
  const dragTarget =
    drag?.target && sketch.frames.find((f) => f.id === drag.target);
  if (drag && dragFrom) {
    const a = { x: dragFrom.x + dragFrom.w, y: dragFrom.y + dragFrom.h / 2 };
    lines.push({
      key: 'drag',
      d:
        dragTarget && dragSource
          ? connectorPath(
              dragFrom,
              dragSource,
              dragTarget,
              obstacles(drag.pieceId)
            )
          : curve(a, drag.to),
    });
  }
  if (!lines.length) return null;
  const stroke = 2 / zoom;
  return (
    <svg
      aria-hidden
      data-sketch-picture="exclude"
      data-testid="playground-links"
      className="absolute left-0 top-0 overflow-visible pointer-events-none"
      width={1}
      height={1}
    >
      <defs>
        <marker
          id="playground-link-head"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="5"
          markerHeight="5"
          orient="auto-start-reverse"
        >
          <path
            d="M 0 0 L 10 5 L 0 10 z"
            fill="var(--spart-primary, #2d3f89)"
          />
        </marker>
      </defs>
      {dragTarget && (
        <rect
          x={dragTarget.x}
          y={dragTarget.y}
          width={dragTarget.w}
          height={dragTarget.h}
          rx={12}
          fill="rgb(45 63 137 / 0.08)"
          stroke="var(--spart-primary, #2d3f89)"
          strokeWidth={stroke}
        />
      )}
      {lines.map((l) => (
        <path
          key={l.key}
          d={l.d}
          fill="none"
          stroke="var(--spart-primary, #2d3f89)"
          strokeWidth={stroke}
          markerEnd="url(#playground-link-head)"
        />
      ))}
    </svg>
  );
};

/** The round handle on a selected Piece's right side; drag it onto a Frame to link. */
export const LinkHandle: React.FC<{
  rect: Rect;
  zoom: number;
  linked: boolean;
  onPointerDown: (e: React.PointerEvent) => void;
}> = ({ rect, zoom, linked, onPointerDown }) => {
  const size = 22 / zoom;
  return (
    // no-tour-anchor: a canvas drag handle on one Piece; tours point at the inspector's Opens field
    <button
      type="button"
      data-sketch-picture="exclude"
      data-testid="playground-link-handle"
      aria-label="Link to a frame"
      title="Drag to a frame to link"
      onPointerDown={onPointerDown}
      className={`absolute flex items-center justify-center rounded-full border shadow-sm cursor-crosshair touch-none ${
        linked
          ? 'border-brand-blue-primary bg-brand-blue-primary text-white'
          : 'border-brand-blue-primary bg-white text-brand-blue-primary'
      }`}
      style={{
        left: rect.x + rect.w + 10 / zoom,
        top: rect.y + rect.h / 2 - size / 2,
        width: size,
        height: size,
        borderWidth: 1.5 / zoom,
      }}
    >
      <Link2 aria-hidden style={{ width: 13 / zoom, height: 13 / zoom }} />
    </button>
  );
};
