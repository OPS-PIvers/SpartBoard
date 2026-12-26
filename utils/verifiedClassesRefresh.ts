import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import { isPermissionDenied } from '@/utils/firestoreErrors';

const REFRESH_EVERY_MS = 20 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;
const storageKey = (uid: string) => `spart.verifiedClassesAt.${uid}`;
const inFlight = new Map<string, Promise<void>>();

function readStamp(uid: string): number {
  try {
    return Number(localStorage.getItem(storageKey(uid))) || 0;
  } catch {
    return 0;
  }
}

function writeStamp(uid: string, at: number): void {
  try {
    localStorage.setItem(storageKey(uid), String(at));
  } catch {
    // Storage blocked: the next load refreshes again.
  }
}

async function refresh(uid: string, now: number): Promise<void> {
  try {
    const { data } = await httpsCallable<
      Record<string, never>,
      { count: number; classlinkAt: number | null }
    >(
      functions,
      'refreshMyClassesV1'
    )({});
    writeStamp(
      uid,
      data.classlinkAt !== null ? now : now - REFRESH_EVERY_MS + RETRY_MS
    );
  } catch (err) {
    console.warn('[verifiedClasses] refresh failed:', err);
  } finally {
    inFlight.delete(uid);
  }
}

export function refreshVerifiedClassesIfStale(
  uid: string,
  now: number = Date.now()
): Promise<void> {
  const running = inFlight.get(uid);
  if (running) return running;
  if (now - readStamp(uid) < REFRESH_EVERY_MS) return Promise.resolve();
  const next = refresh(uid, now);
  inFlight.set(uid, next);
  return next;
}

export const CLASS_NOT_TAUGHT_MESSAGE =
  "This class isn't one of your current ClassLink classes. Select Import from ClassLink under My Classes. Then assign to the imported class.";

export function openClassLinkImport(): void {
  window.dispatchEvent(
    new CustomEvent('open-sidebar', {
      detail: { section: 'classes', classLinkImport: true },
    })
  );
}

export async function withVerifiedClassesRetry<T>(
  uid: string,
  targetsClasses: boolean,
  write: () => Promise<T>,
  now: number = Date.now()
): Promise<T> {
  try {
    return await write();
  } catch (err) {
    if (!targetsClasses || !isPermissionDenied(err)) throw err;
    writeStamp(uid, 0);
    await refreshVerifiedClassesIfStale(uid, now);
    try {
      return await write();
    } catch (retryErr) {
      if (isPermissionDenied(retryErr)) {
        throw new Error(CLASS_NOT_TAUGHT_MESSAGE, { cause: retryErr });
      }
      throw retryErr;
    }
  }
}
