import { useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { auth, functions } from '@/config/firebase';
import { logError } from '@/utils/logError';
import type { StudentName } from '@/hooks/useAssignmentPseudonyms';

type LtiSessionKind = 'quiz' | 'va';

interface ResolveNamesResponse {
  names?: Record<string, { givenName?: string; familyName?: string }>;
}

const EMPTY = new Map<string, StudentName>();

let cacheOwnerUid: string | null = null;
let cache = new Map<string, Promise<Map<string, StudentName>>>();

function cacheKey(
  sessionId: string,
  kind: LtiSessionKind,
  sectionsKey: string
): string {
  return `${kind}:${sessionId}:${sectionsKey}`;
}

function fetchSessionNames(
  sessionId: string,
  teacherUid: string,
  kind: LtiSessionKind,
  sectionsKey: string
): Promise<Map<string, StudentName>> {
  if (cacheOwnerUid !== teacherUid) {
    cache = new Map();
    cacheOwnerUid = teacherUid;
  }
  const key = cacheKey(sessionId, kind, sectionsKey);
  const cached = cache.get(key);
  if (cached) return cached;

  const callable = httpsCallable<
    { sessionId: string; kind: LtiSessionKind },
    ResolveNamesResponse
  >(functions, 'ltiResolveNamesForAssignmentV1');
  const promise = callable({ sessionId, kind }).then((res) => {
    const entries = res.data?.names ?? {};
    const map = new Map<string, StudentName>();
    for (const [uid, n] of Object.entries(entries)) {
      map.set(uid, {
        givenName: n.givenName ?? '',
        familyName: n.familyName ?? '',
      });
    }
    return map;
  });

  cache.set(key, promise);
  promise.catch(() => {
    if (cache.get(key) === promise) cache.delete(key);
  });
  return promise;
}

export function useLtiSessionNames(
  sessionId: string | null | undefined,
  enabled: boolean,
  kind: LtiSessionKind = 'quiz',
  sectionsKey = ''
): Map<string, StudentName> {
  const [resolved, setResolved] = useState<{
    key: string;
    map: Map<string, StudentName>;
  }>({ key: '', map: EMPTY });

  useEffect(() => {
    if (!enabled || !sessionId) return;
    const teacherUid = auth.currentUser?.uid ?? '';
    if (!teacherUid) return;
    let cancelled = false;
    fetchSessionNames(sessionId, teacherUid, kind, sectionsKey)
      .then((map) => {
        if (!cancelled) setResolved({ key: sessionId, map });
      })
      .catch((err) => {
        if (!cancelled)
          logError('useLtiSessionNames.fetch', err, { sessionId, kind });
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, enabled, kind, sectionsKey]);

  return resolved.key === sessionId && sessionId ? resolved.map : EMPTY;
}
