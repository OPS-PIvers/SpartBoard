// onCall wrappers for the Support staff run controls (CASELOAD_REDESIGN.md C7 to C11); the logic and gates are in run.ts.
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
import { SUPPORT_STAFF_FEATURE_ID, type SupportRunAction } from './shared.gen';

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

/** Verified district staff; the flags and the grant are checked in run.ts on every call. */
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
  const name: unknown = request.auth.token.name;
  return {
    uid: request.auth.uid,
    email,
    name:
      typeof name === 'string' && name.trim()
        ? name.trim().slice(0, 80)
        : email.split('@')[0],
  };
}

function depsFor(
  db: admin.firestore.Firestore,
  caller: RunCaller,
  // A write refuses on a ClassLink outage instead of reading it as "no grant".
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

/** C25: lets a held student begin this quiz. */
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

/** Verified staff for the two callables a classroom teacher also uses. */
function staffCaller(request: CallableRequest): { uid: string; email: string } {
  const token = request.auth?.token;
  if (!request.auth || !token?.email)
    throw new HttpsError('unauthenticated', 'Sign in required.');
  if (token.studentRole === true || token.email_verified !== true)
    throw new HttpsError('permission-denied', 'Staff account required.');
  return { uid: request.auth.uid, email: token.email.trim().toLowerCase() };
}

/** C25: switches "Takes tests with Support staff" for one student in one Class. */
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

/** C25: the teacher's own Start for one student on their own quiz. */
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

/** C25: a held student asks whether they still wait; the caller is the student. */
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
        // A lookup error throws so the student retries; only a missing account counts as "can't start".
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

/** Pause holds the one student's attempt; `paused: false` resumes it. */
export const caseloadPauseAttemptV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request);
  const paused = (request.data as { paused?: unknown } | null)?.paused;
  return act(request, paused === false ? 'resume' : 'pause');
});

export const getCaseloadLiveV1 = onCall(
  // Polled every few seconds while a student's work is open.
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

// A paper copy reads the teacher's class list from their Drive, so it carries the offline grant secrets.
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

/** The Caseload overview: every attached student's open work, polled while the page is open. */
export const getCaseloadNowV1 = onCall(
  { ...OPTIONS, maxInstances: 40 },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    const db = admin.firestore();
    const caller = await callerOf(db, request);
    const deps = depsFor(db, caller, false);
    if (!(await deps.featureOn(SUPPORT_STAFF_FEATURE_ID)))
      throw new HttpsError('permission-denied', 'Caseload is not on.');
    const { buildCaseloadNow, parseNowInput } = await import('./now');
    return buildCaseloadNow(
      db,
      caller.email,
      deps,
      parseNowInput(request.data)
    );
  }
);

// Saving the printed copy writes the teacher's stack and a record entry, so read-only View as can't call it.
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
