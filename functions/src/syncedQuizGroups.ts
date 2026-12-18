import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import { isAiTeacherCaller } from './aiCallerGate';
import { assertViewAsAllowed } from './viewAsGuard';
import { assertNotDistrictGroup } from './districtLibraryGuard';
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

export type SyncedParticipant = SyncSeat;

export interface JoinSyncedQuizGroupRequest {
  shareId?: unknown;
}

export interface JoinSyncedQuizGroupResponse {
  groupId: string;
  version: number;
  alreadyJoined: boolean;
}

export interface LeaveSyncedQuizGroupRequest {
  groupId?: unknown;
}

export interface LeaveSyncedQuizGroupResponse {
  remainingParticipants: number;
}

export async function handleJoinSyncedQuizGroup(
  db: admin.firestore.Firestore,
  uid: string,
  shareId: string
): Promise<JoinSyncedQuizGroupResponse> {
  const shareRef = db.collection('shared_assignments').doc(shareId);
  const shareSnap = await shareRef.get();
  if (!shareSnap.exists) {
    throw new HttpsError('not-found', 'Shared assignment not found.');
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

  const groupRef = db.collection('synced_quizzes').doc(groupId);

  return db.runTransaction(async (tx) => {
    const groupSnap = await tx.get(groupRef);
    if (!groupSnap.exists) {
      throw new HttpsError('not-found', 'Synced group not found.');
    }
    const groupData = groupSnap.data() as
      | {
          version: number;
          participants?: Record<string, SyncedParticipant>;
        }
      | undefined;
    const participants = { ...(groupData?.participants ?? {}) };
    const alreadyJoined = Object.prototype.hasOwnProperty.call(
      participants,
      uid
    );
    if (!alreadyJoined) {
      assertShareAuthorInGroup(shareData, groupSnap.data());
      assertNotDistrictGroup(groupSnap.data());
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

export async function handleLeaveSyncedQuizGroup(
  db: admin.firestore.Firestore,
  uid: string,
  groupId: string
): Promise<LeaveSyncedQuizGroupResponse> {
  const groupRef = db.collection('synced_quizzes').doc(groupId);
  const headers = await findLeaverPlcHeaders(db, 'quiz', uid, groupId);
  return db.runTransaction(async (tx) => {
    const groupSnap = await tx.get(groupRef);
    if (!groupSnap.exists) {
      throw new HttpsError('not-found', 'Synced group not found.');
    }
    const groupData = groupSnap.data() as
      { participants?: Record<string, SyncedParticipant> } | undefined;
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

export const joinSyncedQuizGroup = onCall<JoinSyncedQuizGroupRequest>(
  { region: 'us-central1' },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError('unauthenticated', 'Sign in to join a synced quiz.');
    }
    if (
      !(await isAiTeacherCaller(admin.firestore(), request.auth?.token ?? {}))
    ) {
      throw new HttpsError(
        'permission-denied',
        'Only teacher accounts can join a synced quiz.'
      );
    }
    const shareId = request.data?.shareId;
    if (typeof shareId !== 'string' || shareId.length === 0) {
      throw new HttpsError('invalid-argument', 'shareId is required.');
    }
    return handleJoinSyncedQuizGroup(admin.firestore(), uid, shareId);
  }
);

export const leaveSyncedQuizGroup = onCall<LeaveSyncedQuizGroupRequest>(
  { region: 'us-central1' },
  async (request) => {
    await assertViewAsAllowed(request);
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError(
        'unauthenticated',
        'Sign in to leave a synced quiz.'
      );
    }
    const groupId = request.data?.groupId;
    if (typeof groupId !== 'string' || groupId.length === 0) {
      throw new HttpsError('invalid-argument', 'groupId is required.');
    }
    return handleLeaveSyncedQuizGroup(admin.firestore(), uid, groupId);
  }
);
