import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  limit as limitTo,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { PlcAssignmentIndexEntry, QuizAssignmentStatus } from '@/types';
import { logError } from '@/utils/logError';
import { notifyPlcWriteFailure } from '@/utils/plcWriteNotifications';
import {
  setPlcContentDoc,
  updatePlcContentDoc,
} from '@/utils/plcContentWrites';

const PLCS_COLLECTION = 'plcs';
const ASSIGNMENT_INDEX_SUBCOLLECTION = 'assignment_index';

interface UsePlcAssignmentIndexResult {
  entries: PlcAssignmentIndexEntry[];
  loading: boolean;
  error: Error | null;
}

const VALID_STATUSES: ReadonlySet<QuizAssignmentStatus> = new Set([
  'active',
  'paused',
  'inactive',
]);

function parseEntry(
  id: string,
  data: Record<string, unknown>
): PlcAssignmentIndexEntry | null {
  if (
    typeof data.ownerUid !== 'string' ||
    typeof data.title !== 'string' ||
    typeof data.sheetUrl !== 'string' ||
    typeof data.createdAt !== 'number'
  ) {
    return null;
  }
  const rawKind = data.kind;
  const kind: PlcAssignmentIndexEntry['kind'] =
    rawKind === 'video-activity' ? 'video-activity' : 'quiz';
  const rawStatus = data.status;
  const status: QuizAssignmentStatus =
    typeof rawStatus === 'string' &&
    VALID_STATUSES.has(rawStatus as QuizAssignmentStatus)
      ? (rawStatus as QuizAssignmentStatus)
      : 'active';
  return {
    id,
    kind,
    ownerUid: data.ownerUid,
    ownerName: typeof data.ownerName === 'string' ? data.ownerName : '',
    ownerEmail: typeof data.ownerEmail === 'string' ? data.ownerEmail : '',
    title: data.title,
    sheetUrl: data.sheetUrl,
    status,
    createdAt: data.createdAt,
  };
}

export const usePlcAssignmentIndex = (
  plcId: string | null,
  options?: { limit?: number }
): UsePlcAssignmentIndexResult => {
  const max = options?.limit;
  const { user } = useAuth();
  const [entries, setEntries] = useState<PlcAssignmentIndexEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const [prevPlcId, setPrevPlcId] = useState(plcId);
  if (plcId !== prevPlcId) {
    setPrevPlcId(plcId);
    setEntries([]);
    setLoading(true);
    setError(null);
  }

  useEffect(() => {
    if (!plcId || !user || isAuthBypass) {
      const t = setTimeout(() => {
        setEntries([]);
        setLoading(false);
      }, 0);
      return () => clearTimeout(t);
    }
    const ref = collection(
      db,
      PLCS_COLLECTION,
      plcId,
      ASSIGNMENT_INDEX_SUBCOLLECTION
    );
    const unsub = onSnapshot(
      max
        ? query(ref, orderBy('createdAt', 'desc'), limitTo(max))
        : query(ref, orderBy('createdAt', 'desc')),
      (snap) => {
        const list: PlcAssignmentIndexEntry[] = [];
        snap.forEach((d) => {
          const parsed = parseEntry(d.id, d.data());
          if (parsed) list.push(parsed);
        });
        setEntries(list);
        setLoading(false);
        setError(null);
      },
      (err) => {
        logError('usePlcAssignmentIndex.snapshot', err, { plcId });
        setLoading(false);
        setError(err instanceof Error ? err : new Error(String(err)));
      }
    );
    return () => unsub();
  }, [plcId, user, max]);

  return useMemo(
    () => ({ entries, loading, error }),
    [entries, loading, error]
  );
};

export async function writePlcAssignmentIndexEntry(
  plcId: string,
  entry: PlcAssignmentIndexEntry
): Promise<void> {
  try {
    await setPlcContentDoc(
      plcId,
      ASSIGNMENT_INDEX_SUBCOLLECTION,
      entry.id,
      entry
    );
  } catch (err) {
    logError('writePlcAssignmentIndexEntry.write', err, {
      plcId,
      entryId: entry.id,
    });
    notifyPlcWriteFailure({ scope: 'assignmentIndex', plcId });
  }
}

export async function mirrorPlcAssignmentStatus(
  plcId: string,
  assignmentId: string,
  status: QuizAssignmentStatus
): Promise<void> {
  const ref = doc(
    db,
    PLCS_COLLECTION,
    plcId,
    ASSIGNMENT_INDEX_SUBCOLLECTION,
    assignmentId
  );
  try {
    await updatePlcContentDoc(
      plcId,
      ASSIGNMENT_INDEX_SUBCOLLECTION,
      assignmentId,
      { status }
    );
  } catch (err) {
    const code = errorCode(err);
    if (code === 'not-found') return;
    if (code === 'permission-denied' && !(await indexEntryExists(ref))) return;
    logError('mirrorPlcAssignmentStatus.write', err, {
      plcId,
      assignmentId,
      status,
    });
    notifyPlcWriteFailure({ scope: 'assignmentStatusMirror', plcId });
  }
}

function errorCode(err: unknown): string | undefined {
  return err instanceof Error && 'code' in err
    ? (err as { code?: string }).code
    : undefined;
}

async function indexEntryExists(ref: ReturnType<typeof doc>): Promise<boolean> {
  try {
    return (await getDoc(ref)).exists();
  } catch (err) {
    if (errorCode(err) === 'permission-denied') return false;
    return true;
  }
}
