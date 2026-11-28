import type { VideoActivityData, VideoActivityMetadata } from '@/types';
import {
  callLeaveSyncedVideoActivityGroup,
  createSyncedVideoActivityGroup,
} from '@/hooks/useSyncedVideoActivityGroups';
import { writePlcVideoActivityEntry } from '@/hooks/usePlcVideoActivities';
import type { UseVideoActivityResult } from '@/hooks/useVideoActivity';
import { rollbackMintedSyncGroup } from '@/utils/plcSyncRollback';
import { logError } from '@/utils/logError';

/** Share a video activity with a PLC: mint and link a group if unsynced, then write the PLC header, undoing the mint on failure. */
export async function shareVideoActivityWithPlc({
  uid,
  plcId,
  meta,
  data,
  sharedByName,
  sharedByEmail,
  attachSyncLinkage,
  detachSyncLinkage,
  logScope,
}: {
  uid: string;
  plcId: string;
  meta: VideoActivityMetadata;
  data: VideoActivityData;
  sharedByName: string;
  sharedByEmail: string;
  attachSyncLinkage: UseVideoActivityResult['attachSyncLinkage'];
  detachSyncLinkage: UseVideoActivityResult['detachSyncLinkage'];
  logScope: string;
}): Promise<string> {
  let syncGroupId: string;
  let minted = false;
  if (meta.sync) {
    syncGroupId = meta.sync.groupId;
  } else {
    syncGroupId = crypto.randomUUID();
    await createSyncedVideoActivityGroup({
      groupId: syncGroupId,
      uid,
      title: data.title,
      youtubeUrl: data.youtubeUrl,
      questions: data.questions,
      plcId,
      behavior: meta.behavior,
      clip: data.clip,
      notes: data.notes,
    });
    try {
      await attachSyncLinkage(meta.id, {
        groupId: syncGroupId,
        lastSyncedVersion: 1,
      });
    } catch (linkageErr) {
      // Nothing links to the new group yet, so leaving it is the whole rollback.
      try {
        await callLeaveSyncedVideoActivityGroup(syncGroupId);
      } catch (leaveErr) {
        logError(`${logScope}.rollbackLeave`, leaveErr, {
          plcId,
          syncGroupId,
        });
      }
      throw linkageErr;
    }
    minted = true;
  }

  try {
    await writePlcVideoActivityEntry(plcId, uid, {
      plcVideoActivityId: crypto.randomUUID(),
      syncGroupId,
      title: data.title,
      youtubeUrl: data.youtubeUrl,
      questionCount: data.questions.length,
      sharedByName,
      sharedByEmail,
    });
  } catch (entryErr) {
    if (minted) {
      await rollbackMintedSyncGroup({
        itemId: meta.id,
        groupId: syncGroupId,
        detachSyncLinkage,
        leaveGroup: callLeaveSyncedVideoActivityGroup,
        logScope,
        context: { plcId },
      });
    }
    throw entryErr;
  }
  return syncGroupId;
}
