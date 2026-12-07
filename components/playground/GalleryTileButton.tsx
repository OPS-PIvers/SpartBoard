// One gallery tile: the real piece drawn small, added on click or dragged onto a Frame.
import React, { useLayoutEffect, useRef } from 'react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { CopyImageButton } from './CopyImageButton';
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

const drawsBox = (el: Element, cs: CSSStyleDeclaration): boolean =>
  cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
  (cs.borderTopStyle !== 'none' && cs.borderTopWidth !== '0px') ||
  ['svg', 'IMG', 'INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName);

/** Moves a preview so what it actually draws sits in the middle of its tile. */
const centerDrawing = (box: HTMLElement): void => {
  box.style.translate = '';
  const outer = box.getBoundingClientRect();
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  const add = (r: DOMRect) => {
    if (r.width <= 1 || r.height <= 1) return;
    left = Math.min(left, r.left);
    right = Math.max(right, r.right);
    top = Math.min(top, r.top);
    bottom = Math.max(bottom, r.bottom);
  };
  const walk = (el: Element) => {
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
        const range = document.createRange();
        range.selectNodeContents(node);
        add(range.getBoundingClientRect());
        continue;
      }
      if (!(node instanceof Element)) continue;
      const cs = getComputedStyle(node);
      if (cs.visibility === 'hidden' || cs.opacity === '0') continue;
      if (drawsBox(node, cs)) add(node.getBoundingClientRect());
      if (node.tagName !== 'svg') walk(node);
    }
  };
  walk(box);
  if (left === Infinity) return;
  const dx = (outer.left + outer.right) / 2 - (left + right) / 2;
  const dy = (outer.top + outer.bottom) / 2 - (top + bottom) / 2;
  box.style.translate = `${Math.round(dx)}px ${Math.round(dy)}px`;
};

export const PiecePreview: React.FC<{
  spec: NewPiece;
  maxW: number;
  maxH: number;
  /** The full-size piece inside the scaled preview, for Copy image. */
  pieceRef?: React.Ref<HTMLDivElement>;
}> = ({ spec, maxW, maxH, pieceRef }) => {
  const piece = buildPiece(spec, PREVIEW_BASE);
  const scale = Math.min(1, maxW / piece.w, maxH / piece.h);
  const boxRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    centerDrawing(box);
    let live = true;
    void document.fonts?.ready.then(() => {
      if (live) centerDrawing(box);
    });
    return () => {
      live = false;
    };
  }, [spec, maxW, maxH]);
  return (
    <div
      ref={boxRef}
      className="pointer-events-none relative shrink-0"
      style={{ width: piece.w * scale, height: piece.h * scale }}
      inert
      aria-hidden
    >
      <div
        ref={pieceRef}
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
const TILE_H = 60;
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
  const pieceRef = useRef<HTMLDivElement>(null);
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
      className={`group flex cursor-grab flex-col gap-1 text-left outline-hidden active:cursor-grabbing aria-disabled:cursor-not-allowed aria-disabled:opacity-40 ${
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
        <PiecePreview
          spec={tile.spec}
          maxW={w - PAD}
          maxH={h - PAD}
          pieceRef={pieceRef}
        />
      </span>
      <span className="flex min-w-0 items-center gap-0.5">
        <CopyImageButton
          anchor={tourFieldAttr('playground.copy-image', 'playground', tile.id)}
          compact
          getElement={() =>
            pieceRef.current?.firstElementChild instanceof HTMLElement
              ? pieceRef.current.firstElementChild
              : null
          }
          className="shrink-0"
        />
        <span className="min-w-0 break-normal text-xs font-medium leading-tight text-slate-600 [overflow-wrap:normal]">
          {tile.label}
        </span>
      </span>
    </div>
  );
};
