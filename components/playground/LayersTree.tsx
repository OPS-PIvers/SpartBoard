// The layers tree (D20) and the list of notes for Claude.
import React, { useState } from 'react';
import {
  Box,
  ChevronRight,
  Circle,
  Diamond,
  Minus,
  MoveRight,
  Pentagon,
  SeparatorHorizontal,
  Slash,
  Puzzle,
  Shapes,
  Star,
  Triangle,
  Type,
  type LucideIcon,
} from 'lucide-react';
import type { ShapeKind, Sketch, SketchPiece } from '@/types/sketch';
import { childPieces } from '@/utils/sketch';
import { selectedFrameIds, type Selection } from './selection';
import { lucideIcon, pieceLabel } from './pieceStyle';
import { frameWindowPiece } from './frameLayers';

interface Props {
  sketch: Sketch;
  selection: Selection;
  onSelect: (s: Selection) => void;
}

const KIND_ICON: Record<SketchPiece['kind'], LucideIcon> = {
  box: Box,
  line: Minus,
  divider: SeparatorHorizontal,
  text: Type,
  icon: Shapes,
  shape: Pentagon,
  component: Puzzle,
};

const SHAPE_ICON: Record<ShapeKind, LucideIcon> = {
  ellipse: Circle,
  triangle: Triangle,
  diamond: Diamond,
  line: Slash,
  arrow: MoveRight,
};

export const LayersTree: React.FC<Props> = ({
  sketch,
  selection,
  onSelect,
}) => {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const toggle = (id: string) =>
    setCollapsed((c) => {
      const next = new Set(c);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const isSelected = (p: SketchPiece) =>
    selection?.kind === 'pieces' && selection.ids.includes(p.id);

  // An unpacked widget's window is the Frame itself, so its layers sit right under the Frame.
  const windowIds = new Map(
    sketch.frames.map((f) => [f.id, frameWindowPiece(f, sketch.pieces)?.id])
  );
  const rowsOf = (frameId: string, parentId: string | null) => {
    const list = childPieces(sketch.pieces, frameId, parentId);
    const win = parentId === null ? windowIds.get(frameId) : undefined;
    return win
      ? list.flatMap((p) =>
          p.id === win ? childPieces(sketch.pieces, frameId, win) : [p]
        )
      : list;
  };

  const renderPieces = (
    frameId: string,
    parentId: string | null,
    depth: number
  ): React.ReactNode =>
    (parentId && sketch.pieces.find((x) => x.id === parentId)?.layout
      ? rowsOf(frameId, parentId)
      : rowsOf(frameId, parentId).reverse()
    ).map((p) => {
      const Icon =
        p.kind === 'icon'
          ? (lucideIcon(p.icon) ?? Shapes)
          : p.kind === 'shape'
            ? SHAPE_ICON[p.shape]
            : KIND_ICON[p.kind];
      const kids = childPieces(sketch.pieces, frameId, p.id);
      const open = !collapsed.has(p.id);
      return (
        <li key={p.id}>
          <div
            className={`flex items-center gap-1 rounded-md pr-2 text-sm ${
              isSelected(p)
                ? 'bg-brand-blue-primary text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
            style={{ paddingLeft: 4 + depth * 14 }}
          >
            {kids.length > 0 ? (
              <button
                // no-tour-anchor: per-row expand arrow in the layers list
                type="button"
                aria-label={open ? 'Collapse' : 'Expand'}
                aria-expanded={open}
                onClick={() => toggle(p.id)}
                className="flex h-6 w-5 items-center justify-center"
              >
                <ChevronRight
                  className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-90' : ''}`}
                  aria-hidden
                />
              </button>
            ) : (
              <span className="w-5" aria-hidden />
            )}
            <button
              // no-tour-anchor: one row per Piece in the layers list
              type="button"
              onClick={(e) => {
                if (
                  e.shiftKey &&
                  selection?.kind === 'pieces' &&
                  selection.frameId === frameId
                ) {
                  const ids = selection.ids.includes(p.id)
                    ? selection.ids.filter((x) => x !== p.id)
                    : [...selection.ids, p.id];
                  onSelect(
                    ids.length ? { kind: 'pieces', frameId, ids } : null
                  );
                  return;
                }
                onSelect({ kind: 'pieces', frameId, ids: [p.id] });
              }}
              className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left"
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="truncate">{pieceLabel(p)}</span>
            </button>
          </div>
          {kids.length > 0 && open && (
            <ul>{renderPieces(frameId, p.id, depth + 1)}</ul>
          )}
        </li>
      );
    });

  return (
    <div>
      <ul>
        {sketch.frames.map((f) => {
          const open = !collapsed.has(f.id);
          const frameSelected = selectedFrameIds(selection).includes(f.id);
          return (
            <li key={f.id}>
              <div
                className={`flex items-center gap-1 rounded-md pr-2 text-sm font-semibold ${
                  frameSelected
                    ? 'bg-brand-blue-primary text-white'
                    : 'text-slate-900 hover:bg-slate-100'
                }`}
              >
                <button
                  // no-tour-anchor: per-row expand arrow in the layers list
                  type="button"
                  aria-label={open ? 'Collapse' : 'Expand'}
                  aria-expanded={open}
                  onClick={() => toggle(f.id)}
                  className="flex h-7 w-6 items-center justify-center"
                >
                  <ChevronRight
                    className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-90' : ''}`}
                    aria-hidden
                  />
                </button>
                <button
                  // no-tour-anchor: one row per Frame in the layers list
                  type="button"
                  onClick={() => onSelect({ kind: 'frame', id: f.id })}
                  className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left"
                >
                  <span className="truncate">{f.name}</span>
                  {sketch.chosenFrameId === f.id && (
                    <Star
                      className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-500"
                      aria-label="Chosen"
                    />
                  )}
                </button>
              </div>
              {open && <ul>{renderPieces(f.id, null, 1)}</ul>}
            </li>
          );
        })}
      </ul>
      {sketch.instructions.length > 0 && (
        <>
          <h2 className="mb-1 mt-4 px-1 text-xs font-bold text-slate-500">
            For Claude
          </h2>
          <ul>
            {sketch.instructions.map((i) => {
              const sel =
                selection?.kind === 'instruction' && selection.id === i.id;
              return (
                <li key={i.id}>
                  <button
                    // no-tour-anchor: one row per Instruction for Claude
                    type="button"
                    onClick={() => onSelect({ kind: 'instruction', id: i.id })}
                    className={`w-full truncate rounded-md px-2 py-1 text-left text-sm ${
                      sel
                        ? 'bg-brand-blue-primary text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {(i.text ?? '').trim() ||
                      (i.kind === 'note' ? 'Note' : 'Arrow')}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
};
