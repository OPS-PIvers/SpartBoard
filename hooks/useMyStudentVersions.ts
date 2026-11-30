import { useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type { StudentVersionServed } from '@/utils/supportStaff/contract';

const getMine = httpsCallable<
  { sessionId: string },
  { versions: StudentVersionServed }
>(functions, 'getMyStudentVersionsV1');

/**
 * S16: this student's Student versions for a session marked `hasStudentVersions`.
 * Asked for once the student has joined (the server freezes them then, S18).
 * `pending` holds the questions back so the original wording never flashes first.
 */
export function useMyStudentVersions(
  sessionId: string | null,
  enabled: boolean,
  joinedKey: string | null
): { versions: StudentVersionServed | undefined; pending: boolean } {
  const key =
    enabled && sessionId && joinedKey ? `${sessionId}:${joinedKey}` : null;
  const [loaded, setLoaded] = useState<{
    key: string;
    versions: StudentVersionServed;
  } | null>(null);
  useEffect(() => {
    if (!key || !sessionId) return;
    let cancelled = false;
    getMine({ sessionId })
      .then((res) => {
        if (!cancelled) setLoaded({ key, versions: res.data.versions ?? {} });
      })
      .catch((err: unknown) => {
        // The original wording is the fallback; never block the quiz on this.
        console.warn('[useMyStudentVersions] failed', err);
        if (!cancelled) setLoaded({ key, versions: {} });
      });
    return () => {
      cancelled = true;
    };
  }, [key, sessionId]);
  if (!key) return { versions: undefined, pending: false };
  const ready = loaded?.key === key;
  return {
    versions: ready ? loaded.versions : undefined,
    pending: !ready,
  };
}
