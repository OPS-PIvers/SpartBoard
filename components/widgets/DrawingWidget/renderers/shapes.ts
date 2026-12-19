import { ArrowObject, EllipseObject, LineObject, RectObject } from '@/types';

export const dashPattern = (strokeWidth: number): number[] => {
  const dash = Math.max(6, strokeWidth * 3);
  return [dash, dash + strokeWidth];
};

const applyDash = (
  ctx: CanvasRenderingContext2D,
  obj: { dashed?: boolean; strokeWidth: number }
): void => {
  if (obj.dashed) ctx.setLineDash?.(dashPattern(obj.strokeWidth));
};

const applyRotation = (
  ctx: CanvasRenderingContext2D,
  obj: { x: number; y: number; w: number; h: number; rotation?: number }
): void => {
  const rot = obj.rotation ?? 0;
  if (!Number.isFinite(rot) || rot === 0) return;
  const cx = obj.x + obj.w / 2;
  const cy = obj.y + obj.h / 2;
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.translate(-cx, -cy);
};

export const renderRect = (
  ctx: CanvasRenderingContext2D,
  obj: RectObject
): void => {
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  applyRotation(ctx, obj);
  if (obj.fill !== undefined) {
    ctx.fillStyle = obj.fill;
    ctx.fillRect(obj.x, obj.y, obj.w, obj.h);
  }
  ctx.strokeStyle = obj.stroke;
  ctx.lineWidth = obj.strokeWidth;
  applyDash(ctx, obj);
  ctx.strokeRect(obj.x, obj.y, obj.w, obj.h);
  ctx.restore();
};

export const renderEllipse = (
  ctx: CanvasRenderingContext2D,
  obj: EllipseObject
): void => {
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  applyRotation(ctx, obj);
  const cx = obj.x + obj.w / 2;
  const cy = obj.y + obj.h / 2;
  const rx = Math.abs(obj.w / 2);
  const ry = Math.abs(obj.h / 2);
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  if (obj.fill !== undefined) {
    ctx.fillStyle = obj.fill;
    ctx.fill();
  }
  ctx.strokeStyle = obj.stroke;
  ctx.lineWidth = obj.strokeWidth;
  applyDash(ctx, obj);
  ctx.stroke();
  ctx.restore();
};

export const renderLine = (
  ctx: CanvasRenderingContext2D,
  obj: LineObject
): void => {
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = obj.stroke;
  ctx.lineWidth = obj.strokeWidth;
  applyDash(ctx, obj);
  ctx.beginPath();
  ctx.moveTo(obj.x1, obj.y1);
  ctx.lineTo(obj.x2, obj.y2);
  ctx.stroke();
  ctx.restore();
};

export const renderArrow = (
  ctx: CanvasRenderingContext2D,
  obj: ArrowObject
): void => {
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = obj.stroke;
  ctx.fillStyle = obj.stroke;
  ctx.lineWidth = obj.strokeWidth;

  applyDash(ctx, obj);
  ctx.beginPath();
  ctx.moveTo(obj.x1, obj.y1);
  ctx.lineTo(obj.x2, obj.y2);
  ctx.stroke();
  if (obj.dashed) ctx.setLineDash?.([]);

  const headLen = Math.max(12, obj.strokeWidth * 3);
  drawArrowHead(ctx, obj.x1, obj.y1, obj.x2, obj.y2, headLen);
  if (obj.startHead) {
    drawArrowHead(ctx, obj.x2, obj.y2, obj.x1, obj.y1, headLen);
  }
  ctx.restore();
};

const drawArrowHead = (
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  tipX: number,
  tipY: number,
  headLen: number
): void => {
  const angle = Math.atan2(tipY - fromY, tipX - fromX);
  const wingAngle = Math.PI / 6;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(
    tipX - headLen * Math.cos(angle - wingAngle),
    tipY - headLen * Math.sin(angle - wingAngle)
  );
  ctx.lineTo(
    tipX - headLen * Math.cos(angle + wingAngle),
    tipY - headLen * Math.sin(angle + wingAngle)
  );
  ctx.closePath();
  ctx.fill();
};
