import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { randomBytes } from 'node:crypto';
import * as admin from '../firebaseAdmin';

import {
  getLtiPlatformConfig,
  TOOL_LAUNCH_URL,
  AGS_SCOPE_LINEITEM,
  AGS_SCOPE_SCORE,
  NRPS_SCOPE,
} from './config';
import { ALLOWED_ORIGINS } from '../classlinkShared';
import { listLineItems } from './lineItems';
import { oneRosterUidsByUniqueEmail } from './classlinkBridge';
import { readTeacherLink } from './courseLinkStore';
import { isGlobalFeatureGranted } from '../featureGrant';
import {
  UNLAUNCHED_MIN_REMAINING_MS,
  UNLAUNCHED_RESOLVE_TIMEOUT_MS,
  UNLAUNCHED_SCORES_FEATURE,
  hasUnlaunchedBudget,
  resolveUnlaunchedTarget,
  withTimeout,
  type UnlaunchedDeps,
  type UnlaunchedTarget,
} from './unlaunchedScores';
import { signToolJwt } from './toolKey';
import {
  buildQuizContentItem,
  buildDeepLinkResponseClaims,
  isSchoologyReturnUrl,
} from './deepLink';
import {
  getAgsAccessToken,
  pacedScorePoster,
  postScore as postOnce,
} from './ags';
import { fetchCompleteNrpsMembers, fetchNrpsMembers } from './nrps';
import { ltiStudentUid } from './identity';
import { LTI_IDENTITY_BRIDGE_COLLECTION } from './classlinkBridge';
import {
  QUIZ_SESSIONS_COLLECTION,
  VIDEO_ACTIVITY_SESSIONS_COLLECTION,
  LTI_SESSION_MEMBERSHIPS_COLLECTION,
  type LtiSessionKind,
  contextOwnedBy,
} from './nrpsStore';
import { assertViewAsAllowed } from '../viewAsGuard';
import { isDistrictTeacher } from './teacherAuth';
import { isActiveInstructor } from './courseLinkStore';
import { safeErr } from '../safeLog';
import {
  finalScorePushPlan,
  parseScopeUids,
  wantsFinalScores,
} from '../gradebook/finalScorePush';

function sessionCollectionForKind(kind: LtiSessionKind): string {
  return kind === 'va'
    ? VIDEO_ACTIVITY_SESSIONS_COLLECTION
    : QUIZ_SESSIONS_COLLECTION;
}

const LTI_TOOL_PRIVATE_KEY = defineSecret('LTI_TOOL_PRIVATE_KEY');
const STUDENT_PSEUDONYM_HMAC_SECRET = defineSecret(
  'STUDENT_PSEUDONYM_HMAC_SECRET'
);
const CLASSLINK_CLIENT_ID = defineSecret('CLASSLINK_CLIENT_ID');
const CLASSLINK_CLIENT_SECRET = defineSecret('CLASSLINK_CLIENT_SECRET');
const CLASSLINK_TENANT_URL = defineSecret('CLASSLINK_TENANT_URL');

export const ltiSignDeepLinkResponseV1 = onCall(
  {
    region: 'us-central1',
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
    secrets: [LTI_TOOL_PRIVATE_KEY],
  },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    if (!(await isDistrictTeacher(request.auth.token))) {
      throw new HttpsError('permission-denied', 'Teacher account required.');
    }

    const data = (request.data ?? {}) as {
      returnUrl?: unknown;
      dlData?: unknown;
      kind?: unknown;
      quizCode?: unknown;
      sessionId?: unknown;
      title?: unknown;
      maxPoints?: unknown;
      dueAt?: unknown;
    };

    const returnUrl = typeof data.returnUrl === 'string' ? data.returnUrl : '';
    if (!isSchoologyReturnUrl(returnUrl)) {
      throw new HttpsError('invalid-argument', 'Invalid deep-link return URL.');
    }

    const title =
      typeof data.title === 'string' && data.title.trim()
        ? data.title.trim().slice(0, 200)
        : 'SpartBoard';
    const kind = data.kind === 'va' ? 'va' : 'quiz';
    const maxPoints =
      typeof data.maxPoints === 'number' && data.maxPoints > 0
        ? data.maxPoints
        : undefined;
    const dueAtMs = typeof data.dueAt === 'number' ? data.dueAt : undefined;

    const custom: Record<string, string> = { kind };
    if (kind === 'quiz') {
      const code = typeof data.quizCode === 'string' ? data.quizCode : '';
      if (!/^[A-Za-z0-9]{1,16}$/.test(code)) {
        throw new HttpsError('invalid-argument', 'Invalid quiz code.');
      }
      custom.quiz_code = code;
      custom.teacher_uid = request.auth.uid;
    } else {
      const sid = typeof data.sessionId === 'string' ? data.sessionId : '';
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(sid)) {
        throw new HttpsError('invalid-argument', 'Invalid session id.');
      }
      custom.session_id = sid;
      custom.teacher_uid = request.auth.uid;
    }

    const cfg = await getLtiPlatformConfig(admin.firestore());
    const item = buildQuizContentItem({
      launchUrl: TOOL_LAUNCH_URL,
      title,
      custom,
      maxPoints,
      dueAtMs,
    });
    const claims = buildDeepLinkResponseClaims({
      deploymentId: cfg.deploymentId,
      nonce: randomBytes(16).toString('hex'),
      data: typeof data.dlData === 'string' ? data.dlData : undefined,
      contentItems: [item],
    });

    const jwt = await signToolJwt(LTI_TOOL_PRIVATE_KEY.value(), {
      issuer: cfg.clientId,
      subject: cfg.clientId,
      audience: cfg.issuer,
      claims,
    });
    return { jwt, returnUrl };
  }
);

interface GradeResult {
  pseudonymUid: string;
  ok: boolean;
  status?: number;
  reason?: string;
  isRedirect?: boolean;
}

const NEVER_LAUNCHED = 'student never launched';

interface UnlaunchedEntry {
  index: number;
  pseudonymUid: string;
  pointsEarned: number;
}

interface UnlaunchedPushInput {
  db: admin.firestore.Firestore;
  callerUid: string;
  callerEmail: string;
  contextId: string;
  resourceLinkId: string;
  launchedLineitemUrls: string[];
  launchedSubs: Set<string>;
  entries: UnlaunchedEntry[];
  maxPoints: number;
  timestamp: string;
  postScore: typeof postOnce;
  tokenUrl: string;
  clientId: string;
  deadline: number;
}

async function resolveUnlaunched(
  input: UnlaunchedPushInput,
  hmac: string
): Promise<{ target: UnlaunchedTarget; accessToken: string } | null> {
  const accessToken = await getAgsAccessToken({
    clientId: input.clientId,
    tokenUrl: input.tokenUrl,
    privatePem: LTI_TOOL_PRIVATE_KEY.value(),
    scopes: [AGS_SCOPE_LINEITEM, AGS_SCOPE_SCORE, NRPS_SCOPE],
  });
  const link = await readTeacherLink(
    input.db,
    input.contextId,
    input.callerUid
  );
  const classlinkClassId =
    typeof link?.classlinkClassId === 'string' && link.classlinkClassId
      ? link.classlinkClassId
      : null;
  const target = await resolveUnlaunchedTarget(
    unlaunchedDeps(input.db, hmac),
    {
      contextId: input.contextId,
      resourceLinkId: input.resourceLinkId,
      callerEmail: input.callerEmail,
      classlinkClassId,
      launchedLineitemUrls: input.launchedLineitemUrls,
    },
    accessToken
  );
  return target ? { target, accessToken } : null;
}

function unlaunchedDeps(
  db: admin.firestore.Firestore,
  hmac: string
): UnlaunchedDeps {
  return {
    nrpsMembers: fetchCompleteNrpsMembers,
    listLineItems,
    subUid: (sub) => ltiStudentUid(sub, hmac),
    bridgeUids: async (subUids) => {
      const out = new Map<string, string>();
      if (subUids.length === 0) return out;
      const snaps = await db.getAll(
        ...subUids.map((u) => db.doc(`${LTI_IDENTITY_BRIDGE_COLLECTION}/${u}`))
      );
      snaps.forEach((snap, i) => {
        const uid = snap.data()?.classlinkUid as unknown;
        if (typeof uid === 'string' && uid) out.set(subUids[i], uid);
      });
      return out;
    },
    oneRosterUids: (classId) =>
      oneRosterUidsByUniqueEmail(
        {
          tenantUrl: CLASSLINK_TENANT_URL.value(),
          clientId: CLASSLINK_CLIENT_ID.value(),
          clientSecret: CLASSLINK_CLIENT_SECRET.value(),
        },
        classId,
        hmac
      ),
  };
}

async function pushUnlaunched(
  input: UnlaunchedPushInput,
  results: GradeResult[]
): Promise<void> {
  const { db, entries } = input;
  if (entries.length === 0 || !input.callerEmail) return;
  try {
    if (
      !(await isGlobalFeatureGranted(
        db,
        UNLAUNCHED_SCORES_FEATURE,
        input.callerEmail,
        input.callerUid
      ))
    )
      return;
    const hmac = STUDENT_PSEUDONYM_HMAC_SECRET.value();
    if (!hmac || !hasUnlaunchedBudget(input.deadline, Date.now())) return;
    const resolved = await withTimeout(
      resolveUnlaunched(input, hmac),
      Math.min(
        UNLAUNCHED_RESOLVE_TIMEOUT_MS,
        input.deadline - Date.now() - UNLAUNCHED_MIN_REMAINING_MS / 2
      )
    );
    if (!resolved || !hasUnlaunchedBudget(input.deadline, Date.now())) return;
    const { target, accessToken } = resolved;
    const claimed = new Set(input.launchedSubs);
    await Promise.all(
      entries.map(async (e) => {
        const sub = e.pseudonymUid.startsWith('pin-')
          ? undefined
          : target.subByUid.get(e.pseudonymUid);
        if (!sub || claimed.has(sub)) return;
        claimed.add(sub);
        const scoreGiven = Math.max(
          0,
          Math.min(input.maxPoints, e.pointsEarned)
        );
        const r = await input.postScore({
          lineitemUrl: target.lineitemUrl,
          accessToken,
          score: { userId: sub, scoreGiven, scoreMaximum: input.maxPoints },
          timestamp: input.timestamp,
        });
        if (!r.ok) {
          console.warn(
            '[ltiPushGrades] never-launched score post failed:',
            safeErr(
              new Error(
                `status ${r.status}${r.isRedirect ? ' (redirect refused)' : ''}`
              )
            )
          );
          return;
        }
        results[e.index] = {
          pseudonymUid: e.pseudonymUid,
          ok: true,
          status: r.status,
          isRedirect: r.isRedirect,
        };
      })
    );
  } catch (err) {
    console.warn(
      '[ltiPushGrades] never-launched scoring failed:',
      safeErr(err)
    );
  }
}

export const ltiPushGradesForAssignmentV1 = onCall(
  {
    region: 'us-central1',
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
    secrets: [
      LTI_TOOL_PRIVATE_KEY,
      STUDENT_PSEUDONYM_HMAC_SECRET,
      CLASSLINK_CLIENT_ID,
      CLASSLINK_CLIENT_SECRET,
      CLASSLINK_TENANT_URL,
    ],
    timeoutSeconds: 180,
  },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    if (!(await isDistrictTeacher(request.auth.token))) {
      throw new HttpsError('permission-denied', 'Teacher account required.');
    }

    const data = (request.data ?? {}) as {
      sessionId?: unknown;
      kind?: unknown;
      maxPoints?: unknown;
      grades?: unknown;
    };
    const sessionId = typeof data.sessionId === 'string' ? data.sessionId : '';
    const kind: LtiSessionKind = data.kind === 'va' ? 'va' : 'quiz';
    const fromFinal = wantsFinalScores(request.data);
    const clientMaxPoints =
      typeof data.maxPoints === 'number' && data.maxPoints > 0
        ? data.maxPoints
        : 0;
    if (!sessionId || (!fromFinal && !clientMaxPoints)) {
      throw new HttpsError(
        'invalid-argument',
        'sessionId and a positive maxPoints are required.'
      );
    }

    const db = admin.firestore();

    const sessSnap = await db
      .collection(sessionCollectionForKind(kind))
      .doc(sessionId)
      .get();
    const sess = sessSnap.data();
    const sessTeacherUid =
      typeof sess?.teacherUid === 'string' ? sess.teacherUid : '';
    if (!sessSnap.exists || sessTeacherUid !== request.auth.uid) {
      throw new HttpsError(
        'permission-denied',
        'Not the teacher of this session.'
      );
    }

    const resourceLinkId =
      sess?.ltiAttachment && typeof sess.ltiAttachment === 'object'
        ? ((sess.ltiAttachment as { resourceLinkId?: unknown })
            .resourceLinkId ?? '')
        : '';
    if (typeof resourceLinkId !== 'string' || !resourceLinkId) {
      throw new HttpsError(
        'failed-precondition',
        'This assignment is not linked to Schoology for grade push.'
      );
    }

    const final = fromFinal
      ? await finalScorePushPlan(db, {
          kind,
          sessionId,
          ownerUid: sessTeacherUid,
          maxPoints: null,
          session: sess,
          scopeUids: parseScopeUids(request.data),
        })
      : null;
    const maxPoints = final ? (final.maxPoints ?? 0) : clientMaxPoints;
    const rawGrades: unknown[] = final
      ? final.plan.entries
      : Array.isArray(data.grades)
        ? data.grades
        : [];
    if (final && (rawGrades.length === 0 || !maxPoints)) {
      return {
        results: [],
        pushed: 0,
        total: 0,
        awaiting: final.plan.awaiting,
      };
    }
    if (rawGrades.length === 0) {
      throw new HttpsError(
        'invalid-argument',
        'grades must be a non-empty array.'
      );
    }

    const cfg = await getLtiPlatformConfig(db);
    let accessToken: string;
    try {
      accessToken = await getAgsAccessToken({
        clientId: cfg.clientId,
        tokenUrl: cfg.tokenUrl,
        privatePem: LTI_TOOL_PRIVATE_KEY.value(),
        scopes: [AGS_SCOPE_SCORE],
      });
    } catch (err) {
      console.error('[ltiPushGrades] AGS token mint failed:', safeErr(err));
      throw new HttpsError(
        'internal',
        'Could not authorize the Schoology gradebook service.'
      );
    }
    const timestamp = new Date().toISOString();
    const postDeadline = Date.now() + 120_000;
    const postScore = pacedScorePoster({
      deadline: postDeadline,
      post: postOnce,
    });

    const unlaunched: UnlaunchedEntry[] = [];
    const launchedSubs = new Set<string>();
    const launchedLineitemUrls: string[] = [];
    const results: GradeResult[] = await Promise.all(
      rawGrades.map(async (g, index): Promise<GradeResult> => {
        const entry = (g ?? {}) as {
          pseudonymUid?: unknown;
          pointsEarned?: unknown;
        };
        const pseudonymUid =
          typeof entry.pseudonymUid === 'string' ? entry.pseudonymUid : '';
        const pointsEarned =
          typeof entry.pointsEarned === 'number' ? entry.pointsEarned : NaN;
        if (!pseudonymUid || !Number.isFinite(pointsEarned)) {
          return {
            pseudonymUid,
            ok: false,
            reason: 'invalid entry',
            isRedirect: false,
          };
        }

        const snap = await db
          .doc(`lti_grade_links/${pseudonymUid}/resources/${resourceLinkId}`)
          .get();
        if (!snap.exists) {
          unlaunched.push({ index, pseudonymUid, pointsEarned });
          return {
            pseudonymUid,
            ok: false,
            reason: NEVER_LAUNCHED,
            isRedirect: false,
          };
        }
        const link = snap.data() as {
          sub?: string;
          teacherUid?: string;
          ags?: { lineitem?: string };
        };
        if (
          link.teacherUid !== undefined &&
          link.teacherUid !== sessTeacherUid
        ) {
          return {
            pseudonymUid,
            ok: false,
            reason: 'student never launched',
            isRedirect: false,
          };
        }
        const lineitem = link.ags?.lineitem;
        if (!lineitem || !link.sub) {
          return {
            pseudonymUid,
            ok: false,
            reason: 'no line item for student',
            isRedirect: false,
          };
        }

        launchedSubs.add(link.sub);
        launchedLineitemUrls.push(lineitem);
        const scoreGiven = Math.max(0, Math.min(maxPoints, pointsEarned));
        const r = await postScore({
          lineitemUrl: lineitem,
          accessToken,
          score: { userId: link.sub, scoreGiven, scoreMaximum: maxPoints },
          timestamp,
        });
        return {
          pseudonymUid,
          ok: r.ok,
          status: r.status,
          isRedirect: r.isRedirect,
        };
      })
    );

    const attachedContextId =
      sess?.ltiAttachment && typeof sess.ltiAttachment === 'object'
        ? (sess.ltiAttachment as { contextId?: unknown }).contextId
        : null;
    if (typeof attachedContextId === 'string' && attachedContextId) {
      await pushUnlaunched(
        {
          db,
          callerUid: request.auth.uid,
          callerEmail:
            typeof request.auth.token.email === 'string'
              ? request.auth.token.email
              : '',
          contextId: attachedContextId,
          resourceLinkId,
          launchedLineitemUrls,
          launchedSubs,
          entries: unlaunched,
          maxPoints,
          timestamp,
          postScore,
          tokenUrl: cfg.tokenUrl,
          clientId: cfg.clientId,
          deadline: postDeadline,
        },
        results
      );
    }

    const pushed = results.filter((r) => r.ok).length;
    return {
      results,
      pushed,
      total: rawGrades.length,
      ...(final ? { awaiting: final.plan.awaiting } : {}),
    };
  }
);

async function aliasBridgedUids(
  db: admin.firestore.Firestore,
  names: Record<string, { givenName: string; familyName: string }>
): Promise<void> {
  const subUids = Object.keys(names);
  if (subUids.length === 0) return;
  try {
    const refs = subUids.map((u) =>
      db.doc(`${LTI_IDENTITY_BRIDGE_COLLECTION}/${u}`)
    );
    const snaps = await db.getAll(...refs);
    snaps.forEach((snap, i) => {
      const classlinkUid = snap.data()?.classlinkUid as unknown;
      if (typeof classlinkUid === 'string' && classlinkUid) {
        names[classlinkUid] = names[subUids[i]];
      }
    });
  } catch (err) {
    console.warn(
      '[ltiResolveNames] bridged-uid alias lookup failed:',
      safeErr(err)
    );
  }
}

export const ltiResolveNamesForAssignmentV1 = onCall(
  {
    region: 'us-central1',
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
    secrets: [LTI_TOOL_PRIVATE_KEY, STUDENT_PSEUDONYM_HMAC_SECRET],
  },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    if (!(await isDistrictTeacher(request.auth.token))) {
      throw new HttpsError('permission-denied', 'Teacher account required.');
    }
    const data = (request.data ?? {}) as {
      sessionId?: unknown;
      kind?: unknown;
    };
    const sessionId = typeof data.sessionId === 'string' ? data.sessionId : '';
    const kind: LtiSessionKind = data.kind === 'va' ? 'va' : 'quiz';
    if (!sessionId) {
      throw new HttpsError('invalid-argument', 'sessionId is required.');
    }

    const db = admin.firestore();

    const sessSnap = await db
      .collection(sessionCollectionForKind(kind))
      .doc(sessionId)
      .get();
    const sessTeacherUid =
      typeof sessSnap.data()?.teacherUid === 'string'
        ? (sessSnap.data()?.teacherUid as string)
        : '';
    if (!sessSnap.exists || sessTeacherUid !== request.auth.uid) {
      throw new HttpsError(
        'permission-denied',
        'Not the teacher of this session.'
      );
    }

    const ctxSnap = await db
      .collection(LTI_SESSION_MEMBERSHIPS_COLLECTION)
      .doc(sessionId)
      .collection('contexts')
      .get();
    if (ctxSnap.empty) {
      return { names: {} };
    }

    const hmacSecret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
    if (!hmacSecret) {
      throw new HttpsError('internal', 'Server not configured.');
    }

    const cfg = await getLtiPlatformConfig(db);
    let accessToken: string;
    try {
      accessToken = await getAgsAccessToken({
        clientId: cfg.clientId,
        tokenUrl: cfg.tokenUrl,
        privatePem: LTI_TOOL_PRIVATE_KEY.value(),
        scopes: [NRPS_SCOPE],
      });
    } catch (err) {
      console.error('[ltiResolveNames] NRPS token mint failed:', safeErr(err));
      throw new HttpsError(
        'internal',
        'Could not authorize the roster service.'
      );
    }

    const names: Record<string, { givenName: string; familyName: string }> = {};
    let withName = 0;
    let contextsFetched = 0;
    let contextsFailed = 0;
    let notInstructor = 0;
    const callerEmail =
      typeof request.auth.token.email === 'string'
        ? request.auth.token.email
        : '';
    for (const doc of ctxSnap.docs) {
      if (
        !(await contextOwnedBy(
          db,
          sessionId,
          sessSnap.data() ?? {},
          doc.id,
          doc.data(),
          request.auth.uid
        ))
      )
        continue;
      const url =
        typeof doc.data().contextMembershipsUrl === 'string'
          ? (doc.data().contextMembershipsUrl as string)
          : '';
      if (!url) continue;
      try {
        const members = await fetchNrpsMembers(url, accessToken);
        contextsFetched += 1;
        if (!isActiveInstructor(members, callerEmail)) {
          notInstructor += 1;
          continue;
        }
        for (const m of members) {
          const uid = ltiStudentUid(m.userId, hmacSecret);
          names[uid] = {
            givenName: m.givenName,
            familyName: m.familyName,
          };
          if (m.givenName || m.familyName) withName += 1;
        }
      } catch (err) {
        contextsFailed += 1;
        console.warn(
          `[ltiResolveNames] context ${doc.id} fetch failed:`,
          safeErr(err)
        );
      }
    }

    if (contextsFetched === 0 && contextsFailed > 0) {
      throw new HttpsError(
        'unavailable',
        'Could not reach the Schoology roster service.'
      );
    }

    const total = Object.keys(names).length;
    await aliasBridgedUids(db, names);
    if (total > 0 && withName === 0) {
      console.warn(
        `[ltiResolveNames] session=${sessionId} platform returned ${total} ` +
          `members but ZERO names — check the Schoology NRPS name-release config`
      );
    }

    console.log(
      `[ltiResolveNames] session=${sessionId} contexts=${ctxSnap.size} ` +
        `fetched=${contextsFetched} failed=${contextsFailed} notInstructor=${notInstructor} ` +
        `members=${total} withName=${withName}`
    );
    return { names };
  }
);
