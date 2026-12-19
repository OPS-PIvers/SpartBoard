import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import type { SyncedParticipant } from './syncedQuizGroups';
import { assertViewAsAllowed } from './viewAsGuard';
import { assertNotDistrictGroup } from './districtLibraryGuard';
import {
  assertGroupLinkedOrDetached,
  assertPlcContentEditor,
  assertPlcMember,
  plcJoinSeat,
} from './plcSyncJoinGuards';

if (!admin.apps.length) {
  admin.initializeApp();
}

export interface JoinPlcAssignmentSyncGroupRequest {
  plcId?: unknown;
  plcAssignmentId?: unknown;
}

export interface JoinPlcAssignmentSyncGroupResponse {
  groupId: string;
  version: number;
  alreadyJoined: boolean;
}

export async function handleJoinPlcAssignmentSyncGroup(
  db: admin.firestore.Firestore,
  uid: string,
  plcId: string,
  plcAssignmentId: string
): Promise<JoinPlcAssignmentSyncGroupResponse> {
  const plcRef = db.collection('plcs').doc(plcId);
  const templateRef = plcRef.collection('assignments').doc(plcAssignmentId);

  return db.runTransaction(async (tx) => {
    const [plcSnap, templateSnap] = await Promise.all([
      tx.get(plcRef),
      tx.get(templateRef),
    ]);
    if (!plcSnap.exists) {
      throw new HttpsError('not-found', 'PLC not found.');
    }
    assertPlcMember(plcSnap.data(), uid);

    if (!templateSnap.exists) {
      throw new HttpsError('not-found', 'PLC assignment template not found.');
    }
    const templateData = templateSnap.data() as
      { syncGroupId?: unknown; sharedBy?: unknown } | undefined;
    const groupId = templateData?.syncGroupId;
    if (typeof groupId !== 'string' || groupId.length === 0) {
      throw new HttpsError(
        'failed-precondition',
        'PLC assignment template is not linked to a synced group.'
      );
    }

    const groupRef = db.collection('synced_quizzes').doc(groupId);
    const groupSnap = await tx.get(groupRef);
    if (!groupSnap.exists) {
      throw new HttpsError('not-found', 'Synced group not found.');
    }
    const groupData = groupSnap.data() as
      | {
          version?: number;
          participants?: Record<string, SyncedParticipant>;
        }
      | undefined;
    const participants = { ...(groupData?.participants ?? {}) };
    const alreadyJoined = Object.prototype.hasOwnProperty.call(
      participants,
      uid
    );
    if (!alreadyJoined) {
      assertPlcContentEditor(plcSnap.data(), uid);
      await assertGroupLinkedOrDetached(
        tx,
        groupRef,
        plcId,
        'assignments',
        plcAssignmentId,
        plcSnap,
        templateSnap,
        groupSnap
      );
      assertNotDistrictGroup(groupSnap.data());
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

export const joinPlcAssignmentSyncGroup =
  onCall<JoinPlcAssignmentSyncGroupRequest>(
    { region: 'us-central1' },
    async (request) => {
      await assertViewAsAllowed(request, { outward: true });
      const uid = request.auth?.uid;
      if (!uid) {
        throw new HttpsError(
          'unauthenticated',
          'Sign in to join a PLC assignment sync group.'
        );
      }
      const { plcId, plcAssignmentId } = request.data ?? {};
      if (typeof plcId !== 'string' || plcId.length === 0) {
        throw new HttpsError('invalid-argument', 'plcId is required.');
      }
      if (typeof plcAssignmentId !== 'string' || plcAssignmentId.length === 0) {
        throw new HttpsError(
          'invalid-argument',
          'plcAssignmentId is required.'
        );
      }
      return handleJoinPlcAssignmentSyncGroup(
        admin.firestore(),
        uid,
        plcId,
        plcAssignmentId
      );
    }
  );
