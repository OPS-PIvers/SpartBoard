import type { User } from 'firebase/auth';
import type {
  Plc,
  VideoActivityAssignment,
  VideoActivityData,
  VideoActivityMetadata,
} from '@/types';
import type { VideoAssignmentSettingsPatch } from '@/hooks/useVideoActivityAssignments';
import type { UseVideoActivityResult } from '@/hooks/useVideoActivity';
import { mintVideoActivitySyncGroup } from '@/hooks/videoActivityPlcShare';
import { callLeaveSyncedVideoActivityGroup } from '@/hooks/useSyncedVideoActivityGroups';
import { writePlcAssignmentIndexEntry } from '@/hooks/usePlcAssignmentIndex';
import { buildPlcLinkage } from '@/utils/plcLinkage';
import { rollbackMintedSyncGroup } from '@/utils/plcSyncRollback';
import { isSandboxId } from '@/utils/tourSandbox';
import { logError } from '@/utils/logError';

const LOG_SCOPE = 'linkVideoAssignmentToPlc';

export interface LinkVideoAssignmentToPlcDeps {
  user: User;
  activities: VideoActivityMetadata[];
  loadActivityData: (driveFileId: string) => Promise<VideoActivityData | null>;
  plcSync: Pick<
    UseVideoActivityResult,
    'attachSyncLinkage' | 'detachSyncLinkage'
  >;
  updateAssignmentSettings: (
    assignmentId: string,
    patch: VideoAssignmentSettingsPatch
  ) => Promise<void>;
}

function activityFor(
  assignment: VideoActivityAssignment,
  activities: VideoActivityMetadata[]
): VideoActivityMetadata | undefined {
  return activities.find(
    (a) =>
      a.id === assignment.activityId ||
      (!!assignment.activityDriveFileId &&
        a.driveFileId === assignment.activityDriveFileId)
  );
}

async function mintGroupIfUnsynced(
  deps: LinkVideoAssignmentToPlcDeps,
  meta: VideoActivityMetadata | undefined,
  plcId: string
): Promise<string | undefined> {
  if (!meta || meta.sync?.groupId || isSandboxId(meta.id)) return undefined;
  try {
    const data = await deps.loadActivityData(meta.driveFileId);
    if (!data) return undefined;
    return await mintVideoActivitySyncGroup({
      uid: deps.user.uid,
      plcId,
      meta,
      data,
      attachSyncLinkage: deps.plcSync.attachSyncLinkage,
      logScope: LOG_SCOPE,
    });
  } catch (err) {
    logError(`${LOG_SCOPE}.promoteSync`, err, {
      plcId,
      activityId: meta.id,
    });
    return undefined;
  }
}

export async function linkVideoAssignmentToPlc(
  deps: LinkVideoAssignmentToPlcDeps,
  assignment: VideoActivityAssignment,
  plc: Plc
): Promise<void> {
  const linkage = buildPlcLinkage(plc);
  if (!linkage) throw new Error('PLC has no name');
  const meta = activityFor(assignment, deps.activities);
  const mintedGroupId = await mintGroupIfUnsynced(deps, meta, plc.id);
  try {
    await deps.updateAssignmentSettings(assignment.id, { plc: linkage });
  } catch (err) {
    if (mintedGroupId && meta) {
      await rollbackMintedSyncGroup({
        itemId: meta.id,
        groupId: mintedGroupId,
        detachSyncLinkage: deps.plcSync.detachSyncLinkage,
        leaveGroup: callLeaveSyncedVideoActivityGroup,
        logScope: LOG_SCOPE,
        context: { plcId: plc.id },
      });
    }
    throw err;
  }
  if (isSandboxId(assignment.id)) return;
  await writePlcAssignmentIndexEntry(plc.id, {
    id: assignment.id,
    kind: 'video-activity',
    ownerUid: deps.user.uid,
    ownerName: deps.user.displayName ?? '',
    ownerEmail: (deps.user.email ?? '').toLowerCase(),
    title: assignment.activityTitle,
    sheetUrl: '',
    status: assignment.status,
    createdAt: assignment.createdAt,
  });
}
