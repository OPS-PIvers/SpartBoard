import type { WebTourOriginalPicture, WebTourPicture } from '@/types';

export const WEB_TOUR_PICTURES_PREFIX = 'web_tour_pictures';

export function isWebTourPicturePath(setId: string, path: string): boolean {
  const prefix = `${WEB_TOUR_PICTURES_PREFIX}/${setId}/`;
  return (
    setId.length > 0 &&
    !setId.includes('/') &&
    path.startsWith(prefix) &&
    path.length > prefix.length &&
    !path.slice(prefix.length).includes('/')
  );
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const isSize = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0;

function parseBox(v: unknown): WebTourPicture['target'] {
  if (!isObj(v)) return undefined;
  const { x, y, w, h } = v;
  const inside = (n: unknown): n is number =>
    typeof n === 'number' && n >= 0 && n <= 1;
  return inside(x) && inside(y) && inside(w) && inside(h)
    ? { x, y, w, h }
    : undefined;
}

function parseOriginal(
  setId: string,
  v: unknown
): WebTourOriginalPicture | undefined {
  if (!isObj(v) || typeof v.path !== 'string') return undefined;
  const { path, w, h } = v;
  const crop = parseBox(v.crop);
  return isWebTourPicturePath(setId, path) && isSize(w) && isSize(h) && crop
    ? { path, w, h, crop }
    : undefined;
}

function parseRunPicture(setId: string, v: unknown): WebTourPicture | null {
  if (!isObj(v) || typeof v.path !== 'string') return null;
  const { path, w, h, cssW } = v;
  if (!isWebTourPicturePath(setId, path) || !isSize(w) || !isSize(h))
    return null;
  const target = parseBox(v.target);
  const original = parseOriginal(setId, v.original);
  return {
    path,
    w,
    h,
    ...(target ? { target } : {}),
    ...(isSize(cssW) ? { cssW } : {}),
    ...(original ? { original } : {}),
    ...(v.handBlurred === false ? { handBlurred: false } : {}),
  };
}

export function parseRunPictures(
  setId: string,
  raw: unknown
): Record<string, WebTourPicture> {
  const out: Record<string, WebTourPicture> = {};
  if (!isObj(raw)) return out;
  for (const [stepId, v] of Object.entries(raw)) {
    const picture = parseRunPicture(setId, v);
    if (picture) out[stepId] = picture;
  }
  return out;
}
