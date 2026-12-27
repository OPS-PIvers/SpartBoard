import { useCallback, useEffect, useState } from 'react';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import type {
  PassHold,
  StudentOverride,
  StudentTargetRef,
  WritingAssignmentRecord,
} from '@/types';
import type { PeriodAccessPatch } from '@/hooks/usePeriodAccess';
import { logError } from '@/utils/logError';
import type { AssignWritingInput } from '@/utils/writingAssign';

export const WRITING_RECORDS_COLLECTION = 'writing_assignment_records';

export interface UpdateWritingSessionInput extends PeriodAccessPatch {
  sessionId: string;
  window?: {
    openAt?: number | null;
    closeAt?: number | null;
    dueAt?: number | null;
    dueAtByClassId?: Record<string, number> | null;
  };
  record?: {
    targetGroupIds?: string[];
    overrides?: Record<string, StudentOverride | null>;
    excludedTargets?: StudentTargetRef[];
    targetSkippedCount?: number;
    removedStudentRefs?: StudentTargetRef[];
  };
  reopen?: boolean;
  end?: boolean;
  endIfAllClosed?: boolean;
  holdForPasses?: boolean;
  marks?: { closedAt?: number | null; doneAt?: number | null };
}

export async function updateWritingSession(
  input: UpdateWritingSessionInput
): Promise<{ held: PassHold | null }> {
  const res = await httpsCallable<
    UpdateWritingSessionInput,
    { updated: boolean; assignedTab?: true; held?: PassHold }
  >(
    functions,
    'updateWritingSessionV1'
  )(input);
  const assignedTabCall =
    input.reopen != null ||
    input.end != null ||
    input.endIfAllClosed != null ||
    input.marks != null;
  if (assignedTabCall && res.data?.assignedTab !== true)
    throw new Error('updateWritingSessionV1 predates the Assigned tab fields.');
  return { held: res.data?.held ?? null };
}

export async function endWritingSession(sessionId: string): Promise<void> {
  await httpsCallable(functions, 'endWritingSessionV1')({ sessionId });
}

export interface UseWritingAssignmentSessionsResult {
  records: WritingAssignmentRecord[];
  loading: boolean;
  assign: (input: AssignWritingInput) => Promise<string>;
  end: (sessionId: string) => Promise<void>;
  remove: (sessionId: string) => Promise<void>;
}

export function useWritingAssignmentSessions(
  userId: string | undefined
): UseWritingAssignmentSessionsResult {
  const [records, setRecords] = useState<WritingAssignmentRecord[]>([]);
  const [loading, setLoading] = useState(Boolean(userId));
  const [previousUserId, setPreviousUserId] = useState(userId);
  if (previousUserId !== userId) {
    setPreviousUserId(userId);
    setRecords([]);
    setLoading(Boolean(userId));
  }

  useEffect(() => {
    if (!userId) return undefined;
    return onSnapshot(
      query(
        collection(db, 'users', userId, WRITING_RECORDS_COLLECTION),
        orderBy('createdAt', 'desc')
      ),
      (snap) => {
        setRecords(
          snap.docs.map(
            (d) => ({ ...d.data(), id: d.id }) as WritingAssignmentRecord
          )
        );
        setLoading(false);
      },
      (err) => {
        logError('useWritingAssignmentSessions.onSnapshot', err, { userId });
        setLoading(false);
      }
    );
  }, [userId]);

  const assign = useCallback(async (input: AssignWritingInput) => {
    const res = await httpsCallable<AssignWritingInput, { sessionId: string }>(
      functions,
      'assignWritingV1'
    )(input);
    return res.data.sessionId;
  }, []);

  const end = useCallback(
    (sessionId: string) => endWritingSession(sessionId),
    []
  );

  const remove = useCallback(async (sessionId: string) => {
    await httpsCallable(functions, 'deleteWritingSessionV1')({ sessionId });
  }, []);

  return { records, loading, assign, end, remove };
}
