export const MAX_IMAGE_DIMENSION = 2560;
export const MAX_BACKGROUND_IMAGE_DIMENSION = 3840;
export const REENCODE_THRESHOLD_BYTES = 600 * 1024;

const QUALITY = 0.85;
const COMPRESSIBLE_TYPES = /^image\/(png|jpeg|webp|bmp)$/i;
const COMPRESSIBLE_NAMES = /\.(png|jpe?g|webp|bmp)$/i;

export interface ImageCompressionOptions {
  maxDimension?: number;
}

export function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Could not read "${file.name}" as an image.`));
    };
    img.src = url;
  });
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number
): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

const ascii = (bytes: Uint8Array, offset: number, text: string): boolean =>
  [...text].every((char, i) => bytes[offset + i] === char.charCodeAt(0));

function isAnimatedPng(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    if (ascii(bytes, offset + 4, 'acTL')) return true;
    if (ascii(bytes, offset + 4, 'IDAT')) return false;
    offset += view.getUint32(offset) + 12;
  }
  return false;
}

const isAnimatedWebp = (bytes: Uint8Array): boolean =>
  ascii(bytes, 8, 'WEBP') &&
  ascii(bytes, 12, 'VP8X') &&
  (bytes[20] & 0x02) !== 0;

async function isAnimated(file: File): Promise<boolean> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (ascii(bytes, 1, 'PNG')) return isAnimatedPng(bytes);
    return ascii(bytes, 0, 'RIFF') && isAnimatedWebp(bytes);
  } catch {
    return false;
  }
}

function hasTransparency(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): boolean {
  const { data } = ctx.getImageData(0, 0, width, height);
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 255) return true;
  }
  return false;
}

export async function prepareImageForUpload(
  file: File,
  { maxDimension = MAX_IMAGE_DIMENSION }: ImageCompressionOptions = {}
): Promise<File> {
  const isGifOrSvgByExt = /\.(gif|svg)$/i.test(file.name);
  if (
    file.type === 'image/gif' ||
    file.type === 'image/svg+xml' ||
    isGifOrSvgByExt ||
    typeof document === 'undefined' ||
    (await isAnimated(file))
  ) {
    return file;
  }

  let img: HTMLImageElement;
  try {
    img = await loadImageFromFile(file);
  } catch {
    return file;
  }

  const { naturalWidth: w, naturalHeight: h } = img;
  if (w === 0 || h === 0) return file;

  const needsResize = Math.max(w, h) > maxDimension;
  if (!needsResize && file.size <= REENCODE_THRESHOLD_BYTES) return file;

  const scale = needsResize ? maxDimension / Math.max(w, h) : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  let blob = await canvasToBlob(canvas, 'image/webp', QUALITY);
  if (!blob || blob.type !== 'image/webp') {
    const fallback = hasTransparency(ctx, canvas.width, canvas.height)
      ? 'image/png'
      : 'image/jpeg';
    blob = await canvasToBlob(canvas, fallback, QUALITY);
  }
  if (!blob || blob.size >= file.size) return file;

  const ext = blob.type.split('/')[1].replace('jpeg', 'jpg');
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
  return new File([blob], `${baseName}.${ext}`, { type: blob.type });
}

export async function compressImageForUpload(
  file: File,
  options: ImageCompressionOptions = {}
): Promise<File> {
  const compressible = file.type
    ? COMPRESSIBLE_TYPES.test(file.type)
    : COMPRESSIBLE_NAMES.test(file.name);
  if (!compressible || file.size <= REENCODE_THRESHOLD_BYTES) return file;
  try {
    return await prepareImageForUpload(file, options);
  } catch {
    return file;
  }
}
