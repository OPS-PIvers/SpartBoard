import { logError } from '@/utils/logError';

/** What a rollback managed to undo; `linkageKept` means retry still reuses the same group. */
export type SyncRollbackOutcome =
  'rolledBack' | 'linkageKept' | 'groupLeftBehind';

/** Undo a sync group minted for a share whose PLC write failed: unlink the local copy, then leave the group. */
export async function rollbackMintedSyncGroup({
  itemId,
  groupId,
  detachSyncLinkage,
  leaveGroup,
  logScope,
  context,
}: {
  itemId: string;
  groupId: string;
  detachSyncLinkage: (itemId: string, groupId: string) => Promise<unknown>;
  leaveGroup: (groupId: string) => Promise<unknown>;
  logScope: string;
  context?: Record<string, unknown>;
}): Promise<SyncRollbackOutcome> {
  // Unlink first: if leaving ran first and unlinking then failed, the copy would point at a group it isn't in.
  try {
    await detachSyncLinkage(itemId, groupId);
  } catch (err) {
    logError(`${logScope}.rollbackDetach`, err, {
      ...context,
      itemId,
      syncGroupId: groupId,
    });
    return 'linkageKept';
  }
  try {
    await leaveGroup(groupId);
  } catch (err) {
    logError(`${logScope}.rollbackLeave`, err, {
      ...context,
      syncGroupId: groupId,
    });
    return 'groupLeftBehind';
  }
  return 'rolledBack';
}
