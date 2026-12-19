import type { CropFraction } from '../recorder/geometry';
import type { RedactRect } from '@/components/widgets/GuidedLearning/utils/redactImage';
import { isObj, isStr } from '@/components/tours/web/recorderProtocol';
import type { RawCapture, RecorderPick } from '../recorder/messages';
import { blobToDataUrl } from './pictures';

export interface PanelStep {
  capture: Omit<RawCapture, 'screenshot'>;
  picture: Blob | null;
  blur: RedactRect[];
  tip: string;
  note: string;
  pending: boolean;
  fixFor?: RecorderPick;
  original?: { blob: Blob; w: number; h: number; crop: CropFraction };
}

export interface Unsent {
  steps: PanelStep[];
  fix: PanelStep | null;
}

export const UNSENT_KEY = 'recorder.unsent';

const store = () => chrome.storage.session;

const encoded = new WeakMap<Blob, Promise<string>>();
const dataUrlOf = (blob: Blob) => {
  let url = encoded.get(blob);
  if (!url) {
    url = blobToDataUrl(blob);
    encoded.set(blob, url);
  }
  return url;
};

interface StoredStep {
  capture: Omit<RawCapture, 'screenshot'>;
  picture: string | null;
  blur: RedactRect[];
  tip: string;
  note?: string;
  fixFor?: RecorderPick;
}

const toStored = async (s: PanelStep): Promise<StoredStep> => ({
  capture: s.capture,
  picture: s.picture ? await dataUrlOf(s.picture) : null,
  blur: s.blur,
  tip: s.tip,
  ...(s.note ? { note: s.note } : {}),
  ...(s.fixFor ? { fixFor: s.fixFor } : {}),
});

const fromStored = async (v: unknown): Promise<PanelStep | null> => {
  if (!isObj(v) || !isObj(v.capture) || !isStr(v.capture.id)) return null;
  const picture =
    isStr(v.picture, Infinity) && v.picture.startsWith('data:image/')
      ? await (await fetch(v.picture)).blob()
      : null;
  return {
    capture: v.capture as unknown as PanelStep['capture'],
    picture,
    blur: Array.isArray(v.blur) ? (v.blur as RedactRect[]) : [],
    tip: isStr(v.tip) ? v.tip : '',
    note: isStr(v.note) ? v.note : '',
    pending: false,
    ...(isObj(v.fixFor) && isStr(v.fixFor.setId) && isStr(v.fixFor.stepId)
      ? { fixFor: { setId: v.fixFor.setId, stepId: v.fixFor.stepId } }
      : {}),
  };
};

export async function loadUnsent(): Promise<Unsent> {
  try {
    const got = (await store().get(UNSENT_KEY))[UNSENT_KEY];
    if (!isObj(got)) return { steps: [], fix: null };
    const steps = Array.isArray(got.steps)
      ? (await Promise.all(got.steps.map(fromStored))).filter(
          (s): s is PanelStep => s !== null
        )
      : [];
    return { steps, fix: await fromStored(got.fix) };
  } catch {
    return { steps: [], fix: null };
  }
}

let saving: Promise<boolean> = Promise.resolve(true);

export function saveUnsent(unsent: Unsent): Promise<boolean> {
  saving = saving.then(() => write(unsent));
  return saving;
}

async function write({ steps, fix }: Unsent): Promise<boolean> {
  try {
    const ready = steps.filter((s) => !s.pending);
    if (ready.length === 0 && (!fix || fix.pending)) {
      await store().remove(UNSENT_KEY);
      return true;
    }
    await store().set({
      [UNSENT_KEY]: {
        steps: await Promise.all(ready.map(toStored)),
        fix: fix && !fix.pending ? await toStored(fix) : null,
      },
    });
    return true;
  } catch {
    await store()
      .remove(UNSENT_KEY)
      .catch(() => undefined);
    return false;
  }
}
