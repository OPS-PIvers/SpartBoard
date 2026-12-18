import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  query,
  where,
  limit as fbLimit,
  onSnapshot,
  type QueryConstraint,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { logError } from '@/utils/logError';
import { shouldClearPlcDirectoryOnScopeChange } from '@/utils/plcDirectorySubscriptionKey';

export interface PlcDirectoryEntry {
  id: string;
  name: string;
  memberCount: number;
  orgId: string;
  buildingId: string | null;
}

export interface UsePlcBuildingDirectoryOptions {
  enabled?: boolean;
  limit?: number;
}

export interface UsePlcBuildingDirectoryResult {
  entries: PlcDirectoryEntry[];
  loading: boolean;
  error: Error | null;
  orgId: string | null;
  buildingId: string | null;
}

const PLC_INDEX_COLLECTION = 'plcIndex';
const DEFAULT_DIRECTORY_LIMIT = 50;

const EMPTY_ENTRIES: PlcDirectoryEntry[] = [];

function readMemberCount(data: Record<string, unknown>): number {
  if (Array.isArray(data.memberUids)) {
    return (data.memberUids as unknown[]).filter((u) => typeof u === 'string')
      .length;
  }
  if (data.members && typeof data.members === 'object') {
    let count = 0;
    for (const raw of Object.values(data.members as Record<string, unknown>)) {
      if (
        raw &&
        typeof raw === 'object' &&
        (raw as { status?: unknown }).status !== 'removed'
      ) {
        count += 1;
      }
    }
    return count;
  }
  return 0;
}

function parseDirectoryEntry(
  id: string,
  data: Record<string, unknown>
): PlcDirectoryEntry | null {
  if (typeof data.name !== 'string' || typeof data.orgId !== 'string') {
    return null;
  }
  return {
    id,
    name: data.name,
    memberCount: readMemberCount(data),
    orgId: data.orgId,
    buildingId: typeof data.buildingId === 'string' ? data.buildingId : null,
  };
}

export const usePlcBuildingDirectory = (
  options?: UsePlcBuildingDirectoryOptions
): UsePlcBuildingDirectoryResult => {
  const enabled = options?.enabled ?? true;
  const max = options?.limit ?? DEFAULT_DIRECTORY_LIMIT;
  const { user, orgId, selectedBuildings, buildingIds } = useAuth();

  const buildingId = selectedBuildings[0] ?? buildingIds[0] ?? null;

  const shouldSubscribe = enabled && !isAuthBypass && Boolean(user) && !!orgId;

  const [entries, setEntries] = useState<PlcDirectoryEntry[]>(EMPTY_ENTRIES);
  const [loading, setLoading] = useState<boolean>(shouldSubscribe);
  const [error, setError] = useState<Error | null>(null);

  const scope = { shouldSubscribe, orgId, buildingId };
  const [prevScope, setPrevScope] = useState(scope);
  if (
    prevScope.shouldSubscribe !== scope.shouldSubscribe ||
    prevScope.orgId !== scope.orgId ||
    prevScope.buildingId !== scope.buildingId
  ) {
    const shouldClear = shouldClearPlcDirectoryOnScopeChange(scope, prevScope);
    setPrevScope(scope);
    setLoading(shouldSubscribe);
    if (shouldClear) {
      setEntries(EMPTY_ENTRIES);
      setError(null);
    }
  }

  useEffect(() => {
    if (!shouldSubscribe || !orgId || !user) return;

    const constraints: QueryConstraint[] = [where('orgId', '==', orgId)];
    if (buildingId) {
      constraints.push(where('buildingId', '==', buildingId));
    }
    constraints.push(fbLimit(max));

    const q = query(collection(db, PLC_INDEX_COLLECTION), ...constraints);
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: PlcDirectoryEntry[] = [];
        snap.forEach((d) => {
          const parsed = parseDirectoryEntry(d.id, d.data());
          if (!parsed) return;
          const raw = d.data() as { memberUids?: unknown };
          const memberUids = Array.isArray(raw.memberUids)
            ? (raw.memberUids as unknown[])
            : [];
          if (memberUids.includes(user.uid)) return;
          list.push(parsed);
        });
        list.sort((a, b) => a.name.localeCompare(b.name));
        setEntries(list);
        setLoading(false);
        setError(null);
      },
      (err) => {
        logError('usePlcBuildingDirectory.snapshot', err, {
          orgId,
          buildingId,
        });
        setEntries(EMPTY_ENTRIES);
        setLoading(false);
        setError(err instanceof Error ? err : new Error(String(err)));
      }
    );
    return () => unsubscribe();
  }, [shouldSubscribe, orgId, buildingId, max, user]);

  return useMemo(
    () => ({ entries, loading, error, orgId, buildingId }),
    [entries, loading, error, orgId, buildingId]
  );
};
