// My components: saved groups of layers, each added on click or dragged onto a Frame like any gallery tile.
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { tourFieldAttr } from '@/config/tourAnchors';
import type { SavedComponent, SketchPiece } from '@/types/sketch';
import { childPieces } from '@/utils/sketch';
import { COMPONENT_FRAME_ID } from '@/types/sketch';
import { PieceView } from './PieceView';
import { COMPONENT_DRAG_TYPE, componentRoots } from './savedComponents';
import type { ComponentList } from './componentLibrary';

const noop = (): void => undefined;
const PAD = 16;
const MIN_H = 64;
const MAX_H = 180;

/** The saved layers drawn small, as they look on a Frame. */
export const ComponentPreview: React.FC<{
  component: SavedComponent;
  maxW: number;
  maxH: number;
}> = ({ component, maxW, maxH }) => {
  // Self-sizing pieces can draw past the saved size, so fit what actually renders.
  const innerRef = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState({
    x: 0,
    y: 0,
    w: component.w,
    h: component.h,
  });
  const scale = Math.min(1, maxW / drawn.w, maxH / drawn.h);
  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const o = el.getBoundingClientRect();
    const s = o.width / el.offsetWidth || 1;
    let x0 = 0;
    let y0 = 0;
    let x1 = component.w;
    let y1 = component.h;
    for (const c of el.querySelectorAll('*')) {
      const r = c.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      x0 = Math.min(x0, (r.left - o.left) / s);
      y0 = Math.min(y0, (r.top - o.top) / s);
      x1 = Math.max(x1, (r.right - o.left) / s);
      y1 = Math.max(y1, (r.bottom - o.top) / s);
    }
    const next = {
      x: Math.floor(x0),
      y: Math.floor(y0),
      w: Math.ceil(x1 - x0),
      h: Math.ceil(y1 - y0),
    };
    setDrawn((d) =>
      d.x === next.x && d.y === next.y && d.w === next.w && d.h === next.h
        ? d
        : next
    );
  }, [component]);
  const childrenOf = useMemo(() => {
    const byParent = new Map<string, SketchPiece[]>();
    for (const p of component.pieces)
      if (p.parentId && !byParent.has(p.parentId))
        byParent.set(
          p.parentId,
          childPieces(component.pieces, COMPONENT_FRAME_ID, p.parentId)
        );
    return (id: string) => byParent.get(id) ?? [];
  }, [component.pieces]);
  return (
    <div
      className="pointer-events-none relative shrink-0"
      style={{ width: drawn.w * scale, height: drawn.h * scale }}
      inert
      aria-hidden
    >
      <div
        ref={innerRef}
        className="absolute left-0 top-0 origin-top-left"
        style={{
          width: component.w,
          height: component.h,
          transform: `scale(${scale}) translate(${-drawn.x}px, ${-drawn.y}px)`,
        }}
      >
        {componentRoots(component).map((p) => (
          <PieceView
            key={p.id}
            piece={p}
            childrenOf={childrenOf}
            inFlow={false}
            onPointerDown={noop}
            onHover={noop}
            onDoubleClick={noop}
          />
        ))}
      </div>
    </div>
  );
};

const ComponentTile: React.FC<{
  component: SavedComponent;
  disabled: boolean;
  width: number;
  onAdd: (c: SavedComponent) => void;
  onRemove: (id: string) => Promise<void>;
}> = ({ component, disabled, width, onAdd, onRemove }) => {
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);
  const keepRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (confirming) keepRef.current?.focus();
  }, [confirming]);
  const scale = Math.min(1, (width - PAD) / component.w);
  const h = Math.round(
    Math.min(MAX_H, Math.max(MIN_H, component.h * scale + PAD))
  );
  const add = () => {
    if (!disabled) onAdd(component);
  };
  return (
    <div className="flex flex-col gap-1">
      {/* A div, not a button: the preview holds real buttons, which can't nest in one. */}
      <div
        {...tourFieldAttr(
          'playground.add-component',
          'playground',
          component.id
        )}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || undefined}
        aria-label={component.name}
        title={component.name}
        draggable={!disabled}
        onDragStart={(e) => {
          e.dataTransfer.setData(COMPONENT_DRAG_TYPE, component.id);
          e.dataTransfer.effectAllowed = 'copy';
        }}
        onClick={add}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
            e.preventDefault();
            add();
          }
        }}
        className="group flex cursor-grab items-center justify-center overflow-hidden rounded-lg bg-slate-50 p-2 outline-hidden ring-1 ring-slate-200 transition-colors hover:ring-2 hover:ring-brand-blue-primary focus-visible:ring-2 focus-visible:ring-brand-blue-primary active:cursor-grabbing aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
        style={{ height: h }}
      >
        <ComponentPreview
          component={component}
          maxW={width - PAD}
          maxH={h - PAD}
        />
      </div>
      {confirming ? (
        <div
          role="group"
          aria-label={`Delete ${component.name}`}
          className="flex flex-wrap items-center gap-2 py-0.5"
        >
          <span className="min-w-0 flex-1 text-xs font-semibold text-slate-700">
            Delete this component?
          </span>
          <button
            {...tourFieldAttr(
              'playground.component-delete-confirm',
              'playground',
              component.id
            )}
            type="button"
            onClick={() => {
              setFailed(false);
              void onRemove(component.id).catch(() => {
                setFailed(true);
                setConfirming(false);
              });
            }}
            className="inline-flex h-7 items-center rounded-md bg-red-600 px-2.5 text-xs font-semibold text-white hover:bg-red-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-red-300"
          >
            Delete
          </button>
          <button
            // no-tour-anchor: cancels the delete question beside it
            ref={keepRef}
            type="button"
            onClick={() => setConfirming(false)}
            className="inline-flex h-7 items-center rounded-md px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
          >
            Cancel
          </button>
        </div>
      ) : (
        <div className="flex min-w-0 items-start gap-1">
          <span className="min-w-0 flex-1 pt-1 text-xs font-medium leading-tight text-slate-600 break-normal [overflow-wrap:normal]">
            {component.name}
          </span>
          <button
            {...tourFieldAttr(
              'playground.component-delete',
              'playground',
              component.id
            )}
            type="button"
            aria-label={`Delete ${component.name}`}
            title="Delete component"
            onClick={() => setConfirming(true)}
            className="relative touch-target-expand inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-red-50 hover:text-red-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      )}
      {failed && (
        <p role="alert" className="text-xs text-red-700">
          Couldn&apos;t delete this component. Try again.
        </p>
      )}
    </div>
  );
};

export const MyComponentsGallery: React.FC<{
  components: ComponentList;
  canAdd: boolean;
  /** Width of the panel's content. */
  width: number;
  onAdd: (c: SavedComponent) => void;
  onRemove: (id: string) => Promise<void>;
}> = ({ components, canAdd, width, onAdd, onRemove }) => {
  if (components.state === 'loading')
    return (
      <p role="status" className="py-6 text-center text-sm text-slate-500">
        Loading components
      </p>
    );
  if (components.state === 'error')
    return (
      <p role="alert" className="py-6 text-center text-sm text-red-700">
        Couldn&apos;t load your components.
      </p>
    );
  if (!components.list.length)
    return (
      <div className="flex flex-col items-center gap-1 px-2 py-8 text-center">
        <p className="text-sm font-semibold text-slate-700">
          No components yet
        </p>
        <p className="text-xs text-slate-500">
          Select layers and use Save as component.
        </p>
      </div>
    );
  return (
    <div className="flex flex-col gap-4" data-testid="my-components">
      {components.list.map((c) => (
        <ComponentTile
          key={c.id}
          component={c}
          disabled={!canAdd}
          width={width}
          onAdd={onAdd}
          onRemove={onRemove}
        />
      ))}
    </div>
  );
};
