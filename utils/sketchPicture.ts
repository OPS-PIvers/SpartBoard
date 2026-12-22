import { doc, updateDoc } from 'firebase/firestore';
import { deleteObject, ref, uploadBytes } from 'firebase/storage';
import { db, storage } from '@/config/firebase';
import { snapshotFontEmbedCss } from '@/components/tours/snapshotFonts';
import { SKETCHES_COLLECTION } from '@/types/sketch';
import { logError } from '@/utils/logError';
import { loadHtmlToImage } from '@/utils/htmlToImage';

const isNotFound = (err: unknown): boolean =>
  typeof err === 'object' &&
  err !== null &&
  'code' in err &&
  err.code === 'not-found';

export const sketchPicturePath = (sketchId: string): string =>
  `${SKETCHES_COLLECTION}/${sketchId}/picture.png`;

export const MAX_PICTURE_SIDE = 2400;
export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;
export const PICTURE_DELAY_MS = 4000;

export const PICTURE_EXCLUDE_ATTR = 'data-sketch-picture';

export function pictureRatio(width: number, height: number): number {
  const longest = Math.max(width, height, 1);
  return Math.max(0.1, Math.min(2, MAX_PICTURE_SIDE / longest));
}

export async function renderSketchPicture(element: HTMLElement): Promise<Blob> {
  const { toPng } = await loadHtmlToImage();
  const width = element.scrollWidth || element.offsetWidth;
  const height = element.scrollHeight || element.offsetHeight;
  const dataUrl = await toPng(element, {
    pixelRatio: pictureRatio(width, height),
    width,
    height,
    backgroundColor: '#ffffff',
    fontEmbedCSS: await snapshotFontEmbedCss(document),
    filter: (node) =>
      !(node instanceof Element) ||
      node.getAttribute(PICTURE_EXCLUDE_ATTR) !== 'exclude',
  });
  const blob = await (await fetch(dataUrl)).blob();
  if (blob.size > MAX_PICTURE_BYTES)
    throw new Error('Sketch picture is larger than 5 MB');
  return blob;
}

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
  try {
    await updateDoc(doc(db, SKETCHES_COLLECTION, sketchId), {
      picturePath: path,
      pictureUpdatedAt: now(),
    });
  } catch (err) {
    if (isNotFound(err)) await deleteObject(ref(storage, path));
    throw err;
  }
}

export interface SketchPictureSaver {
  schedule: () => void;
  flush: () => Promise<void>;
  cancel: () => void;
}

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
      while (running) await running;
    },
    cancel: () => {
      if (timer) clearTimeout(timer);
      timer = null;
      again = false;
    },
  };
}
