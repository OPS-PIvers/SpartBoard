import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { settleHeldQuiz } from './endHeldRuns';
import { allClassesClosed, type PassHold } from './heldPasses';
import { classChangeOwnTimes } from './quizOwnTimes';
import { writePassChanges } from './quizPassWrites';

type Doc = Record<string, unknown>;

const MAX_EVENT_AGE_MS = 24 * 60 * 60_000;
const WATCHED = [
  'periodAccess',
  'passHold',
  'status',
  'dueAt',
  'dueLocks',
] as const;

const hasEntries = (raw: unknown): boolean =>
  typeof raw === 'object' && raw !== null && Object.keys(raw).length > 0;

const appliesTo = (session: Doc | undefined): session is Doc =>
  !!session &&
  hasEntries(session.studentOwnTimes) &&
  hasEntries(session.periodAccess) &&
  session.studentTimes !== true &&
  session.status !== 'ended';

export async function handleQuizClassChange(
  db: admin.firestore.Firestore,
  sessionId: string,
  before: Doc | undefined,
  after: Doc | undefined,
  now: () => number = Date.now
): Promise<void> {
  if (!appliesTo(after)) return;
  if (
    WATCHED.every(
      (f) =>
        JSON.stringify(before?.[f] ?? null) === JSON.stringify(after[f] ?? null)
    )
  )
    return;
  const sessionRef = db.collection('quiz_sessions').doc(sessionId);
  const holdIsOver = await db.runTransaction(async (tx) => {
    const session = (await tx.get(sessionRef)).data();
    if (!appliesTo(session)) return false;
    const { teacherUid } = session;
    if (typeof teacherUid !== 'string' || !teacherUid) return false;
    const assignmentRef = db
      .collection('users')
      .doc(teacherUid)
      .collection('quiz_assignments')
      .doc(sessionId);
    const assignment = (await tx.get(assignmentRef)).data();
    if (!hasEntries(assignment?.ownTimesByStudentUid)) return false;
    const { closeAt } = assignment as Doc;
    const at = now();
    const changes = classChangeOwnTimes({
      session,
      stored: assignment?.ownTimesByStudentUid as Doc,
      runCloseAt: typeof closeAt === 'number' ? closeAt : null,
      now: at,
    });
    await writePassChanges(
      tx,
      sessionRef,
      assignmentRef,
      session.reopenedFor,
      changes
    );
    const hold = changes.hold ?? (session.passHold as PassHold | undefined);
    return (
      !!hold && hold.until <= at && allClassesClosed(session.periodAccess, at)
    );
  });
  if (holdIsOver) await settleHeldQuiz(db, sessionRef);
}

export const quizOwnTimesSession = onDocumentUpdated(
  {
    document: 'quiz_sessions/{sessionId}',
    memory: '256MiB',
    maxInstances: 10,
    retry: true,
  },
  async (event) => {
    if (Date.now() - Date.parse(event.time) > MAX_EVENT_AGE_MS) return;
    await handleQuizClassChange(
      admin.firestore(),
      event.params.sessionId,
      event.data?.before.data(),
      event.data?.after.data()
    );
  }
);
