import type * as admin from './firebaseAdmin';
import { withQuizStudentTimes } from './quizStudentTimes';
import {
  modifiedLevelDocId,
  QUIZ_MODIFIED_COLLECTION,
  withModifiedParts,
  type ModifiedLevelDoc,
  type ServedLevelledQuestion,
} from './shared/quizModifiedLevelDocs';

export const QUIZ_CONTENT_FIELDS = [
  'publicQuestions',
  'stimuli',
  'readAloudTextByStimulusId',
] as const;

async function withInlineContent<T extends Record<string, unknown>>(
  sessionRef: admin.firestore.DocumentReference,
  data: T
): Promise<T> {
  if (data.questionsInContent !== true) return data;
  const snap = await sessionRef.collection('content').doc('questions').get();
  const content = snap.data() ?? {};
  const out: Record<string, unknown> = { ...data };
  for (const field of QUIZ_CONTENT_FIELDS) {
    if (field in content) out[field] = content[field];
  }
  return out as T;
}

export async function withQuizSessionContent<T extends Record<string, unknown>>(
  sessionRef: admin.firestore.DocumentReference,
  session: T,
  timesOf: 'everyone' | 'nobody' | { uid: string } = 'everyone'
): Promise<T> {
  const data =
    timesOf === 'nobody'
      ? session
      : await withQuizStudentTimes(
          sessionRef,
          session,
          undefined,
          timesOf === 'everyone' ? undefined : timesOf.uid
        );
  const readLevel = async (level: 1 | 2) =>
    (
      await sessionRef
        .collection(QUIZ_MODIFIED_COLLECTION)
        .doc(modifiedLevelDocId(level))
        .get()
    ).data() as ModifiedLevelDoc | undefined;
  if (data.modifiedHidden !== true) return withInlineContent(sessionRef, data);
  const [full, level1, level2] = await Promise.all([
    withInlineContent(sessionRef, data),
    readLevel(1),
    readLevel(2),
  ]);
  if (!Array.isArray(full.publicQuestions)) return full;
  return {
    ...full,
    publicQuestions: withModifiedParts(
      full.publicQuestions as ServedLevelledQuestion[],
      { 1: level1, 2: level2 }
    ),
  };
}

export const PERIOD_WINDOW_GRACE_MS = 120_000;

interface PeriodWindow {
  state?: unknown;
  openAt?: unknown;
  closeAt?: unknown;
}

export function passActive(
  session: Record<string, unknown>,
  uid: string,
  nowMs: number
): boolean {
  const until = (
    session.studentAccess as Record<string, unknown> | undefined
  )?.[uid];
  if (typeof until !== 'number' || until <= nowMs) return false;
  const from = (
    session.studentAccessFrom as Record<string, unknown> | undefined
  )?.[uid];
  return typeof from !== 'number' || from <= nowMs;
}

export function setTimeStart(
  session: Record<string, unknown>,
  uid: string,
  nowMs: number,
  withinMs: number
): number | null {
  const until = (
    session.studentAccess as Record<string, unknown> | undefined
  )?.[uid];
  const from = (
    session.studentAccessFrom as Record<string, unknown> | undefined
  )?.[uid];
  if (typeof from !== 'number' || typeof until !== 'number') return null;
  if (until <= nowMs || until <= from) return null;
  return nowMs < Math.max(from + withinMs, until) ? from : null;
}

export function isStudentPaused(
  session: Record<string, unknown>,
  uid: string,
  nowMs: number
): boolean {
  const at = (session.pausedStudents as Record<string, unknown> | undefined)?.[
    uid
  ];
  return typeof at === 'number' && at <= nowMs - 15_000;
}

export function isPeriodFrozen(
  session: Record<string, unknown>,
  response: Record<string, unknown>,
  nowMs: number
): boolean {
  const pa = session.periodAccess as Record<string, PeriodWindow> | undefined;
  if (!pa || typeof pa !== 'object') return false;
  const uid =
    typeof response.studentUid === 'string' ? response.studentUid : '';
  if (passActive(session, uid, nowMs)) return false;
  const ownTimes = session.studentOwnTimes as
    Record<string, { openAt?: unknown } | undefined> | undefined;
  const ownOpenAt = ownTimes?.[uid]?.openAt;
  if (
    typeof ownOpenAt === 'number' &&
    nowMs < ownOpenAt - PERIOD_WINDOW_GRACE_MS
  )
    return true;
  const p = typeof response.classId === 'string' ? pa[response.classId] : null;
  if (!p || p.state !== 'open') return true;
  if (typeof p.openAt === 'number' && nowMs < p.openAt - PERIOD_WINDOW_GRACE_MS)
    return true;
  if (
    typeof p.closeAt === 'number' &&
    nowMs >= p.closeAt + PERIOD_WINDOW_GRACE_MS
  )
    return true;
  return false;
}
