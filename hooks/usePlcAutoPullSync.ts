import { useCallback, useEffect, useRef, useState } from 'react';
import { decidePlcSyncPull } from '@/utils/plcSyncPull';
import { logError } from '@/utils/logError';

export interface PlcSyncReplica {
  id: string;
  title: string;
  sync?: {
    groupId: string;
    lastSyncedVersion: number;
  };
}

export interface PlcCanonicalGroupVersion {
  version: number;
}

export type PlcSyncConflictChoice = 'theirs' | 'mine';

export interface PlcSyncConflict {
  groupId: string;
  replicaId: string;
  title: string;
  canonicalVersion: number;
}

export interface UsePlcAutoPullSyncArgs<TMeta extends PlcSyncReplica> {
  replicas: readonly TMeta[];
  canonicalGroups: ReadonlyMap<string, PlcCanonicalGroupVersion>;
  dirtyReplicaId: string | null;
  suspendedReplicaId?: string | null;
  pull: (replica: TMeta) => Promise<TMeta>;
  acknowledgeVersion: (
    replica: TMeta,
    canonicalVersion: number
  ) => Promise<void>;
  onAutoPulled?: (replica: TMeta) => void;
  onAutoPullError?: (replica: TMeta, err: unknown) => void;
  onConflictPulled?: (replica: TMeta) => void;
  onConflictKept?: (replica: TMeta) => void;
  onError?: (replica: TMeta, err: unknown) => void;
  enabled?: boolean;
}

export interface UsePlcAutoPullSyncResult {
  conflicts: PlcSyncConflict[];
  resolveConflict: (groupId: string, choice: PlcSyncConflictChoice) => void;
}

export function usePlcAutoPullSync<TMeta extends PlcSyncReplica>({
  replicas,
  canonicalGroups,
  dirtyReplicaId,
  suspendedReplicaId = null,
  pull,
  acknowledgeVersion,
  onAutoPulled,
  onAutoPullError,
  onConflictPulled,
  onConflictKept,
  onError,
  enabled = true,
}: UsePlcAutoPullSyncArgs<TMeta>): UsePlcAutoPullSyncResult {
  const [conflicts, setConflicts] = useState<PlcSyncConflict[]>([]);

  const handledAutoPull = useRef<Set<string>>(new Set());

  const pullRef = useRef(pull);
  const onAutoPulledRef = useRef(onAutoPulled);
  const onAutoPullErrorRef = useRef(onAutoPullError);
  useEffect(() => {
    pullRef.current = pull;
    onAutoPulledRef.current = onAutoPulled;
    onAutoPullErrorRef.current = onAutoPullError;
  });

  useEffect(() => {
    if (!enabled) return;
    for (const replica of replicas) {
      const sync = replica.sync;
      if (!sync) continue;
      if (replica.id === suspendedReplicaId) continue;
      const canonical = canonicalGroups.get(sync.groupId);
      if (!canonical) continue;
      const isDirty = replica.id === dirtyReplicaId;
      const decision = decidePlcSyncPull(
        { lastSyncedVersion: sync.lastSyncedVersion, dirty: isDirty },
        canonical.version
      );
      if (decision !== 'auto-pull') continue;
      const key = `${sync.groupId}@${canonical.version}`;
      if (handledAutoPull.current.has(key)) continue;
      handledAutoPull.current.add(key);
      void (async () => {
        try {
          const refreshed = await pullRef.current(replica);
          onAutoPulledRef.current?.(refreshed);
        } catch (err) {
          handledAutoPull.current.delete(key);
          logError('usePlcAutoPullSync.autoPull', err, {
            groupId: sync.groupId,
            replicaId: replica.id,
            canonicalVersion: canonical.version,
          });
          onAutoPullErrorRef.current?.(replica, err);
        }
      })();
    }
  }, [replicas, canonicalGroups, dirtyReplicaId, suspendedReplicaId, enabled]);

  const nextConflicts: PlcSyncConflict[] = [];
  if (enabled) {
    for (const replica of replicas) {
      const sync = replica.sync;
      if (!sync) continue;
      if (replica.id === suspendedReplicaId) continue;
      const canonical = canonicalGroups.get(sync.groupId);
      if (!canonical) continue;
      const isDirty = replica.id === dirtyReplicaId;
      const decision = decidePlcSyncPull(
        { lastSyncedVersion: sync.lastSyncedVersion, dirty: isDirty },
        canonical.version
      );
      if (decision === 'conflict') {
        nextConflicts.push({
          groupId: sync.groupId,
          replicaId: replica.id,
          title: replica.title,
          canonicalVersion: canonical.version,
        });
      }
    }
  }
  const nextKey = nextConflicts
    .map((c) => `${c.groupId}@${c.canonicalVersion}`)
    .sort()
    .join('|');
  const [prevKey, setPrevKey] = useState<string | null>(null);
  if (prevKey !== nextKey) {
    setPrevKey(nextKey);
    setConflicts(nextConflicts);
  }

  const resolveConflict = useCallback(
    (groupId: string, choice: PlcSyncConflictChoice) => {
      const conflict = conflicts.find((c) => c.groupId === groupId);
      const replica = replicas.find((r) => r.sync?.groupId === groupId);
      setConflicts((prev) => prev.filter((c) => c.groupId !== groupId));
      if (!conflict || !replica) return;
      void (async () => {
        try {
          if (choice === 'theirs') {
            const refreshed = await pull(replica);
            onConflictPulled?.(refreshed);
          } else {
            await acknowledgeVersion(replica, conflict.canonicalVersion);
            onConflictKept?.(replica);
          }
        } catch (err) {
          logError('usePlcAutoPullSync.resolveConflict', err, {
            groupId,
            replicaId: replica.id,
            choice,
          });
          setConflicts((prev) =>
            prev.some((c) => c.groupId === groupId) ? prev : [...prev, conflict]
          );
          onError?.(replica, err);
        }
      })();
    },
    [
      conflicts,
      replicas,
      pull,
      acknowledgeVersion,
      onConflictPulled,
      onConflictKept,
      onError,
    ]
  );

  return { conflicts, resolveConflict };
}
