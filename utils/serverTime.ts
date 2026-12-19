import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { isViewAsTab } from '@/utils/viewAsTab';

let offsetMs = 0;
let syncedForUid: string | null = null;

export function getServerNow(): number {
  return Date.now() + offsetMs;
}

/** @internal — test-only reset hook. */
export function __resetServerTimeSyncForTests(): void {
  offsetMs = 0;
  syncedForUid = null;
}

export function syncServerTime(uid: string | null | undefined): void {
  if (isAuthBypass || isViewAsTab || !uid || syncedForUid === uid) return;
  syncedForUid = uid;
  try {
    const ref = doc(db, 'server_time_probe', uid);
    const localWriteAt = Date.now();
    void setDoc(ref, { at: serverTimestamp() }).catch(() => {
      if (syncedForUid === uid) syncedForUid = null;
    });
    const unsub = onSnapshot(
      ref,
      { includeMetadataChanges: true },
      (snap) => {
        if (snap.metadata.hasPendingWrites) return;
        const at = snap.data()?.at as { toMillis?: () => number } | undefined;
        if (at && typeof at.toMillis === 'function') {
          const serverMillis = at.toMillis();
          const receivedAt = Date.now();
          offsetMs = serverMillis - (localWriteAt + receivedAt) / 2;
        }
        unsub();
      },
      () => {
        if (syncedForUid === uid) syncedForUid = null;
        unsub();
      }
    );
  } catch {
    syncedForUid = null;
  }
}

export function resyncServerTime(
  uid: string | null | undefined,
  timeoutMs = 5000
): Promise<void> {
  if (isAuthBypass || isViewAsTab || !uid) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let done = false;
    let unsub: (() => void) | undefined;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      unsub?.();
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    try {
      syncedForUid = uid;
      const ref = doc(db, 'server_time_probe', uid);
      const localWriteAt = Date.now();
      void setDoc(ref, { at: serverTimestamp() }).catch(() => {
        if (syncedForUid === uid) syncedForUid = null;
        finish();
      });
      unsub = onSnapshot(
        ref,
        { includeMetadataChanges: true },
        (snap) => {
          if (snap.metadata.hasPendingWrites) return;
          const at = snap.data()?.at as { toMillis?: () => number } | undefined;
          if (at && typeof at.toMillis === 'function') {
            offsetMs = at.toMillis() - (localWriteAt + Date.now()) / 2;
          }
          finish();
        },
        finish
      );
      if (done) unsub();
    } catch {
      finish();
    }
  });
}

export async function retryWithFreshClock<T>(
  uid: string | null | undefined,
  fn: () => Promise<T>
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (
      (err as { code?: unknown } | null)?.code !== 'permission-denied' ||
      !uid
    )
      throw err;
    await resyncServerTime(uid);
    return fn();
  }
}
