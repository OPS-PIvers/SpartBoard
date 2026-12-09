// Copies one element to the clipboard as a PNG, at full size with a clear background, for pasting into Canva or Slides.
import { snapshotFontEmbedCss } from '@/components/tours/snapshotFonts';
import { PICTURE_EXCLUDE_ATTR } from '@/utils/sketchPicture';

/** Mark editing aids (dashed zones, the grid) with this so they stay out of a copied image. */
export const COPY_IMAGE_EXCLUDE_ATTR = 'data-copy-image';

/** Longest side of a copied image; Slides and Canva both take this comfortably. */
export const MAX_COPY_SIDE = 4000;

/** Sharp at 4x, smaller for very large elements so the longest side stays within MAX_COPY_SIDE. */
export function copyImageRatio(width: number, height: number): number {
  const longest = Math.max(width, height, 1);
  return Math.max(0.5, Math.min(4, MAX_COPY_SIDE / longest));
}

/** Room around the element for its own shadow, which draws outside its box. */
export function shadowPad(boxShadow: string): number {
  if (!boxShadow || boxShadow === 'none') return 0;
  let pad = 0;
  // Commas inside rgb() belong to a color, not a new shadow.
  for (const shadow of boxShadow.split(/,(?![^(]*\))/)) {
    if (/\binset\b/.test(shadow)) continue;
    const [x = 0, y = 0, blur = 0, spread = 0] = (
      shadow.match(/-?\d*\.?\d+px/g) ?? []
    ).map((n) => parseFloat(n));
    pad = Math.max(pad, Math.max(Math.abs(x), Math.abs(y)) + blur + spread);
  }
  return Math.min(48, Math.ceil(pad));
}

export interface CopyImageOptions {
  /** Leave out the element's own ring or shadow, such as a selection ring. */
  dropShadow?: boolean;
}

/** Lets a hover or press fade finish, so the image shows the element at rest. */
async function settle(element: HTMLElement, maxMs = 400): Promise<void> {
  const running = element.getAnimations?.({ subtree: true }) ?? [];
  if (!running.length) return;
  await Promise.race([
    Promise.all(running.map((a) => a.finished.catch(() => undefined))),
    new Promise((resolve) => setTimeout(resolve, maxMs)),
  ]);
}

const excluded = (node: Node): boolean =>
  node instanceof Element &&
  (node.getAttribute(COPY_IMAGE_EXCLUDE_ATTR) === 'exclude' ||
    node.getAttribute(PICTURE_EXCLUDE_ATTR) === 'exclude');

/** What an element draws, in its own unscaled pixels from its top-left: its box, plus children and shadows that spill out of it. */
export interface DrawnBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const clips = (cs: CSSStyleDeclaration): boolean =>
  cs.overflowX !== 'visible' || cs.overflowY !== 'visible';

/** Measures everything the element draws, so a piece bigger than its box copies whole. */
export function drawnBounds(
  element: HTMLElement,
  { dropShadow = false }: CopyImageOptions = {}
): DrawnBounds {
  const box = element.getBoundingClientRect();
  const sx = element.offsetWidth ? box.width / element.offsetWidth : 1;
  const sy = element.offsetHeight ? box.height / element.offsetHeight : 1;
  const own = dropShadow ? 0 : shadowPad(getComputedStyle(element).boxShadow);
  const out: DrawnBounds = {
    left: -own,
    top: -own,
    right: element.offsetWidth + own,
    bottom: element.offsetHeight + own,
  };
  type Clip = DrawnBounds | null;
  const local = (r: DOMRect, pad: number): DrawnBounds => ({
    left: (r.left - box.left) / (sx || 1) - pad,
    top: (r.top - box.top) / (sy || 1) - pad,
    right: (r.right - box.left) / (sx || 1) + pad,
    bottom: (r.bottom - box.top) / (sy || 1) + pad,
  });
  const walk = (parent: Element, clip: Clip) => {
    for (const node of Array.from(parent.children)) {
      if (excluded(node)) continue;
      const cs = getComputedStyle(node);
      if (cs.display === 'none') continue;
      const rect = node.getBoundingClientRect();
      const hidden =
        cs.visibility === 'hidden' ||
        // Screen-reader-only text is a clipped 1px box.
        (rect.width <= 1 && rect.height <= 1) ||
        rect.width <= 0 ||
        rect.height <= 0;
      if (!hidden) {
        let r = local(rect, shadowPad(cs.boxShadow));
        if (clip)
          r = {
            left: Math.max(r.left, clip.left),
            top: Math.max(r.top, clip.top),
            right: Math.min(r.right, clip.right),
            bottom: Math.min(r.bottom, clip.bottom),
          };
        if (r.right > r.left && r.bottom > r.top) {
          out.left = Math.min(out.left, r.left);
          out.top = Math.min(out.top, r.top);
          out.right = Math.max(out.right, r.right);
          out.bottom = Math.max(out.bottom, r.bottom);
        }
      }
      if (node.tagName.toLowerCase() === 'svg') continue;
      walk(node, clips(cs) ? local(rect, 0) : clip);
    }
  };
  // A box that clips its children draws nothing outside itself.
  if (!clips(getComputedStyle(element))) walk(element, null);
  return {
    left: Math.floor(out.left),
    top: Math.floor(out.top),
    right: Math.ceil(out.right),
    bottom: Math.ceil(out.bottom),
  };
}

/** Renders the element at its own size, wherever it sits and however the canvas is zoomed. */
export async function renderElementImage(
  element: HTMLElement,
  options: CopyImageOptions = {}
): Promise<Blob> {
  const { toBlob } = await import('html-to-image');
  await settle(element);
  const width = element.offsetWidth;
  const height = element.offsetHeight;
  const b = drawnBounds(element, options);
  const outW = b.right - b.left;
  const outH = b.bottom - b.top;
  const blob = await toBlob(element, {
    pixelRatio: copyImageRatio(outW, outH),
    width: outW,
    height: outH,
    // Never let the library read web-font sheets itself: it writes every rule into the live page.
    fontEmbedCSS: await snapshotFontEmbedCss(document),
    style: {
      position: 'relative',
      left: '0',
      top: '0',
      right: 'auto',
      bottom: 'auto',
      inset: 'auto',
      margin: `${-b.top}px 0 0 ${-b.left}px`,
      width: `${width}px`,
      height: `${height}px`,
      transform: 'none',
      translate: 'none',
      ...(options.dropShadow ? { boxShadow: 'none' } : {}),
    },
    filter: (node) => !excluded(node),
  });
  if (!blob) throw new Error('Could not render the element');
  return blob;
}

/** True once the image is on the clipboard. */
export async function copyElementImage(
  element: HTMLElement,
  options?: CopyImageOptions
): Promise<boolean> {
  if (
    typeof ClipboardItem === 'undefined' ||
    typeof navigator.clipboard?.write !== 'function'
  )
    return false;
  try {
    // The promise goes straight in, so Safari still counts the click that started the copy.
    await navigator.clipboard.write([
      new ClipboardItem({
        'image/png': renderElementImage(element, options),
      }),
    ]);
    return true;
  } catch {
    return false;
  }
}
