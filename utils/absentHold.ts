import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { PeriodAccessSessionFields } from '@/types';
import { isMarkedAbsent } from '@/utils/periodAccess';
import { getServerNow } from '@/utils/serverTime';

/** Resolves once the student isn't marked Absent on the session: cleared, let in, or the mark ran out. */
export function untilNotAbsent(
  collection: string,
  sessionId: string,
  uid: string
): { done: Promise<void>; stop: () => void } {
  let unsubscribe: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stop = () => {
    unsubscribe?.();
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const done = new Promise<void>((resolve, reject) => {
    const check = (data: PeriodAccessSessionFields) => {
      if (timer) clearTimeout(timer);
      timer = null;
      const now = getServerNow();
      if (!isMarkedAbsent(data, uid, now)) {
        stop();
        resolve();
        return;
      }
      // No snapshot fires when the mark ends or a scheduled Let in starts, so wake for those.
      const edges = [
        data.absentUntil?.[uid],
        data.studentAccessFrom?.[uid],
      ].filter((t): t is number => typeof t === 'number' && t > now);
      if (edges.length > 0)
        timer = setTimeout(() => check(data), Math.min(...edges) - now + 500);
    };
    unsubscribe = onSnapshot(
      doc(db, collection, sessionId),
      (snap) => check((snap.data() ?? {}) as PeriodAccessSessionFields),
      (err) => {
        stop();
        reject(err);
      }
    );
  });
  return { done, stop };
}
