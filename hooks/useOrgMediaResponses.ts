import { useCallback, useEffect, useMemo, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';

export interface MediaFileRow {
  artifactId: string;
  kind: string;
  part?: string;
  archiveStatus: string;
  driveFileId?: string;
  hasStorageObject: boolean;
}

export interface MediaTakeRow {
  artifactId: string;
  takeIndex?: number;
  kind?: string;
  archiveStatus: string;
  driveFileId?: string;
  archivedAt?: number;
  deletedAt?: number;
  archiveError?: string;
  hasStorageObject: boolean;
  files?: MediaFileRow[];
}

export interface MediaResponseRow {
  sessionId: string;
  responseKey: string;
  questionId: string;
  questionText?: string;
  quizTitle: string;
  teacherUid: string;
  teacherEmail: string;
  studentLabel: string;
  takes: MediaTakeRow[];
  lastActivityAt: number;
}

export interface MediaTeacherOption {
  uid: string;
  email: string;
}

export interface MediaDeleteResult {
  sessionId: string;
  responseKey: string;
  questionId: string;
  artifactId: string;
  status: 'deleted' | 'already-deleted' | 'failed' | 'skipped';
  error?: string;
}

export const MAX_DELETE_TARGETS = 100;

export interface DeleteProgress {
  done: number;
  total: number;
}

export interface MediaReviewFilters {
  teacherUid: string;
  afterDate: string;
  beforeDate: string;
}

export const EMPTY_MEDIA_FILTERS: MediaReviewFilters = {
  teacherUid: '',
  afterDate: '',
  beforeDate: '',
};

export function parseFilterDate(
  value: string,
  endOfDay: boolean
): number | undefined {
  if (!value) return undefined;
  const parsed = new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00'}`);
  const ms = parsed.getTime();
  return Number.isFinite(ms) ? ms : undefined;
}

export function mediaRowKey(row: {
  sessionId: string;
  responseKey: string;
  questionId: string;
}): string {
  return `${row.sessionId}|${row.responseKey}|${row.questionId}`;
}

export interface UseOrgMediaResponses {
  rows: MediaResponseRow[];
  teachers: MediaTeacherOption[];
  loading: boolean;
  error: string | null;
  truncated: boolean;
  deleting: boolean;
  deleteProgress: DeleteProgress | null;
  reload: () => void;
  deleteMedia: (
    targets: Array<{
      sessionId: string;
      responseKey: string;
      questionId: string;
    }>
  ) => Promise<MediaDeleteResult[]>;
}

export function useOrgMediaResponses(
  orgId: string | null,
  filters: MediaReviewFilters
): UseOrgMediaResponses {
  const [rows, setRows] = useState<MediaResponseRow[]>([]);
  const [teachers, setTeachers] = useState<MediaTeacherOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteProgress, setDeleteProgress] = useState<DeleteProgress | null>(
    null
  );
  const [reloadToken, setReloadToken] = useState(0);

  const { teacherUid, afterDate, beforeDate } = filters;
  const afterMs = useMemo(() => parseFilterDate(afterDate, false), [afterDate]);
  const beforeMs = useMemo(
    () => parseFilterDate(beforeDate, true),
    [beforeDate]
  );

  useEffect(() => {
    if (!orgId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears results before the Firestore query
      setRows([]);
      setTeachers([]);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    const callable = httpsCallable<
      {
        orgId: string;
        teacherUid?: string;
        afterMs?: number;
        beforeMs?: number;
      },
      {
        rows: MediaResponseRow[];
        teachers: MediaTeacherOption[];
        truncated: boolean;
      }
    >(functions, 'listQuizMediaForOrgAdmin');
    callable({
      orgId,
      ...(teacherUid ? { teacherUid } : {}),
      ...(afterMs !== undefined ? { afterMs } : {}),
      ...(beforeMs !== undefined ? { beforeMs } : {}),
    })
      .then((result) => {
        if (cancelled) return;
        setRows(result.data.rows ?? []);
        setTeachers(result.data.teachers ?? []);
        setTruncated(result.data.truncated === true);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        setRows([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [orgId, teacherUid, afterMs, beforeMs, reloadToken]);

  const reload = useCallback(() => setReloadToken((n) => n + 1), []);

  const deleteMedia = useCallback(
    async (
      targets: Array<{
        sessionId: string;
        responseKey: string;
        questionId: string;
      }>
    ): Promise<MediaDeleteResult[]> => {
      if (!orgId || targets.length === 0) return [];
      setDeleting(true);
      setDeleteProgress({ done: 0, total: targets.length });
      try {
        const callable = httpsCallable<
          { orgId: string; targets: typeof targets },
          { results: MediaDeleteResult[] }
        >(functions, 'deleteQuizMediaForOrgAdmin');
        const merged: MediaDeleteResult[] = [];
        for (let i = 0; i < targets.length; i += MAX_DELETE_TARGETS) {
          const batch = targets.slice(i, i + MAX_DELETE_TARGETS);
          try {
            const result = await callable({ orgId, targets: batch });
            merged.push(...(result.data.results ?? []));
          } catch (err) {
            const error = err instanceof Error ? err.message : String(err);
            merged.push(
              ...batch.map((target) => ({
                ...target,
                artifactId: '',
                status: 'failed' as const,
                error,
              }))
            );
          }
          setDeleteProgress({ done: i + batch.length, total: targets.length });
        }
        return merged;
      } finally {
        setDeleting(false);
        setDeleteProgress(null);
        setReloadToken((n) => n + 1);
      }
    },
    [orgId]
  );

  return {
    rows,
    teachers,
    loading,
    error,
    truncated,
    deleting,
    deleteProgress,
    reload,
    deleteMedia,
  };
}
