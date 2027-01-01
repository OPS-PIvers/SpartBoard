import { tourAttr, tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useDashboard } from '@/context/useDashboard';
import {
  WidgetData,
  DrawableObject,
  DrawingConfig,
  EraserMode,
  ImageObject,
  Point,
  ShapeTool,
  TextConfig,
  TextObject,
} from '@/types';
import {
  ArrowRight,
  Circle,
  CopyPlus,
  Download,
  Eraser,
  Hand,
  Highlighter,
  Lasso,
  MousePointer2,
  MousePointerClick,
  MoveHorizontal,
  Pencil,
  Flashlight,
  Redo2,
  Slash,
  Square,
  SquareDashed,
  StickyNote,
  Trash2,
  Type,
  TypeOutline,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { TextEditorOverlay } from './TextEditorOverlay';
import { applyTextWrapOnResize } from './renderers/text';
import {
  useImageInsertion,
  INSERT_MAX_BYTES,
  type ImageInsertionResult,
} from './useImageInsertion';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';
import { translateObject, useSelection } from './useSelection';
import type { ShapeStyle } from './useDrawingCanvas';
import { useCommandStack } from './useCommandStack';
import { useDrawingObjectsDoc } from './useDrawingObjectsDoc';
import { useDrawingPages } from './useDrawingPages';
import {
  getBoundingBox,
  hitTestObject,
  isObjectEnclosedByPolygon,
} from './hitTest';
import { readClipboardObjects, writeClipboardObjects } from './clipboard';
import { PageStrip } from './PageStrip';
import { extractTextWithGemini } from '@/utils/ai';
import { useAuth } from '@/context/useAuth';
import { PenColorSwatches } from '@/components/common/PenColorSwatches';
import { COLOR_HEX_TO_NAME, STANDARD_COLORS } from '@/config/colors';
import { DRAWING_DEFAULTS } from './constants';
import { useDrawingCanvas } from './useDrawingCanvas';
import { migrateDrawingConfig, nextZ } from '@/utils/migrateDrawingConfig';
import { deleteDrawingPageSubcollection } from '@/utils/deleteDrawingPageSubcollection';
import { drawingSourceFor } from '@/utils/drawingSourceFor';
import { hydrateDrawingPagesFromSubcollection } from '@/utils/hydrateDrawingPages';
import { db } from '@/config/firebase';
import { logError } from '@/utils/logError';
import type { DrawingPage } from '@/types';
import { getBackgroundStyle } from './backgroundTemplates';
import { useDrawingViewport } from './useDrawingViewport';
import { LaserOverlay, type LaserOverlayHandle } from './LaserOverlay';
import {
  IDENTITY_VIEW,
  isIdentityView,
  MAX_VIEW_ZOOM,
  MIN_VIEW_ZOOM,
  pageScreenRect,
  viewBackgroundStyle,
  visiblePageArea,
} from './viewport';
import {
  downloadDataUrl,
  exportAllPagesPng,
  exportPagePng,
  exportPdf,
} from './exportCanvas';
import { countOf } from '@/utils/countOf';

const PRO_TOOLS: ReadonlySet<ShapeTool> = new Set([
  'highlighter',
  'laser',
  'sticky',
]);
const HIGHLIGHTER_COLORS = [
  STANDARD_COLORS.yellow,
  STANDARD_COLORS.green,
  STANDARD_COLORS.cyan,
  STANDARD_COLORS.pink,
  STANDARD_COLORS.orange,
] as const;
const HIGHLIGHTER_DEFAULT_WIDTH = 24;
const DUPLICATE_OFFSET = 16;
const SHAPE_TOOLS = new Set<ShapeTool>(['line', 'arrow', 'rect', 'ellipse']);
const TOOL_SHORTCUTS: Partial<Record<ShapeTool, string>> = {
  select: 'V',
  pen: 'P',
  highlighter: 'H',
  text: 'T',
  eraser: 'E',
};
const SHORTCUT_TOOLS = new Map(
  Object.entries(TOOL_SHORTCUTS).map(([tool, key]) => [
    key.toLowerCase(),
    tool as ShapeTool,
  ])
);
const STICKY_COLORS = [
  STANDARD_COLORS.yellow,
  STANDARD_COLORS.orange,
  STANDARD_COLORS.green,
  STANDARD_COLORS.cyan,
  STANDARD_COLORS.pink,
] as const;

const TOOL_BUTTONS: ReadonlyArray<{
  tool: ShapeTool;
  Icon: React.ComponentType<{ className?: string }>;
  label: string;
}> = [
  { tool: 'select', Icon: MousePointer2, label: 'Select' },
  { tool: 'pen', Icon: Pencil, label: 'Pen' },
  { tool: 'highlighter', Icon: Highlighter, label: 'Highlighter' },
  { tool: 'laser', Icon: Flashlight, label: 'Laser pointer' },
  { tool: 'text', Icon: TypeOutline, label: 'Text' },
  { tool: 'sticky', Icon: StickyNote, label: 'Sticky note' },
  { tool: 'eraser', Icon: Eraser, label: 'Eraser' },
  { tool: 'line', Icon: Slash, label: 'Line' },
  { tool: 'arrow', Icon: ArrowRight, label: 'Arrow' },
  { tool: 'rect', Icon: Square, label: 'Rectangle' },
  { tool: 'ellipse', Icon: Circle, label: 'Ellipse' },
];

export const DrawingWidget: React.FC<{
  widget: WidgetData;
  isStudentView?: boolean;
}> = ({ widget, isStudentView = false }) => {
  const {
    updateWidget,
    activeDashboard,
    addToast,
    addWidget,
    drawingWidgetsMigrating,
  } = useDashboard();
  const isMigratingSubcollection = drawingWidgetsMigrating.has(widget.id);
  const { user, isAdmin, globalPermissionsLoaded, canAccessFeature } =
    useAuth();

  const config = useMemo(
    () => migrateDrawingConfig(widget.config as DrawingConfig, widget.id),
    [widget.config, widget.id]
  );
  const {
    color = STANDARD_COLORS.slate,
    width = DRAWING_DEFAULTS.WIDTH,
    pages,
    currentPage,
    activeTool: storedTool = DRAWING_DEFAULTS.ACTIVE_TOOL,
    eraserMode: storedEraserMode = DRAWING_DEFAULTS.ERASER_MODE,
    shapeFill = DRAWING_DEFAULTS.SHAPE_FILL,
    highlighterColor = STANDARD_COLORS.yellow,
    highlighterWidth = HIGHLIGHTER_DEFAULT_WIDTH,
    stickyColor = STANDARD_COLORS.yellow,
    shapeDashed = false,
    arrowBothEnds = false,
  } = config;
  const proEnabled = !isStudentView && canAccessFeature('whiteboard-pro');
  const activeTool: ShapeTool =
    !proEnabled && PRO_TOOLS.has(storedTool) ? 'pen' : storedTool;
  const highlighterInk = useMemo(
    () => ({ color: highlighterColor, width: highlighterWidth }),
    [highlighterColor, highlighterWidth]
  );
  const shapeStyle = useMemo<ShapeStyle | undefined>(
    () =>
      proEnabled ? { dashed: shapeDashed, bothEnds: arrowBothEnds } : undefined,
    [proEnabled, shapeDashed, arrowBothEnds]
  );

  const activePage: DrawingPage = pages[currentPage] ?? pages[0];

  const dashboardId = activeDashboard?.id ?? null;
  const accessLoading = isAdmin === null || !globalPermissionsLoaded;
  const { ownerUid, ownerDashboardId, collaborates, awaitingHost } =
    drawingSourceFor(
      activeDashboard,
      accessLoading ? 'loading' : canAccessFeature('drawing-shared-canvas')
    );
  const awaitingHostCanvas = awaitingHost && !!config.subcollectionMigrated;
  const canvasLocked =
    isStudentView || isMigratingSubcollection || awaitingHostCanvas;
  const collaboratorUid = collaborates ? user?.uid : undefined;
  const eraserMode: EraserMode =
    collaborates && storedEraserMode === 'stroke' ? 'object' : storedEraserMode;
  const {
    objects: subcollectionObjects,
    addObject: subAddObject,
    updateObject: subUpdateObject,
    removeObject: subRemoveObject,
    clear: subClearObjects,
    loading: objectsLoading,
  } = useDrawingObjectsDoc({
    dashboardId: awaitingHostCanvas ? null : dashboardId,
    widgetId: widget.id,
    pageId: activePage.id,
    ownerUid,
    ownerDashboardId,
    collaborates,
  });

  const objects: DrawableObject[] = config.subcollectionMigrated
    ? subcollectionObjects
    : activePage.objects;
  const drawingLoading =
    awaitingHostCanvas || (!!config.subcollectionMigrated && objectsLoading);
  const editableObjects = useMemo(
    () =>
      collaboratorUid
        ? objects.filter((o) => o.authorUid === collaboratorUid)
        : objects,
    [objects, collaboratorUid]
  );

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const [exportMenuAnchor, setExportMenuAnchor] = useState<{
    bottom: number;
    right: number;
  } | null>(null);
  const getExportTrigger = useCallback(
    () => exportMenuRef.current?.querySelector('button[aria-label="Export"]'),
    []
  );

  const [toolPopover, setToolPopover] = useState<ShapeTool | null>(null);
  const [toolPopoverAnchor, setToolPopoverAnchor] = useState<{
    left: number;
    bottom: number;
  } | null>(null);
  const toolBarRef = useRef<HTMLDivElement>(null);
  const [editingText, setEditingText] = useState<TextObject | null>(null);
  const [canvasRect, setCanvasRect] = useState<DOMRect | null>(null);
  useEffect(() => {
    if (!editingText) return;
    const node = canvasRef.current;
    if (!node) return;
    setCanvasRect(node.getBoundingClientRect());
    // Re-measure on widget moves too — DraggableWindow lets the user drag a
    // widget while the editor is open; without `widget.x`/`widget.y` here
    // the editor would float over the canvas's old position.
  }, [editingText, widget.w, widget.h, widget.x, widget.y]);

  const canvasWrapperRef = useRef<HTMLDivElement>(null);
  const [layoutRatio, setLayoutRatio] = useState(1);
  const [wrapperSize, setWrapperSize] = useState<{
    width: number;
    height: number;
  }>(() => ({ width: widget.w, height: Math.max(widget.h - 88, 0) }));
  useEffect(() => {
    const node = canvasWrapperRef.current;
    if (!node) return undefined;
    const update = () => {
      const r = node.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      const next = {
        width: Math.round(r.width),
        height: Math.round(r.height),
      };
      const ratio = node.offsetWidth > 0 ? node.offsetWidth / next.width : 1;
      setLayoutRatio((prev) => (Math.abs(prev - ratio) < 0.001 ? prev : ratio));
      setWrapperSize((prev) =>
        prev.width === next.width && prev.height === next.height ? prev : next
      );
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(node);
    return () => ro.disconnect();
  }, []);
  const canvasSize = useMemo(() => {
    if (isStudentView) {
      return { width: widget.w, height: widget.h };
    }
    return wrapperSize;
  }, [isStudentView, widget.w, widget.h, wrapperSize]);

  const gestureTakeoverRef = useRef<() => void>(() => undefined);
  const viewport = useDrawingViewport({
    enabled: proEnabled,
    pageId: activePage.id,
    canvasRef,
    wrapperRef: canvasWrapperRef,
    canvasSize,
    objects,
    onGestureTakeover: () => gestureTakeoverRef.current(),
  });
  const { view } = viewport;

  const onSubWriteError = useCallback(
    (err: unknown) => {
      logError('DrawingWidget.subcollectionWrite', err, {
        widgetId: widget.id,
      });
      addToast('Drawing change could not be saved.', 'error');
    },
    [addToast, widget.id]
  );
  const writeObjects = useCallback(
    (changed: DrawableObject[]) => {
      if (awaitingHostCanvas) return;
      const prevById = new Map(objects.map((o) => [o.id, o]));
      const next = collaboratorUid
        ? changed.map((o) =>
            prevById.has(o.id) ? o : { ...o, authorUid: collaboratorUid }
          )
        : changed;
      if (config.subcollectionMigrated) {
        if (next.length === 0 && objects.length > 0) {
          subClearObjects().catch(onSubWriteError);
          return;
        }
        const nextById = new Map(next.map((o) => [o.id, o]));
        for (const [id] of prevById) {
          if (!nextById.has(id)) {
            subRemoveObject(id).catch(onSubWriteError);
          }
        }
        for (const [id, obj] of nextById) {
          const prev = prevById.get(id);
          if (!prev) {
            subAddObject(obj).catch(onSubWriteError);
          } else if (prev !== obj) {
            subUpdateObject(obj).catch(onSubWriteError);
          }
        }
        return;
      }
      const nextPages = pages.map((p, i) =>
        i === currentPage ? { ...p, objects: next } : p
      );
      updateWidget(widget.id, {
        config: { ...config, pages: nextPages },
      });
    },
    [
      updateWidget,
      widget.id,
      config,
      pages,
      currentPage,
      objects,
      collaboratorUid,
      awaitingHostCanvas,
      subAddObject,
      subUpdateObject,
      subRemoveObject,
      subClearObjects,
      onSubWriteError,
    ]
  );

  const updateConfig = useCallback(
    (partial: Partial<DrawingConfig>) => {
      updateWidget(widget.id, {
        config: { ...config, ...partial },
      });
    },
    [updateWidget, widget.id, config]
  );

  const undoKeyFor = useCallback(
    (pageId: string) =>
      [ownerUid ?? '', ownerDashboardId ?? dashboardId ?? '', pageId].join('/'),
    [ownerUid, ownerDashboardId, dashboardId]
  );
  const commandStack = useCommandStack({
    pageKey: undoKeyFor(activePage.id),
    objects,
    onObjectsChange: writeObjects,
  });

  const { forgetPage } = commandStack;
  const handlePageRemoved = useCallback(
    (removedPageId: string) => {
      forgetPage(undoKeyFor(removedPageId));
      if (!config.subcollectionMigrated || collaborates) return;
      const uid = user?.uid;
      if (!uid || !dashboardId) return;
      deleteDrawingPageSubcollection({
        db,
        uid,
        dashboardId,
        widgetId: widget.id,
        pageId: removedPageId,
      }).catch((err: unknown) => {
        logError('DrawingWidget.deletePageSubcollection', err, {
          widgetId: widget.id,
          pageId: removedPageId,
        });
        addToast(
          'Page deleted, but cleanup failed in the background.',
          'error'
        );
      });
    },
    [
      forgetPage,
      undoKeyFor,
      collaborates,
      config.subcollectionMigrated,
      user?.uid,
      dashboardId,
      widget.id,
      addToast,
    ]
  );

  const pageNav = useDrawingPages({
    config: { ...config, pages, currentPage },
    updateConfig,
    onPageRemoved: handlePageRemoved,
  });

  const pushAdd = useCallback(
    (obj: DrawableObject) => {
      commandStack.push({ kind: 'add', object: obj });
    },
    [commandStack]
  );

  const handleTextSpawn = (obj: TextObject) => {
    if (editingText) return;
    if (obj.sticky) {
      const area = visiblePageArea(view ?? IDENTITY_VIEW, canvasSize);
      const clamp = (v: number, min: number, span: number, size: number) =>
        span > size ? Math.min(Math.max(v, min), min + span - size) : min;
      setEditingText({
        ...obj,
        x: clamp(obj.x, area.x, area.width, obj.w),
        y: clamp(obj.y, area.y, area.height, obj.h),
      });
      return;
    }
    setEditingText(obj);
  };

  const commitTextEdit = (next: TextObject) => {
    const existing = objects.find((o) => o.id === next.id);
    const isEmpty = next.content.trim() === '';
    if (existing) {
      if (isEmpty) {
        commandStack.push({ kind: 'remove', object: existing });
      } else {
        commandStack.push({ kind: 'update', before: existing, after: next });
      }
    } else if (!isEmpty) {
      commandStack.push({ kind: 'add', object: next });
    }
    setEditingText((prev) => (prev && prev.id !== next.id ? prev : null));
  };

  const cancelTextEdit = () => {
    setEditingText(null);
  };

  const handleImageReady = ({ src, x, y, w, h }: ImageInsertionResult) => {
    const obj: ImageObject = {
      id: crypto.randomUUID(),
      kind: 'image',
      z: nextZ(objects),
      x,
      y,
      w,
      h,
      src,
    };
    pushAdd(obj);
  };

  const {
    handlePaste,
    handleDrop,
    handleDragOver,
    isUploading: isUploadingImage,
    pickerUpload,
  } = useImageInsertion({
    canvasRef,
    onImageReady: handleImageReady,
    clientToPage: view ? viewport.clientToPage : undefined,
    getVisibleArea: view ? viewport.getVisibleArea : undefined,
  });

  const [previewObject, setPreviewObject] = useState<DrawableObject | null>(
    null
  );

  const objectEraseQueueRef = useRef<Set<string>>(new Set());

  const [lassoPoints, setLassoPoints] = useState<Point[] | null>(null);

  const handleTransformPreview = (next: DrawableObject) => {
    setPreviewObject(next);
  };

  const handleTransformCommit = (
    next: DrawableObject,
    before: DrawableObject
  ) => {
    setPreviewObject(null);
    commandStack.push({
      kind: 'update',
      before,
      after: applyTextWrapOnResize(next, before),
    });
  };

  const handleRemoveObject = (id: string) => {
    const target = objects.find((o) => o.id === id);
    if (!target) return;
    commandStack.push({ kind: 'remove', object: target });
  };

  const {
    selectedId,
    selectedObject,
    transformState,
    handleSelectPointerDown,
    handleSelectPointerMove,
    handleSelectPointerUp,
    handleKeyDown: handleSelectKeyDown,
    clearSelection,
    selectObject,
    guides,
  } = useSelection({
    objects: editableObjects,
    guideObjects: objects,
    activeTool,
    onTransformPreview: handleTransformPreview,
    onTransformCommit: handleTransformCommit,
    onRemoveObject: handleRemoveObject,
    canvasRef,
    viewZoom: view?.zoom,
    snapping: proEnabled ? canvasSize : undefined,
  });

  const duplicateSelected = () => {
    if (!selectedObject) return;
    const copy: DrawableObject = {
      ...translateObject(selectedObject, DUPLICATE_OFFSET, DUPLICATE_OFFSET),
      id: crypto.randomUUID(),
      z: nextZ(objects),
    };
    delete copy.authorUid;
    pushAdd(copy);
    selectObject(copy.id);
  };

  const isTypingTarget = (target: EventTarget) =>
    target instanceof Element &&
    target.closest('[contenteditable="true"],input,textarea') !== null;

  const copySelection = (e: React.ClipboardEvent): boolean => {
    if (!proEnabled || isTypingTarget(e.target)) return false;
    if (activeTool !== 'select' || !selectedObject) return false;
    e.clipboardData.setData(
      'text/plain',
      writeClipboardObjects([selectedObject])
    );
    e.preventDefault();
    return true;
  };

  const handleCut = (e: React.ClipboardEvent) => {
    const target = selectedObject;
    if (!target || !copySelection(e)) return;
    handleRemoveObject(target.id);
    clearSelection();
  };

  const pasteObjects = (pasted: DrawableObject[]) => {
    const area = visiblePageArea(view ?? IDENTITY_VIEW, canvasSize);
    let z = nextZ(objects);
    let lastId: string | null = null;
    for (const original of pasted) {
      const rest: DrawableObject = { ...original };
      delete rest.authorUid;
      let dx = objects.some((o) => o.id === original.id) ? DUPLICATE_OFFSET : 0;
      let dy = dx;
      const b = getBoundingBox(rest);
      const onScreen =
        b.x + dx < area.x + area.width &&
        b.x + b.w + dx > area.x &&
        b.y + dy < area.y + area.height &&
        b.y + b.h + dy > area.y;
      if (!onScreen) {
        dx = area.x + (area.width - b.w) / 2 - b.x;
        dy = area.y + (area.height - b.h) / 2 - b.y;
      }
      const copy: DrawableObject = {
        ...translateObject(rest, dx, dy),
        id: crypto.randomUUID(),
        z: z++,
      };
      pushAdd(copy);
      lastId = copy.id;
    }
    if (activeTool !== 'select') setActiveTool('select');
    if (lastId) selectObject(lastId);
  };

  const handleWrapperPaste = (e: React.ClipboardEvent) => {
    if (proEnabled && !isTypingTarget(e.target)) {
      const pasted = readClipboardObjects(
        e.clipboardData.getData('text/plain')
      );
      if (pasted) {
        e.preventDefault();
        pasteObjects(pasted);
        return;
      }
    }
    handlePaste(e);
  };

  const [prevPageId, setPrevPageId] = useState(activePage.id);
  if (activePage.id !== prevPageId) {
    setPrevPageId(activePage.id);
    clearSelection();
    setPreviewObject(null);
  }

  const { handleStart, handleMove, handleEnd, cancel, isDrawing } =
    useDrawingCanvas({
      canvasRef,
      color,
      width,
      objects,
      onObjectComplete: pushAdd,
      onTextSpawn: handleTextSpawn,
      disabled: isStudentView,
      canvasSize,
      nextZ: nextZ(objects),
      activeTool,
      shapeFill,
      selectedObject,
      transformState: transformState ? { active: true } : null,
      previewObject,
      view,
      highlighter: highlighterInk,
      stickyFill: stickyColor,
      shapeStyle,
    });

  const laserRef = useRef<LaserOverlayHandle>(null);
  const laserPointerRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    gestureTakeoverRef.current = () => {
      cancel();
      laserPointerRef.current = null;
      laserRef.current?.end();
      objectEraseQueueRef.current = new Set();
      setLassoPoints(null);
      if (editingText && !objects.some((o) => o.id === editingText.id)) {
        setEditingText(null);
      }
      if (transformState) {
        clearSelection();
        setPreviewObject(null);
      }
    };
  });

  const getCanvasPos = (e: React.PointerEvent): { x: number; y: number } => {
    if (view)
      return viewport.clientToPage(e.clientX, e.clientY) ?? { x: 0, y: 0 };
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
    const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (isStudentView || awaitingHostCanvas) return;
    if (activeTool === 'laser') {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      laserPointerRef.current = e.pointerId;
      laserRef.current?.start(getCanvasPos(e));
      return;
    }
    if (activeTool === 'select') {
      handleSelectPointerDown(e, getCanvasPos(e));
      return;
    }
    if (activeTool === 'eraser' && eraserMode === 'object') {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      handleObjectErasePointerDown(getCanvasPos(e));
      return;
    }
    if (activeTool === 'eraser' && eraserMode === 'lasso') {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      handleLassoPointerDown(getCanvasPos(e));
      return;
    }
    handleStart(e);
  };
  const handlePointerMove = (e: React.PointerEvent) => {
    if (isStudentView) return;
    if (activeTool === 'laser') {
      if (laserPointerRef.current === e.pointerId) {
        laserRef.current?.add(getCanvasPos(e));
      }
      return;
    }
    if (activeTool === 'select') {
      handleSelectPointerMove(e, getCanvasPos(e));
      return;
    }
    if (activeTool === 'eraser' && eraserMode === 'object') {
      handleObjectErasePointerMove(getCanvasPos(e));
      return;
    }
    if (activeTool === 'eraser' && eraserMode === 'lasso') {
      handleLassoPointerMove(getCanvasPos(e));
      return;
    }
    handleMove(e);
  };
  const handlePointerUp = (e: React.PointerEvent) => {
    if (isStudentView) return;
    if (activeTool === 'laser') {
      if (laserPointerRef.current === e.pointerId) {
        laserPointerRef.current = null;
        laserRef.current?.end();
      }
      return;
    }
    if (activeTool === 'select') {
      handleSelectPointerUp(e, getCanvasPos(e));
      return;
    }
    if (activeTool === 'eraser' && eraserMode === 'object') {
      handleObjectErasePointerUp();
      return;
    }
    if (activeTool === 'eraser' && eraserMode === 'lasso') {
      handleLassoPointerUp();
      return;
    }
    handleEnd();
  };

  const clear = () => {
    if (editableObjects.length === 0) return;
    commandStack.push({ kind: 'clear', objects: [...editableObjects] });
  };

  const undo = () => {
    commandStack.undo();
  };

  const redo = () => {
    commandStack.redo();
  };

  const handleWrapperKeyDown = (e: React.KeyboardEvent) => {
    if (viewport.handleKeyDown(e)) return;
    const isMod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    if (isMod && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) {
        redo();
      } else {
        undo();
      }
      return;
    }
    if (isMod && key === 'y') {
      e.preventDefault();
      redo();
      return;
    }
    if (
      proEnabled &&
      isMod &&
      key === 'd' &&
      activeTool === 'select' &&
      selectedObject
    ) {
      e.preventDefault();
      duplicateSelected();
      return;
    }
    const shortcutTool =
      proEnabled &&
      !isMod &&
      !e.altKey &&
      !e.shiftKey &&
      e.target === e.currentTarget
        ? SHORTCUT_TOOLS.get(key)
        : undefined;
    if (shortcutTool) {
      e.preventDefault();
      viewport.setHandActive(false);
      closeToolPopover();
      setActiveTool(shortcutTool);
      return;
    }
    handleSelectKeyDown(e);
  };

  const exportFilenameStem = () => {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    return `Whiteboard-${timestamp}`;
  };

  const resolveExportPages = useCallback(async (): Promise<DrawingPage[]> => {
    if (!config.subcollectionMigrated) {
      return pages;
    }
    const uid = ownerUid ?? user?.uid;
    const sourceDashboardId = ownerDashboardId ?? dashboardId;
    if (!uid || !sourceDashboardId) {
      throw new Error('Drawing content is unavailable for export.');
    }
    return hydrateDrawingPagesFromSubcollection({
      db,
      uid,
      dashboardId: sourceDashboardId,
      widgetId: widget.id,
      pages,
      livePageId: activePage.id,
      liveObjects: objects,
    });
  }, [
    config.subcollectionMigrated,
    pages,
    activePage.id,
    objects,
    user?.uid,
    ownerUid,
    ownerDashboardId,
    dashboardId,
    widget.id,
  ]);

  const handleExportCurrentPng = async () => {
    closeExportMenu();
    try {
      setIsExporting(true);
      const dataUrl = await exportPagePng(
        { ...activePage, objects },
        {
          w: canvasSize.width,
          h: canvasSize.height,
        }
      );
      downloadDataUrl(
        dataUrl,
        `${exportFilenameStem()}-page-${currentPage + 1}.png`
      );
      addToast('Page exported as PNG', 'success');
    } catch (e) {
      console.error('PNG export failed:', e);
      addToast('Failed to export page.', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportAllPng = async () => {
    closeExportMenu();
    if (pages.length === 0) return;
    try {
      setIsExporting(true);
      const dataUrls = await exportAllPagesPng(await resolveExportPages(), {
        w: canvasSize.width,
        h: canvasSize.height,
      });
      dataUrls.forEach((url, idx) => {
        if (!url) return;
        downloadDataUrl(url, `${exportFilenameStem()}-page-${idx + 1}.png`);
      });
      addToast(`${countOf(dataUrls.length, 'page')} exported`, 'success');
    } catch (e) {
      console.error('All-pages PNG export failed:', e);
      addToast('Failed to export pages.', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportPdf = async () => {
    closeExportMenu();
    if (pages.length === 0) return;
    try {
      setIsExporting(true);
      await exportPdf(await resolveExportPages(), {
        w: canvasSize.width,
        h: canvasSize.height,
      });
    } catch (e) {
      console.error('PDF export failed:', e);
      const message =
        e instanceof Error && /blocked/i.test(e.message)
          ? 'Please allow pop-ups to export as PDF.'
          : 'Failed to export PDF.';
      addToast(message, 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const closeExportMenu = useCallback(() => {
    setIsExportMenuOpen(false);
    setExportMenuAnchor(null);
  }, []);

  const closeToolPopover = useCallback(() => {
    setToolPopover(null);
    setToolPopoverAnchor(null);
  }, []);

  const openExportMenu = useCallback(() => {
    const trigger = getExportTrigger();
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    setIsExportMenuOpen(true);
    setExportMenuAnchor({
      bottom: window.innerHeight - rect.top + 4,
      right: window.innerWidth - rect.right,
    });
  }, [getExportTrigger]);

  useEffect(() => {
    if (!isExportMenuOpen) return undefined;
    const onScrollOrResize = () => {
      const trigger = getExportTrigger();
      if (!trigger) {
        closeExportMenu();
        return;
      }
      const rect = trigger.getBoundingClientRect();
      setExportMenuAnchor({
        bottom: window.innerHeight - rect.top + 4,
        right: window.innerWidth - rect.right,
      });
    };
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [isExportMenuOpen, closeExportMenu, getExportTrigger]);

  useEffect(() => {
    if (!isExportMenuOpen) return;
    const onDocPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      const popup = document.getElementById('drawing-export-popover');
      if (popup?.contains(target)) return;
      if (getExportTrigger()?.contains(target)) return;
      closeExportMenu();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingText) return;
        e.stopPropagation();
        closeExportMenu();
        (getExportTrigger() as HTMLButtonElement | null)?.focus();
      }
    };
    document.addEventListener('pointerdown', onDocPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onDocPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isExportMenuOpen, editingText, closeExportMenu, getExportTrigger]);

  useEffect(() => {
    if (!toolPopover) return undefined;
    const findTrigger = () =>
      toolBarRef.current?.querySelector<HTMLButtonElement>(
        `button[data-tool="${toolPopover}"]`
      );
    const onScrollOrResize = () => {
      const trigger = findTrigger();
      if (!trigger) {
        closeToolPopover();
        return;
      }
      const rect = trigger.getBoundingClientRect();
      setToolPopoverAnchor({
        left: rect.left,
        bottom: window.innerHeight - rect.top + 8,
      });
    };
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [toolPopover, closeToolPopover]);

  useEffect(() => {
    if (!toolPopover) return;
    const onDocPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      const popup = document.getElementById('drawing-tool-popover');
      if (popup?.contains(target)) return;
      const trigger = toolBarRef.current?.querySelector(
        `button[data-tool="${toolPopover}"]`
      );
      if (trigger?.contains(target)) return;
      closeToolPopover();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (editingText) return;
      e.stopPropagation();
      closeToolPopover();
      const trigger = toolBarRef.current?.querySelector<HTMLButtonElement>(
        `button[data-tool="${toolPopover}"]`
      );
      trigger?.focus();
    };
    document.addEventListener('pointerdown', onDocPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onDocPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [toolPopover, editingText, closeToolPopover]);

  const handleSendToText = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    try {
      setIsExtracting(true);
      addToast('Scanning handwriting...', 'info');
      const dataUrl =
        view && !isIdentityView(view)
          ? await exportPagePng(
              { ...activePage, objects, background: 'blank' },
              { w: canvasSize.width, h: canvasSize.height }
            )
          : canvas.toDataURL('image/png');
      const extractedText = await extractTextWithGemini(dataUrl, 'drawing');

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
          config: {
            ...currentConfig,
            content: newContent,
          },
        });
        addToast('Appended text to notes!', 'success');
      } else {
        addWidget('text', {
          x: widget.x + widget.w + 20,
          y: widget.y,
          w: 400,
          h: 300,
          config: {
            content: safeText,
          } as TextConfig,
        });
        addToast('Created new note with text!', 'success');
      }
    } catch (error) {
      console.error('OCR Error:', error);
      addToast('Failed to extract text.', 'error');
    } finally {
      setIsExtracting(false);
    }
  };

  const setActiveTool = (tool: ShapeTool) => {
    if (tool !== 'select') clearSelection();
    updateWidget(widget.id, {
      config: { activeTool: tool },
    });
  };

  const handleToolClick = (
    tool: ShapeTool,
    e: React.MouseEvent<HTMLButtonElement>
  ) => {
    viewport.setHandActive(false);
    setActiveTool(tool);
    if (tool === 'select' || tool === 'laser') {
      closeToolPopover();
      return;
    }
    if (toolPopover === tool) {
      closeToolPopover();
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    setToolPopover(tool);
    setToolPopoverAnchor({
      left: rect.left,
      bottom: window.innerHeight - rect.top + 8,
    });
  };

  const setColor = (next: string) => {
    updateConfig({ color: next });
  };

  const shownWidth = toolPopover === 'highlighter' ? highlighterWidth : width;

  const setHighlighterColor = (next: string) => {
    updateConfig({ highlighterColor: next });
  };

  const setShapeDashed = (next: boolean) => {
    updateConfig({ shapeDashed: next });
  };

  const setArrowBothEnds = (next: boolean) => {
    updateConfig({ arrowBothEnds: next });
  };

  const setStickyColor = (next: string) => {
    updateConfig({ stickyColor: next });
  };

  const setHighlighterWidth = (px: number) => {
    updateConfig({ highlighterWidth: px });
  };

  const setWidth = (px: number) => {
    updateConfig({ width: px });
  };

  const setEraserMode = (mode: EraserMode) => {
    updateConfig({ eraserMode: mode });
  };

  const handleObjectErasePointerDown = (p: Point) => {
    objectEraseQueueRef.current = new Set();
    queueObjectEraseHits(p);
  };
  const handleObjectErasePointerMove = (p: Point) => {
    queueObjectEraseHits(p);
  };
  const handleObjectErasePointerUp = () => {
    const ids = objectEraseQueueRef.current;
    objectEraseQueueRef.current = new Set();
    if (ids.size === 0) return;
    const removed = editableObjects.filter((o) => ids.has(o.id));
    if (removed.length === 0) return;
    commandStack.push({ kind: 'bulkRemove', objects: removed });
  };
  const queueObjectEraseHits = (p: Point) => {
    for (const obj of editableObjects) {
      if (objectEraseQueueRef.current.has(obj.id)) continue;
      if (hitTestObject(obj, p, view?.zoom)) {
        objectEraseQueueRef.current.add(obj.id);
      }
    }
  };

  const handleLassoPointerDown = (p: Point) => {
    setLassoPoints([p]);
  };
  const handleLassoPointerMove = (p: Point) => {
    setLassoPoints((prev) => (prev ? [...prev, p] : [p]));
  };
  const handleLassoPointerUp = () => {
    const poly = lassoPoints;
    setLassoPoints(null);
    if (!poly || poly.length < 3) return;
    const enclosed = editableObjects.filter((o) =>
      isObjectEnclosedByPolygon(o, poly)
    );
    if (enclosed.length === 0) return;
    commandStack.push({ kind: 'bulkRemove', objects: enclosed });
  };

  const actionBtnBase =
    'w-7 h-7 rounded-md flex items-center justify-center transition-colors text-slate-200 hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-not-allowed focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-light focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900';

  const shapeToggleBase =
    'h-8 px-2.5 rounded-md flex items-center gap-1.5 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-light focus-visible:ring-offset-1 focus-visible:ring-offset-slate-900';

  const PaletteUI = (
    <div ref={toolBarRef} className="flex flex-col gap-1.5 px-2 py-2">
      {/* Row 1 — tool segmented control. One row, full width. Uses
          aria-pressed (not role=radiogroup) so the Pen/Text/etc. buttons
          remain individually tabbable and Space/Enter activates them
          natively. */}
      <div
        role="group"
        aria-label="Drawing tool"
        className="flex w-full items-stretch gap-0.5 rounded-lg bg-slate-950/40 p-1 ring-1 ring-white/5"
      >
        {TOOL_BUTTONS.filter(
          ({ tool }) => proEnabled || !PRO_TOOLS.has(tool)
        ).map(({ tool, Icon, label }) => {
          const isActive = activeTool === tool;
          const hasPopover = tool !== 'select' && tool !== 'laser';
          return (
            <button
              key={tool}
              type="button"
              aria-pressed={isActive}
              aria-expanded={hasPopover ? toolPopover === tool : undefined}
              data-tool={tool}
              {...tourFieldAttr('drawing.tool', 'drawing', tool)}
              onClick={(e) => handleToolClick(tool, e)}
              className={`flex-1 h-7 rounded-md flex items-center justify-center transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-light focus-visible:ring-offset-1 focus-visible:ring-offset-slate-900 ${
                isActive
                  ? 'bg-brand-blue-primary text-white shadow-xs'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
              title={
                proEnabled && TOOL_SHORTCUTS[tool]
                  ? `${label} (${TOOL_SHORTCUTS[tool]})`
                  : label
              }
              aria-label={label}
              aria-keyshortcuts={
                proEnabled ? TOOL_SHORTCUTS[tool]?.toLowerCase() : undefined
              }
            >
              <Icon className="w-4 h-4" />
            </button>
          );
        })}
      </div>

      {/* Row 2 — actions only. Color and stroke width moved into the per-tool
          popover (anchored to the pen/eraser/shape button that opens it), so
          this row stays compact and never wraps. */}
      <div className="flex items-center gap-2">
        {/* History group — undo / redo / clear. Clear gets a destructive
            red tint on hover but lives with the history actions, not the
            color picker (where it used to read as a sixth swatch). */}
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            {...tourAttr('drawing.undo', widget.id, widget.type)}
            onClick={undo}
            disabled={!commandStack.canUndo}
            title="Undo"
            aria-label="Undo"
            className={actionBtnBase}
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            {...tourAttr('drawing.redo', widget.id, widget.type)}
            onClick={redo}
            disabled={!commandStack.canRedo}
            title="Redo"
            aria-label="Redo"
            className={actionBtnBase}
          >
            <Redo2 className="w-4 h-4" />
          </button>
          {proEnabled && activeTool === 'select' && selectedObject && (
            <button
              type="button"
              {...tourAttr('drawing.duplicate', widget.id, widget.type)}
              onClick={duplicateSelected}
              title="Duplicate (Ctrl+D)"
              aria-label="Duplicate"
              className={actionBtnBase}
            >
              <CopyPlus className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            {...tourAttr('drawing.clear', widget.id, widget.type)}
            onClick={clear}
            disabled={editableObjects.length === 0}
            title="Clear All"
            aria-label="Clear All"
            className={`${actionBtnBase} hover:bg-red-500/20! hover:text-red-300`}
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>

        {/* I/O group — insert image + export. Both are one-shot actions;
            export still opens the existing portalled popover. */}
        <div className="flex items-center gap-0.5 shrink-0">
          <ImagePicker
            layout="button"
            label="Insert image"
            maxBytes={INSERT_MAX_BYTES}
            disabled={isUploadingImage || awaitingHostCanvas}
            tourScope={{ type: widget.type, field: 'insert-image' }}
            tourOverrides={{
              open: tourAttr('drawing.insert-image', widget.id, widget.type),
            }}
            buttonClassName={actionBtnBase}
            iconStyle={{ width: 16, height: 16 }}
            upload={pickerUpload}
            onChange={() => undefined}
          />

          <div ref={exportMenuRef} className="relative">
            <button
              type="button"
              {...tourAttr('drawing.export', widget.id, widget.type)}
              onClick={() =>
                isExportMenuOpen ? closeExportMenu() : openExportMenu()
              }
              disabled={isExporting || awaitingHostCanvas || pages.length === 0}
              title="Export"
              aria-label="Export"
              aria-expanded={isExportMenuOpen}
              className={actionBtnBase}
            >
              {isExporting ? (
                <div className="w-4 h-4 border-2 border-slate-400 border-t-transparent rounded-full motion-safe:animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
            </button>
            {isExportMenuOpen &&
              exportMenuAnchor &&
              createPortal(
                <div
                  id="drawing-export-popover"
                  data-testid="drawing-export-popover"
                  data-widget-portal=""
                  className="fixed z-2147483600 min-w-[200px] bg-white shadow-lg border border-slate-200 rounded-lg overflow-hidden"
                  style={{
                    bottom: `${exportMenuAnchor.bottom}px`,
                    right: `${Math.max(8, Math.min(exportMenuAnchor.right, window.innerWidth - 208))}px`,
                  }}
                >
                  <button
                    type="button"
                    {...tourTypeAttr('drawing.export-png-page', 'drawing')}
                    onClick={() => void handleExportCurrentPng()}
                    disabled={isExporting}
                    className="w-full text-left px-3 py-2 text-sm text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Export PNG (this page)
                  </button>
                  <button
                    type="button"
                    {...tourTypeAttr('drawing.export-png-all', 'drawing')}
                    onClick={() => void handleExportAllPng()}
                    disabled={isExporting || pages.length <= 1}
                    className="w-full text-left px-3 py-2 text-sm text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Export PNG (all pages)
                  </button>
                  <button
                    type="button"
                    {...tourTypeAttr('drawing.export-pdf', 'drawing')}
                    onClick={() => void handleExportPdf()}
                    disabled={isExporting}
                    className="w-full text-left px-3 py-2 text-sm text-slate-700 hover:bg-slate-100 border-t border-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Export PDF
                  </button>
                </div>,
                document.body
              )}
          </div>

          {canAccessFeature('gemini-functions') &&
            canAccessFeature('drawing-ai') && (
              <button
                type="button"
                {...tourAttr('drawing.extract-text', widget.id, widget.type)}
                onClick={() => void handleSendToText()}
                disabled={isExtracting}
                title="Extract Text (AI)"
                aria-label="Extract Text (AI)"
                className={actionBtnBase}
              >
                {isExtracting ? (
                  <div className="w-4 h-4 border-2 border-slate-400 border-t-transparent rounded-full motion-safe:animate-spin" />
                ) : (
                  <Type className="w-4 h-4" />
                )}
              </button>
            )}
        </div>

        {/* Page control — pushed to the right with `ml-auto` so the multi-
            page chevrons + counter live opposite the history group. When
            there's only one page this collapses to a single "Add page"
            button (still right-aligned). The PageStrip component handles
            its own visual states; we just give it room. */}
        <div className="ml-auto flex items-center">
          <PageStrip
            pages={pageNav.pages}
            currentPage={pageNav.currentPage}
            onSelectPage={pageNav.goToPage}
            onAddPage={pageNav.addPage}
            onDeletePage={collaborates ? undefined : pageNav.removePage}
            onRenamePage={pageNav.renamePage}
            activePageObjects={objects}
            subcollectionMigrated={config.subcollectionMigrated}
          />
        </div>
      </div>

      {/* Per-tool options popover (color swatches + stroke width slider).
          Portalled into document.body so the widget's `overflow-hidden`
          shell can't clip it — same pattern as the export popover. */}
      {toolPopover &&
        toolPopoverAnchor &&
        createPortal(
          <div
            id="drawing-tool-popover"
            data-testid="drawing-tool-popover"
            data-widget-portal=""
            role="dialog"
            aria-label={`${toolPopover === 'eraser' ? 'Eraser' : 'Tool'} options`}
            className="fixed z-2147483600 w-[260px] rounded-xl bg-slate-900/95 backdrop-blur-md shadow-xl border border-white/10 p-3"
            style={{
              bottom: `${toolPopoverAnchor.bottom}px`,
              left: `${Math.max(8, Math.min(toolPopoverAnchor.left, window.innerWidth - 268))}px`,
              maxHeight: `calc(100vh - ${toolPopoverAnchor.bottom + 8}px)`,
              overflowY: 'auto',
            }}
          >
            {/* Eraser mode selector — surfaced only when the eraser popover
                is open. Three modes (stroke / object / lasso) share the same
                visual treatment as the tool segmented control above so the
                pattern feels consistent. */}
            {toolPopover === 'eraser' && (
              <div
                role="group"
                aria-label="Eraser mode"
                className="flex items-stretch gap-0.5 rounded-lg bg-slate-950/60 p-1 ring-1 ring-white/5 mb-3"
              >
                {(
                  [
                    { mode: 'stroke', Icon: Eraser, label: 'Stroke eraser' },
                    {
                      mode: 'object',
                      Icon: MousePointerClick,
                      label: 'Object eraser',
                    },
                    { mode: 'lasso', Icon: Lasso, label: 'Lasso eraser' },
                  ] as const
                )
                  .filter(({ mode }) => !collaborates || mode !== 'stroke')
                  .map(({ mode, Icon, label }) => {
                    const isActive = eraserMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={isActive}
                        {...tourFieldAttr(
                          'drawing.eraser-mode',
                          'drawing',
                          mode
                        )}
                        onClick={() => setEraserMode(mode)}
                        className={`flex-1 h-8 rounded-md flex items-center justify-center transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-light focus-visible:ring-offset-1 focus-visible:ring-offset-slate-900 ${
                          isActive
                            ? 'bg-brand-blue-primary text-white shadow-xs'
                            : 'text-slate-300 hover:bg-white/10'
                        }`}
                        title={label}
                        aria-label={label}
                      >
                        <Icon className="w-4 h-4" />
                      </button>
                    );
                  })}
              </div>
            )}

            {/* Color row — hidden for the eraser, which ignores stroke color. */}
            {(toolPopover === 'highlighter' || toolPopover === 'sticky') &&
              (() => {
                const isSticky = toolPopover === 'sticky';
                const current = isSticky ? stickyColor : highlighterColor;
                const pick = isSticky ? setStickyColor : setHighlighterColor;
                return (
                  <div
                    role="group"
                    aria-label={
                      isSticky ? 'Sticky note color' : 'Highlighter color'
                    }
                    {...(isSticky
                      ? tourTypeAttr('drawing.sticky-colors', 'drawing')
                      : tourTypeAttr('drawing.highlighter-colors', 'drawing'))}
                    className={`flex items-center justify-between ${
                      isSticky ? '' : 'mb-3'
                    }`}
                  >
                    {(isSticky ? STICKY_COLORS : HIGHLIGHTER_COLORS).map(
                      (c) => (
                        <button
                          key={c}
                          type="button"
                          // no-tour-anchor: the row carries the colors anchor
                          aria-label={COLOR_HEX_TO_NAME[c] ?? c}
                          aria-pressed={current === c}
                          onClick={() => pick(c)}
                          className={`w-6 h-6 rounded-full transition-transform focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-light focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 ${
                            current === c
                              ? 'ring-2 ring-white scale-110'
                              : 'ring-1 ring-white/20 hover:scale-110'
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      )
                    )}
                  </div>
                );
              })()}
            {toolPopover !== 'eraser' &&
              toolPopover !== 'highlighter' &&
              toolPopover !== 'sticky' && (
                <PenColorSwatches
                  variant="whiteboard"
                  value={color}
                  onSelect={setColor}
                  anchor={tourAttr(
                    'drawing.pen-colors',
                    widget.id,
                    widget.type
                  )}
                  className="flex items-center justify-between mb-3"
                />
              )}

            {/* Stroke width slider — full 1–80px range, matched to the
                Settings panel. The thumb preview on the left shows the
                current width as a filled dot the user can eyeball before
                drawing; the visual is capped at 28px so a really chunky
                stroke doesn't overflow the popover, while the px count
                still tells the truth. Hidden for the Lasso eraser
                (selection-by-region, not by hit radius). */}
            {!(
              toolPopover === 'eraser' &&
              (collaborates || eraserMode === 'lasso')
            ) &&
              toolPopover !== 'sticky' && (
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden
                    className="block rounded-full bg-white shrink-0"
                    style={{
                      width: `${Math.max(4, Math.min(28, shownWidth))}px`,
                      height: `${Math.max(4, Math.min(28, shownWidth))}px`,
                    }}
                  />
                  <input
                    type="range"
                    min={1}
                    max={80}
                    step={1}
                    value={shownWidth}
                    {...tourTypeAttr('drawing.stroke-width', 'drawing')}
                    onChange={(e) => {
                      const px = parseInt(e.target.value, 10);
                      if (toolPopover === 'highlighter')
                        setHighlighterWidth(px);
                      else setWidth(px);
                    }}
                    aria-label="Stroke width"
                    className="flex-1 h-1.5 rounded-full bg-slate-700 appearance-none cursor-pointer accent-brand-blue-light focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-light"
                  />
                  <span className="font-mono text-xs text-slate-300 w-10 text-right tabular-nums">
                    {shownWidth}px
                  </span>
                </div>
              )}
            {proEnabled && SHAPE_TOOLS.has(toolPopover) && (
              <div className="flex items-center gap-1 mt-3">
                <button
                  type="button"
                  aria-pressed={shapeDashed}
                  {...tourTypeAttr('drawing.shape-dashed', 'drawing')}
                  onClick={() => setShapeDashed(!shapeDashed)}
                  className={`${shapeToggleBase} ${
                    shapeDashed
                      ? 'bg-brand-blue-primary text-white'
                      : 'text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <SquareDashed className="w-4 h-4" aria-hidden />
                  Dashed
                </button>
                {toolPopover === 'arrow' && (
                  <button
                    type="button"
                    aria-pressed={arrowBothEnds}
                    {...tourTypeAttr('drawing.arrow-both-ends', 'drawing')}
                    onClick={() => setArrowBothEnds(!arrowBothEnds)}
                    className={`${shapeToggleBase} ${
                      arrowBothEnds
                        ? 'bg-brand-blue-primary text-white'
                        : 'text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <MoveHorizontal className="w-4 h-4" aria-hidden />
                    Both ends
                  </button>
                )}
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (isStudentView) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
    const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
    const viewPos = view ? viewport.clientToPage(e.clientX, e.clientY) : null;
    const px = viewPos?.x ?? (e.clientX - rect.left) * scaleX;
    const py = viewPos?.y ?? (e.clientY - rect.top) * scaleY;
    const texts = editableObjects.filter(
      (o): o is TextObject => o.kind === 'text'
    );
    const sorted = [...texts].sort((a, b) => b.z - a.z);
    const hit = sorted.find((o) => hitTestObject(o, { x: px, y: py }));
    if (hit) setEditingText(hit);
  };

  const cursorClass = isStudentView
    ? ''
    : viewport.grabbing
      ? 'cursor-grabbing'
      : viewport.grabReady
        ? 'cursor-grab'
        : activeTool === 'select'
          ? 'cursor-default'
          : 'cursor-crosshair';

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div
        ref={canvasWrapperRef}
        className={`flex-1 relative ${
          isStudentView ? 'bg-transparent' : 'bg-white/5'
        } overflow-hidden focus:outline-hidden focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-inset ${cursorClass}`}
        tabIndex={canvasLocked ? undefined : 0}
        onPaste={canvasLocked ? undefined : handleWrapperPaste}
        onCopy={canvasLocked ? undefined : copySelection}
        onCut={canvasLocked ? undefined : handleCut}
        onDrop={canvasLocked ? undefined : handleDrop}
        onDragOver={canvasLocked ? undefined : handleDragOver}
        onKeyDown={canvasLocked ? undefined : handleWrapperKeyDown}
        data-selected-id={selectedId ?? ''}
        {...viewport.pointerCaptureHandlers}
      >
        {/* Background template layer (Wave 7). A sibling div BELOW the
            canvas — keeps the canvas pixel data clean (no full repaint on
            template change) and lets the user-chosen dashboard background
            bleed through "blank" pages. Bake-into-pixels happens only at
            export time via `paintBackground` in exportCanvas.ts. */}
        <div
          aria-hidden
          className="absolute inset-0 pointer-events-none"
          style={(() => {
            const bg = getBackgroundStyle(
              activePage.background ??
                config.background ??
                DRAWING_DEFAULTS.BACKGROUND
            );
            return view ? viewBackgroundStyle(bg, view, layoutRatio) : bg;
          })()}
        />
        <canvas
          ref={canvasRef}
          data-inking-surface="true"
          data-pii=""
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          onDoubleClick={handleCanvasDoubleClick}
          className="absolute inset-0 w-full h-full"
          style={{ touchAction: 'none' }}
        />
        {view && !isIdentityView(view) && (
          <div
            aria-hidden
            className="absolute pointer-events-none rounded-xs ring-1 ring-slate-400/70"
            style={{
              left: view.x * layoutRatio,
              top: view.y * layoutRatio,
              width: canvasSize.width * view.zoom * layoutRatio,
              height: canvasSize.height * view.zoom * layoutRatio,
              boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.06)',
            }}
          />
        )}
        {/* Lasso preview overlay — SVG above the canvas, in canvas-pixel
            coordinates via viewBox. pointer-events:none so the canvas
            still receives the in-flight drag events that build this
            polygon. Rendered only while a lasso gesture is active. */}
        {lassoPoints && lassoPoints.length > 0 && (
          <svg
            aria-hidden
            className="absolute inset-0 pointer-events-none"
            viewBox={(() => {
              const a = visiblePageArea(
                view ?? { zoom: 1, x: 0, y: 0 },
                canvasSize
              );
              return `${a.x} ${a.y} ${a.width} ${a.height}`;
            })()}
            preserveAspectRatio="none"
          >
            <polygon
              points={lassoPoints.map((p) => `${p.x},${p.y}`).join(' ')}
              fill="rgba(99, 102, 241, 0.12)"
              stroke="rgb(99, 102, 241)"
              strokeWidth={2}
              strokeDasharray="6 4"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        )}
        {guides.length > 0 && (
          <svg
            aria-hidden
            data-testid="drawing-alignment-guides"
            className="absolute inset-0 pointer-events-none"
            viewBox={(() => {
              const a = visiblePageArea(view ?? IDENTITY_VIEW, canvasSize);
              return `${a.x} ${a.y} ${a.width} ${a.height}`;
            })()}
            preserveAspectRatio="none"
          >
            {guides.map((g, i) => (
              <line
                key={i}
                x1={g.axis === 'x' ? g.at : g.from}
                x2={g.axis === 'x' ? g.at : g.to}
                y1={g.axis === 'x' ? g.from : g.at}
                y2={g.axis === 'x' ? g.to : g.at}
                stroke="rgb(236, 72, 153)"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
        )}
        {/* Loading state — only shown while the subcollection subscription
            is hydrating its first snapshot. Keeps the toolbar / page strip
            interactive (a teacher can switch tools and pages while waiting)
            but suppresses the empty-state hint so it doesn't briefly flash
            "draw here" before the snapshot lands. */}
        {awaitingHostCanvas && (
          <div
            data-testid="drawing-waiting-for-host"
            className="absolute inset-0"
          />
        )}
        {drawingLoading && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-slate-400">
            <div className="w-6 h-6 border-2 border-slate-400 border-t-transparent rounded-full motion-safe:animate-spin opacity-50" />
          </div>
        )}
        {objects.length === 0 && !isDrawing && !drawingLoading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 pointer-events-none text-slate-500">
            <Pencil className="w-8 h-8 opacity-20" aria-hidden />
            <span className="text-sm font-medium opacity-60 select-none">
              Start drawing
            </span>
          </div>
        )}
        {editingText && canvasRect && (
          <TextEditorOverlay
            object={editingText}
            canvasRect={
              view ? pageScreenRect(canvasRect, canvasSize, view) : canvasRect
            }
            canvasSize={canvasSize}
            onCommit={commitTextEdit}
            onCancel={cancelTextEdit}
          />
        )}
        {/* Subcollection-migration lock (Phase 2 PR 2.6). pointer-events:
            auto on this overlay swallows clicks/drags so they never reach
            the canvas underneath — closes the data-loss race where strokes
            on the legacy `pages[].objects[]` path get dropped when
            `subcollectionMigrated: true` flips and the widget switches to
            reading from the subcollection. */}
        {isMigratingSubcollection && (
          <div
            role="status"
            aria-live="polite"
            className="absolute inset-0 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs text-white"
          >
            <div className="flex flex-col items-center gap-2">
              <div className="w-6 h-6 border-2 border-white/60 border-t-transparent rounded-full motion-safe:animate-spin" />
              <span className="text-sm font-medium select-none">
                Migrating drawing…
              </span>
            </div>
          </div>
        )}
        {view && activeTool === 'laser' && (
          <LaserOverlay ref={laserRef} canvasSize={canvasSize} view={view} />
        )}
        {view && (
          <div
            role="group"
            aria-label="Zoom"
            className="absolute bottom-2 right-2 flex items-center gap-0.5 rounded-lg bg-slate-900/80 p-0.5 text-slate-200 shadow-xs ring-1 ring-white/10 backdrop-blur-md"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              {...tourAttr('drawing.hand', widget.id, widget.type)}
              aria-pressed={viewport.handActive}
              onClick={() => viewport.setHandActive(!viewport.handActive)}
              title="Hand (hold Space)"
              aria-label="Hand"
              className={`${actionBtnBase} touch-target-expand ${
                viewport.handActive ? 'bg-brand-blue-primary! text-white' : ''
              }`}
            >
              <Hand className="w-4 h-4" />
            </button>
            <button
              type="button"
              {...tourAttr('drawing.zoom-out', widget.id, widget.type)}
              onClick={viewport.zoomOut}
              disabled={view.zoom <= MIN_VIEW_ZOOM + 0.001}
              title="Zoom out (Ctrl -)"
              aria-label="Zoom out"
              className={`${actionBtnBase} touch-target-expand`}
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              {...tourAttr('drawing.zoom-reset', widget.id, widget.type)}
              onClick={viewport.resetZoom}
              title="Zoom to 100% (Ctrl 0)"
              aria-label="Zoom to 100%"
              className="touch-target-expand h-7 min-w-12 rounded-md px-1 text-xs font-semibold tabular-nums transition-colors hover:bg-white/10 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-light"
            >
              {Math.round(view.zoom * 100)}%
            </button>
            <button
              type="button"
              {...tourAttr('drawing.zoom-in', widget.id, widget.type)}
              onClick={viewport.zoomIn}
              disabled={view.zoom >= MAX_VIEW_ZOOM - 0.001}
              title="Zoom in (Ctrl +)"
              aria-label="Zoom in"
              className={`${actionBtnBase} touch-target-expand`}
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <button
              type="button"
              {...tourAttr('drawing.zoom-fit', widget.id, widget.type)}
              onClick={viewport.fit}
              title="Fit"
              aria-label="Fit"
              className="touch-target-expand h-7 rounded-md px-2 text-xs font-semibold transition-colors hover:bg-white/10 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-light"
            >
              Fit
            </button>
          </div>
        )}
      </div>
      {!isStudentView && (
        <div className="shrink-0 border-t border-white/10 bg-slate-900/70 backdrop-blur-md">
          {PaletteUI}
        </div>
      )}
    </div>
  );
};
