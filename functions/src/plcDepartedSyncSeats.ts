// Ends a departed PLC member's co-edit seat on the synced groups that PLC granted it.

import * as logger from 'firebase-functions/logger';
import type * as admin from './firebaseAdmin';
import {
  PLC_HEADER_COLLECTIONS,
  isGroupLinkedToPlc,
  type LinkSnap,
  type PlcHeaderGroupKind,
} from './plcSyncJoinGuards';

const GROUP_COLLECTION: Record<PlcHeaderGroupKind, string> = {
  quiz: 'synced_quizzes',
  'video-activity': 'synced_video_activities',
};

const KINDS = Object.keys(PLC_HEADER_COLLECTIONS) as PlcHeaderGroupKind[];

type Data = Record<string, unknown>;
type PlcSnap = admin.firestore.QueryDocumentSnapshot;

const isRecord = (v: unknown): v is Data =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isDocId = (id: string): boolean =>
  id.length > 0 &&
  id.length <= 256 &&
  !id.includes('/') &&
  id !== '.' &&
  id !== '..' &&
  !/^__.*__$/.test(id);

const strUids = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((u): u is string => typeof u === 'string') : [];

/** Uids in `before.memberUids` that are missing from `after.memberUids`. */
export function departedMemberUids(
  before: Data | undefined,
  after: Data | undefined
): string[] {
  if (!before || !after) return [];
  const kept = new Set(strUids(after.memberUids));
  return [...new Set(strUids(before.memberUids))].filter((u) => !kept.has(u));
}

/** Group id -> this PLC's headers naming it, unshared ones included. */
async function plcHeaders(
  db: admin.firestore.Firestore,
  plcId: string,
  kind: PlcHeaderGroupKind
): Promise<Map<string, LinkSnap[]>> {
  const groups = new Map<string, LinkSnap[]>();
  for (const coll of PLC_HEADER_COLLECTIONS[kind]) {
    const snap = await db.collection('plcs').doc(plcId).collection(coll).get();
    for (const doc of snap.docs) {
      const groupId: unknown = doc.data()?.syncGroupId;
      if (typeof groupId !== 'string' || !isDocId(groupId)) continue;
      groups.set(groupId, [...(groups.get(groupId) ?? []), doc]);
    }
  }
  return groups;
}

// Uids that are safe as one segment of a dotted field path.
const isPathSafeUid = (uid: string): boolean =>
  /^[A-Za-z0-9_-]{1,128}$/.test(uid);

/** Groups of this kind whose seat for `uid` is stamped as granted by `plcId`. */
async function stampedGroupIds(
  db: admin.firestore.Firestore,
  kind: PlcHeaderGroupKind,
  uid: string,
  plcId: string
): Promise<string[]> {
  if (!isPathSafeUid(uid)) {
    logger.warn('Departed sync seat lookup skipped an unusual uid', { plcId });
    return [];
  }
  const snap = await db
    .collection(GROUP_COLLECTION[kind])
    .where(`participants.${uid}.plcId`, '==', plcId)
    .get();
  return snap.docs.map((d) => d.id).filter(isDocId);
}

const createdAt = (s: LinkSnap): number =>
  s.createTime?.toMillis() ?? Number.POSITIVE_INFINITY;

/** Where a seat came from, judged only from server-written facts; `stamped-elsewhere` names another PLC's join. */
export type SeatSource = 'this-plc' | 'not-this-plc' | 'stamped-elsewhere';

export function seatSource(
  plcId: string,
  plc: LinkSnap,
  headers: LinkSnap[],
  group: LinkSnap,
  uid: string,
  seat: Data
): SeatSource {
  // Joins since the provenance stamp record exactly how the seat was granted.
  if (seat.via === 'share') return 'not-this-plc';
  if (seat.via === 'plc') {
    return seat.plcId === plcId ? 'this-plc' : 'stamped-elsewhere';
  }
  // Older seats: in scope only when the server can verify the PLC link.
  if (!headers.some((h) => isGroupLinkedToPlc(plcId, plc, h, group))) {
    return 'not-this-plc';
  }
  const first = headers.reduce((a, b) => (createdAt(b) < createdAt(a) ? b : a));
  // The member who first brought the group here held it before the PLC did.
  if (first.data()?.sharedBy === uid) return 'not-this-plc';
  // Creators and share-link joiners from before every header here keep the seat; every real seat has a numeric joinedAt.
  const joinedAt = seat.joinedAt;
  if (typeof joinedAt !== 'number' || joinedAt < createdAt(first)) {
    return 'not-this-plc';
  }
  return 'this-plc';
}

/** Mirrors `assertPlcContentEditor`: a non-viewer, non-removed member could join through this PLC. */
function canJoinThrough(plc: Data | undefined, uid: string): boolean {
  if (!strUids(plc?.memberUids).includes(uid)) return false;
  const members = plc?.members;
  if (!isRecord(members)) return true;
  const entry = members[uid];
  if (!isRecord(entry)) return true;
  return entry.role !== 'viewer' && entry.status !== 'removed';
}

/** Id of another PLC the member can still join through whose teammate's live header verifiably links the group, else null. */
async function vouchingPlc(
  db: admin.firestore.Firestore,
  kind: PlcHeaderGroupKind,
  group: LinkSnap,
  groupId: string,
  uid: string,
  plcId: string,
  memberOf: () => Promise<PlcSnap[]>
): Promise<string | null> {
  for (const other of await memberOf()) {
    const otherId = other.id;
    if (otherId === plcId) continue;
    if (!canJoinThrough(other.data(), uid)) continue;
    for (const coll of PLC_HEADER_COLLECTIONS[kind]) {
      const hit = await db
        .collection('plcs')
        .doc(otherId)
        .collection(coll)
        .where('syncGroupId', '==', groupId)
        .get();
      // The member's own header there proves nothing they didn't already hold.
      const vouched = hit.docs.some((h) => {
        const d = h.data();
        return (
          !d?.deletedAt &&
          d?.sharedBy !== uid &&
          isGroupLinkedToPlc(otherId, other, h, group)
        );
      });
      if (vouched) return otherId;
    }
  }
  return null;
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch {
    return fn();
  }
}

/** Removes each departed uid's seat on every synced group this PLC granted it, unless another PLC still verifiably grants it. */
export async function revokeDepartedSyncSeats(
  db: admin.firestore.Firestore,
  plcId: string,
  departedUids: string[],
  now: number = Date.now()
): Promise<number> {
  if (departedUids.length === 0) return 0;
  const plc = await db.collection('plcs').doc(plcId).get();
  const plcsOf = new Map<string, Promise<PlcSnap[]>>();
  const memberOf = (uid: string) => () => {
    let snaps = plcsOf.get(uid);
    if (!snaps) {
      snaps = db
        .collection('plcs')
        .where('memberUids', 'array-contains', uid)
        .get()
        .then((snap) => snap.docs);
      // A failed lookup is retried on the next call instead of being cached.
      snaps.catch(() => plcsOf.delete(uid));
      plcsOf.set(uid, snaps);
    }
    return snaps;
  };
  let removed = 0;
  for (const kind of KINDS) {
    const groups = await withRetry(() => plcHeaders(db, plcId, kind));
    // Seats stamped by this PLC count even after every header naming the group is gone.
    for (const uid of departedUids) {
      let stamped: string[] = [];
      try {
        stamped = await withRetry(() => stampedGroupIds(db, kind, uid, plcId));
      } catch (err) {
        logger.warn('Departed sync seat stamp lookup failed', {
          plcId,
          err: err instanceof Error ? err.message : String(err),
        });
      }
      for (const groupId of stamped) {
        if (!groups.has(groupId)) groups.set(groupId, []);
      }
    }
    for (const [groupId, headers] of groups) {
      const groupRef = db.collection(GROUP_COLLECTION[kind]).doc(groupId);
      const group = await withRetry(() => groupRef.get());
      const participants: unknown = group.data()?.participants;
      if (!isRecord(participants)) continue;
      for (const uid of departedUids) {
        const seat = participants[uid];
        if (!isRecord(seat)) continue;
        const source = seatSource(plcId, plc, headers, group, uid, seat);
        if (source === 'not-this-plc') continue;
        if (source === 'stamped-elsewhere') {
          let stale: boolean;
          try {
            const mine = await withRetry(memberOf(uid));
            // A stamp naming a PLC the member has left (or that is gone) no longer backs the seat.
            stale = !mine.some(
              (p) => p.id === seat.plcId && canJoinThrough(p.data(), uid)
            );
          } catch (err) {
            logger.warn('Departed sync seat stamp check failed; seat kept', {
              plcId,
              groupId,
              err: err instanceof Error ? err.message : String(err),
            });
            continue;
          }
          const linked = headers.some((h) =>
            isGroupLinkedToPlc(plcId, plc, h, group)
          );
          if (!stale || !linked) continue;
        }
        let vouch: string | null;
        try {
          vouch = await withRetry(() =>
            vouchingPlc(db, kind, group, groupId, uid, plcId, memberOf(uid))
          );
        } catch (err) {
          // The seat came from this PLC; another PLC's verified header lets them re-join.
          logger.warn('Departed sync seat check failed; seat removed', {
            plcId,
            groupId,
            err: err instanceof Error ? err.message : String(err),
          });
          vouch = null;
        }
        const didRemove = await db.runTransaction(async (tx) => {
          const snap = await tx.get(groupRef);
          const current: unknown = snap.data()?.participants;
          const cur = isRecord(current) ? current[uid] : undefined;
          // Leave a seat that changed since the check (e.g. a fresh share-link join).
          if (
            !isRecord(current) ||
            !isRecord(cur) ||
            cur.joinedAt !== seat.joinedAt ||
            cur.via !== seat.via ||
            cur.plcId !== seat.plcId
          ) {
            return false;
          }
          const next = { ...current };
          if (vouch) {
            // Kept through another PLC: restamp so leaving that PLC ends it.
            next[uid] = { ...cur, via: 'plc', plcId: vouch };
            tx.update(groupRef, { participants: next });
            return false;
          }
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
