import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import type { SyncedVideoActivityParticipant } from './syncedVideoActivityGroups';
import { assertViewAsAllowed } from './viewAsGuard';
import {
  PLC_DETACHED_SUBCOLLECTION,
  assertGroupLinkedOrDetached,
  assertPlcContentEditor,
  assertPlcMember,
  isDetachMarkerFor,
  plcJoinSeat,
} from './plcSyncJoinGuards';

if (!admin.apps.length) {
  admin.initializeApp();
}

export interface JoinPlcVideoActivitySyncGroupRequest {
  plcId?: unknown;
  plcVideoActivityId?: unknown;
}

export interface JoinPlcVideoActivitySyncGroupResponse {
  groupId: string;
  version: number;
  alreadyJoined: boolean;
}

export async function handleJoinPlcVideoActivitySyncGroup(
  db: admin.firestore.Firestore,
  uid: string,
  plcId: string,
  plcVideoActivityId: string
): Promise<JoinPlcVideoActivitySyncGroupResponse> {
  const plcRef = db.collection('plcs').doc(plcId);
  const entryRef = plcRef
    .collection('video_activities')
    .doc(plcVideoActivityId);

  return db.runTransaction(async (tx) => {
    const [plcSnap, entrySnap] = await Promise.all([
      tx.get(plcRef),
      tx.get(entryRef),
    ]);
    if (!plcSnap.exists) {
      throw new HttpsError('not-found', 'PLC not found.');
    }
    assertPlcMember(plcSnap.data(), uid);

    if (!entrySnap.exists) {
      throw new HttpsError('not-found', 'PLC video activity not found.');
    }
    const entryData = entrySnap.data() as
      { syncGroupId?: unknown; sharedBy?: unknown } | undefined;
    const groupId = entryData?.syncGroupId;
    if (typeof groupId !== 'string' || groupId.length === 0) {
      throw new HttpsError(
        'failed-precondition',
        'PLC video activity is not linked to a synced group.'
      );
    }

    const groupRef = db.collection('synced_video_activities').doc(groupId);
    const groupSnap = await tx.get(groupRef);
    if (!groupSnap.exists) {
      throw new HttpsError('not-found', 'Synced group not found.');
    }
    const groupData = groupSnap.data() as
      | {
          version?: number;
          participants?: Record<string, SyncedVideoActivityParticipant>;
        }
      | undefined;
    const participants = { ...(groupData?.participants ?? {}) };
    const alreadyJoined = Object.prototype.hasOwnProperty.call(
      participants,
      uid
    );
    if (!alreadyJoined) {
      assertPlcContentEditor(plcSnap.data(), uid);
      const markerRef = groupRef
        .collection(PLC_DETACHED_SUBCOLLECTION)
        .doc(uid);
      const markerSnap = await tx.get(markerRef);
      if (isDetachMarkerFor(markerSnap.data(), plcId, plcVideoActivityId)) {
        tx.delete(markerRef);
      } else {
        await assertGroupLinkedOrDetached(
          tx,
          groupRef,
          plcId,
          'video_activities',
          plcVideoActivityId,
          plcSnap,
          entrySnap,
          groupSnap
        );
      }
      const now = Date.now();
      participants[uid] = plcJoinSeat(now, plcId);
      tx.update(groupRef, {
        participants,
        updatedAt: now,
      });
    }
    return {
      groupId,
      version: groupData?.version ?? 1,
      alreadyJoined,
    };
  });
}

export const joinPlcVideoActivitySyncGroup =
  onCall<JoinPlcVideoActivitySyncGroupRequest>(
    { region: 'us-central1' },
    async (request) => {
      await assertViewAsAllowed(request, { outward: true });
      const uid = request.auth?.uid;
      if (!uid) {
        throw new HttpsError(
          'unauthenticated',
          'Sign in to join a PLC video activity sync group.'
        );
      }
      const { plcId, plcVideoActivityId } = request.data ?? {};
      if (typeof plcId !== 'string' || plcId.length === 0) {
        throw new HttpsError('invalid-argument', 'plcId is required.');
      }
      if (
        typeof plcVideoActivityId !== 'string' ||
        plcVideoActivityId.length === 0
      ) {
        throw new HttpsError(
          'invalid-argument',
          'plcVideoActivityId is required.'
        );
      }
      return handleJoinPlcVideoActivitySyncGroup(
        admin.firestore(),
        uid,
        plcId,
        plcVideoActivityId
      );
    }
  );
