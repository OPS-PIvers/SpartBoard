// Left panel: add basic Pieces (D18) and the layers tree (D20).
import React, { useState } from 'react';
import {
  Box,
  ChevronRight,
  Minus,
  SeparatorHorizontal,
  Puzzle,
  Shapes,
  Star,
  Type,
  type LucideIcon,
} from 'lucide-react';
import { tourFieldAttr } from '@/config/tourAnchors';
import type { Sketch, SketchPiece } from '@/types/sketch';
import { childPieces } from '@/utils/sketch';
import type { NewPiece } from './sketchOps';
import type { Selection } from './PlaygroundEditor';
import { IconSearch } from './IconSearch';
import { lucideIcon, pieceLabel } from './pieceStyle';
import { PIECE_MANIFEST, PIECE_NAMES } from '@/config/pieceManifest';

interface Props {
  sketch: Sketch;
  selection: Selection;
  onSelect: (s: Selection) => void;
  onAdd: (spec: NewPiece) => void;
  canAdd: boolean;
}

const KIND_ICON: Record<SketchPiece['kind'], LucideIcon> = {
  box: Box,
  line: Minus,
  divider: SeparatorHorizontal,
  text: Type,
  icon: Shapes,
  component: Puzzle,
};

const ADD: {
  id: 'box' | 'text' | 'line' | 'divider';
  label: string;
  icon: LucideIcon;
  spec: NewPiece;
}[] = [
  { id: 'box', label: 'Box', icon: Box, spec: { kind: 'box' } },
  {
    id: 'text',
    label: 'Text',
    icon: Type,
    spec: { kind: 'text', text: 'Text' },
  },
  { id: 'line', label: 'Line', icon: Minus, spec: { kind: 'line' } },
  {
    id: 'divider',
    label: 'Divider',
    icon: SeparatorHorizontal,
    spec: { kind: 'divider' },
  },
];

const addBtn =
  'flex flex-col items-center gap-1 rounded-lg border border-slate-200 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 aria-expanded:border-brand-blue-primary aria-expanded:text-brand-blue-primary';

export const PlaygroundLeftPanel: React.FC<Props> = ({
  sketch,
  selection,
  onSelect,
  onAdd,
  canAdd,
}) => {
  const [iconsOpen, setIconsOpen] = useState(false);
  const [partsOpen, setPartsOpen] = useState(false);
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

  const renderPieces = (
    frameId: string,
    parentId: string | null,
    depth: number
  ): React.ReactNode =>
    (parentId && sketch.pieces.find((x) => x.id === parentId)?.layout
      ? childPieces(sketch.pieces, frameId, parentId)
      : childPieces(sketch.pieces, frameId, parentId).reverse()
    ).map((p) => {
      const Icon =
        p.kind === 'icon' ? (lucideIcon(p.icon) ?? Shapes) : KIND_ICON[p.kind];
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
    <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200 bg-white">
      <div className="border-b border-slate-200 p-3">
        <h2 className="mb-2 text-xs font-bold text-slate-500">Add</h2>
        <div className="grid grid-cols-6 gap-1.5">
          {ADD.map((a) => (
            <button
              {...tourFieldAttr('playground.add-piece', 'playground', a.id)}
              key={a.id}
              type="button"
              disabled={!canAdd}
              onClick={() => onAdd(a.spec)}
              className={addBtn}
              title={a.label}
            >
              <a.icon className="h-4 w-4" aria-hidden />
              <span className="sr-only">{a.label}</span>
            </button>
          ))}
          <button
            {...tourFieldAttr('playground.add-piece', 'playground', 'icon')}
            type="button"
            disabled={!canAdd}
            aria-expanded={iconsOpen}
            onClick={() => {
              setIconsOpen((v) => !v);
              setPartsOpen(false);
            }}
            className={addBtn}
            title="Icon"
          >
            <Shapes className="h-4 w-4" aria-hidden />
            <span className="sr-only">Icon</span>
          </button>
          <button
            {...tourFieldAttr(
              'playground.add-piece',
              'playground',
              'component'
            )}
            type="button"
            disabled={!canAdd}
            aria-expanded={partsOpen}
            onClick={() => {
              setPartsOpen((v) => !v);
              setIconsOpen(false);
            }}
            className={addBtn}
            title="App component"
          >
            <Puzzle className="h-4 w-4" aria-hidden />
            <span className="sr-only">App component</span>
          </button>
        </div>
        {partsOpen && (
          <ul className="scroll-inset mt-3 max-h-64 overflow-y-auto pb-1">
            {[...PIECE_NAMES]
              .sort((a, b) =>
                PIECE_MANIFEST[a].label.localeCompare(PIECE_MANIFEST[b].label)
              )
              .map((name) => (
                <li key={name}>
                  <button
                    // no-tour-anchor: one row per app component in the add list
                    type="button"
                    onClick={() => {
                      onAdd({ kind: 'component', component: name });
                      setPartsOpen(false);
                    }}
                    className="w-full rounded-md px-2 py-1 text-left text-sm text-slate-700 hover:bg-slate-100"
                  >
                    {PIECE_MANIFEST[name].label}
                  </button>
                </li>
              ))}
          </ul>
        )}
        {iconsOpen && (
          <div className="mt-3">
            <IconSearch
              autoFocus
              onPick={(icon) => {
                onAdd({ kind: 'icon', icon });
                setIconsOpen(false);
              }}
            />
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2 pb-6">
        <h2 className="mb-1 px-1 text-xs font-bold text-slate-500">Layers</h2>
        <ul>
          {sketch.frames.map((f) => {
            const open = !collapsed.has(f.id);
            const frameSelected =
              selection?.kind === 'frame' && selection.id === f.id;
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
                      onClick={() =>
                        onSelect({ kind: 'instruction', id: i.id })
                      }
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
    </aside>
  );
};
