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
  el:
    | HTMLImageElement
    | HTMLCanvasElement
    | HTMLVideoElement
    | HTMLIFrameElement
    | SVGSVGElement,
  source: CanvasImageSource,
  natural: { w: number; h: number },
  fit?: string
): string | undefined => {
  const doc = el.ownerDocument;
  const view = doc.defaultView;
  if (!view) return undefined;
  const r = el.getBoundingClientRect();
  const cs = view.getComputedStyle(el);
  const ow = 'offsetWidth' in el ? el.offsetWidth : parseFloat(cs.width) || 0;
  const oh =
    'offsetHeight' in el ? el.offsetHeight : parseFloat(cs.height) || 0;
  const turned = cs.transform !== 'none' || (cs.rotate ?? 'none') !== 'none';
  // Computed lengths are unscaled; the picture is drawn at its on-screen size.
  const k = !turned && ow > 0 && r.width > 0 ? r.width / ow : 1;
  const w = turned ? ow * k : r.width;
  const h = turned ? oh * k : r.height;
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
        ? fitImage(fit ?? cs.objectFit, natural, inner)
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

// The look an SVG part takes from CSS, copied onto it so the drawing stands alone.
const SVG_PAINT = [
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-dashoffset',
  'opacity',
  'font-family',
  'font-size',
  'font-weight',
  'text-anchor',
  'dominant-baseline',
];

/** SVG markup as a compact data URL: attribute quotes turn single, and only what a URL can't hold is escaped. */
export const svgDataUrl = (xml: string): string =>
  `data:image/svg+xml;charset=utf-8,${xml
    .replace(/<[^<>]+>/g, (tag) => tag.replace(/="([^"'<>]*)"/g, "='$1'"))
    // Non-ASCII is escaped too, so the length is the size Firestore stores.
    .replace(/[%#<>"\r\n]|[^ -~\r\n\t]/gu, encodeURIComponent)}`;

/** A drawing as a standalone SVG data URL, painted the way the widget shows it; `turn` keeps its own rotation. */
export const drawingUrl = (
  el: Element,
  cs: CSSStyleDeclaration,
  turn = true
): string | undefined => {
  const view = el.ownerDocument.defaultView;
  if (!view || typeof XMLSerializer === 'undefined') return undefined;
  const w = parseFloat(cs.width);
  const h = parseFloat(cs.height);
  if (!(w > 0 && h > 0)) return undefined;
  const copy = el.cloneNode(true) as Element;
  const from = [el, ...Array.from(el.querySelectorAll('*'))];
  const to = [copy, ...Array.from(copy.querySelectorAll('*'))];
  from.forEach((src, i) => {
    const out = to[i];
    if (!out) return;
    const s = view.getComputedStyle(src);
    const up =
      i > 0 && src.parentElement
        ? view.getComputedStyle(src.parentElement)
        : null;
    // A part repeats only what it doesn't take from its parent; the root's fade stays on its Piece.
    const parts = SVG_PAINT.map((p) => [p, s.getPropertyValue(p)] as const)
      .filter(
        ([p, v]) =>
          v !== '' &&
          !(p === 'opacity' && (i === 0 || v === '1')) &&
          !(
            up &&
            p !== 'opacity' &&
            !src.hasAttribute(p) &&
            up.getPropertyValue(p) === v
          )
      )
      .map(([p, v]) => `${p}:${v}`);
    if (i > 0 && s.transform && s.transform !== 'none')
      parts.push(
        `transform:${s.transform}`,
        `transform-origin:${s.transformOrigin}`,
        `transform-box:${s.transformBox}`
      );
    out.removeAttribute('class');
    out.setAttribute('style', parts.join(';'));
  });
  copy.setAttribute('width', String(w));
  copy.setAttribute('height', String(h));
  copy.setAttribute('x', '0');
  copy.setAttribute('y', '0');
  // The drawing's own turn (a ring rotated to start at the top) is kept on a wrapper.
  const wrap =
    turn && cs.transform && cs.transform !== 'none'
      ? ` style="transform:${cs.transform};transform-origin:${cs.transformOrigin};transform-box:view-box"`
      : '';
  const inner = new XMLSerializer().serializeToString(copy);
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><g${wrap}>${inner}</g></svg>`;
  return svgDataUrl(xml);
};

/** The video id of a YouTube player's address, or undefined. */
export const youTubeId = (src: string): string | undefined => {
  const m =
    /^https:\/\/(?:www\.)?(?:youtube(?:-nocookie)?\.com\/embed\/|youtu\.be\/)([\w-]{6,20})/.exec(
      src
    );
  return m?.[1];
};

/** An iframe's srcdoc page as an SVG picture at the iframe's size; nothing in it runs inside an <img>. */
const pageUrl = (frame: HTMLIFrameElement): string | undefined => {
  const html = frame.getAttribute('srcdoc');
  const w = frame.offsetWidth;
  const h = frame.offsetHeight;
  if (!html || !(w > 0 && h > 0) || typeof DOMParser === 'undefined')
    return undefined;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script').forEach((s) => s.remove());
  const page = new XMLSerializer().serializeToString(doc.documentElement);
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${page}</foreignObject></svg>`;
  return svgDataUrl(xml);
};

/** Reads another site's image again with CORS, which most image services allow. */
const reload = (
  src: string,
  wait: number,
  cors = true
): Promise<HTMLImageElement | null> =>
  new Promise((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => resolve(null), wait);
    if (cors) img.crossOrigin = 'anonymous';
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
    ...Array.from(root.querySelectorAll('img, canvas, video, iframe')),
    // Drawings, not icons: lucide icons stay icon Pieces.
    ...Array.from(root.querySelectorAll('svg')).filter(
      (s) =>
        !s.parentElement?.closest('svg') &&
        !(s.getAttribute('class') ?? '').includes('lucide')
    ),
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
        if (tag === 'IFRAME') {
          // A page written into the widget (an agenda slide) is drawn from its own markup.
          const frame = node as HTMLIFrameElement;
          const video = youTubeId(frame.src);
          if (video) {
            // Another site's player can't be read; its video's still stands in for it.
            const still = await reload(
              `https://i.ytimg.com/vi/${video}/mqdefault.jpg`,
              wait
            );
            if (!still) return;
            const natural = { w: still.naturalWidth, h: still.naturalHeight };
            keep(node, draw(frame, still, natural, 'cover'));
            return;
          }
          const url = pageUrl(frame);
          if (!url) return;
          if (url.length <= MAX_PICTURE) {
            keep(node, url);
            return;
          }
          const img = await reload(url, wait, false);
          const natural = { w: frame.offsetWidth, h: frame.offsetHeight };
          keep(node, img ? draw(frame, img, natural) : undefined);
          return;
        }
        if (tag === 'SVG') {
          // As a drawing when it fits, otherwise as pixels.
          const svg = node as SVGSVGElement;
          const cs = svg.ownerDocument.defaultView?.getComputedStyle(svg);
          if (!cs) return;
          const url = drawingUrl(svg, cs);
          if (!url) return;
          if (url.length <= MAX_PICTURE) {
            keep(node, url);
            return;
          }
          const flat = drawingUrl(svg, cs, false);
          const img = flat ? await reload(flat, wait, false) : null;
          if (!img) return;
          const natural = { w: parseFloat(cs.width), h: parseFloat(cs.height) };
          keep(node, draw(svg, img, natural));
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
