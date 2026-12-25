import type * as admin from '../firebaseAdmin';
import type { SessionMeta } from './types';

type Firestore = admin.firestore.Firestore;

const CACHE_MS = 90_000;
const ROSTER_LIMIT = 100;
const cache = new Map<
  string,
  { at: number; byClass: Promise<Map<string, string>> }
>();

export function __resetSessionRosterCache(): void {
  cache.clear();
}

async function loadRosterIdsByClass(
  db: Firestore,
  ownerUid: string
): Promise<Map<string, string>> {
  const snap = await db
    .collection('users')
    .doc(ownerUid)
    .collection('rosters')
    .limit(ROSTER_LIMIT)
    .get();
  const byClass = new Map<string, string>();
  for (const doc of snap.docs) {
    const data = doc.data();
    for (const classId of [data.classlinkClassId, data.testClassId])
      if (typeof classId === 'string' && classId && !byClass.has(classId))
        byClass.set(classId, doc.id);
  }
  return byClass;
}

function rosterIdsByClass(
  db: Firestore,
  ownerUid: string
): Promise<Map<string, string>> {
  const now = Date.now();
  const hit = cache.get(ownerUid);
  if (hit && now - hit.at <= CACHE_MS) return hit.byClass;
  const byClass = loadRosterIdsByClass(db, ownerUid);
  const stored = { at: now, byClass };
  cache.set(ownerUid, stored);
  byClass.catch(() => {
    if (cache.get(ownerUid) === stored) cache.delete(ownerUid);
  });
  return byClass;
}

const unprefixed = (classId: string): string =>
  classId.includes(':') ? classId.slice(classId.indexOf(':') + 1) : classId;

export async function withClassRosters(
  db: Firestore,
  meta: SessionMeta
): Promise<SessionMeta> {
  const unmapped = meta.classIds.filter((id) => !meta.rosterIdByClassId[id]);
  const needed =
    unmapped.length > 0 &&
    (meta.rosterIds.length === 0 || meta.classIds.length > 1);
  if (!needed) return meta;
  const byClass = await rosterIdsByClass(db, meta.ownerUid);
  const rosterIdByClassId = { ...meta.rosterIdByClassId };
  for (const id of unmapped) {
    const rosterId = byClass.get(id) ?? byClass.get(unprefixed(id));
    if (
      rosterId &&
      (meta.rosterIds.length === 0 || meta.rosterIds.includes(rosterId))
    )
      rosterIdByClassId[id] = rosterId;
  }
  return {
    ...meta,
    rosterIdByClassId,
    rosterIds:
      meta.rosterIds.length > 0
        ? meta.rosterIds
        : [...new Set(Object.values(rosterIdByClassId))],
  };
}
