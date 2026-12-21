import { useEffect, useState } from 'react';
import { getDownloadURL, ref as storageRef } from 'firebase/storage';
import { httpsCallable } from 'firebase/functions';
import { auth, functions, storage } from '@/config/firebase';
import { readStaffIdentity } from '@/utils/staffAudience';
import type { ActivityWallSubmission } from '@/types';

export const isSafeHttpUrl = (value: string): boolean => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

export const linkHost = (value: string): string | null => {
  try {
    return new URL(value).hostname || null;
  } catch {
    return null;
  }
};

export const isArchived = (submission: ActivityWallSubmission): boolean =>
  submission.archiveStatus === 'archived' || Boolean(submission.driveFileId);

const STORAGE_BACKED_TYPES = new Set(['photo', 'video', 'file']);

const WALL_MEDIA_PATH = /^activity_wall_media\/([^/]+)\/([^/]+)\/[^/]+$/;

const isStorageRefusal = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  error.code === 'storage/unauthorized';

const mayAskServer = async (): Promise<boolean> => {
  const user = auth.currentUser;
  if (
    !user ||
    user.isAnonymous ||
    !user.providerData.some((info) => info.providerId === 'google.com')
  )
    return false;
  return (await readStaffIdentity(user)) !== null;
};

export const resolveTransitMediaUrl = async (path: string): Promise<string> => {
  try {
    return await getDownloadURL(storageRef(storage, path));
  } catch (error) {
    const match = WALL_MEDIA_PATH.exec(path);
    if (!match || !isStorageRefusal(error) || !(await mayAskServer()))
      throw error;
    const [, sessionId, submissionId] = match;
    const result = await httpsCallable<
      { sessionId: string; submissionId: string },
      { url: string }
    >(
      functions,
      'activityWallMediaUrlV1'
    )({ sessionId, submissionId });
    return result.data.url;
  }
};

export interface MediaUrlState {
  url: string | null;
  failed: boolean;
}

export const useMediaUrl = (
  submission: ActivityWallSubmission
): MediaUrlState => {
  const archived = isArchived(submission);
  const transitPath =
    submission.storagePath ??
    (isSafeHttpUrl(submission.content) ? submission.content : '');
  const storageBacked = STORAGE_BACKED_TYPES.has(submission.type ?? 'text');
  const [resolvedByPath, setResolvedByPath] = useState<Record<string, string>>(
    {}
  );
  const [failedPaths, setFailedPaths] = useState<Record<string, true>>({});
  const alreadyResolved = Boolean(resolvedByPath[transitPath]);
  const alreadyFailed = Boolean(failedPaths[transitPath]);

  useEffect(() => {
    if (
      !storageBacked ||
      archived ||
      !transitPath ||
      isSafeHttpUrl(transitPath) ||
      alreadyResolved ||
      alreadyFailed
    ) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const url = await resolveTransitMediaUrl(transitPath);
        if (!cancelled) {
          setResolvedByPath((previous) => ({
            ...previous,
            [transitPath]: url,
          }));
        }
      } catch (error) {
        console.warn(
          '[ActivityWall] Failed to resolve media URL:',
          transitPath,
          error
        );
        if (!cancelled) {
          setFailedPaths((previous) => ({ ...previous, [transitPath]: true }));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [alreadyFailed, alreadyResolved, archived, storageBacked, transitPath]);

  if (archived)
    return { url: submission.driveUrl ?? submission.content, failed: false };
  if (isSafeHttpUrl(transitPath)) return { url: transitPath, failed: false };
  if (!storageBacked) return { url: null, failed: false };
  return { url: resolvedByPath[transitPath] ?? null, failed: alreadyFailed };
};
