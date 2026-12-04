// Playground Sketch picture (UI_PLAYGROUND.md D10): a PNG of the canvas in admin-only Storage that the connector's get_sketch returns.
import { toPng } from 'html-to-image';
import { doc, updateDoc } from 'firebase/firestore';
import { deleteObject, ref, uploadBytes } from 'firebase/storage';
import { db, storage } from '@/config/firebase';
import { snapshotFontEmbedCss } from '@/components/tours/snapshotFonts';
import { SKETCHES_COLLECTION } from '@/types/sketch';
import { logError } from '@/utils/logError';

const isNotFound = (err: unknown): boolean =>
  typeof err === 'object' &&
  err !== null &&
  'code' in err &&
  err.code === 'not-found';

/** Must match sketchPicturePath in functions/src/mcp/sketchTools.ts and the storage.rules match. */
export const sketchPicturePath = (sketchId: string): string =>
  `${SKETCHES_COLLECTION}/${sketchId}/picture.png`;

/** Longest side of the saved picture; enough to read labels, small enough for a chat. */
export const MAX_PICTURE_SIDE = 2400;
/** storage.rules refuses anything larger. */
export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;
/** Quiet time after the last change before a picture is taken. */
export const PICTURE_DELAY_MS = 4000;

/** Mark selection handles, guides and other editing aids with this so they stay out of the picture. */
export const PICTURE_EXCLUDE_ATTR = 'data-sketch-picture';

/** The device-pixel ratio that keeps the picture's longest side within MAX_PICTURE_SIDE, never above 2. */
export function pictureRatio(width: number, height: number): number {
  const longest = Math.max(width, height, 1);
  return Math.max(0.1, Math.min(2, MAX_PICTURE_SIDE / longest));
}

/** Renders an element (and any same-origin iframes inside it) to a PNG blob. */
export async function renderSketchPicture(element: HTMLElement): Promise<Blob> {
  const width = element.scrollWidth || element.offsetWidth;
  const height = element.scrollHeight || element.offsetHeight;
  const dataUrl = await toPng(element, {
    pixelRatio: pictureRatio(width, height),
    width,
    height,
    backgroundColor: '#ffffff',
    // Never let the library read web-font sheets itself: it writes every rule into the live page.
    fontEmbedCSS: await snapshotFontEmbedCss(document),
    filter: (node) =>
      !(node instanceof HTMLElement) ||
      node.getAttribute(PICTURE_EXCLUDE_ATTR) !== 'exclude',
  });
  const blob = await (await fetch(dataUrl)).blob();
  if (blob.size > MAX_PICTURE_BYTES)
    throw new Error('Sketch picture is larger than 5 MB');
  return blob;
}

/** Renders the element, uploads it over the Sketch's picture and records when. */
export async function saveSketchPicture(
  sketchId: string,
  element: HTMLElement,
  now: () => number = Date.now
): Promise<void> {
  const blob = await renderSketchPicture(element);
  const path = sketchPicturePath(sketchId);
  await uploadBytes(ref(storage, path), blob, {
    contentType: 'image/png',
    cacheControl: 'no-cache',
  });
  // Only these two fields, so a picture never overwrites the canvas's own autosave.
  try {
    await updateDoc(doc(db, SKETCHES_COLLECTION, sketchId), {
      picturePath: path,
      pictureUpdatedAt: now(),
    });
  } catch (err) {
    // The Sketch was deleted while uploading: take the picture back out.
    if (isNotFound(err)) await deleteObject(ref(storage, path));
    throw err;
  }
}

export interface SketchPictureSaver {
  /** Call after each autosave; the picture is taken once changes stop for PICTURE_DELAY_MS. */
  schedule: () => void;
  /** Takes the picture now if one is waiting (e.g. when leaving the page). */
  flush: () => Promise<void>;
  cancel: () => void;
}

/** Debounced, one-at-a-time picture saving for the Playground page. */
export function createSketchPictureSaver(
  sketchId: string,
  getElement: () => HTMLElement | null,
  delayMs = PICTURE_DELAY_MS,
  save: typeof saveSketchPicture = saveSketchPicture
): SketchPictureSaver {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> | null = null;
  let again = false;

  const take = async (): Promise<void> => {
    if (running) {
      again = true;
      return running;
    }
    const element = getElement();
    if (!element) return;
    running = save(sketchId, element)
      .catch((err: unknown) => {
        // A missing picture only costs Claude the image; the Sketch itself is saved.
        logError('sketchPicture.save', err, { sketchId });
      })
      .finally(() => {
        running = null;
        if (again) {
          again = false;
          void take();
        }
      });
    return running;
  };

  return {
    schedule: () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void take();
      }, delayMs);
    },
    flush: async () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
        void take();
      }
      // Wait out the running save and the follow-up a newer change queued behind it.
      while (running) await running;
    },
    cancel: () => {
      if (timer) clearTimeout(timer);
      timer = null;
      again = false;
    },
  };
}
