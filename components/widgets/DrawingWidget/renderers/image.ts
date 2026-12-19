import { ImageObject } from '@/types';

const imageCache = new Map<string, HTMLImageElement>();

export const _clearImageCacheForTesting = (): void => {
  imageCache.clear();
};

export const ensureImageLoaded = (src: string): Promise<void> => {
  const existing = imageCache.get(src);
  if (existing) {
    if (existing.complete && existing.naturalWidth > 0)
      return Promise.resolve();
    if (existing.complete) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const done = () => resolve();
      existing.addEventListener('load', done, { once: true });
      existing.addEventListener('error', done, { once: true });
    });
  }
  return new Promise<void>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const done = () => resolve();
    img.addEventListener('load', done, { once: true });
    img.addEventListener('error', () => {
      imageCache.delete(src);
      resolve();
    });
    imageCache.set(src, img);
    img.src = src;
  });
};

export const renderImage = (
  ctx: CanvasRenderingContext2D,
  obj: ImageObject,
  onLoad?: () => void
): void => {
  const cached = imageCache.get(obj.src);
  if (cached) {
    if (cached.complete && cached.naturalWidth > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      const rot = obj.rotation ?? 0;
      if (Number.isFinite(rot) && rot !== 0) {
        const cx = obj.x + obj.w / 2;
        const cy = obj.y + obj.h / 2;
        ctx.translate(cx, cy);
        ctx.rotate(rot);
        ctx.translate(-cx, -cy);
      }
      ctx.drawImage(cached, obj.x, obj.y, obj.w, obj.h);
      ctx.restore();
    }
    return;
  }

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    onLoad?.();
  };
  img.onerror = () => {
    imageCache.delete(obj.src);
  };
  imageCache.set(obj.src, img);
  img.src = obj.src;
};
