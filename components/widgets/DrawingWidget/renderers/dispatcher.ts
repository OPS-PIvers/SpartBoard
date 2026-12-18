import { DrawableObject, Point } from '@/types';
import { renderArrow, renderEllipse, renderLine, renderRect } from './shapes';
import { renderText } from './text';
import { renderImage } from './image';

export const renderObject = (
  ctx: CanvasRenderingContext2D,
  obj: DrawableObject,
  onImageLoad?: () => void
): void => {
  switch (obj.kind) {
    case 'path':
      renderPathPoints(ctx, obj.points, obj.color, obj.width);
      return;
    case 'rect':
      renderRect(ctx, obj);
      return;
    case 'ellipse':
      renderEllipse(ctx, obj);
      return;
    case 'line':
      renderLine(ctx, obj);
      return;
    case 'arrow':
      renderArrow(ctx, obj);
      return;
    case 'text':
      if (obj.content === '') return;
      renderText(ctx, obj);
      return;
    case 'image':
      renderImage(ctx, obj, onImageLoad);
      return;
  }
};

export const renderPathPoints = (
  ctx: CanvasRenderingContext2D,
  points: Point[],
  color: string,
  width: number
): void => {
  if (points.length < 2) return;
  ctx.save();
  ctx.beginPath();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (color === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
  } else {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = color;
  }
  ctx.lineWidth = width;
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x, points[i].y);
  }
  ctx.stroke();
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
};
