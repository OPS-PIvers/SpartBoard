import type * as admin from './firebaseAdmin';

export const GL_LOCK_STALE_MS = 10 * 60 * 1000;

export async function claimUnlessBuilt(
  db: admin.firestore.Firestore,
  metaRef: admin.firestore.DocumentReference,
  lockRef: admin.firestore.DocumentReference,
  now: number
): Promise<boolean> {
  return db.runTransaction(async (tx) => {
    const [meta, lock] = await Promise.all([tx.get(metaRef), tx.get(lockRef)]);
    if (meta.exists) return false;
    const startedAt: unknown = lock.exists ? lock.get('startedAt') : undefined;
    if (typeof startedAt === 'number' && now - startedAt < GL_LOCK_STALE_MS)
      return false;
    tx.set(lockRef, { startedAt: now });
    return true;
  });
}
