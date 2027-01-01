import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { activePlcMemberUids } from './plcActiveMembers';
import {
  clearRecomputeFailures,
  recomputeOnePlcAssessment,
} from './recomputePlcAssessments';
import { CLASS_LIST_SECRETS } from './flashcardRemovedClass';
import { CLASSLINK_FUNCTION_TIMEOUT_SECONDS } from './classlinkShared';
import { asString } from './utils/guards';
import { isDocId } from './utils/ids';
import type { AssessmentKind } from './plcAssessmentMath';

type Firestore = admin.firestore.Firestore;

export interface LinkedSession {
  kind: AssessmentKind;
  plcId: string;
  syncGroupId: string;
  quizId: string;
  quizTitle: string;
  teacherUid: string;
  status: string;
  scorePublishedAt: number | null;
}

export function parseLinkedSession(raw: unknown): LinkedSession | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const plcId = asString(r.plcId);
  const syncGroupId = asString(r.syncGroupId);
  if (!isDocId(plcId) || !isDocId(syncGroupId)) return null;
  return {
    kind: 'quiz',
    plcId,
    syncGroupId,
    quizId: asString(r.quizId),
    quizTitle: asString(r.quizTitle),
    teacherUid: asString(r.teacherUid),
    status: asString(r.status),
    scorePublishedAt:
      typeof r.scorePublishedAt === 'number' ? r.scorePublishedAt : null,
  };
}

export function parseLinkedVideoSession(raw: unknown): LinkedSession | null {
  const linked = parseLinkedSession(raw);
  if (!linked) return null;
  const r = raw as Record<string, unknown>;
  return {
    ...linked,
    kind: 'video-activity',
    quizId: asString(r.activityId),
    quizTitle: asString(r.activityTitle) || asString(r.assignmentName),
  };
}

export function parseLinkedFlashcardSession(
  raw: unknown
): LinkedSession | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const plcId = asString(r.plcId);
  const syncGroupId = asString(r.syncGroupId);
  if (!isDocId(plcId) || !isDocId(syncGroupId) || r.kind !== 'check')
    return null;
  return {
    kind: 'flashcard-check',
    plcId,
    syncGroupId,
    quizId: asString(r.setId),
    quizTitle: asString(r.title),
    teacherUid: asString(r.teacherUid),
    status: asString(r.status),
    scorePublishedAt: null,
  };
}

interface LiveAssessment {
  id: string;
  dirtyAt: unknown;
}

async function findLiveAssessment(
  db: Firestore,
  plcId: string,
  syncGroupId: string
): Promise<LiveAssessment | null> {
  const snap = await db
    .collection('plcs')
    .doc(plcId)
    .collection('assessments')
    .where('syncGroupId', '==', syncGroupId)
    .get();
  const live = snap.docs
    .filter((d) => d.data().deletedAt == null)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (live.length === 0) return null;
  return { id: live[0].id, dirtyAt: live[0].data().dirtyAt ?? null };
}

function isAlreadyExists(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown };
  return (
    e?.code === 6 ||
    e?.code === 'already-exists' ||
    (typeof e?.message === 'string' && e.message.includes('ALREADY_EXISTS'))
  );
}

async function createAssessment(
  db: Firestore,
  plcId: string,
  syncGroupId: string,
  session: LinkedSession,
  now: number
): Promise<{
  id: string;
  created: boolean;
  needsDirty: boolean;
  dirtyAt: unknown;
} | null> {
  const plcSnap = await db.collection('plcs').doc(plcId).get();
  if (!activePlcMemberUids(plcSnap.data()).has(session.teacherUid)) return null;
  const ref = db
    .collection('plcs')
    .doc(plcId)
    .collection('assessments')
    .doc(syncGroupId);
  try {
    await ref.create({
      id: syncGroupId,
      title: session.quizTitle || 'Untitled assessment',
      kind: session.kind,
      syncGroupId,
      status: 'active',
      createdBy: session.teacherUid,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      ...(session.kind === 'quiz' ? { sourceQuizId: session.quizId } : {}),
      dirtyAt: now,
    });
    return { id: syncGroupId, created: true, needsDirty: false, dirtyAt: now };
  } catch (err) {
    if (!isAlreadyExists(err)) throw err;
    const raced = await findLiveAssessment(db, plcId, syncGroupId);
    return {
      id: raced?.id ?? syncGroupId,
      created: false,
      needsDirty: !!raced,
      dirtyAt: raced?.dirtyAt ?? null,
    };
  }
}

export async function ensureAssessment(
  db: Firestore,
  plcId: string,
  syncGroupId: string,
  session: LinkedSession,
  now: number = Date.now()
): Promise<{ id: string; created: boolean } | null> {
  const existing = await findLiveAssessment(db, plcId, syncGroupId);
  if (existing) return { id: existing.id, created: false };
  const made = await createAssessment(db, plcId, syncGroupId, session, now);
  return made && { id: made.id, created: made.created };
}

function nextDirtyAt(prev: unknown, now: number): number {
  return typeof prev === 'number' && prev >= now ? prev + 1 : now;
}

export function markIsPending(prev: unknown): boolean {
  return typeof prev === 'number' && prev > 0;
}

async function setDirtyAt(
  db: Firestore,
  plcId: string,
  assessmentId: string,
  prev: unknown,
  now: number
): Promise<void> {
  if (markIsPending(prev)) return;
  await db
    .collection('plcs')
    .doc(plcId)
    .collection('assessments')
    .doc(assessmentId)
    .update({ dirtyAt: nextDirtyAt(prev, now) });
}

export async function markDirty(
  db: Firestore,
  plcId: string,
  syncGroupId: string,
  session: LinkedSession,
  now: number = Date.now()
): Promise<string | null> {
  const existing = await findLiveAssessment(db, plcId, syncGroupId);
  if (existing) {
    await setDirtyAt(db, plcId, existing.id, existing.dirtyAt, now);
    return existing.id;
  }
  const made = await createAssessment(db, plcId, syncGroupId, session, now);
  if (!made) return null;
  if (made.needsDirty) await setDirtyAt(db, plcId, made.id, made.dirtyAt, now);
  return made.id;
}

interface Change {
  before: { exists: boolean; data: () => Record<string, unknown> | undefined };
  after: { exists: boolean; data: () => Record<string, unknown> | undefined };
}

function responseNeedsRecheck(change: Change, video: boolean): boolean {
  if (!change.before.exists || !change.after.exists) return true;
  const b = change.before.data() ?? {};
  const a = change.after.data() ?? {};
  const done = video ? a.completedAt != null : a.status === 'completed';
  if (
    (video
      ? (b.completedAt ?? null) !== (a.completedAt ?? null)
      : b.status !== a.status) ||
    b.score !== a.score
  )
    return true;
  return (
    done &&
    (JSON.stringify(b.answers) !== JSON.stringify(a.answers) ||
      JSON.stringify(b.grading) !== JSON.stringify(a.grading) ||
      JSON.stringify(b.countedChoices) !== JSON.stringify(a.countedChoices))
  );
}

export async function handleResponseWrite(
  db: Firestore,
  sessionId: string,
  change: Change | undefined,
  video = false
): Promise<void> {
  if (!change || !responseNeedsRecheck(change, video)) return;
  await markLinkedSessionDirty(db, sessionId, video);
}

export async function handleGradeDocWrite(
  db: Firestore,
  sessionId: string,
  change: Change | undefined,
  video = false
): Promise<void> {
  if (!change) return;
  const b = change.before.exists ? change.before.data() : undefined;
  const a = change.after.exists ? change.after.data() : undefined;
  if (JSON.stringify(b) === JSON.stringify(a)) return;
  await markLinkedSessionDirty(db, sessionId, video);
}

export async function markLinkedSessionDirty(
  db: Firestore,
  sessionId: string,
  video: boolean
): Promise<void> {
  try {
    const sessionSnap = await db
      .collection(video ? 'video_activity_sessions' : 'quiz_sessions')
      .doc(sessionId)
      .get();
    const session = (video ? parseLinkedVideoSession : parseLinkedSession)(
      sessionSnap.data()
    );
    if (!session) return;
    await markDirty(db, session.plcId, session.syncGroupId, session);
  } catch (err) {
    logger.error('markPlcAssessmentDirty: response handler failed', {
      sessionId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

function flashcardSubmissionChanged(change: Change): boolean {
  const b = change.before.exists ? (change.before.data() ?? {}) : {};
  const a = change.after.exists ? (change.after.data() ?? {}) : {};
  return (
    (b.submittedAt ?? null) !== (a.submittedAt ?? null) ||
    (b.score ?? null) !== (a.score ?? null) ||
    (b.submittedAt != null &&
      JSON.stringify(b.answerLog) !== JSON.stringify(a.answerLog))
  );
}

export async function handleFlashcardProgressWrite(
  db: Firestore,
  sessionId: string,
  change: Change | undefined
): Promise<void> {
  if (!change || !flashcardSubmissionChanged(change)) return;
  try {
    const sessionSnap = await db
      .collection('flashcard_sessions')
      .doc(sessionId)
      .get();
    const session = parseLinkedFlashcardSession(sessionSnap.data());
    if (!session) return;
    await markDirty(db, session.plcId, session.syncGroupId, session);
  } catch (err) {
    logger.error('markPlcAssessmentDirty: flashcard progress handler failed', {
      sessionId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function handleFlashcardSetWrite(
  db: Firestore,
  uid: string,
  setId: string,
  change: Change | undefined
): Promise<void> {
  if (!change) return;
  const before = change.before.exists ? change.before.data()?.targets : null;
  const after = change.after.exists ? change.after.data()?.targets : null;
  if (JSON.stringify(before ?? null) === JSON.stringify(after ?? null)) return;
  try {
    const sessionsSnap = await db
      .collection('flashcard_sessions')
      .where('teacherUid', '==', uid)
      .where('setId', '==', setId)
      .get();
    const seen = new Set<string>();
    for (const doc of sessionsSnap.docs) {
      const session = parseLinkedFlashcardSession(doc.data());
      if (!session || seen.has(pairKey(session))) continue;
      seen.add(pairKey(session));
      const live = await findLiveAssessment(
        db,
        session.plcId,
        session.syncGroupId
      );
      if (live)
        await setDirtyAt(db, session.plcId, live.id, live.dirtyAt, Date.now());
    }
  } catch (err) {
    logger.error('markPlcAssessmentDirty: flashcard set handler failed', {
      uid,
      setId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

function questionTargetsKey(raw: unknown): string {
  const questions: unknown[] = Array.isArray(raw) ? raw : [];
  return questions
    .map((q) => {
      const question = (q ?? {}) as { id?: unknown; targets?: unknown };
      const targets: unknown[] = Array.isArray(question.targets)
        ? question.targets
        : [];
      const ids = targets
        .map((t) => asString((t as { id?: unknown } | null)?.id))
        .sort();
      return ids.length ? `${asString(question.id)}=${ids.join(',')}` : '';
    })
    .filter(Boolean)
    .sort()
    .join('|');
}

export async function handleSyncedQuizWrite(
  db: Firestore,
  groupId: string,
  change: Change | undefined
): Promise<void> {
  if (!change?.before.exists || !change.after.exists) return;
  if (
    questionTargetsKey(change.before.data()?.questions) ===
    questionTargetsKey(change.after.data()?.questions)
  ) {
    return;
  }
  const sessions = await db
    .collection('quiz_sessions')
    .where('syncGroupId', '==', groupId)
    .select('plcId')
    .get();
  const plcIds = new Set(
    sessions.docs.map((d) => asString(d.data().plcId)).filter(isDocId)
  );
  for (const plcId of plcIds) {
    try {
      const existing = await findLiveAssessment(db, plcId, groupId);
      if (!existing) continue;
      await setDirtyAt(db, plcId, existing.id, existing.dirtyAt, Date.now());
    } catch (err) {
      logger.error('markPlcAssessmentDirty: shared quiz handler failed', {
        plcId,
        syncGroupId: groupId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

function pairKey(s: LinkedSession): string {
  return `${s.plcId}\0${s.syncGroupId}`;
}

export async function handleSessionWrite(
  db: Firestore,
  sessionId: string,
  change: Change | undefined,
  parse: (raw: unknown) => LinkedSession | null = parseLinkedSession
): Promise<void> {
  if (!change) return;
  const before = change.before.exists ? parse(change.before.data()) : null;
  const after = change.after.exists ? parse(change.after.data()) : null;
  if (!before && !after) return;

  const beforeStatus = change.before.exists
    ? asString(change.before.data()?.status)
    : '';
  const afterStatus = change.after.exists
    ? asString(change.after.data()?.status)
    : '';
  const immediate =
    (before?.scorePublishedAt ?? null) !== (after?.scorePublishedAt ?? null) ||
    (beforeStatus !== 'ended' && afterStatus === 'ended') ||
    (before?.plcId ?? null) !== (after?.plcId ?? null);

  const pairs = new Map<string, { session: LinkedSession; create: boolean }>();
  if (before) pairs.set(pairKey(before), { session: before, create: false });
  if (after) pairs.set(pairKey(after), { session: after, create: true });

  for (const { session, create } of pairs.values()) {
    try {
      let assessmentId: string | null;
      if (create) {
        assessmentId = await markDirty(
          db,
          session.plcId,
          session.syncGroupId,
          session
        );
      } else {
        const existing = await findLiveAssessment(
          db,
          session.plcId,
          session.syncGroupId
        );
        assessmentId = existing?.id ?? null;
        if (existing) {
          await setDirtyAt(
            db,
            session.plcId,
            existing.id,
            existing.dirtyAt,
            Date.now()
          );
        }
      }
      if (immediate && assessmentId) {
        await recomputeOnePlcAssessment(db, session.plcId, assessmentId);
        await clearRecomputeFailures(db, session.plcId, assessmentId).catch(
          (err: unknown) =>
            logger.warn('markPlcAssessmentDirty: could not clear attempts', {
              plcId: session.plcId,
              assessmentId,
              error: err instanceof Error ? err.message : String(err),
            })
        );
      }
    } catch (err) {
      logger.error('markPlcAssessmentDirty: session handler failed', {
        sessionId,
        plcId: session.plcId,
        syncGroupId: session.syncGroupId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

export const markPlcAssessmentDirtyOnSession = onDocumentWritten(
  {
    document: 'quiz_sessions/{sessionId}',
    memory: '256MiB',
    maxInstances: 10,
  },
  async (event) => {
    await handleSessionWrite(
      admin.firestore(),
      event.params.sessionId,
      event.data
    );
  }
);

export const markPlcAssessmentDirtyOnQuizGrade = onDocumentWritten(
  {
    document: 'quiz_sessions/{sessionId}/grades/{responseKey}',
    memory: '256MiB',
    maxInstances: 10,
  },
  async (event) => {
    await handleGradeDocWrite(
      admin.firestore(),
      event.params.sessionId,
      event.data
    );
  }
);

export const markPlcAssessmentDirtyOnVideoGrade = onDocumentWritten(
  {
    document: 'video_activity_sessions/{sessionId}/grades/{responseKey}',
    memory: '256MiB',
    maxInstances: 10,
  },
  async (event) => {
    await handleGradeDocWrite(
      admin.firestore(),
      event.params.sessionId,
      event.data,
      true
    );
  }
);

export const markPlcAssessmentDirtyOnVideoSession = onDocumentWritten(
  {
    document: 'video_activity_sessions/{sessionId}',
    memory: '256MiB',
    maxInstances: 10,
  },
  async (event) => {
    await handleSessionWrite(
      admin.firestore(),
      event.params.sessionId,
      event.data,
      parseLinkedVideoSession
    );
  }
);

export const markPlcAssessmentDirtyOnVideoResponse = onDocumentWritten(
  {
    document: 'video_activity_sessions/{sessionId}/responses/{responseKey}',
    memory: '256MiB',
    maxInstances: 10,
  },
  async (event) => {
    await handleResponseWrite(
      admin.firestore(),
      event.params.sessionId,
      event.data,
      true
    );
  }
);

export const markPlcAssessmentDirtyOnFlashcardSession = onDocumentWritten(
  {
    document: 'flashcard_sessions/{sessionId}',
    memory: '256MiB',
    maxInstances: 10,
    secrets: CLASS_LIST_SECRETS,
    timeoutSeconds: CLASSLINK_FUNCTION_TIMEOUT_SECONDS,
  },
  async (event) => {
    await handleSessionWrite(
      admin.firestore(),
      event.params.sessionId,
      event.data,
      parseLinkedFlashcardSession
    );
  }
);

export const markPlcAssessmentDirtyOnFlashcardProgress = onDocumentWritten(
  {
    document: 'flashcard_sessions/{sessionId}/progress/{studentUid}',
    memory: '256MiB',
    maxInstances: 10,
  },
  async (event) => {
    await handleFlashcardProgressWrite(
      admin.firestore(),
      event.params.sessionId,
      event.data
    );
  }
);

export const markPlcAssessmentDirtyOnFlashcardSet = onDocumentWritten(
  {
    document: 'users/{uid}/flashcard_sets/{setId}',
    memory: '256MiB',
    maxInstances: 10,
  },
  async (event) => {
    await handleFlashcardSetWrite(
      admin.firestore(),
      event.params.uid,
      event.params.setId,
      event.data
    );
  }
);

export const markPlcAssessmentDirtyOnSyncedQuiz = onDocumentWritten(
  {
    document: 'synced_quizzes/{groupId}',
    memory: '256MiB',
    maxInstances: 10,
  },
  async (event) => {
    await handleSyncedQuizWrite(
      admin.firestore(),
      event.params.groupId,
      event.data
    );
  }
);
