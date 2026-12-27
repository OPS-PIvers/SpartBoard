import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import type { PlcCommonAssessment } from '@/types';
import { logError } from '@/utils/logError';
import { tsToMillis } from '@/utils/plc';
import { usePlcSubcollection } from '@/context/usePlcContext';
import { usePlcShownKinds } from '@/hooks/usePlcShownKinds';
import { withShownPlcKinds } from '@/utils/plcVideoResults';

const PLCS_COLLECTION = 'plcs';
const ASSESSMENTS_SUBCOLLECTION = 'assessments';

const ASSESSMENT_STATUSES: ReadonlySet<PlcCommonAssessment['status']> = new Set<
  PlcCommonAssessment['status']
>(['planning', 'active', 'reviewing', 'closed']);

interface UsePlcAssessmentsResult {
  assessments: PlcCommonAssessment[];
  loading: boolean;
  error: Error | null;
}

export function parsePlcAssessment(
  id: string,
  data: Record<string, unknown>
): PlcCommonAssessment | null {
  if (
    typeof data.title !== 'string' ||
    (data.kind !== 'quiz' &&
      data.kind !== 'video-activity' &&
      data.kind !== 'flashcard-check') ||
    typeof data.syncGroupId !== 'string' ||
    data.syncGroupId.length === 0 ||
    !ASSESSMENT_STATUSES.has(data.status as PlcCommonAssessment['status']) ||
    typeof data.createdBy !== 'string'
  ) {
    return null;
  }
  const assessment: PlcCommonAssessment = {
    id,
    title: data.title,
    kind: data.kind,
    syncGroupId: data.syncGroupId,
    status: data.status as PlcCommonAssessment['status'],
    createdBy: data.createdBy,
    createdAt: tsToMillis(data.createdAt),
    updatedAt: tsToMillis(data.updatedAt),
  };
  if (typeof data.unitLabel === 'string') {
    assessment.unitLabel = data.unitLabel;
  }
  if (typeof data.opensAt === 'number') {
    assessment.opensAt = data.opensAt;
  } else if (data.opensAt === null) {
    assessment.opensAt = null;
  } else if (data.opensAt != null) {
    assessment.opensAt = tsToMillis(data.opensAt);
  }
  if (typeof data.dueAt === 'number') {
    assessment.dueAt = data.dueAt;
  } else if (data.dueAt === null) {
    assessment.dueAt = null;
  } else if (data.dueAt != null) {
    assessment.dueAt = tsToMillis(data.dueAt);
  }
  if (typeof data.deletedAt === 'number') {
    assessment.deletedAt = data.deletedAt;
  } else if (data.deletedAt === null) {
    assessment.deletedAt = null;
  } else if (data.deletedAt != null) {
    assessment.deletedAt = tsToMillis(data.deletedAt);
  }
  if (typeof data.folderId === 'string' || data.folderId === null) {
    assessment.folderId = data.folderId;
  }
  if (typeof data.order === 'number') assessment.order = data.order;
  return assessment;
}

export function usePlcAssessments(
  plcId: string | null,
  { flashcards = false }: { flashcards?: boolean } = {}
): UsePlcAssessmentsResult {
  const { user } = useAuth();
  const fromProvider = usePlcSubcollection(plcId, (s) => s.assessments);
  const [assessments, setAssessments] = useState<PlcCommonAssessment[]>([]);
  const [loading, setLoading] = useState<boolean>(plcId !== null);
  const [error, setError] = useState<Error | null>(null);

  const [prevPlcId, setPrevPlcId] = useState(plcId);
  if (plcId !== prevPlcId) {
    setPrevPlcId(plcId);
    setAssessments([]);
    setLoading(plcId !== null);
    setError(null);
  }

  useEffect(() => {
    if (fromProvider) return;
    if (!plcId || !user || isAuthBypass) {
      const t = setTimeout(() => {
        setAssessments([]);
        setLoading(false);
      }, 0);
      return () => clearTimeout(t);
    }
    const ref = collection(
      db,
      PLCS_COLLECTION,
      plcId,
      ASSESSMENTS_SUBCOLLECTION
    );
    const unsub = onSnapshot(
      query(ref, orderBy('updatedAt', 'desc')),
      (snap) => {
        const list: PlcCommonAssessment[] = [];
        snap.forEach((d) => {
          const parsed = parsePlcAssessment(d.id, d.data());
          if (parsed && parsed.deletedAt == null) list.push(parsed);
        });
        setAssessments(list);
        setLoading(false);
        setError(null);
      },
      (err) => {
        logError('usePlcAssessments.snapshot', err, { plcId });
        setLoading(false);
        setError(err instanceof Error ? err : new Error(String(err)));
      }
    );
    return () => unsub();
  }, [plcId, user, fromProvider]);

  const shownKinds = usePlcShownKinds(flashcards);
  return useMemo(() => {
    const keep = (list: PlcCommonAssessment[]) =>
      withShownPlcKinds(list, shownKinds);
    if (fromProvider) {
      return {
        assessments: keep(fromProvider.data),
        loading: fromProvider.loading,
        error: fromProvider.error,
      };
    }
    return { assessments: keep(assessments), loading, error };
  }, [fromProvider, assessments, loading, error, shownKinds]);
}
