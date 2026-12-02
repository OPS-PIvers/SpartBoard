// Redraws a picture the inbox can't take (SVG, BMP, or over 5 MB) as a PNG or JPEG, in the Schoology page.

import { MAX_PICTURE_BYTES } from './payload';

// The longest side after redrawing; plenty for a quiz picture on a projector.
export const REDRAW_MAX_SIDE = 2000;

const SVG_START =
  /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i;

export function looksLikeSvg(bytes: Uint8Array): boolean {
  const head = new TextDecoder().decode(bytes.subarray(0, 2048));
  return SVG_START.test(head);
}

/** The size to draw at: the picture's own, shrunk so neither side passes `max`. */
export function fitWithin(
  width: number,
  height: number,
  max = REDRAW_MAX_SIDE
): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height, 1));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

async function loadSvg(bytes: Uint8Array): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(bytes)], { type: 'image/svg+xml' })
  );
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A PNG for a drawing, a JPEG for a photo; null when the browser can't decode it. */
export async function redrawPicture(
  bytes: Uint8Array
): Promise<Uint8Array | null> {
  const svg = looksLikeSvg(bytes);
  const source: CanvasImageSource & { width: number; height: number } = svg
    ? await loadSvg(bytes)
    : await createImageBitmap(new Blob([new Uint8Array(bytes)]));
  // An SVG with no size of its own draws at a sensible width.
  const { width, height } = fitWithin(
    source.width || REDRAW_MAX_SIDE,
    source.height || REDRAW_MAX_SIDE
  );
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) return null;
  if (!svg) {
    // JPEG has no transparency, so a clear background stays white rather than black.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
  }
  context.drawImage(source, 0, 0, width, height);
  if ('close' in source && typeof source.close === 'function') source.close();
  let blob = await canvas.convertToBlob(
    svg ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.85 }
  );
  if (blob.size > MAX_PICTURE_BYTES)
    blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.7 });
  return new Uint8Array(await blob.arrayBuffer());
}
