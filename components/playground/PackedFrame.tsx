// A Packed Shell Frame: its Pieces run as a live preview, and linked Pieces open other Frames as views, menus or dialogs.
import React, { useMemo, useState } from 'react';
import { ChevronRight, RotateCcw } from 'lucide-react';
import type { SketchFrame, SketchPiece, SketchPoint } from '@/types/sketch';
import { followLink, menuPosition, type PackedNav } from './prototypeLinks';
import type { PiecePropValue } from '@/config/pieceManifest';
import { tokenColor } from '@/config/playgroundTokens';
import { childPieces } from '@/utils/sketch';
import { PieceView } from './PieceView';
import { frameRadius } from './frameClip';

interface Props {
  frame: SketchFrame;
  frames: readonly SketchFrame[];
  piecesByFrame: ReadonlyMap<string, SketchPiece[]>;
  zoom: number;
  nav: PackedNav;
  onNav: (nav: PackedNav) => void;
  /** A press anywhere in the preview selects the Frame. */
  onSelect: () => void;
  /** Space is held, so a drag pans the canvas. */
  panning: boolean;
  /** A click on the Frame's own view that no link took, at the widget page point it stands for. */
  onUnlinkedClick?: (at: SketchPoint) => void;
  /** Pieces the live widget shows where Edit put them, so a click there goes where it was pressed. */
  movedIds?: ReadonlySet<string>;
}

export const PackedFrame: React.FC<Props> = ({
  frame,
  frames,
  piecesByFrame,
  zoom,
  nav,
  onNav,
  onSelect,
  panning,
  onUnlinkedClick,
  movedIds,
}) => {
  // Toggles and fields change here only, so trying the preview never edits the design.
  const [localProps, setLocalProps] = useState<
    Record<string, Record<string, PiecePropValue>>
  >({});
  const byId = useMemo(() => {
    const m = new Map<string, SketchPiece>();
    for (const list of piecesByFrame.values())
      for (const p of list) m.set(p.id, p);
    return m;
  }, [piecesByFrame]);
  const frameById = (id: string) => frames.find((f) => f.id === id);
  const page = frameById(nav.page) ?? frame;
  const overlayFrame = nav.overlay ? frameById(nav.overlay.frameId) : undefined;

  const withLocal = (p: SketchPiece): SketchPiece =>
    p.kind === 'component' && localProps[p.id]
      ? { ...p, props: localProps[p.id] }
      : p;

  // Pan and middle-button drags still reach the canvas.
  const stopUnlessPan = (e: React.PointerEvent) => {
    if (e.button === 0 && !panning) e.stopPropagation();
  };

  // Covered by another view, the Frame's own Pieces stay inside it.
  const renderPieces = (f: SketchFrame, clipAll = false) => {
    // A menu or dialog keeps its own box; a page shows in this Frame's.
    const box = f.id === overlayFrame?.id ? f : frame;
    const list = (piecesByFrame.get(f.id) ?? []).map(withLocal);
    const childrenOf = (id: string) =>
      list.filter((p) => p.parentId === id).sort((a, b) => a.order - b.order);
    return childPieces(list, f.id, null).map((p) => (
      <PieceView
        key={p.id}
        piece={p}
        childrenOf={childrenOf}
        inFlow={false}
        frameBox={{
          w: box.w,
          h: box.h,
          radius: frameRadius(box),
          all: clipAll,
        }}
        onPointerDown={stopUnlessPan}
        onHover={() => undefined}
        onDoubleClick={() => undefined}
        onComponentProps={(id, props) =>
          setLocalProps((m) => ({ ...m, [id]: props }))
        }
        preview
      />
    ));
  };

  // Frames unpacked before clicks were recorded fall back to the point clicked.
  const recordsClicks = useMemo(
    () => (piecesByFrame.get(frame.id) ?? []).some((p) => p.origin?.at),
    [piecesByFrame, frame.id]
  );

  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const root = e.currentTarget;
    let el = e.target instanceof Element ? e.target : null;
    let at: SketchPoint | undefined;
    let own = false;
    let moved = false;
    while (el && el !== root) {
      const id =
        el instanceof HTMLElement ? el.dataset.previewPieceId : undefined;
      const piece = id ? byId.get(id) : undefined;
      if (piece?.frameId === frame.id) own = true;
      if (piece && movedIds?.has(piece.id)) moved = true;
      at ??= piece?.frameId === frame.id ? piece.origin?.at : undefined;
      const link = piece?.link;
      if (link && frameById(link.frameId)) {
        const r = el.getBoundingClientRect();
        const b = root.getBoundingClientRect();
        onNav(
          followLink(nav, link, {
            x: (r.left - b.left) / zoom,
            y: (r.top - b.top) / zoom,
            w: r.width / zoom,
            h: r.height / zoom,
          })
        );
        return;
      }
      el = el.parentElement;
    }
    if (!onUnlinkedClick || !own || page.id !== frame.id || nav.overlay) return;
    if (moved || (!at && !recordsClicks)) {
      const b = root.getBoundingClientRect();
      at = { x: (e.clientX - b.left) / zoom, y: (e.clientY - b.top) / zoom };
    }
    if (at) onUnlinkedClick(at);
  };

  const clickWidget = !!onUnlinkedClick;
  const linkedIds = useMemo(
    () =>
      [...byId.values()]
        .filter(
          (p) =>
            !!p.link ||
            (clickWidget && p.frameId === frame.id && !!p.origin?.at)
        )
        .map((p) => p.id),
    [byId, clickWidget, frame.id]
  );
  const scope = `packed-${frame.id}`;
  const cursorCss = linkedIds.length
    ? `${linkedIds.map((id) => `[data-packed="${CSS.escape(scope)}"] [data-preview-piece-id="${CSS.escape(id)}"]`).join(',')}{cursor:pointer}`
    : '';

  const overlay = nav.overlay;
  const overlayBox =
    overlay && overlayFrame
      ? overlay.open === 'menu'
        ? menuPosition(overlay.anchor, overlayFrame, frame)
        : {
            x: Math.max(0, (frame.w - overlayFrame.w) / 2),
            y: Math.max(0, (frame.h - overlayFrame.h) / 2),
          }
      : null;
  const close = () => onNav({ page: nav.page, overlay: null });

  return (
    <div
      className="absolute inset-0 rounded-[inherit]"
      data-packed={scope}
      data-testid="playground-packed"
      onPointerDown={(e) => {
        if (e.button !== 0 || panning) return;
        e.stopPropagation();
        onSelect();
      }}
      onClick={onClick}
    >
      {cursorCss && <style>{cursorCss}</style>}
      {renderPieces(frame, page.id !== frame.id)}
      {page.id !== frame.id && (
        // The saved picture keeps the Frame's own view under this one.
        <div
          className="absolute inset-0 rounded-[inherit]"
          data-sketch-picture="exclude"
        >
          <div
            aria-hidden
            className="absolute inset-0 rounded-[inherit] bg-white"
            style={
              page.fill ? { backgroundColor: tokenColor(page.fill) } : undefined
            }
          />
          {renderPieces(page)}
        </div>
      )}
      {overlay && overlayFrame && overlayBox && (
        <div className="absolute inset-0" data-sketch-picture="exclude">
          <div
            aria-hidden
            data-testid="playground-packed-backdrop"
            className={`absolute inset-0 ${overlay.open === 'dialog' ? 'bg-slate-900/40' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              close();
            }}
          />
          <div
            role={overlay.open === 'dialog' ? 'dialog' : 'menu'}
            aria-label={overlayFrame.name}
            className={`absolute overflow-hidden bg-white ${
              overlay.open === 'dialog'
                ? 'rounded-2xl shadow-2xl'
                : 'rounded-lg shadow-lg ring-1 ring-slate-200'
            }`}
            style={{
              left: overlayBox.x,
              top: overlayBox.y,
              width: overlayFrame.w,
              height: overlayFrame.h,
              ...(overlayFrame.fill
                ? { backgroundColor: tokenColor(overlayFrame.fill) }
                : {}),
            }}
          >
            {renderPieces(overlayFrame)}
          </div>
        </div>
      )}
    </div>
  );
};

/** Beside a Packed Frame's name: the view it is showing, and a way back to its own view. */
export const PackedCrumb: React.FC<{
  frame: SketchFrame;
  frames: readonly SketchFrame[];
  nav: PackedNav | undefined;
  onRestart: () => void;
}> = ({ frame, frames, nav, onRestart }) => {
  if (!nav) return null;
  const shown = nav.overlay?.frameId ?? nav.page;
  const name = nav.live
    ? 'Live widget'
    : frames.find((f) => f.id === shown)?.name;
  if (!name || (shown === frame.id && !nav.live)) return null;
  return (
    <span className="flex items-center gap-1 text-xs text-slate-600">
      <ChevronRight className="h-3 w-3" aria-hidden />
      <span className="font-semibold">{name}</span>
      {/* no-tour-anchor: a canvas label control that only shows mid-preview */}
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={onRestart}
        title={`Back to ${frame.name}`}
        aria-label={`Back to ${frame.name}`}
        className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-600 hover:bg-slate-200 hover:text-slate-900"
      >
        <RotateCcw className="h-3.5 w-3.5" aria-hidden />
      </button>
    </span>
  );
};
