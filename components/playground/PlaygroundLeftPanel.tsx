// Left panel: a category rail and a gallery of real pieces to add (Canva style), plus the layers tree.
import React, { useState } from 'react';
import { ArrowLeft, ChevronRight, Layers } from 'lucide-react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { SegmentedControl } from '@/components/common/SegmentedControl';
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

/** Which arrangement of the panel to show; one ships once Paul picks. */
export type LeftPanelLayout = 'rail' | 'list' | 'sections';

interface Props {
  sketch: Sketch;
  selection: Selection;
  onSelect: (s: Selection) => void;
  onAdd: (spec: NewPiece) => void;
  canAdd: boolean;
  layout?: LeftPanelLayout;
}

type RailId = GalleryCategoryId | 'layers';

const CELL_W = 108;

const Gallery: React.FC<{
  category: GalleryCategory;
  canAdd: boolean;
  onAdd: (spec: NewPiece) => void;
  limit?: number;
}> = ({ category, canAdd, onAdd, limit }) => {
  const tiles = limit ? category.tiles.slice(0, limit) : category.tiles;
  return (
    <div className="flex flex-col gap-3">
      {category.id === 'icons' && (
        <IconSearch
          limit={limit ? 12 : 120}
          onPick={(icon) => onAdd({ kind: 'icon', icon })}
          onDragIcon={(e, icon) => startPieceDrag(e, { kind: 'icon', icon })}
        />
      )}
      <div className="grid grid-cols-2 gap-x-2 gap-y-3">
        {tiles.map((t) => (
          <GalleryTileButton
            key={t.id}
            tile={t}
            disabled={!canAdd}
            onAdd={onAdd}
            cellW={CELL_W}
          />
        ))}
      </div>
    </div>
  );
};

const PanelHeader: React.FC<{
  title: string;
  onBack?: () => void;
}> = ({ title, onBack }) => (
  <div className="flex h-11 shrink-0 items-center gap-1 border-b border-slate-200 px-3">
    {onBack && (
      <button
        // no-tour-anchor: admin-only Playground panel back button
        type="button"
        onClick={onBack}
        aria-label="Back"
        className="-ml-1 inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
      </button>
    )}
    <h2 className="text-sm font-bold text-slate-900">{title}</h2>
  </div>
);

/** Option A: Canva's rail of categories beside one open gallery. */
const RailLayout: React.FC<Props> = (props) => {
  const { sketch, selection, onSelect, onAdd, canAdd } = props;
  const [open, setOpen] = useState<RailId>('buttons');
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
      aria-pressed={open === id}
      onClick={() => setOpen(id)}
      className="flex w-full flex-col items-center gap-0.5 rounded-lg px-1 py-1.5 text-[11px] font-semibold leading-tight text-slate-600 hover:bg-slate-100 hover:text-slate-900 aria-pressed:bg-brand-blue-lighter aria-pressed:text-brand-blue-primary"
    >
      <Icon className="h-5 w-5" aria-hidden />
      <span className="text-center">{label}</span>
    </button>
  );
  return (
    <aside className="flex shrink-0 border-r border-slate-200 bg-white">
      <nav
        aria-label="Add pieces"
        className="flex w-[76px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-slate-200 p-1.5 pb-6"
      >
        {GALLERY.map((c) => railBtn(c.id, c.label, c.icon))}
        <div className="my-1 border-t border-slate-200" aria-hidden />
        {railBtn('layers', 'Layers', Layers)}
      </nav>
      <div className="flex w-[248px] flex-col">
        <PanelHeader title={category?.label ?? 'Layers'} />
        <div className="min-h-0 flex-1 overflow-y-auto p-3 pb-6">
          {category ? (
            <Gallery category={category} canAdd={canAdd} onAdd={onAdd} />
          ) : (
            <LayersTree
              sketch={sketch}
              selection={selection}
              onSelect={onSelect}
            />
          )}
        </div>
      </div>
    </aside>
  );
};

type PanelTab = 'add' | 'layers';

const TabSwitch: React.FC<{
  tab: PanelTab;
  onTab: (t: PanelTab) => void;
}> = ({ tab, onTab }) => (
  <div className="shrink-0 border-b border-slate-200 p-2">
    <SegmentedControl
      fullWidth
      value={tab}
      onChange={(v) => onTab(v)}
      options={[
        { value: 'add', label: 'Add' },
        { value: 'layers', label: 'Layers' },
      ]}
    />
  </div>
);

/** Option B: one list of categories; a category opens its gallery with a back arrow. */
const ListLayout: React.FC<Props> = (props) => {
  const { sketch, selection, onSelect, onAdd, canAdd } = props;
  const [tab, setTab] = useState<PanelTab>('add');
  const [open, setOpen] = useState<GalleryCategoryId | null>(null);
  const category = GALLERY.find((c) => c.id === open);
  return (
    <aside className="flex w-[300px] shrink-0 flex-col border-r border-slate-200 bg-white">
      <TabSwitch tab={tab} onTab={setTab} />
      {tab === 'layers' ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-2 pb-6">
          <LayersTree
            sketch={sketch}
            selection={selection}
            onSelect={onSelect}
          />
        </div>
      ) : category ? (
        <>
          <PanelHeader title={category.label} onBack={() => setOpen(null)} />
          <div className="min-h-0 flex-1 overflow-y-auto p-3 pb-6">
            <Gallery category={category} canAdd={canAdd} onAdd={onAdd} />
          </div>
        </>
      ) : (
        <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto pb-6">
          {GALLERY.map((c) => (
            <li key={c.id}>
              <button
                {...tourFieldAttr(
                  'playground.add-category',
                  'playground',
                  c.id
                )}
                type="button"
                onClick={() => setOpen(c.id)}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <c.icon className="h-4 w-4 text-slate-500" aria-hidden />
                <span className="flex-1">{c.label}</span>
                <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
};

const PEEK = 4;

/** Option C: every category stacked with a few pieces each; See all opens the rest. */
const SectionsLayout: React.FC<Props> = (props) => {
  const { sketch, selection, onSelect, onAdd, canAdd } = props;
  const [tab, setTab] = useState<PanelTab>('add');
  const [open, setOpen] = useState<GalleryCategoryId | null>(null);
  const category = GALLERY.find((c) => c.id === open);
  return (
    <aside className="flex w-[300px] shrink-0 flex-col border-r border-slate-200 bg-white">
      <TabSwitch tab={tab} onTab={setTab} />
      {tab === 'layers' ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-2 pb-6">
          <LayersTree
            sketch={sketch}
            selection={selection}
            onSelect={onSelect}
          />
        </div>
      ) : category ? (
        <>
          <PanelHeader title={category.label} onBack={() => setOpen(null)} />
          <div className="min-h-0 flex-1 overflow-y-auto p-3 pb-6">
            <Gallery category={category} canAdd={canAdd} onAdd={onAdd} />
          </div>
        </>
      ) : (
        <div className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto pb-6">
          {GALLERY.map((c) => (
            <section key={c.id} className="p-3">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">{c.label}</h2>
                {(c.tiles.length > PEEK || c.id === 'icons') && (
                  <button
                    {...tourFieldAttr(
                      'playground.add-category',
                      'playground',
                      c.id
                    )}
                    type="button"
                    onClick={() => setOpen(c.id)}
                    className="text-xs font-semibold text-brand-blue-primary hover:underline"
                  >
                    See all
                  </button>
                )}
              </div>
              <Gallery
                category={c}
                canAdd={canAdd}
                onAdd={onAdd}
                limit={PEEK}
              />
            </section>
          ))}
        </div>
      )}
    </aside>
  );
};

export const PlaygroundLeftPanel: React.FC<Props> = (props) => {
  switch (props.layout ?? 'rail') {
    case 'list':
      return <ListLayout {...props} />;
    case 'sections':
      return <SectionsLayout {...props} />;
    case 'rail':
      return <RailLayout {...props} />;
  }
};
