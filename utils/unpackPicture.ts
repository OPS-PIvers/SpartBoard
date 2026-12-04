// Copies the pictures a widget shows (images, canvases) into data URLs, so Unpacked Pieces show the same pixels.

import { MAX_PICTURE } from '@/utils/sketch';

export { MAX_PICTURE };

/** All the pictures one Unpack keeps, so a Sketch stays well under Firestore's 1 MiB document limit. */
export const PICTURE_BUDGET = 400_000;

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Where an image's pixels land inside its content box, by object-fit (object-position centred). */
export const fitImage = (
  fit: string,
  natural: { w: number; h: number },
  box: { w: number; h: number }
): Box => {
  const sx = box.w / natural.w;
  const sy = box.h / natural.h;
  let s: number;
  if (fit === 'fill' || !natural.w || !natural.h)
    return { left: 0, top: 0, width: box.w, height: box.h };
  if (fit === 'cover') s = Math.max(sx, sy);
  else if (fit === 'none') s = 1;
  else if (fit === 'scale-down') s = Math.min(1, sx, sy);
  else s = Math.min(sx, sy);
  const width = natural.w * s;
  const height = natural.h * s;
  return {
    left: (box.w - width) / 2,
    top: (box.h - height) / 2,
    width,
    height,
  };
};

/** True when every pixel is solid, so a JPEG (which has no see-through) can't turn clear parts black. */
const opaque = (canvas: HTMLCanvasElement): boolean => {
  const data = canvas
    .getContext('2d')
    ?.getImageData(0, 0, canvas.width, canvas.height).data;
  if (!data) return false;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return false;
  return true;
};

const encode = (canvas: HTMLCanvasElement): string | undefined => {
  for (const type of ['image/png', 'image/webp']) {
    const url = canvas.toDataURL(type, 0.82);
    if (url.startsWith(`data:${type}`) && url.length <= MAX_PICTURE) return url;
  }
  if (!opaque(canvas)) return undefined;
  const url = canvas.toDataURL('image/jpeg', 0.82);
  return url.startsWith('data:image/jpeg') && url.length <= MAX_PICTURE
    ? url
    : undefined;
};

// Beyond these a copy can't fit MAX_PICTURE, so it isn't drawn at all.
const LARGEST_AREA = 2_500_000;
const SHARP_AREA = 160_000;

/** One picture at its on-screen size, filling the box inside its border; undefined when it can't be read. */
const draw = (
  el: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
  source: CanvasImageSource,
  natural: { w: number; h: number }
): string | undefined => {
  const doc = el.ownerDocument;
  const view = doc.defaultView;
  if (!view) return undefined;
  const r = el.getBoundingClientRect();
  const cs = view.getComputedStyle(el);
  const turned = cs.transform !== 'none' || (cs.rotate ?? 'none') !== 'none';
  // Computed lengths are unscaled; the picture is drawn at its on-screen size.
  const k =
    !turned && el.offsetWidth > 0 && r.width > 0 ? r.width / el.offsetWidth : 1;
  const w = turned ? el.offsetWidth * k : r.width;
  const h = turned ? el.offsetHeight * k : r.height;
  const px = (v: string) => (parseFloat(v) || 0) * k;
  // The Piece shows the picture inside its border, so the canvas is the padding box.
  const box = {
    w: w - px(cs.borderLeftWidth) - px(cs.borderRightWidth),
    h: h - px(cs.borderTopWidth) - px(cs.borderBottomWidth),
  };
  const left = px(cs.paddingLeft);
  const top = px(cs.paddingTop);
  const inner = {
    w: box.w - left - px(cs.paddingRight),
    h: box.h - top - px(cs.paddingBottom),
  };
  if (inner.w <= 0 || inner.h <= 0 || box.w * box.h > LARGEST_AREA)
    return undefined;
  // Twice the size for a sharp copy when small, then once if that is too long to keep.
  const ratios = box.w * box.h <= SHARP_AREA ? [2, 1] : [1];
  for (const ratio of ratios) {
    const canvas = doc.createElement('canvas');
    canvas.width = Math.max(1, Math.round(box.w * ratio));
    canvas.height = Math.max(1, Math.round(box.h * ratio));
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.imageSmoothingQuality = 'high';
    const at =
      el.tagName.toUpperCase() !== 'CANVAS'
        ? fitImage(cs.objectFit, natural, inner)
        : { left: 0, top: 0, width: inner.w, height: inner.h };
    ctx.save();
    // A mirrored or turned picture (a selfie camera) keeps its turn about its centre.
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    ctx.translate(cx, cy);
    // CSS applies rotate, then scale, then transform (Tailwind 4's scale-x-[-1] is the scale property).
    const turn = /^(-?[\d.]+)deg$/.exec(cs.rotate ?? '');
    if (turn) ctx.rotate((Number(turn[1]) * Math.PI) / 180);
    const scale = (cs.scale ?? 'none').split(/\s+/).map(Number);
    if (scale.length && scale.every(Number.isFinite))
      ctx.scale(scale[0], scale[1] ?? scale[0]);
    const m = /^matrix\(([^)]+)\)$/.exec(cs.transform);
    if (m) {
      const [a, b, c, d] = m[1].split(',').map(Number);
      ctx.transform(a, b, c, d, 0, 0);
    }
    ctx.translate(-cx, -cy);
    ctx.beginPath();
    ctx.rect(left * ratio, top * ratio, inner.w * ratio, inner.h * ratio);
    ctx.clip();
    ctx.drawImage(
      source,
      (left + at.left) * ratio,
      (top + at.top) * ratio,
      at.width * ratio,
      at.height * ratio
    );
    ctx.restore();
    try {
      const url = encode(canvas);
      if (url) return url;
    } catch {
      return undefined;
    }
  }
  return undefined;
};

/** Reads another site's image again with CORS, which most image services allow. */
const reload = (src: string, wait: number): Promise<HTMLImageElement | null> =>
  new Promise((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => resolve(null), wait);
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });

/** Every visible image and canvas under the roots, copied as a data URL where the page lets us read it. */
export async function capturePictures(
  roots: readonly Element[],
  wait = 3000,
  budget = PICTURE_BUDGET
): Promise<Map<Element, string>> {
  const out = new Map<Element, string>();
  let left = budget;
  // Pictures past the shared budget stay labelled boxes.
  const keep = (el: Element, url: string | undefined | null) => {
    if (!url || url.length > left) return;
    left -= url.length;
    out.set(el, url);
  };
  const els = roots.flatMap((root) => [
    ...(['IMG', 'CANVAS', 'VIDEO'].includes(root.tagName.toUpperCase())
      ? [root]
      : []),
    ...Array.from(root.querySelectorAll('img, canvas, video')),
  ]);
  await Promise.all(
    els.map(async (node) => {
      const tag = node.tagName.toUpperCase();
      try {
        if (tag === 'VIDEO') {
          // The frame showing now, as a still.
          const v = node as HTMLVideoElement;
          if (v.readyState < 2 || !v.videoWidth) return;
          const url = draw(v, v, { w: v.videoWidth, h: v.videoHeight });
          keep(node, url);
          return;
        }
        if (tag === 'CANVAS') {
          const c = node as HTMLCanvasElement;
          const url = draw(c, c, { w: c.width, h: c.height });
          keep(node, url);
          return;
        }
        const img = node as HTMLImageElement;
        if (!img.complete || !img.naturalWidth) return;
        const natural = { w: img.naturalWidth, h: img.naturalHeight };
        const url = draw(img, img, natural);
        if (url) {
          keep(node, url);
          return;
        }
        const again = img.currentSrc || img.src;
        if (!/^https?:/.test(again)) return;
        const fresh = await reload(again, wait);
        const late = fresh && draw(img, fresh, natural);
        keep(node, late);
      } catch {
        // A picture the page won't let us read stays a labelled box.
      }
    })
  );
  return out;
}
