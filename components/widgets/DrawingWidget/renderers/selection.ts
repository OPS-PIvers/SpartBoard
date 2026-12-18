import { DrawableObject } from '@/types';
import {
  getBoundingBox,
  getHandlePositions,
  ROTATION_HANDLE_OFFSET,
  objectHonorsRotation,
} from '../hitTest';

const HANDLE_BORDER = '#3b82f6';
const HANDLE_FILL = '#ffffff';
const BBOX_STROKE = 'rgba(59, 130, 246, 0.9)';
const BBOX_DASH: [number, number] = [6, 4];
const ROTATE_HANDLE_VISUAL_MULT = 0.7;

export interface TransformChromeState {
  active: boolean;
}

export const renderSelectionChrome = (
  ctx: CanvasRenderingContext2D,
  obj: DrawableObject,
  transformState: TransformChromeState | null,
  scale: number,
  viewZoom = 1
): void => {
  const bbox = getBoundingBox(obj);
  const positions = getHandlePositions(
    bbox,
    0,
    ROTATION_HANDLE_OFFSET / viewZoom
  );
  const inv = 1 / Math.max(scale, 0.0001);
  const lineWidth = 1 * inv;
  const handleSize = 10 * inv;
  const handleHalf = handleSize / 2;
  const handleStroke = 2 * inv;
  const dash: [number, number] = [BBOX_DASH[0] * inv, BBOX_DASH[1] * inv];

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = transformState?.active ? 0.75 : 1;

  const rot = obj.rotation ?? 0;
  if (objectHonorsRotation(obj) && Number.isFinite(rot) && rot !== 0) {
    const cx = bbox.x + bbox.w / 2;
    const cy = bbox.y + bbox.h / 2;
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.translate(-cx, -cy);
  }

  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = BBOX_STROKE;
  ctx.setLineDash(dash);
  ctx.strokeRect(bbox.x, bbox.y, bbox.w, bbox.h);
  ctx.setLineDash([]);

  const rotPos = positions.rotate;
  const topMid = positions.n;
  ctx.strokeStyle = HANDLE_BORDER;
  ctx.lineWidth = handleStroke;
  ctx.beginPath();
  ctx.moveTo(topMid.x, topMid.y);
  ctx.lineTo(rotPos.x, rotPos.y);
  ctx.stroke();
  ctx.beginPath();
  ctx.fillStyle = HANDLE_FILL;
  ctx.strokeStyle = HANDLE_BORDER;
  ctx.lineWidth = handleStroke;
  ctx.arc(
    rotPos.x,
    rotPos.y,
    handleSize * ROTATE_HANDLE_VISUAL_MULT,
    0,
    Math.PI * 2
  );
  ctx.fill();
  ctx.stroke();

  const handleNames = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
  for (const name of handleNames) {
    const p = positions[name];
    ctx.fillStyle = HANDLE_FILL;
    ctx.strokeStyle = HANDLE_BORDER;
    ctx.lineWidth = handleStroke;
    ctx.fillRect(p.x - handleHalf, p.y - handleHalf, handleSize, handleSize);
    ctx.strokeRect(p.x - handleHalf, p.y - handleHalf, handleSize, handleSize);
  }

  ctx.restore();
};
