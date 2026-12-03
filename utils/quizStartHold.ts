// C25 student side: a held student's join waits here until an adult presses Start.
import { doc, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import { SUPPORT_START_HOLDS_COLLECTION } from '@/utils/supportStaff/contract';

/** True when a refused join is this student waiting for Start, or a hold the check just released. */
export async function isWaitingForStart(sessionId: string): Promise<boolean> {
  try {
    const res = await httpsCallable<
      { sessionId: string },
      { waiting: boolean; released?: boolean }
    >(
      functions,
      'checkStartHoldV1'
    )({ sessionId });
    return res.data.waiting === true || res.data.released === true;
  } catch {
    return false;
  }
}

/** What the student's own hold doc says about one quiz. */
export function holdReleased(
  data: Record<string, unknown> | undefined,
  sessionId: string,
  classIds: readonly string[]
): boolean {
  if (!data) return true;
  const started = (data.started ?? {}) as Record<string, unknown>;
  if (started[sessionId] !== undefined) return true;
  const classes = (data.classes ?? {}) as Record<string, unknown>;
  return !classIds.some((c) => classes[c] === true);
}

/** Resolves once the student's hold no longer stops this quiz; `stop` ends the wait early. */
export function untilStarted(
  uid: string,
  sessionId: string,
  classIds: readonly string[]
): { done: Promise<void>; stop: () => void } {
  let unsubscribe: (() => void) | null = null;
  const done = new Promise<void>((resolve, reject) => {
    unsubscribe = onSnapshot(
      doc(db, SUPPORT_START_HOLDS_COLLECTION, uid),
      (snap) => {
        if (!holdReleased(snap.data(), sessionId, classIds)) return;
        unsubscribe?.();
        resolve();
      },
      (err) => {
        unsubscribe?.();
        reject(err);
      }
    );
  });
  return { done, stop: () => unsubscribe?.() };
}
