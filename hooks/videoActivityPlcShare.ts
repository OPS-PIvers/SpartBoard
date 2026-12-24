import type { VideoActivityData, VideoActivityMetadata } from '@/types';
import {
  callLeaveSyncedVideoActivityGroup,
  createSyncedVideoActivityGroup,
} from '@/hooks/useSyncedVideoActivityGroups';
import { writePlcVideoActivityEntry } from '@/hooks/usePlcVideoActivities';
import type { UseVideoActivityResult } from '@/hooks/useVideoActivity';
import { rollbackMintedSyncGroup } from '@/utils/plcSyncRollback';
import { logError } from '@/utils/logError';

export async function mintVideoActivitySyncGroup({
  uid,
  plcId,
  meta,
  data,
  attachSyncLinkage,
  logScope,
}: {
  uid: string;
  plcId: string;
  meta: VideoActivityMetadata;
  data: VideoActivityData;
  attachSyncLinkage: UseVideoActivityResult['attachSyncLinkage'];
  logScope: string;
}): Promise<string> {
  const groupId = crypto.randomUUID();
  await createSyncedVideoActivityGroup({
    groupId,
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
    await attachSyncLinkage(meta.id, { groupId, lastSyncedVersion: 1 });
  } catch (linkageErr) {
    try {
      await callLeaveSyncedVideoActivityGroup(groupId);
    } catch (leaveErr) {
      logError(`${logScope}.rollbackLeave`, leaveErr, {
        plcId,
        syncGroupId: groupId,
      });
    }
    throw linkageErr;
  }
  return groupId;
}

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
    syncGroupId = await mintVideoActivitySyncGroup({
      uid,
      plcId,
      meta,
      data,
      attachSyncLinkage,
      logScope,
    });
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
