import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ArrowObject,
  DrawableObject,
  EllipseObject,
  ImageObject,
  LineObject,
  PathObject,
  Point,
  RectObject,
  ShapeTool,
  TextObject,
} from '@/types';
import {
  BoundingBox,
  HandleName,
  getBoundingBox,
  hitTestHandle,
  hitTestInkObjects,
  hitTestObjects,
  objectHonorsRotation,
  reverseRotatePoint,
  rotatePoint,
} from './hitTest';
import { snapRotation, snapToGuides, type AlignmentGuide } from './shapeSnap';

export type SelectPointerEvent = Pick<PointerEvent, 'shiftKey' | 'altKey'>;

export type TransformMode = 'translate' | 'rotate' | HandleName;

export interface TransformState {
  mode: TransformMode;
  origin: Point;
  startObj: DrawableObject;
  startBbox: BoundingBox;
  shift: boolean;
}

interface UseSelectionOptions {
  objects: readonly DrawableObject[];
  guideObjects?: readonly DrawableObject[];
  activeTool: ShapeTool;
  onTransformPreview: (next: DrawableObject) => void;
  onTransformCommit: (next: DrawableObject, before: DrawableObject) => void;
  onRemoveObject: (id: string) => void;
  scale?: number;
  canvasRef?: React.RefObject<HTMLCanvasElement | null>;
  viewZoom?: number;
  snapping?: { width: number; height: number };
  exactInk?: boolean;
}

interface UseSelectionResult {
  selectedId: string | null;
  selectedObject: DrawableObject | null;
  transformState: TransformState | null;
  handleSelectPointerDown: (e: SelectPointerEvent, pos: Point) => void;
  handleSelectPointerMove: (e: SelectPointerEvent, pos: Point) => void;
  handleSelectPointerUp: (e: SelectPointerEvent, pos: Point) => void;
  hitsSelectable: (pos: Point) => boolean;
  cancelTransform: () => void;
  handleKeyDown: (e: React.KeyboardEvent) => void;
  clearSelection: () => void;
  selectObject: (id: string) => void;
  guides: readonly AlignmentGuide[];
}

const GUIDE_SNAP_SCREEN_PX = 6;

const ARROW_NUDGE_PX = 1;
const ARROW_NUDGE_SHIFT_PX = 10;

export const useSelection = ({
  objects,
  guideObjects = objects,
  activeTool,
  onTransformPreview,
  onTransformCommit,
  onRemoveObject,
  scale = 1,
  canvasRef,
  viewZoom = 1,
  snapping,
  exactInk = false,
}: UseSelectionOptions): UseSelectionResult => {
  const getScale = useCallback((): number => {
    const canvas = canvasRef?.current;
    if (!canvas) return scale * viewZoom;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return scale * viewZoom;
    return (canvas.width / rect.width) * viewZoom;
  }, [canvasRef, scale, viewZoom]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [transformState, setTransformState] = useState<TransformState | null>(
    null
  );

  const selectedObject = useMemo(
    () => objects.find((o) => o.id === selectedId) ?? null,
    [objects, selectedId]
  );
  const [awaitingId, setAwaitingId] = useState<string | null>(null);
  const [guides, setGuides] = useState<readonly AlignmentGuide[]>([]);
  if (awaitingId !== null && selectedObject !== null) setAwaitingId(null);
  if (
    selectedId !== null &&
    selectedObject === null &&
    selectedId !== awaitingId
  ) {
    setSelectedId(null);
    setTransformState(null);
  }
  const selectedObjectRef = useRef<DrawableObject | null>(selectedObject);
  // eslint-disable-next-line react-hooks/refs
  selectedObjectRef.current = selectedObject;

  const clearSelection = useCallback(() => {
    setSelectedId(null);
    setAwaitingId(null);
    setTransformState(null);
    setGuides((g) => (g.length === 0 ? g : []));
  }, []);

  const cancelTransform = useCallback(() => {
    setTransformState(null);
    setGuides((g) => (g.length === 0 ? g : []));
  }, []);

  const selectObject = useCallback((id: string) => {
    setSelectedId(id);
    setAwaitingId(id);
    setTransformState(null);
  }, []);

  const otherBoxes = useMemo(
    () =>
      snapping && activeTool === 'select'
        ? guideObjects
            .filter((o) => o.id !== selectedId)
            .map((o) => getBoundingBox(o))
        : [],
    [snapping, activeTool, guideObjects, selectedId]
  );

  const snapTransform = useCallback(
    (
      state: TransformState,
      next: DrawableObject,
      e: SelectPointerEvent
    ): { obj: DrawableObject; guides: readonly AlignmentGuide[] } => {
      if (!snapping) return { obj: next, guides: [] };
      if (state.mode === 'rotate') {
        return {
          obj: e.shiftKey
            ? { ...next, rotation: snapRotation(next.rotation ?? 0) }
            : next,
          guides: [],
        };
      }
      if (state.mode !== 'translate' || e.altKey) {
        return { obj: next, guides: [] };
      }
      const rect = canvasRef?.current?.getBoundingClientRect();
      const pagePerScreen =
        rect && rect.width > 0 ? snapping.width / rect.width / viewZoom : 1;
      const snap = snapToGuides(
        getBoundingBox(next),
        otherBoxes,
        snapping,
        GUIDE_SNAP_SCREEN_PX * pagePerScreen
      );
      return {
        obj: translateObject(next, snap.dx, snap.dy),
        guides: snap.guides,
      };
    },
    [snapping, canvasRef, viewZoom, otherBoxes]
  );

  const hitBody = useCallback(
    (pos: Point): DrawableObject | null => {
      if (!exactInk) return hitTestObjects(objects, pos, viewZoom);
      const ink = hitTestInkObjects(objects, pos);
      if (ink) return ink;
      return selectedObject && insideSelectionBox(selectedObject, pos)
        ? selectedObject
        : null;
    },
    [exactInk, objects, selectedObject, viewZoom]
  );

  const hitsSelectable = useCallback(
    (pos: Point): boolean => {
      if (activeTool !== 'select') return false;
      if (
        selectedObject &&
        hitTestHandle(selectedObject, pos, getScale(), viewZoom)
      ) {
        return true;
      }
      return hitBody(pos) !== null;
    },
    [activeTool, selectedObject, getScale, viewZoom, hitBody]
  );

  const handleSelectPointerDown = useCallback(
    (e: SelectPointerEvent, pos: Point) => {
      if (activeTool !== 'select') return;
      if (selectedObject) {
        const handle = hitTestHandle(selectedObject, pos, getScale(), viewZoom);
        if (handle) {
          const bbox = getBoundingBox(selectedObject);
          setTransformState({
            mode: handle === 'rotate' ? 'rotate' : handle,
            origin: pos,
            startObj: selectedObject,
            startBbox: bbox,
            shift: e.shiftKey,
          });
          return;
        }
      }
      const hit = hitBody(pos);
      if (!hit) {
        clearSelection();
        return;
      }
      setSelectedId(hit.id);
      const bbox = getBoundingBox(hit);
      setTransformState({
        mode: 'translate',
        origin: pos,
        startObj: hit,
        startBbox: bbox,
        shift: e.shiftKey,
      });
    },
    [activeTool, selectedObject, clearSelection, getScale, viewZoom, hitBody]
  );

  const handleSelectPointerMove = useCallback(
    (e: SelectPointerEvent, pos: Point) => {
      if (activeTool !== 'select') return;
      const state = transformState;
      if (!state) return;
      const snapped = snapTransform(
        state,
        applyTransform(state, pos, e.shiftKey || state.shift),
        e
      );
      if (snapping) setGuides(snapped.guides);
      onTransformPreview(snapped.obj);
    },
    [activeTool, transformState, onTransformPreview, snapTransform, snapping]
  );

  const handleSelectPointerUp = useCallback(
    (e: SelectPointerEvent, pos: Point) => {
      if (activeTool !== 'select') return;
      const state = transformState;
      if (!state) return;
      const final = snapTransform(
        state,
        applyTransform(state, pos, e.shiftKey || state.shift),
        e
      ).obj;
      setTransformState(null);
      if (snapping) setGuides((g) => (g.length === 0 ? g : []));
      if (!objectsEqual(state.startObj, final)) {
        onTransformCommit(final, state.startObj);
      }
    },
    [activeTool, transformState, onTransformCommit, snapTransform, snapping]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (activeTool !== 'select') return;
      const sel = selectedObjectRef.current;
      if (!sel) return;
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        onRemoveObject(sel.id);
        clearSelection();
        return;
      }
      if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight'
      ) {
        e.preventDefault();
        const step = e.shiftKey ? ARROW_NUDGE_SHIFT_PX : ARROW_NUDGE_PX;
        const dx =
          e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy =
          e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const nudged = translateObject(sel, dx, dy);
        onTransformCommit(nudged, sel);
      }
    },
    [activeTool, onRemoveObject, onTransformCommit, clearSelection]
  );

  return {
    selectedId,
    selectedObject,
    transformState,
    handleSelectPointerDown,
    handleSelectPointerMove,
    handleSelectPointerUp,
    hitsSelectable,
    cancelTransform,
    handleKeyDown,
    clearSelection,
    selectObject,
    guides,
  };
};

const insideSelectionBox = (obj: DrawableObject, p: Point): boolean => {
  const bbox = getBoundingBox(obj);
  const rot = objectHonorsRotation(obj) ? (obj.rotation ?? 0) : 0;
  const local =
    Number.isFinite(rot) && rot !== 0
      ? reverseRotatePoint(
          p,
          { x: bbox.x + bbox.w / 2, y: bbox.y + bbox.h / 2 },
          rot
        )
      : p;
  return (
    local.x >= bbox.x &&
    local.x <= bbox.x + bbox.w &&
    local.y >= bbox.y &&
    local.y <= bbox.y + bbox.h
  );
};

const objectsEqual = (a: DrawableObject, b: DrawableObject): boolean => {
  if (a.kind !== b.kind) return false;
  if ((a.rotation ?? 0) !== (b.rotation ?? 0)) return false;
  if (a.kind === 'line' || a.kind === 'arrow') {
    const bl = b as LineObject | ArrowObject;
    return a.x1 === bl.x1 && a.y1 === bl.y1 && a.x2 === bl.x2 && a.y2 === bl.y2;
  }
  if (a.kind === 'path') {
    const bp = b as PathObject;
    if (a.points.length !== bp.points.length) return false;
    for (let i = 0; i < a.points.length; i++) {
      if (a.points[i].x !== bp.points[i].x) return false;
      if (a.points[i].y !== bp.points[i].y) return false;
    }
    return true;
  }
  const br = b as RectObject | EllipseObject | TextObject | ImageObject;
  return a.x === br.x && a.y === br.y && a.w === br.w && a.h === br.h;
};

export const translateObject = (
  obj: DrawableObject,
  dx: number,
  dy: number
): DrawableObject => {
  if (dx === 0 && dy === 0) return obj;
  switch (obj.kind) {
    case 'path':
      return {
        ...obj,
        points: obj.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
      };
    case 'line':
    case 'arrow':
      return {
        ...obj,
        x1: obj.x1 + dx,
        y1: obj.y1 + dy,
        x2: obj.x2 + dx,
        y2: obj.y2 + dy,
      };
    case 'rect':
    case 'ellipse':
    case 'text':
    case 'image':
      return { ...obj, x: obj.x + dx, y: obj.y + dy };
  }
};

const resizeBbox = (
  startBbox: BoundingBox,
  handle: HandleName,
  pos: Point,
  shift: boolean
): BoundingBox => {
  let left = startBbox.x;
  let top = startBbox.y;
  let right = startBbox.x + startBbox.w;
  let bottom = startBbox.y + startBbox.h;

  const isCorner =
    handle === 'nw' || handle === 'ne' || handle === 'se' || handle === 'sw';

  switch (handle) {
    case 'nw':
      left = pos.x;
      top = pos.y;
      break;
    case 'n':
      top = pos.y;
      break;
    case 'ne':
      right = pos.x;
      top = pos.y;
      break;
    case 'e':
      right = pos.x;
      break;
    case 'se':
      right = pos.x;
      bottom = pos.y;
      break;
    case 's':
      bottom = pos.y;
      break;
    case 'sw':
      left = pos.x;
      bottom = pos.y;
      break;
    case 'w':
      left = pos.x;
      break;
    case 'rotate':
      break;
  }

  if (isCorner && shift && startBbox.w > 0 && startBbox.h > 0) {
    const aspect = startBbox.w / startBbox.h;
    const proposedW = right - left;
    const proposedH = bottom - top;
    if (Math.abs(proposedW) >= Math.abs(proposedH) * aspect) {
      const newH = Math.abs(proposedW) / aspect;
      const signedH = proposedH >= 0 ? newH : -newH;
      if (handle === 'nw' || handle === 'ne') {
        top = bottom - signedH;
      } else {
        bottom = top + signedH;
      }
    } else {
      const newW = Math.abs(proposedH) * aspect;
      const signedW = proposedW >= 0 ? newW : -newW;
      if (handle === 'nw' || handle === 'sw') {
        left = right - signedW;
      } else {
        right = left + signedW;
      }
    }
  }

  const x = Math.min(left, right);
  const y = Math.min(top, bottom);
  const w = Math.abs(right - left);
  const h = Math.abs(bottom - top);
  return { x, y, w, h };
};

const applyBboxToObject = (
  obj: DrawableObject,
  startBbox: BoundingBox,
  next: BoundingBox
): DrawableObject => {
  switch (obj.kind) {
    case 'rect':
    case 'ellipse':
    case 'text':
    case 'image':
      return { ...obj, x: next.x, y: next.y, w: next.w, h: next.h };
    case 'line':
    case 'arrow': {
      const remap = (px: number, py: number): Point => {
        const tx = startBbox.w === 0 ? 0 : (px - startBbox.x) / startBbox.w;
        const ty = startBbox.h === 0 ? 0 : (py - startBbox.y) / startBbox.h;
        return { x: next.x + tx * next.w, y: next.y + ty * next.h };
      };
      const p1 = remap(obj.x1, obj.y1);
      const p2 = remap(obj.x2, obj.y2);
      return { ...obj, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
    }
    case 'path': {
      const remap = (px: number, py: number): Point => {
        const tx = startBbox.w === 0 ? 0 : (px - startBbox.x) / startBbox.w;
        const ty = startBbox.h === 0 ? 0 : (py - startBbox.y) / startBbox.h;
        return { x: next.x + tx * next.w, y: next.y + ty * next.h };
      };
      return {
        ...obj,
        points: obj.points.map((p) => remap(p.x, p.y)),
      };
    }
  }
};

const rotateObject = (
  obj: DrawableObject,
  startBbox: BoundingBox,
  origin: Point,
  pos: Point
): DrawableObject => {
  const cx = startBbox.x + startBbox.w / 2;
  const cy = startBbox.y + startBbox.h / 2;
  const a0 = Math.atan2(origin.y - cy, origin.x - cx);
  const a1 = Math.atan2(pos.y - cy, pos.x - cx);
  const delta = a1 - a0;
  const base = obj.rotation ?? 0;
  return { ...obj, rotation: base + delta };
};

const applyTransform = (
  state: TransformState,
  pos: Point,
  shift: boolean
): DrawableObject => {
  if (state.mode === 'translate') {
    const dx = pos.x - state.origin.x;
    const dy = pos.y - state.origin.y;
    return translateObject(state.startObj, dx, dy);
  }
  if (state.mode === 'rotate') {
    return rotateObject(state.startObj, state.startBbox, state.origin, pos);
  }

  const rot = state.startObj.rotation ?? 0;
  const honorsRotation =
    objectHonorsRotation(state.startObj) && Number.isFinite(rot) && rot !== 0;

  const oldCenter: Point = {
    x: state.startBbox.x + state.startBbox.w / 2,
    y: state.startBbox.y + state.startBbox.h / 2,
  };
  const localPos = honorsRotation
    ? reverseRotatePoint(pos, oldCenter, rot)
    : pos;
  const next = resizeBbox(state.startBbox, state.mode, localPos, shift);

  if (!honorsRotation) {
    return applyBboxToObject(state.startObj, state.startBbox, next);
  }

  const newLocalCenter: Point = {
    x: next.x + next.w / 2,
    y: next.y + next.h / 2,
  };
  const localCenterDelta: Point = {
    x: newLocalCenter.x - oldCenter.x,
    y: newLocalCenter.y - oldCenter.y,
  };
  const worldCenterDelta = rotatePoint(localCenterDelta, { x: 0, y: 0 }, rot);
  const newWorldCenter: Point = {
    x: oldCenter.x + worldCenterDelta.x,
    y: oldCenter.y + worldCenterDelta.y,
  };
  const worldBbox: BoundingBox = {
    x: newWorldCenter.x - next.w / 2,
    y: newWorldCenter.y - next.h / 2,
    w: next.w,
    h: next.h,
  };
  return applyBboxToObject(state.startObj, state.startBbox, worldBbox);
};
