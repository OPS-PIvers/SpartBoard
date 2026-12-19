export type PlcSyncPullDecision = 'up-to-date' | 'auto-pull' | 'conflict';

export interface PlcLocalReplicaSyncState {
  lastSyncedVersion: number;
  dirty?: boolean;
}

export function decidePlcSyncPull(
  local: PlcLocalReplicaSyncState,
  canonicalVersion: number
): PlcSyncPullDecision {
  if (canonicalVersion <= local.lastSyncedVersion) {
    return 'up-to-date';
  }
  return local.dirty ? 'conflict' : 'auto-pull';
}

export function isPlcSyncPullConflict(
  local: PlcLocalReplicaSyncState,
  canonicalVersion: number
): boolean {
  return decidePlcSyncPull(local, canonicalVersion) === 'conflict';
}
