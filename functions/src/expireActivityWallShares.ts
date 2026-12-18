import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as admin from './firebaseAdmin';
import './functionsInit';

export const MAX_LAPSED_SHARES_PER_RUN = 5000;

export const LAPSED_SHARE_PAGE_SIZE = 500;

type Firestore = admin.firestore.Firestore;
type QueryDocSnap = admin.firestore.QueryDocumentSnapshot;

interface SharedActivityWallData {
  sessionId?: unknown;
  expiresAt?: unknown;
  revoked?: unknown;
}

export function isLapsedShare(
  data: SharedActivityWallData,
  now: number
): boolean {
  if (data.revoked === true) return true;
  return typeof data.expiresAt === 'number' && data.expiresAt <= now;
}

function sessionIdOf(data: SharedActivityWallData): string | null {
  return typeof data.sessionId === 'string' && data.sessionId.length > 0
    ? data.sessionId
    : null;
}

async function fetchLapsedSharesPaginated(
  db: Firestore,
  buildQuery: (page: admin.firestore.Query) => admin.firestore.Query
): Promise<QueryDocSnap[]> {
  const results: QueryDocSnap[] = [];
  let lastDoc: QueryDocSnap | undefined;
  let visited = 0;
  while (visited < MAX_LAPSED_SHARES_PER_RUN) {
    let query = buildQuery(db.collection('shared_activity_walls')).limit(
      LAPSED_SHARE_PAGE_SIZE
    );
    if (lastDoc) query = query.startAfter(lastDoc);
    const page = await query.get();
    if (page.size === 0) break;

    results.push(...page.docs);
    visited += page.size;
    lastDoc = page.docs[page.docs.length - 1];
    if (page.size < LAPSED_SHARE_PAGE_SIZE) break;
  }
  if (visited >= MAX_LAPSED_SHARES_PER_RUN) {
    console.warn(
      `[expireActivityWallShares] hit MAX_LAPSED_SHARES_PER_RUN ceiling (${MAX_LAPSED_SHARES_PER_RUN}) — raise it or shard the sweep`
    );
  }
  return results;
}

export async function runExpireActivityWallShares(
  db: Firestore,
  now: number = Date.now()
): Promise<{ lapsedShares: number; sessionsRelocked: number }> {
  const [expiredDocs, revokedDocs] = await Promise.all([
    fetchLapsedSharesPaginated(db, (q) =>
      q
        .where('expiresAt', '<=', now)
        .orderBy('expiresAt')
        .orderBy(admin.firestore.FieldPath.documentId())
    ),
    fetchLapsedSharesPaginated(db, (q) =>
      q
        .where('revoked', '==', true)
        .orderBy(admin.firestore.FieldPath.documentId())
    ),
  ]);

  const lapsedById = new Map<string, QueryDocSnap>();
  for (const doc of [...expiredDocs, ...revokedDocs]) {
    lapsedById.set(doc.id, doc);
  }

  const sessionIds = new Set<string>();
  for (const doc of lapsedById.values()) {
    const sessionId = sessionIdOf(doc.data());
    if (sessionId) sessionIds.add(sessionId);
  }

  let relocked = 0;
  for (const sessionId of sessionIds) {
    const sessionRef = db.collection('activity_wall_sessions').doc(sessionId);
    const sharesQuery = db
      .collection('shared_activity_walls')
      .where('sessionId', '==', sessionId);
    try {
      const didRelock = await db.runTransaction(async (tx) => {
        const allSharesSnap = await tx.get(sharesQuery);
        if (allSharesSnap.docs.some((d) => !isLapsedShare(d.data(), now))) {
          return false;
        }
        const sessionSnap = await tx.get(sessionRef);
        if (
          !sessionSnap.exists ||
          sessionSnap.data()?.publiclyShared !== true
        ) {
          return false;
        }
        tx.update(sessionRef, { publiclyShared: false });
        return true;
      });
      if (didRelock) relocked += 1;
    } catch (err) {
      const code = (err as { code?: number | string }).code;
      if (code !== 5 && code !== 'not-found') throw err;
    }
  }

  return { lapsedShares: lapsedById.size, sessionsRelocked: relocked };
}

export const expireActivityWallShares = onSchedule(
  {
    schedule: 'every 60 minutes',
    timeZone: 'America/Chicago',
    memory: '256MiB',
    timeoutSeconds: 120,
  },
  async () => {
    const db = admin.firestore();
    const { lapsedShares, sessionsRelocked } =
      await runExpireActivityWallShares(db);
    console.log(
      `[expireActivityWallShares] found ${lapsedShares} lapsed share(s); relocked ${sessionsRelocked} session(s)`
    );
  }
);
