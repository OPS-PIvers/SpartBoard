/**
 * AnnotationOverlay — the app-level "draw over the whole dashboard" surface.
 *
 * Pagination is intentionally NOT supported here (Phase 2 PR 2.3 decision).
 * Annotations are a single ink layer that persists with its board until
 * trashed; they are notes across widgets, not a document. The DrawingWidget owns
 * the multi-page document model (`DrawingConfig.pages[]`); the overlay
 * deliberately diverges and continues to store a flat `objects[]` on
 * `dashboard.annotationOverlay`. The shared `useDrawingCanvas` /
 * `useSelection` / `useImageInsertion` hooks are page-agnostic, so the
 * overlay reuses them directly without any page-awareness.
 *
 * If you find yourself adding `pages`, `currentPage`, or anything resembling
 * page navigation to this file, stop and reconsider — the design decision
 * lives in docs/superpowers/specs/2026-05-24-whiteboard-phase-2-design.md
 * (§"AnnotationOverlay parity").
 */
import React, {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { toPng } from 'html-to-image';
import {
  ArrowRight,
  Camera,
  Circle,
  Eraser,
  HardDriveUpload,
  ImagePlus,
  MousePointer2,
  Pencil,
  Slash,
  Square,
  Trash2,
  Type,
  TypeOutline,
  Redo2,
  Undo2,
  X,
} from 'lucide-react';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import { useDialog } from '@/context/useDialog';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { useDrawingCanvas } from '@/components/widgets/DrawingWidget/useDrawingCanvas';
import {
  TextEditorOverlay,
  TextEditorHandle,
} from '@/components/widgets/DrawingWidget/TextEditorOverlay';
import {
  useImageInsertion,
  INSERT_MAX_BYTES,
} from '@/components/widgets/DrawingWidget/useImageInsertion';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';
import { useSelection } from '@/components/widgets/DrawingWidget/useSelection';
import {
  hitTestInk,
  hitTestObject,
} from '@/components/widgets/DrawingWidget/hitTest';
import { applyTextWrapOnResize } from '@/components/widgets/DrawingWidget/renderers/text';
import { Button } from '@/components/common/Button';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { PenColorSwatches } from '@/components/common/PenColorSwatches';
import { extractTextWithGemini } from '@/utils/ai';
import { isEscapeFromWidgetInput } from '@/utils/domHelpers';
import {
  getLocalIsoDate,
  getLocalTimestampForFilename,
} from '@/utils/localDate';
import {
  DrawableObject,
  ImageObject,
  ShapeTool,
  TextConfig,
  TextObject,
} from '@/types';
import { DRAWING_DEFAULTS } from '@/components/widgets/DrawingWidget/constants';
import { STANDARD_COLORS } from '@/config/colors';
import { Z_INDEX } from '@/config/zIndex';
import { snapshotFontEmbedCss } from '@/components/tours/snapshotFonts';
import { getAnnotationWorldRect } from '@/utils/annotationSize';
import { nextZ } from '@/utils/migrateDrawingConfig';

const TOOL_BUTTONS: ReadonlyArray<{
  tool: ShapeTool;
  Icon: React.ComponentType<{ className?: string }>;
  label: string;
}> = [
  { tool: 'select', Icon: MousePointer2, label: 'Select' },
  { tool: 'text', Icon: TypeOutline, label: 'Text' },
  { tool: 'pen', Icon: Pencil, label: 'Pen' },
  { tool: 'eraser', Icon: Eraser, label: 'Eraser' },
  { tool: 'line', Icon: Slash, label: 'Line' },
  { tool: 'arrow', Icon: ArrowRight, label: 'Arrow' },
  { tool: 'rect', Icon: Square, label: 'Rectangle' },
  { tool: 'ellipse', Icon: Circle, label: 'Ellipse' },
];

const FALLBACK_ANNOTATION_STATE: {
  objects: DrawableObject[];
  color: string;
  width: number;
  activeTool: ShapeTool;
  shapeFill: boolean;
} = {
  objects: [],
  color: STANDARD_COLORS.slate,
  width: DRAWING_DEFAULTS.WIDTH,
  activeTool: DRAWING_DEFAULTS.ACTIVE_TOOL,
  shapeFill: DRAWING_DEFAULTS.SHAPE_FILL,
};

// Horizontal room the fixed Sidebar pill needs at top-left (344px) before the
// toolbar may start, capped at 40vw so it does not crush the bar on phones; the
// bar keeps at least 60vw. Re-centering on the viewport instead put it back
// under the pill on 1440-1728px screens. Literal classes so Tailwind sees them.
const TOOLBAR_INSET_CLASS = 'left-[min(344px,40vw)] right-4';
const TOOLBAR_MAX_WIDTH_CLASS = 'max-w-[max(60vw,calc(100vw-360px))]';

// Board surfaces painted below the ink layer; chrome lifted above it (Dock, toolbar, drawer) never routes to ink.
const isBoardBeneathInk = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  (target.id === 'dashboard-root' ||
    !!target.closest('#dashboard-zoom-surface, [data-board-background]'));

/**
 * Full-screen annotation overlay — NOT a widget.
 *
 * The canvas renders inside `#dashboard-ink-layer` so ink shares the
 * widgets' pan/zoom camera and stores board coordinates. The toolbar and
 * text editor portal into `#dashboard-root` (fixed, centred in the room left
 * beside the Sidebar pill) so they stay outside the transform. No dimming
 * layer; the Dock stays available.
 */
export const AnnotationOverlay: React.FC = () => {
  const { t } = useTranslation();
  const dashboard = useDashboard();
  const {
    annotationActive,
    closeAnnotation,
    updateAnnotationState,
    addAnnotationObject,
    updateAnnotationObject,
    removeAnnotationObject,
    undoAnnotation,
    redoAnnotation,
    canUndoAnnotation,
    canRedoAnnotation,
    clearAnnotation,
    activeDashboard,
    addToast,
    updateWidget,
    addWidget,
    isActiveBoardReadOnly,
  } = dashboard;
  // Defensive fallback — older mock contexts (e.g. in unit tests) may omit
  // annotationState; provide sensible defaults so this component never throws.
  const annotationState =
    dashboard.annotationState ?? FALLBACK_ANNOTATION_STATE;
  // Viewer (View-Only participant) renders strokes only — no toolbar, no
  // pen interaction. The host's strokes flow in via the dashboard's
  // `annotationOverlay` field through the live-share mirror.
  const isReadOnly = !!isActiveBoardReadOnly;
  // Interactive = local user has the toolbar open on a writable board.
  const interactive = annotationActive && !isReadOnly;
  const { canAccessFeature } = useAuth();
  // Select tool: the canvas lets clicks through and only exact ink is grabbed.
  const clickThrough = canAccessFeature('annotation-click-through');
  const cursorMode =
    clickThrough && interactive && annotationState.activeTool === 'select';
  // Show overlay either when the local user opened it, OR when remote
  // strokes exist on the active dashboard (so viewers see incoming strokes
  // even without ever clicking the pencil).
  const hasRemoteStrokes = (annotationState.objects?.length ?? 0) > 0;
  const shouldRender = annotationActive || hasRemoteStrokes;
  const unifiedPicker = canAccessFeature('unified-image-picker');
  const { showConfirm } = useDialog();
  const { saveDrawingToDrive, isConnected: isDriveConnected } =
    useGoogleDrive();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  // Canvas lives in the dedicated ink layer beside the zoom surface; falls
  // back to the surface, then the root, when an older shell lacks it.
  const [canvasTarget, setCanvasTarget] = useState<HTMLElement | null>(null);
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));
  const [isBusy, setIsBusy] = useState<null | 'download' | 'drive' | 'ocr'>(
    null
  );
  // Text editing — local state, mirrors the widget's pattern. Not part of
  // the shared `annotationState` because edits are local-only by design (per
  // the "Live-share interaction" section of the Phase 2 design spec). We
  // keep the in-flight TextObject in state until commit so a freshly spawned
  // (empty) text never reaches the shared overlay objects array.
  const [editingText, setEditingText] = useState<TextObject | null>(null);
  const editingTextRef = useRef<TextObject | null>(null);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  editingTextRef.current = editingText;
  const textEditorRef = useRef<TextEditorHandle | null>(null);
  const [canvasRect, setCanvasRect] = useState<DOMRect | null>(null);
  // The canvas moves with the board camera, so the editor has to re-measure on
  // zoom and on pan. Pan lives outside context (DashboardView owns it and
  // announces it as `board-pan`), so it is tracked by event, not by dep.
  useEffect(() => {
    if (!editingText) return undefined;
    const measure = () => {
      const node = canvasRef.current;
      if (node) setCanvasRect(node.getBoundingClientRect());
    };
    measure();
    window.addEventListener('board-pan', measure);
    return () => window.removeEventListener('board-pan', measure);
  }, [editingText, viewport.width, viewport.height, dashboard.zoom]);

  // Locate the dashboard root portal target (waits for mount if needed)
  useEffect(() => {
    if (!shouldRender) return;
    const findTarget = () => {
      const target = document.getElementById('dashboard-root');
      if (target) {
        setPortalTarget(target);
        setCanvasTarget(
          document.getElementById('dashboard-ink-layer') ??
            document.getElementById('dashboard-zoom-surface') ??
            target
        );
        return true;
      }
      return false;
    };
    if (findTarget()) return undefined;
    const observer = new MutationObserver(() => {
      if (findTarget()) observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [shouldRender]);

  // Track viewport size for canvas resolution. Syncs on attach as well as on
  // resize: a window resized while the board held no ink left this state at
  // its mount-time value, so the world rect was stale on the first stroke.
  useEffect(() => {
    if (!shouldRender) return undefined;
    const handleResize = () =>
      setViewport((prev) =>
        prev.width === window.innerWidth && prev.height === window.innerHeight
          ? prev
          : { width: window.innerWidth, height: window.innerHeight }
      );
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [shouldRender]);

  // Flush any open text edit before the toolbar goes away so Exit and
  // Escape never drop unsaved content.
  const exitAnnotation = useCallback(() => {
    textEditorRef.current?.commit();
    closeAnnotation();
  }, [closeAnnotation]);

  // Escape exits. A focused TextEditorOverlay stops propagation on its own
  // keydown, so Escape inside the editor cancels the edit and never reaches
  // here; an unfocused-but-open editor is flushed by exitAnnotation.
  useEffect(() => {
    if (!interactive) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isEscapeFromWidgetInput(e)) exitAnnotation();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [interactive, exitAnnotation]);

  // Trash wipes ink that may be days old and mirrored to viewers: confirm.
  const handleClear = useCallback(async () => {
    const ok = await showConfirm(t('annotation.clearConfirmBody'), {
      title: t('annotation.clearConfirmTitle'),
      variant: 'danger',
      confirmLabel: t('annotation.clearConfirmAction'),
    });
    if (ok) clearAnnotation();
  }, [showConfirm, clearAnnotation, t]);

  // The canvas covers the whole world rect, not the viewport: at ZOOM_MIN the
  // zoom surface shows the entire world, so a viewport-sized canvas would
  // leave the outer band un-inkable and passing through to the widgets.
  const worldRect = useMemo(
    () => getAnnotationWorldRect(viewport.width, viewport.height),
    [viewport.width, viewport.height]
  );

  // Internal resolution = the canvas the ink was authored on; the browser
  // scales that bitmap into the world-rect CSS box and the pointer helpers'
  // getBoundingClientRect ratio maps clicks back into it, so ink drawn on a
  // laptop lands proportionally on a projector. Zero until `canvasTarget`
  // resolves — the canvas mounts a render after the size/draw effect first
  // ran, so without that transition persisted ink would never paint on load.
  const canvasSize = useMemo(
    () =>
      canvasTarget
        ? {
            width: annotationState.canvasWidth ?? worldRect.width,
            height: annotationState.canvasHeight ?? worldRect.height,
          }
        : { width: 0, height: 0 },
    [
      canvasTarget,
      annotationState.canvasWidth,
      annotationState.canvasHeight,
      worldRect,
    ]
  );

  // Tell the write path which canvas the ink is being authored on. Without
  // this the stamp was recomputed from `window` at write time and could
  // disagree with the backing store the stroke was actually drawn into.
  const reportAnnotationCanvasSize = dashboard.reportAnnotationCanvasSize;
  useEffect(() => {
    if (!reportAnnotationCanvasSize) return undefined;
    if (canvasSize.width <= 0 || canvasSize.height <= 0) return undefined;
    reportAnnotationCanvasSize(canvasSize);
    return () => reportAnnotationCanvasSize(null);
  }, [reportAnnotationCanvasSize, canvasSize]);

  const handleTextSpawn = useCallback((obj: TextObject) => {
    // Clicking away from an open editor only commits it (the blur that
    // follows this pointer-down does the work); the next click spawns.
    if (editingTextRef.current) return;
    // Hold the empty TextObject in local state until commit. Skipping the
    // persist-then-edit round-trip means a cancelled spawn never reaches
    // the live-share mirror.
    setEditingText(obj);
  }, []);

  const commitTextEdit = useCallback(
    (next: TextObject) => {
      const existing = annotationState.objects.find((o) => o.id === next.id);
      const isEmpty = next.content.trim() === '';
      if (existing) {
        if (isEmpty) {
          // Re-edit erased to empty → remove the existing object.
          removeAnnotationObject(existing.id);
        } else {
          // Re-edit: replace in place via the shared objects path. A refused
          // write (size cap) keeps the editor open so the typed text isn't
          // silently discarded.
          const replaced = annotationState.objects.map((o) =>
            o.id === next.id ? next : o
          );
          if (!updateAnnotationState({ objects: replaced })) return;
        }
      } else if (!isEmpty) {
        // First commit of a freshly spawned object — append via the
        // standard add path so it picks up authorUid stamping for the
        // per-author undo logic.
        if (!addAnnotationObject(next)) return;
      }
      // Fresh spawn + empty falls through with no write — the unsaved local
      // object simply vanishes when we clear editingText below. Only clear
      // if this commit is for the editor still open (not a superseded one).
      setEditingText((prev) => (prev && prev.id !== next.id ? prev : null));
    },
    [
      addAnnotationObject,
      annotationState.objects,
      removeAnnotationObject,
      updateAnnotationState,
    ]
  );

  // Explicit Escape cancel: discard editor content and leave the persisted
  // object untouched. Fresh spawns disappear (never persisted), existing
  // objects keep their pre-edit content.
  const cancelTextEdit = useCallback(() => {
    setEditingText(null);
  }, []);

  // Image insertion parity with DrawingWidget. Inserted images persist with
  // the board's ink until the teacher trashes the annotation layer.
  const handleImageReady = useCallback(
    ({
      src,
      x,
      y,
      w,
      h,
    }: {
      src: string;
      x: number;
      y: number;
      w: number;
      h: number;
    }) => {
      const obj: ImageObject = {
        id: crypto.randomUUID(),
        kind: 'image',
        z: nextZ(annotationState.objects),
        x,
        y,
        w,
        h,
        src,
      };
      addAnnotationObject(obj);
    },
    [addAnnotationObject, annotationState.objects]
  );

  const {
    openPicker: openImagePicker,
    fileInputProps,
    handleNativePaste: handleImageNativePaste,
    handleDrop: handleImageDrop,
    handleDragOver: handleImageDragOver,
    isUploading: isUploadingImage,
    pickerUpload,
  } = useImageInsertion({
    canvasRef,
    onImageReady: handleImageReady,
  });

  // Window-level paste listener for the overlay. The overlay's canvas is not
  // focusable so React's `onPaste` can't reliably reach it; we listen at the
  // window during interactive sessions and stop propagation on consume so
  // Dock's smart-paste handler doesn't open a duplicate picker.
  useEffect(() => {
    const isInteractive = annotationActive && !isReadOnly;
    if (!isInteractive) return undefined;
    window.addEventListener('paste', handleImageNativePaste, true);
    return () =>
      window.removeEventListener('paste', handleImageNativePaste, true);
  }, [annotationActive, isReadOnly, handleImageNativePaste]);

  // Selection preview is local-only — never written to the shared overlay
  // state. The single commit lands on pointer-up via updateAnnotationObject.
  // (Per the spec's "Live-share interaction" section, the host's selection
  // chrome is intentionally local — viewers do not see it.)
  const [previewObject, setPreviewObject] = useState<DrawableObject | null>(
    null
  );

  const handleTransformPreview = useCallback((next: DrawableObject) => {
    setPreviewObject(next);
  }, []);

  const handleTransformCommit = useCallback(
    // The overlay does NOT use the widget's command stack (see the
    // long-form comment on the Undo/Redo buttons below for why) — it just
    // ignores the `before` snapshot Wave 5 added to the signature.
    (next: DrawableObject, before: DrawableObject) => {
      setPreviewObject(null);
      updateAnnotationObject(applyTextWrapOnResize(next, before));
    },
    [updateAnnotationObject]
  );

  const {
    selectedId,
    selectedObject,
    transformState,
    handleSelectPointerDown,
    handleSelectPointerMove,
    handleSelectPointerUp,
    hitsSelectable,
    cancelTransform,
    handleKeyDown: handleSelectKeyDown,
    clearSelection,
  } = useSelection({
    objects: annotationState.objects,
    activeTool: annotationState.activeTool,
    onTransformPreview: handleTransformPreview,
    onTransformCommit: handleTransformCommit,
    onRemoveObject: removeAnnotationObject,
    canvasRef,
    exactInk: clickThrough,
  });

  useEffect(() => {
    if (annotationState.activeTool !== 'select') clearSelection();
  }, [annotationState.activeTool, clearSelection]);

  const { handleStart, handleMove, handleEnd } = useDrawingCanvas({
    canvasRef,
    color: annotationState.color,
    width: annotationState.width,
    objects: annotationState.objects,
    onObjectComplete: addAnnotationObject,
    onTextSpawn: handleTextSpawn,
    canvasSize,
    nextZ: nextZ(annotationState.objects),
    activeTool: annotationState.activeTool,
    shapeFill: annotationState.shapeFill,
    selectedObject,
    transformState: transformState ? { active: true } : null,
    previewObject,
  });

  const clientToCanvas = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
      const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
      return {
        x: (clientX - rect.left) * scaleX,
        y: (clientY - rect.top) * scaleY,
      };
    },
    []
  );

  // Flag off: the select tool still captures the whole screen on the canvas.
  const getCanvasPos = (e: React.PointerEvent) =>
    clientToCanvas(e.clientX, e.clientY) ?? { x: 0, y: 0 };
  const handlePointerDown = (e: React.PointerEvent) =>
    annotationState.activeTool === 'select'
      ? handleSelectPointerDown(e, getCanvasPos(e))
      : handleStart(e);
  const handlePointerMove = (e: React.PointerEvent) =>
    annotationState.activeTool === 'select'
      ? handleSelectPointerMove(e, getCanvasPos(e))
      : handleMove(e);
  const handlePointerUp = (e: React.PointerEvent) =>
    annotationState.activeTool === 'select'
      ? handleSelectPointerUp(e, getCanvasPos(e))
      : handleEnd();

  // Cursor mode: window-level pointer-downs are kept only when they land on ink or selection chrome.
  const selectGestureRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const stopEvent = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const routePointerDown = useEffectEvent((e: PointerEvent) => {
    suppressClickRef.current = false;
    if (e.button !== 0 || selectGestureRef.current !== null) return;
    if (!isBoardBeneathInk(e.target)) return;
    const pos = clientToCanvas(e.clientX, e.clientY);
    if (!pos) return;
    if (!hitsSelectable(pos)) {
      if (selectedId) clearSelection();
      return;
    }
    stopEvent(e);
    // preventDefault keeps focus put, so flush an open text edit by hand.
    textEditorRef.current?.commit();
    selectGestureRef.current = e.pointerId;
    handleSelectPointerDown(e, pos);
  });
  const routePointerMove = useEffectEvent((e: PointerEvent) => {
    if (e.pointerId !== selectGestureRef.current) return;
    stopEvent(e);
    const pos = clientToCanvas(e.clientX, e.clientY);
    if (pos) handleSelectPointerMove(e, pos);
  });
  const routePointerUp = useEffectEvent((e: PointerEvent) => {
    if (e.pointerId !== selectGestureRef.current) return;
    stopEvent(e);
    selectGestureRef.current = null;
    // The click that follows belongs to the ink gesture, not the widget under it.
    suppressClickRef.current = true;
    const pos = clientToCanvas(e.clientX, e.clientY);
    if (pos) handleSelectPointerUp(e, pos);
  });
  // A gesture the browser took over leaves the ink where it was.
  const routePointerCancel = useEffectEvent((e: PointerEvent) => {
    if (e.pointerId !== selectGestureRef.current) return;
    e.stopPropagation();
    selectGestureRef.current = null;
    cancelTransform();
    setPreviewObject(null);
  });
  const routeClick = useEffectEvent((e: MouseEvent) => {
    if (!suppressClickRef.current) return;
    suppressClickRef.current = false;
    stopEvent(e);
  });
  // Re-edit a text only from its glyph box; any other double-click reaches the board.
  const routeDoubleClick = useEffectEvent((e: MouseEvent) => {
    if (!isBoardBeneathInk(e.target)) return;
    const pos = clientToCanvas(e.clientX, e.clientY);
    if (!pos) return;
    const hit = [...annotationState.objects]
      .sort((a, b) => b.z - a.z)
      .find((o): o is TextObject => o.kind === 'text' && hitTestInk(o, pos));
    if (!hit) return;
    stopEvent(e);
    setEditingText(hit);
  });
  useEffect(() => {
    if (!cursorMode) return undefined;
    const down = (e: PointerEvent) => routePointerDown(e);
    const move = (e: PointerEvent) => routePointerMove(e);
    const up = (e: PointerEvent) => routePointerUp(e);
    const cancel = (e: PointerEvent) => routePointerCancel(e);
    const click = (e: MouseEvent) => routeClick(e);
    const dblclick = (e: MouseEvent) => routeDoubleClick(e);
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('click', click, true);
    window.addEventListener('dblclick', dblclick, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('click', click, true);
      window.removeEventListener('dblclick', dblclick, true);
      selectGestureRef.current = null;
      suppressClickRef.current = false;
    };
  }, [cursorMode]);

  // Window-level keyboard listener for Backspace/Delete + arrow nudges.
  // The overlay canvas isn't focusable (pointer-events bypass focus on a
  // full-viewport overlay), so we listen at window scope while the overlay
  // is interactive. Casts the native KeyboardEvent into the React shape the
  // selection hook expects.
  //
  // ALSO gate on `editingText == null` — when the user is editing text we
  // don't want Backspace/Arrow keys to delete or nudge the underlying
  // object. The editor itself calls stopPropagation, but window-capture
  // listeners can fire before React's bubble phase, so this gate is the
  // authoritative belt + suspenders.
  useEffect(() => {
    const isInteractive = annotationActive && !isReadOnly;
    if (!isInteractive) return undefined;
    if (annotationState.activeTool !== 'select') return undefined;
    if (editingText) return undefined;
    const onKey = (e: KeyboardEvent) => {
      // Typing in a field, like the image picker's link box, never edits the selection.
      const t = e.target;
      if (
        t instanceof HTMLElement &&
        (t.isContentEditable ||
          t.tagName === 'INPUT' ||
          t.tagName === 'TEXTAREA' ||
          t.tagName === 'SELECT')
      ) {
        return;
      }
      handleSelectKeyDown(e as unknown as React.KeyboardEvent);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    annotationActive,
    isReadOnly,
    annotationState.activeTool,
    handleSelectKeyDown,
    editingText,
  ]);

  // Drawing tools: double-click any existing text annotation to re-edit it.
  const handleCanvasDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const pos = clientToCanvas(e.clientX, e.clientY);
      if (!pos) return;
      // Use the shared `hitTestObject` rather than a raw AABB — text objects
      // can be rotated, and an AABB would misfire on the rotated visual.
      const texts = annotationState.objects.filter(
        (o): o is TextObject => o.kind === 'text'
      );
      const sorted = [...texts].sort((a, b) => b.z - a.z);
      const hit = sorted.find((o) => hitTestObject(o, pos));
      if (hit) setEditingText(hit);
    },
    [annotationState.objects, clientToCanvas]
  );

  const capturePng = useCallback(async (): Promise<string | null> => {
    const root = document.getElementById('dashboard-root');
    if (!root) return null;
    const dataUrl = await toPng(root, {
      cacheBust: true,
      pixelRatio: 2,
      // Never let the library read web-font sheets itself: it writes every rule into the live page.
      fontEmbedCSS: await snapshotFontEmbedCss(document),
      filter: (node: Element) => {
        if (!(node instanceof HTMLElement)) return true;
        return node.dataset.screenshot !== 'exclude';
      },
    });
    return dataUrl;
  }, []);

  const handleDownload = useCallback(async () => {
    setIsBusy('download');
    try {
      const dataUrl = await capturePng();
      if (!dataUrl) return;
      const link = document.createElement('a');
      // Local date, not UTC (toISOString()) — see utils/localDate.ts.
      link.download = `Annotation-${getLocalIsoDate()}.png`;
      link.href = dataUrl;
      link.click();
      addToast('Annotation downloaded!', 'success');
    } catch (e) {
      console.error('Annotation download failed:', e);
      addToast('Failed to download annotation.', 'error');
    } finally {
      setIsBusy(null);
    }
  }, [capturePng, addToast]);

  const handleSaveToDrive = useCallback(async () => {
    if (!isDriveConnected) {
      addToast(
        'Google Drive is not connected. Sign in to Drive first.',
        'error'
      );
      return;
    }
    setIsBusy('drive');
    try {
      const dataUrl = await capturePng();
      if (!dataUrl) return;
      const blob = await (await fetch(dataUrl)).blob();
      // Local time, not UTC (toISOString()) — see utils/localDate.ts.
      const timestamp = getLocalTimestampForFilename();
      const name = `Annotation-${timestamp}.png`;
      await saveDrawingToDrive(blob, name);
      addToast('Annotation saved to Google Drive!', 'success');
    } catch (e) {
      console.error('Drive save failed:', e);
      addToast('Failed to save to Google Drive.', 'error');
    } finally {
      setIsBusy(null);
    }
  }, [isDriveConnected, capturePng, saveDrawingToDrive, addToast]);

  const handleExtractText = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setIsBusy('ocr');
    try {
      addToast('Scanning handwriting...', 'info');
      const dataUrl = canvas.toDataURL('image/png');
      const extractedText = await extractTextWithGemini(dataUrl);
      if (!extractedText || !extractedText.trim()) {
        addToast('No text could be extracted.', 'info');
        return;
      }
      const safeText = extractedText
        .trim()
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;')
        .replace(/\n/g, '<br/>');

      const existingTextWidget = activeDashboard?.widgets.find(
        (w) => w.type === 'text'
      );
      if (existingTextWidget) {
        const currentConfig = existingTextWidget.config as TextConfig;
        const newContent = currentConfig.content
          ? `${currentConfig.content}<br><br>${safeText}`
          : safeText;
        updateWidget(existingTextWidget.id, {
          config: { ...currentConfig, content: newContent },
        });
        addToast('Appended text to notes!', 'success');
      } else {
        addWidget('text', {
          x: 80,
          y: 80,
          w: 400,
          h: 300,
          config: { content: safeText } as TextConfig,
        });
        addToast('Created new note with text!', 'success');
      }
    } catch (e) {
      console.error('OCR failed:', e);
      addToast('Failed to extract text.', 'error');
    } finally {
      setIsBusy(null);
    }
  }, [activeDashboard, addToast, addWidget, updateWidget]);

  if (!shouldRender || !portalTarget || !canvasTarget) return null;

  const { color, width, objects, activeTool } = annotationState;
  const isErasing = activeTool === 'eraser';

  // True when the canvas owns the pointer: a drawing tool, or Select with click-through off.
  const drawing = interactive && !cursorMode;
  const canvasPortal = createPortal(
    <canvas
      ref={canvasRef}
      onPointerDown={drawing ? handlePointerDown : undefined}
      onPointerMove={drawing ? handlePointerMove : undefined}
      onPointerUp={drawing ? handlePointerUp : undefined}
      onPointerLeave={drawing ? handlePointerUp : undefined}
      onDoubleClick={drawing ? handleCanvasDoubleClick : undefined}
      onDrop={drawing ? handleImageDrop : undefined}
      onDragOver={drawing ? handleImageDragOver : undefined}
      data-selected-id={selectedId ?? ''}
      data-inking-surface="true"
      className={`absolute ${
        !drawing
          ? 'pointer-events-none'
          : activeTool === 'select'
            ? 'pointer-events-auto cursor-default'
            : 'pointer-events-auto cursor-crosshair'
      }`}
      style={{
        left: worldRect.left,
        top: worldRect.top,
        width: worldRect.width,
        height: worldRect.height,
        touchAction: drawing ? 'none' : 'auto',
      }}
    />,
    canvasTarget
  );

  const chromePortal = createPortal(
    <div
      className="fixed inset-0 pointer-events-none overflow-hidden"
      style={{ zIndex: Z_INDEX.annotationChrome }}
    >
      {interactive && !unifiedPicker && <input {...fileInputProps} />}

      {interactive && editingText && canvasRect && (
        <TextEditorOverlay
          ref={textEditorRef}
          object={editingText}
          canvasRect={canvasRect}
          canvasSize={canvasSize}
          onCommit={commitTextEdit}
          onCancel={cancelTextEdit}
        />
      )}

      {/* Floating toolbar — top, centered in whatever room is left beside the
          fixed Sidebar pill. Hidden for viewers and for the passive path. */}
      {interactive && (
        <div
          data-screenshot="exclude"
          className={`absolute top-6 flex justify-center pointer-events-none ${TOOLBAR_INSET_CLASS}`}
        >
          <div
            className={`pointer-events-auto bg-white/80 backdrop-blur-xl rounded-2xl shadow-2xl border border-white/40 p-2 flex flex-wrap items-center justify-center gap-2 overflow-x-auto motion-safe:animate-in motion-safe:slide-in-from-top motion-safe:duration-300 ${TOOLBAR_MAX_WIDTH_CLASS}`}
          >
            <div className="px-2 flex items-center gap-2 border-r border-slate-200 mr-1">
              <MousePointer2 className="w-4 h-4 text-indigo-600 motion-safe:animate-pulse" />
              <span className="text-xxs font-black uppercase tracking-widest text-slate-700">
                Annotating
              </span>
            </div>

            {activeTool !== 'select' && (
              <span className="text-xxs font-semibold text-slate-600 px-2 py-1 rounded-md bg-slate-100">
                {t('annotation.chromeInertHint')}
              </span>
            )}

            {/* Toggle-button group (not radiogroup) — tools are modes; the
              button + aria-pressed pattern gives us native Tab/Space/Enter
              keyboard handling without roving-tabindex machinery. */}
            <div
              role="group"
              aria-label="Drawing tool"
              className="flex gap-1 bg-slate-100 p-1 rounded-lg"
            >
              {TOOL_BUTTONS.map(({ tool, Icon, label }) => (
                <button
                  key={tool}
                  type="button"
                  aria-pressed={activeTool === tool}
                  onClick={() => updateAnnotationState({ activeTool: tool })}
                  className={`w-7 h-7 rounded-md bg-white border border-slate-200 flex items-center justify-center transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-100 ${
                    activeTool === tool
                      ? 'ring-2 ring-indigo-500'
                      : 'hover:bg-slate-50'
                  }`}
                  title={label}
                  aria-label={label}
                  {...tourFieldAttr('annotation.tool', 'annotation', tool)}
                >
                  <Icon className="w-4 h-4 text-slate-600" />
                </button>
              ))}
            </div>

            <div
              className={`transition-opacity ${
                isErasing ? 'opacity-50 pointer-events-none' : ''
              }`}
              aria-hidden={isErasing}
            >
              <PenColorSwatches
                variant="annotation"
                value={color}
                onSelect={(c) => updateAnnotationState({ color: c })}
                className="flex gap-1 bg-slate-100 p-1 rounded-lg"
                anchor={tourAttr('annotation.colors')}
              />
            </div>

            {/* Width slider */}
            <div className="flex items-center gap-2 px-2">
              <input
                type="range"
                min={1}
                max={80}
                step={1}
                value={width}
                onChange={(e) =>
                  updateAnnotationState({ width: parseInt(e.target.value, 10) })
                }
                className="w-20 accent-indigo-600"
                aria-label="Brush thickness"
                {...tourAttr('annotation.width')}
              />
              <span className="w-9 text-center font-mono text-xs text-slate-600">
                {width}px
              </span>
            </div>

            <div className="h-6 w-px bg-slate-200 mx-1" />

            {/*
            Per-author Undo: scans for the local user's most recent stroke
            so a synced collaborator can't accidentally clobber another
            teacher's drawing. Wave 5 deliberately did NOT unify this with
            the DrawingWidget's command stack — the widget treats commands
            as global writes, which would break multi-author safety. Redo
            below is an in-memory stack layered on top of that per-author
            undo (see DashboardContext.redoAnnotation for the implementation).
          */}
            <Button
              onClick={undoAnnotation}
              title="Undo"
              {...tourAttr('annotation.undo')}
              aria-label="Undo"
              variant="ghost"
              size="icon"
              disabled={!canUndoAnnotation}
              icon={<Undo2 className="w-4 h-4" />}
            />
            <Button
              onClick={redoAnnotation}
              title="Redo"
              {...tourAttr('annotation.redo')}
              aria-label="Redo"
              variant="ghost"
              size="icon"
              disabled={!canRedoAnnotation}
              icon={<Redo2 className="w-4 h-4" />}
            />
            <Button
              onClick={handleClear}
              title="Clear all"
              {...tourAttr('annotation.clear')}
              variant="ghost-danger"
              size="icon"
              disabled={objects.length === 0}
              icon={<Trash2 className="w-4 h-4" />}
            />

            {unifiedPicker ? (
              <ImagePicker
                layout="button"
                label="Insert image"
                maxBytes={INSERT_MAX_BYTES}
                disabled={isUploadingImage}
                tourScope={{ type: 'annotation', field: 'insert-image' }}
                tourOverrides={{ open: tourAttr('annotation.insert-image') }}
                buttonClassName="flex items-center justify-center rounded-lg p-2 text-slate-600 transition duration-160 ease-out hover:bg-brand-blue-lighter hover:text-brand-blue-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary focus-visible:ring-offset-2 focus-visible:ring-offset-white enabled:active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
                upload={pickerUpload}
                onChange={() => undefined}
              />
            ) : (
              <Button
                onClick={openImagePicker}
                disabled={isUploadingImage}
                {...tourAttr('annotation.insert-image')}
                title="Insert image"
                aria-label="Insert image"
                variant="ghost"
                size="icon"
                icon={
                  isUploadingImage ? (
                    <div className="w-4 h-4 border-2 border-slate-400 border-t-transparent rounded-full motion-safe:animate-spin" />
                  ) : (
                    <ImagePlus className="w-4 h-4" />
                  )
                }
              />
            )}

            <div className="h-6 w-px bg-slate-200 mx-1" />

            <Button
              onClick={() => void handleDownload()}
              disabled={isBusy !== null}
              {...tourAttr('annotation.download')}
              variant="ghost"
              size="icon"
              title="Download PNG"
              icon={<Camera className="w-4 h-4" />}
            />
            <Button
              onClick={() => void handleSaveToDrive()}
              disabled={isBusy !== null}
              {...tourAttr('annotation.save-drive')}
              variant="ghost"
              size="icon"
              title="Save to Google Drive"
              icon={
                isBusy === 'drive' ? (
                  <div className="w-4 h-4 border-2 border-slate-400 border-t-transparent rounded-full motion-safe:animate-spin" />
                ) : (
                  <HardDriveUpload className="w-4 h-4" />
                )
              }
            />
            {canAccessFeature('gemini-functions') && (
              <Button
                onClick={() => void handleExtractText()}
                disabled={isBusy !== null}
                {...tourAttr('annotation.extract-text')}
                variant="ghost"
                size="icon"
                title="Extract text (AI)"
                icon={
                  isBusy === 'ocr' ? (
                    <div className="w-4 h-4 border-2 border-slate-400 border-t-transparent rounded-full motion-safe:animate-spin" />
                  ) : (
                    <Type className="w-4 h-4" />
                  )
                }
              />
            )}

            <div className="h-6 w-px bg-slate-200 mx-1" />

            <Button
              onClick={exitAnnotation}
              variant="secondary"
              {...tourAttr('annotation.exit')}
              size="sm"
              title="Exit annotation (Esc)"
              icon={<X className="w-3.5 h-3.5" />}
            >
              Exit
            </Button>
          </div>
        </div>
      )}

      {/* Viewer indicator — the ink on screen is the host's, not theirs. */}
      {isReadOnly && hasRemoteStrokes && (
        <div
          data-screenshot="exclude"
          className="absolute bottom-6 left-1/2 -translate-x-1/2 pointer-events-none bg-white/80 backdrop-blur-md rounded-full shadow-md border border-white/40 px-3 py-1 flex items-center gap-2"
        >
          <MousePointer2 className="w-3.5 h-3.5 text-indigo-600" />
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
            Host annotation
          </span>
        </div>
      )}
    </div>,
    portalTarget
  );

  return (
    <>
      {canvasPortal}
      {chromePortal}
    </>
  );
};
