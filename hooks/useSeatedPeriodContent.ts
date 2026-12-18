import { useCallback, useEffect, useState } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { PeriodAccessSessionFields } from '@/types';
import {
  hasPeriodAccess,
  nextScheduledOpen,
  pickPeriodKey,
} from '@/utils/periodAccess';
import { getServerNow } from '@/utils/serverTime';

interface Options {
  sessionCollection: string;
  sessionId: string | null;
  session: PeriodAccessSessionFields | null;
  inContent: boolean;
  contentDoc: string;
  uid: string | null;
}

export interface SeatedPeriodContent<T> {
  periodKeys: string[];
  content: T | null;
  contentPending: boolean;
  takeSeat: (candidateKeys: readonly string[]) => Promise<boolean>;
}

export function useSeatedPeriodContent<T>({
  sessionCollection,
  sessionId,
  session,
  inContent,
  contentDoc,
  uid,
}: Options): SeatedPeriodContent<T> {
  const [periodKeys, setPeriodKeys] = useState<string[]>([]);
  const [content, setContent] = useState<T | null>(null);
  const [contentRetry, setContentRetry] = useState(0);

  const gateSignature = inContent
    ? JSON.stringify([
        session?.periodAccess ?? null,
        uid ? (session?.studentAccess?.[uid] ?? null) : null,
        uid ? (session?.studentAccessFrom?.[uid] ?? null) : null,
      ])
    : '';
  useEffect(() => {
    if (!session || !hasPeriodAccess(session)) return;
    const nextOpen = nextScheduledOpen(
      session,
      periodKeys,
      getServerNow(),
      uid
    );
    if (nextOpen == null) return;
    const id = setTimeout(
      () => setContentRetry((n) => n + 1),
      Math.max(0, nextOpen - getServerNow()) + 1000
    );
    return () => clearTimeout(id);
  }, [session, periodKeys, uid]);
  useEffect(() => {
    if (!inContent || !sessionId) return;
    return onSnapshot(
      doc(db, sessionCollection, sessionId, 'content', contentDoc),
      (snap) => {
        if (snap.exists()) setContent(snap.data() as T);
      },
      (err) => {
        if ((err as { code?: string }).code !== 'permission-denied') {
          console.error('[useSeatedPeriodContent] Content error:', err);
        }
      }
    );
    // gateSignature and contentRetry re-run a denied read.
  }, [
    inContent,
    sessionCollection,
    sessionId,
    contentDoc,
    gateSignature,
    contentRetry,
  ]);

  const takeSeat = useCallback(
    async (candidateKeys: readonly string[]): Promise<boolean> => {
      if (!session || !hasPeriodAccess(session) || !uid || !sessionId)
        return true;
      const key = pickPeriodKey(session, candidateKeys, getServerNow());
      if (!key) return false;
      await setDoc(doc(db, sessionCollection, sessionId, 'seats', uid), {
        classId: key,
      });
      setPeriodKeys([key]);
      setContentRetry((n) => n + 1);
      return true;
    },
    [session, sessionCollection, sessionId, uid]
  );

  return {
    periodKeys,
    content,
    contentPending: inContent && !content,
    takeSeat,
  };
}
