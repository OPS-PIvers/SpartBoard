import { useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type { StudentVersionServed } from '@/utils/supportStaff/contract';

const getMine = () =>
  httpsCallable<{ sessionId: string }, { versions: StudentVersionServed }>(
    functions,
    'getMyStudentVersionsV1',
    { timeout: 8000 }
  );

/**
 * S16: this student's Student versions for a session marked `hasStudentVersions`.
 * Whether to ask is decided once, when the student's response first appears: a marker
 * that lands mid-attempt never swaps the wording or holds the questions back (S18).
 * `pending` holds the questions back so the original wording never flashes first.
 */
export function useMyStudentVersions(
  sessionId: string | null,
  marked: boolean,
  joinedKey: string | null
): { versions: StudentVersionServed | undefined; pending: boolean } {
  const joined = sessionId && joinedKey ? `${sessionId}:${joinedKey}` : null;
  const [latch, setLatch] = useState<{ key: string; on: boolean } | null>(null);
  if (joined && latch?.key !== joined) setLatch({ key: joined, on: marked });
  const key = joined && latch?.key === joined && latch.on ? joined : null;
  const [loaded, setLoaded] = useState<{
    key: string;
    versions: StudentVersionServed;
  } | null>(null);
  useEffect(() => {
    if (!key || !sessionId) return;
    let cancelled = false;
    getMine()({ sessionId })
      .then((res) => {
        if (!cancelled) setLoaded({ key, versions: res.data.versions ?? {} });
      })
      .catch((err: unknown) => {
        // The class wording is the fallback; never block the quiz on this.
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
