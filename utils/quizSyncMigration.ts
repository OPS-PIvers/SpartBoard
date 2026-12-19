import type { QuizMetadata } from '@/types';

export function migrateQuizMetadataShape(raw: unknown): QuizMetadata {
  const data = (raw ?? {}) as QuizMetadata & {
    syncGroupId?: string;
    lastSyncedVersion?: number;
  };
  const { syncGroupId, lastSyncedVersion, ...rest } = data;
  if (rest.sync) {
    if (
      typeof rest.sync.groupId === 'string' &&
      rest.sync.groupId.length > 0 &&
      typeof rest.sync.lastSyncedVersion === 'number'
    ) {
      return rest;
    }
    const { sync: _sync, ...cleaned } = rest;
    void _sync;
    return cleaned;
  }
  if (
    typeof syncGroupId === 'string' &&
    syncGroupId.length > 0 &&
    typeof lastSyncedVersion === 'number'
  ) {
    return { ...rest, sync: { groupId: syncGroupId, lastSyncedVersion } };
  }
  return rest;
}
