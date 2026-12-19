import type { Toast, VideoActivityMetadata } from '@/types';
import { useLibraryDelete } from '@/components/common/library/useLibraryDelete';
import { LIBRARY_ITEM_NOUNS } from '@/components/common/library/useLibraryDeleteConfirm';

export function useVideoActivityDelete(
  deleteActivity: (id: string, driveFileId: string) => Promise<void>,
  addToast: (message: string, type?: Toast['type']) => void
) {
  return useLibraryDelete<VideoActivityMetadata>({
    noun: LIBRARY_ITEM_NOUNS.videoActivity,
    titleOf: (meta) => meta.title,
    remove: (meta) => deleteActivity(meta.id, meta.driveFileId),
    addToast,
  });
}
