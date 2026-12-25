import { HttpsError, onCall } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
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
import {
  liveEventPatch,
  parseLiveEvent,
  resolveLiveEvent,
  type LiveEvent,
} from './subLivePacing';
import { hostHasLiveLaunch, liveHostHasFeature } from './subHostFeature';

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

const RESPONSE_PAGE = 400;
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
  sessionId: string;
  kind: ControlKind;
  action: ControlAction | 'live';
  event?: unknown;
}

export interface ControlSubAssignmentResult {
  state: ControlState;
}

export interface SubControlDeps {
  now: () => number;
  hostHasFeature?: (
    db: admin.firestore.Firestore,
    hostUid: string,
    featureId: string
  ) => Promise<boolean>;
}

export const liveSubControlDeps: SubControlDeps = {
  now: () => Date.now(),
  hostHasFeature: liveHostHasFeature,
};

export interface SubLiveStatusInput {
  shareId: string;
  kind: 'videoActivity';
  action: 'live-status';
  itemId: string;
}

export interface SubLiveStatusResult {
  liveLaunch: boolean;
  openSessionId: string | null;
}

const LIVE_STATUS_SCAN = 20;

export async function handleSubLiveStatus(
  db: admin.firestore.Firestore,
  caller: SubShareCaller | null,
  data: unknown,
  deps: SubControlDeps = liveSubControlDeps
): Promise<SubLiveStatusResult> {
  const { caller: sub, email } = verifySubCaller(caller ?? null);
  const input = (data ?? {}) as Partial<SubLiveStatusInput>;
  const shareId = shortId(input.shareId, 'shareId');
  const itemId = shortId(input.itemId, 'itemId');
  if (input.kind !== 'videoActivity') {
    bad('Only a video activity runs live.');
  }
  await requireSubLaunchEnabled(
    db,
    'Starting an activity from a share is turned off.'
  );
  const now = deps.now();
  const { hostUid } = await verifySubShare(
    db,
    shareId,
    { email, uid: sub.uid },
    now
  );
  const hasFeature = deps.hostHasFeature;
  const liveLaunch = hasFeature
    ? await hostHasLiveLaunch((featureId) => hasFeature(db, hostUid, featureId))
    : false;
  if (!liveLaunch) return { liveLaunch, openSessionId: null };
  const runs = await db
    .collection(SESSIONS.videoActivity)
    .where('launchedBy.shareId', '==', shareId)
    .where('activityId', '==', itemId)
    .where('subMonitorUids', 'array-contains', sub.uid)
    .limit(LIVE_STATUS_SCAN)
    .get();
  const open = runs.docs
    .map((doc) => ({ id: doc.id, data: doc.data() }))
    .filter(
      ({ data: run }) =>
        run.teacherUid === hostUid &&
        run.sessionMode === 'teacher' &&
        run.status !== 'ended' &&
        typeof run.subMonitorUntil === 'number' &&
        run.subMonitorUntil > now
    )
    .sort(
      (a, b) =>
        (typeof b.data.createdAt === 'number' ? b.data.createdAt : 0) -
        (typeof a.data.createdAt === 'number' ? a.data.createdAt : 0)
    );
  return { liveLaunch, openSessionId: open[0]?.id ?? null };
}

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
      .limit(RESPONSE_PAGE);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    out.push(...snap.docs);
    if (snap.docs.length < RESPONSE_PAGE) return out;
    last = snap.docs[snap.docs.length - 1];
  }
}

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

async function applyLiveEvent(
  db: admin.firestore.Firestore,
  hostUid: string,
  sessionId: string,
  event: LiveEvent,
  now: number
): Promise<ControlSubAssignmentResult> {
  const patch = liveEventPatch(event, now, {
    arrayUnion: (...values) => admin.firestore.FieldValue.arrayUnion(...values),
    arrayRemove: (...values) =>
      admin.firestore.FieldValue.arrayRemove(...values),
  });
  if (!patch) return { state: 'active' };
  const batch = db.batch();
  batch.update(db.doc(`${SESSIONS.videoActivity}/${sessionId}`), patch);
  if (event.type === 'end') {
    batch.update(
      db.doc(`users/${hostUid}/${ASSIGNMENTS.videoActivity}/${sessionId}`),
      controlPatches('videoActivity', 'end', now).assignment
    );
  }
  await batch.commit();
  return { state: event.type === 'end' ? 'ended' : 'active' };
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
  let liveEvent: LiveEvent | null = null;
  if (input.action === 'live') {
    if (kind !== 'videoActivity') bad('Only a video activity runs live.');
    liveEvent = parseLiveEvent(input.event);
  }
  const action = (liveEvent ? 'end' : input.action) as ControlAction;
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
  const over =
    session.status === 'ended' ||
    (kind === 'guidedLearning' &&
      typeof session.closeAt === 'number' &&
      session.closeAt <= now);
  const liveRun = kind === 'videoActivity' && session.sessionMode === 'teacher';
  if (liveEvent && !liveRun) denied('That run is not live.');
  if (liveRun && !liveEvent && action === 'end') {
    const live = session.live as { playheadSeconds?: unknown } | undefined;
    liveEvent = {
      type: 'end',
      playheadSeconds:
        typeof live?.playheadSeconds === 'number' ? live.playheadSeconds : 0,
    };
  }
  if (liveEvent) {
    if (over && liveEvent.type !== 'end') {
      denied('That run has already ended.');
    }
    if (over) return { state: 'ended' };
    const needsKey =
      liveEvent.type === 'open' ||
      liveEvent.type === 'skip' ||
      liveEvent.type === 'reveal';
    const keyQuestions: unknown = needsKey
      ? (
          await db
            .doc(`${SESSIONS.videoActivity}/${sessionId}/key/answers`)
            .get()
        ).data()?.questions
      : [];
    const resolved = resolveLiveEvent(
      liveEvent,
      keyQuestions,
      (session.live as { currentQuestionId?: unknown } | undefined)
        ?.currentQuestionId
    );
    return applyLiveEvent(db, hostUid, sessionId, resolved, now);
  }
  if (over && action !== 'end') denied('That run has already ended.');
  if (over) return { state: 'ended' };
  const patches = controlPatches(kind, action, now);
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
  if (kind === 'quiz' && action === 'end') {
    patches.session.revealedAnswers = admin.firestore.FieldValue.delete();
  }
  const batch = db.batch();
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
    const statusOnly =
      (request.data as { action?: unknown } | null)?.action === 'live-status';
    const handle = statusOnly
      ? handleSubLiveStatus
      : handleControlSubAssignment;
    return handle(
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
