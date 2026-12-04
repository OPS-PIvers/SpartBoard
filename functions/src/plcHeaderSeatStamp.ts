// Before a PLC header vanishes, stamp the legacy seats it granted so a later departure can still end them.
import { onDocumentDeleted } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { seatSource } from './plcDepartedSyncSeats';
import {
  PLC_HEADER_COLLECTIONS,
  type LinkSnap,
  type PlcHeaderGroupKind,
} from './plcSyncJoinGuards';

type Data = Record<string, unknown>;

const GROUP_COLLECTION: Record<PlcHeaderGroupKind, string> = {
  quiz: 'synced_quizzes',
  'video-activity': 'synced_video_activities',
};

const isRecord = (v: unknown): v is Data =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isDocId = (id: string): boolean =>
  id.length > 0 &&
  id.length <= 256 &&
  !id.includes('/') &&
  id !== '.' &&
  id !== '..' &&
  !/^__.*__$/.test(id);

/** Stamps `{ via: 'plc', plcId }` on each unstamped seat the deleted header's PLC granted; returns how many. */
export async function stampSeatsForDeletedHeader(
  db: admin.firestore.Firestore,
  plcId: string,
  kind: PlcHeaderGroupKind,
  deleted: LinkSnap
): Promise<number> {
  const groupId: unknown = deleted.data()?.syncGroupId;
  if (typeof groupId !== 'string' || !isDocId(groupId)) return 0;
  const plc = await db.collection('plcs').doc(plcId).get();
  // A dissolved PLC's cascade deletes its headers after the root; nothing to keep.
  if (!plc.exists) return 0;
  const headers: LinkSnap[] = [deleted];
  for (const coll of PLC_HEADER_COLLECTIONS[kind]) {
    const snap = await db
      .collection('plcs')
      .doc(plcId)
      .collection(coll)
      .where('syncGroupId', '==', groupId)
      .get();
    headers.push(...snap.docs);
  }
  const plcData: Data | undefined = plc.data();
  const members: unknown = plcData?.members;
  const memberUids: unknown = plcData?.memberUids;
  // Current or former members only; a seat from another PLC must keep its own provenance.
  const everMember = new Set([
    ...(isRecord(members) ? Object.keys(members) : []),
    ...(Array.isArray(memberUids)
      ? memberUids.filter((u): u is string => typeof u === 'string')
      : []),
  ]);
  const groupRef = db.collection(GROUP_COLLECTION[kind]).doc(groupId);
  return db.runTransaction(async (tx) => {
    const group = await tx.get(groupRef);
    const participants: unknown = group.data()?.participants;
    if (!isRecord(participants)) return 0;
    const next: Data = { ...participants };
    let stamped = 0;
    for (const [uid, seat] of Object.entries(participants)) {
      if (!isRecord(seat) || seat.via !== undefined || !everMember.has(uid))
        continue;
      if (seatSource(plcId, plc, headers, group, uid, seat) !== 'this-plc')
        continue;
      next[uid] = { ...seat, via: 'plc', plcId };
      stamped++;
    }
    if (stamped > 0) tx.update(groupRef, { participants: next });
    return stamped;
  });
}

const headerDeleteTrigger = (coll: string, kind: PlcHeaderGroupKind) =>
  onDocumentDeleted(
    {
      document: `plcs/{plcId}/${coll}/{headerId}`,
      memory: '256MiB',
      maxInstances: 5,
      retry: true,
    },
    async (event) => {
      const snap = event.data;
      if (!snap) return;
      const { plcId } = event.params;
      const stamped = await stampSeatsForDeletedHeader(
        admin.firestore(),
        plcId,
        kind,
        snap
      );
      if (stamped > 0)
        logger.info('Stamped PLC seats before their header went away', {
          plcId,
          coll,
          stamped,
        });
    }
  );

export const stampPlcSeatsOnQuizHeaderDelete = headerDeleteTrigger(
  'quizzes',
  'quiz'
);
export const stampPlcSeatsOnAssignmentHeaderDelete = headerDeleteTrigger(
  'assignments',
  'quiz'
);
export const stampPlcSeatsOnVideoHeaderDelete = headerDeleteTrigger(
  'video_activities',
  'video-activity'
);
