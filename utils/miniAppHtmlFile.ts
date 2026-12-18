import type { MiniAppHtmlFile } from '@/types';
import {
  uploadDriveAsset,
  type DriveAssetDrive,
} from '@/utils/driveAssetUpload';

export const MINI_APP_INLINE_MAX_BYTES = 900_000;
export const MINI_APP_DRIVE_FOLDER = 'Assets/MiniApps';
export const MINI_APP_NEEDS_DRIVE_MESSAGE =
  'Connect Google Drive to save apps over 1 MB.';

const CACHE_NAME = 'mini-app-html-v1';
const CACHE_KEEP = 8;

export interface MiniAppHtmlSource {
  html: string;
  htmlFile?: MiniAppHtmlFile;
}

export class MiniAppHtmlError extends Error {}

export const miniAppHtmlBytes = (html: string): number =>
  new TextEncoder().encode(html).length;

export const isDriveHtml = (src: MiniAppHtmlSource): boolean =>
  !src.html && !!src.htmlFile;

export const miniAppSize = (src: MiniAppHtmlSource): number =>
  isDriveHtml(src) ? (src.htmlFile?.bytes ?? 0) : src.html.length;

export interface MiniAppHtmlStoreContext {
  drive: DriveAssetDrive | null;
}

export async function storeMiniAppHtml<
  T extends MiniAppHtmlSource & { title: string },
>(app: T, ctx: MiniAppHtmlStoreContext): Promise<T> {
  if (isDriveHtml(app)) return app;
  const { htmlFile: _old, ...inline } = app;
  const bytes = miniAppHtmlBytes(app.html);
  if (bytes <= MINI_APP_INLINE_MAX_BYTES) return inline as T;
  if (!ctx.drive) throw new MiniAppHtmlError(MINI_APP_NEEDS_DRIVE_MESSAGE);
  const file = await uploadDriveAsset(ctx.drive, {
    blob: new Blob([app.html], { type: 'text/html' }),
    name: `${app.title.trim() || 'Mini App'}.html`,
    folder: MINI_APP_DRIVE_FOLDER,
    audience: 'anyone',
  });
  void cachePut(file.id, app.html);
  const stored = {
    ...inline,
    html: '',
    htmlFile: { driveFileId: file.id, bytes },
  };
  return stored as unknown as T;
}

export const miniAppHtmlUrl = (driveFileId: string): string =>
  `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?alt=media&key=${encodeURIComponent(
    (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined) ?? ''
  )}`;

const cacheKey = (id: string): string =>
  `${globalThis.location?.origin ?? 'https://spartboard.web.app'}/__mini-app-html/${encodeURIComponent(id)}`;

async function openCache(): Promise<Cache | null> {
  try {
    return typeof caches === 'undefined' ? null : await caches.open(CACHE_NAME);
  } catch {
    return null;
  }
}

async function cacheGet(id: string): Promise<string | null> {
  const cache = await openCache();
  const hit = await cache?.match(cacheKey(id)).catch(() => undefined);
  return hit ? hit.text() : null;
}

async function cachePut(id: string, html: string): Promise<void> {
  const cache = await openCache();
  if (!cache) return;
  try {
    await cache.delete(cacheKey(id));
    await cache.put(
      cacheKey(id),
      new Response(html, { headers: { 'Content-Type': 'text/html' } })
    );
    const keys = await cache.keys();
    for (const old of keys.slice(0, Math.max(0, keys.length - CACHE_KEEP)))
      await cache.delete(old);
  } catch {
    // A full or blocked cache only costs a download next time.
  }
}

const inFlight = new Map<string, Promise<string>>();

export function loadMiniAppHtml(file: MiniAppHtmlFile): Promise<string> {
  const id = file.driveFileId;
  const pending = inFlight.get(id);
  if (pending) return pending;
  const load = (async () => {
    const saved = await cacheGet(id);
    if (saved !== null) return saved;
    const res = await fetch(miniAppHtmlUrl(id), { credentials: 'omit' });
    if (!res.ok) throw new Error(`Mini App download failed (${res.status})`);
    const html = await res.text();
    await cachePut(id, html);
    return html;
  })();
  inFlight.set(id, load);
  load.catch(() => inFlight.delete(id));
  return load;
}
