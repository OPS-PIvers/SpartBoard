import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import type * as admin from './firebaseAdmin';
import { isVerifiedSiteSuperAdmin } from './authz';
import { isRecord } from './utils/guards';
import { isShortId } from './utils/ids';

const MAX_ATTEMPT = 1000;

export interface DeleteAttemptCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  anonymous: boolean;
  studentRole: boolean;
}

export interface DeleteAttemptInput {
  sessionId: string;
  responseKey: string;
  attempt: number;
}

export interface DeleteAttemptResult {
  current: number;
}

export function deleteAttemptCaller(
  auth: CallableRequest['auth']
): DeleteAttemptCaller | null {
  return auth
    ? {
        uid: auth.uid,
        email: typeof auth.token.email === 'string' ? auth.token.email : '',
        emailVerified: auth.token.email_verified === true,
        anonymous: auth.token.firebase?.sign_in_provider === 'anonymous',
        studentRole: auth.token.studentRole === true,
      }
    : null;
}

export function assertAttemptStaff(
  caller: DeleteAttemptCaller | null
): asserts caller is DeleteAttemptCaller {
  if (!caller) throw new HttpsError('unauthenticated', 'Sign in required.');
  if (caller.anonymous || caller.studentRole)
    throw new HttpsError('permission-denied', 'Teachers only.');
}

export function parseDeleteAttemptInput(raw: unknown): DeleteAttemptInput {
  const { sessionId, responseKey, attempt } = isRecord(raw) ? raw : {};
  if (
    !isShortId(sessionId) ||
    !isShortId(responseKey) ||
    typeof attempt !== 'number' ||
    !Number.isInteger(attempt) ||
    attempt < 1 ||
    attempt > MAX_ATTEMPT
  )
    throw new HttpsError(
      'invalid-argument',
      'sessionId, responseKey and attempt are required.'
    );
  return { sessionId, responseKey, attempt };
}

export async function assertAttemptOwner(
  db: admin.firestore.Firestore,
  caller: DeleteAttemptCaller,
  teacherUid: unknown,
  what: string
): Promise<boolean> {
  const owner = teacherUid === caller.uid;
  if (
    !owner &&
    !(await isVerifiedSiteSuperAdmin(db, {
      email: caller.email,
      email_verified: caller.emailVerified,
    }))
  )
    throw new HttpsError(
      'permission-denied',
      `Only the teacher who owns this ${what} can delete an attempt.`
    );
  return owner;
}
