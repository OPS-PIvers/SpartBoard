import type { Toast, VideoActivityMetadata } from '@/types';
import { useLibraryDelete } from '@/components/common/library/useLibraryDelete';
import { LIBRARY_ITEM_NOUNS } from '@/components/common/library/useLibraryDeleteConfirm';

/** Video Activity's one library delete policy, for the widget and the Library page. */
export function useVideoActivityDelete(
  deleteActivity: (id: string, driveFileId: string) => Promise<void>,
  addToast: (message: string, type?: Toast['type']) => void
) {
  // Video Activity doesn't block a delete while assigned (open question for Paul, AB-394).
  return useLibraryDelete<VideoActivityMetadata>({
    noun: LIBRARY_ITEM_NOUNS.videoActivity,
    titleOf: (meta) => meta.title,
    remove: (meta) => deleteActivity(meta.id, meta.driveFileId),
    addToast,
  });
}
