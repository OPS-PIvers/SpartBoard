// Schoology LTI 1.3 — Advantage service callables (Deep Linking + AGS + NRPS).
//
//   ltiSignDeepLinkResponseV1     — sign the LtiDeepLinkingResponse the picker POSTs
//                                   back to Schoology to attach a quiz. Gated on the
//                                   caller being a signed-in teacher (no session to
//                                   own yet at this point in the flow).
//   ltiPushGradesForAssignmentV1  — push AGS scores for an assignment, gated to the
//                                   teacher who launched it.
//   ltiResolveNamesForAssignmentV1 — NRPS name resolution, gated to the teacher who
//                                   launched the session.
//
// All three sign/authenticate with the tool private key (Secret Manager).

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
import { alignLineItemMaximums } from './lineItems';
import { fetchNrpsMembers } from './nrps';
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

/** The Firestore session collection a launch `kind` targets. */
function sessionCollectionForKind(kind: LtiSessionKind): string {
  return kind === 'va'
    ? VIDEO_ACTIVITY_SESSIONS_COLLECTION
    : QUIZ_SESSIONS_COLLECTION;
}

const LTI_TOOL_PRIVATE_KEY = defineSecret('LTI_TOOL_PRIVATE_KEY');
const STUDENT_PSEUDONYM_HMAC_SECRET = defineSecret(
  'STUDENT_PSEUDONYM_HMAC_SECRET'
);

// ── ltiSignDeepLinkResponseV1 ───────────────────────────────────────────────
export const ltiSignDeepLinkResponseV1 = onCall(
  {
    region: 'us-central1',
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
    secrets: [LTI_TOOL_PRIVATE_KEY],
  },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    // SECURITY: the picker only calls this after Google/Firebase sign-in
    // (LtiDeepLinkPicker gates on `teacherReady`) — require and validate auth
    // the same way as the sibling callables, or any unauthenticated caller
    // could mint a tool-signed deep-link response for an arbitrary Schoology
    // return URL.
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
    // Optional due date (epoch ms). The builder validates + converts it to the
    // LTI `submission.endDateTime` (end-of-day UTC); an invalid value is dropped
    // there, so we only need the coarse number coercion here.
    const dueAtMs = typeof data.dueAt === 'number' ? data.dueAt : undefined;

    const custom: Record<string, string> = { kind };
    if (kind === 'quiz') {
      const code = typeof data.quizCode === 'string' ? data.quizCode : '';
      if (!/^[A-Za-z0-9]{1,16}$/.test(code)) {
        throw new HttpsError('invalid-argument', 'Invalid quiz code.');
      }
      custom.quiz_code = code;
      // Codes aren't owner-bound; launches resolve only to the signer's sessions.
      custom.teacher_uid = request.auth.uid;
    } else {
      const sid = typeof data.sessionId === 'string' ? data.sessionId : '';
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(sid)) {
        throw new HttpsError('invalid-argument', 'Invalid session id.');
      }
      custom.session_id = sid;
      // Session ids can be recreated after deletion; launches file only under the signer's session.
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

/** Same ceiling as the tool-column push. */
const MAX_PUSH_POINTS = 100_000;

// ── ltiPushGradesForAssignmentV1 ────────────────────────────────────────────
interface GradeResult {
  pseudonymUid: string;
  ok: boolean;
  status?: number;
  reason?: string;
  /**
   * True when the failure was the SSRF guard refusing a redirect, distinct
   * from an ordinary platform error — caller-visible so any future retry
   * logic keyed on status:0 can exclude this case explicitly (retrying would
   * resend the bearer token toward the redirect target).
   */
  isRedirect?: boolean;
}

export const ltiPushGradesForAssignmentV1 = onCall(
  {
    region: 'us-central1',
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
    secrets: [LTI_TOOL_PRIVATE_KEY],
    timeoutSeconds: 180,
  },
  async (request) => {
    // The paced posts must finish inside the 180s timeout, column updates included.
    const deadline = Date.now() + 150_000;
    await assertViewAsAllowed(request, { outward: true });
    // SECURITY: gated on session OWNERSHIP — the teacher pushes from the
    // dashboard Results view, signed in with their own SpartBoard account (same
    // model as the NRPS name resolver). Mirrors getPseudonymsForAssignmentV1:
    // require a verified district teacher token, then verify the caller
    // teaches the session below. No launch-minted credential needed.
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
      typeof data.maxPoints === 'number' &&
      Number.isFinite(data.maxPoints) &&
      data.maxPoints > 0
        ? Math.min(data.maxPoints, MAX_PUSH_POINTS)
        : 0;
    if (!sessionId || (!fromFinal && !clientMaxPoints)) {
      throw new HttpsError(
        'invalid-argument',
        'sessionId and a positive maxPoints are required.'
      );
    }

    const db = admin.firestore();

    // SECURITY GATE: the caller must own the session. Same opaque error for
    // "no session" and "not your session" so we don't reveal session existence.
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

    // The resource-link id is derived from the session's server-captured LTI
    // attachment — never trusted from the client — so a teacher can only ever
    // push to the line item their own Schoology launch created.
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

    // AB-389: with `source: 'final-scores'` the grades and scale come from the gradebook, never the client.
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
    const maxPoints = final
      ? Math.min(final.maxPoints ?? 0, MAX_PUSH_POINTS)
      : clientMaxPoints;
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
        scopes: [AGS_SCOPE_LINEITEM, AGS_SCOPE_SCORE],
      });
    } catch (err) {
      // The one network dependency most likely to fail org-wide (Schoology
      // token endpoint down / key misconfig / scope denied). Log a greppable
      // line and surface a clean error instead of leaking the raw mint failure
      // — mirrors the NRPS resolver's token-mint handling.
      console.error('[ltiPushGrades] AGS token mint failed:', safeErr(err));
      throw new HttpsError(
        'internal',
        'Could not authorize the Schoology gradebook service.'
      );
    }
    type Resolved =
      | { kind: 'done'; result: GradeResult }
      | {
          kind: 'post';
          pseudonymUid: string;
          lineitem: string;
          sub: string;
          scoreGiven: number;
        };
    // Resolve each student's OWN line item (per-section for linked/merged courses)
    // from the grade-sync key written at their launch.
    const resolved: Resolved[] = await Promise.all(
      rawGrades.map(async (g): Promise<Resolved> => {
        const entry = (g ?? {}) as {
          pseudonymUid?: unknown;
          pointsEarned?: unknown;
        };
        const pseudonymUid =
          typeof entry.pseudonymUid === 'string' ? entry.pseudonymUid : '';
        const pointsEarned =
          typeof entry.pointsEarned === 'number' ? entry.pointsEarned : NaN;
        const skip = (reason: string): Resolved => ({
          kind: 'done',
          result: { pseudonymUid, ok: false, reason, isRedirect: false },
        });
        if (!pseudonymUid || !Number.isFinite(pointsEarned)) {
          return skip('invalid entry');
        }

        const snap = await db
          .doc(`lti_grade_links/${pseudonymUid}/resources/${resourceLinkId}`)
          .get();
        if (!snap.exists) return skip('student never launched');
        const link = snap.data() as {
          sub?: string;
          teacherUid?: string;
          ags?: { lineitem?: string };
        };
        // Grade links are bound to the session owner at launch; pre-stamp links are tolerated until relaunch.
        if (
          link.teacherUid !== undefined &&
          link.teacherUid !== sessTeacherUid
        ) {
          return skip('student never launched');
        }
        const lineitem = link.ags?.lineitem;
        if (!lineitem || !link.sub) return skip('no line item for student');
        return {
          kind: 'post',
          pseudonymUid,
          lineitem,
          sub: link.sub,
          scoreGiven: Math.max(0, Math.min(maxPoints, pointsEarned)),
        };
      })
    );

    // Schoology rescales a score onto the column's own total, so the total must match first.
    const toPost = resolved.flatMap((r) => (r.kind === 'post' ? [r] : []));
    const aligned = await alignLineItemMaximums(
      toPost.map((r) => r.lineitem),
      accessToken,
      maxPoints,
      { stopAt: deadline - 90_000 }
    );
    if (aligned.failed > 0) {
      console.warn(
        `[ltiPushGrades] column total not set session=${sessionId} failed=${aligned.failed}`
      );
    }

    const timestamp = new Date().toISOString();
    const postScore = pacedScorePoster({
      deadline,
      post: postOnce,
    });
    const results: GradeResult[] = await Promise.all(
      resolved.map(async (r): Promise<GradeResult> => {
        if (r.kind === 'done') return r.result;
        const res = await postScore({
          lineitemUrl: r.lineitem,
          accessToken,
          score: {
            userId: r.sub,
            scoreGiven: r.scoreGiven,
            scoreMaximum: maxPoints,
          },
          timestamp,
        });
        return {
          pseudonymUid: r.pseudonymUid,
          ok: res.ok,
          status: res.status,
          isRedirect: res.isRedirect,
        };
      })
    );

    const pushed = results.filter((r) => r.ok).length;
    return {
      results,
      pushed,
      total: rawGrades.length,
      ...(aligned.failed > 0 ? { columnTotalsNotSet: aligned.failed } : {}),
      ...(final ? { awaiting: final.plan.awaiting } : {}),
    };
  }
);

/**
 * Add a second entry for every NRPS-resolved uid that has a sticky ClassLink
 * bridge, keyed by the bridged uid. Best-effort and additive: a read failure
 * leaves the sub-keyed entries untouched, so names degrade exactly as they did
 * before the bridge existed rather than disappearing.
 */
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

// ── ltiResolveNamesForAssignmentV1 ──────────────────────────────────────────
//
// Teacher-side name resolution for Schoology students — the NRPS analogue of
// `getPseudonymsForAssignmentV1` (the ClassLink resolver). Given a quiz session
// the caller TEACHES, fetch the persisted NRPS membership URL(s) for that
// session, mint an NRPS-scoped service token, GET the membership roster(s), and
// map each member's LTI `sub` → the SAME pseudonym uid that keys the response
// docs → their name. Names are returned to the teacher's browser and NEVER
// persisted (mirrors ClassLink: nothing about a name comes to rest in
// Firestore). Gated on session ownership, so a teacher only ever resolves their
// own session's contexts.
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
    // Teachers only: verified district email, no studentRole — defense in depth
    // on top of the session-ownership gate below.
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

    // SECURITY GATE: the caller must own the session. Same opaque error for
    // "no session" and "not your session" so we don't reveal session existence.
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
      // Non-LTI session (or no student has launched yet) — nothing to resolve.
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

    // Union every context filed under this session (a multi-section attach has
    // more than one). A per-context fetch failure is logged and skipped — a
    // partial map is strictly better than none.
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
      // Contexts filed for a previous owner of a recycled session id are not ours.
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
        // A launch-filed context only shows a link named the caller; Schoology must list them as its teacher now.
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

    // If EVERY context with a URL failed, this is a real NRPS outage (scope
    // denied on the membership endpoint, expired/invalid URL, platform down) —
    // NOT the benign "no LTI students" case (which already returned {} above
    // when there were no contexts). Throw so the client's catch fires
    // (observability + cache eviction → retry on the next monitor open) instead
    // of silently rendering every student as "Student", which is byte-identical
    // to an empty resolve.
    if (contextsFetched === 0 && contextsFailed > 0) {
      throw new HttpsError(
        'unavailable',
        'Could not reach the Schoology roster service.'
      );
    }

    // Alias every name onto the student's BRIDGED uid too. A student whose
    // section is linked to a ClassLink class launches under their ClassLink
    // pseudonym (classlinkBridge.ts), so their response doc is NOT keyed by the
    // sub-derived uid this map was built with — and the ClassLink name resolver
    // can't reach them either, because a Schoology-created session's classIds
    // hold `schoology:<contextId>`, not a real ClassLink class id. Without this
    // alias every bridged student renders as "Student". The bridge docs hold
    // only pseudonym-to-pseudonym mappings, so no PII is read here.
    // Counted BEFORE aliasing: the alias adds a second key per bridged student,
    // which would silently inflate the member count in the diagnostics below.
    const total = Object.keys(names).length;
    await aliasBridgedUids(db, names);
    // Members present but ZERO names = the platform connected yet is WITHHOLDING
    // names (the NRPS name-release / privacy config — the one unknown this whole
    // feature depends on). Warn (not info) so it's greppable/alertable: the fix
    // is in the Schoology app config, not the code.
    if (total > 0 && withName === 0) {
      console.warn(
        `[ltiResolveNames] session=${sessionId} platform returned ${total} ` +
          `members but ZERO names — check the Schoology NRPS name-release config`
      );
    }

    // PII-free diagnostics: counts only, never names.
    console.log(
      `[ltiResolveNames] session=${sessionId} contexts=${ctxSnap.size} ` +
        `fetched=${contextsFetched} failed=${contextsFailed} notInstructor=${notInstructor} ` +
        `members=${total} withName=${withName}`
    );
    return { names };
  }
);
