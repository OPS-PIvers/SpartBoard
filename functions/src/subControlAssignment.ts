// controlSubAssignmentV1 — a substitute pauses or ends the one run they
// started (docs/plans/shipped/SUB_SHARE_COLLECTIONS.md §3.6). They cannot write the
// teacher's session docs, and the plan chose a callable over widening the
// update rules, so the write runs here as admin once the caller is proven to
// be the monitor the launch stamped.

import { HttpsError, onCall } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import { logger } from 'firebase-functions';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import {
  bad,
  denied,
  requireSubLaunchEnabled,
  shortId,
  verifySubCaller,
  verifySubShare,
  type SubShareCaller,
} from './subShareAccess';
import { assertViewAsAllowed } from './viewAsGuard';
import { buildQuizFinalizeUpdate, sessionQuestionIds } from './quizFinalize';
import { withServerTurnIn } from './quizTurnIn';
import { withQuizSessionContent } from './quizSessionContent';
import {
  ACTIONS,
  CONTROLLABLE_KINDS,
  appendPauseSpan,
  controlPatches,
  hasOpenPause,
  type ControlAction,
  type ControlKind,
  type ControlState,
} from './subControlPatches';
import { safeErr } from './safeLog';
import { serverTurnInGranted } from './featureGrant';

export { controlPatches };

const SESSIONS: Record<ControlKind, string> = {
  quiz: 'quiz_sessions',
  videoActivity: 'video_activity_sessions',
  guidedLearning: 'guided_learning_sessions',
  flashcards: 'flashcard_sessions',
};

const ASSIGNMENTS: Record<ControlKind, string> = {
  quiz: 'quiz_assignments',
  videoActivity: 'video_activity_assignments',
  guidedLearning: 'guided_learning_assignments',
  flashcards: 'flashcard_assignments',
};

/** Responses read when a quiz ends; a sub-launched class is one class. */
const MAX_FINALIZED = 400;
const IDLE_REFRESH_CUTOFF_MS = 5 * 60 * 1000;
const BATCH_LIMIT = 450;

function timestampMillis(value: unknown): number | null {
  if (typeof value === 'number') return value;
  const fn = (value as { toMillis?: unknown } | null)?.toMillis;
  return typeof fn === 'function'
    ? (value as { toMillis: () => number }).toMillis()
    : null;
}

export interface ControlSubAssignmentInput {
  shareId: string;
  /** The run to act on — the id `launchSubAssignmentV1` returned. */
  sessionId: string;
  kind: ControlKind;
  action: ControlAction;
}

export interface ControlSubAssignmentResult {
  /** What the run is now, so the sub's panel can say so. */
  state: ControlState;
}

export interface SubControlDeps {
  now: () => number;
  /** Whether the run's teacher has the server turn-in preview. */
  serverTurnIn: (
    db: admin.firestore.Firestore,
    teacherUid: string
  ) => Promise<boolean>;
}

export const liveSubControlDeps: SubControlDeps = {
  now: () => Date.now(),
  serverTurnIn: serverTurnInGranted,
};

/** Every response doc, paged by id so a large class is not cut off at one page. */
async function listAllResponses(
  db: admin.firestore.Firestore,
  sessionId: string
): Promise<admin.firestore.QueryDocumentSnapshot[]> {
  const out: admin.firestore.QueryDocumentSnapshot[] = [];
  let last: admin.firestore.QueryDocumentSnapshot | undefined;
  for (;;) {
    let q = db
      .collection(`quiz_sessions/${sessionId}/responses`)
      .orderBy(admin.firestore.FieldPath.documentId())
      .limit(MAX_FINALIZED);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    out.push(...snap.docs);
    if (snap.docs.length < MAX_FINALIZED) return out;
    last = snap.docs[snap.docs.length - 1];
  }
}

/** Transactions run at once when ending a quiz. */
const FINALIZE_CHUNK = 50;

/** Mirror of the teacher's End: each unfinished response is finalized in its own transaction. */
export async function finalizeQuizResponses(
  db: admin.firestore.Firestore,
  sessionId: string,
  session: Record<string, unknown>,
  now: number
): Promise<number> {
  const content = await withQuizSessionContent(
    db.doc(`quiz_sessions/${sessionId}`),
    session
  );
  const meta = {
    questionIds: sessionQuestionIds(content.publicQuestions),
    completenessModel:
      typeof content.completenessModel === 'number'
        ? content.completenessModel
        : 0,
  };
  const docs = await listAllResponses(db, sessionId);
  const open = docs.filter((doc) => {
    const status: unknown = doc.data().status;
    return status === 'in-progress' || status === 'joined';
  });
  const results: Array<PromiseSettledResult<boolean>> = [];
  for (let i = 0; i < open.length; i += FINALIZE_CHUNK) {
    results.push(
      ...(await Promise.allSettled(
        open.slice(i, i + FINALIZE_CHUNK).map((doc) =>
          db.runTransaction(async (tx) => {
            const fresh = await tx.get(doc.ref);
            const update = fresh.exists
              ? buildQuizFinalizeUpdate(fresh.data() ?? {}, meta, now)
              : null;
            if (update) tx.update(doc.ref, withServerTurnIn(update, now));
            return update !== null;
          })
        )
      ))
    );
  }
  let count = 0;
  for (const result of results) {
    if (result.status === 'fulfilled') {
      if (result.value) count += 1;
    } else {
      logger.warn(
        '[controlSubAssignment] finalize failed',
        safeErr(result.reason)
      );
    }
  }
  return count;
}

/** Mirror of the teacher's Resume: writes made before the run goes active keep the idle sweep off paused students. */
async function refreshIdleResponses(
  db: admin.firestore.Firestore,
  sessionId: string,
  now: number
): Promise<void> {
  const cutoff = now - IDLE_REFRESH_CUTOFF_MS;
  const idle = (await listAllResponses(db, sessionId)).filter((doc) => {
    const data = doc.data();
    if (data.status !== 'in-progress' && data.status !== 'joined') return false;
    const last = timestampMillis(data.lastWriteAt);
    return last == null || last < cutoff;
  });
  const stamp = admin.firestore.Timestamp.fromMillis(now);
  for (let i = 0; i < idle.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    for (const doc of idle.slice(i, i + BATCH_LIMIT)) {
      batch.update(doc.ref, { lastWriteAt: stamp });
    }
    await batch.commit();
  }
}

export async function handleControlSubAssignment(
  db: admin.firestore.Firestore,
  caller: SubShareCaller | null,
  data: unknown,
  deps: SubControlDeps = liveSubControlDeps
): Promise<ControlSubAssignmentResult> {
  const { caller: sub, email } = verifySubCaller(caller ?? null);

  const input = (data ?? {}) as Partial<ControlSubAssignmentInput>;
  const shareId = shortId(input.shareId, 'shareId');
  const sessionId = shortId(input.sessionId, 'sessionId');
  const kind = input.kind as ControlKind;
  if (!CONTROLLABLE_KINDS.includes(kind)) {
    bad('That activity cannot be controlled from a share.');
  }
  const action = input.action as ControlAction;
  if (!ACTIONS.includes(action)) bad('action must be pause, resume or end.');
  if (action !== 'end' && kind !== 'quiz') {
    bad('Only a quiz can be paused and resumed.');
  }

  await requireSubLaunchEnabled(
    db,
    'Controlling an activity from a share is turned off.'
  );
  const { hostUid } = await verifySubShare(
    db,
    shareId,
    { email, uid: sub.uid },
    deps.now()
  );

  const sessionRef = db.doc(`${SESSIONS[kind]}/${sessionId}`);
  const snap = await sessionRef.get();
  const session = snap.data();
  if (!snap.exists || !session) denied('That run no longer exists.');
  // The teacher on the run and the teacher on the share must be the same
  // person, or a sub could reach another teacher's session by its id.
  if (session.teacherUid !== hostUid) {
    denied('That run does not belong to this share.');
  }
  const launchedBy = session.launchedBy as { shareId?: unknown } | undefined;
  if (launchedBy?.shareId !== shareId) {
    denied('That run was not started from this share.');
  }
  const monitors = Array.isArray(session.subMonitorUids)
    ? session.subMonitorUids
    : [];
  if (!monitors.includes(sub.uid)) {
    denied('Only the substitute who started a run can control it.');
  }
  const until =
    typeof session.subMonitorUntil === 'number' ? session.subMonitorUntil : 0;
  if (deps.now() >= until) denied('Your time on that run has ended.');

  const now = deps.now();
  // Ending twice is the same end; pausing something already over is not.
  const over =
    session.status === 'ended' ||
    (kind === 'guidedLearning' &&
      typeof session.closeAt === 'number' &&
      session.closeAt <= now);
  if (over && action !== 'end') denied('That run has already ended.');
  if (over) return { state: 'ended' };
  const patches = controlPatches(kind, action, now);
  // A repeat pause keeps the open pause's start but still repairs the assignment.
  const repeatPause =
    action === 'pause' &&
    session.status === 'paused' &&
    hasOpenPause(session.pauseSpans, session.pausedAt);
  if (repeatPause) delete patches.session.pausedAt;
  if (kind === 'quiz' && action === 'resume') {
    if (session.status === 'paused') {
      await refreshIdleResponses(db, sessionId, now);
    }
    const spans =
      session.status === 'paused'
        ? appendPauseSpan(session.pauseSpans, session.pausedAt, now)
        : null;
    if (spans) patches.session.pauseSpans = spans;
  }
  // An ended quiz drops its live answer reveals, since students can read the session doc.
  if (kind === 'quiz' && action === 'end') {
    patches.session.revealedAnswers = admin.firestore.FieldValue.delete();
  }
  const batch = db.batch();
  // A repeat pause writes only if no Resume landed since the read, so its kept pausedAt is still open.
  if (repeatPause && snap.updateTime) {
    batch.update(sessionRef, patches.session, {
      lastUpdateTime: snap.updateTime,
    });
  } else {
    batch.update(sessionRef, patches.session);
  }
  batch.update(
    db.doc(`users/${hostUid}/${ASSIGNMENTS[kind]}/${sessionId}`),
    patches.assignment
  );
  try {
    await batch.commit();
  } catch (err) {
    if (repeatPause && (err as { code?: unknown }).code === 9) {
      throw new HttpsError(
        'failed-precondition',
        'That run just changed. Try again.'
      );
    }
    throw err;
  }

  // With the server turn-in preview the queue turns work in after the write grace, as for the teacher's End.
  if (
    kind === 'quiz' &&
    action === 'end' &&
    !(await deps.serverTurnIn(db, hostUid))
  ) {
    await finalizeQuizResponses(db, sessionId, session, now);
  }

  return { state: patches.state };
}

export const controlSubAssignmentV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 120,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    return handleControlSubAssignment(
      admin.firestore(),
      request.auth
        ? {
            uid: request.auth.uid,
            email: request.auth.token.email ?? null,
            emailVerified: request.auth.token.email_verified === true,
            anonymous:
              request.auth.token.firebase?.sign_in_provider === 'anonymous',
            studentRole: request.auth.token.studentRole === true,
          }
        : null,
      request.data
    );
  }
);
