// Phone layout: no side rail; a bottom bar opens Add and Layers sheets, and a selection's settings take its place.
import React, { useState } from 'react';
import {
  Check,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Layers,
  ListChecks,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { useWindowSize } from '@/hooks/useWindowSize';
import type { Sketch } from '@/types/sketch';
import type { NewPiece } from './sketchOps';
import type { SavedComponent } from '@/types/sketch';
import type { ComponentList } from './componentLibrary';
import { MyComponentsGallery } from './MyComponentsGallery';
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
  components: ComponentList;
  onAddComponent: (c: SavedComponent) => void;
  onRemoveComponent: (id: string) => Promise<void>;
  /** Shows My components in the Add drawer each time it changes, e.g. after a save. */
  mineSignal: number;
  canvasAids: CanvasAidsProps;
  /** The selection's settings, shown in the Format sheet. */
  settings: React.ReactNode;
  selectMore: boolean;
  onSelectMore: () => void;
  canPaste: boolean;
  onCopy: () => void;
  onPaste: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

type Sheet = 'add' | 'layers' | 'format' | null;

const SHEET_TITLE = { add: 'Add', layers: 'Layers', format: 'Format' } as const;

/** An icon over a short word, one tap, sized for a finger. */
const ActionBtn: React.FC<{
  anchor: ReturnType<typeof tourAttr>;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  danger?: boolean;
}> = ({ anchor, label, icon: Icon, onClick, pressed, disabled, danger }) => (
  <button
    {...anchor}
    type="button"
    onClick={onClick}
    disabled={disabled}
    aria-pressed={pressed}
    className={`flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 text-[11px] font-semibold leading-tight [-webkit-tap-highlight-color:transparent] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary disabled:opacity-40 aria-pressed:bg-brand-blue-lighter aria-pressed:text-brand-blue-primary ${
      danger ? 'text-red-700' : 'text-slate-700'
    }`}
  >
    <Icon className="h-5 w-5" aria-hidden />
    {label}
  </button>
);

const barBtn =
  'inline-flex h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary [-webkit-tap-highlight-color:transparent]';

export const PlaygroundPhoneBar: React.FC<Props> = ({
  sketch,
  selection,
  onSelect,
  onAdd,
  canAdd,
  components,
  onAddComponent,
  onRemoveComponent,
  mineSignal,
  canvasAids,
  settings,
  selectMore,
  onSelectMore,
  canPaste,
  onCopy,
  onPaste,
  onDuplicate,
  onDelete,
}) => {
  const [sheet, setSheet] = useState<Sheet>(null);
  const [category, setCategory] = useState<GalleryCategoryId | 'mine'>(
    'buttons'
  );
  const [seenSignal, setSeenSignal] = useState(mineSignal);
  if (seenSignal !== mineSignal) {
    setSeenSignal(mineSignal);
    setCategory('mine');
  }
  const width = useWindowSize().width;
  const { cols, cellW } = galleryColumns(width);
  const open = GALLERY.find((c) => c.id === category) ?? GALLERY[0];
  const add = (spec: NewPiece) => {
    onAdd(spec);
    setSheet(null);
  };
  const addComponent = (c: SavedComponent) => {
    onAddComponent(c);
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
            aria-label={SHEET_TITLE[sheet]}
            className={`absolute inset-x-0 bottom-0 z-30 flex ${sheet === 'format' ? 'max-h-[65%]' : 'h-[65%]'} flex-col rounded-t-2xl bg-white shadow-xl`}
          >
            <div className="flex h-14 shrink-0 items-center gap-2 rounded-t-2xl bg-brand-blue-primary px-3 text-white">
              {sheet === 'add' ? (
                <select
                  {...tourAttr('playground.phone-category')}
                  aria-label="Category"
                  value={category}
                  onChange={(e) =>
                    setCategory(e.target.value as GalleryCategoryId | 'mine')
                  }
                  className="h-11 min-w-0 flex-1 rounded-lg border border-white/40 bg-white px-3 text-sm font-semibold text-slate-900"
                >
                  <option value="mine">My components</option>
                  {GALLERY.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              ) : (
                <h2 className="min-w-0 flex-1 text-base font-bold text-white">
                  {SHEET_TITLE[sheet]}
                </h2>
              )}
              <button
                {...tourAttr('playground.phone-sheet-close')}
                type="button"
                onClick={() => setSheet(null)}
                aria-label="Close"
                title="Close"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/15 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white"
              >
                <X className="h-5 w-5" aria-hidden />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3 pb-8">
              {sheet === 'add' && category === 'mine' ? (
                <MyComponentsGallery
                  components={components}
                  canAdd={canAdd}
                  width={width - 24}
                  onAdd={addComponent}
                  onRemove={onRemoveComponent}
                />
              ) : sheet === 'add' ? (
                <Gallery
                  category={open}
                  canAdd={canAdd}
                  onAdd={add}
                  cols={cols}
                  cellW={cellW}
                />
              ) : sheet === 'format' ? (
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2">
                  {settings}
                </div>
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
          <div className="flex items-stretch gap-0.5">
            <ActionBtn
              anchor={tourAttr('playground.phone-format')}
              label="Format"
              icon={SlidersHorizontal}
              onClick={() => setSheet('format')}
            />
            <ActionBtn
              anchor={tourAttr('playground.phone-select-more')}
              label="Select"
              icon={ListChecks}
              pressed={selectMore}
              disabled={selection.kind !== 'pieces'}
              onClick={onSelectMore}
            />
            <ActionBtn
              anchor={tourAttr('playground.phone-duplicate')}
              label="Duplicate"
              icon={CopyPlus}
              disabled={selection.kind === 'instruction'}
              onClick={onDuplicate}
            />
            <ActionBtn
              anchor={tourAttr('playground.phone-copy')}
              label="Copy"
              icon={Copy}
              disabled={selection.kind === 'instruction'}
              onClick={onCopy}
            />
            <ActionBtn
              anchor={tourAttr('playground.phone-paste')}
              label="Paste"
              icon={ClipboardPaste}
              disabled={!canPaste}
              onClick={onPaste}
            />
            <ActionBtn
              anchor={tourAttr('playground.phone-delete')}
              label="Delete"
              icon={Trash2}
              danger
              onClick={onDelete}
            />
            <ActionBtn
              anchor={tourAttr('playground.phone-done')}
              label="Done"
              icon={Check}
              onClick={() => onSelect(null)}
            />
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
            {canPaste && (
              <button
                {...tourAttr('playground.phone-paste-idle')}
                type="button"
                onClick={onPaste}
                aria-label="Paste"
                title="Paste"
                className={`${barBtn} w-11 justify-center px-0 text-slate-700 hover:bg-slate-100`}
              >
                <ClipboardPaste className="h-4 w-4" aria-hidden />
              </button>
            )}
            <div className="ml-auto flex items-center gap-1">
              <CanvasAids {...canvasAids} />
            </div>
          </div>
        )}
      </div>
    </>
  );
};
