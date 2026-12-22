import { doc, runTransaction } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { logError } from '@/utils/logError';

export const SYNC_LEASE_MS = 90_000;
const HEARTBEAT_MS = 30_000;
const POLL_MS = 1000;

export type LockedRun<T> = { ran: true; value: T } | { ran: false };

interface Lease {
  owner?: string;
  until?: number;
}

export async function withFolderSyncLock<T>(
  uid: string,
  scope: string,
  run: () => Promise<T>,
  waitMs = 0
): Promise<LockedRun<T>> {
  const owner = crypto.randomUUID();
  const claim = async (): Promise<boolean> => {
    try {
      const ref = doc(db, 'users', uid, 'userProfile', `folderSync_${scope}`);
      return await runTransaction(db, async (tx) => {
        const lease = (await tx.get(ref)).data() as Lease | undefined;
        const now = Date.now();
        if (lease?.owner !== owner && (lease?.until ?? 0) > now) return false;
        tx.set(ref, { owner, until: now + SYNC_LEASE_MS });
        return true;
      });
    } catch (err) {
      logError('folderSyncLock.claim', err, { scope });
      return true;
    }
  };
  const release = async () => {
    try {
      const ref = doc(db, 'users', uid, 'userProfile', `folderSync_${scope}`);
      await runTransaction(db, async (tx) => {
        const lease = (await tx.get(ref)).data() as Lease | undefined;
        if (lease?.owner === owner) tx.delete(ref);
      });
    } catch (err) {
      logError('folderSyncLock.release', err, { scope });
    }
  };

  const deadline = Date.now() + waitMs;
  while (!(await claim())) {
    if (Date.now() >= deadline) return { ran: false };
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  let beat: Promise<unknown> = Promise.resolve();
  const heartbeat = setInterval(() => {
    beat = beat.then(claim);
  }, HEARTBEAT_MS);
  try {
    return { ran: true, value: await run() };
  } finally {
    clearInterval(heartbeat);
    await beat;
    await release();
  }
}
