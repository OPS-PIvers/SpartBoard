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
  const lengths = (boxShadow.match(/-?\d*\.?\d+px/g) ?? []).map((n) =>
    Math.abs(parseFloat(n))
  );
  return Math.min(48, Math.ceil(lengths.reduce((a, b) => a + b, 0)));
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

/** Renders the element at its own size, wherever it sits and however the canvas is zoomed. */
export async function renderElementImage(
  element: HTMLElement,
  { dropShadow = false }: CopyImageOptions = {}
): Promise<Blob> {
  const { toBlob } = await import('html-to-image');
  await settle(element);
  const width = element.offsetWidth;
  const height = element.offsetHeight;
  const pad = dropShadow ? 0 : shadowPad(getComputedStyle(element).boxShadow);
  const blob = await toBlob(element, {
    pixelRatio: copyImageRatio(width + pad * 2, height + pad * 2),
    width: width + pad * 2,
    height: height + pad * 2,
    // Never let the library read web-font sheets itself: it writes every rule into the live page.
    fontEmbedCSS: await snapshotFontEmbedCss(document),
    style: {
      position: 'relative',
      left: '0',
      top: '0',
      right: 'auto',
      bottom: 'auto',
      inset: 'auto',
      margin: `${pad}px`,
      width: `${width}px`,
      height: `${height}px`,
      transform: 'none',
      translate: 'none',
      ...(dropShadow ? { boxShadow: 'none' } : {}),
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
