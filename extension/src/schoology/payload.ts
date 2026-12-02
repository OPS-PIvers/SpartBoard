// The inbox request (functions/src/schoologyQuizImport.ts parseInboxPayload) built from a read quiz and its pictures (Q7).

import type { SchoologyItem } from './page';
import type { SchoologyRead } from './readResult';

// Match the server's caps: 200 pictures, 5 MB each, 24 MB of base64 per request.
export const MAX_PICTURES = 200;
export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;
export const MAX_PICTURE_CHARS = 24 * 1024 * 1024;
// A bigger download is refused before it is redrawn smaller.
export const MAX_FETCH_BYTES = 25 * 1024 * 1024;

const startsWith = (b: Uint8Array, bytes: number[], at = 0) =>
  bytes.every((x, i) => b[at + i] === x);
const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

/** The picture's type from its first bytes, as the server checks it; Schoology labels files by name, not content. */
export function sniffPicture(b: Uint8Array): string | null {
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47])) return 'image/png';
  if (startsWith(b, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(b, ascii('GIF8'))) return 'image/gif';
  if (startsWith(b, ascii('RIFF')) && startsWith(b, ascii('WEBP'), 8))
    return 'image/webp';
  return null;
}

export interface InboxPicture {
  id: string;
  mime: string;
  name: string;
  data: string;
}

export interface InboxRequest {
  source: {
    kind: SchoologyItem['kind'];
    itemId: string;
    sectionId?: string;
    collectionId?: string;
    url: string;
  };
  folderPath: string[];
  quiz: { title: string; questions: unknown[]; warnings: string[] };
  unsupported: number[];
  settings: SchoologyRead['settings'];
  pictures: InboxPicture[];
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const INLINE = /^data:image\/[\w.+-]+;base64,([A-Za-z0-9+/=\s]+)$/;

/** Pasted pictures sit in the question as data: URLs, too long for the server's ids, so each gets a short one. */
export function shortenInlinePictures(read: SchoologyRead): {
  read: SchoologyRead;
  inline: Map<string, string>;
} {
  const ids = new Map<string, string>();
  for (const url of read.imageUrls)
    if (url.startsWith('data:')) ids.set(url, `inline:${ids.size + 1}`);
  if (ids.size === 0) return { read, inline: new Map() };
  const rename = (url: string) => ids.get(url) ?? url;
  return {
    read: {
      ...read,
      imageUrls: read.imageUrls.map(rename),
      quiz: {
        ...read.quiz,
        questions: read.quiz.questions.map((q) => ({
          ...q,
          imageIds: q.imageIds.map(rename),
        })),
      },
    },
    inline: new Map([...ids].map(([url, id]) => [id, url])),
  };
}

function fromBase64(data: string): Uint8Array {
  const binary = atob(data.replace(/\s/g, ''));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** Ways to get a picture the page itself can't: another site's file, or a redirect the page's CORS blocks. */
export interface PictureSources {
  /** Pasted pictures by their short id. */
  inline?: ReadonlyMap<string, string>;
  /** Downloads through the service worker, which may fetch any site (Assessment pictures live on Learnosity's CDN). */
  elsewhere?: (url: string) => Promise<Uint8Array | null>;
  /** Redraws an SVG, BMP or oversized picture as a PNG or JPEG the server takes; null when it can't. */
  convert?: (bytes: Uint8Array) => Promise<Uint8Array | null>;
}

/** The picture's bytes: decoded from a pasted picture, or downloaded from Schoology or the site it lives on. */
async function pictureBytes(
  url: string,
  get: (url: string) => Promise<Response>,
  origin: string,
  sources: PictureSources
): Promise<Uint8Array | null> {
  const pasted = sources.inline?.get(url);
  if (pasted !== undefined) {
    const data = INLINE.exec(pasted)?.[1];
    // Base64 is 4/3 the size, so this bounds a picture before decoding.
    if (!data || data.length > (MAX_FETCH_BYTES / 3) * 4 + 4096) return null;
    return fromBase64(data);
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(parsed.protocol) || url.length > 2048) return null;
  if (parsed.origin === origin) {
    try {
      const res = await get(url);
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
    } catch {
      // A redirect to Schoology's file host can fail the page's CORS; the worker tries it.
    }
  }
  return sources.elsewhere ? sources.elsewhere(url) : null;
}

/** A picture the server takes as it is, or redrawn into one; null when neither works. */
async function usablePicture(
  bytes: Uint8Array,
  sources: PictureSources,
  tooBig: (bytes: Uint8Array) => boolean
): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const mime = sniffPicture(bytes);
  if (mime && !tooBig(bytes)) return { bytes, mime };
  const redrawn = await sources.convert?.(bytes).catch(() => null);
  const redrawnMime = redrawn ? sniffPicture(redrawn) : null;
  if (!redrawn || !redrawnMime || tooBig(redrawn)) return null;
  return { bytes: redrawn, mime: redrawnMime };
}

/** Gets each picture; one that fails or is too big is left for the server to flag. */
export async function collectPictures(
  urls: readonly string[],
  get: (url: string) => Promise<Response>,
  origin: string,
  sources: PictureSources = {}
): Promise<InboxPicture[]> {
  const pictures: InboxPicture[] = [];
  let total = 0;
  for (const [i, url] of urls.entries()) {
    if (pictures.length >= MAX_PICTURES) break;
    try {
      const bytes = await pictureBytes(url, get, origin, sources);
      if (!bytes) continue;
      const room = MAX_PICTURE_CHARS - total;
      const picture = await usablePicture(
        bytes,
        sources,
        (b) =>
          b.length > MAX_PICTURE_BYTES || Math.ceil(b.length / 3) * 4 > room
      );
      if (!picture) continue;
      const data = toBase64(picture.bytes);
      total += data.length;
      pictures.push({
        id: url,
        mime: picture.mime,
        name: `Image ${i + 1}`,
        data,
      });
    } catch {
      // Skipped; the question gets the missing-image note.
    }
  }
  return pictures;
}

// The server refuses a question with more than 50 images.
const MAX_QUESTION_IMAGES = 50;

const capImages = (q: SchoologyRead['quiz']['questions'][number]) =>
  q.imageIds.length <= MAX_QUESTION_IMAGES
    ? q
    : {
        ...q,
        imageIds: q.imageIds.slice(0, MAX_QUESTION_IMAGES),
        warnings: [
          ...q.warnings,
          `${MAX_QUESTION_IMAGES} image limit reached. Additional images were skipped.`,
        ],
      };

export function inboxRequest(
  item: SchoologyItem,
  read: SchoologyRead,
  courseName: string | null,
  pictures: InboxPicture[],
  url: string
): InboxRequest {
  // The server takes up to 10 folders of 200 characters.
  const folderPath = (read.folderPath ?? (courseName ? [courseName] : []))
    .map((name) => name.trim().slice(0, 200))
    .filter(Boolean)
    .slice(0, 10);
  return {
    source: {
      kind: item.kind,
      itemId: item.itemId,
      ...(item.sectionId ? { sectionId: item.sectionId } : {}),
      ...(item.collectionId ? { collectionId: item.collectionId } : {}),
      url,
    },
    folderPath,
    quiz: {
      title: read.quiz.title.slice(0, 500),
      questions: read.quiz.questions.map(capImages),
      warnings: read.quiz.warnings,
    },
    unsupported: read.unsupported,
    settings: read.settings,
    pictures,
  };
}
