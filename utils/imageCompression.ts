import { canvasToBlob, loadImageFromFile } from './guidedLearningMedia';

export const MAX_IMAGE_DIMENSION = 2560;
export const MAX_BACKGROUND_IMAGE_DIMENSION = 3840;
export const REENCODE_THRESHOLD_BYTES = 600 * 1024;

const PHOTO_QUALITY = 0.85;

type SourceKind = 'jpeg' | 'png' | 'webp' | 'bmp';

export interface ImageCompressionOptions {
  maxDimension?: number;
}

const KIND_BY_TYPE: Record<string, SourceKind> = {
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/pjpeg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'image/x-ms-bmp': 'bmp',
};

const KIND_BY_EXTENSION: Record<string, SourceKind> = {
  jpg: 'jpeg',
  jpeg: 'jpeg',
  png: 'png',
  webp: 'webp',
  bmp: 'bmp',
};

const NEVER_REENCODED_TYPES = /^(video\/|image\/(gif|svg\+xml|hei[cf]|avif))/;

function sourceKind(file: File): SourceKind | null {
  const type = file.type.toLowerCase();
  if (NEVER_REENCODED_TYPES.test(type)) return null;
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  return KIND_BY_TYPE[type] ?? KIND_BY_EXTENSION[extension] ?? null;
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
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (ascii(bytes, 1, 'PNG')) return isAnimatedPng(bytes);
  return ascii(bytes, 0, 'RIFF') && isAnimatedWebp(bytes);
}

async function encode(
  img: HTMLImageElement,
  scale: number,
  kind: SourceKind
): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  try {
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    if (kind === 'png' || kind === 'bmp')
      return await canvasToBlob(canvas, 'image/png');
    const webp = await canvasToBlob(canvas, 'image/webp', PHOTO_QUALITY);
    if (webp?.type === 'image/webp') return webp;
    return kind === 'jpeg'
      ? await canvasToBlob(canvas, 'image/jpeg', PHOTO_QUALITY)
      : await canvasToBlob(canvas, 'image/png');
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function compressImageForUpload(
  file: File,
  { maxDimension = MAX_IMAGE_DIMENSION }: ImageCompressionOptions = {}
): Promise<File> {
  const kind = sourceKind(file);
  if (!kind || file.size <= REENCODE_THRESHOLD_BYTES) return file;
  try {
    if (await isAnimated(file)) return file;
    const img = await loadImageFromFile(file);
    const longSide = Math.max(img.naturalWidth, img.naturalHeight);
    const needsResize = longSide > maxDimension;
    const resizeOnly = kind === 'png' || kind === 'webp';
    if (longSide === 0 || (resizeOnly && !needsResize)) return file;

    const blob = await encode(
      img,
      needsResize ? maxDimension / longSide : 1,
      kind
    );
    if (!blob || blob.size >= file.size) return file;

    const ext = blob.type.split('/')[1].replace('jpeg', 'jpg');
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
    return new File([blob], `${baseName}.${ext}`, { type: blob.type });
  } catch {
    return file;
  }
}
