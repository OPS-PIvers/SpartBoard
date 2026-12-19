import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import { isAiTeacherCaller } from './aiCallerGate';
import { assertViewAsAllowed } from './viewAsGuard';
import {
  assertShareAuthorInGroup,
  shareJoinSeat,
  type SyncSeat,
} from './plcSyncJoinGuards';
import {
  findLeaverPlcHeaders,
  writeLeaverHeaderMarkers,
} from './plcHeaderDetachMarkers';

if (!admin.apps.length) {
  admin.initializeApp();
}

const SHARED_COLLECTION = 'shared_video_activity_assignments';
const SYNCED_COLLECTION = 'synced_video_activities';

export type SyncedVideoActivityParticipant = SyncSeat;

export interface JoinSyncedVideoActivityGroupRequest {
  shareId?: unknown;
}

export interface JoinSyncedVideoActivityGroupResponse {
  groupId: string;
  version: number;
  alreadyJoined: boolean;
}

export interface LeaveSyncedVideoActivityGroupRequest {
  groupId?: unknown;
}

export interface LeaveSyncedVideoActivityGroupResponse {
  remainingParticipants: number;
}

export async function handleJoinSyncedVideoActivityGroup(
  db: admin.firestore.Firestore,
  uid: string,
  shareId: string
): Promise<JoinSyncedVideoActivityGroupResponse> {
  const shareRef = db.collection(SHARED_COLLECTION).doc(shareId);
  const shareSnap = await shareRef.get();
  if (!shareSnap.exists) {
    throw new HttpsError('not-found', 'Shared video activity not found.');
  }
  const shareData = shareSnap.data() as
    { syncGroupId?: unknown; originalAuthor?: unknown } | undefined;
  const groupId = shareData?.syncGroupId;
  if (!groupId || typeof groupId !== 'string') {
    throw new HttpsError(
      'failed-precondition',
      'This share is not enabled for sync.'
    );
  }

  const groupRef = db.collection(SYNCED_COLLECTION).doc(groupId);

  return db.runTransaction(async (tx) => {
    const groupSnap = await tx.get(groupRef);
    if (!groupSnap.exists) {
      throw new HttpsError(
        'not-found',
        'Synced video activity group not found.'
      );
    }
    const groupData = groupSnap.data() as
      | {
          version: number;
          participants?: Record<string, SyncedVideoActivityParticipant>;
        }
      | undefined;
    const participants = { ...(groupData?.participants ?? {}) };
    const alreadyJoined = Object.prototype.hasOwnProperty.call(
      participants,
      uid
    );
    if (!alreadyJoined) {
      assertShareAuthorInGroup(shareData, groupSnap.data());
      const now = Date.now();
      participants[uid] = shareJoinSeat(now);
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

export async function handleLeaveSyncedVideoActivityGroup(
  db: admin.firestore.Firestore,
  uid: string,
  groupId: string
): Promise<LeaveSyncedVideoActivityGroupResponse> {
  const groupRef = db.collection(SYNCED_COLLECTION).doc(groupId);
  const headers = await findLeaverPlcHeaders(
    db,
    'video-activity',
    uid,
    groupId
  );
  return db.runTransaction(async (tx) => {
    const groupSnap = await tx.get(groupRef);
    if (!groupSnap.exists) {
      throw new HttpsError(
        'not-found',
        'Synced video activity group not found.'
      );
    }
    const groupData = groupSnap.data() as
      | { participants?: Record<string, SyncedVideoActivityParticipant> }
      | undefined;
    const participants = { ...(groupData?.participants ?? {}) };
    if (Object.prototype.hasOwnProperty.call(participants, uid)) {
      const now = Date.now();
      delete participants[uid];
      tx.update(groupRef, {
        participants,
        updatedAt: now,
      });
      writeLeaverHeaderMarkers(tx, groupRef, uid, headers, now);
    }
    return { remainingParticipants: Object.keys(participants).length };
  });
}

export const joinSyncedVideoActivityGroup =
  onCall<JoinSyncedVideoActivityGroupRequest>(
    { region: 'us-central1' },
    async (request) => {
      await assertViewAsAllowed(request, { outward: true });
      const uid = request.auth?.uid;
      if (!uid) {
        throw new HttpsError(
          'unauthenticated',
          'Sign in to join a synced video activity.'
        );
      }
      if (
        !(await isAiTeacherCaller(admin.firestore(), request.auth?.token ?? {}))
      ) {
        throw new HttpsError(
          'permission-denied',
          'Only teacher accounts can join a synced video activity.'
        );
      }
      const shareId = request.data?.shareId;
      if (typeof shareId !== 'string' || shareId.length === 0) {
        throw new HttpsError('invalid-argument', 'shareId is required.');
      }
      return handleJoinSyncedVideoActivityGroup(
        admin.firestore(),
        uid,
        shareId
      );
    }
  );

export const leaveSyncedVideoActivityGroup =
  onCall<LeaveSyncedVideoActivityGroupRequest>(
    { region: 'us-central1' },
    async (request) => {
      await assertViewAsAllowed(request);
      const uid = request.auth?.uid;
      if (!uid) {
        throw new HttpsError(
          'unauthenticated',
          'Sign in to leave a synced video activity.'
        );
      }
      const groupId = request.data?.groupId;
      if (typeof groupId !== 'string' || groupId.length === 0) {
        throw new HttpsError('invalid-argument', 'groupId is required.');
      }
      return handleLeaveSyncedVideoActivityGroup(
        admin.firestore(),
        uid,
        groupId
      );
    }
  );
