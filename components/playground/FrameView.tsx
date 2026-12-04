// One Frame on the canvas: its label, Shell outlines, grid and Pieces (D12 to D14).
import React, { useMemo } from 'react';
import { Star } from 'lucide-react';
import type { SketchFrame, SketchPiece } from '@/types/sketch';
import { childPieces } from '@/utils/sketch';
import { PieceView } from './PieceView';
import { shellZones } from './shells';
import { gridStep } from './canvasGeometry';
import { WorkingWidgetFrame } from './WorkingWidgetFrame';
import { WORKING_WIDGET_BACKGROUND } from './workingWidget/frameParams';
import { widgetWindowSize } from './sketchOps';
import type { PiecePropValue } from '@/config/pieceManifest';
import { tokenColor, tokenHex } from '@/config/playgroundTokens';

interface Props {
  frame: SketchFrame;
  pieces: SketchPiece[];
  zoom: number;
  selected: boolean;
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
  onPieceDoubleClick: (piece: SketchPiece) => void;
  onComponentProps: (id: string, props: Record<string, PiecePropValue>) => void;
  /** Sits after the Frame's name and size, e.g. the Packed/Unpacked toggle. */
  labelExtra?: React.ReactNode;
  /** A Packed Shell Frame's live preview, drawn in place of its editable Pieces. */
  packedView?: React.ReactNode;
}

export const FrameView: React.FC<Props> = ({
  frame,
  pieces,
  zoom,
  selected,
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
}) => {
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
  const labelScale = 1 / zoom;
  const fill = frame.content.kind === 'shell' && frame.content.shell === 'fill';
  const widget = frame.content.kind === 'widget' ? frame.content : null;
  const win = widget ? widgetWindowSize(frame) : null;
  // S3: the widget's own Pieces stand in its place; locked ones move only with the Frame.
  const unpack = widget?.unpack;
  const step = gridStep(zoom);

  return (
    <div
      className="absolute"
      style={{ left: frame.x, top: frame.y, width: frame.w, height: frame.h }}
    >
      <div
        className="absolute left-0 flex items-center gap-1 whitespace-nowrap text-slate-600 cursor-grab active:cursor-grabbing select-none"
        style={{
          bottom: '100%',
          transform: `scale(${labelScale})`,
          transformOrigin: 'bottom left',
          paddingBottom: 4,
        }}
        onPointerDown={(e) => onFramePointerDown(e, frame, 'label')}
        data-frame-label={frame.id}
      >
        {chosen && (
          <Star
            className="w-3.5 h-3.5 fill-amber-400 text-amber-500"
            aria-label="Chosen"
          />
        )}
        <span
          className={`text-xs font-semibold ${selected ? 'text-brand-blue-primary' : ''}`}
        >
          {frame.name}
        </span>
        <span className="text-xs tabular-nums text-slate-400">
          {frame.w} × {frame.h}
        </span>
        {labelExtra}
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
        className={`absolute inset-0 overflow-hidden bg-white [container-type:size] ${fill ? '' : 'rounded-xl'} ${
          selected ? 'ring-2 ring-brand-blue-primary' : 'ring-1 ring-slate-300'
        }`}
      >
        {unpack && (
          // The working widget's page background, so the window reads as it does live.
          <div
            aria-hidden
            className={`absolute inset-0 pointer-events-none ${frame.showChrome ? WORKING_WIDGET_BACKGROUND : 'bg-slate-50'}`}
          />
        )}
        {widget && win && !unpack && (
          <WorkingWidgetFrame
            widgetType={widget.widgetType}
            fixture={widget.fixture}
            w={win.w}
            h={win.h}
            showChrome={frame.showChrome}
            showSettings={frame.showSettings}
            showToolbar={widget.toolbar === true}
            view={widget.view}
            windowColor={tokenHex(frame.fill)}
            className="bg-slate-50"
          />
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
              onPointerDown={onPiecePointerDown}
              onHover={onPieceHover}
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
