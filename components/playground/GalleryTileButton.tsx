// One gallery tile: the real piece drawn small, added on click or dragged onto a Frame.
import React from 'react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { PieceView } from './PieceView';
import { buildPiece, type NewPiece } from './sketchOps';
import { startPieceDrag, type GalleryTile } from './pieceGallery';

const noop = (): void => undefined;
const PREVIEW_BASE = {
  id: 'preview',
  frameId: 'preview',
  parentId: null,
  order: 0,
  x: 0,
  y: 0,
};
const noChildren = () => [];

export const PiecePreview: React.FC<{
  spec: NewPiece;
  maxW: number;
  maxH: number;
}> = ({ spec, maxW, maxH }) => {
  const piece = buildPiece(spec, PREVIEW_BASE);
  const scale = Math.min(1, maxW / piece.w, maxH / piece.h);
  return (
    <div
      className="pointer-events-none relative shrink-0"
      style={{ width: piece.w * scale, height: piece.h * scale }}
      inert
      aria-hidden
    >
      <div
        className="absolute left-0 top-0 origin-top-left"
        style={{
          width: piece.w,
          height: piece.h,
          transform: `scale(${scale})`,
        }}
      >
        <PieceView
          piece={piece}
          childrenOf={noChildren}
          inFlow={false}
          onPointerDown={noop}
          onHover={noop}
          onDoubleClick={noop}
        />
      </div>
    </div>
  );
};

const PAD = 16;
const TILE_H = 72;
const WIDE_MAX_H = 140;

/** Preview area height: small tiles stay even; wide tiles grow so the piece keeps a readable size. */
const tileHeight = (spec: NewPiece, wide: boolean, w: number): number => {
  if (!wide) return TILE_H;
  const size = buildPiece(spec, PREVIEW_BASE);
  const scale = Math.min(1, (w - PAD) / size.w);
  return Math.round(Math.min(WIDE_MAX_H, Math.max(56, size.h * scale + PAD)));
};

export const GalleryTileButton: React.FC<{
  tile: GalleryTile;
  disabled: boolean;
  onAdd: (spec: NewPiece) => void;
  /** Width of one tile's preview area; wide tiles get the whole row. */
  cellW: number;
}> = ({ tile, disabled, onAdd, cellW }) => {
  const w = tile.wide ? cellW * 2 + 8 : cellW;
  const h = tileHeight(tile.spec, !!tile.wide, w);
  const add = () => {
    if (!disabled) onAdd(tile.spec);
  };
  // A div, not a button: the preview holds real buttons, which can't nest in one.
  return (
    <div
      {...tourFieldAttr('playground.add-piece', 'playground', tile.id)}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      aria-label={tile.label}
      draggable={!disabled}
      onDragStart={(e) => startPieceDrag(e, tile.spec)}
      onClick={add}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
          e.preventDefault();
          add();
        }
      }}
      title={tile.label}
      className={`group flex cursor-grab flex-col gap-1.5 text-left outline-hidden active:cursor-grabbing aria-disabled:cursor-not-allowed aria-disabled:opacity-40 ${
        tile.wide ? 'col-span-2' : ''
      }`}
    >
      <span
        className={`flex w-full items-center justify-center overflow-hidden rounded-lg p-2 ring-1 transition-colors group-hover:ring-2 group-hover:ring-brand-blue-primary group-focus-visible:ring-2 group-focus-visible:ring-brand-blue-primary ${
          tile.dark
            ? 'bg-slate-800 ring-slate-800'
            : 'bg-slate-50 ring-slate-200'
        }`}
        style={{ height: h }}
      >
        <PiecePreview spec={tile.spec} maxW={w - PAD} maxH={h - PAD} />
      </span>
      <span className="truncate px-0.5 text-xs font-medium text-slate-600">
        {tile.label}
      </span>
    </div>
  );
};
