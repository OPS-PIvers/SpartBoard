// Ends a departed PLC member's co-edit seat on the synced groups that PLC's headers reach.

import * as logger from 'firebase-functions/logger';
import type * as admin from './firebaseAdmin';
import {
  PLC_HEADER_COLLECTIONS,
  type PlcHeaderGroupKind,
} from './plcSyncJoinGuards';

const GROUP_COLLECTION: Record<PlcHeaderGroupKind, string> = {
  quiz: 'synced_quizzes',
  'video-activity': 'synced_video_activities',
};

const KINDS = Object.keys(PLC_HEADER_COLLECTIONS) as PlcHeaderGroupKind[];

const isDocId = (id: string): boolean =>
  id.length > 0 &&
  id.length <= 256 &&
  !id.includes('/') &&
  id !== '.' &&
  id !== '..' &&
  !/^__.*__$/.test(id);

// An unshared (tombstoned) header no longer grants a seat.
const isLive = (doc: { data: () => Record<string, unknown> | undefined }) =>
  !doc.data()?.deletedAt;

const strUids = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((u): u is string => typeof u === 'string') : [];

/** Uids in `before.memberUids` that are missing from `after.memberUids`. */
export function departedMemberUids(
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown> | undefined
): string[] {
  if (!before || !after) return [];
  const kept = new Set(strUids(after.memberUids));
  return [...new Set(strUids(before.memberUids))].filter((u) => !kept.has(u));
}

/** Group id -> uids who shared a header for it in this PLC. */
async function plcGroups(
  db: admin.firestore.Firestore,
  plcId: string,
  kind: PlcHeaderGroupKind
): Promise<Map<string, Set<string>>> {
  const groups = new Map<string, Set<string>>();
  for (const coll of PLC_HEADER_COLLECTIONS[kind]) {
    const snap = await db.collection('plcs').doc(plcId).collection(coll).get();
    for (const doc of snap.docs) {
      const data = doc.data() ?? {};
      const groupId: unknown = data.syncGroupId;
      if (typeof groupId !== 'string' || !isDocId(groupId)) continue;
      const sharers = groups.get(groupId) ?? new Set<string>();
      if (typeof data.sharedBy === 'string') sharers.add(data.sharedBy);
      groups.set(groupId, sharers);
    }
  }
  return groups;
}

/** True when `uid` still holds the group: their own header anywhere, or a header for it in another PLC they still belong to. */
async function keepsSeatElsewhere(
  db: admin.firestore.Firestore,
  kind: PlcHeaderGroupKind,
  groupId: string,
  uid: string,
  plcId: string,
  memberOf: () => Promise<string[]>
): Promise<boolean> {
  for (const coll of PLC_HEADER_COLLECTIONS[kind]) {
    // Served by the existing sharedBy + syncGroupId collection-group index.
    const own = await db
      .collectionGroup(coll)
      .where('sharedBy', '==', uid)
      .where('syncGroupId', '==', groupId)
      .get();
    if (own.docs.some(isLive)) return true;
  }
  for (const otherId of await memberOf()) {
    if (otherId === plcId) continue;
    for (const coll of PLC_HEADER_COLLECTIONS[kind]) {
      const hit = await db
        .collection('plcs')
        .doc(otherId)
        .collection(coll)
        .where('syncGroupId', '==', groupId)
        .get();
      if (hit.docs.some(isLive)) return true;
    }
  }
  return false;
}

/** Removes each departed uid from the participants of this PLC's synced groups, except groups they shared here or still hold elsewhere. */
export async function revokeDepartedSyncSeats(
  db: admin.firestore.Firestore,
  plcId: string,
  departedUids: string[],
  now: number = Date.now()
): Promise<number> {
  if (departedUids.length === 0) return 0;
  const plcsOf = new Map<string, Promise<string[]>>();
  const memberOf = (uid: string) => () => {
    let ids = plcsOf.get(uid);
    if (!ids) {
      ids = db
        .collection('plcs')
        .where('memberUids', 'array-contains', uid)
        .get()
        .then((snap) => snap.docs.map((d) => d.id));
      plcsOf.set(uid, ids);
    }
    return ids;
  };
  let removed = 0;
  for (const kind of KINDS) {
    const groups = await plcGroups(db, plcId, kind);
    for (const [groupId, sharers] of groups) {
      for (const uid of departedUids) {
        if (sharers.has(uid)) continue;
        let keep: boolean;
        try {
          keep = await keepsSeatElsewhere(
            db,
            kind,
            groupId,
            uid,
            plcId,
            memberOf(uid)
          );
        } catch (err) {
          // A failed lookup must not strip a seat the teacher may still hold.
          logger.warn('Departed sync seat check failed; seat kept', {
            plcId,
            groupId,
            err: err instanceof Error ? err.message : String(err),
          });
          keep = true;
        }
        if (keep) continue;
        const groupRef = db.collection(GROUP_COLLECTION[kind]).doc(groupId);
        const didRemove = await db.runTransaction(async (tx) => {
          const snap = await tx.get(groupRef);
          const participants = snap.data()?.participants as
            Record<string, unknown> | undefined;
          if (
            !participants ||
            !Object.prototype.hasOwnProperty.call(participants, uid)
          ) {
            return false;
          }
          const next = { ...participants };
          delete next[uid];
          tx.update(groupRef, { participants: next, updatedAt: now });
          return true;
        });
        if (didRemove) removed++;
      }
    }
  }
  return removed;
}
