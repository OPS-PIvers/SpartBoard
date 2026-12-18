import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PaperSheetStimulus } from '@/types';
import { useGoogleDrive } from './useGoogleDrive';
import {
  browserStimulusImageDeps,
  resolveStimulusImages,
  sharedStimulusBlob,
} from '@/utils/paperSheetStimulusImages';

export interface PaperSheetStimulusImages {
  src: Record<string, string>;
  failed: PaperSheetStimulus[];
  loading: boolean;
}

const imageKey = (stimuli: readonly PaperSheetStimulus[]): string =>
  stimuli
    .filter((s) => s.source === 'image')
    .map((s) => `${s.id}:${s.driveFileId ?? s.url ?? ''}`)
    .sort()
    .join('|');

interface Resolved {
  key: string;
  src: Record<string, string>;
  failed: PaperSheetStimulus[];
}

export interface PaperSheetStimulusImageOptions {
  publicOnly?: boolean;
}

export function usePaperSheetStimulusImages(
  stimuli: readonly PaperSheetStimulus[],
  options: PaperSheetStimulusImageOptions = {}
): PaperSheetStimulusImages {
  const { driveService, getDriveFileAsBlob } = useGoogleDrive();
  const connected = !!driveService;
  const [resolved, setResolved] = useState<Resolved>({
    key: '',
    src: {},
    failed: [],
  });
  const readRef = useRef(getDriveFileAsBlob);
  useLayoutEffect(() => {
    readRef.current = getDriveFileAsBlob;
  });
  const key = imageKey(stimuli);
  const { publicOnly = false } = options;
  const answered = resolved.key === key ? resolved : null;

  useEffect(() => {
    if (!key) return;
    let live = true;
    let release: (() => void) | null = null;
    void resolveStimulusImages(
      stimuli,
      browserStimulusImageDeps(async (fileId) => {
        if (publicOnly) return null;
        return sharedStimulusBlob(
          fileId,
          async (id) => (await readRef.current(id))?.blob ?? null
        );
      })
    ).then((result) => {
      if (!live) {
        result.release();
        return;
      }
      release = result.release;
      setResolved({ key, src: result.src, failed: result.failed });
    });
    return () => {
      live = false;
      release?.();
    };
    // `stimuli` is re-created on every keystroke; `key` is what actually
    // changes what has to be fetched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, publicOnly, connected]);

  return useMemo(
    () => ({
      src: answered?.src ?? {},
      failed: answered?.failed ?? [],
      loading: !!key && !answered,
    }),
    [key, answered]
  );
}
