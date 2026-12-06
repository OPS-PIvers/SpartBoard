// Phone layout: no side rail; a bottom bar opens Add and Layers sheets, and a selection's settings take its place.
import React, { useState } from 'react';
import { Layers, Plus, X } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { useWindowSize } from '@/hooks/useWindowSize';
import type { Sketch } from '@/types/sketch';
import type { NewPiece } from './sketchOps';
import type { Selection } from './PlaygroundEditor';
import { CanvasAids, type CanvasAidsProps } from './PlaygroundToolbar';
import { Gallery } from './PlaygroundLeftPanel';
import { LayersTree } from './LayersTree';
import { galleryColumns } from './galleryWidth';
import { GALLERY, type GalleryCategoryId } from './pieceGallery';

interface Props {
  sketch: Sketch;
  selection: Selection;
  onSelect: (s: Selection) => void;
  onAdd: (spec: NewPiece) => void;
  canAdd: boolean;
  canvasAids: CanvasAidsProps;
  /** The selection's settings, shown in place of the bar. */
  settings: React.ReactNode;
}

type Sheet = 'add' | 'layers' | null;

const barBtn =
  'inline-flex h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary [-webkit-tap-highlight-color:transparent]';

export const PlaygroundPhoneBar: React.FC<Props> = ({
  sketch,
  selection,
  onSelect,
  onAdd,
  canAdd,
  canvasAids,
  settings,
}) => {
  const [sheet, setSheet] = useState<Sheet>(null);
  const [category, setCategory] = useState<GalleryCategoryId>('buttons');
  const { cols, cellW } = galleryColumns(useWindowSize().width);
  const open = GALLERY.find((c) => c.id === category) ?? GALLERY[0];
  const add = (spec: NewPiece) => {
    onAdd(spec);
    setSheet(null);
  };

  return (
    <>
      {sheet && (
        <>
          <div
            aria-hidden
            className="absolute inset-0 z-30 bg-slate-900/20"
            onPointerDown={() => setSheet(null)}
          />
          <section
            aria-label={sheet === 'add' ? 'Add' : 'Layers'}
            className="absolute inset-x-0 bottom-0 z-30 flex h-[65%] flex-col rounded-t-2xl border-t border-slate-200 bg-white shadow-xl"
          >
            <div className="flex h-14 shrink-0 items-center gap-2 border-b border-slate-200 px-3">
              {sheet === 'add' ? (
                <select
                  {...tourAttr('playground.phone-category')}
                  aria-label="Category"
                  value={category}
                  onChange={(e) =>
                    setCategory(e.target.value as GalleryCategoryId)
                  }
                  className="h-11 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
                >
                  {GALLERY.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              ) : (
                <h2 className="min-w-0 flex-1 text-sm font-bold text-slate-900">
                  Layers
                </h2>
              )}
              <button
                {...tourAttr('playground.phone-sheet-close')}
                type="button"
                onClick={() => setSheet(null)}
                aria-label="Close"
                title="Close"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
              >
                <X className="h-5 w-5" aria-hidden />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3 pb-8">
              {sheet === 'add' ? (
                <Gallery
                  category={open}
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
          </section>
        </>
      )}
      <div
        data-testid="playground-phone-bar"
        className="absolute inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2"
      >
        {selection ? (
          <div
            data-testid="playground-format-row"
            className="flex flex-wrap items-center gap-x-1.5 gap-y-1"
          >
            {settings}
            <button
              {...tourAttr('playground.phone-done')}
              type="button"
              onClick={() => onSelect(null)}
              className={`${barBtn} ml-auto text-brand-blue-primary hover:bg-brand-blue-lighter`}
            >
              Done
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <button
              {...tourAttr('playground.phone-add')}
              type="button"
              disabled={!canAdd}
              onClick={() => setSheet('add')}
              className={`${barBtn} bg-brand-blue-primary text-white hover:bg-brand-blue-dark disabled:opacity-40`}
            >
              <Plus className="h-4 w-4" aria-hidden />
              Add
            </button>
            <button
              {...tourAttr('playground.phone-layers')}
              type="button"
              onClick={() => setSheet('layers')}
              className={`${barBtn} text-slate-700 hover:bg-slate-100`}
            >
              <Layers className="h-4 w-4" aria-hidden />
              Layers
            </button>
            <div className="ml-auto flex items-center gap-1">
              <CanvasAids {...canvasAids} />
            </div>
          </div>
        )}
      </div>
    </>
  );
};
