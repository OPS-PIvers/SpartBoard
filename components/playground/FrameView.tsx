// One Frame on the canvas: its label, Shell outlines, grid and Pieces (D12 to D14).
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { tourAttr } from '@/config/tourAnchors';
import { Star } from 'lucide-react';
import type { SketchFrame, SketchPiece } from '@/types/sketch';
import { childPieces } from '@/utils/sketch';
import { PieceView } from './PieceView';
import { frameRadius } from './frameClip';
import { shellZones } from './shells';
import { gridStep } from './canvasGeometry';
import { WorkingWidgetFrame } from './WorkingWidgetFrame';
import { frameShownSize, widgetWindowSize } from './sketchOps';
import type { PiecePropValue } from '@/config/pieceManifest';
import { tokenColor, tokenHex } from '@/config/playgroundTokens';
import { frameFlagsKey, reportFrameFlags } from './frameFlags';
import { frameWindowPiece } from './frameLayers';

// Each name-row part's last shown width; the row is scaled by 1/zoom inside a canvas scaled by zoom, so these are screen px.
const partWidths = new WeakMap<Element, { key: string; w: number }>();
const LABEL_GAP = 4;

interface Props {
  frame: SketchFrame;
  pieces: SketchPiece[];
  zoom: number;
  selected: boolean;
  /** The selected layers are in this Frame. */
  holdsSelection?: boolean;
  chosen: boolean;
  showGrid: boolean;
  bodyRef: (el: HTMLDivElement | null) => void;
  onFramePointerDown: (
    e: React.PointerEvent,
    frame: SketchFrame,
    part: 'label' | 'body'
  ) => void;
  onPiecePointerDown: (e: React.PointerEvent, piece: SketchPiece) => void;
  onPieceHover: (id: string | null) => void;
  onPieceDoubleClick: (piece: SketchPiece, e: React.MouseEvent) => void;
  onComponentProps: (id: string, props: Record<string, PiecePropValue>) => void;
  /** Sits after the Frame's name and size, e.g. the Packed/Unpacked toggle. */
  labelExtra?: React.ReactNode;
  /** A Packed Shell Frame's live preview, drawn in place of its editable Pieces. */
  packedView?: React.ReactNode;
  /** Bars that float above the name row, e.g. the selected Frame's controls. */
  floatingBar?: React.ReactNode;
  /** Screen px the name row may take before it would reach a neighbour. */
  labelRoom?: number;
  /** Renames the Frame from its name on the canvas; omitted, the name can't be edited there. */
  onRename?: (name: string) => void;
  /** A press inside the Frame's live widget. */
  onPressWidget?: () => void;
}

export const FrameView: React.FC<Props> = ({
  frame,
  pieces,
  zoom,
  selected,
  holdsSelection = false,
  chosen,
  showGrid,
  bodyRef,
  onFramePointerDown,
  onPiecePointerDown,
  onPieceHover,
  onPieceDoubleClick,
  onComponentProps,
  labelExtra,
  packedView,
  floatingBar,
  labelRoom,
  onRename,
  onPressWidget,
}) => {
  const [renaming, setRenaming] = useState(false);
  const floatRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const cancelRename = useRef(false);
  // Label parts that don't fit over the Frame drop out whole, from the end, so none spills onto a neighbour.
  useLayoutEffect(() => {
    const row = labelRef.current;
    if (!row) return;
    const room = renaming ? Infinity : (labelRoom ?? frame.w * zoom);
    // Hidden parts keep the width they last had, so only shown parts are read and nothing changes unless a part flips.
    const parts = Array.from(row.children) as (HTMLElement | SVGElement)[];
    let right = 0;
    let fits = true;
    parts.forEach((el, k) => {
      const key = el.textContent ?? '';
      const cached = partWidths.get(el);
      let w: number;
      if (el.style.display === 'none' && cached?.key === key) w = cached.w;
      else {
        // A part hidden since its text changed is shown once to measure it.
        if (el.style.display) el.style.display = '';
        w = el.getBoundingClientRect().width;
        partWidths.set(el, { key, w });
      }
      right += w + (k ? LABEL_GAP : 0);
      fits = fits && right <= room + 0.5;
      // Out of the row, so a hidden part doesn't make the row taller.
      const display = fits ? '' : 'none';
      if (el.style.display !== display) el.style.display = display;
    });
  });
  // Keeps the floating bars inside the canvas when the Frame sits near its edge.
  useLayoutEffect(() => {
    const el = floatRef.current;
    const view = el?.closest('[data-testid="playground-canvas"]');
    if (!el || !view) return;
    el.style.translate = '';
    const bar = el.getBoundingClientRect();
    const box = view.getBoundingClientRect();
    const over = Math.max(0, bar.right - box.right + 8);
    const shift = Math.min(over, Math.max(0, bar.left - box.left - 8));
    if (shift) el.style.translate = `${-shift}px 0`;
  });
  const zones = useMemo(() => shellZones(frame), [frame]);
  const byParent = useMemo(() => {
    const m = new Map<string, SketchPiece[]>();
    for (const p of pieces) {
      if (!p.parentId) continue;
      const list = m.get(p.parentId) ?? [];
      list.push(p);
      m.set(p.parentId, list);
    }
    for (const list of m.values()) list.sort((a, b) => a.order - b.order);
    return m;
  }, [pieces]);
  const roots = useMemo(
    () => childPieces(pieces, frame.id, null),
    [pieces, frame.id]
  );
  const childrenOf = (id: string) => byParent.get(id) ?? [];
  // The window is the Frame, so it never lights up as a layer of its own.
  const windowId = frameWindowPiece(frame, pieces)?.id;
  const onHover = (id: string | null) =>
    onPieceHover(id === windowId ? null : id);
  const frameBox = { w: frame.w, h: frame.h, radius: frameRadius(frame) };
  const labelScale = 1 / zoom;
  const fill = frame.content.kind === 'shell' && frame.content.shell === 'fill';
  const widget = frame.content.kind === 'widget' ? frame.content : null;
  const win = widget ? widgetWindowSize(frame) : null;
  const shown = frameShownSize(frame);
  // S3: the widget's own Pieces stand in its place; locked ones move only with the Frame.
  const unpack = widget?.unpack;
  const step = gridStep(zoom);
  // A widget Frame is the widget's own window: no page of its own, and its corners.
  const bodyShape = widget
    ? frame.showChrome
      ? 'rounded-2xl'
      : ''
    : `bg-white ${fill ? '' : 'rounded-xl'}`;

  // Layers hanging past the Frame sit over every other Frame; the one being worked on goes on top.
  const hangs = roots.some(
    (p) => p.x < 0 || p.y < 0 || p.x + p.w > frame.w || p.y + p.h > frame.h
  );
  const lift = hangs ? (selected || holdsSelection ? 2 : 1) : undefined;

  return (
    <div
      className="absolute"
      style={{
        left: frame.x,
        top: frame.y,
        width: frame.w,
        height: frame.h,
        zIndex: lift,
      }}
    >
      <div
        className="absolute left-0 flex items-center gap-1 whitespace-nowrap text-slate-600 cursor-grab active:cursor-grabbing select-none"
        style={{
          bottom: '100%',
          transform: `scale(${labelScale})`,
          transformOrigin: 'bottom left',
          paddingBottom: 4,
          // The selected Frame's bar sits over its neighbours.
          zIndex: selected ? 10 : undefined,
        }}
        onPointerDown={(e) => onFramePointerDown(e, frame, 'label')}
        data-frame-label={frame.id}
      >
        <div
          ref={labelRef}
          className="flex items-center gap-1 *:shrink-0"
          style={{
            maxWidth:
              renaming || labelRoom === Infinity
                ? undefined
                : (labelRoom ?? frame.w * zoom),
          }}
        >
          {chosen && (
            <Star
              className="w-3.5 h-3.5 fill-amber-400 text-amber-500"
              aria-label="Chosen"
            />
          )}
          {renaming && onRename ? (
            <input
              {...tourAttr('playground.frame-name')}
              aria-label="Frame name"
              autoFocus
              defaultValue={frame.name}
              onPointerDown={(e) => e.stopPropagation()}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={(e) => {
                const name = e.target.value.trim();
                if (!cancelRename.current && name && name !== frame.name)
                  onRename(name);
                cancelRename.current = false;
                setRenaming(false);
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') {
                  cancelRename.current = true;
                  e.currentTarget.blur();
                }
              }}
              className="h-6 w-48 rounded-md border border-brand-blue-primary bg-white px-1.5 text-xs font-semibold text-slate-900 focus:outline-hidden"
            />
          ) : (
            <span
              className={`text-xs font-semibold ${selected ? 'text-brand-blue-primary' : ''}`}
              title={onRename ? 'Double-click to rename' : undefined}
              onDoubleClick={onRename ? () => setRenaming(true) : undefined}
            >
              {frame.name}
            </span>
          )}
          <span className="text-xs tabular-nums text-slate-400">
            {`${shown.w} × ${shown.h}`}
          </span>
          {labelExtra}
        </div>
        {floatingBar && (
          <div
            ref={floatRef}
            className="absolute bottom-full left-0 mb-1 flex w-max cursor-default flex-col items-start gap-1"
            data-sketch-picture="exclude"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {floatingBar}
          </div>
        )}
      </div>
      <div
        ref={bodyRef}
        data-frame-body={frame.id}
        onPointerDown={(e) => onFramePointerDown(e, frame, 'body')}
        style={
          !widget && frame.fill
            ? { backgroundColor: tokenColor(frame.fill) }
            : undefined
        }
        // Pieces may hang past the Frame, as a popover does; only the widget page and guides are clipped to it.
        className={`absolute inset-0 [container-type:size] ${bodyShape} ${
          selected ? 'ring-2 ring-brand-blue-primary' : 'ring-1 ring-slate-300'
        }`}
      >
        {widget && win && !unpack && (
          <div className="absolute inset-0 overflow-hidden rounded-[inherit]">
            <WorkingWidgetFrame
              widgetType={widget.widgetType}
              fixture={widget.fixture}
              w={win.w}
              h={win.h}
              showChrome={frame.showChrome}
              showSettings={frame.showSettings}
              showToolbar={widget.toolbar === true}
              view={widget.view}
              clicks={widget.clicks}
              live
              onPressInside={onPressWidget}
              flags={widget.flags}
              onFlagsAsked={(asked) =>
                reportFrameFlags(frameFlagsKey(frame), asked)
              }
              windowColor={tokenHex(frame.fill)}
            />
          </div>
        )}
        {packedView}
        {!packedView &&
          zones.map((z) => (
            <div
              key={z.label}
              aria-hidden
              data-copy-image="exclude"
              className="absolute pointer-events-none rounded-md border border-dashed border-slate-300"
              style={{
                left: z.rect.x,
                top: z.rect.y,
                width: z.rect.w,
                height: z.rect.h,
              }}
            >
              {roots.length === 0 && (
                <span
                  className="absolute left-1 top-0.5 text-slate-400 select-none"
                  style={{ fontSize: 11 / Math.max(zoom, 0.6) }}
                >
                  {z.label}
                </span>
              )}
            </div>
          ))}
        {packedView ? null : unpack?.state === 'locked' ? (
          <div
            className="absolute inset-0 pointer-events-none"
            data-frame-locked={frame.id}
          >
            {roots.map((p) => (
              <PieceView
                key={p.id}
                piece={p}
                childrenOf={childrenOf}
                inFlow={false}
                frameBox={frameBox}
                onPointerDown={() => undefined}
                onHover={() => undefined}
                onDoubleClick={() => undefined}
              />
            ))}
          </div>
        ) : (
          roots.map((p) => (
            <PieceView
              key={p.id}
              piece={p}
              childrenOf={childrenOf}
              inFlow={false}
              frameBox={frameBox}
              onPointerDown={onPiecePointerDown}
              onHover={onHover}
              onDoubleClick={onPieceDoubleClick}
              onComponentProps={onComponentProps}
            />
          ))
        )}
        {showGrid && !packedView && (
          // Above the Pieces, so it shows on a widget too; it is also the snap step.
          <svg
            aria-hidden
            data-sketch-picture="exclude"
            data-testid="playground-grid"
            className="absolute inset-0 pointer-events-none"
            width={frame.w}
            height={frame.h}
          >
            <defs>
              <pattern
                id={`grid-${frame.id}`}
                width={step}
                height={step}
                patternUnits="userSpaceOnUse"
              >
                <path
                  d={`M ${step} 0 L 0 0 0 ${step}`}
                  fill="none"
                  stroke="rgb(100 116 139 / 0.35)"
                  strokeWidth={1 / zoom}
                />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill={`url(#grid-${frame.id})`} />
          </svg>
        )}
      </div>
    </div>
  );
};
