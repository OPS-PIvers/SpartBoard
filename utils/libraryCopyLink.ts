import type { VideoActivityData, VideoActivityMetadata } from '@/types';
import { copyLinkWithToast } from '@/hooks/useCopyShortLink';
import { shareVideoActivity } from '@/utils/libraryItemShare';
import { logError } from '@/utils/logError';
import { isSandboxed } from '@/utils/tourSandbox';

export type Notify = (
  message: string,
  type: 'success' | 'error' | 'info'
) => void;

export class ShareRefusedError extends Error {}

export interface LibraryCopyLink<T> {
  create: (item: T) => Promise<string>;
  copy: (item: T) => Promise<void>;
}

export function libraryCopyLink<T extends { id: string }>(
  create: (item: T) => Promise<string>,
  notify: Notify,
  logScope: string
): LibraryCopyLink<T> {
  return {
    create,
    copy: async (item) => {
      let url: string;
      try {
        url = await create(item);
      } catch (err) {
        if (err instanceof ShareRefusedError) {
          notify(err.message, 'error');
          return;
        }
        logError(logScope, err, { itemId: item.id });
        notify("Couldn't create a share link. Try again.", 'error');
        return;
      }
      await copyLinkWithToast(url, notify, {
        success: 'Share link copied.',
        failure: `Share link: ${url}`,
        failureType: 'info',
      });
    },
  };
}

export const videoActivityCopyLink = (
  uid: string,
  loadActivityData: (driveFileId: string) => Promise<VideoActivityData>,
  notify: Notify
): LibraryCopyLink<VideoActivityMetadata> =>
  libraryCopyLink(
    async (meta) =>
      isSandboxed(meta.id)
        ? `${window.location.origin}/share/${meta.id}`
        : shareVideoActivity(uid, await loadActivityData(meta.driveFileId)),
    notify,
    'videoActivityCopyLink'
  );
