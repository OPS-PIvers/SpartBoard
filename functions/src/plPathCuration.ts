import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { isLiveCaller } from './authz';
import { isDistrictStaffToken } from './districtStaff';
import { assertViewAsAllowed } from './viewAsGuard';
import { curatePath } from './plPaths';

export const plCuratePathV1 = onCall(
  { memory: '256MiB', cors: ALLOWED_ORIGINS, invoker: 'public' },
  async (request) => {
    await assertViewAsAllowed(request);
    const auth = request.auth;
    if (!auth) throw new HttpsError('unauthenticated', 'Sign in required.');
    const email = (auth.token.email ?? '').toLowerCase();
    const db = admin.firestore();
    if (
      !email ||
      auth.token.email_verified !== true ||
      !(await isDistrictStaffToken(db, auth.token)) ||
      !(await isLiveCaller(db, auth.token))
    ) {
      throw new HttpsError('permission-denied', 'Staff account required.');
    }
    const raw: unknown = (request.data as { pathId?: unknown } | null)?.pathId;
    const pathId = typeof raw === 'string' ? raw : '';
    if (!pathId || pathId.length > 200 || pathId.includes('/')) {
      throw new HttpsError('invalid-argument', 'Path required.');
    }
    const rawIds: unknown = (request.data as { moduleIds?: unknown } | null)
      ?.moduleIds;
    const moduleIds = Array.isArray(rawIds)
      ? rawIds
          .filter((m): m is string => typeof m === 'string' && m.length <= 200)
          .slice(0, 100)
      : [];
    return { curated: await curatePath(db, email, pathId, moduleIds) };
  }
);
