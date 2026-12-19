import { useCallback, useMemo } from 'react';
import {
  setPlcContentDoc,
  updatePlcContentDoc,
} from '@/utils/plcContentWrites';
import { useAuth } from '@/context/useAuth';
import { PlcVideoActivityEntry } from '@/types';
import { logError } from '@/utils/logError';
import {
  isLivePlcLibraryEntry,
  usePlcLibraryEntries,
  type PlcLibrarySpec,
} from '@/hooks/usePlcLibraryEntries';

const VIDEO_ACTIVITIES_SUBCOLLECTION = 'video_activities';

interface ShareVideoActivityWithPlcInput {
  plcVideoActivityId: string;
  syncGroupId: string;
  title: string;
  youtubeUrl: string;
  questionCount: number;
  sharedByName: string;
  sharedByEmail: string;
}

interface UsePlcVideoActivitiesResult {
  videoActivities: PlcVideoActivityEntry[];
  loading: boolean;
  error: Error | null;
  shareVideoActivityWithPlc: (
    input: ShareVideoActivityWithPlcInput
  ) => Promise<void>;
  mirrorPlcVideoActivityHeader: (
    plcVideoActivityId: string,
    patch: {
      title?: string;
      questionCount?: number;
      youtubeUrl?: string;
    }
  ) => Promise<void>;
  unshareVideoActivityFromPlc: (plcVideoActivityId: string) => Promise<void>;
  restoreVideoActivityInPlc: (plcVideoActivityId: string) => Promise<void>;
}

export function parsePlcVideoActivityEntry(
  id: string,
  data: Record<string, unknown>
): PlcVideoActivityEntry | null {
  if (
    typeof data.title !== 'string' ||
    typeof data.questionCount !== 'number' ||
    typeof data.syncGroupId !== 'string' ||
    typeof data.sharedBy !== 'string' ||
    typeof data.sharedAt !== 'number' ||
    typeof data.updatedAt !== 'number'
  ) {
    return null;
  }
  const entry: PlcVideoActivityEntry = {
    id,
    title: data.title,
    youtubeUrl: typeof data.youtubeUrl === 'string' ? data.youtubeUrl : '',
    questionCount: data.questionCount,
    syncGroupId: data.syncGroupId,
    sharedBy: data.sharedBy,
    sharedByEmail:
      typeof data.sharedByEmail === 'string' ? data.sharedByEmail : '',
    sharedByName:
      typeof data.sharedByName === 'string' ? data.sharedByName : '',
    sharedAt: data.sharedAt,
    updatedAt: data.updatedAt,
  };
  if (typeof data.deletedAt === 'number') {
    entry.deletedAt = data.deletedAt;
  } else if (data.deletedAt === null) {
    entry.deletedAt = null;
  }
  return entry;
}

const VIDEO_ACTIVITY_LIBRARY: PlcLibrarySpec<
  PlcVideoActivityEntry,
  ShareVideoActivityWithPlcInput
> = {
  kind: 'videoActivity',
  subcollection: VIDEO_ACTIVITIES_SUBCOLLECTION,
  parse: parsePlcVideoActivityEntry,
  keep: isLivePlcLibraryEntry,
  orderByUpdatedAt: true,
  fromProvider: (s) => s.videoActivities,
  share: writePlcVideoActivityEntry,
};

export const usePlcVideoActivities = (
  plcId: string | null
): UsePlcVideoActivitiesResult => {
  const { user } = useAuth();
  const { entries, loading, error, share, unshare, restore } =
    usePlcLibraryEntries(plcId, VIDEO_ACTIVITY_LIBRARY);

  const mirrorPlcVideoActivityHeader = useCallback(
    async (
      plcVideoActivityId: string,
      patch: { title?: string; questionCount?: number; youtubeUrl?: string }
    ): Promise<void> => {
      if (!plcId || !user) return;
      try {
        const fields: Record<string, unknown> = { updatedAt: Date.now() };
        if (patch.title !== undefined) fields.title = patch.title;
        if (patch.questionCount !== undefined) {
          fields.questionCount = patch.questionCount;
        }
        if (patch.youtubeUrl !== undefined)
          fields.youtubeUrl = patch.youtubeUrl;
        await updatePlcContentDoc(
          plcId,
          VIDEO_ACTIVITIES_SUBCOLLECTION,
          plcVideoActivityId,
          fields
        );
      } catch (err) {
        logError('usePlcVideoActivities.mirrorHeader', err, {
          plcId,
          plcVideoActivityId,
        });
      }
    },
    [plcId, user]
  );

  return useMemo(
    () => ({
      videoActivities: entries,
      loading,
      error,
      shareVideoActivityWithPlc: share,
      mirrorPlcVideoActivityHeader,
      unshareVideoActivityFromPlc: unshare,
      restoreVideoActivityInPlc: restore,
    }),
    [
      entries,
      loading,
      error,
      share,
      mirrorPlcVideoActivityHeader,
      unshare,
      restore,
    ]
  );
};

export async function writePlcVideoActivityEntry(
  plcId: string,
  uid: string,
  input: ShareVideoActivityWithPlcInput
): Promise<void> {
  const now = Date.now();
  const entry: PlcVideoActivityEntry = {
    id: input.plcVideoActivityId,
    title: input.title,
    youtubeUrl: input.youtubeUrl,
    questionCount: input.questionCount,
    syncGroupId: input.syncGroupId,
    sharedBy: uid,
    sharedByEmail: input.sharedByEmail,
    sharedByName: input.sharedByName,
    sharedAt: now,
    updatedAt: now,
  };
  await setPlcContentDoc(
    plcId,
    VIDEO_ACTIVITIES_SUBCOLLECTION,
    input.plcVideoActivityId,
    entry
  );
}
