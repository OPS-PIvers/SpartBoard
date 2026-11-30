// onCall wrappers for the support staff teacher route; the logic is in teacherRoute.ts.
import { onCall, type CallableRequest } from 'firebase-functions/v2/https';
import * as admin from '../firebaseAdmin';
import '../functionsInit';
import { ALLOWED_ORIGINS } from '../classlinkShared';
import {
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
} from '../secrets';
import { loadTaughtClassEnrollment } from '../studentIdentity';
import { assertViewAsAllowed } from '../viewAsGuard';
import {
  handleAddSupportStaff,
  handleListSupportStaff,
  handleListSupportStaffLog,
  handleRemoveSupportStaff,
  type SupportStaffCaller,
  type SupportStaffDeps,
} from './teacherRoute';

const liveDeps: SupportStaffDeps = {
  now: () => Date.now(),
  taughtClassEnrollment: (email, classId) =>
    loadTaughtClassEnrollment(email, classId, {
      classlinkClientId: CLASSLINK_CLIENT_ID.value(),
      classlinkClientSecret: CLASSLINK_CLIENT_SECRET.value(),
      tenantUrl: CLASSLINK_TENANT_URL.value(),
    }),
  mockClassesOpen: () => process.env.GCLOUD_PROJECT === 'spartboard-dev',
};

function callerOf(request: CallableRequest): SupportStaffCaller | null {
  const auth = request.auth;
  if (!auth) return null;
  return {
    uid: auth.uid,
    email: auth.token.email ?? null,
    emailVerified: auth.token.email_verified === true,
    anonymous: auth.token.firebase?.sign_in_provider === 'anonymous',
    studentRole: auth.token.studentRole === true,
    claims: auth.token,
  };
}

const OPTIONS = {
  memory: '256MiB' as const,
  // The ClassLink class check can take several sequential requests.
  timeoutSeconds: 120,
  secrets: [CLASSLINK_CLIENT_ID, CLASSLINK_CLIENT_SECRET, CLASSLINK_TENANT_URL],
  cors: ALLOWED_ORIGINS,
  invoker: 'public' as const,
};

// Adding staff shares students' work with another person, so View as needs it unlocked (outward).
export const addSupportStaffV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request, { outward: true });
  return handleAddSupportStaff(
    admin.firestore(),
    callerOf(request),
    request.data,
    liveDeps
  );
});

export const removeSupportStaffV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request);
  return handleRemoveSupportStaff(
    admin.firestore(),
    callerOf(request),
    request.data,
    liveDeps
  );
});

export const listSupportStaffV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request, { read: true });
  return handleListSupportStaff(
    admin.firestore(),
    callerOf(request),
    request.data,
    liveDeps
  );
});

export const listSupportStaffLogV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request, { read: true });
  return handleListSupportStaffLog(
    admin.firestore(),
    callerOf(request),
    request.data,
    liveDeps
  );
});
