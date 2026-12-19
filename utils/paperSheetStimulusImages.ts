import type { PaperSheetStimulus } from '@/types';
import { isActiveDocumentType } from '@/utils/quizDocumentImport/rasterPicture';
import { driveImageUrl } from './quizStimuli';

export interface StimulusImageDeps {
  downloadAsBlob: (fileId: string) => Promise<Blob | null>;
  preload: (url: string) => Promise<boolean>;
  createObjectUrl: (blob: Blob) => string;
  revokeObjectUrl: (url: string) => void;
}

export interface ResolvedStimulusImages {
  src: Record<string, string>;
  failed: PaperSheetStimulus[];
  release: () => void;
}

export function stimulusLoadErrorMessage(
  failed: readonly PaperSheetStimulus[]
): string {
  const names = failed.map((s) => `"${s.label}"`).join(', ');
  return failed.length === 1
    ? `Couldn't load ${names} — is it still in your Drive?`
    : `Couldn't load ${names} — are they still in your Drive?`;
}

const isImage = (s: PaperSheetStimulus): boolean => s.source === 'image';

export async function resolveStimulusImages(
  stimuli: readonly PaperSheetStimulus[],
  deps: StimulusImageDeps
): Promise<ResolvedStimulusImages> {
  const src: Record<string, string> = {};
  const failed: PaperSheetStimulus[] = [];
  const objectUrls: string[] = [];

  await Promise.all(
    stimuli.filter(isImage).map(async (stimulus) => {
      if (stimulus.driveFileId) {
        const blob = await deps
          .downloadAsBlob(stimulus.driveFileId)
          .catch(() => null);
        if (
          blob?.type.startsWith('image/') &&
          !isActiveDocumentType(blob.type)
        ) {
          const url = deps.createObjectUrl(blob);
          objectUrls.push(url);
          src[stimulus.id] = url;
          return;
        }
      }
      const publicUrl = stimulus.driveFileId
        ? driveImageUrl(stimulus.driveFileId)
        : stimulus.url;
      if (publicUrl && (await deps.preload(publicUrl).catch(() => false))) {
        src[stimulus.id] = publicUrl;
        return;
      }
      failed.push(stimulus);
    })
  );

  return {
    src,
    failed: stimuli.filter((s) => failed.includes(s)),
    release: () => {
      for (const url of objectUrls) deps.revokeObjectUrl(url);
      objectUrls.length = 0;
    },
  };
}

const SHARED_BLOB_TTL_MS = 30_000;
const sharedBlobs = new Map<string, Promise<Blob | null>>();

export function sharedStimulusBlob(
  fileId: string,
  read: (fileId: string) => Promise<Blob | null>
): Promise<Blob | null> {
  const held = sharedBlobs.get(fileId);
  if (held) return held;
  const p = read(fileId).catch(() => null);
  sharedBlobs.set(fileId, p);
  const drop = () => {
    if (sharedBlobs.get(fileId) === p) sharedBlobs.delete(fileId);
  };
  const evict = setTimeout(drop, SHARED_BLOB_TTL_MS);
  void p.then((blob) => {
    if (!blob) {
      clearTimeout(evict);
      drop();
    }
  });
  return p;
}

export const clearSharedStimulusBlobs = (): void => sharedBlobs.clear();

export function browserStimulusImageDeps(
  downloadAsBlob: (fileId: string) => Promise<Blob | null>
): StimulusImageDeps {
  return {
    downloadAsBlob,
    preload: (url) =>
      new Promise<boolean>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(true);
        img.onerror = () => resolve(false);
        img.src = url;
      }),
    createObjectUrl: (blob) => URL.createObjectURL(blob),
    revokeObjectUrl: (url) => URL.revokeObjectURL(url),
  };
}
