// The /playground/<id> canvas (UI_PLAYGROUND.md PR 1): pan and zoom, Frames, Pieces, guides, Instructions.
import React, {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  ComponentPiece as ComponentPieceData,
  SavedComponent,
  Sketch,
  SketchFrame,
  SketchInstruction,
  SketchPiece,
  SketchPoint,
} from '@/types/sketch';
import {
  computeGuides,
  EMPTY_GUIDES,
  GUIDE_SNAP_PX,
  snapEdge,
  snapMove,
  type GuideRect,
  type Guides,
  type ResizeEdges,
} from '@/utils/alignmentGuides';
import { GuideMarks } from '@/components/common/AlignmentGuidesOverlay';
import type { SketchEditor } from './useSketchEditor';
import { usePlaygroundHost } from './playgroundHost';
import {
  createSketchPictureSaver,
  type SketchPictureSaver,
} from '@/utils/sketchPicture';
import {
  addInstruction,
  addLinkedFrame,
  addPiece,
  alignPieces,
  buildPiece,
  copyPieces,
  distributePieces,
  duplicateFrame,
  openConnectedView,
  duplicatePieces,
  keyboardPasteInto,
  movePiecesToFrame,
  pastePieces,
  type PieceClipboard,
  isPackedShell,
  holdsPieces,
  layerPieces,
  replacePiece,
  type LayerMove,
  moveFrames,
  nudgePieces,
  recordFrameSize,
  removeFrames,
  removeInstruction,
  removePointer,
  addPointer,
  setPointer,
  setPieceLink,
  removePieces,
  reparentPiece,
  resizeFrame,
  sketchBounds,
  subtreeIds,
  topmostIds,
  updateFrame,
  updateInstruction,
  updatePiece,
  growToFit,
  type AlignEdge,
  type NewPiece,
  type Rect,
} from './sketchOps';
import { copyElementImage } from '@/utils/copyElementImage';
import { FrameView } from './FrameView';
import { releasedUnheard } from './pointerRelease';
import { isOneLineText, TextEditContext, type TextEdit } from './textEditing';
import { withNewText } from './pieceHelpers';
import { FramePackToggle } from './FramePackToggle';
import { FrameCanvasBar, FrameFormatControls } from './FrameControls';
import { CanvasAids, type CanvasAidsProps } from './PlaygroundToolbar';
import { PackedCrumb, PackedFrame } from './PackedFrame';
import { PackedWidgetFrame } from './PackedWidgetFrame';
import { LinkHandle, LinkLayer } from './LinkLayer';
import type { LinkDrag, PackedNav } from './prototypeLinks';
import type { LinkSource } from './LinkLayer';
import { MAX_NOTE_POINTERS } from '@/utils/sketch';
import { InstructionsLayer, type InstructionPart } from './InstructionsLayer';
import {
  MIN_ARROW_LENGTH,
  adjustArrow,
  insideNote,
  rotateArrow,
  widenArrow,
} from './calloutGeometry';
import { shellZones } from './shells';
import { useSmoothView } from './useSmoothView';
import { labelRoom } from './framePlacement';
import { FormatRow } from './FormatRow';
import {
  clampZoom,
  fitView,
  measureLinkSource,
  measurePiece,
  measurePieceInner,
  gridStep,
  pinchView,
  snapToGrid,
  stepZoom,
  toCanvas,
  unionRect,
  wheelZoomFactor,
  zoomAt,
  zoomFocus,
  type View,
} from './canvasGeometry';
import { PlaygroundToolbar } from './PlaygroundToolbar';
import { PlaygroundLeftPanel, type ReplaceMode } from './PlaygroundLeftPanel';
import { findWidgetPart, widgetPartsKey, type WidgetPart } from './widgetParts';
import {
  GALLERY_DRAG_TYPE,
  galleryCategoryFor,
  parseDroppedPiece,
} from './pieceGallery';
import { PlaygroundContextMenu } from './PlaygroundContextMenu';
import {
  contextGroups,
  type ContextAction,
  type ContextTarget,
} from './contextMenuItems';
import { replaceLabel } from './pieceStyle';
import { PlaygroundPhoneBar } from './PlaygroundPhoneBar';
import { PieceFormatControls } from './PieceControls';
import { componentParts, swapForParts } from './takeApart';
import { useComponentList } from './componentLibrary';
import { logError } from '@/utils/logError';
import {
  COMPONENT_DRAG_TYPE,
  componentFromSelection,
  componentTooLarge,
  placeComponent,
  replaceWithComponent,
} from './savedComponents';
import type { SaveComponentResult } from './SaveComponentButton';
import { Rulers } from './Rulers';
import { clickTarget } from './clickTarget';
import { frameWindowPiece } from './frameLayers';
import { dropGroup, floatGroup, selectedAround } from './groupMove';
import { pieceDropTarget } from './dropTarget';
import { MeasureMarks } from './MeasureMarks';
import { pieceHugs } from '@/config/pieceManifest';
import { framesInBox, marqueePick, rectFromPoints } from './marquee';
import {
  groupBoxAfterDrag,
  isCornerHandle,
  mapRect,
  resizePieceGroup,
  topSelected,
  type GroupItem,
} from './groupResize';
import {
  drawnTextSizes,
  measureTextHeight,
  rewrapTextStyle,
} from './textBoxResize';
import {
  framesSelection,
  selectedFrameIds,
  selectionFrameId,
  type Selection,
} from './selection';
import {
  LONG_PRESS_MS,
  TOUCH_SLOP_PX,
  dragStartPx,
  openContextMenuAt,
  twoFingers,
  useCoarsePointer,
  useNarrowScreen,
  type Point,
} from './touchGestures';

/** S3: an edited widget packed into one picture; its Pieces move only with the Frame. */
const isLockedFrame = (f: SketchFrame): boolean =>
  f.content.kind === 'widget' && f.content.unpack?.state === 'locked';

/** A Packed Shell or an edited widget Frame: its Pieces run as a live preview. */
const isPackedPreview = (f: SketchFrame | undefined): boolean =>
  !!f && (isPackedShell(f) || isLockedFrame(f));

/** Where a button leads: a linked Frame, or the live widget's view a click there opens. */
type ConnectedView =
  | { kind: 'link'; frameId: string }
  | { kind: 'widget'; frameId: string; at: SketchPoint; name: string };

const PreviewFrame: React.FC<React.ComponentProps<typeof PackedFrame>> = (
  props
) =>
  props.frame.content.kind === 'widget' ? (
    <PackedWidgetFrame {...props} />
  ) : (
    <PackedFrame {...props} />
  );

export type { Selection } from './selection';

type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
/** Shell regions a new top-level Piece lands in. */
const CONTENT_ZONES = [
  'Content',
  'Items',
  'Responses',
  'Question',
  'Students',
  'Results',
];

type Gesture =
  | { type: 'pan'; sx: number; sy: number; view0: View; touch?: boolean }
  | { type: 'pinch'; view0: View; mid0: Point; spread0: number }
  | {
      type: 'frame-move';
      sx: number;
      sy: number;
      frame0: SketchFrame;
      /** Every Frame moving with it, where each started. */
      group: SketchFrame[];
      started: boolean;
    }
  | {
      type: 'frame-resize';
      sx: number;
      sy: number;
      frame0: SketchFrame;
      handle: Handle;
    }
  | {
      type: 'piece-move';
      sx: number;
      sy: number;
      frameId: string;
      ids: string[];
      abs0: Map<string, Rect>;
      local0: Map<string, { x: number; y: number }>;
      others: GuideRect[];
      drops: { id: string; rect: Rect; row: boolean | null }[];
      started: boolean;
      floated: boolean;
      last: Rect | null;
      /** The layer a click without a drag selects when the press landed inside the selection. */
      clickPick: string | null;
      /** Each top layer's parent and slot among the layers left behind, as the drag began. */
      parent0: Map<
        string,
        { parentId: string | null; order: number; slot: number }
      >;
      /** Group layers lifted out of a row or column for the drag. */
      lifted: string[];
      /** How far the group has moved, in Frame units. */
      delta: { x: number; y: number };
    }
  | {
      type: 'group-resize';
      sx: number;
      sy: number;
      handle: Handle;
      /** The box around the whole selection as the drag began. */
      box0: Rect;
      target:
        | {
            kind: 'pieces';
            base: SketchPiece[];
            items: GroupItem[];
            fontPx: Map<string, number>;
            linePx: Map<string, number>;
          }
        | { kind: 'frames'; frames0: SketchFrame[] };
    }
  | {
      type: 'piece-resize';
      sx: number;
      sy: number;
      frameId: string;
      id: string;
      handle: Handle;
      abs0: Rect;
      parentAbs: { x: number; y: number };
      others: GuideRect[];
      /** A text Piece resizes like a slide text box: sides re-wrap, corners scale. */
      text: {
        el: HTMLElement | null;
        base: SketchPiece[];
        fontPx: Map<string, number>;
        linePx: Map<string, number>;
      } | null;
    }
  | {
      type: 'marquee';
      sx: number;
      sy: number;
      /** Start corner in canvas units, so a pan mid-drag keeps it in place. */
      start: { x: number; y: number };
      /** The Frame whose empty area the drag started on; null on bare canvas. */
      frameId: string | null;
      /** Pieces already selected when Shift was held. */
      base: { frameId: string; ids: string[] } | null;
      /** Frames already selected when Shift was held. */
      baseFrames: string[];
      started: boolean;
      rects: Map<string, Map<string, Rect>> | null;
    }
  | {
      type: 'link';
      sx: number;
      sy: number;
      /** Where the drag started, in canvas units. */
      start: { x: number; y: number };
      pieceId: string;
      frameId: string;
      started: boolean;
    }
  | {
      type: 'ins';
      sx: number;
      sy: number;
      ins0: SketchInstruction;
      part: InstructionPart;
      /** The callout arrow being dragged, once a new one exists. */
      index: number;
      started: boolean;
    };

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (el.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

const handlePos = (h: Handle, r: Rect) => ({
  x: h.includes('w') ? r.x : h.includes('e') ? r.x + r.w : r.x + r.w / 2,
  y: h.includes('n') ? r.y : h.includes('s') ? r.y + r.h : r.y + r.h / 2,
});

const HANDLE_CURSOR: Record<Handle, string> = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
};

/** Applies a handle drag of (dx, dy) to a rect, keeping a minimum size. */
const resizeRect = (
  r: Rect,
  h: Handle,
  dx: number,
  dy: number,
  min = 4
): Rect => {
  let { x, y, w, h: hh } = r;
  if (h.includes('e')) w = Math.max(min, r.w + dx);
  if (h.includes('s')) hh = Math.max(min, r.h + dy);
  if (h.includes('w')) {
    w = Math.max(min, r.w - dx);
    x = r.x + r.w - w;
  }
  if (h.includes('n')) {
    hh = Math.max(min, r.h - dy);
    y = r.y + r.h - hh;
  }
  return { x, y, w, h: hh };
};

const resizeEdges = (h: Handle): ResizeEdges => ({
  x: h.includes('w') ? 'start' : h.includes('e') ? 'end' : null,
  y: h.includes('n') ? 'start' : h.includes('s') ? 'end' : null,
});

const Handles: React.FC<{
  rect: Rect;
  zoom: number;
  onHandle: (e: React.PointerEvent, h: Handle) => void;
  /** Fingers get a bigger square and a 32px hit area around it. */
  coarse: boolean;
}> = ({ rect, zoom, onHandle, coarse }) => {
  const size = (coarse ? 12 : 8) / zoom;
  // The hit area never swallows a small Piece, so a finger can still grab its middle.
  const side = Math.min(rect.w, rect.h) * zoom;
  const hit = coarse ? Math.max(12, Math.min(32, side / 3)) / zoom : size;
  return (
    <>
      {HANDLES.map((h) => {
        const p = handlePos(h, rect);
        return (
          <div
            key={h}
            aria-hidden
            data-sketch-picture="exclude"
            onPointerDown={(e) => onHandle(e, h)}
            className="absolute flex items-center justify-center"
            style={{
              left: p.x - hit / 2,
              top: p.y - hit / 2,
              width: hit,
              height: hit,
              cursor: HANDLE_CURSOR[h],
            }}
          >
            <div
              className="shrink-0 bg-white border border-brand-blue-primary rounded-[2px]"
              style={{ width: size, height: size, borderWidth: 1 / zoom }}
            />
          </div>
        );
      })}
    </>
  );
};

interface Props {
  editor: SketchEditor;
  sketch: Sketch;
}

export const PlaygroundEditor: React.FC<Props> = ({ editor, sketch }) => {
  const { commit, preview, beginGesture, endGesture } = editor;
  const viewportRef = useRef<HTMLDivElement>(null);
  const pictureSaver = useRef<SketchPictureSaver | null>(null);
  const lastSave = useRef(editor.save);
  const { savesPicture, components: componentLib } = usePlaygroundHost();
  const savedComponents = useComponentList(componentLib);
  const [mineSignal, setMineSignal] = useState(0);
  useEffect(() => {
    if (!savesPicture) return;
    const saver = createSketchPictureSaver(
      sketch.id,
      () => viewportRef.current
    );
    pictureSaver.current = saver;
    const onHide = () => {
      if (document.visibilityState === 'hidden') void saver.flush();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      saver.cancel();
      pictureSaver.current = null;
    };
  }, [sketch.id, savesPicture]);
  useEffect(() => {
    // A new picture follows each finished save, not the first load.
    if (lastSave.current === 'saving' && editor.save === 'saved')
      pictureSaver.current?.schedule();
    lastSave.current = editor.save;
  }, [editor.save]);
  const frameBodies = useRef(new Map<string, HTMLDivElement>());
  const gesture = useRef<Gesture | null>(null);
  /** Fingers on the canvas, in viewport coordinates. */
  const touches = useRef(new Map<number, Point>());
  /** The pointer that started the current drag; other fingers and pointers don't move it. */
  const activePointer = useRef<number | null>(null);
  const longPress = useRef<{
    timer: number;
    start: Point;
    target: Element;
    fired: boolean;
  } | null>(null);
  /** What was selected before the first finger landed, so a pinch that starts on a Piece leaves the selection alone. */
  const selBeforeTouch = useRef<Selection>(null);
  // Ctrl+C holds layers or a Frame here; each Ctrl+V pastes one step further down and right.
  const clipboard = useRef<
    | { kind: 'pieces'; clip: PieceClipboard; pastes: number }
    | { kind: 'frames'; ids: string[] }
    | null
  >(null);
  const [view, setView] = useState<View>({ x: 80, y: 80, zoom: 1 });
  const coarse = useCoarsePointer();
  const narrow = useNarrowScreen();
  const [selection, setSelection] = useState<Selection>(null);
  /** Phone: taps add to or remove from the selection, like Shift-click. */
  const [addMode, setAddMode] = useState(false);
  const [canPaste, setCanPaste] = useState(false);
  const [guides, setGuides] = useState<{
    /** Null when the guides are in canvas coordinates, between Frames. */
    frameId: string | null;
    guides: Guides;
  } | null>(null);
  const [showGrid, setShowGrid] = useState(false);
  // Rulers eat a phone's canvas, so they start off there.
  const [showRulers, setShowRulers] = useState(
    () => !window.matchMedia?.('(max-width: 639px)').matches
  );
  const [showLinks, setShowLinks] = useState(true);
  const [snapOn, setSnapOn] = useState(true);
  const [spaceDown, setSpaceDown] = useState(false);
  const [altDown, setAltDown] = useState(false);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [panning, setPanning] = useState(false);
  const [selRects, setSelRects] = useState<Map<string, Rect>>(new Map());
  const [viewportSize, setViewportSize] = useState({ w: 0, h: 0 });
  /** The text Piece whose words are being typed on the canvas; dropped once another layer is selected. */
  const [textEditing, setTextEditing] = useState<{
    id: string;
    at?: { x: number; y: number };
  } | null>(null);
  const soleId =
    selection?.kind === 'pieces' && selection.ids.length === 1
      ? selection.ids[0]
      : null;
  if (textEditing && textEditing.id !== soleId) setTextEditing(null);
  /** The note or arrow whose text is being typed on the canvas. */
  const [editingId, setEditingId] = useState<string | null>(null);
  const [marquee, setMarquee] = useState<Rect | null>(null);
  /** What each Packed Shell Frame is showing. */
  const [packedNav, setPackedNav] = useState<Record<string, PackedNav>>({});
  const [linkDrag, setLinkDrag] = useState<LinkDrag | null>(null);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    target: ContextTarget;
    canPaste: boolean;
    /** Paste lands where the menu was opened, in this Frame. */
    into?: { frameId: string; at: { x: number; y: number } };
    /** The view the right-clicked button opens. */
    connected?: ConnectedView;
  } | null>(null);
  /** The Piece the left gallery is replacing; `n` reopens its gallery each time Replace starts. */
  const [replacing, setReplacing] = useState<{ id: string; n: number } | null>(
    null
  );
  /** The Piece a gallery tile dragged over the canvas would replace. */
  const [dropReplace, setDropReplace] = useState<{
    frameId: string;
    id: string;
    rect: Rect;
  } | null>(null);
  // An unpacked Frame starts from its own view the next time it is packed.
  const staleNav = Object.keys(packedNav).filter(
    (id) => !isPackedPreview(sketch.frames.find((f) => f.id === id))
  );
  if (staleNav.length) {
    setPackedNav((m) => {
      const next = { ...m };
      for (const id of staleNav) delete next[id];
      return next;
    });
  }

  const piecesByFrame = useMemo(() => {
    const m = new Map<string, SketchPiece[]>();
    for (const p of sketch.pieces) {
      const list = m.get(p.frameId) ?? [];
      list.push(p);
      m.set(p.frameId, list);
    }
    return m;
  }, [sketch.pieces]);

  // Drop a selection that an undo or another admin's edit removed.
  const liveSelection: Selection = useMemo(() => {
    if (!selection) return null;
    if (selection.kind === 'frame')
      return sketch.frames.some((f) => f.id === selection.id)
        ? selection
        : null;
    if (selection.kind === 'frames') {
      const ids = selection.ids.filter((id) =>
        sketch.frames.some((f) => f.id === id)
      );
      return ids.length === selection.ids.length
        ? selection
        : framesSelection(ids);
    }
    if (selection.kind === 'instruction')
      return sketch.instructions.some((i) => i.id === selection.id)
        ? selection
        : null;
    // Locked widget Pieces move only with their Frame.
    const owner = sketch.frames.find((f) => f.id === selection.frameId);
    if (owner && (isLockedFrame(owner) || isPackedShell(owner)))
      return { kind: 'frame', id: owner.id };
    const ids = selection.ids.filter((id) =>
      sketch.pieces.some((p) => p.id === id)
    );
    return ids.length ? { ...selection, ids } : null;
  }, [selection, sketch]);

  const zoom = view.zoom;
  const { glideTo, panBy, stop: stopGlide } = useSmoothView(view, setView);

  // Viewport size, for Fit and the rulers.
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() =>
      setViewportSize({ w: el.clientWidth, h: el.clientHeight })
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Buttons and other self-sizing pieces keep their box on the rendered component, Packed Frames included.
  useLayoutEffect(() => {
    const root = viewportRef.current;
    if (!root) return;
    const fit = new Map<string, { w: number; h: number }>();
    root.querySelectorAll<HTMLElement>('[data-hug]').forEach((el) => {
      const owner = el.closest('[data-piece-id], [data-preview-piece-id]');
      const id =
        owner?.getAttribute('data-piece-id') ??
        owner?.getAttribute('data-preview-piece-id');
      const p = id ? sketch.pieces.find((q) => q.id === id) : undefined;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (p && w > 0 && h > 0 && (p.w !== w || p.h !== h))
        fit.set(p.id, { w, h });
    });
    if (!fit.size) return;
    preview((s) => ({
      ...s,
      pieces: s.pieces.map((p) => {
        const f = fit.get(p.id);
        return f ? { ...p, ...f } : p;
      }),
    }));
  }, [sketch, preview]);

  // Selected Pieces' rects come from the page, so rows and columns are exact.
  useLayoutEffect(() => {
    if (liveSelection?.kind !== 'pieces') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- rects are read from the laid-out page
      setSelRects((m) => (m.size ? new Map() : m));
      return;
    }
    const body = frameBodies.current.get(liveSelection.frameId) ?? null;
    const next = new Map<string, Rect>();
    for (const id of liveSelection.ids) {
      const r = measurePiece(body, id, zoom);
      if (r) next.set(id, r);
    }
    for (const id of hoverId && altDown ? [hoverId] : []) {
      const r = measurePiece(body, id, zoom);
      if (r) next.set(`hover:${id}`, r);
    }
    setSelRects(next);
  }, [liveSelection, sketch, zoom, hoverId, altDown]);

  // Connectors show for every linked Piece, except in a Packed Frame showing another view; off hides them all.
  const linkIds = useMemo(
    () =>
      showLinks
        ? sketch.pieces
            .filter((p) => p.link && !packedNav[p.frameId])
            .map((p) => p.id)
        : [],
    [showLinks, sketch.pieces, packedNav]
  );
  // Connectors start on the Piece as drawn, so rows, hugging buttons and Packed previews line up.
  const [linkRects, setLinkRects] = useState<{
    key: string;
    map: ReadonlyMap<string, LinkSource>;
  }>(() => ({ key: '', map: new Map() }));
  const linkKey = [...linkIds, linkDrag?.pieceId ?? ''].join(' ');
  useLayoutEffect(() => {
    const map = new Map<string, LinkSource>();
    for (const id of linkKey.split(' ')) {
      const p = id ? sketch.pieces.find((q) => q.id === id) : undefined;
      const f = p && sketch.frames.find((x) => x.id === p.frameId);
      const body = p ? (frameBodies.current.get(p.frameId) ?? null) : null;
      const m = f && measureLinkSource(body, id, zoom);
      if (!f || !m) continue;
      const shift = (r: Rect) => ({ ...r, x: r.x + f.x, y: r.y + f.y });
      map.set(id, { rect: shift(m.rect), obstacles: m.others.map(shift) });
    }
    const key = JSON.stringify([...map], (_, v: unknown) =>
      typeof v === 'number' ? Math.round(v) : v
    );
    // eslint-disable-next-line react-hooks/set-state-in-effect -- rects are read from the laid-out page
    setLinkRects((prev) => (prev.key === key ? prev : { key, map }));
  }, [linkKey, sketch, zoom, packedNav]);

  const fitNow = useCallback(() => {
    const el = viewportRef.current;
    const b = sketchBounds(sketch);
    if (!el || !b) return;
    setView(fitView(b, el.clientWidth, el.clientHeight));
  }, [sketch]);

  const fit = () => {
    const el = viewportRef.current;
    const b = sketchBounds(sketch);
    if (!el || !b) return;
    glideTo(() => fitView(b, el.clientWidth, el.clientHeight));
  };

  // First paint fits the Sketch; the first Frame lands centred (D12).
  const fitted = useRef(false);
  useLayoutEffect(() => {
    if (fitted.current || viewportSize.w === 0) return;
    fitted.current = true;
    fitNow();
  }, [fitNow, viewportSize.w]);

  const viewportPoint = (e: { clientX: number; clientY: number }) => {
    const r = viewportRef.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  };

  // Ctrl/Cmd + wheel zooms at the pointer; a plain wheel pans (D11). Needs a non-passive listener.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (isTyping(e.target) && !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const p = viewportPoint(e);
      if (e.ctrlKey || e.metaKey) {
        const k = wheelZoomFactor(e.deltaY, e.deltaMode);
        // Anchor on the point under the pointer now, so a pan or pointer move mid-glide never drifts.
        glideTo((t, now) => zoomAt(now, t.zoom * k, p.x, p.y));
      } else {
        const dx = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
        const dy = e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY;
        panBy(-dx, -dy);
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [glideTo, panBy]);

  /** Rects in a Frame to snap against: other Pieces, the Frame edges and its Shell regions. */
  const snapTargetsFor = (
    frameId: string,
    exclude: Set<string>
  ): GuideRect[] => {
    const frame = sketch.frames.find((f) => f.id === frameId);
    if (!frame) return [];
    const body = frameBodies.current.get(frameId) ?? null;
    const out: GuideRect[] = [
      { x: 0, y: 0, w: frame.w, h: frame.h },
      ...shellZones(frame).map((z) => z.rect),
    ];
    for (const p of piecesByFrame.get(frameId) ?? []) {
      if (exclude.has(p.id)) continue;
      const r = measurePiece(body, p.id, zoom);
      if (r) out.push(r);
    }
    return out;
  };

  const onPiecePointerDown = (e: React.PointerEvent, hit: SketchPiece) => {
    if (e.button !== 0 || spaceDown) return;
    e.stopPropagation();
    let ids: string[];
    const cur =
      liveSelection?.kind === 'pieces' && liveSelection.frameId === hit.frameId
        ? liveSelection.ids
        : [];
    const deep = e.metaKey || e.ctrlKey;
    const framePieces = piecesByFrame.get(hit.frameId) ?? [];
    const picked = cur.includes(hit.id)
      ? hit
      : clickTarget(framePieces, hit, {
          onEmpty: e.target === e.currentTarget,
          deep,
        });
    // A press inside a selected layer picks up the whole selection; a click without a drag still selects the layer under it.
    const aroundId = deep ? null : selectedAround(framePieces, hit, cur);
    const around = aroundId
      ? framePieces.find((p) => p.id === aroundId)
      : undefined;
    const holdsSelection =
      !!around && !e.shiftKey && !(addMode && cur.length > 0);
    const piece = holdsSelection && around ? around : picked;
    // The window is the Frame itself: a press on it acts on the Frame.
    const pieceFrame = sketch.frames.find((f) => f.id === piece.frameId);
    if (
      !deep &&
      pieceFrame &&
      frameWindowPiece(pieceFrame, framePieces)?.id === piece.id
    ) {
      if (!e.shiftKey) onFramePointerDown(e, pieceFrame, 'body');
      return;
    }
    if (e.shiftKey || (addMode && cur.length > 0)) {
      ids = cur.includes(piece.id)
        ? cur.filter((x) => x !== piece.id)
        : [...cur, piece.id];
      setSelection(
        ids.length ? { kind: 'pieces', frameId: piece.frameId, ids } : null
      );
      if (!ids.includes(piece.id)) return;
    } else {
      ids = cur.includes(piece.id) ? cur : [piece.id];
      setSelection({ kind: 'pieces', frameId: piece.frameId, ids });
    }
    const clickPick =
      holdsSelection && picked.id !== piece.id ? picked.id : null;
    const body = frameBodies.current.get(piece.frameId) ?? null;
    const abs0 = new Map<string, Rect>();
    const moving = new Set<string>();
    for (const id of ids) {
      const r = measurePiece(body, id, zoom);
      if (r) abs0.set(id, r);
      for (const x of subtreeIds(sketch, id)) moving.add(x);
    }
    const drops = (piecesByFrame.get(piece.frameId) ?? [])
      .filter(
        (p) => (p.kind === 'box' || p.kind === 'component') && !moving.has(p.id)
      )
      .map((p) => ({
        id: p.id,
        rect: measurePieceInner(body, p.id, zoom) ?? {
          x: 0,
          y: 0,
          w: 0,
          h: 0,
        },
        row: p.layout ? p.layout.direction === 'row' : null,
      }));
    gesture.current = {
      type: 'piece-move',
      sx: e.clientX,
      sy: e.clientY,
      frameId: piece.frameId,
      ids,
      abs0,
      local0: new Map(
        sketch.pieces
          .filter((p) => topmostIds(sketch, ids).includes(p.id))
          .map((p) => [p.id, { x: p.x, y: p.y }])
      ),
      others: snapTargetsFor(piece.frameId, moving),
      drops,
      started: false,
      floated: false,
      last: null,
      clickPick,
      parent0: new Map(
        sketch.pieces
          .filter((p) => topmostIds(sketch, ids).includes(p.id))
          .map((p) => [
            p.id,
            {
              parentId: p.parentId,
              order: p.order,
              slot: sketch.pieces.filter(
                (c) =>
                  c.frameId === p.frameId &&
                  c.parentId === p.parentId &&
                  c.order < p.order
              ).length,
            },
          ])
      ),
      lifted: [],
      delta: { x: 0, y: 0 },
    };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const startMarquee = (e: React.PointerEvent, frameId: string | null) => {
    gesture.current = {
      type: 'marquee',
      sx: e.clientX,
      sy: e.clientY,
      start: toCanvas(view, viewportPoint(e).x, viewportPoint(e).y),
      frameId,
      base:
        e.shiftKey && liveSelection?.kind === 'pieces'
          ? { frameId: liveSelection.frameId, ids: liveSelection.ids }
          : null,
      baseFrames:
        e.shiftKey && frameId === null ? selectedFrameIds(liveSelection) : [],
      started: false,
      rects: null,
    };
  };

  const onFramePointerDown = (
    e: React.PointerEvent,
    frame: SketchFrame,
    part: 'label' | 'body'
  ) => {
    if (e.button !== 0 || spaceDown) return;
    e.stopPropagation();
    const held = selectedFrameIds(liveSelection);
    const frameSelected = held.includes(frame.id);
    // Shift-click on a Frame's name adds it to the selected Frames or takes it out.
    if (e.shiftKey && part === 'label' && held.length) {
      setSelection(
        framesSelection(
          frameSelected
            ? held.filter((id) => id !== frame.id)
            : [...held, frame.id]
        )
      );
      return;
    }
    // Dragging the empty part of a Frame with Pieces selects; once the Frame is selected it moves.
    if (
      part === 'body' &&
      !frameSelected &&
      !isLockedFrame(frame) &&
      (piecesByFrame.get(frame.id)?.length ?? 0) > 0
    ) {
      startMarquee(e, frame.id);
      return;
    }
    // A Frame among several selected drags them all.
    const group =
      frameSelected && held.length > 1
        ? sketch.frames.filter((f) => held.includes(f.id))
        : [frame];
    if (group.length === 1) setSelection({ kind: 'frame', id: frame.id });
    gesture.current = {
      type: 'frame-move',
      sx: e.clientX,
      sy: e.clientY,
      frame0: frame,
      group,
      started: false,
    };
  };

  const onGroupHandlePointerDown = (e: React.PointerEvent, handle: Handle) => {
    e.stopPropagation();
    if (liveSelection?.kind === 'frames') {
      const frames0 = sketch.frames.filter((f) =>
        liveSelection.ids.includes(f.id)
      );
      const box0 = unionRect(frames0);
      if (!box0 || frames0.length < 2) return;
      beginGesture();
      gesture.current = {
        type: 'group-resize',
        sx: e.clientX,
        sy: e.clientY,
        handle,
        box0,
        target: { kind: 'frames', frames0 },
      };
      return;
    }
    if (liveSelection?.kind !== 'pieces' || liveSelection.ids.length < 2)
      return;
    const body = frameBodies.current.get(liveSelection.frameId) ?? null;
    const items: GroupItem[] = [];
    for (const id of topSelected(sketch.pieces, liveSelection.ids)) {
      const piece = sketch.pieces.find((p) => p.id === id);
      const abs0 = selRects.get(id);
      if (!piece || !abs0) continue;
      const parentAbs = piece.parentId
        ? (measurePieceInner(body, piece.parentId, zoom) ?? { x: 0, y: 0 })
        : { x: 0, y: 0 };
      items.push({ id, abs0, parentAbs: { x: parentAbs.x, y: parentAbs.y } });
    }
    const box0 = unionRect(items.map((i) => i.abs0));
    if (!box0 || items.length === 0) return;
    // Text drawn at an inherited size scales from what is on screen now.
    const { fontPx, linePx } = drawnTextSizes(
      body,
      items.flatMap((item) => [...subtreeIds(sketch, item.id)])
    );
    beginGesture();
    gesture.current = {
      type: 'group-resize',
      sx: e.clientX,
      sy: e.clientY,
      handle,
      box0,
      target: { kind: 'pieces', base: sketch.pieces, items, fontPx, linePx },
    };
  };

  const onHandlePointerDown = (e: React.PointerEvent, handle: Handle) => {
    e.stopPropagation();
    // Keeps the release with us when it happens over a live widget's page.
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    if (liveSelection?.kind === 'frame') {
      const frame0 = sketch.frames.find((f) => f.id === liveSelection.id);
      if (!frame0) return;
      beginGesture();
      gesture.current = {
        type: 'frame-resize',
        sx: e.clientX,
        sy: e.clientY,
        frame0,
        handle,
      };
      return;
    }
    if (liveSelection?.kind !== 'pieces' || liveSelection.ids.length !== 1)
      return;
    const id = liveSelection.ids[0];
    const piece = sketch.pieces.find((p) => p.id === id);
    const abs0 = selRects.get(id);
    if (!piece || !abs0) return;
    const body = frameBodies.current.get(piece.frameId) ?? null;
    const parentAbs = piece.parentId
      ? (measurePieceInner(body, piece.parentId, zoom) ?? { x: 0, y: 0 })
      : { x: 0, y: 0 };
    const textEl =
      piece.kind === 'text'
        ? (body?.querySelector<HTMLElement>(
            `[data-piece-id="${CSS.escape(id)}"]`
          ) ?? null)
        : null;
    beginGesture();
    gesture.current = {
      type: 'piece-resize',
      sx: e.clientX,
      sy: e.clientY,
      frameId: piece.frameId,
      id,
      handle,
      abs0,
      parentAbs: { x: parentAbs.x, y: parentAbs.y },
      others: snapTargetsFor(piece.frameId, subtreeIds(sketch, id)),
      text:
        piece.kind === 'text'
          ? {
              el: textEl,
              base: sketch.pieces,
              ...drawnTextSizes(body, [id]),
            }
          : null,
    };
  };

  const onInstructionPointerDown = (
    e: React.PointerEvent,
    ins: SketchInstruction,
    part: InstructionPart
  ) => {
    if (e.button !== 0 || spaceDown) return;
    e.stopPropagation();
    if (isTyping(e.target)) return;
    setSelection({ kind: 'instruction', id: ins.id });
    gesture.current = {
      type: 'ins',
      sx: e.clientX,
      sy: e.clientY,
      ins0: ins,
      part,
      index: part.type === 'pointer' ? part.index : -1,
      started: false,
    };
  };

  /** The Piece, or else the Frame, under a canvas point: what a dropped arrow tip points at. */
  const targetAt = (p: { x: number; y: number }) => {
    const r = viewportRef.current?.getBoundingClientRect();
    if (r) {
      const hit = document
        .elementsFromPoint(
          r.left + view.x + p.x * zoom,
          r.top + view.y + p.y * zoom
        )
        .map((el) =>
          el instanceof HTMLElement
            ? el.closest<HTMLElement>('[data-piece-id]')
            : null
        )
        .find((el) => el !== null);
      const piece = sketch.pieces.find((x) => x.id === hit?.dataset.pieceId);
      if (piece) return { frameId: piece.frameId, pieceId: piece.id };
    }
    const frame = [...sketch.frames]
      .reverse()
      .find(
        (f) => p.x >= f.x && p.x <= f.x + f.w && p.y >= f.y && p.y <= f.y + f.h
      );
    return frame ? { frameId: frame.id } : {};
  };

  /** The top Frame under a canvas point, other than `skip`. */
  const frameAt = (p: { x: number; y: number }, skip: string) =>
    [...sketch.frames]
      .reverse()
      .find(
        (f) =>
          f.id !== skip &&
          p.x >= f.x &&
          p.x <= f.x + f.w &&
          p.y >= f.y &&
          p.y <= f.y + f.h
      )?.id ?? null;

  const onLinkPointerDown = (e: React.PointerEvent, piece: SketchPiece) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    gesture.current = {
      type: 'link',
      sx: e.clientX,
      sy: e.clientY,
      start: toCanvas(view, viewportPoint(e).x, viewportPoint(e).y),
      pieceId: piece.id,
      frameId: piece.frameId,
      started: false,
    };
  };

  const cancelLongPress = () => {
    if (longPress.current) window.clearTimeout(longPress.current.timer);
    longPress.current = null;
  };
  useEffect(
    () => () => {
      if (longPress.current) window.clearTimeout(longPress.current.timer);
    },
    []
  );
  const dropPressForMenu = () => {
    gesture.current = null;
    setMarquee(null);
    setPanning(false);
  };
  /** A drag or resize under way owns the finger: no menu opens mid-drag. */
  const dragging = () => {
    const g = gesture.current;
    return (
      !!g &&
      (g.type === 'frame-resize' ||
        g.type === 'piece-resize' ||
        g.type === 'group-resize' ||
        ('started' in g && g.started))
    );
  };

  // Fingers are counted before any Frame or Piece sees them, so a second finger always pinches.
  const onViewportPointerDownCapture = (e: React.PointerEvent) => {
    // Menus portaled out of the canvas are not canvas fingers.
    if (!viewportRef.current?.contains(e.target as Node)) return;
    if (e.pointerType !== 'touch') {
      activePointer.current = e.pointerId;
      return;
    }
    // A first finger means no other is down, whatever a lost pointerup left behind.
    if (e.isPrimary) touches.current.clear();
    if (touches.current.size === 0) selBeforeTouch.current = liveSelection;
    touches.current.set(e.pointerId, viewportPoint(e));
    if (touches.current.size === 1) {
      activePointer.current = e.pointerId;
      const start = { x: e.clientX, y: e.clientY };
      const target = e.target as Element;
      // Typing keeps the phone's own select and paste menu.
      if (isTyping(target)) return;
      longPress.current = {
        start,
        target,
        fired: false,
        timer: window.setTimeout(() => {
          const lp = longPress.current;
          if (!lp || lp.fired || dragging()) return;
          lp.fired = true;
          // Only a menu that opened takes over the press; otherwise the finger can still drag.
          if (!openContextMenuAt(lp.target, lp.start)) dropPressForMenu();
        }, LONG_PRESS_MS),
      };
      return;
    }
    e.stopPropagation();
    cancelLongPress();
    const two = twoFingers(touches.current.values());
    if (!two) return;
    const g = gesture.current;
    // A drag already under way keeps going; otherwise the first finger's press is undone.
    if (g && 'started' in g && g.started) return;
    if (
      g?.type === 'frame-resize' ||
      g?.type === 'piece-resize' ||
      g?.type === 'group-resize'
    )
      return;
    setSelection(selBeforeTouch.current);
    setMarquee(null);
    setLinkDrag(null);
    stopGlide();
    gesture.current = {
      type: 'pinch',
      view0: view,
      mid0: two.mid,
      spread0: two.spread,
    };
  };

  // Android opens its own long-press menu event too: whichever comes first wins, the other is dropped.
  const onViewportContextMenuCapture = (e: React.MouseEvent) => {
    const lp = longPress.current;
    if (!e.nativeEvent.isTrusted || !lp) return;
    if (lp.fired || dragging()) {
      lp.fired = true;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    window.clearTimeout(lp.timer);
    lp.fired = true;
  };
  // Android's own long-press menu: once a handler opened a menu, the press stops dragging.
  const onViewportContextMenu = (e: React.MouseEvent) => {
    if (e.nativeEvent.isTrusted && longPress.current && e.defaultPrevented)
      dropPressForMenu();
  };

  const onViewportPointerDown = (e: React.PointerEvent) => {
    if (
      e.pointerType === 'touch' &&
      e.button === 0 &&
      e.target === e.currentTarget
    ) {
      // One finger on bare canvas moves the view; a tap clears the selection.
      stopGlide();
      setPanning(true);
      gesture.current = {
        type: 'pan',
        sx: e.clientX,
        sy: e.clientY,
        view0: view,
        touch: true,
      };
      return;
    }
    if (e.button === 1 || spaceDown) {
      e.preventDefault();
      stopGlide();
      setPanning(true);
      gesture.current = {
        type: 'pan',
        sx: e.clientX,
        sy: e.clientY,
        view0: view,
      };
      return;
    }
    if (e.button === 0 && e.target === e.currentTarget) startMarquee(e, null);
  };

  /** Every Piece's rect per Frame, read once when a selection box starts. */
  const measureAll = (frameId: string | null) => {
    const out = new Map<string, Map<string, Rect>>();
    for (const f of sketch.frames) {
      if ((frameId && f.id !== frameId) || isLockedFrame(f)) continue;
      const body = frameBodies.current.get(f.id) ?? null;
      const m = new Map<string, Rect>();
      for (const p of piecesByFrame.get(f.id) ?? []) {
        const r = measurePiece(body, p.id, zoom);
        if (r) m.set(p.id, r);
      }
      if (m.size) out.set(f.id, m);
    }
    return out;
  };

  /** Selects what the box covers: in its own Frame, or the Frame it picks most from. */
  const applyMarquee = (
    g: Extract<Gesture, { type: 'marquee' }>,
    box: Rect
  ) => {
    // From bare canvas, a box that covers whole Frames selects those Frames.
    if (g.frameId === null && !g.base) {
      const covered = framesInBox(sketch.frames, box);
      if (covered.length || g.baseFrames.length) {
        setSelection(
          framesSelection([
            ...g.baseFrames,
            ...covered.filter((id) => !g.baseFrames.includes(id)),
          ])
        );
        return;
      }
    }
    let best: { frameId: string; ids: string[] } | null = null;
    for (const [frameId, rects] of g.rects ?? []) {
      const f = sketch.frames.find((x) => x.id === frameId);
      if (!f) continue;
      const local = { ...box, x: box.x - f.x, y: box.y - f.y };
      const ids = marqueePick(
        sketch.pieces,
        frameId,
        local,
        (id) => rects.get(id) ?? null
      );
      // Shift keeps adding inside the Frame that already has the selection.
      if (g.base && g.base.frameId !== frameId) continue;
      if (ids.length > (best?.ids.length ?? 0)) best = { frameId, ids };
    }
    if (best && g.base?.frameId === best.frameId) {
      const picked = best.ids;
      best = {
        frameId: best.frameId,
        ids: [
          ...g.base.ids,
          ...picked.filter((id) => !g.base?.ids.includes(id)),
        ],
      };
    }
    if (best?.ids.length)
      setSelection({ kind: 'pieces', frameId: best.frameId, ids: best.ids });
    else if (g.base)
      setSelection({
        kind: 'pieces',
        frameId: g.base.frameId,
        ids: g.base.ids,
      });
    else setSelection(null);
  };

  const onPointerMove = useEffectEvent((e: PointerEvent) => {
    if (e.pointerType === 'touch' && touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, viewportPoint(e));
      const lp = longPress.current;
      if (
        lp &&
        Math.hypot(e.clientX - lp.start.x, e.clientY - lp.start.y) >
          TOUCH_SLOP_PX
      )
        cancelLongPress();
    }
    const g = gesture.current;
    if (!g) return;
    if (g.type !== 'pinch' && e.pointerId !== activePointer.current) return;
    if (g.type === 'pinch') {
      const two = twoFingers(touches.current.values());
      if (two)
        setView(pinchView(g.view0, g.mid0, g.spread0, two.mid, two.spread));
      return;
    }
    const dxs = e.clientX - g.sx;
    const dys = e.clientY - g.sy;
    const dx = dxs / zoom;
    const dy = dys / zoom;
    const far = Math.hypot(dxs, dys) >= dragStartPx(e.pointerType);
    const threshold = GUIDE_SNAP_PX / zoom;
    const step = gridStep(zoom);
    const grid = (n: number) => snapToGrid(n, step);
    switch (g.type) {
      case 'pan':
        setView({ ...g.view0, x: g.view0.x + dxs, y: g.view0.y + dys });
        return;
      case 'link': {
        // The button came up outside the window.
        if (e.buttons === 0) {
          gesture.current = null;
          setLinkDrag(null);
          return;
        }
        if (!g.started) {
          if (!far) return;
          g.started = true;
        }
        const p = viewportPoint(e);
        const to = toCanvas(view, p.x, p.y);
        setLinkDrag({
          pieceId: g.pieceId,
          to,
          target: frameAt(to, g.frameId),
        });
        return;
      }
      case 'marquee': {
        if (e.buttons === 0) {
          gesture.current = null;
          setMarquee(null);
          return;
        }
        if (!g.started) {
          if (!far) return;
          g.started = true;
          g.rects = measureAll(g.frameId);
        }
        const p = viewportPoint(e);
        const box = rectFromPoints(g.start, toCanvas(view, p.x, p.y));
        setMarquee(box);
        applyMarquee(g, box);
        return;
      }
      case 'frame-move': {
        if (!g.started) {
          if (!far) return;
          g.started = true;
          beginGesture();
        }
        let r: Rect = {
          x: g.frame0.x + dx,
          y: g.frame0.y + dy,
          w: g.frame0.w,
          h: g.frame0.h,
        };
        if (snapOn) {
          const others = sketch.frames.filter(
            (f) => !g.group.some((m) => m.id === f.id)
          );
          r = { ...r, ...snapMove(r, others, threshold) };
          setGuides({ frameId: null, guides: computeGuides(r, others) });
        }
        preview((s) =>
          moveFrames(s, g.group, r.x - g.frame0.x, r.y - g.frame0.y)
        );
        return;
      }
      case 'frame-resize': {
        let r = resizeRect(g.frame0, g.handle, dx, dy, 80);
        if (showGrid) {
          // Only the dragged edges move to the grid; the size stays whole steps.
          const edges = resizeEdges(g.handle);
          if (edges.x === 'start') {
            const x = r.x + r.w - grid(r.w);
            r = { ...r, x, w: grid(r.w) };
          }
          if (edges.x === 'end') r = { ...r, w: grid(r.w) };
          if (edges.y === 'start') {
            const y = r.y + r.h - grid(r.h);
            r = { ...r, y, h: grid(r.h) };
          }
          if (edges.y === 'end') r = { ...r, h: grid(r.h) };
        }
        preview((s) => resizeFrame(s, g.frame0.id, r));
        return;
      }
      case 'piece-move': {
        if (!g.started) {
          if (!far) return;
          g.started = true;
          beginGesture();
          // A Piece in a row or column floats free while it moves; dropping puts it back in a slot.
          if (g.ids.length === 1) {
            const p = sketch.pieces.find((x) => x.id === g.ids[0]);
            const parent = p?.parentId
              ? sketch.pieces.find((x) => x.id === p.parentId)
              : null;
            const abs = g.abs0.get(g.ids[0]);
            if (p && parent?.layout && abs) {
              g.floated = true;
              preview((s) => reparentPiece(s, p.id, null, abs));
            }
          } else {
            // Layers of the group that sit in a row or column float free too, so every one moves.
            const lifted = floatGroup(sketch, g.ids, g.abs0).floated;
            if (lifted.length) {
              g.lifted = lifted;
              for (const id of lifted) {
                const abs = g.abs0.get(id);
                if (abs) g.local0.set(id, { x: abs.x, y: abs.y });
              }
              preview((s) => floatGroup(s, g.ids, g.abs0).sketch);
            }
          }
        }
        if (g.ids.length === 1) {
          const id = g.ids[0];
          const a = g.abs0.get(id);
          if (!a) return;
          let r: Rect = { ...a, x: a.x + dx, y: a.y + dy };
          if (showGrid) r = { ...r, x: grid(r.x), y: grid(r.y) };
          if (snapOn) r = { ...r, ...snapMove(r, g.others, threshold) };
          g.last = r;
          setGuides(
            snapOn
              ? { frameId: g.frameId, guides: computeGuides(r, g.others) }
              : null
          );
          preview((s) => {
            const p = s.pieces.find((x) => x.id === id);
            if (!p) return s;
            const parentAbs = p.parentId
              ? g.drops.find((d) => d.id === p.parentId)?.rect
              : null;
            return updatePiece(s, id, (q) => ({
              ...q,
              x: Math.round(r.x - (parentAbs?.x ?? 0)),
              y: Math.round(r.y - (parentAbs?.y ?? 0)),
            }));
          });
          return;
        }
        // Several Pieces snap as one box around them all.
        const box = unionRect([...g.abs0.values()]);
        let ddx = dx;
        let ddy = dy;
        if (box) {
          let r: Rect = { ...box, x: box.x + dx, y: box.y + dy };
          if (showGrid) r = { ...r, x: grid(r.x), y: grid(r.y) };
          if (snapOn) r = { ...r, ...snapMove(r, g.others, threshold) };
          ddx = r.x - box.x;
          ddy = r.y - box.y;
          setGuides(
            snapOn
              ? { frameId: g.frameId, guides: computeGuides(r, g.others) }
              : null
          );
        } else if (showGrid) {
          ddx = grid(dx);
          ddy = grid(dy);
        }
        ddx = Math.round(ddx);
        ddy = Math.round(ddy);
        g.delta = { x: ddx, y: ddy };
        preview((s) => {
          let next = s;
          for (const [id, p] of g.local0) {
            next = updatePiece(next, id, (q) => ({
              ...q,
              x: p.x + ddx,
              y: p.y + ddy,
            }));
          }
          return next;
        });
        return;
      }
      case 'group-resize': {
        const free = e.shiftKey || !isCornerHandle(g.handle);
        const t = g.target;
        // Frames stop when the smallest one reaches its smallest size.
        const groupMin =
          t.kind === 'frames'
            ? {
                w: (g.box0.w * 80) / Math.min(...t.frames0.map((f) => f.w)),
                h: (g.box0.h * 80) / Math.min(...t.frames0.map((f) => f.h)),
              }
            : { w: 8, h: 8 };
        let box = groupBoxAfterDrag(
          g.box0,
          g.handle,
          dx,
          dy,
          e.shiftKey,
          groupMin
        );
        if (showGrid && free) {
          const edges = resizeEdges(g.handle);
          const x2 = box.x + box.w;
          const y2 = box.y + box.h;
          if (edges.x === 'start')
            box = { ...box, x: grid(box.x), w: x2 - grid(box.x) };
          if (edges.x === 'end') box = { ...box, w: grid(x2) - box.x };
          if (edges.y === 'start')
            box = { ...box, y: grid(box.y), h: y2 - grid(box.y) };
          if (edges.y === 'end') box = { ...box, h: grid(y2) - box.y };
          // A grid step never takes the box below its smallest size.
          const w = Math.max(Math.min(groupMin.w, g.box0.w), box.w);
          const h = Math.max(Math.min(groupMin.h, g.box0.h), box.h);
          box = {
            x: edges.x === 'start' ? box.x + box.w - w : box.x,
            y: edges.y === 'start' ? box.y + box.h - h : box.y,
            w,
            h,
          };
        }
        if (t.kind === 'frames') {
          preview((s) => {
            const spots = new Map<string, Rect>();
            const sized = t.frames0.reduce((next, f) => {
              const m = mapRect(f, g.box0, box);
              spots.set(f.id, m);
              return resizeFrame(next, f.id, m);
            }, s);
            // A working widget's resize keeps one edge still, so its mapped corner is set here.
            return {
              ...sized,
              frames: sized.frames.map((f) => {
                const m = spots.get(f.id);
                return m && f.content.kind === 'widget'
                  ? { ...f, x: Math.round(m.x), y: Math.round(m.y) }
                  : f;
              }),
            };
          });
          return;
        }
        preview((s) =>
          resizePieceGroup(s, t.base, t.items, g.box0, box, {
            proportional: !free,
            fontPx: t.fontPx,
            keepsSize: (p) => p.kind === 'component' && pieceHugs(p.component),
          })
        );
        return;
      }
      case 'piece-resize': {
        const text = g.text;
        // A text box's corner scales the words with the box, as in Slides; Shift frees it.
        if (text && isCornerHandle(g.handle) && !e.shiftKey) {
          const box = groupBoxAfterDrag(g.abs0, g.handle, dx, dy, false, 8);
          setGuides(null);
          preview((s) =>
            resizePieceGroup(
              s,
              text.base,
              [{ id: g.id, abs0: g.abs0, parentAbs: g.parentAbs }],
              g.abs0,
              box,
              {
                proportional: true,
                fontPx: text.fontPx,
                linePx: text.linePx,
              }
            )
          );
          return;
        }
        let r = resizeRect(g.abs0, g.handle, dx, dy);
        const edges = resizeEdges(g.handle);
        if (showGrid) {
          const x2 = grid(r.x + r.w);
          const y2 = grid(r.y + r.h);
          if (edges.x === 'start')
            r = { ...r, x: grid(r.x), w: r.x + r.w - grid(r.x) };
          if (edges.x === 'end') r = { ...r, w: x2 - r.x };
          if (edges.y === 'start')
            r = { ...r, y: grid(r.y), h: r.y + r.h - grid(r.y) };
          if (edges.y === 'end') r = { ...r, h: y2 - r.y };
        }
        if (snapOn) {
          if (edges.x === 'start') {
            const x = snapEdge(r.x, 'x', g.others, threshold);
            r = { ...r, x, w: r.x + r.w - x };
          }
          if (edges.x === 'end')
            r = {
              ...r,
              w: snapEdge(r.x + r.w, 'x', g.others, threshold) - r.x,
            };
          if (edges.y === 'start') {
            const y = snapEdge(r.y, 'y', g.others, threshold);
            r = { ...r, y, h: r.y + r.h - y };
          }
          if (edges.y === 'end')
            r = {
              ...r,
              h: snapEdge(r.y + r.h, 'y', g.others, threshold) - r.y,
            };
          setGuides({
            frameId: g.frameId,
            guides: computeGuides(r, g.others, edges),
          });
        }
        const w = Math.max(4, Math.round(r.w));
        let h = Math.max(4, Math.round(r.h));
        if (text) {
          const base = text.base.find((q) => q.id === g.id);
          // Width changes re-wrap the words; the box never gets shorter than its text.
          const style =
            edges.x !== null ? rewrapTextStyle(base?.style) : base?.style;
          const fit = text.el ? measureTextHeight(text.el, w, style) : 0;
          const grown = Math.max(h, fit);
          const y = edges.y === 'start' ? r.y + r.h - grown : r.y;
          h = grown;
          // Firestore refuses undefined, so style is left off when there is none.
          preview((s) =>
            updatePiece(s, g.id, (q) => {
              const { style: _style, ...rest } = q;
              return {
                ...rest,
                ...(style ? { style } : {}),
                x: Math.round(r.x - g.parentAbs.x),
                y: Math.round(y - g.parentAbs.y),
                w,
                h,
              };
            })
          );
          return;
        }
        preview((s) =>
          updatePiece(s, g.id, (q) => ({
            ...q,
            x: Math.round(r.x - g.parentAbs.x),
            y: Math.round(r.y - g.parentAbs.y),
            w,
            h,
          }))
        );
        return;
      }
      case 'ins': {
        if (!g.started) {
          if (!far) return;
          if (
            g.part.type === 'new-pointer' &&
            g.ins0.kind === 'note' &&
            (g.ins0.pointers?.length ?? 0) >= MAX_NOTE_POINTERS
          ) {
            gesture.current = null;
            return;
          }
          g.started = true;
          beginGesture();
        }
        const i0 = g.ins0;
        const part = g.part;
        const vp = viewportPoint(e);
        const p = toCanvas(view, vp.x, vp.y);
        if (i0.kind === 'note') {
          if (part.type === 'new-pointer' && g.index < 0) {
            const index = i0.pointers?.length ?? 0;
            g.index = index;
            preview((s) => addPointer(s, i0.id, p).sketch);
            return;
          }
          if (part.type === 'pointer' || part.type === 'new-pointer') {
            const index = g.index;
            preview((s) => setPointer(s, i0.id, index, p));
            return;
          }
        }
        preview((s) =>
          updateInstruction(s, i0.id, (i) => {
            if (i0.kind === 'note' && i.kind === 'note') {
              if (part.type === 'resize') {
                const hd = part.handle;
                let { x, y, w, h } = i0;
                if (hd.includes('e')) w = Math.max(80, i0.w + dx);
                if (hd.includes('s')) h = Math.max(40, i0.h + dy);
                if (hd.includes('w')) {
                  w = Math.max(80, i0.w - dx);
                  x = i0.x + i0.w - w;
                }
                if (hd.includes('n')) {
                  h = Math.max(40, i0.h - dy);
                  y = i0.y + i0.h - h;
                }
                return {
                  ...i,
                  x: Math.round(x),
                  y: Math.round(y),
                  w: Math.round(w),
                  h: Math.round(h),
                };
              }
              return {
                ...i,
                x: Math.round(i0.x + dx),
                y: Math.round(i0.y + dy),
              };
            }
            if (i0.kind !== 'arrow' || i.kind !== 'arrow') return i;
            switch (part.type) {
              case 'tail':
              case 'tip': {
                const end =
                  part.type === 'tail'
                    ? {
                        x: Math.round(p.x),
                        y: Math.round(p.y),
                        toX: i0.toX,
                        toY: i0.toY,
                      }
                    : {
                        x: i0.x,
                        y: i0.y,
                        toX: Math.round(p.x),
                        toY: Math.round(p.y),
                      };
                return Math.hypot(end.toX - end.x, end.toY - end.y) <
                  MIN_ARROW_LENGTH
                  ? i
                  : { ...i, ...end };
              }
              case 'width':
                return widenArrow(i0, p);
              case 'rotate':
                return rotateArrow(i0, p, e.shiftKey);
              case 'adjust':
                return adjustArrow(i0, p);
              default:
                return {
                  ...i,
                  x: Math.round(i0.x + dx),
                  y: Math.round(i0.y + dy),
                  toX: Math.round(i0.toX + dx),
                  toY: Math.round(i0.toY + dy),
                };
            }
          })
        );
        return;
      }
    }
  });

  const onPointerUp = useEffectEvent((e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      touches.current.delete(e.pointerId);
      cancelLongPress();
    }
    const g = gesture.current;
    // Lifting one finger of a pinch ends it; the other finger does nothing until it lifts too.
    if (g?.type === 'pinch') {
      gesture.current = null;
      return;
    }
    if (g && e.pointerId !== activePointer.current) return;
    gesture.current = null;
    setGuides(null);
    setPanning(false);
    setMarquee(null);
    setLinkDrag(null);
    if (!g) return;
    if (g.type === 'pan') {
      if (
        g.touch &&
        e.type === 'pointerup' &&
        Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < dragStartPx('touch')
      )
        setSelection(null);
      return;
    }
    if (g.type === 'link') {
      if (!g.started) return;
      const p = viewportPoint(e);
      const to = toCanvas(view, p.x, p.y);
      const own = sketch.frames.find((f) => f.id === g.frameId);
      // Let go over its own Frame or back on the handle, the drag is cancelled.
      if (own && frameAt(to, '') === own.id) return;
      if (Math.hypot(to.x - g.start.x, to.y - g.start.y) < 24 / zoom) return;
      const target = frameAt(to, g.frameId);
      const open =
        sketch.pieces.find((x) => x.id === g.pieceId)?.link?.open ?? 'view';
      // Dropped on empty canvas, the link gets a new Frame there.
      commit((s) =>
        target
          ? setPieceLink(s, g.pieceId, { frameId: target, open })
          : addLinkedFrame(s, g.pieceId, open, to).sketch
      );
      return;
    }
    if (g.type === 'marquee') {
      // A click without a drag: on a Frame it selects the Frame, on bare canvas it clears.
      if (!g.started) {
        if (g.frameId) setSelection({ kind: 'frame', id: g.frameId });
        else if (!g.base && !g.baseFrames.length) setSelection(null);
      }
      return;
    }
    // A click without a drag on one of several selected Frames keeps just that one.
    if (g.type === 'frame-move' && !g.started && g.group.length > 1) {
      setSelection({ kind: 'frame', id: g.frame0.id });
      return;
    }
    if (g.type === 'frame-resize') {
      preview((s) => recordFrameSize(s, g.frame0.id));
      endGesture();
      return;
    }
    if (g.type === 'group-resize' && g.target.kind === 'frames') {
      const ids = g.target.frames0.map((f) => f.id);
      preview((s) => ids.reduce((next, id) => recordFrameSize(next, id), s));
      endGesture();
      return;
    }
    // A click without a drag inside the selection selects the layer under the pointer.
    if (
      g.type === 'piece-move' &&
      !g.started &&
      g.clickPick &&
      e.type === 'pointerup'
    ) {
      setSelection({ kind: 'pieces', frameId: g.frameId, ids: [g.clickPick] });
      return;
    }
    // Let go over another Frame, the layers move into it instead of hiding under it.
    if (g.type === 'piece-move' && g.started) {
      const vp = viewportPoint(e);
      const over = frameAt(toCanvas(view, vp.x, vp.y), '');
      if (over && over !== g.frameId) {
        const at = new Map<string, { x: number; y: number }>();
        if (g.ids.length === 1) {
          if (g.last) at.set(g.ids[0], { x: g.last.x, y: g.last.y });
        } else
          for (const id of g.local0.keys()) {
            const a = g.abs0.get(id);
            if (a) at.set(id, { x: a.x + g.delta.x, y: a.y + g.delta.y });
          }
        if (at.size) {
          preview((s) => movePiecesToFrame(s, [...at.keys()], over, at));
          setSelection({ kind: 'pieces', frameId: over, ids: [...at.keys()] });
          endGesture();
          return;
        }
      }
    }
    if (g.type === 'piece-move' && g.started && g.ids.length > 1) {
      const body = frameBodies.current.get(g.frameId);
      const roots = [...g.local0.keys()];
      const parents = new Set(
        roots.map((id) => g.parent0.get(id)?.parentId ?? null)
      );
      const absAt = new Map<string, { x: number; y: number }>();
      for (const id of roots) {
        const a = g.abs0.get(id);
        if (a) absAt.set(id, { x: a.x + g.delta.x, y: a.y + g.delta.y });
      }
      if (body && parents.size === 1) {
        // A group from one parent drops into the box under the pointer, as one layer does.
        const from = [...parents][0];
        const b = body.getBoundingClientRect();
        const pt = {
          x: (e.clientX - b.left) / zoom,
          y: (e.clientY - b.top) / zoom,
        };
        const hitIds = document
          .elementsFromPoint(e.clientX, e.clientY)
          .flatMap((el) =>
            el instanceof HTMLElement && el.dataset.pieceId
              ? [el.dataset.pieceId]
              : []
          );
        const moving = new Set(
          roots.flatMap((id) => [...subtreeIds(sketch, id)])
        );
        const box = unionRect(
          [...absAt.keys()].flatMap((id) => {
            const a = g.abs0.get(id);
            const at = absAt.get(id);
            return a && at ? [{ ...a, x: at.x, y: at.y }] : [];
          })
        );
        const target = pieceDropTarget(
          hitIds,
          g.drops,
          moving,
          pt,
          box ?? undefined
        );
        const to = target?.id ?? null;
        // Lifted layers dropped back over their own row go back into it.
        if (to !== from || (g.lifted.length > 0 && to !== null)) {
          let index: number | undefined;
          if (target && target.row !== null) {
            index = sketch.pieces
              .filter((c) => c.parentId === target.id && !moving.has(c.id))
              .filter((c) => {
                const r = measurePiece(body, c.id, zoom);
                if (!r) return false;
                return target.row ? r.x + r.w / 2 < pt.x : r.y + r.h / 2 < pt.y;
              }).length;
          }
          preview((s) =>
            dropGroup(s, roots, to, absAt, {
              index,
              row: target?.row ?? undefined,
            })
          );
        }
      } else if (g.lifted.length) {
        // Layers from different parents never merge: lifted ones go back to their own row or column.
        preview((s) =>
          [...g.lifted]
            .sort(
              (a, b) =>
                (g.parent0.get(a)?.order ?? 0) - (g.parent0.get(b)?.order ?? 0)
            )
            .reduce((next, id) => {
              const p0 = g.parent0.get(id);
              const at = absAt.get(id);
              return p0 && at
                ? reparentPiece(next, id, p0.parentId, at, p0.slot)
                : next;
            }, s)
        );
      }
    }
    if (g.type === 'piece-move' && g.started && g.ids.length === 1) {
      const frame = sketch.frames.find((f) => f.id === g.frameId);
      const body = frameBodies.current.get(g.frameId);
      const id = g.ids[0];
      if (frame && body && g.last) {
        const b = body.getBoundingClientRect();
        const pt = {
          x: (e.clientX - b.left) / zoom,
          y: (e.clientY - b.top) / zoom,
        };
        const hitIds = document
          .elementsFromPoint(e.clientX, e.clientY)
          .flatMap((el) =>
            el instanceof HTMLElement && el.dataset.pieceId
              ? [el.dataset.pieceId]
              : []
          );
        const target = pieceDropTarget(
          hitIds,
          g.drops,
          subtreeIds(sketch, id),
          pt,
          g.last
        );
        const p = sketch.pieces.find((x) => x.id === id);
        if (p && (target?.id ?? null) !== p.parentId) {
          let index: number | undefined;
          if (target && target.row !== null) {
            const kids = sketch.pieces
              .filter((c) => c.parentId === target.id && c.id !== id)
              .sort((a, b2) => a.order - b2.order);
            index = kids.filter((c) => {
              const r = measurePiece(body, c.id, zoom);
              if (!r) return false;
              return target.row ? r.x + r.w / 2 < pt.x : r.y + r.h / 2 < pt.y;
            }).length;
          }
          const last = g.last;
          preview((s) =>
            reparentPiece(
              s,
              id,
              target?.id ?? null,
              { x: last.x, y: last.y },
              index
            )
          );
        }
      }
    }
    if (g.type === 'ins' && g.started) {
      const id = g.ins0.id;
      const part = g.part.type;
      const index = g.index;
      // preview runs at once on the latest Sketch, so the tip is where the drag left it.
      preview((s) => {
        const ins = s.instructions.find((i) => i.id === id);
        if (
          ins?.kind === 'note' &&
          (part === 'pointer' || part === 'new-pointer')
        ) {
          const tip = ins.pointers?.[index];
          if (!tip) return s;
          return insideNote(ins, tip)
            ? removePointer(s, id, index)
            : setPointer(s, id, index, {
                x: tip.x,
                y: tip.y,
                ...targetAt(tip),
              });
        }
        if (ins?.kind === 'arrow' && part !== 'width' && part !== 'adjust') {
          const links = targetAt({ x: ins.toX, y: ins.toY });
          const { frameId: _f, pieceId: _p, ...rest } = ins;
          return updateInstruction(s, id, () => ({ ...rest, ...links }));
        }
        return s;
      });
    }
    endGesture();
  });

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const g = gesture.current;
      // The button came up where we never heard it, such as over a widget's page: end the drag.
      if (g && g.type !== 'pinch' && releasedUnheard(e)) onPointerUp(e);
      else onPointerMove(e);
    };
    const up = (e: PointerEvent) => onPointerUp(e);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []);

  // ---- Actions shared by the toolbar, panels and keyboard ----

  const selectedPieceIds =
    liveSelection?.kind === 'pieces' ? liveSelection.ids : [];

  const deleteSelection = () => {
    if (!liveSelection) return;
    if (liveSelection.kind === 'pieces')
      commit((s) => removePieces(s, liveSelection.ids));
    if (liveSelection.kind === 'frame' || liveSelection.kind === 'frames')
      commit((s) => removeFrames(s, selectedFrameIds(liveSelection)));
    if (liveSelection.kind === 'instruction')
      commit((s) => removeInstruction(s, liveSelection.id));
    setSelection(null);
  };

  const duplicateSelection = () => {
    if (liveSelection?.kind !== 'pieces') return;
    let ids: string[] = [];
    commit((s) => {
      const r = duplicatePieces(s, liveSelection.ids);
      ids = r.ids;
      return r.sketch;
    });
    if (ids.length)
      setSelection({ kind: 'pieces', frameId: liveSelection.frameId, ids });
  };

  const copySelection = () => {
    if (liveSelection?.kind === 'pieces') {
      clipboard.current = {
        kind: 'pieces',
        clip: copyPieces(sketch, liveSelection.ids),
        pastes: 0,
      };
      // One layer also goes on the clipboard as an image, for pasting into Slides or Canva.
      const el =
        liveSelection.ids.length === 1
          ? document.querySelector<HTMLElement>(
              `[data-frame-body] [data-piece-id="${CSS.escape(liveSelection.ids[0])}"]`
            )
          : null;
      if (el) void copyElementImage(el);
      setCanPaste(true);
      return true;
    }
    if (liveSelection?.kind === 'frames') {
      clipboard.current = { kind: 'frames', ids: liveSelection.ids };
      return true;
    }
    if (liveSelection?.kind === 'frame') {
      clipboard.current = { kind: 'frames', ids: [liveSelection.id] };
      setCanPaste(true);
      const el = document.querySelector<HTMLElement>(
        `[data-frame-body="${CSS.escape(liveSelection.id)}"]`
      );
      if (el) void copyElementImage(el, { dropShadow: true });
      return true;
    }
    return false;
  };

  const pasteClipboard = (into?: {
    frameId: string;
    at: { x: number; y: number };
  }) => {
    const held = clipboard.current;
    if (!held) return false;
    if (held.kind === 'frames') {
      const live = held.ids.filter((id) =>
        sketch.frames.some((f) => f.id === id)
      );
      if (!live.length) return false;
      const ids: string[] = [];
      commit((s) => {
        ids.length = 0;
        return live.reduce((acc, id) => {
          const r = duplicateFrame(acc, id);
          ids.push(r.frameId);
          return r.sketch;
        }, s);
      });
      setSelection(framesSelection(ids));
      return true;
    }
    held.pastes += 1;
    let pasted: { frameId: string | null; ids: string[] } = {
      frameId: null,
      ids: [],
    };
    const target =
      into ??
      keyboardPasteInto(
        sketch,
        held.clip,
        selectionFrameId(liveSelection),
        16 * held.pastes
      );
    commit((s) => {
      const r = pastePieces(s, held.clip, 16 * held.pastes, target);
      pasted = r;
      return r.sketch;
    });
    if (pasted.frameId && pasted.ids.length)
      setSelection({
        kind: 'pieces',
        frameId: pasted.frameId,
        ids: pasted.ids,
      });
    return true;
  };

  const cutSelection = () => {
    if (liveSelection?.kind !== 'pieces') return false;
    copySelection();
    deleteSelection();
    return true;
  };

  const layerSelection = (move: LayerMove) => {
    if (liveSelection?.kind !== 'pieces') return false;
    commit((s) => layerPieces(s, liveSelection.ids, move));
    return true;
  };

  const startReplace = () => {
    if (liveSelection?.kind !== 'pieces' || liveSelection.ids.length !== 1)
      return;
    const id = liveSelection.ids[0];
    setReplacing((r) => ({ id, n: (r?.n ?? 0) + 1 }));
  };

  // Replace lasts while its Piece is the only one selected.
  const replaceTarget =
    replacing &&
    liveSelection?.kind === 'pieces' &&
    liveSelection.ids.length === 1 &&
    liveSelection.ids[0] === replacing.id
      ? sketch.pieces.find((p) => p.id === replacing.id)
      : undefined;
  // Selecting anything else ends Replace, so it never comes back by itself.
  if (replacing && !replaceTarget) setReplacing(null);
  /** True when the new Pieces were selected in its place. */
  const replaceWith = (id: string, spec: NewPiece): boolean => {
    setReplacing(null);
    setEditingId(null);
    const old = sketch.pieces.find((p) => p.id === id);
    // Replaced as usual first, so the new component keeps the old words, size, name and link.
    const swapped = old ? replacePiece(sketch, id, spec) : sketch;
    const next = swapped.pieces.find((p) => p.id === id);
    const parts =
      old && next?.kind === 'component' && addsParts(old.frameId)
        ? partsOf(next)
        : null;
    let ids: string[] = [];
    commit((s) => {
      const replaced = replacePiece(s, id, spec);
      const r = parts ? swapForParts(replaced, id, parts) : null;
      ids = r?.ids ?? [];
      return r?.sketch ?? replaced;
    });
    if (!ids.length || !old) return false;
    setSelection({ kind: 'pieces', frameId: old.frameId, ids });
    return true;
  };
  const replaceWithSaved = (id: string, c: Pick<SavedComponent, 'pieces'>) => {
    const old = sketch.pieces.find((p) => p.id === id);
    if (!old) return;
    let ids: string[] = [];
    commit((s) => {
      const r = replaceWithComponent(s, id, c);
      ids = r.ids;
      return r.sketch;
    });
    setReplacing(null);
    setEditingId(null);
    if (ids.length) setSelection({ kind: 'pieces', frameId: old.frameId, ids });
  };
  // An Edit-mode widget's own components arrive as their parts, so one added to it does too.
  const addsParts = (frameId: string) => {
    const f = sketch.frames.find((x) => x.id === frameId);
    return f?.content.kind === 'widget' && f.content.unpack?.state === 'open';
  };
  /** The Pieces a component Piece draws, read in its own Frame. */
  const partsOf = (piece: ComponentPieceData) => {
    const frame = sketch.frames.find((f) => f.id === piece.frameId);
    const body = frameBodies.current.get(piece.frameId);
    return frame && body ? componentParts(piece, frame, body, zoom) : null;
  };
  /** The Pieces a new gallery component draws, or null for any other tile. */
  const partsFor = (frameId: string, spec: NewPiece) => {
    if (spec.kind !== 'component') return null;
    const built = buildPiece(spec, {
      id: '',
      frameId,
      parentId: null,
      order: 0,
      x: 0,
      y: 0,
    });
    return built.kind === 'component' ? partsOf(built) : null;
  };
  /** Edit pieces: swaps a component Piece for the Pieces it draws, in the same spot. */
  const takeApart = (id: string) => {
    const piece = sketch.pieces.find((p) => p.id === id);
    if (piece?.kind !== 'component') return;
    const parts = partsOf(piece);
    if (!parts) return;
    let ids: string[] = [];
    commit((s) => {
      const r = swapForParts(s, id, parts);
      ids = r?.ids ?? [];
      return r?.sketch ?? s;
    });
    if (ids.length)
      setSelection({ kind: 'pieces', frameId: piece.frameId, ids });
  };
  const replaceMode: ReplaceMode | null =
    replacing && replaceTarget
      ? {
          key: `${replacing.id}:${replacing.n}`,
          label: replaceLabel(replaceTarget),
          category: galleryCategoryFor(replaceTarget),
          onPick: (spec) => replaceWith(replacing.id, spec),
          onCancel: () => setReplacing(null),
        }
      : null;

  const closeMenu = useCallback(() => setMenu(null), []);
  // A wheel, pan or press anywhere else closes the menu, so it never floats off its target.
  const menuOpen = menu !== null;
  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: Event) => {
      if (
        e.target instanceof Element &&
        e.target.closest('[data-testid="playground-context-menu"]')
      )
        return;
      setMenu(null);
    };
    window.addEventListener('wheel', close, { capture: true, passive: true });
    window.addEventListener('pointerdown', close, true);
    return () => {
      window.removeEventListener('wheel', close, { capture: true });
      window.removeEventListener('pointerdown', close, true);
    };
  }, [menuOpen]);

  // Layer order is stacking; in a row or column it would move Pieces along the row instead.
  const canLayer =
    liveSelection?.kind === 'pieces' &&
    liveSelection.ids.every((id) => {
      const p = sketch.pieces.find((x) => x.id === id);
      const parent = p?.parentId
        ? sketch.pieces.find((x) => x.id === p.parentId)
        : undefined;
      return !parent?.layout;
    });

  const showFrame = (f: Rect | undefined) => {
    if (f && viewportSize.w > 0)
      glideTo(() => fitView(f, viewportSize.w, viewportSize.h, 64, 1));
  };
  const openConnected = (c: ConnectedView) => {
    if (c.kind === 'link') {
      setSelection({ kind: 'frame', id: c.frameId });
      showFrame(sketch.frames.find((x) => x.id === c.frameId));
      return;
    }
    let made: SketchFrame | undefined;
    commit((s) => {
      const r = openConnectedView(s, c.frameId, c.at, c.name);
      made = r.sketch.frames.find((f) => f.id === r.frameId);
      return r.sketch;
    });
    if (!made) return;
    setSelection({ kind: 'frame', id: made.id });
    showFrame(made);
  };

  const onMenuAction = (action: ContextAction) => {
    switch (action) {
      case 'open-view':
        return menu?.connected ? openConnected(menu.connected) : undefined;
      case 'replace':
        return startReplace();
      case 'cut':
        return void cutSelection();
      case 'copy':
        return void copySelection();
      case 'paste':
        return void pasteClipboard(menu?.into);
      case 'duplicate':
        if (selectedFrameIds(liveSelection).length) {
          const from = selectedFrameIds(liveSelection);
          const ids: string[] = [];
          commit((s) => {
            ids.length = 0;
            return from.reduce((acc, id) => {
              const r = duplicateFrame(acc, id);
              ids.push(r.frameId);
              return r.sketch;
            }, s);
          });
          setSelection(framesSelection(ids));
          return;
        }
        return duplicateSelection();
      case 'delete':
        return deleteSelection();
      default:
        return void layerSelection(action);
    }
  };

  /** The view a right-clicked button opens, if it opens one. */
  const connectedViewAt = (
    el: Element,
    clientX: number,
    clientY: number
  ): ConnectedView | undefined => {
    let fallback: SketchFrame | undefined;
    for (let n: Element | null = el; n; n = n.parentElement) {
      if (!(n instanceof HTMLElement)) continue;
      if (n.dataset.frameBody) break;
      const id = n.dataset.previewPieceId ?? n.dataset.pieceId;
      const piece = id ? sketch.pieces.find((p) => p.id === id) : undefined;
      if (!piece) continue;
      const link = piece.link;
      if (link && sketch.frames.some((f) => f.id === link.frameId))
        return { kind: 'link', frameId: link.frameId };
      const frame = sketch.frames.find((f) => f.id === piece.frameId);
      if (frame?.content.kind !== 'widget') continue;
      const name =
        (n.textContent ?? '').trim().slice(0, 40) || `${frame.name} copy`;
      if (piece.origin?.at)
        return { kind: 'widget', frameId: frame.id, at: piece.origin.at, name };
      fallback ??= frame;
    }
    // Frames unpacked before clicks were recorded use the point itself.
    if (
      !fallback ||
      (piecesByFrame.get(fallback.id) ?? []).some((p) => p.origin?.at)
    )
      return undefined;
    const r = frameBodies.current.get(fallback.id)?.getBoundingClientRect();
    if (!r) return undefined;
    return {
      kind: 'widget',
      frameId: fallback.id,
      at: { x: (clientX - r.left) / zoom, y: (clientY - r.top) / zoom },
      name: `${fallback.name} copy`,
    };
  };

  // Right-click selects what is under the pointer, as a click would, then opens the menu.
  const onCanvasContextMenu = (e: React.MouseEvent) => {
    if (isTyping(e.target)) return;
    e.preventDefault();
    // A Mac Ctrl+click or a long-press also starts a press; it never moved, so drop it.
    const g = gesture.current;
    if (g && (('started' in g && !g.started) || (g.type === 'pan' && g.touch)))
      gesture.current = null;
    if (gesture.current || !(e.target instanceof Element)) return;
    const el = e.target;
    let target: ContextTarget = 'canvas';
    const pieceEl = el.closest<HTMLElement>(
      '[data-frame-body] [data-piece-id]'
    );
    const hit = pieceEl
      ? sketch.pieces.find((p) => p.id === pieceEl.dataset.pieceId)
      : undefined;
    const hitFrame = hit && sketch.frames.find((f) => f.id === hit.frameId);
    const frameEl = el.closest<HTMLElement>(
      '[data-frame-body], [data-frame-label]'
    );
    const frameId =
      frameEl?.dataset.frameBody ?? frameEl?.dataset.frameLabel ?? null;
    const insEl = el.closest<HTMLElement>('[data-instruction-id]');
    if (
      hit &&
      hitFrame &&
      !isLockedFrame(hitFrame) &&
      !isPackedShell(hitFrame)
    ) {
      target = 'pieces';
      const cur =
        liveSelection?.kind === 'pieces' &&
        liveSelection.frameId === hit.frameId
          ? liveSelection.ids
          : [];
      if (!cur.includes(hit.id)) {
        const piece = clickTarget(piecesByFrame.get(hit.frameId) ?? [], hit, {
          onEmpty: el === pieceEl,
          deep: false,
        });
        if (
          frameWindowPiece(hitFrame, piecesByFrame.get(hit.frameId) ?? [])
            ?.id === piece.id
        ) {
          target = 'frame';
          if (!selectedFrameIds(liveSelection).includes(hitFrame.id))
            setSelection({ kind: 'frame', id: hitFrame.id });
        } else if (!cur.includes(piece.id))
          setSelection({
            kind: 'pieces',
            frameId: hit.frameId,
            ids: [piece.id],
          });
      }
    } else if (insEl?.dataset.instructionId) {
      target = 'instruction';
      setSelection({ kind: 'instruction', id: insEl.dataset.instructionId });
    } else if (frameId && sketch.frames.some((f) => f.id === frameId)) {
      target = 'frame';
      // A Frame among several selected keeps the group, so the menu acts on all of them.
      if (!selectedFrameIds(liveSelection).includes(frameId))
        setSelection({ kind: 'frame', id: frameId });
    }
    const held = clipboard.current;
    const canPaste =
      held?.kind === 'pieces' ||
      (held?.kind === 'frames' &&
        held.ids.some((id) => sketch.frames.some((f) => f.id === id)));
    // An empty spot with nothing to paste has no menu.
    if (target === 'canvas' && !canPaste) return;
    const pasteFrame = target === 'pieces' ? hitFrame : undefined;
    const intoId = pasteFrame?.id ?? (target === 'frame' ? frameId : null);
    const intoFrame = intoId
      ? sketch.frames.find((f) => f.id === intoId)
      : undefined;
    const c = toCanvas(view, viewportPoint(e).x, viewportPoint(e).y);
    const connected =
      target === 'pieces' || target === 'frame'
        ? connectedViewAt(el, e.clientX, e.clientY)
        : undefined;
    setMenu({
      x: e.clientX,
      y: e.clientY,
      target,
      canPaste,
      connected,
      into: intoFrame
        ? {
            frameId: intoFrame.id,
            at: {
              x: Math.max(0, c.x - intoFrame.x),
              y: Math.max(0, c.y - intoFrame.y),
            },
          }
        : undefined,
    });
  };

  const viewCenter = () =>
    toCanvas(view, viewportSize.w / 2, viewportSize.h / 2);

  /** Which Frame and parent a new Piece goes into: the selected box, the selection's parent, or the chosen Frame. */
  const insertTarget = (): {
    frameId: string;
    parentId: string | null;
  } | null => {
    if (liveSelection?.kind === 'pieces') {
      const p = sketch.pieces.find((x) => x.id === liveSelection.ids[0]);
      if (p)
        return {
          frameId: p.frameId,
          parentId: p.kind === 'box' ? p.id : p.parentId,
        };
    }
    if (liveSelection?.kind === 'frame')
      return { frameId: liveSelection.id, parentId: null };
    if (liveSelection?.kind === 'frames')
      return { frameId: liveSelection.ids[0], parentId: null };
    const frameId = sketch.chosenFrameId ?? sketch.frames[0]?.id;
    return frameId ? { frameId, parentId: null } : null;
  };

  /** Where a new Piece's corner lands: inside the Shell's content region when it has one. */
  const insertCorner = (t: { frameId: string; parentId: string | null }) => {
    const frame = sketch.frames.find((f) => f.id === t.frameId);
    const zone =
      !t.parentId && frame
        ? shellZones(frame).find((z) => CONTENT_ZONES.includes(z.label))
        : undefined;
    return zone ? { x: zone.rect.x + 8, y: zone.rect.y + 8 } : { x: 16, y: 16 };
  };

  const saveSelectionAsComponent = async (
    name: string
  ): Promise<SaveComponentResult> => {
    if (liveSelection?.kind !== 'pieces') return 'failed';
    const draft = componentFromSelection(sketch, liveSelection.ids, name);
    if (!draft || componentTooLarge(draft)) return 'too-large';
    try {
      await componentLib.save(draft);
      setMineSignal((n) => n + 1);
      return 'saved';
    } catch (err) {
      logError('playground.saveComponent', err);
      return 'failed';
    }
  };

  const insertComponent = (c: Pick<SavedComponent, 'pieces'>) => {
    const t = insertTarget();
    if (!t) return;
    let ids: string[] = [];
    commit((s) => {
      const r = placeComponent(s, c, t.frameId, t.parentId, insertCorner(t));
      ids = r.ids;
      return r.sketch;
    });
    if (ids.length) setSelection({ kind: 'pieces', frameId: t.frameId, ids });
  };

  // A widget's own component goes back where the widget draws it when added to that widget's Frame.
  const insertWidgetPart = (c: WidgetPart) => {
    const t = insertTarget();
    const frame = t && sketch.frames.find((f) => f.id === t.frameId);
    if (!t || !frame || widgetPartsKey(frame) !== c.sourceKey)
      return insertComponent(c);
    let ids: string[] = [];
    commit((s) => {
      const r = placeComponent(s, c, t.frameId, null, c.at);
      ids = r.ids;
      return r.sketch;
    });
    if (ids.length) setSelection({ kind: 'pieces', frameId: t.frameId, ids });
  };

  const insertPiece = (spec: NewPiece) => {
    const t = insertTarget();
    if (!t) return;
    let id = '';
    const at = insertCorner(t);
    const parts = addsParts(t.frameId) ? partsFor(t.frameId, spec) : null;
    if (parts) {
      let ids: string[] = [];
      commit((s) => {
        const r = placeComponent(s, parts, t.frameId, t.parentId, at);
        ids = r.ids;
        return r.sketch;
      });
      if (ids.length) setSelection({ kind: 'pieces', frameId: t.frameId, ids });
      return;
    }
    commit((s) => {
      const r = addPiece(s, t.frameId, t.parentId, spec, at);
      id = r.pieceId;
      return r.sketch;
    });
    if (id) setSelection({ kind: 'pieces', frameId: t.frameId, ids: [id] });
  };

  // A gallery tile dropped on a Frame lands centred under the pointer, inside the box it was dropped on.
  /** The Frame and topmost Piece under a point; the Piece is null on an empty spot. */
  const dropTargetAt = (x: number, y: number) => {
    const frame = [...sketch.frames].reverse().find((f) => {
      const r = frameBodies.current.get(f.id)?.getBoundingClientRect();
      return r
        ? x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
        : false;
    });
    if (!frame) return null;
    // Pieces of a locked widget move only with their Frame.
    if (isLockedFrame(frame) || isPackedShell(frame))
      return { frame, piece: undefined, pieceEl: undefined };
    const pieceEl = document
      .elementsFromPoint(x, y)
      .find(
        (el): el is HTMLElement =>
          el instanceof HTMLElement &&
          !!el.dataset.pieceId &&
          sketch.pieces.some(
            (p) => p.id === el.dataset.pieceId && p.frameId === frame.id
          )
      );
    const piece = pieceEl
      ? sketch.pieces.find((p) => p.id === pieceEl.dataset.pieceId)
      : undefined;
    return { frame, piece, pieceEl };
  };
  const onCanvasDragOver = (e: React.DragEvent) => {
    if (
      !e.dataTransfer.types.includes(GALLERY_DRAG_TYPE) &&
      !e.dataTransfer.types.includes(COMPONENT_DRAG_TYPE)
    )
      return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const t = dropTargetAt(e.clientX, e.clientY);
    const id = t?.piece && !holdsPieces(t.piece) ? t.piece.id : null;
    if ((dropReplace?.id ?? null) === id) return;
    const rect =
      id && t
        ? measurePiece(frameBodies.current.get(t.frame.id) ?? null, id, zoom)
        : null;
    setDropReplace(id && t && rect ? { frameId: t.frame.id, id, rect } : null);
  };
  const onCanvasDragLeave = (e: React.DragEvent) => {
    const to = e.relatedTarget;
    if (!(to instanceof Node) || !e.currentTarget.contains(to))
      setDropReplace(null);
  };
  const onCanvasDrop = (e: React.DragEvent) => {
    setDropReplace(null);
    const spec = parseDroppedPiece(e.dataTransfer.getData(GALLERY_DRAG_TYPE));
    const componentId = e.dataTransfer.getData(COMPONENT_DRAG_TYPE);
    const saved =
      (componentId && savedComponents.state === 'ready'
        ? savedComponents.list.find((c) => c.id === componentId)
        : undefined) ?? (componentId ? findWidgetPart(componentId) : undefined);
    if (!spec && !saved) return;
    e.preventDefault();
    const t = dropTargetAt(e.clientX, e.clientY);
    if (!t) return;
    const { frame } = t;
    const body = frameBodies.current.get(frame.id);
    if (!body) return;
    // Dropped on a Piece that holds none: the tile takes its place.
    if (t.piece && !holdsPieces(t.piece)) {
      if (spec) {
        if (!replaceWith(t.piece.id, spec))
          setSelection({
            kind: 'pieces',
            frameId: frame.id,
            ids: [t.piece.id],
          });
      } else if (saved) replaceWithSaved(t.piece.id, saved);
      return;
    }
    const size = spec
      ? buildPiece(spec, {
          id: '',
          frameId: frame.id,
          parentId: null,
          order: 0,
          x: 0,
          y: 0,
        })
      : { w: saved?.w ?? 0, h: saved?.h ?? 0 };
    // A box takes only what fits in it, as a moved Piece does, so a menu hanging past a card isn't cut off by it.
    const dropped = {
      left: e.clientX - (size.w * zoom) / 2,
      top: e.clientY - (size.h * zoom) / 2,
      right: e.clientX + (size.w * zoom) / 2,
      bottom: e.clientY + (size.h * zoom) / 2,
    };
    const fitsIn = (el: HTMLElement) => {
      const b = el.getBoundingClientRect();
      const slack = 1;
      return (
        dropped.left >= b.left - slack &&
        dropped.top >= b.top - slack &&
        dropped.right <= b.right + slack &&
        dropped.bottom <= b.bottom + slack
      );
    };
    let boxEl = t.piece ? t.pieceEl : undefined;
    while (boxEl && !fitsIn(boxEl)) {
      const up = boxEl.parentElement?.closest<HTMLElement>('[data-piece-id]');
      boxEl = up && body.contains(up) ? up : undefined;
    }
    const parentId = boxEl?.dataset.pieceId ?? null;
    const r = (boxEl ?? body).getBoundingClientRect();
    // Children sit inside the parent's border.
    const origin = {
      left: r.left + (boxEl?.clientLeft ?? 0) * zoom,
      top: r.top + (boxEl?.clientTop ?? 0) * zoom,
    };
    const at = {
      x: Math.max(0, (e.clientX - origin.left) / zoom - size.w / 2),
      y: Math.max(0, (e.clientY - origin.top) / zoom - size.h / 2),
    };
    if (!spec) {
      if (!saved) return;
      let ids: string[] = [];
      commit((s) => {
        const r = placeComponent(s, saved, frame.id, parentId, at);
        ids = r.ids;
        return r.sketch;
      });
      if (ids.length) setSelection({ kind: 'pieces', frameId: frame.id, ids });
      return;
    }
    const parts = addsParts(frame.id) ? partsFor(frame.id, spec) : null;
    if (parts) {
      let ids: string[] = [];
      commit((s) => {
        const r = placeComponent(s, parts, frame.id, parentId, at);
        ids = r.ids;
        return r.sketch;
      });
      if (ids.length) setSelection({ kind: 'pieces', frameId: frame.id, ids });
      return;
    }
    let id = '';
    commit((s) => {
      const r = addPiece(s, frame.id, parentId, spec, at);
      id = r.pieceId;
      return r.sketch;
    });
    if (id) setSelection({ kind: 'pieces', frameId: frame.id, ids: [id] });
  };

  const tellClaude = (kind: 'note' | 'arrow') => {
    const frameOf = (id: string) => sketch.frames.find((f) => f.id === id);
    const c = viewCenter();
    let link: { frameId?: string; pieceId?: string } = {};
    let target: { x: number; y: number } | undefined;
    let box: Rect | null = null;
    let outer: Rect | null = null;
    if (liveSelection?.kind === 'frame') {
      const f = frameOf(liveSelection.id);
      if (f) {
        link = { frameId: f.id };
        box = { x: f.x, y: f.y, w: f.w, h: f.h };
        outer = box;
        target = { x: f.x + f.w - 24, y: f.y + 40 };
      }
    } else if (liveSelection?.kind === 'frames') {
      box = unionRect(
        sketch.frames.filter((f) => liveSelection.ids.includes(f.id))
      );
      outer = box;
      if (box) target = { x: box.x + box.w - 24, y: box.y + 40 };
    } else if (liveSelection?.kind === 'pieces') {
      const f = frameOf(liveSelection.frameId);
      const r = selRects.get(liveSelection.ids[0]);
      if (f && r) {
        link = { frameId: f.id, pieceId: liveSelection.ids[0] };
        box = { x: f.x + r.x, y: f.y + r.y, w: r.w, h: r.h };
        outer = { x: f.x, y: f.y, w: f.w, h: f.h };
      }
    }
    // A spot beside what it points at that stays on screen and off the target.
    const v0 = toCanvas(view, 0, 0);
    const v1 = toCanvas(view, viewportSize.w, viewportSize.h);
    const [bw, bh] = kind === 'note' ? [260, 110] : [280, 96];
    const fits = (x: number, y: number) =>
      x >= v0.x + 8 &&
      y >= v0.y + 8 &&
      x + bw <= v1.x - 8 &&
      y + bh <= v1.y - 8;
    let at = { x: c.x - bw / 2, y: c.y - bh / 2 };
    if (box && outer) {
      const cy = box.y + box.h / 2;
      const cx = box.x + box.w / 2;
      const gap = 60;
      // Outside the Frame, lined up with the target.
      const spots = [
        {
          x: outer.x + outer.w + gap,
          y: cy - bh / 2,
          tip: { x: box.x + box.w + 4, y: cy },
        },
        {
          x: cx - bw / 2,
          y: outer.y + outer.h + gap,
          tip: { x: cx, y: box.y + box.h + 4 },
        },
        { x: outer.x - gap - bw, y: cy - bh / 2, tip: { x: box.x - 4, y: cy } },
        {
          x: cx - bw / 2,
          y: outer.y - 28 - gap - bh,
          tip: { x: cx, y: box.y - 4 },
        },
      ];
      const shown = (p: { x: number; y: number }) =>
        Math.max(0, Math.min(p.x + bw, v1.x) - Math.max(p.x, v0.x)) *
        Math.max(0, Math.min(p.y + bh, v1.y) - Math.max(p.y, v0.y));
      const spot =
        spots.find((p) => fits(p.x, p.y)) ??
        [...spots].sort((a, b) => shown(b) - shown(a))[0];
      at = {
        x: Math.max(v0.x + 8, Math.min(spot.x, v1.x - bw - 8)),
        y: Math.max(v0.y + 8, Math.min(spot.y, v1.y - bh - 8)),
      };
      if (liveSelection?.kind === 'pieces')
        target = kind === 'note' ? { x: cx, y: cy } : spot.tip;
      if (kind === 'arrow' && target) {
        // The arrow runs from the spot's far side straight at the target.
        const tip = liveSelection?.kind === 'pieces' ? spot.tip : target;
        const mid = { x: at.x + bw / 2, y: at.y + bh / 2 };
        const len = Math.hypot(tip.x - mid.x, tip.y - mid.y) || 1;
        const reach = Math.max(len, 200);
        target = tip;
        at = {
          x: tip.x - ((tip.x - mid.x) / len) * reach,
          y: tip.y - ((tip.y - mid.y) / len) * reach,
        };
      }
    } else if (kind === 'arrow') {
      at = { x: c.x - 140, y: c.y };
      target = { x: c.x + 140, y: c.y };
    }
    let id = '';
    commit((s) => {
      const res = addInstruction(s, kind, at, link, target);
      id = res.id;
      return res.sketch;
    });
    if (id) {
      setSelection({ kind: 'instruction', id });
      setEditingId(id);
    }
  };

  const zoomTo = (z: number | ((zoom: number) => number)) => {
    const sel = selectionBounds();
    glideTo((v) => {
      const at = zoomFocus(v, viewportSize.w, viewportSize.h, sel);
      return zoomAt(
        v,
        clampZoom(typeof z === 'number' ? z : z(v.zoom)),
        at.x,
        at.y
      );
    });
  };
  const zoomStep = (dir: 1 | -1) => zoomTo((z) => stepZoom(z, dir));

  /** Ctrl+A: the selected layers' siblings, or every Frame. */
  const selectAll = (): Selection => {
    if (liveSelection?.kind === 'pieces') {
      const first = sketch.pieces.find((p) => p.id === liveSelection.ids[0]);
      if (first) {
        const frame = sketch.frames.find((f) => f.id === first.frameId);
        const win = frame && frameWindowPiece(frame, sketch.pieces);
        const ids = sketch.pieces
          .filter(
            (p) =>
              p.frameId === first.frameId &&
              p.parentId === first.parentId &&
              p.id !== win?.id
          )
          .map((p) => p.id);
        return { kind: 'pieces', frameId: first.frameId, ids };
      }
    }
    return framesSelection(sketch.frames.map((f) => f.id));
  };

  /** The selection's box in canvas coordinates, for Zoom to selection. */
  const selectionBounds = (): Rect | null => {
    if (!liveSelection) return null;
    if (liveSelection.kind === 'frames')
      return unionRect(
        sketch.frames.filter((f) => liveSelection.ids.includes(f.id))
      );
    if (liveSelection.kind === 'instruction') {
      const i = sketch.instructions.find((x) => x.id === liveSelection.id);
      if (!i) return null;
      return i.kind === 'arrow'
        ? {
            x: Math.min(i.x, i.toX),
            y: Math.min(i.y, i.toY),
            w: Math.abs(i.toX - i.x),
            h: Math.abs(i.toY - i.y),
          }
        : { x: i.x, y: i.y, w: 240, h: 120 };
    }
    const f = sketch.frames.find(
      (x) =>
        x.id ===
        (liveSelection.kind === 'frame'
          ? liveSelection.id
          : liveSelection.frameId)
    );
    if (!f) return null;
    if (liveSelection.kind === 'frame')
      return { x: f.x, y: f.y, w: f.w, h: f.h };
    const r = unionRect(
      liveSelection.ids.flatMap((id) => {
        const m = selRects.get(id);
        return m ? [m] : [];
      })
    );
    return r ? { ...r, x: r.x + f.x, y: r.y + f.y } : null;
  };
  const zoomToSelection = () => {
    const r = selectionBounds();
    if (!r || viewportSize.w === 0) return;
    glideTo(() => fitView(r, viewportSize.w, viewportSize.h, 64, 2));
  };

  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === 'Alt') setAltDown(true);
    if (e.key === 'Escape' && gesture.current?.type === 'link') {
      gesture.current = null;
      setLinkDrag(null);
      return;
    }
    if (isTyping(e.target)) return;
    // Keys in a format popover, colour picker or the right-click menu belong to it.
    if (
      e.target instanceof Element &&
      e.target.closest('[role="dialog"], [role="menu"]')
    )
      return;
    // Keys pressed while trying a Packed preview belong to the preview.
    if (e.target instanceof Element && e.target.closest('[data-packed]'))
      return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === ' ') {
      const el = e.target as HTMLElement | null;
      if (el?.closest('button, [role], a, select')) return;
      e.preventDefault();
      setSpaceDown(true);
      return;
    }
    if (
      gesture.current &&
      mod &&
      ['z', 'y', 'd', 'c', 'v', 'x', 'a'].includes(e.key.toLowerCase())
    ) {
      e.preventDefault();
      return;
    }
    if (mod && !e.altKey && (e.key === '=' || e.key === '+')) {
      e.preventDefault();
      zoomStep(1);
      return;
    }
    if (mod && !e.altKey && (e.key === '-' || e.key === '_')) {
      e.preventDefault();
      zoomStep(-1);
      return;
    }
    if (mod && !e.altKey && e.key === '0') {
      e.preventDefault();
      zoomTo(1);
      return;
    }
    if (!mod && !e.altKey && e.shiftKey && e.code === 'Digit1') {
      e.preventDefault();
      fit();
      return;
    }
    if (!mod && !e.altKey && e.shiftKey && e.code === 'Digit2') {
      e.preventDefault();
      zoomToSelection();
      return;
    }
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) editor.redo();
      else editor.undo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      editor.redo();
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'c') {
      // Leave a real text selection to the browser's own copy.
      if (window.getSelection()?.isCollapsed === false) return;
      if (copySelection()) e.preventDefault();
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'x') {
      if (window.getSelection()?.isCollapsed === false) return;
      if (cutSelection()) e.preventDefault();
      return;
    }
    if (
      mod &&
      !e.shiftKey &&
      (e.code === 'BracketRight' || e.code === 'BracketLeft')
    ) {
      // Never the browser's Back or Forward while in the editor.
      e.preventDefault();
      const up = e.code === 'BracketRight';
      const move: LayerMove = e.altKey
        ? up
          ? 'front'
          : 'back'
        : up
          ? 'forward'
          : 'backward';
      if (canLayer) layerSelection(move);
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'v') {
      if (pasteClipboard()) e.preventDefault();
      return;
    }
    if (mod && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      duplicateSelection();
      return;
    }
    if (
      e.key === 'Enter' &&
      soleId &&
      sketch.pieces.find((p) => p.id === soleId)?.kind === 'text' &&
      !(
        e.target instanceof Element &&
        e.target.closest('button, [role], a, select')
      )
    ) {
      e.preventDefault();
      setTextEditing({ id: soleId });
      return;
    }
    if (
      e.key === 'Enter' &&
      liveSelection?.kind === 'instruction' &&
      !(
        e.target instanceof Element &&
        e.target.closest('button, [role], a, select')
      )
    ) {
      e.preventDefault();
      setEditingId(liveSelection.id);
      return;
    }
    if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a') {
      // Selects everything on the canvas instead of the page's text.
      e.preventDefault();
      setSelection(selectAll());
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (liveSelection) {
        e.preventDefault();
        deleteSelection();
      }
      return;
    }
    if (e.key === 'Escape' && replacing) {
      setReplacing(null);
      return;
    }
    if (e.key === 'Escape') {
      if (gesture.current?.type === 'marquee') {
        gesture.current = null;
        setMarquee(null);
      }
      setSelection(null);
      return;
    }
    const arrows: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const dir = arrows[e.key];
    if (dir && liveSelection) {
      e.preventDefault();
      const step = e.shiftKey ? 4 : 1;
      const [ax, ay] = [dir[0] * step, dir[1] * step];
      if (liveSelection.kind === 'pieces')
        commit((s) => nudgePieces(s, liveSelection.ids, ax, ay));
      if (liveSelection.kind === 'frame' || liveSelection.kind === 'frames') {
        const ids = selectedFrameIds(liveSelection);
        const from = sketch.frames.filter((f) => ids.includes(f.id));
        commit((s) => moveFrames(s, from, ax, ay));
      }
      if (liveSelection.kind === 'instruction')
        commit((s) =>
          updateInstruction(s, liveSelection.id, (i) =>
            i.kind === 'arrow'
              ? {
                  ...i,
                  x: i.x + ax,
                  y: i.y + ay,
                  toX: i.toX + ax,
                  toY: i.toY + ay,
                }
              : { ...i, x: i.x + ax, y: i.y + ay }
          )
        );
    }
  });

  const onKeyUp = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === ' ') setSpaceDown(false);
    if (e.key === 'Alt') setAltDown(false);
  });

  useEffect(() => {
    const down = (e: KeyboardEvent) => onKeyDown(e);
    const up = (e: KeyboardEvent) => onKeyUp(e);
    const blur = () => {
      setSpaceDown(false);
      setAltDown(false);
      // Left for another app, whose copy should win: drop the held layers. A widget iframe keeps them.
      setTimeout(() => {
        if (!document.hasFocus()) clipboard.current = null;
      }, 0);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, []);

  const onCanvasPointerMove = (e: React.PointerEvent) => {
    if (!altDown) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>(
      '[data-piece-id]'
    );
    setHoverId(el?.dataset.pieceId ?? null);
  };

  // ---- Overlays in canvas coordinates ----

  const selFrame =
    liveSelection?.kind === 'frame'
      ? sketch.frames.find((f) => f.id === liveSelection.id)
      : liveSelection?.kind === 'pieces'
        ? sketch.frames.find((f) => f.id === liveSelection.frameId)
        : undefined;

  const hugs = (id: string): boolean => {
    const p = sketch.pieces.find((q) => q.id === id);
    return p?.kind === 'component' && pieceHugs(p.component);
  };
  const renderHandles = (r: Rect) => (
    <Handles
      rect={r}
      zoom={zoom}
      onHandle={onHandlePointerDown}
      coarse={coarse}
    />
  );
  // Several selected Pieces or Frames resize together from one box around them all.
  const renderGroupHandles = (r: Rect) => (
    <div data-testid="playground-group-box" data-sketch-picture="exclude">
      <div
        aria-hidden
        className="absolute pointer-events-none border-brand-blue-primary"
        style={{
          left: r.x,
          top: r.y,
          width: r.w,
          height: r.h,
          borderWidth: 1 / zoom,
          borderStyle: 'solid',
        }}
      />
      <Handles
        rect={r}
        zoom={zoom}
        onHandle={onGroupHandlePointerDown}
        coarse={coarse}
      />
    </div>
  );

  // A Shell Frame's Packed/Unpacked sits on the canvas once it is packed or selected with Pieces.
  const showShellToggle = (f: SketchFrame) =>
    f.content.kind === 'shell' &&
    (isPackedShell(f) ||
      (selFrame?.id === f.id && (piecesByFrame.get(f.id)?.length ?? 0) > 0));

  // One selected Piece in a Shell Frame can link to another Frame.
  const linkable =
    liveSelection?.kind === 'pieces' &&
    liveSelection.ids.length === 1 &&
    selFrame?.content.kind === 'shell' &&
    selRects.get(liveSelection.ids[0])
      ? sketch.pieces.find((p) => p.id === liveSelection.ids[0])
      : undefined;

  const pieceGroupBox =
    liveSelection?.kind === 'pieces' && liveSelection.ids.length > 1
      ? unionRect(
          topSelected(sketch.pieces, liveSelection.ids).flatMap((id) => {
            const m = selRects.get(id);
            return m ? [m] : [];
          })
        )
      : null;

  const textEdit: TextEdit | null = textEditing && {
    ...textEditing,
    zoom,
    onDone: (id, text, size) => {
      setTextEditing(null);
      if (text === null) return;
      commit((s) => {
        const p = s.pieces.find((q) => q.id === id);
        if (p?.kind !== 'text') return s;
        // The box grows to fit its words, like a Slides text box, and never shrinks.
        const next = updatePiece(s, id, (q) =>
          q.kind === 'text'
            ? {
                ...withNewText(q, text),
                w: isOneLineText(q.style?.wrap) ? Math.max(q.w, size.w) : q.w,
                h: Math.max(q.h, size.h),
              }
            : q
        );
        return growToFit(next, p.parentId);
      });
    },
  };
  // While words are typed, the box draws its own outline as it grows.
  const pieceOverlay =
    liveSelection?.kind === 'pieces' && selFrame && !textEditing ? (
      <div
        className="absolute"
        data-sketch-picture="exclude"
        style={{ left: selFrame.x, top: selFrame.y }}
      >
        {liveSelection.ids.map((id) => {
          const r = selRects.get(id);
          if (!r) return null;
          return (
            <div
              key={id}
              aria-hidden
              className="absolute pointer-events-none border-brand-blue-primary"
              style={{
                left: r.x,
                top: r.y,
                width: r.w,
                height: r.h,
                borderWidth: 1.5 / zoom,
                borderStyle: 'solid',
              }}
            />
          );
        })}
        {liveSelection.ids.length === 1 &&
          selRects.get(liveSelection.ids[0]) &&
          !hugs(liveSelection.ids[0]) &&
          renderHandles(selRects.get(liveSelection.ids[0]) as Rect)}
        {pieceGroupBox && renderGroupHandles(pieceGroupBox)}
        {linkable && (
          <LinkHandle
            rect={selRects.get(linkable.id) as Rect}
            zoom={zoom}
            linked={!!linkable.link}
            onPointerDown={(e) => onLinkPointerDown(e, linkable)}
          />
        )}
        {altDown &&
          hoverId &&
          liveSelection.ids.length === 1 &&
          hoverId !== liveSelection.ids[0] && (
            <MeasureMarks
              a={selRects.get(liveSelection.ids[0])}
              b={selRects.get(`hover:${hoverId}`)}
              zoom={zoom}
            />
          )}
      </div>
    ) : null;

  const framesGroupBox =
    liveSelection?.kind === 'frames'
      ? unionRect(sketch.frames.filter((f) => liveSelection.ids.includes(f.id)))
      : null;
  const frameHandles =
    liveSelection?.kind === 'frame' && selFrame ? (
      <div className="absolute" style={{ left: 0, top: 0 }}>
        {renderHandles({
          x: selFrame.x,
          y: selFrame.y,
          w: selFrame.w,
          h: selFrame.h,
        })}
      </div>
    ) : framesGroupBox ? (
      <div className="absolute" style={{ left: 0, top: 0 }}>
        {renderGroupHandles(framesGroupBox)}
      </div>
    ) : null;

  const dropFrame = dropReplace
    ? sketch.frames.find((f) => f.id === dropReplace.frameId)
    : undefined;
  const dropOverlay =
    dropReplace && dropFrame ? (
      <div
        aria-hidden
        data-sketch-picture="exclude"
        data-testid="playground-drop-replace"
        className="absolute pointer-events-none border-brand-blue-primary bg-brand-blue-primary/10"
        style={{
          left: dropFrame.x + dropReplace.rect.x,
          top: dropFrame.y + dropReplace.rect.y,
          width: dropReplace.rect.w,
          height: dropReplace.rect.h,
          borderWidth: 2 / zoom,
          borderStyle: 'dashed',
        }}
      >
        <span
          className="absolute left-0 bottom-full whitespace-nowrap bg-brand-blue-primary font-semibold text-white"
          style={{
            fontSize: 11 / zoom,
            padding: `${1 / zoom}px ${5 / zoom}px`,
            marginBottom: 2 / zoom,
            borderRadius: 3 / zoom,
          }}
        >
          Replace
        </span>
      </div>
    ) : null;

  const guideFrame = guides?.frameId
    ? sketch.frames.find((f) => f.id === guides.frameId)
    : undefined;
  const guideOrigin = guides
    ? guides.frameId === null
      ? { x: 0, y: 0 }
      : guideFrame
        ? { x: guideFrame.x, y: guideFrame.y }
        : null
    : null;
  const rulerOrigin = selFrame
    ? { x: selFrame.x, y: selFrame.y }
    : { x: 0, y: 0 };
  const rulerSelection: Rect | null =
    liveSelection?.kind === 'frames'
      ? unionRect(sketch.frames.filter((f) => liveSelection.ids.includes(f.id)))
      : liveSelection?.kind === 'frame' && selFrame
        ? { x: selFrame.x, y: selFrame.y, w: selFrame.w, h: selFrame.h }
        : liveSelection?.kind === 'pieces' && selFrame
          ? (() => {
              const r = unionRect(
                liveSelection.ids.flatMap((id) => {
                  const m = selRects.get(id);
                  return m ? [m] : [];
                })
              );
              return r
                ? { ...r, x: r.x + selFrame.x, y: r.y + selFrame.y }
                : null;
            })()
          : null;

  const canvasAids: CanvasAidsProps = {
    compact: narrow,
    zoom,
    showGrid,
    showRulers,
    showLinks,
    snapOn,
    onToggleGrid: () => setShowGrid((v) => !v),
    onToggleRulers: () => setShowRulers((v) => !v),
    onToggleLinks: () => setShowLinks((v) => !v),
    onToggleSnap: () => setSnapOn((v) => !v),
    onZoomIn: () => zoomStep(1),
    onZoomOut: () => zoomStep(-1),
    onZoomTo: zoomTo,
    onZoomToSelection: liveSelection ? zoomToSelection : undefined,
    onFit: fit,
  };
  const selectedFrame =
    liveSelection?.kind === 'frame'
      ? sketch.frames.find((f) => f.id === liveSelection.id)
      : undefined;

  const formatControls = (
    <>
      {selectedFrame && (
        <FrameFormatControls
          key={selectedFrame.id}
          sketch={sketch}
          frame={selectedFrame}
          commit={commit}
        />
      )}
      <PieceFormatControls
        sketch={sketch}
        selection={liveSelection}
        commit={commit}
        onDelete={deleteSelection}
        onDuplicate={duplicateSelection}
        onSaveComponent={saveSelectionAsComponent}
        onEditPieces={takeApart}
        onAlign={(edge: AlignEdge) =>
          commit((s) => alignPieces(s, selectedPieceIds, edge))
        }
        onDistribute={(axis) =>
          commit((s) => distributePieces(s, selectedPieceIds, axis))
        }
      />
    </>
  );

  return (
    <div className="flex h-screen [height:100dvh] flex-col bg-slate-100 text-slate-900">
      <PlaygroundToolbar
        editor={editor}
        sketch={sketch}
        onTellClaude={tellClaude}
        onFrameAdded={(id) => setSelection({ kind: 'frame', id })}
        frameArea={() => {
          const el = viewportRef.current;
          if (!el) return null;
          const a = toCanvas(view, 0, 0);
          return {
            rect: {
              ...a,
              w: el.clientWidth / zoom,
              h: el.clientHeight / zoom,
            },
            zoom,
          };
        }}
      />
      <div className="relative flex min-h-0 flex-1">
        {narrow ? (
          <PlaygroundPhoneBar
            sketch={sketch}
            selection={liveSelection}
            onSelect={(sel) => {
              if (!sel) setAddMode(false);
              setSelection(sel);
            }}
            selectMore={addMode && !!liveSelection}
            onSelectMore={() => setAddMode((on) => !on)}
            canPaste={canPaste}
            onCopy={copySelection}
            onPaste={() => pasteClipboard()}
            onDuplicate={() => {
              if (liveSelection?.kind !== 'frame') return duplicateSelection();
              let id = '';
              commit((s) => {
                const r = duplicateFrame(s, liveSelection.id);
                id = r.frameId;
                return r.sketch;
              });
              if (id) setSelection({ kind: 'frame', id });
            }}
            onDelete={deleteSelection}
            onAdd={insertPiece}
            canAdd={sketch.frames.length > 0}
            components={savedComponents}
            onAddComponent={insertComponent}
            onRemoveComponent={componentLib.remove}
            mineSignal={mineSignal}
            canvasAids={canvasAids}
            settings={formatControls}
          />
        ) : (
          <PlaygroundLeftPanel
            sketch={sketch}
            selection={liveSelection}
            onSelect={setSelection}
            onAdd={insertPiece}
            canAdd={sketch.frames.length > 0}
            components={savedComponents}
            onAddComponent={(c) =>
              replaceMode && replacing
                ? replaceWithSaved(replacing.id, c)
                : insertComponent(c)
            }
            onRemoveComponent={componentLib.remove}
            onAddWidgetPart={(c) =>
              replaceMode && replacing
                ? replaceWithSaved(replacing.id, c)
                : insertWidgetPart(c)
            }
            mineSignal={mineSignal}
            replacing={replaceMode}
          />
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          {!narrow && (
            <div
              className="flex h-12 shrink-0 items-center gap-3 whitespace-nowrap border-b border-slate-200 bg-white px-3"
              data-testid="playground-format-bar"
            >
              <FormatRow>{formatControls}</FormatRow>
              <div className="flex shrink-0 items-center gap-1 border-l border-slate-200 pl-2">
                <CanvasAids {...canvasAids} />
              </div>
            </div>
          )}
          <div
            ref={viewportRef}
            className={`relative min-h-0 min-w-0 flex-1 touch-none overflow-hidden select-none [-webkit-touch-callout:none] ${
              panning ? 'cursor-grabbing' : spaceDown ? 'cursor-grab' : ''
            }`}
            onPointerDownCapture={onViewportPointerDownCapture}
            onPointerDown={onViewportPointerDown}
            onPointerMove={onCanvasPointerMove}
            onContextMenuCapture={onViewportContextMenuCapture}
            // Typing near an edge must not scroll the canvas out from under the view.
            onScroll={(e) => {
              e.currentTarget.scrollTop = 0;
              e.currentTarget.scrollLeft = 0;
            }}
            onDragOver={onCanvasDragOver}
            onDragLeave={onCanvasDragLeave}
            onDrop={onCanvasDrop}
            onContextMenu={(e) => {
              onCanvasContextMenu(e);
              onViewportContextMenu(e);
            }}
            data-testid="playground-canvas"
          >
            <div
              className="absolute left-0 top-0 origin-top-left"
              style={{
                // Whole pixels, so Unpacked text lands on the same pixel grid the widget's iframe snaps to.
                transform: `translate(${Math.round(view.x)}px, ${Math.round(view.y)}px) scale(${zoom})`,
              }}
            >
              <TextEditContext.Provider value={textEdit}>
                {sketch.frames.map((f) => (
                  <FrameView
                    key={f.id}
                    frame={f}
                    pieces={piecesByFrame.get(f.id) ?? []}
                    zoom={zoom}
                    selected={selectedFrameIds(liveSelection).includes(f.id)}
                    holdsSelection={
                      liveSelection?.kind === 'pieces' &&
                      liveSelection.frameId === f.id
                    }
                    chosen={sketch.chosenFrameId === f.id}
                    showGrid={showGrid}
                    bodyRef={(el) => {
                      if (el) frameBodies.current.set(f.id, el);
                      else frameBodies.current.delete(f.id);
                    }}
                    onFramePointerDown={onFramePointerDown}
                    onPiecePointerDown={onPiecePointerDown}
                    onPieceHover={() => undefined}
                    onComponentProps={(id, props) =>
                      commit((s) =>
                        updatePiece(s, id, (p) =>
                          p.kind === 'component' ? { ...p, props } : p
                        )
                      )
                    }
                    onRename={(name) =>
                      commit((s) => updateFrame(s, f.id, { name }))
                    }
                    labelRoom={labelRoom(sketch.frames, f, zoom)}
                    onPressWidget={() => {
                      if (!selectedFrameIds(liveSelection).includes(f.id))
                        setSelection({ kind: 'frame', id: f.id });
                    }}
                    floatingBar={
                      selectedFrame?.id === f.id ? (
                        <>
                          <FrameCanvasBar
                            sketch={sketch}
                            frame={f}
                            commit={commit}
                            onDuplicated={(id) =>
                              setSelection({ kind: 'frame', id })
                            }
                            onDelete={deleteSelection}
                            live={packedNav[f.id]?.live === true}
                          />
                        </>
                      ) : undefined
                    }
                    labelExtra={
                      f.content.kind === 'widget' || showShellToggle(f) ? (
                        <>
                          {selectedFrame?.id !== f.id && (
                            <FramePackToggle
                              frame={f}
                              commit={commit}
                              compact
                              live={packedNav[f.id]?.live === true}
                            />
                          )}
                          {isPackedPreview(f) && (
                            <PackedCrumb
                              frame={f}
                              frames={sketch.frames}
                              nav={packedNav[f.id]}
                              onRestart={() =>
                                setPackedNav((m) => {
                                  const next = { ...m };
                                  delete next[f.id];
                                  return next;
                                })
                              }
                            />
                          )}
                        </>
                      ) : null
                    }
                    packedView={
                      isPackedPreview(f) ? (
                        <PreviewFrame
                          frame={f}
                          frames={sketch.frames}
                          piecesByFrame={piecesByFrame}
                          zoom={zoom}
                          nav={packedNav[f.id] ?? { page: f.id, overlay: null }}
                          onNav={(nav) =>
                            setPackedNav((m) => {
                              const { [f.id]: _gone, ...rest } = m;
                              // Back at its own view, the Frame needs no entry.
                              return nav.page === f.id &&
                                !nav.overlay &&
                                !nav.live
                                ? rest
                                : { ...rest, [f.id]: nav };
                            })
                          }
                          onSelect={() =>
                            setSelection({ kind: 'frame', id: f.id })
                          }
                          panning={spaceDown}
                        />
                      ) : undefined
                    }
                    onPieceDoubleClick={(p, e) => {
                      setSelection({
                        kind: 'pieces',
                        frameId: p.frameId,
                        ids: [p.id],
                      });
                      if (p.kind === 'text')
                        setTextEditing({
                          id: p.id,
                          at: { x: e.clientX, y: e.clientY },
                        });
                    }}
                  />
                ))}
              </TextEditContext.Provider>
              {/* Selection, guides, links and notes stay above Frames lifted for hanging layers. */}
              <div className="absolute left-0 top-0" style={{ zIndex: 3 }}>
                {guides && guideOrigin && (
                  <div
                    className="absolute pointer-events-none"
                    data-sketch-picture="exclude"
                    style={{ left: guideOrigin.x, top: guideOrigin.y }}
                  >
                    <GuideMarks
                      guides={guides.guides ?? EMPTY_GUIDES}
                      zoom={zoom}
                    />
                  </div>
                )}
                <LinkLayer
                  sketch={sketch}
                  pieceIds={linkIds}
                  zoom={zoom}
                  drag={linkDrag}
                  sources={linkRects.map}
                />
                {pieceOverlay}
                {frameHandles}
                {dropOverlay}
                {marquee && (
                  <div
                    aria-hidden
                    data-sketch-picture="exclude"
                    data-testid="playground-marquee"
                    className="absolute pointer-events-none border-brand-blue-primary bg-brand-blue-primary/10"
                    style={{
                      left: marquee.x,
                      top: marquee.y,
                      width: marquee.w,
                      height: marquee.h,
                      borderWidth: 1 / zoom,
                      borderStyle: 'solid',
                    }}
                  />
                )}
                <InstructionsLayer
                  instructions={sketch.instructions}
                  selectedId={
                    liveSelection?.kind === 'instruction'
                      ? liveSelection.id
                      : null
                  }
                  editingId={editingId}
                  zoom={zoom}
                  onPointerDown={onInstructionPointerDown}
                  onTextChange={(id, text) =>
                    commit((s) =>
                      updateInstruction(s, id, (i) => ({ ...i, text }))
                    )
                  }
                  onEdit={setEditingId}
                />
              </div>
            </div>
            {showRulers && (
              <Rulers
                view={view}
                width={viewportSize.w}
                height={viewportSize.h}
                origin={rulerOrigin}
                frames={sketch.frames}
                selection={rulerSelection}
              />
            )}
          </div>
        </div>
      </div>
      {menu && (
        <PlaygroundContextMenu
          position={menu}
          groups={contextGroups(menu.target, {
            canReplace:
              liveSelection?.kind === 'pieces' &&
              liveSelection.ids.length === 1,
            canLayer,
            canOpenView: !!menu.connected,
          })}
          canPaste={menu.canPaste}
          onAction={onMenuAction}
          onClose={closeMenu}
        />
      )}
    </div>
  );
};
