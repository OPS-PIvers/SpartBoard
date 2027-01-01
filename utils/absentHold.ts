import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  hasStudentTimesDoc,
  readsStudentTimeDocs,
  withStudentTimeDocs,
} from '@/functions/src/shared/studentTimeDocs';
import type { PeriodAccessSessionFields } from '@/types';
import { isMarkedAbsent } from '@/utils/periodAccess';
import { getServerNow } from '@/utils/serverTime';
import { listenWithRetry, studentTimesRef } from '@/utils/studentTimeDocs';

const hidesTimes = (session: object, uid: string): boolean =>
  readsStudentTimeDocs(session) && hasStudentTimesDoc(uid);

export function untilNotAbsent(
  collection: string,
  sessionId: string,
  uid: string
): { done: Promise<void>; stop: () => void } {
  let unsubscribe: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopOwn: (() => void) | null = null;
  const stop = () => {
    finished = true;
    unsubscribe?.();
    stopOwn?.();
    if (timer) clearTimeout(timer);
    timer = null;
  };
  let finished = false;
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
      const edges = [
        data.absentUntil?.[uid],
        data.studentAccessFrom?.[uid],
      ].filter((t): t is number => typeof t === 'number' && t > now);
      if (edges.length > 0)
        timer = setTimeout(() => check(data), Math.min(...edges) - now + 500);
    };
    const sessionRef = doc(db, collection, sessionId);
    let session: PeriodAccessSessionFields = {};
    let own: Record<string, unknown> | undefined;
    const checkAll = () => check(withStudentTimeDocs(session, { [uid]: own }));
    const followOwn = () =>
      listenWithRetry(
        (failed) =>
          onSnapshot(
            studentTimesRef(sessionRef, uid),
            (snap) => {
              own = snap.data();
              checkAll();
            },
            failed
          ),
        'untilNotAbsent'
      );
    unsubscribe = onSnapshot(
      sessionRef,
      (snap) => {
        session = snap.data() ?? {};
        checkAll();
        if (!finished && !stopOwn && hidesTimes(session, uid))
          stopOwn = followOwn();
      },
      (err) => {
        stop();
        reject(err);
      }
    );
  });
  return { done, stop };
}
