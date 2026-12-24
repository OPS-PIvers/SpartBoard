import { HttpsError, onCall } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { safeErr } from './safeLog';
import {
  SUB_SHARE_CLEANUPS,
  clearHostMarkerIfDone,
  setHostCleanupMarker,
} from './expireSubShares';

const MAX_LISTED = 100;
const RECORD_ID = /^(shared_boards|shared_collections)-[A-Za-z0-9_-]{1,128}$/;

export interface HostCleanupRecord {
  id: string;
  shareId: string;
  driveGrants: Array<{ fileId: string; permissionId: string }>;
  namesFileId?: string;
}

export type SubShareCleanupsRequest =
  { op: 'list' } | { op: 'clear'; id: string };

export interface SubShareCleanupsCaller {
  uid: string;
  anonymous: boolean;
  studentRole: boolean;
}

function readRequest(data: unknown): SubShareCleanupsRequest {
  const body = (data ?? {}) as { op?: unknown; id?: unknown };
  if (body.op === 'list') return { op: 'list' };
  if (
    body.op === 'clear' &&
    typeof body.id === 'string' &&
    RECORD_ID.test(body.id)
  ) {
    return { op: 'clear', id: body.id };
  }
  throw new HttpsError('invalid-argument', 'Unknown request.');
}

function toHostRecord(
  id: string,
  data: FirebaseFirestore.DocumentData
): HostCleanupRecord {
  const grants = Array.isArray(data.driveGrants) ? data.driveGrants : [];
  return {
    id,
    shareId: typeof data.shareId === 'string' ? data.shareId : '',
    driveGrants: grants.flatMap((g: unknown) => {
      const grant = g as { fileId?: unknown; permissionId?: unknown };
      return typeof grant?.fileId === 'string' &&
        typeof grant.permissionId === 'string'
        ? [{ fileId: grant.fileId, permissionId: grant.permissionId }]
        : [];
    }),
    ...(typeof data.namesFileId === 'string'
      ? { namesFileId: data.namesFileId }
      : {}),
  };
}

export async function handleSubShareCleanups(
  db: FirebaseFirestore.Firestore,
  caller: SubShareCleanupsCaller | null,
  request: SubShareCleanupsRequest
): Promise<{ records: HostCleanupRecord[] } | { cleared: boolean }> {
  if (!caller || caller.anonymous || caller.studentRole) {
    throw new HttpsError('permission-denied', 'Sign in as a teacher.');
  }
  const records = db.collection(SUB_SHARE_CLEANUPS);
  if (request.op === 'list') {
    const snap = await records
      .where('hostUid', '==', caller.uid)
      .limit(MAX_LISTED)
      .get();
    if (snap.empty) await setHostCleanupMarker(db, caller.uid, false);
    return { records: snap.docs.map((d) => toHostRecord(d.id, d.data())) };
  }
  const ref = records.doc(request.id);
  const cleared = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return false;
    if (snap.get('hostUid') !== caller.uid) {
      throw new HttpsError('permission-denied', 'Not your record.');
    }
    tx.delete(ref);
    return true;
  });
  if (cleared) {
    await clearHostMarkerIfDone(db, caller.uid).catch((err: unknown) => {
      console.warn(
        '[subShareCleanupsV1] cleanup marker check failed:',
        safeErr(err)
      );
    });
  }
  return { cleared };
}

export const subShareCleanupsV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 30,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
  },
  async (request) => {
    const parsed = readRequest(request.data);
    if (parsed.op === 'list') {
      await assertViewAsAllowed(request, { read: true });
    } else {
      await assertViewAsAllowed(request);
    }
    const token = request.auth?.token;
    return handleSubShareCleanups(
      admin.firestore(),
      request.auth
        ? {
            uid: request.auth.uid,
            anonymous: token?.firebase?.sign_in_provider === 'anonymous',
            studentRole: token?.studentRole === true,
          }
        : null,
      parsed
    );
  }
);
