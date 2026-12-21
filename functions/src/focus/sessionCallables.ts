import {
  HttpsError,
  onCall,
  onRequest,
  type CallableRequest,
} from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as admin from '../firebaseAdmin';
import '../functionsInit';
import { ALLOWED_ORIGINS } from '../classlinkShared';
import {
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
  STUDENT_PSEUDONYM_HMAC_SECRET,
} from '../secrets';
import { loadTaughtClassEnrollment } from '../studentIdentity';
import { assertViewAsAllowed } from '../viewAsGuard';
import { liveFocusPushDeps, wakeFocusStudents } from './push';
import { ExtensionCallError, bearerToken } from '../extensionAuth';
import { handleFocusPanel } from './panel';
import { panelCaller } from './panelCaller';
import {
  handleFocusAddSite,
  handleFocusEnd,
  handleFocusExtend,
  handleFocusOpen,
  handleFocusRelease,
  handleFocusStart,
  sweepFocusSessions,
  type FocusCaller,
  type FocusDeps,
} from './sessions';
import { safeErr } from '../safeLog';
import { staffNameForUid } from '../staffName';

const liveDeps: FocusDeps = {
  now: () => Date.now(),
  hmacSecret: () => STUDENT_PSEUDONYM_HMAC_SECRET.value(),
  taughtClassEnrollment: (email, classId) =>
    loadTaughtClassEnrollment(email, classId, {
      classlinkClientId: CLASSLINK_CLIENT_ID.value(),
      classlinkClientSecret: CLASSLINK_CLIENT_SECRET.value(),
      tenantUrl: CLASSLINK_TENANT_URL.value(),
    }),
  mockClassesOpen: () => process.env.GCLOUD_PROJECT === 'spartboard-dev',
  staffName: (uid) => staffNameForUid(admin.firestore(), admin.auth(), uid),
  wake: (uids) => wakeFocusStudents(admin.firestore(), uids, liveFocusPushDeps),
};

function callerOf(request: CallableRequest): FocusCaller | null {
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
  timeoutSeconds: 120,
  secrets: [
    CLASSLINK_CLIENT_ID,
    CLASSLINK_CLIENT_SECRET,
    CLASSLINK_TENANT_URL,
    STUDENT_PSEUDONYM_HMAC_SECRET,
  ],
  cors: ALLOWED_ORIGINS,
  invoker: 'public' as const,
};

export const focusStartV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request, { outward: true });
  return handleFocusStart(
    admin.firestore(),
    callerOf(request),
    request.data,
    liveDeps
  );
});

export const focusExtendV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request, { outward: true });
  return handleFocusExtend(
    admin.firestore(),
    callerOf(request),
    request.data,
    liveDeps
  );
});

export const focusReleaseV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request, { outward: true });
  return handleFocusRelease(
    admin.firestore(),
    callerOf(request),
    request.data,
    liveDeps
  );
});

export const focusAddSiteV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request, { outward: true });
  return handleFocusAddSite(
    admin.firestore(),
    callerOf(request),
    request.data,
    liveDeps
  );
});

export const focusOpenV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request, { read: true });
  return handleFocusOpen(
    admin.firestore(),
    callerOf(request),
    request.data,
    liveDeps
  );
});

export const focusEndV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request, { outward: true });
  return handleFocusEnd(
    admin.firestore(),
    callerOf(request),
    request.data,
    liveDeps
  );
});

export const focusPanelV1 = onRequest(
  {
    memory: OPTIONS.memory,
    timeoutSeconds: OPTIONS.timeoutSeconds,
    secrets: OPTIONS.secrets,
    invoker: 'public',
    maxInstances: 20,
  },
  async (req, res) => {
    try {
      if (req.method !== 'POST') throw new ExtensionCallError(405, 'Use POST.');
      const caller = await panelCaller(bearerToken(req.get('authorization')));
      res.json(
        await handleFocusPanel(admin.firestore(), caller, req.body, liveDeps)
      );
    } catch (error) {
      if (error instanceof ExtensionCallError) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      if (error instanceof HttpsError && error.httpErrorCode.status < 500) {
        res.status(error.httpErrorCode.status).json({ error: error.message });
        return;
      }
      console.error('[focusPanel] failed:', safeErr(error));
      res.status(500).json({ error: 'Something went wrong.' });
    }
  }
);

export const focusSweepSessions = onSchedule(
  { schedule: 'every 1 minutes', memory: '256MiB', timeoutSeconds: 120 },
  async () => {
    const { ended, failed } = await sweepFocusSessions(
      admin.firestore(),
      Date.now(),
      liveDeps.wake
    );
    if (ended || failed) console.log('[focusSweep]', { ended, failed });
  }
);
