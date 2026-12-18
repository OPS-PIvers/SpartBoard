import { logError } from '@/utils/logError';

export type SyncRollbackOutcome =
  'rolledBack' | 'linkageKept' | 'groupLeftBehind';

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
