import { createContext, useContext, useEffect, useState } from 'react';
import {
  loadWebTourPicture,
  saveWebTourDraft,
  uploadWebTourPicture,
  type WebTourPictureType,
} from '@/components/tours/webTours';
import type { GuidedLearningSet } from '@/types';
import { webTourEditorDevSeed } from './webEditorDevSeed';

export const PictureCache = createContext<Map<string, Promise<Blob>> | null>(
  null
);

export function usePictureBlob(path: string | undefined): {
  blob: Blob | null;
  failed: boolean;
} {
  const cache = useContext(PictureCache);
  const [state, setState] = useState<{
    path?: string;
    blob: Blob | null;
    failed: boolean;
  }>({ blob: null, failed: false });
  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    let pending = cache?.get(path);
    if (!pending) {
      const seeded = webTourEditorDevSeed()?.pictures;
      pending = seeded
        ? seeded[path]
          ? Promise.resolve(seeded[path])
          : Promise.reject(new Error('No such picture'))
        : loadWebTourPicture(path).then((bytes) => new Blob([bytes]));
      cache?.set(path, pending);
    }
    pending
      .then((blob) => !cancelled && setState({ path, blob, failed: false }))
      .catch(() => {
        cache?.delete(path);
        if (!cancelled) setState({ path, blob: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [cache, path]);
  return state.path === path && path ? state : { blob: null, failed: false };
}

export function uploadStepPicture(
  setId: string,
  blob: Blob,
  type: WebTourPictureType
): Promise<string> {
  const seed = webTourEditorDevSeed();
  if (seed?.offline && seed.pictures) {
    const path = `web_tour_pictures/${setId}/dev-${crypto.randomUUID()}`;
    seed.pictures[path] = blob;
    return Promise.resolve(path);
  }
  return uploadWebTourPicture(setId, blob, type);
}

export function loadStepPicture(path: string): Promise<Blob> {
  const seeded = webTourEditorDevSeed()?.pictures?.[path];
  return seeded
    ? Promise.resolve(seeded)
    : loadWebTourPicture(path).then((b) => new Blob([b]));
}

export const saveStepDraft = (
  set: GuidedLearningSet,
  opts?: { base?: number }
): Promise<void> =>
  webTourEditorDevSeed()?.offline
    ? Promise.resolve()
    : saveWebTourDraft(set, opts);
