// Left panel: a category rail and a gallery of real pieces to add (Canva style), plus the layers tree.
import React, { useState } from 'react';
import { useGalleryWidth, GALLERY_GAP, GALLERY_PAD } from './galleryWidth';
import { AppWindow, Layers, Package, PanelLeftClose } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import type { SavedComponent, Sketch } from '@/types/sketch';
import type { ComponentList } from './componentLibrary';
import { MyComponentsGallery } from './MyComponentsGallery';
import { WidgetPartsGallery } from './WidgetPartsGallery';
import type { WidgetPart } from './widgetParts';
import { TOOLS } from '@/config/tools';
import type { NewPiece } from './sketchOps';
import type { Selection } from './PlaygroundEditor';
import { IconSearch } from './IconSearch';
import { LayersTree } from './LayersTree';
import { GalleryTileButton } from './GalleryTileButton';
import {
  GALLERY,
  startPieceDrag,
  type GalleryCategoryId as CategoryId,
  type GalleryCategory,
  type GalleryCategoryId,
} from './pieceGallery';

interface Props {
  sketch: Sketch;
  selection: Selection;
  onSelect: (s: Selection) => void;
  onAdd: (spec: NewPiece) => void;
  canAdd: boolean;
  components: ComponentList;
  onAddComponent: (c: SavedComponent) => void;
  onRemoveComponent: (id: string) => Promise<void>;
  /** Adds one of the selected widget's own components. */
  onAddWidgetPart: (p: WidgetPart) => void;
  /** Opens My components each time it changes, e.g. after a save. */
  mineSignal: number;
  /** Set while a Piece is being replaced: its gallery opens and a tile swaps it. */
  replacing?: ReplaceMode | null;
}

export interface ReplaceMode {
  /** Changes for each new Piece being replaced, so its gallery opens again. */
  key: string;
  label: string;
  category: CategoryId;
  onPick: (spec: NewPiece) => void;
  onCancel: () => void;
}

type RailId = GalleryCategoryId | 'mine' | 'widget' | 'layers';

export const Gallery: React.FC<{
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
  <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 pl-3 pr-2">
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

const ReplaceHeader: React.FC<{ label: string; onCancel: () => void }> = ({
  label,
  onCancel,
}) => (
  <div
    className="flex min-h-11 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-brand-blue-lighter py-1.5 pl-3 pr-2"
    data-testid="playground-replace-header"
  >
    <h2 className="min-w-0 text-sm font-bold text-brand-blue-dark">
      Replace {label}
    </h2>
    <button
      {...tourAttr('playground.replace-cancel')}
      type="button"
      onClick={onCancel}
      className="shrink-0 rounded-md px-2.5 py-1 text-sm font-semibold text-brand-blue-dark hover:bg-white/70"
    >
      Cancel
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
  components,
  onAddComponent,
  onRemoveComponent,
  onAddWidgetPart,
  mineSignal,
  replacing,
}) => {
  const [open, setOpen] = useState<RailId>('buttons');
  // The widget Frame selected last stays listed while its own Pieces are selected or removed.
  const selectedFrameId =
    selection?.kind === 'frame'
      ? selection.id
      : selection?.kind === 'pieces'
        ? selection.frameId
        : null;
  const selectedWidget = sketch.frames.find(
    (f) => f.id === selectedFrameId && f.content.kind === 'widget'
  );
  const [widgetFrameId, setWidgetFrameId] = useState<string | null>(null);
  if (selectedWidget && selectedWidget.id !== widgetFrameId)
    setWidgetFrameId(selectedWidget.id);
  const widgetFrame = sketch.frames.find(
    (f) =>
      f.id === (selectedWidget?.id ?? widgetFrameId) &&
      f.content.kind === 'widget'
  );
  const widgetType =
    widgetFrame?.content.kind === 'widget'
      ? widgetFrame.content.widgetType
      : null;
  const widgetTool = TOOLS.find((t) => t.type === widgetType);
  const widgetName = widgetTool?.label ?? 'Widget';
  if (open === 'widget' && !widgetFrame) setOpen('buttons');
  const [hidden, setHidden] = useState(false);
  const [seenSignal, setSeenSignal] = useState(mineSignal);
  if (seenSignal !== mineSignal) {
    setSeenSignal(mineSignal);
    setOpen('mine');
    setHidden(false);
  }
  // Replace opens the Piece's own gallery, once each time it starts.
  const [replaceKey, setReplaceKey] = useState<string | null>(null);
  if ((replacing?.key ?? null) !== replaceKey) {
    setReplaceKey(replacing?.key ?? null);
    if (replacing) {
      setOpen(replacing.category);
      setHidden(false);
    }
  }
  const pick = replacing?.onPick ?? onAdd;
  const gallery = useGalleryWidth();
  const category = GALLERY.find((c) => c.id === open);
  const title =
    open === 'mine'
      ? 'My components'
      : open === 'widget'
        ? `${widgetName} components`
        : (category?.label ?? 'Layers');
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
        setHidden(false);
        setOpen(id);
      }}
      className="flex w-full flex-col items-center gap-0.5 rounded-lg px-1 py-1.5 text-[11px] font-semibold leading-tight text-white/75 hover:bg-white/10 hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70 aria-pressed:bg-white aria-pressed:text-brand-blue-dark aria-pressed:shadow-xs"
    >
      <Icon className="h-5 w-5" aria-hidden />
      <span className="text-center">{label}</span>
    </button>
  );
  return (
    <aside className="flex shrink-0 border-r border-slate-200 bg-white">
      <nav
        aria-label="Add pieces"
        className="flex w-[92px] shrink-0 flex-col gap-0.5 overflow-y-auto bg-brand-blue-dark p-1.5 pb-6"
      >
        {railBtn('mine', 'My components', Package)}
        {widgetFrame &&
          railBtn('widget', widgetName, widgetTool?.icon ?? AppWindow)}
        <div className="my-1 border-t border-white/15" aria-hidden />
        {GALLERY.map((c) => railBtn(c.id, c.label, c.icon))}
        <div className="my-1 border-t border-white/15" aria-hidden />
        {railBtn('layers', 'Layers', Layers)}
      </nav>
      <div
        className={`relative flex-col ${hidden ? 'hidden' : 'flex'}`}
        style={{ width: gallery.width }}
      >
        {replacing && (category || open === 'mine' || open === 'widget') ? (
          <ReplaceHeader
            label={replacing.label}
            onCancel={replacing.onCancel}
          />
        ) : (
          <PanelHeader title={title} onHide={() => setHidden(true)} />
        )}
        <div
          className="min-h-0 flex-1 overflow-y-auto pb-6"
          style={{ padding: GALLERY_PAD, paddingBottom: 24 }}
        >
          {open === 'mine' ? (
            <MyComponentsGallery
              components={components}
              canAdd={canAdd || !!replacing}
              width={gallery.width - GALLERY_PAD * 2}
              onAdd={onAddComponent}
              onRemove={onRemoveComponent}
            />
          ) : open === 'widget' && widgetFrame ? (
            <WidgetPartsGallery
              frame={widgetFrame}
              canAdd={canAdd || !!replacing}
              cols={gallery.cols}
              cellW={gallery.cellW}
              width={gallery.width - GALLERY_PAD * 2}
              onAdd={onAddWidgetPart}
            />
          ) : category ? (
            <Gallery
              category={category}
              canAdd={canAdd || !!replacing}
              onAdd={pick}
              cols={gallery.cols}
              cellW={gallery.cellW}
            />
          ) : (
            <LayersTree
              sketch={sketch}
              selection={selection}
              onSelect={onSelect}
            />
          )}
        </div>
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
      </div>
    </aside>
  );
};
