import {
  ArrowObject,
  DrawableObject,
  EllipseObject,
  ImageObject,
  LineObject,
  PathObject,
  Point,
  RectObject,
  TextObject,
} from '@/types';
import { measureTextObject } from './renderers/text';

const STROKE_HIT_PADDING = 4;

export const rotatePoint = (p: Point, center: Point, angle: number): Point => {
  if (!Number.isFinite(angle) || angle === 0) return p;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
};

export const reverseRotatePoint = (
  p: Point,
  center: Point,
  angle: number
): Point => rotatePoint(p, center, -angle);

const KIND_HONORS_ROTATION: Record<DrawableObject['kind'], boolean> = {
  rect: true,
  ellipse: true,
  text: true,
  image: true,
  line: false,
  arrow: false,
  path: false,
};

export const objectHonorsRotation = (obj: DrawableObject): boolean =>
  KIND_HONORS_ROTATION[obj.kind];

export const getObjectCenter = (obj: DrawableObject): Point => {
  const bbox = getBoundingBox(obj);
  return { x: bbox.x + bbox.w / 2, y: bbox.y + bbox.h / 2 };
};

export type HandleName =
  'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate';

export interface BoundingBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Axis-aligned bounding box for any DrawableObject. Used by both the
 * selection chrome renderer and the hit-test pass. Line/arrow are
 * normalized so x/y are the min coords and w/h are non-negative.
 *
 * @deprecated Empty paths return `{x:0,y:0,w:0,h:0}` (legacy contract). New
 * callers should prefer {@link getBoundingBoxOrNull} which surfaces the
 * empty-bbox case as `null` — letting consumers (incremental render dirty
 * union, etc.) skip degenerate entries instead of dragging the origin into
 * a bbox union. This signature stays around because several internal call
 * sites already assume a non-null return.
 */
export const getBoundingBox = (obj: DrawableObject): BoundingBox => {
  switch (obj.kind) {
    case 'rect':
    case 'ellipse':
    case 'text':
    case 'image':
      return { x: obj.x, y: obj.y, w: obj.w, h: obj.h };
    case 'line':
    case 'arrow':
      return {
        x: Math.min(obj.x1, obj.x2),
        y: Math.min(obj.y1, obj.y2),
        w: Math.abs(obj.x2 - obj.x1),
        h: Math.abs(obj.y2 - obj.y1),
      };
    case 'path': {
      if (obj.points.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
      let minX = obj.points[0].x;
      let maxX = obj.points[0].x;
      let minY = obj.points[0].y;
      let maxY = obj.points[0].y;
      for (let i = 1; i < obj.points.length; i++) {
        const p = obj.points[i];
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    }
  }
};

export const getBoundingBoxOrNull = (
  obj: DrawableObject
): BoundingBox | null => {
  if (obj.kind === 'path' && obj.points.length === 0) return null;
  return getBoundingBox(obj);
};

const getStrokeHalfWidth = (obj: DrawableObject): number => {
  switch (obj.kind) {
    case 'path':
      return obj.width / 2;
    case 'rect':
    case 'ellipse':
    case 'line':
      return obj.strokeWidth / 2;
    case 'arrow': {
      return Math.max(12, obj.strokeWidth * 3);
    }
    case 'text':
      return obj.sticky ? 12 : 0;
    case 'image':
      return 0;
  }
};

export const getStrokedBoundingBox = (
  obj: DrawableObject
): BoundingBox | null => {
  const bbox = getBoundingBoxOrNull(obj);
  if (!bbox) return null;
  const pad = getStrokeHalfWidth(obj);
  const rot = obj.rotation ?? 0;
  if (objectHonorsRotation(obj) && Number.isFinite(rot) && rot !== 0) {
    const cx = bbox.x + bbox.w / 2;
    const cy = bbox.y + bbox.h / 2;
    const corners: Point[] = [
      { x: bbox.x, y: bbox.y },
      { x: bbox.x + bbox.w, y: bbox.y },
      { x: bbox.x + bbox.w, y: bbox.y + bbox.h },
      { x: bbox.x, y: bbox.y + bbox.h },
    ].map((p) => rotatePoint(p, { x: cx, y: cy }, rot));
    let minX = corners[0].x;
    let maxX = corners[0].x;
    let minY = corners[0].y;
    let maxY = corners[0].y;
    for (let i = 1; i < corners.length; i++) {
      const c = corners[i];
      if (c.x < minX) minX = c.x;
      if (c.x > maxX) maxX = c.x;
      if (c.y < minY) minY = c.y;
      if (c.y > maxY) maxY = c.y;
    }
    return {
      x: minX - pad,
      y: minY - pad,
      w: maxX - minX + pad * 2,
      h: maxY - minY + pad * 2,
    };
  }
  return {
    x: bbox.x - pad,
    y: bbox.y - pad,
    w: bbox.w + pad * 2,
    h: bbox.h + pad * 2,
  };
};

const distanceToSegment = (p: Point, a: Point, b: Point): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const ddx = p.x - a.x;
    const ddy = p.y - a.y;
    return Math.sqrt(ddx * ddx + ddy * ddy);
  }
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  const ddx = p.x - projX;
  const ddy = p.y - projY;
  return Math.sqrt(ddx * ddx + ddy * ddy);
};

const hitPath = (obj: PathObject, p: Point, viewZoom: number): boolean => {
  if (obj.points.length < 2) return false;
  const tolerance = obj.width / 2 + STROKE_HIT_PADDING / viewZoom;
  for (let i = 1; i < obj.points.length; i++) {
    if (distanceToSegment(p, obj.points[i - 1], obj.points[i]) <= tolerance) {
      return true;
    }
  }
  return false;
};

const hitLineLike = (
  obj: LineObject | ArrowObject,
  p: Point,
  viewZoom: number
): boolean => {
  const tolerance = obj.strokeWidth / 2 + STROKE_HIT_PADDING / viewZoom;
  return (
    distanceToSegment(p, { x: obj.x1, y: obj.y1 }, { x: obj.x2, y: obj.y2 }) <=
    tolerance
  );
};

const hitBbox = (
  obj: RectObject | TextObject | ImageObject,
  p: Point
): boolean =>
  p.x >= obj.x && p.x <= obj.x + obj.w && p.y >= obj.y && p.y <= obj.y + obj.h;

const hitEllipse = (obj: EllipseObject, p: Point): boolean => {
  const rx = obj.w / 2;
  const ry = obj.h / 2;
  if (rx === 0 || ry === 0) return false;
  const cx = obj.x + rx;
  const cy = obj.y + ry;
  const dx = (p.x - cx) / rx;
  const dy = (p.y - cy) / ry;
  return dx * dx + dy * dy <= 1;
};

export const hitTestObject = (
  obj: DrawableObject,
  p: Point,
  viewZoom = 1
): boolean => {
  if (obj.kind === 'path' && obj.color === 'eraser') return false;
  const rot = obj.rotation ?? 0;
  const testP =
    objectHonorsRotation(obj) && Number.isFinite(rot) && rot !== 0
      ? reverseRotatePoint(p, getObjectCenter(obj), rot)
      : p;
  switch (obj.kind) {
    case 'path':
      return hitPath(obj, testP, viewZoom);
    case 'rect':
    case 'text':
    case 'image':
      return hitBbox(obj, testP);
    case 'ellipse':
      return hitEllipse(obj, testP);
    case 'line':
    case 'arrow':
      return hitLineLike(obj, testP, viewZoom);
  }
};

export const hitTestObjects = (
  objects: readonly DrawableObject[],
  p: Point,
  viewZoom = 1
): DrawableObject | null => {
  const sorted = [...objects].sort((a, b) => b.z - a.z);
  for (const obj of sorted) {
    if (hitTestObject(obj, p, viewZoom)) return obj;
  }
  return null;
};

const INK_MIN_TOLERANCE = 6;
const ELLIPSE_HIT_SEGMENTS = 64;

const inkTolerance = (strokeWidth: number): number =>
  Math.max(strokeWidth, INK_MIN_TOLERANCE);

const nearPolyline = (
  p: Point,
  pts: readonly Point[],
  tol: number
): boolean => {
  if (pts.length === 1) return distanceToSegment(p, pts[0], pts[0]) <= tol;
  for (let i = 1; i < pts.length; i++) {
    if (distanceToSegment(p, pts[i - 1], pts[i]) <= tol) return true;
  }
  return false;
};

const arrowHeadTriangle = (
  from: Point,
  tip: Point,
  headLen: number
): Point[] => {
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  const wing = Math.PI / 6;
  return [
    tip,
    {
      x: tip.x - headLen * Math.cos(angle - wing),
      y: tip.y - headLen * Math.sin(angle - wing),
    },
    {
      x: tip.x - headLen * Math.cos(angle + wing),
      y: tip.y - headLen * Math.sin(angle + wing),
    },
  ];
};

const inkLineLike = (obj: LineObject | ArrowObject, p: Point): boolean => {
  const a = { x: obj.x1, y: obj.y1 };
  const b = { x: obj.x2, y: obj.y2 };
  const tol = inkTolerance(obj.strokeWidth);
  if (distanceToSegment(p, a, b) <= tol) return true;
  if (obj.kind !== 'arrow') return false;
  const headLen = Math.max(12, obj.strokeWidth * 3);
  const heads = [arrowHeadTriangle(a, b, headLen)];
  if (obj.startHead) heads.push(arrowHeadTriangle(b, a, headLen));
  return heads.some((tri) => pointInPolygon(p, tri));
};

const inkRect = (obj: RectObject, p: Point): boolean => {
  const left = Math.min(obj.x, obj.x + obj.w);
  const right = Math.max(obj.x, obj.x + obj.w);
  const top = Math.min(obj.y, obj.y + obj.h);
  const bottom = Math.max(obj.y, obj.y + obj.h);
  const inside = p.x >= left && p.x <= right && p.y >= top && p.y <= bottom;
  if (inside && obj.fill !== undefined) return true;
  const tol = inkTolerance(obj.strokeWidth);
  if (inside) {
    const edge = Math.min(p.x - left, right - p.x, p.y - top, bottom - p.y);
    return edge <= tol;
  }
  const dx = Math.max(left - p.x, 0, p.x - right);
  const dy = Math.max(top - p.y, 0, p.y - bottom);
  return Math.sqrt(dx * dx + dy * dy) <= tol;
};

const inkEllipse = (obj: EllipseObject, p: Point): boolean => {
  const rx = Math.abs(obj.w / 2);
  const ry = Math.abs(obj.h / 2);
  const cx = obj.x + obj.w / 2;
  const cy = obj.y + obj.h / 2;
  if (obj.fill !== undefined && rx > 0 && ry > 0) {
    const dx = (p.x - cx) / rx;
    const dy = (p.y - cy) / ry;
    if (dx * dx + dy * dy <= 1) return true;
  }
  const outline: Point[] = [];
  for (let i = 0; i <= ELLIPSE_HIT_SEGMENTS; i++) {
    const t = (i / ELLIPSE_HIT_SEGMENTS) * Math.PI * 2;
    outline.push({ x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) });
  }
  return nearPolyline(p, outline, inkTolerance(obj.strokeWidth));
};

const inBox = (
  p: Point,
  box: { x: number; y: number; w: number; h: number }
): boolean =>
  p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h;

const inkText = (obj: TextObject, p: Point): boolean => {
  if (obj.sticky) return inBox(p, obj);
  const glyphs = measureTextObject(obj);
  return inBox(p, { x: obj.x, y: obj.y, w: glyphs.w, h: glyphs.h });
};

export const hitTestInk = (obj: DrawableObject, p: Point): boolean => {
  if (obj.kind === 'path' && obj.color === 'eraser') return false;
  const rot = obj.rotation ?? 0;
  const testP =
    objectHonorsRotation(obj) && Number.isFinite(rot) && rot !== 0
      ? reverseRotatePoint(p, getObjectCenter(obj), rot)
      : p;
  switch (obj.kind) {
    case 'path':
      return (
        obj.points.length > 0 &&
        nearPolyline(testP, obj.points, inkTolerance(obj.width))
      );
    case 'line':
    case 'arrow':
      return inkLineLike(obj, testP);
    case 'rect':
      return inkRect(obj, testP);
    case 'ellipse':
      return inkEllipse(obj, testP);
    case 'text':
      return inkText(obj, testP);
    case 'image':
      return inBox(testP, obj);
  }
};

export const hitTestInkObjects = (
  objects: readonly DrawableObject[],
  p: Point
): DrawableObject | null => {
  const sorted = [...objects].sort((a, b) => b.z - a.z);
  return sorted.find((obj) => hitTestInk(obj, p)) ?? null;
};

export const pointInPolygon = (
  p: Point,
  polygon: readonly Point[]
): boolean => {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersect =
      yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
};

export const isObjectEnclosedByPolygon = (
  obj: DrawableObject,
  polygon: readonly Point[]
): boolean => {
  const bbox = getBoundingBoxOrNull(obj);
  if (!bbox) return false;
  const rot = obj.rotation ?? 0;
  const corners: Point[] = [
    { x: bbox.x, y: bbox.y },
    { x: bbox.x + bbox.w, y: bbox.y },
    { x: bbox.x + bbox.w, y: bbox.y + bbox.h },
    { x: bbox.x, y: bbox.y + bbox.h },
  ];
  const worldCorners =
    objectHonorsRotation(obj) && Number.isFinite(rot) && rot !== 0
      ? corners.map((c) =>
          rotatePoint(
            c,
            { x: bbox.x + bbox.w / 2, y: bbox.y + bbox.h / 2 },
            rot
          )
        )
      : corners;
  return worldCorners.every((c) => pointInPolygon(c, polygon));
};

export const HANDLE_SIZE = 10;
export const ROTATION_HANDLE_OFFSET = 24;

export const getHandlePositions = (
  bbox: BoundingBox,
  rotation = 0,
  rotateOffset = ROTATION_HANDLE_OFFSET
): Record<HandleName, Point> => {
  const { x, y, w, h } = bbox;
  const midX = x + w / 2;
  const midY = y + h / 2;
  const positions: Record<HandleName, Point> = {
    nw: { x, y },
    n: { x: midX, y },
    ne: { x: x + w, y },
    e: { x: x + w, y: midY },
    se: { x: x + w, y: y + h },
    s: { x: midX, y: y + h },
    sw: { x, y: y + h },
    w: { x, y: midY },
    rotate: { x: midX, y: y - rotateOffset },
  };
  if (!Number.isFinite(rotation) || rotation === 0) return positions;
  const center = { x: midX, y: midY };
  const rotated: Record<HandleName, Point> = {} as Record<HandleName, Point>;
  (Object.keys(positions) as HandleName[]).forEach((name) => {
    rotated[name] = rotatePoint(positions[name], center, rotation);
  });
  return rotated;
};

const RESIZE_HANDLE_HIT_MULT = 0.75;
const ROTATE_HANDLE_HIT_MULT = 1.1;

export const hitTestHandle = (
  obj: DrawableObject,
  p: Point,
  scale: number,
  viewZoom = 1
): HandleName | null => {
  const bbox = getBoundingBox(obj);
  const rot =
    objectHonorsRotation(obj) && Number.isFinite(obj.rotation ?? 0)
      ? (obj.rotation ?? 0)
      : 0;
  const positions = getHandlePositions(
    bbox,
    0,
    ROTATION_HANDLE_OFFSET / viewZoom
  );
  const testP =
    rot !== 0
      ? reverseRotatePoint(
          p,
          { x: bbox.x + bbox.w / 2, y: bbox.y + bbox.h / 2 },
          rot
        )
      : p;
  const half = (HANDLE_SIZE / Math.max(scale, 0.0001)) * RESIZE_HANDLE_HIT_MULT;
  const rotateRadius =
    (HANDLE_SIZE / Math.max(scale, 0.0001)) * ROTATE_HANDLE_HIT_MULT;
  {
    const rp = positions.rotate;
    const ddx = testP.x - rp.x;
    const ddy = testP.y - rp.y;
    if (ddx * ddx + ddy * ddy <= rotateRadius * rotateRadius) {
      return 'rotate';
    }
  }
  const handleOrder: HandleName[] = [
    'nw',
    'ne',
    'se',
    'sw',
    'n',
    'e',
    's',
    'w',
  ];
  for (const name of handleOrder) {
    const hp = positions[name];
    if (
      testP.x >= hp.x - half &&
      testP.x <= hp.x + half &&
      testP.y >= hp.y - half &&
      testP.y <= hp.y + half
    ) {
      return name;
    }
  }
  return null;
};
