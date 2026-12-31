import {
  onCall,
  HttpsError,
  type CallableRequest,
} from 'firebase-functions/v2/https';
import * as admin from '../firebaseAdmin';
import '../functionsInit';
import {
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
  STUDENT_PSEUDONYM_HMAC_SECRET,
} from '../secrets';
import {
  ALLOWED_ORIGINS,
  computeStudentUid,
  DEFAULT_CLASSLINK_ORG_ID,
} from '../classlinkShared';
import { assertViewAsAllowed } from '../viewAsGuard';
import { classLive } from './classLive';
import { frozenQuizQuestions } from './caseloadCallables';
import { liveRosterRow } from './rosterRow';
import {
  handlePaperCopy,
  handleRunAction,
  handleSavePaperCopyBatch,
  handleRunLive,
  type RunCaller,
  type RunDeps,
} from './run';
import {
  SUPPORT_STAFF_FEATURE_ID,
  type SupportRunAction,
} from '../shared/supportStaff';

const SECRETS = [
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
  STUDENT_PSEUDONYM_HMAC_SECRET,
];

const OPTIONS = {
  memory: '512MiB' as const,
  timeoutSeconds: 60,
  maxInstances: 20,
  cors: ALLOWED_ORIGINS,
  secrets: SECRETS,
  invoker: 'public' as const,
};

async function callerOf(
  db: admin.firestore.Firestore,
  request: CallableRequest
): Promise<RunCaller> {
  if (!request.auth)
    throw new HttpsError('unauthenticated', 'Sign in required.');
  const { isDistrictStaffToken } = await import('../districtStaff');
  if (!(await isDistrictStaffToken(db, request.auth.token)))
    throw new HttpsError('permission-denied', 'Staff account required.');
  const email = String(request.auth.token.email).trim().toLowerCase();
  const { staffNameForUid } = await import('../staffName');
  const name = await staffNameForUid(db, admin.auth(), request.auth.uid);
  return {
    uid: request.auth.uid,
    email,
    name: [...(name || email.split('@')[0])].slice(0, 80).join(''),
  };
}

function depsFor(
  db: admin.firestore.Firestore,
  caller: RunCaller,
  throwOnOutage: boolean
): RunDeps {
  const secret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
  if (!secret)
    throw new HttpsError('internal', 'Server configuration missing.');
  return {
    now: Date.now(),
    classLive: classLive(db, { throwOnOutage }),
    studentUid: (sid) =>
      computeStudentUid(sid, secret, DEFAULT_CLASSLINK_ORG_ID),
    featureOn: async (featureId) => {
      const { isGlobalFeatureGranted } = await import('../featureGrant');
      return isGlobalFeatureGranted(db, featureId, caller.email, caller.uid);
    },
    timeMultiplier: async (session, studentUid) => {
      const { readTimeMultiplier } = await import('../quizTurnIn');
      return readTimeMultiplier(db, session, studentUid);
    },
  };
}

async function act(request: CallableRequest, name: SupportRunAction) {
  const db = admin.firestore();
  const caller = await callerOf(db, request);
  return handleRunAction(
    db,
    caller,
    request.data,
    name,
    depsFor(db, caller, true)
  );
}

export const caseloadReopenV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request);
  return act(request, 'reopen');
});

export const caseloadUnlockAttemptV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request);
  return act(request, 'unlock');
});

export const caseloadEndAttemptV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request);
  return act(request, 'end');
});

export const caseloadAddTimeV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request);
  return act(request, 'add-time');
});

export const caseloadStartAttemptV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request);
  return act(request, 'start');
});

const HOLD_OPTIONS = {
  memory: '256MiB' as const,
  timeoutSeconds: 60,
  cors: ALLOWED_ORIGINS,
  invoker: 'public' as const,
};

function staffCaller(request: CallableRequest): { uid: string; email: string } {
  const token = request.auth?.token;
  if (!request.auth || !token?.email)
    throw new HttpsError('unauthenticated', 'Sign in required.');
  if (token.studentRole === true || token.email_verified !== true)
    throw new HttpsError('permission-denied', 'Staff account required.');
  return { uid: request.auth.uid, email: token.email.trim().toLowerCase() };
}

export const setCaseloadStartHoldV1 = onCall(
  { ...HOLD_OPTIONS, secrets: SECRETS },
  async (request) => {
    await assertViewAsAllowed(request);
    const db = admin.firestore();
    const caller = staffCaller(request);
    const { handleSetStartHold } = await import('./startHold');
    const deps = depsFor(db, { ...caller, name: '' }, true);
    return handleSetStartHold(db, caller, request.data, {
      now: deps.now,
      isLive: deps.classLive,
      studentUid: deps.studentUid,
      featureOn: deps.featureOn,
    });
  }
);

export const startHeldStudentV1 = onCall(HOLD_OPTIONS, async (request) => {
  await assertViewAsAllowed(request);
  const db = admin.firestore();
  const caller = staffCaller(request);
  const { handleTeacherStart } = await import('./startHold');
  const { isGlobalFeatureGranted } = await import('../featureGrant');
  return handleTeacherStart(db, caller, request.data, {
    now: Date.now(),
    featureOn: (id) => isGlobalFeatureGranted(db, id, caller.email, caller.uid),
  });
});

export const checkStartHoldV1 = onCall(
  { ...HOLD_OPTIONS, maxInstances: 20 },
  async (request) => {
    await assertViewAsAllowed(request);
    if (!request.auth)
      throw new HttpsError('unauthenticated', 'Sign in required.');
    const { handleCheckStartHold } = await import('./startHold');
    const db = admin.firestore();
    const { isGlobalFeatureGranted } = await import('../featureGrant');
    return handleCheckStartHold(
      db,
      request.auth.uid,
      request.data,
      Date.now(),
      async (teacherUid) => {
        const user = await admin
          .auth()
          .getUser(teacherUid)
          .catch((err: unknown) => {
            if (
              (err as { code?: string } | null)?.code === 'auth/user-not-found'
            )
              return null;
            throw err;
          });
        const email = user?.email ?? null;
        return isGlobalFeatureGranted(
          db,
          SUPPORT_STAFF_FEATURE_ID,
          email,
          teacherUid
        );
      }
    );
  }
);

export const caseloadPauseAttemptV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request);
  const paused = (request.data as { paused?: unknown } | null)?.paused;
  return act(request, paused === false ? 'resume' : 'pause');
});

export const getCaseloadLiveV1 = onCall(
  { ...OPTIONS, maxInstances: 40 },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    const db = admin.firestore();
    const caller = await callerOf(db, request);
    return handleRunLive(db, caller, request.data, {
      ...depsFor(db, caller, false),
      quizQuestions: (teacherUid, sessionId, session) =>
        frozenQuizQuestions(db, teacherUid, sessionId, session),
      sessionContent: async (ref, session) => {
        const { withQuizSessionContent } =
          await import('../quizSessionContent');
        return withQuizSessionContent(ref, session);
      },
      scorer: async (kind, sessionId) => {
        const { loadSessionContext } = await import('../gradebook/gradeIndex');
        const ctx = await loadSessionContext(db, kind, sessionId).catch(
          () => null
        );
        return ctx ? (uid, doc, docId) => ctx.score(uid, doc, docId) : null;
      },
    });
  }
);

const PAPER_OPTIONS = {
  ...OPTIONS,
  secrets: [
    ...SECRETS,
    GOOGLE_OAUTH_CLIENT_ID,
    GOOGLE_OAUTH_CLIENT_SECRET,
    GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
  ],
};

export const getCaseloadPaperCopyV1 = onCall(PAPER_OPTIONS, async (request) => {
  await assertViewAsAllowed(request, { read: true });
  const db = admin.firestore();
  const caller = await callerOf(db, request);
  return handlePaperCopy(db, caller, request.data, {
    ...depsFor(db, caller, false),
    rosterRow: liveRosterRow(db),
    sessionContent: async (ref, session) => {
      const { withQuizSessionContent } = await import('../quizSessionContent');
      return withQuizSessionContent(ref, session);
    },
  });
});

export const getCaseloadNowV1 = onCall(
  { ...OPTIONS, maxInstances: 40 },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    const db = admin.firestore();
    const caller = await callerOf(db, request);
    const deps = depsFor(db, caller, false);
    if (!(await deps.featureOn(SUPPORT_STAFF_FEATURE_ID)))
      throw new HttpsError('permission-denied', 'Caseload is not on.');
    const { buildCaseloadNow, parseNowInput, wantsJustAssigned } =
      await import('./now');
    return buildCaseloadNow(
      db,
      caller.email,
      deps,
      parseNowInput(request.data),
      wantsJustAssigned(request.data)
    );
  }
);

export const saveCaseloadPaperCopyV1 = onCall(
  PAPER_OPTIONS,
  async (request) => {
    await assertViewAsAllowed(request);
    const db = admin.firestore();
    const caller = await callerOf(db, request);
    return handleSavePaperCopyBatch(db, caller, request.data, {
      ...depsFor(db, caller, true),
      rosterRow: liveRosterRow(db),
      sessionContent: async (ref, session) => {
        const { withQuizSessionContent } =
          await import('../quizSessionContent');
        return withQuizSessionContent(ref, session);
      },
    });
  }
);
