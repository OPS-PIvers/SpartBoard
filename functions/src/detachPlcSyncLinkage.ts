import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { assertViewAsAllowed } from './viewAsGuard';
import { PLC_DETACHED_SUBCOLLECTION } from './plcSyncJoinGuards';
import {
  findLeaverPlcHeaders,
  writeLeaverHeaderMarkers,
} from './plcHeaderDetachMarkers';

export type PlcSyncLinkageKind = 'quiz' | 'video-activity';

const KIND_CONFIG: Record<
  PlcSyncLinkageKind,
  { headerCollection: string; groupCollection: string }
> = {
  quiz: {
    headerCollection: 'quizzes',
    groupCollection: 'synced_quizzes',
  },
  'video-activity': {
    headerCollection: 'video_activities',
    groupCollection: 'synced_video_activities',
  },
};

export interface DetachPlcSyncLinkageRequest {
  plcId?: unknown;
  kind?: unknown;
  plcContentId?: unknown;
}

export interface DetachPlcSyncLinkageResponse {
  groupId: string;
  remainingParticipants: number;
  alreadyDetached: boolean;
}

export async function handleDetachPlcSyncLinkage(
  db: admin.firestore.Firestore,
  uid: string,
  plcId: string,
  kind: PlcSyncLinkageKind,
  plcContentId: string
): Promise<DetachPlcSyncLinkageResponse> {
  const { headerCollection, groupCollection } = KIND_CONFIG[kind];
  const plcRef = db.collection('plcs').doc(plcId);
  const headerRef = plcRef.collection(headerCollection).doc(plcContentId);

  const preGroupId: unknown = (await headerRef.get()).data()?.syncGroupId;
  const headers =
    typeof preGroupId === 'string' && preGroupId.length > 0
      ? await findLeaverPlcHeaders(db, kind, uid, preGroupId)
      : [];

  return db.runTransaction(async (tx) => {
    const [plcSnap, headerSnap] = await Promise.all([
      tx.get(plcRef),
      tx.get(headerRef),
    ]);
    if (!plcSnap.exists) {
      throw new HttpsError('not-found', 'PLC not found.');
    }
    const plcData = plcSnap.data() as
      { members?: Record<string, unknown>; memberUids?: unknown } | undefined;
    const memberUids = Array.isArray(plcData?.memberUids)
      ? (plcData?.memberUids as unknown[]).filter(
          (u): u is string => typeof u === 'string'
        )
      : [];
    if (!memberUids.includes(uid)) {
      throw new HttpsError(
        'permission-denied',
        'You are not a member of this PLC.'
      );
    }

    if (!headerSnap.exists) {
      throw new HttpsError('not-found', 'PLC content entry not found.');
    }
    const headerData = headerSnap.data() as
      { syncGroupId?: unknown } | undefined;
    const groupId = headerData?.syncGroupId;
    if (typeof groupId !== 'string' || groupId.length === 0) {
      throw new HttpsError(
        'failed-precondition',
        'PLC content entry is not linked to a synced group.'
      );
    }

    const groupRef = db.collection(groupCollection).doc(groupId);
    const groupSnap = await tx.get(groupRef);
    if (!groupSnap.exists) {
      throw new HttpsError('not-found', 'Synced group not found.');
    }
    const groupData = groupSnap.data() as
      { participants?: Record<string, unknown> } | undefined;
    const participants = { ...(groupData?.participants ?? {}) };
    const wasParticipant = Object.prototype.hasOwnProperty.call(
      participants,
      uid
    );
    if (wasParticipant) {
      delete participants[uid];
      writeLeaverHeaderMarkers(
        tx,
        groupRef,
        uid,
        groupId === preGroupId ? headers : [],
        Date.now()
      );
      tx.update(groupRef, {
        participants,
        updatedAt: Date.now(),
      });
      tx.set(groupRef.collection(PLC_DETACHED_SUBCOLLECTION).doc(uid), {
        plcId,
        plcContentId,
        detachedAt: Date.now(),
      });
    }
    return {
      groupId,
      remainingParticipants: Object.keys(participants).length,
      alreadyDetached: !wasParticipant,
    };
  });
}

export const detachPlcSyncLinkage = onCall<DetachPlcSyncLinkageRequest>(
  {
    memory: '256MiB',
    maxInstances: 5,
  },
  async (request) => {
    await assertViewAsAllowed(request);
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError(
        'unauthenticated',
        'Sign in to detach a PLC sync linkage.'
      );
    }
    const { plcId, kind, plcContentId } = request.data ?? {};
    if (typeof plcId !== 'string' || plcId.length === 0) {
      throw new HttpsError('invalid-argument', 'plcId is required.');
    }
    if (kind !== 'quiz' && kind !== 'video-activity') {
      throw new HttpsError(
        'invalid-argument',
        "kind must be 'quiz' or 'video-activity'."
      );
    }
    if (typeof plcContentId !== 'string' || plcContentId.length === 0) {
      throw new HttpsError('invalid-argument', 'plcContentId is required.');
    }
    return handleDetachPlcSyncLinkage(
      admin.firestore(),
      uid,
      plcId,
      kind,
      plcContentId
    );
  }
);
