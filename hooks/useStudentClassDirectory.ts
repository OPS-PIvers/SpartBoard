import { useCallback, useEffect, useMemo, useState } from 'react';
import { signInWithCustomToken } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { studentPreviewBlocksWrite } from '@/utils/viewAsTab';
import { auth, functions, isAuthBypass } from '@/config/firebase';
import type { RosterBellPeriod } from '@/types';

export interface ClassDirectoryEntry {
  classId: string;
  name: string;
  teacherDisplayName: string;
  teacherDisplayNames?: string[];
  subject?: string;
  code?: string;
  bellPeriod?: RosterBellPeriod;
}

export type DirectoryStatus = 'loading' | 'ready' | 'error';

export interface ClassDirectoryResult {
  status: DirectoryStatus;
  classes: ClassDirectoryEntry[];
  byId: Record<string, ClassDirectoryEntry>;
  retry: () => void;
}

const directoryCache = new Map<string, ClassDirectoryEntry[]>();

const cacheKeyOf = (pseudonymUid: string, classIdsKey: string): string =>
  `${pseudonymUid}:${classIdsKey}`;

const BYPASS_DIRECTORY: ClassDirectoryEntry[] = [
  {
    classId: 'mock-class-1',
    name: 'Demo Class',
    teacherDisplayName: 'Demo Teacher',
    subject: 'Demo',
  },
];

interface DirectoryResponse {
  classes?: ClassDirectoryEntry[];
  customToken?: string;
  classIds?: string[];
}

interface FetchedSnapshot {
  key: string;
  status: 'ready' | 'error';
  classes: ClassDirectoryEntry[];
}

interface UseStudentClassDirectoryArgs {
  classIds: readonly string[];
  pseudonymUid: string | null;
}

export function useStudentClassDirectory({
  classIds,
  pseudonymUid,
}: UseStudentClassDirectoryArgs): ClassDirectoryResult {
  const classIdsKey = useMemo(
    () => classIds.slice().sort().join('|'),
    [classIds]
  );

  const cacheKey: string | null = useMemo(() => {
    if (isAuthBypass) return null;
    if (!pseudonymUid || classIds.length === 0) return null;
    return cacheKeyOf(pseudonymUid, classIdsKey);
  }, [pseudonymUid, classIds.length, classIdsKey]);

  const [fetched, setFetched] = useState<FetchedSnapshot | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  const { status, classes } = ((): {
    status: DirectoryStatus;
    classes: ClassDirectoryEntry[];
  } => {
    if (isAuthBypass) {
      return { status: 'ready', classes: BYPASS_DIRECTORY };
    }
    if (cacheKey === null) {
      return { status: 'ready', classes: [] };
    }
    const cached = directoryCache.get(cacheKey);
    if (cached) {
      return { status: 'ready', classes: cached };
    }
    if (fetched && fetched.key === cacheKey) {
      return { status: fetched.status, classes: fetched.classes };
    }
    return { status: 'loading', classes: [] };
  })();

  useEffect(() => {
    if (cacheKey === null) return;
    if (directoryCache.has(cacheKey)) return;

    let cancelled = false;
    const callable = httpsCallable<Record<string, never>, DirectoryResponse>(
      functions,
      'getStudentClassDirectoryV1'
    );

    callable({})
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res.data?.classes)
          ? (res.data?.classes ?? [])
          : [];
        directoryCache.set(cacheKey, list);
        setFetched({ key: cacheKey, status: 'ready', classes: list });
        const { customToken, classIds: nextClassIds } = res.data ?? {};
        if (
          customToken &&
          pseudonymUid &&
          Array.isArray(nextClassIds) &&
          !studentPreviewBlocksWrite()
        ) {
          directoryCache.set(
            cacheKeyOf(pseudonymUid, nextClassIds.slice().sort().join('|')),
            list
          );
          signInWithCustomToken(auth, customToken).catch((err: unknown) => {
            const code =
              err && typeof err === 'object' && 'code' in err
                ? String((err as { code?: unknown }).code)
                : 'unknown';
            console.error(
              `[useStudentClassDirectory] token refresh failed [${code}]`
            );
          });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code)
            : 'unknown';
        console.error(`[useStudentClassDirectory] callable failed [${code}]`);
        setFetched({ key: cacheKey, status: 'error', classes: [] });
      });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, retryNonce, pseudonymUid]);

  const byId = useMemo<Record<string, ClassDirectoryEntry>>(() => {
    const out: Record<string, ClassDirectoryEntry> = {};
    for (const c of classes) out[c.classId] = c;
    return out;
  }, [classes]);

  const retry = useCallback(() => {
    if (cacheKey !== null) directoryCache.delete(cacheKey);
    setRetryNonce((n) => n + 1);
  }, [cacheKey]);

  return { status, classes, byId, retry };
}
