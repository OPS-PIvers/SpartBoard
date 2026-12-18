import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { logError } from '@/utils/logError';
import type { SharedBoardIntendedMode } from '@/types';

export interface PlcSharedBoardEntry {
  id: string;
  name: string;
  originalAuthor: string;
  originalAuthorName: string;
  intendedMode: SharedBoardIntendedMode | null;
  sharedAt: number;
  updatedAt: number;
  widgetCount: number;
}

interface UsePlcSharedBoardsResult {
  boards: PlcSharedBoardEntry[];
  loading: boolean;
  error: Error | null;
}

const VALID_MODES: ReadonlySet<SharedBoardIntendedMode> = new Set([
  'synced',
  'view-only',
  'copy',
]);

function parseEntry(
  id: string,
  data: Record<string, unknown>
): PlcSharedBoardEntry | null {
  if (
    typeof data.originalAuthor !== 'string' ||
    typeof data.sharedAt !== 'number'
  ) {
    return null;
  }
  const rawMode = data.intendedMode;
  const intendedMode: SharedBoardIntendedMode | null =
    typeof rawMode === 'string' &&
    VALID_MODES.has(rawMode as SharedBoardIntendedMode)
      ? (rawMode as SharedBoardIntendedMode)
      : null;
  const widgets = Array.isArray(data.widgets) ? data.widgets : [];
  return {
    id,
    name: typeof data.name === 'string' ? data.name : '',
    originalAuthor: data.originalAuthor,
    originalAuthorName:
      typeof data.originalAuthorName === 'string'
        ? data.originalAuthorName
        : '',
    intendedMode,
    sharedAt: data.sharedAt,
    updatedAt:
      typeof data.updatedAt === 'number' ? data.updatedAt : data.sharedAt,
    widgetCount: widgets.length,
  };
}

export const usePlcSharedBoards = (
  plcId: string | null
): UsePlcSharedBoardsResult => {
  const { user } = useAuth();
  const [boards, setBoards] = useState<PlcSharedBoardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const [prevPlcId, setPrevPlcId] = useState(plcId);
  if (plcId !== prevPlcId) {
    setPrevPlcId(plcId);
    setBoards([]);
    setLoading(true);
    setError(null);
  }

  useEffect(() => {
    if (!plcId || !user || isAuthBypass) {
      const t = setTimeout(() => {
        setBoards([]);
        setLoading(false);
      }, 0);
      return () => clearTimeout(t);
    }
    const ref = collection(db, 'shared_boards');
    const q = query(
      ref,
      where('plcId', '==', plcId),
      orderBy('updatedAt', 'desc')
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: PlcSharedBoardEntry[] = [];
        snap.forEach((d) => {
          const parsed = parseEntry(d.id, d.data());
          if (parsed) list.push(parsed);
        });
        setBoards(list);
        setLoading(false);
        setError(null);
      },
      (err) => {
        logError('usePlcSharedBoards.snapshot', err, { plcId });
        setLoading(false);
        setError(err instanceof Error ? err : new Error(String(err)));
      }
    );
    return () => unsub();
  }, [plcId, user]);

  return useMemo(() => ({ boards, loading, error }), [boards, loading, error]);
};
