import { isAnimatedImage } from './animatedImage';

export type GuidedLearningMediaKind = 'image' | 'video';

export const GL_MEDIA_ACCEPT =
  'image/*,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov';

export const GL_MAX_IMAGE_BYTES = 15 * 1024 * 1024;
export const GL_MAX_VIDEO_BYTES = 200 * 1024 * 1024;

const MAX_IMAGE_DIMENSION = 2560;
const REENCODE_THRESHOLD_BYTES = 600 * 1024;

const VIDEO_MIME_PREFIX = /^video\//;

export function getMediaKind(file: File): GuidedLearningMediaKind | null {
  if (VIDEO_MIME_PREFIX.test(file.type)) return 'video';
  if (file.type.startsWith('image/')) return 'image';
  if (/\.(mp4|webm|mov)$/i.test(file.name)) return 'video';
  if (/\.(png|jpe?g|gif|webp|bmp|avif|svg)$/i.test(file.name)) return 'image';
  return null;
}

export type SlideFileIssue =
  | { code: 'unsupported' }
  | { code: 'tooLarge'; kind: GuidedLearningMediaKind; maxMb: number };

export const isSlideMediaFile = (file: File): boolean =>
  getMediaKind(file) !== null;

export function slideFileIssue(file: File): SlideFileIssue | null {
  const kind = getMediaKind(file);
  if (!kind) return { code: 'unsupported' };
  const max = kind === 'video' ? GL_MAX_VIDEO_BYTES : GL_MAX_IMAGE_BYTES;
  if (file.size > max)
    return { code: 'tooLarge', kind, maxMb: Math.round(max / 1024 / 1024) };
  return null;
}

export function validateSlideFile(file: File): string | null {
  const issue = slideFileIssue(file);
  if (!issue) return null;
  if (issue.code === 'unsupported') {
    return `"${file.name}" isn't a supported file. Use an image (PNG, JPG, GIF, WebP…) or a video (MP4, WebM, MOV).`;
  }
  if (issue.kind === 'video') {
    return `"${file.name}" is too large (max ${issue.maxMb}MB for video). Trim it or record a shorter clip.`;
  }
  return `"${file.name}" is too large (max ${issue.maxMb}MB for images).`;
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

export async function prepareImageForUpload(file: File): Promise<File> {
  const isGifOrSvgByExt = /\.(gif|svg)$/i.test(file.name);
  if (
    file.type === 'image/gif' ||
    file.type === 'image/svg+xml' ||
    isGifOrSvgByExt ||
    typeof document === 'undefined'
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

  const needsResize = Math.max(w, h) > MAX_IMAGE_DIMENSION;
  if (!needsResize && file.size <= REENCODE_THRESHOLD_BYTES) return file;
  if (await isAnimatedImage(file).catch(() => false)) return file;

  const scale = needsResize ? MAX_IMAGE_DIMENSION / Math.max(w, h) : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  let blob = await canvasToBlob(canvas, 'image/webp', 0.85);
  if (!blob || blob.type !== 'image/webp') {
    blob = await canvasToBlob(canvas, 'image/jpeg', 0.85);
  }
  if (!blob || blob.size >= file.size) return file;

  const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
  return new File([blob], `${baseName}.${ext}`, { type: blob.type });
}

export function pickThumbnailUrl(set: {
  imageUrls: string[];
  imageKinds?: GuidedLearningMediaKind[];
  slideThumbnails?: Record<string, string>;
}): string {
  const kinds = set.imageKinds ?? [];
  const idx = set.imageUrls.findIndex(
    (_, i) => (kinds[i] ?? 'image') !== 'video'
  );
  return idx >= 0 ? thumbnailUrl(set.imageUrls[idx], set.slideThumbnails) : '';
}

export const GL_THUMBNAIL_PX = 400;

const DRIVE_SLIDE_URL = /^https:\/\/lh3\.googleusercontent\.com\/d\/[^/?#=]+$/;

export function thumbnailUrl(
  url: string,
  slideThumbnails?: Record<string, string>
): string {
  const stored = slideThumbnails?.[url];
  if (stored) return stored;
  if (DRIVE_SLIDE_URL.test(url)) return `${url}=w${GL_THUMBNAIL_PX}`;
  return url;
}

export function fullSizeSlideUrl(url: string): string {
  return DRIVE_SLIDE_URL.test(url) ? `${url}=s0` : url;
}

export async function makeSlideThumbnail(file: File): Promise<Blob | null> {
  if (
    file.type === 'image/gif' ||
    file.type === 'image/svg+xml' ||
    /\.(gif|svg)$/i.test(file.name) ||
    typeof document === 'undefined'
  ) {
    return null;
  }
  let img: HTMLImageElement;
  try {
    img = await loadImageFromFile(file);
  } catch {
    return null;
  }
  const { naturalWidth: w, naturalHeight: h } = img;
  if (w === 0 || h === 0 || Math.max(w, h) <= GL_THUMBNAIL_PX) return null;
  const scale = GL_THUMBNAIL_PX / Math.max(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await canvasToBlob(canvas, 'image/webp', 0.8);
  return blob?.type === 'image/webp' ? blob : null;
}

export function videoExtensionForMime(mime: string): string {
  if (mime.includes('webm')) return 'webm';
  if (mime.includes('quicktime')) return 'mov';
  return 'mp4';
}
