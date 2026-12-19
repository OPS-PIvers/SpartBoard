import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowObject,
  DrawableObject,
  EllipseObject,
  LineObject,
  PathObject,
  Point,
  RectObject,
  ShapeTool,
  TextObject,
} from '@/types';
import {
  renderArrow,
  renderEllipse,
  renderLine,
  renderRect,
} from './renderers/shapes';
import { renderObject, renderPathPoints } from './renderers/dispatcher';
import {
  renderSelectionChrome,
  TransformChromeState,
} from './renderers/selection';
import { DRAWING_DEFAULTS } from './constants';
import { STICKY_SIZE } from './renderers/text';
import { getStrokedBoundingBox, type BoundingBox } from './hitTest';
import { isIdentityView, type DrawingView } from './viewport';
import { snapLineEnd, squareCorner } from './shapeSnap';

interface UseDrawingCanvasOptions {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  color: string;
  width: number;
  objects: DrawableObject[];
  onObjectComplete: (
    obj: DrawableObject,
    meta?: { pointTimes?: number[] }
  ) => void;
  disabled?: boolean;
  canvasSize: { width: number; height: number };
  generateId?: () => string;
  nextZ: number;
  activeTool?: ShapeTool;
  shapeFill?: boolean;
  onTextSpawn?: (obj: TextObject) => void;
  selectedObject?: DrawableObject | null;
  transformState?: TransformChromeState | null;
  previewObject?: DrawableObject | null;
  pixelRatio?: number;
  view?: DrawingView;
  highlighter?: { color: string; width: number };
  stickyFill?: string;
  shapeStyle?: ShapeStyle;
}

export interface ShapeStyle {
  dashed: boolean;
  bothEnds: boolean;
}

interface UseDrawingCanvasResult {
  handleStart: (e: React.PointerEvent) => void;
  handleMove: (e: React.PointerEvent) => void;
  handleEnd: () => void;
  cancel: () => void;
  isDrawing: boolean;
}

const DEFAULT_HIGHLIGHTER = { color: '#eab308', width: 24 };

export const highlighterInk = (color: string): string =>
  /^#[0-9a-f]{6}$/i.test(color) ? `${color}66` : color;

type InProgress =
  | {
      kind: 'path';
      tool: 'pen' | 'eraser' | 'highlighter';
      points: Point[];
      pointTimes: number[];
    }
  | {
      kind: 'rect' | 'ellipse';
      x0: number;
      y0: number;
      x1: number;
      y1: number;
    }
  | {
      kind: 'line' | 'arrow';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    };

export const useDrawingCanvas = ({
  canvasRef,
  color,
  width,
  objects,
  onObjectComplete,
  disabled = false,
  canvasSize,
  generateId = () => crypto.randomUUID(),
  nextZ,
  activeTool = 'pen',
  shapeFill = false,
  onTextSpawn,
  selectedObject = null,
  transformState = null,
  previewObject = null,
  pixelRatio = 1,
  view,
  highlighter = DEFAULT_HIGHLIGHTER,
  stickyFill = '#eab308',
  shapeStyle,
}: UseDrawingCanvasOptions): UseDrawingCanvasResult => {
  const [isDrawing, setIsDrawing] = useState(false);
  const inProgressRef = useRef<InProgress | null>(null);
  const highlightFrameRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (highlightFrameRef.current !== null) {
        cancelAnimationFrame(highlightFrameRef.current);
      }
    },
    []
  );
  const triggerRedrawRef = useRef<(() => void) | null>(null);
  const prevObjectsRef = useRef<Map<string, DrawableObject>>(new Map());
  const prevViewRef = useRef<DrawingView | undefined>(view);
  const prevDrawRef = useRef<unknown>(null);
  const viewAppliedRef = useRef(false);

  const setPathContextStyles = useCallback(
    (ctx: CanvasRenderingContext2D, tool: 'pen' | 'eraser') => {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (tool === 'eraser') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = 'rgba(0,0,0,1)';
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = color;
      }
      ctx.lineWidth = width;
    },
    [color, width]
  );

  const getLiveScale = useCallback((): number => {
    const canvas = canvasRef.current;
    if (!canvas) return 1;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return 1;
    return (canvas.width / pixelRatio / rect.width) * (view?.zoom ?? 1);
  }, [canvasRef, pixelRatio, view]);

  const draw = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      allObjects: DrawableObject[],
      inProgress: InProgress | null
    ) => {
      if (view) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
        viewAppliedRef.current = true;
        ctx.setTransform(
          pixelRatio * view.zoom,
          0,
          0,
          pixelRatio * view.zoom,
          pixelRatio * view.x,
          pixelRatio * view.y
        );
      } else {
        if (viewAppliedRef.current) {
          ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
          viewAppliedRef.current = false;
        }
        ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      }

      const effective = previewObject
        ? allObjects.map((o) => (o.id === previewObject.id ? previewObject : o))
        : allObjects;
      const sorted = [...effective].sort((a, b) => a.z - b.z);
      sorted.forEach((obj) =>
        renderObject(ctx, obj, () => triggerRedrawRef.current?.())
      );

      if (inProgress) {
        renderInProgress(
          ctx,
          inProgress,
          color,
          width,
          shapeFill,
          highlighter,
          shapeStyle
        );
      }

      if (selectedObject) {
        const chromeTarget =
          previewObject && previewObject.id === selectedObject.id
            ? previewObject
            : selectedObject;
        renderSelectionChrome(
          ctx,
          chromeTarget,
          transformState,
          getLiveScale(),
          view?.zoom
        );
      }
    },
    [
      color,
      width,
      shapeFill,
      selectedObject,
      transformState,
      previewObject,
      getLiveScale,
      view,
      pixelRatio,
      highlighter,
      shapeStyle,
    ]
  );

  const drawIncremental = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      allObjects: DrawableObject[],
      inProgress: InProgress | null,
      dirtyIds: Set<string>,
      prevObjects: Map<string, DrawableObject>
    ): void => {
      const STROKE_PAD = 24;
      let unionX = Infinity;
      let unionY = Infinity;
      let unionR = -Infinity;
      let unionB = -Infinity;
      const expand = (bbox: BoundingBox | null) => {
        if (!bbox) return;
        if (bbox.x < unionX) unionX = bbox.x;
        if (bbox.y < unionY) unionY = bbox.y;
        const right = bbox.x + bbox.w;
        const bottom = bbox.y + bbox.h;
        if (right > unionR) unionR = right;
        if (bottom > unionB) unionB = bottom;
      };
      const nextById = new Map(allObjects.map((o) => [o.id, o]));
      dirtyIds.forEach((id) => {
        const prev = prevObjects.get(id);
        if (prev) expand(getStrokedBoundingBox(prev));
        const next = nextById.get(id);
        if (next) expand(getStrokedBoundingBox(next));
      });
      if (
        !Number.isFinite(unionX) ||
        !Number.isFinite(unionY) ||
        !Number.isFinite(unionR) ||
        !Number.isFinite(unionB)
      ) {
        draw(ctx, allObjects, inProgress);
        return;
      }
      const dirtyX = Math.max(0, Math.floor(unionX - STROKE_PAD));
      const dirtyY = Math.max(0, Math.floor(unionY - STROKE_PAD));
      const dirtyR = Math.min(ctx.canvas.width, Math.ceil(unionR + STROKE_PAD));
      const dirtyB = Math.min(
        ctx.canvas.height,
        Math.ceil(unionB + STROKE_PAD)
      );
      const dirtyW = dirtyR - dirtyX;
      const dirtyH = dirtyB - dirtyY;
      if (dirtyW <= 0 || dirtyH <= 0) return;

      ctx.clearRect(dirtyX, dirtyY, dirtyW, dirtyH);

      ctx.save();
      ctx.beginPath();
      ctx.rect(dirtyX, dirtyY, dirtyW, dirtyH);
      ctx.clip();

      const sorted = [...allObjects].sort((a, b) => a.z - b.z);
      const intersects = (obj: DrawableObject): boolean => {
        const bbox = getStrokedBoundingBox(obj);
        if (!bbox) return false;
        if (bbox.x + bbox.w < dirtyX) return false;
        if (bbox.x > dirtyR) return false;
        if (bbox.y + bbox.h < dirtyY) return false;
        if (bbox.y > dirtyB) return false;
        return true;
      };
      sorted
        .filter((obj) => intersects(obj))
        .forEach((obj) =>
          renderObject(ctx, obj, () => triggerRedrawRef.current?.())
        );

      ctx.restore();

      if (inProgress) {
        renderInProgress(
          ctx,
          inProgress,
          color,
          width,
          shapeFill,
          highlighter,
          shapeStyle
        );
      }
      if (selectedObject) {
        const chromeTarget =
          previewObject && previewObject.id === selectedObject.id
            ? previewObject
            : selectedObject;
        renderSelectionChrome(
          ctx,
          chromeTarget,
          transformState,
          getLiveScale(),
          view?.zoom
        );
      }
    },
    [
      draw,
      view,
      highlighter,
      shapeStyle,
      color,
      width,
      shapeFill,
      selectedObject,
      transformState,
      previewObject,
      getLiveScale,
    ]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bitmapW = Math.round(canvasSize.width * pixelRatio);
    const bitmapH = Math.round(canvasSize.height * pixelRatio);
    const viewChanged = prevViewRef.current !== view;
    prevViewRef.current = view;
    const sizeChanged =
      canvas.width !== bitmapW || canvas.height !== bitmapH || viewChanged;
    if (canvas.width !== bitmapW) canvas.width = bitmapW;
    if (canvas.height !== bitmapH) canvas.height = bitmapH;
    if (pixelRatio !== 1 && !view)
      ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

    triggerRedrawRef.current = () => {
      const c = canvasRef.current;
      const c2 = c?.getContext('2d');
      if (c && c2) {
        draw(c2, objects, inProgressRef.current);
        prevObjectsRef.current = new Map(objects.map((o) => [o.id, o]));
      }
    };

    const prev = prevObjectsRef.current;
    const dirtyIds = new Set<string>();
    const nextIds = new Set(objects.map((o) => o.id));
    objects.forEach((obj) => {
      const prevObj = prev.get(obj.id);
      if (!prevObj || prevObj !== obj) dirtyIds.add(obj.id);
    });
    prev.forEach((_obj, id) => {
      if (!nextIds.has(id)) dirtyIds.add(id);
    });

    const drawUnchanged = prevDrawRef.current === draw;
    prevDrawRef.current = draw;
    const live = inProgressRef.current;
    if (
      !sizeChanged &&
      drawUnchanged &&
      dirtyIds.size === 0 &&
      live?.kind === 'path' &&
      live.tool !== 'highlighter'
    ) {
      prevObjectsRef.current = new Map(objects.map((o) => [o.id, o]));
      return;
    }

    if (
      !sizeChanged &&
      dirtyIds.size === 0 &&
      previewObject === null &&
      selectedObject === null &&
      inProgressRef.current === null
    ) {
      prevObjectsRef.current = new Map(objects.map((o) => [o.id, o]));
      return;
    }

    const fallbackFull =
      sizeChanged ||
      (view !== undefined && !isIdentityView(view)) ||
      prev.size === 0 ||
      dirtyIds.size === 0 ||
      objects.length < 25 ||
      dirtyIds.size >= 25 ||
      dirtyIds.size >= objects.length / 4 ||
      inProgressRef.current !== null ||
      previewObject !== null ||
      selectedObject !== null;

    if (fallbackFull) {
      draw(ctx, objects, inProgressRef.current);
    } else {
      drawIncremental(ctx, objects, inProgressRef.current, dirtyIds, prev);
    }
    prevObjectsRef.current = new Map(objects.map((o) => [o.id, o]));
  }, [
    canvasRef,
    canvasSize.width,
    canvasSize.height,
    pixelRatio,
    objects,
    draw,
    drawIncremental,
    previewObject,
    selectedObject,
    view,
  ]);

  const getPos = useCallback(
    (e: React.PointerEvent): Point => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0 };
      const rect = canvas.getBoundingClientRect();
      const scaleX =
        rect.width > 0 ? canvas.width / pixelRatio / rect.width : 1;
      const scaleY =
        rect.height > 0 ? canvas.height / pixelRatio / rect.height : 1;
      const box = {
        x: (e.clientX - rect.left) * scaleX,
        y: (e.clientY - rect.top) * scaleY,
      };
      if (!view) return box;
      return {
        x: (box.x - view.x) / view.zoom,
        y: (box.y - view.y) / view.zoom,
      };
    },
    [canvasRef, pixelRatio, view]
  );

  const handleStart = useCallback(
    (e: React.PointerEvent) => {
      if (disabled) return;
      const pos = getPos(e);

      if (activeTool === 'text') {
        if (!onTextSpawn) return;
        const spawned: TextObject = {
          id: generateId(),
          kind: 'text',
          z: nextZ,
          x: pos.x,
          y: pos.y,
          w: DRAWING_DEFAULTS.TEXT_PLACEHOLDER_W,
          h: DRAWING_DEFAULTS.TEXT_PLACEHOLDER_H,
          content: '',
          fontFamily: DRAWING_DEFAULTS.TEXT_FONT_FAMILY,
          fontSize: DRAWING_DEFAULTS.TEXT_FONT_SIZE_PX,
          color: color ?? DRAWING_DEFAULTS.TEXT_COLOR,
        };
        onTextSpawn(spawned);
        return;
      }

      if (activeTool === 'sticky') {
        if (!onTextSpawn) return;
        onTextSpawn({
          id: generateId(),
          kind: 'text',
          z: nextZ,
          x: pos.x - STICKY_SIZE / 2,
          y: pos.y - STICKY_SIZE / 2,
          w: STICKY_SIZE,
          h: STICKY_SIZE,
          content: '',
          fontFamily: DRAWING_DEFAULTS.TEXT_FONT_FAMILY,
          fontSize: DRAWING_DEFAULTS.TEXT_FONT_SIZE_PX,
          color: DRAWING_DEFAULTS.TEXT_COLOR,
          wrap: true,
          sticky: { fill: stickyFill },
        });
        return;
      }

      setIsDrawing(true);
      try {
        canvasRef.current?.setPointerCapture?.(e.pointerId);
      } catch {
        // Some browsers throw for a pointer that is already released.
      }

      if (activeTool === 'highlighter') {
        inProgressRef.current = {
          kind: 'path',
          tool: 'highlighter',
          points: [pos],
          pointTimes: [performance.now()],
        };
        return;
      }

      if (activeTool === 'pen' || activeTool === 'eraser') {
        inProgressRef.current = {
          kind: 'path',
          tool: activeTool,
          points: [pos],
          pointTimes: [performance.now()],
        };
        const ctx = canvasRef.current?.getContext('2d');
        if (ctx) {
          setPathContextStyles(ctx, activeTool);
          ctx.beginPath();
          ctx.moveTo(pos.x, pos.y);
        }
        return;
      }

      if (activeTool === 'rect' || activeTool === 'ellipse') {
        inProgressRef.current = {
          kind: activeTool,
          x0: pos.x,
          y0: pos.y,
          x1: pos.x,
          y1: pos.y,
        };
        return;
      }

      if (activeTool !== 'line' && activeTool !== 'arrow') {
        setIsDrawing(false);
        return;
      }
      inProgressRef.current = {
        kind: activeTool,
        x1: pos.x,
        y1: pos.y,
        x2: pos.x,
        y2: pos.y,
      };
    },
    [
      disabled,
      getPos,
      canvasRef,
      setPathContextStyles,
      activeTool,
      onTextSpawn,
      generateId,
      nextZ,
      color,
      stickyFill,
    ]
  );

  const redrawWithInProgress = useCallback(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    draw(ctx, objects, inProgressRef.current);
  }, [canvasRef, draw, objects]);

  const handleMove = useCallback(
    (e: React.PointerEvent) => {
      if (disabled || !isDrawing) return;
      const pos = getPos(e);
      const inProgress = inProgressRef.current;
      if (!inProgress) return;

      if (inProgress.kind === 'path' && inProgress.tool === 'highlighter') {
        inProgress.points.push(pos);
        inProgress.pointTimes.push(performance.now());
        highlightFrameRef.current ??= requestAnimationFrame(() => {
          highlightFrameRef.current = null;
          redrawWithInProgress();
        });
        return;
      }

      if (inProgress.kind === 'path') {
        inProgress.points.push(pos);
        inProgress.pointTimes.push(performance.now());
        const ctx = canvasRef.current?.getContext('2d');
        if (ctx && inProgress.points.length > 1) {
          setPathContextStyles(
            ctx,
            inProgress.tool === 'eraser' ? 'eraser' : 'pen'
          );
          const prev = inProgress.points[inProgress.points.length - 2];
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(pos.x, pos.y);
          ctx.stroke();
          if (inProgress.tool === 'eraser') {
            ctx.globalCompositeOperation = 'source-over';
          }
        }
        return;
      }

      const constrain = shapeStyle !== undefined && e.shiftKey;
      if (inProgress.kind === 'rect' || inProgress.kind === 'ellipse') {
        const end = constrain
          ? squareCorner({ x: inProgress.x0, y: inProgress.y0 }, pos)
          : pos;
        inProgress.x1 = end.x;
        inProgress.y1 = end.y;
      } else if (inProgress.kind === 'line' || inProgress.kind === 'arrow') {
        const end = constrain
          ? snapLineEnd({ x: inProgress.x1, y: inProgress.y1 }, pos)
          : pos;
        inProgress.x2 = end.x;
        inProgress.y2 = end.y;
      }
      redrawWithInProgress();
    },
    [
      disabled,
      isDrawing,
      getPos,
      canvasRef,
      setPathContextStyles,
      redrawWithInProgress,
      shapeStyle,
    ]
  );

  const handleEnd = useCallback(() => {
    if (!isDrawing) return;
    setIsDrawing(false);
    const inProgress = inProgressRef.current;
    inProgressRef.current = null;
    if (highlightFrameRef.current !== null) {
      cancelAnimationFrame(highlightFrameRef.current);
      highlightFrameRef.current = null;
    }
    if (!inProgress) return;

    if (inProgress.kind === 'path' && inProgress.tool === 'highlighter') {
      if (inProgress.points.length > 1) {
        const completed: PathObject = {
          id: generateId(),
          kind: 'path',
          z: nextZ,
          points: inProgress.points,
          color: highlighterInk(highlighter.color),
          width: highlighter.width,
          highlight: true,
        };
        onObjectComplete(completed, { pointTimes: inProgress.pointTimes });
      }
      return;
    }

    if (inProgress.kind === 'path') {
      if (inProgress.points.length > 1) {
        const persistedColor = inProgress.tool === 'eraser' ? 'eraser' : color;
        const completed: PathObject = {
          id: generateId(),
          kind: 'path',
          z: nextZ,
          points: inProgress.points,
          color: persistedColor,
          width,
        };
        onObjectComplete(completed, { pointTimes: inProgress.pointTimes });
      }
      return;
    }

    switch (inProgress.kind) {
      case 'rect':
      case 'ellipse': {
        const x = Math.min(inProgress.x0, inProgress.x1);
        const y = Math.min(inProgress.y0, inProgress.y1);
        const w = Math.abs(inProgress.x1 - inProgress.x0);
        const h = Math.abs(inProgress.y1 - inProgress.y0);
        if (w === 0 && h === 0) return;
        const fill = shapeFill ? color : undefined;
        if (inProgress.kind === 'rect') {
          const completed: RectObject = {
            id: generateId(),
            kind: 'rect',
            z: nextZ,
            x,
            y,
            w,
            h,
            stroke: color,
            strokeWidth: width,
            fill,
            ...dashedField(shapeStyle),
          };
          onObjectComplete(completed);
        } else {
          const completed: EllipseObject = {
            id: generateId(),
            kind: 'ellipse',
            z: nextZ,
            x,
            y,
            w,
            h,
            stroke: color,
            strokeWidth: width,
            fill,
            ...dashedField(shapeStyle),
          };
          onObjectComplete(completed);
        }
        return;
      }
      case 'line':
      case 'arrow': {
        const { x1, y1, x2, y2 } = inProgress;
        if (x1 === x2 && y1 === y2) return;
        if (inProgress.kind === 'line') {
          const completed: LineObject = {
            id: generateId(),
            kind: 'line',
            z: nextZ,
            x1,
            y1,
            x2,
            y2,
            stroke: color,
            strokeWidth: width,
            ...dashedField(shapeStyle),
          };
          onObjectComplete(completed);
        } else {
          const completed: ArrowObject = {
            id: generateId(),
            kind: 'arrow',
            z: nextZ,
            x1,
            y1,
            x2,
            y2,
            stroke: color,
            strokeWidth: width,
            ...dashedField(shapeStyle),
            ...(shapeStyle?.bothEnds ? { startHead: true } : {}),
          };
          onObjectComplete(completed);
        }
        return;
      }
    }
  }, [
    isDrawing,
    onObjectComplete,
    color,
    width,
    generateId,
    nextZ,
    shapeFill,
    highlighter,
    shapeStyle,
  ]);

  const cancel = useCallback(() => {
    if (!inProgressRef.current && !isDrawing) return;
    inProgressRef.current = null;
    setIsDrawing(false);
    redrawWithInProgress();
  }, [isDrawing, redrawWithInProgress]);

  return { handleStart, handleMove, handleEnd, cancel, isDrawing };
};

const dashedField = (style?: ShapeStyle): { dashed?: true } =>
  style?.dashed ? { dashed: true } : {};

const renderInProgress = (
  ctx: CanvasRenderingContext2D,
  inProgress: InProgress,
  color: string,
  width: number,
  shapeFill: boolean,
  highlighter: { color: string; width: number },
  shapeStyle?: ShapeStyle
): void => {
  if (inProgress.kind === 'path' && inProgress.tool === 'highlighter') {
    renderPathPoints(
      ctx,
      inProgress.points,
      highlighterInk(highlighter.color),
      highlighter.width
    );
    return;
  }
  if (inProgress.kind === 'path') {
    renderPathPoints(
      ctx,
      inProgress.points,
      inProgress.tool === 'eraser' ? 'eraser' : color,
      width
    );
    return;
  }

  switch (inProgress.kind) {
    case 'rect':
    case 'ellipse': {
      const x = Math.min(inProgress.x0, inProgress.x1);
      const y = Math.min(inProgress.y0, inProgress.y1);
      const w = Math.abs(inProgress.x1 - inProgress.x0);
      const h = Math.abs(inProgress.y1 - inProgress.y0);
      const fill = shapeFill ? color : undefined;
      if (inProgress.kind === 'rect') {
        renderRect(ctx, {
          id: '__preview__',
          kind: 'rect',
          z: 0,
          x,
          y,
          w,
          h,
          stroke: color,
          strokeWidth: width,
          fill,
          ...dashedField(shapeStyle),
        });
      } else {
        renderEllipse(ctx, {
          id: '__preview__',
          kind: 'ellipse',
          z: 0,
          x,
          y,
          w,
          h,
          stroke: color,
          strokeWidth: width,
          fill,
          ...dashedField(shapeStyle),
        });
      }
      return;
    }
    case 'line':
    case 'arrow': {
      const { x1, y1, x2, y2 } = inProgress;
      if (inProgress.kind === 'arrow' && x1 === x2 && y1 === y2) return;
      const base = {
        id: '__preview__',
        z: 0,
        x1,
        y1,
        x2,
        y2,
        stroke: color,
        strokeWidth: width,
        ...dashedField(shapeStyle),
      } as const;
      if (inProgress.kind === 'line') {
        renderLine(ctx, { ...base, kind: 'line' });
      } else {
        renderArrow(ctx, {
          ...base,
          kind: 'arrow',
          ...(shapeStyle?.bothEnds ? { startHead: true } : {}),
        });
      }
      return;
    }
  }
};
