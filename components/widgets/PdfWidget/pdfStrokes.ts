import type { PdfPageStroke, Point } from '@/types';

/** Four decimals of the page width is under a tenth of a pixel on a 4K screen. */
const round = (n: number) => Math.round(n * 10000) / 10000;

/** Points closer than this many screen pixels add size without changing the line. */
export const MIN_POINT_GAP_PX = 1.5;

/** Screen pixels inside the page box to page-width fractions, dropping near-duplicate points. */
export function toPageStroke(
  page: number,
  color: string,
  widthPx: number,
  pointsPx: Point[],
  pageWidthPx: number
): PdfPageStroke | null {
  if (pointsPx.length === 0 || pageWidthPx <= 0) return null;
  const kept: Point[] = [pointsPx[0]];
  for (let i = 1; i < pointsPx.length; i++) {
    const prev = kept[kept.length - 1];
    const p = pointsPx[i];
    const isLast = i === pointsPx.length - 1;
    if (isLast || Math.hypot(p.x - prev.x, p.y - prev.y) >= MIN_POINT_GAP_PX) {
      kept.push(p);
    }
  }
  return {
    page,
    color,
    width: round(widthPx / pageWidthPx),
    points: kept.map((p) => ({
      x: round(p.x / pageWidthPx),
      y: round(p.y / pageWidthPx),
    })),
  };
}

/** Paints strokes onto a canvas whose drawing space is `pageWidthPx` wide (already scaled for the device). */
export function paintStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: readonly PdfPageStroke[],
  pageWidthPx: number
): void {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) paintStroke(ctx, s, pageWidthPx);
}

export function paintStroke(
  ctx: CanvasRenderingContext2D,
  s: Pick<PdfPageStroke, 'color' | 'width' | 'points'>,
  pageWidthPx: number
): void {
  if (s.points.length === 0) return;
  const erase = s.color === 'eraser';
  ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
  ctx.strokeStyle = erase ? 'rgba(0,0,0,1)' : s.color;
  ctx.fillStyle = ctx.strokeStyle;
  const lineWidth = Math.max(s.width * pageWidthPx, 0.5);
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  if (s.points.length === 1) {
    const p = s.points[0];
    ctx.arc(
      p.x * pageWidthPx,
      p.y * pageWidthPx,
      lineWidth / 2,
      0,
      Math.PI * 2
    );
    ctx.fill();
  } else {
    ctx.moveTo(s.points[0].x * pageWidthPx, s.points[0].y * pageWidthPx);
    for (let i = 1; i < s.points.length; i++) {
      ctx.lineTo(s.points[i].x * pageWidthPx, s.points[i].y * pageWidthPx);
    }
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
}

/** Drive file id from a Drive preview or view link, else null. */
export function driveFileIdFromUrl(url: string): string | null {
  const m = /drive\.google\.com\/file\/d\/([\w-]+)/.exec(url);
  if (m) return m[1];
  const open = /drive\.google\.com\/(?:open|uc)\?(?:.*&)?id=([\w-]+)/.exec(url);
  return open ? open[1] : null;
}
