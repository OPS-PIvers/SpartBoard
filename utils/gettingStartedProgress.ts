import { doc, runTransaction, setDoc } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { logError } from '@/utils/logError';
import { viewAsSuppressesBackgroundWrites } from '@/utils/viewAsTab';

export interface GettingStartedProgress {
  finished: Record<string, number>;
  welcome?: 'pending' | 'dismissed';
  firstSignInAt?: number;
  essentialsDoneAt?: number;
  starterBoard?: 'pending' | 'done';
}

export const QUIET_START_MS = 7 * 24 * 60 * 60 * 1000;

export const isQuietStart = (
  progress: GettingStartedProgress,
  now: number
): boolean =>
  progress.firstSignInAt !== undefined &&
  progress.essentialsDoneAt === undefined &&
  now - progress.firstSignInAt < QUIET_START_MS;

export const BRAND_NEW_ACCOUNT_MS = 24 * 60 * 60 * 1000;

export const EMPTY_GETTING_STARTED_PROGRESS: GettingStartedProgress = {
  finished: {},
};

export const gettingStartedProgressRef = (uid: string) =>
  doc(db, 'users', uid, 'userProfile', 'gettingStarted');

export function normalizeGettingStartedProgress(
  raw: unknown
): GettingStartedProgress {
  const data = (raw ?? {}) as {
    finished?: unknown;
    welcome?: unknown;
    firstSignInAt?: unknown;
    essentialsDoneAt?: unknown;
    starterBoard?: unknown;
  };
  const finished =
    data.finished && typeof data.finished === 'object'
      ? Object.fromEntries(
          Object.entries(data.finished).filter(
            (entry): entry is [string, number] => typeof entry[1] === 'number'
          )
        )
      : {};
  return {
    finished,
    ...(data.welcome === 'pending' || data.welcome === 'dismissed'
      ? { welcome: data.welcome }
      : {}),
    ...(typeof data.firstSignInAt === 'number'
      ? { firstSignInAt: data.firstSignInAt }
      : {}),
    ...(typeof data.essentialsDoneAt === 'number'
      ? { essentialsDoneAt: data.essentialsDoneAt }
      : {}),
    ...(data.starterBoard === 'pending' || data.starterBoard === 'done'
      ? { starterBoard: data.starterBoard }
      : {}),
  };
}

export async function markEssentialsDone(uid: string): Promise<void> {
  if (isAuthBypass || viewAsSuppressesBackgroundWrites()) return;
  try {
    await setDoc(
      gettingStartedProgressRef(uid),
      { essentialsDoneAt: Date.now() },
      { merge: true }
    );
  } catch (err) {
    logError('markEssentialsDone', err);
  }
}

export async function markFirstRun(
  uid: string,
  accountCreatedAt: number | null
): Promise<void> {
  if (isAuthBypass || viewAsSuppressesBackgroundWrites()) return;
  if (
    accountCreatedAt === null ||
    !Number.isFinite(accountCreatedAt) ||
    Date.now() - accountCreatedAt > BRAND_NEW_ACCOUNT_MS
  )
    return;
  try {
    await runTransaction(db, async (tx) => {
      const ref = gettingStartedProgressRef(uid);
      const snap = await tx.get(ref);
      if (snap.exists() && typeof snap.data().firstSignInAt === 'number')
        return;
      tx.set(
        ref,
        {
          welcome: 'pending',
          firstSignInAt: Date.now(),
          starterBoard: 'pending',
        },
        { merge: true }
      );
    });
  } catch (err) {
    logError('markFirstRun', err);
  }
}

export async function dismissWelcome(uid: string): Promise<void> {
  if (isAuthBypass || viewAsSuppressesBackgroundWrites()) return;
  try {
    await setDoc(
      gettingStartedProgressRef(uid),
      { welcome: 'dismissed' },
      { merge: true }
    );
  } catch (err) {
    logError('dismissWelcome', err);
  }
}

export async function markStarterBoardDone(uid: string): Promise<void> {
  if (isAuthBypass || viewAsSuppressesBackgroundWrites()) return;
  try {
    await setDoc(
      gettingStartedProgressRef(uid),
      { starterBoard: 'done' },
      { merge: true }
    );
  } catch (err) {
    logError('markStarterBoardDone', err);
  }
}

export async function recordTourFinished(
  uid: string,
  setId: string
): Promise<void> {
  if (isAuthBypass || viewAsSuppressesBackgroundWrites()) return;
  try {
    await setDoc(
      gettingStartedProgressRef(uid),
      { finished: { [setId]: Date.now() } },
      { merge: true }
    );
  } catch (err) {
    logError('recordTourFinished', err, { setId });
  }
}

export async function resetGettingStartedProgress(uid: string): Promise<void> {
  if (isAuthBypass || viewAsSuppressesBackgroundWrites()) return;
  await setDoc(gettingStartedProgressRef(uid), {
    finished: {},
    welcome: 'pending',
    firstSignInAt: Date.now(),
  });
}
