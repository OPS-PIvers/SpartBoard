// Left panel: a category rail and a gallery of real pieces to add (Canva style), plus the layers tree.
import React, { useState } from 'react';
import {
  galleryColumns,
  useGalleryWidth,
  GALLERY_GAP,
  GALLERY_PAD,
} from './galleryWidth';
import { useWindowSize } from '@/hooks/useWindowSize';
import { Layers, PanelLeftClose } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import type { Sketch } from '@/types/sketch';
import type { NewPiece } from './sketchOps';
import type { Selection } from './PlaygroundEditor';
import { IconSearch } from './IconSearch';
import { LayersTree } from './LayersTree';
import { GalleryTileButton } from './GalleryTileButton';
import {
  GALLERY,
  startPieceDrag,
  type GalleryCategory,
  type GalleryCategoryId,
} from './pieceGallery';

interface Props {
  sketch: Sketch;
  selection: Selection;
  onSelect: (s: Selection) => void;
  onAdd: (spec: NewPiece) => void;
  canAdd: boolean;
  /** Phone width: the gallery starts closed, floats over the canvas and closes after adding. */
  narrow?: boolean;
}

/** Room left beside the rail when the gallery floats on a phone, so a strip of canvas stays visible. */
const RAIL_W = 76;
const NARROW_MARGIN = 32;

type RailId = GalleryCategoryId | 'layers';

const Gallery: React.FC<{
  category: GalleryCategory;
  canAdd: boolean;
  onAdd: (spec: NewPiece) => void;
  cols: number;
  cellW: number;
}> = ({ category, canAdd, onAdd, cols, cellW }) => {
  return (
    <div className="flex flex-col gap-3">
      {category.id === 'icons' && (
        <IconSearch
          limit={120}
          onPick={(icon) => onAdd({ kind: 'icon', icon })}
          onDragIcon={(e, icon) => startPieceDrag(e, { kind: 'icon', icon })}
        />
      )}
      <div
        className="grid gap-y-3"
        style={{
          columnGap: GALLERY_GAP,
          gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
        }}
      >
        {category.tiles.map((t) => (
          <GalleryTileButton
            key={t.id}
            tile={t}
            disabled={!canAdd}
            onAdd={onAdd}
            cellW={cellW}
          />
        ))}
      </div>
    </div>
  );
};

const PanelHeader: React.FC<{ title: string; onHide: () => void }> = ({
  title,
  onHide,
}) => (
  <div className="flex h-11 shrink-0 items-center justify-between border-b border-slate-200 pl-3 pr-2">
    <h2 className="text-sm font-bold text-slate-900">{title}</h2>
    <button
      {...tourAttr('playground.panel-left')}
      type="button"
      onClick={onHide}
      aria-label="Hide panel"
      title="Hide panel"
      className="relative touch-target-expand inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900"
    >
      <PanelLeftClose className="h-4 w-4" aria-hidden />
    </button>
  </div>
);

/** A rail of categories beside one open gallery, like Canva. */
export const PlaygroundLeftPanel: React.FC<Props> = ({
  sketch,
  selection,
  onSelect,
  onAdd,
  canAdd,
  narrow = false,
}) => {
  const [open, setOpen] = useState<RailId>('buttons');
  const [hidden, setHidden] = useState(narrow);
  const gallery = useGalleryWidth();
  const screenW = useWindowSize().width;
  const width = narrow
    ? Math.max(160, Math.min(gallery.width, screenW - RAIL_W - NARROW_MARGIN))
    : gallery.width;
  const { cols, cellW } = narrow ? galleryColumns(width) : gallery;
  const add = (spec: NewPiece) => {
    onAdd(spec);
    if (narrow) setHidden(true);
  };
  const category = GALLERY.find((c) => c.id === open);
  const railBtn = (
    id: RailId,
    label: string,
    Icon: React.ComponentType<{ className?: string }>
  ) => (
    <button
      {...tourFieldAttr('playground.add-category', 'playground', id)}
      key={id}
      type="button"
      aria-pressed={!hidden && open === id}
      onClick={() => {
        // On a phone, tapping the open category again closes the floating gallery.
        setHidden(narrow && !hidden && open === id);
        setOpen(id);
      }}
      className="flex w-full flex-col items-center gap-0.5 rounded-lg px-1 py-1.5 text-[11px] font-semibold leading-tight text-white/75 hover:bg-white/10 hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70 aria-pressed:bg-white aria-pressed:text-brand-blue-dark aria-pressed:shadow-xs"
    >
      <Icon className="h-5 w-5" aria-hidden />
      <span className="text-center">{label}</span>
    </button>
  );
  return (
    <aside className="relative z-10 flex shrink-0 border-r border-slate-200 bg-white">
      <nav
        aria-label="Add pieces"
        className="flex w-[76px] shrink-0 flex-col gap-0.5 overflow-y-auto bg-brand-blue-dark p-1.5 pb-6"
      >
        {GALLERY.map((c) => railBtn(c.id, c.label, c.icon))}
        <div className="my-1 border-t border-white/15" aria-hidden />
        {railBtn('layers', 'Layers', Layers)}
      </nav>
      <div
        className={`flex-col bg-white ${hidden ? 'hidden' : 'flex'} ${
          narrow
            ? 'absolute inset-y-0 left-full border-r border-slate-200 shadow-xl'
            : 'relative'
        }`}
        style={{ width }}
      >
        <PanelHeader
          title={category?.label ?? 'Layers'}
          onHide={() => setHidden(true)}
        />
        <div
          className="min-h-0 flex-1 overflow-y-auto pb-6"
          style={{ padding: GALLERY_PAD, paddingBottom: 24 }}
        >
          {category ? (
            <Gallery
              category={category}
              canAdd={canAdd}
              onAdd={add}
              cols={cols}
              cellW={cellW}
            />
          ) : (
            <LayersTree
              sketch={sketch}
              selection={selection}
              onSelect={onSelect}
            />
          )}
        </div>
        {!narrow && (
          <div
            {...tourAttr('playground.gallery-resize')}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize panel"
            aria-valuemin={gallery.min}
            aria-valuemax={gallery.max}
            aria-valuenow={gallery.width}
            tabIndex={0}
            title="Drag to resize"
            onPointerDown={gallery.onPointerDown}
            onKeyDown={gallery.onKeyDown}
            onDoubleClick={gallery.reset}
            className="absolute -right-1 top-0 z-10 h-full w-2 cursor-col-resize touch-none outline-hidden after:absolute after:inset-y-0 after:left-[3px] after:w-0.5 after:bg-transparent hover:after:bg-brand-blue-primary/60 focus-visible:after:bg-brand-blue-primary active:after:bg-brand-blue-primary"
          />
        )}
      </div>
    </aside>
  );
};
