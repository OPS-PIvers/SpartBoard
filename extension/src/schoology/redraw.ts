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

// A bigger picture is refused before decoding, which would need gigabytes of memory.
export const MAX_REDRAW_PIXELS = 50_000_000;

const u16be = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];
const u16le = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8);
const u32be = (b: Uint8Array, at: number) =>
  ((b[at] << 24) >>> 0) + ((b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]);
const i32le = (b: Uint8Array, at: number) =>
  b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24);

/** Width and height from a PNG, GIF, BMP, JPEG or WebP header; null for anything else. */
export function pictureSize(
  b: Uint8Array
): { width: number; height: number } | null {
  if (b.length < 30) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
    return { width: u32be(b, 16), height: u32be(b, 20) };
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46)
    return { width: u16le(b, 6), height: u16le(b, 8) };
  if (b[0] === 0x42 && b[1] === 0x4d)
    return { width: Math.abs(i32le(b, 18)), height: Math.abs(i32le(b, 22)) };
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) {
    const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (chunk === 'VP8X')
      return {
        width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)),
        height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)),
      };
    if (chunk === 'VP8 ')
      return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
    if (chunk === 'VP8L') {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      };
    }
    return null;
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let at = 2;
    while (at + 9 < b.length) {
      if (b[at] !== 0xff) return null;
      const marker = b[at + 1];
      // Start-of-frame markers carry the size; C4, C8 and CC are not frames.
      if (
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc
      )
        return { width: u16be(b, at + 7), height: u16be(b, at + 5) };
      at += 2 + u16be(b, at + 2);
    }
  }
  return null;
}

/** A PNG for a drawing, a JPEG for a photo; null when the browser can't decode it. */
export async function redrawPicture(
  bytes: Uint8Array
): Promise<Uint8Array | null> {
  const svg = looksLikeSvg(bytes);
  const size = svg ? null : pictureSize(bytes);
  if (!svg && (!size || size.width * size.height > MAX_REDRAW_PIXELS))
    return null;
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
  // JPEG has no transparency, so a clear background stays white rather than black.
  const draw = (white: boolean) => {
    context.clearRect(0, 0, width, height);
    if (white) {
      context.fillStyle = '#fff';
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(source, 0, 0, width, height);
  };
  draw(!svg);
  let blob = await canvas.convertToBlob(
    svg ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.85 }
  );
  if (blob.size > MAX_PICTURE_BYTES) {
    if (svg) draw(true);
    blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.7 });
  }
  if ('close' in source && typeof source.close === 'function') source.close();
  return new Uint8Array(await blob.arrayBuffer());
}
