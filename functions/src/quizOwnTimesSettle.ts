import { logger } from 'firebase-functions';
import * as admin from './firebaseAdmin';
import { settleHeldQuiz } from './endHeldRuns';
import { allClassesClosed, type PassHold } from './heldPasses';
import {
  hasOwnTimesMark,
  ownTimesChanges,
  type PassMoves,
} from './quizOwnTimes';
import { writePassChanges } from './quizPassWrites';
import { withQuizStudentTimes } from './quizStudentTimes';
import { safeErr } from './safeLog';

type Firestore = admin.firestore.Firestore;

export const OWN_TIME_CHECKS = 'quiz_own_time_checks';
export const MAX_CHECKS_PER_RUN = 100;
export const CHECK_GIVE_UP_MS = 7 * 24 * 60 * 60_000;

type Doc = Record<string, unknown>;

export const dueSooner = (at: number, check: Doc | undefined): boolean =>
  typeof check?.dueAt !== 'number' || at < check.dueAt;

export async function settleOwnTimes(
  db: Firestore,
  sessionId: string,
  now: () => number = Date.now,
  moves?: PassMoves
): Promise<void> {
  const sessionRef = db.collection('quiz_sessions').doc(sessionId);
  const checkRef = db.collection(OWN_TIME_CHECKS).doc(sessionId);
  const holdIsOver = await db.runTransaction(async (tx) => {
    const stored = (await tx.get(sessionRef)).data();
    const session =
      stored && (await withQuizStudentTimes(sessionRef, stored, tx));
    const checkDoc = (await tx.get(checkRef)).data();
    const at = now();
    const teacherUid: unknown = session?.teacherUid;
    const assignmentRef =
      typeof teacherUid === 'string' && teacherUid
        ? db
            .collection('users')
            .doc(teacherUid)
            .collection('quiz_assignments')
            .doc(sessionId)
        : null;
    const assignment = assignmentRef
      ? (await tx.get(assignmentRef)).data()
      : undefined;
    const changes = ownTimesChanges(session, assignment, at, moves);
    if (changes && assignmentRef)
      await writePassChanges(
        tx,
        sessionRef,
        assignmentRef,
        session?.reopenedFor,
        changes
      );
    const checkAt = changes?.checkAt ?? null;
    if (checkAt === null) {
      if (checkDoc) tx.delete(checkRef);
    } else if (checkDoc?.dueAt !== checkAt)
      tx.set(checkRef, { dueAt: checkAt });
    if (!changes || !session) return false;
    const hold = changes.hold ?? (session.passHold as PassHold | undefined);
    return (
      !!hold && hold.until <= at && allClassesClosed(session.periodAccess, at)
    );
  });
  if (holdIsOver) await settleHeldQuiz(db, sessionRef);
}

export async function settleBeforeTurnIn(
  db: Firestore,
  sessionId: string,
  now: number
): Promise<void> {
  const check = (
    await db.collection(OWN_TIME_CHECKS).doc(sessionId).get()
  ).data();
  const checkIsDue =
    !!check && !(typeof check.dueAt === 'number' && check.dueAt > now);
  if (!checkIsDue) {
    const sessionRef = db.collection('quiz_sessions').doc(sessionId);
    const session = (await sessionRef.get()).data();
    if (
      !session ||
      !hasOwnTimesMark(await withQuizStudentTimes(sessionRef, session))
    )
      return;
  }
  await settleOwnTimes(db, sessionId, () => now);
}

async function checkFailed(
  check: admin.firestore.QueryDocumentSnapshot,
  now: number
): Promise<void> {
  const since: unknown = check.get('failingSince');
  const failingSince = typeof since === 'number' ? since : now;
  const gaveUp = now - failingSince > CHECK_GIVE_UP_MS;
  if (gaveUp)
    logger.error('[quizOwnTimes] gave up on a check', { sessionId: check.id });
  await check.ref
    .update(
      {
        failingSince,
        dueAt: gaveUp ? admin.firestore.FieldValue.delete() : now,
      },
      { lastUpdateTime: check.updateTime }
    )
    .catch(() => undefined);
}

export async function runOwnTimeChecks(
  db: Firestore,
  now: number
): Promise<{ checked: number; failed: number }> {
  const due = await db
    .collection(OWN_TIME_CHECKS)
    .where('dueAt', '<=', now)
    .orderBy('dueAt', 'asc')
    .limit(MAX_CHECKS_PER_RUN)
    .get();
  const result = { checked: 0, failed: 0 };
  for (const check of due.docs) {
    try {
      await settleOwnTimes(db, check.id, () => now);
      result.checked++;
    } catch (err) {
      result.failed++;
      logger.warn('[quizOwnTimes] check failed', {
        sessionId: check.id,
        err: safeErr(err),
      });
      await checkFailed(check, now);
    }
  }
  return result;
}
