import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import * as admin from './firebaseAdmin';
import './functionsInit';
import {
  canHaveOwnTimes,
  hasOwnTimesMark,
  hasTakenOwnTimes,
  passMoves,
} from './quizOwnTimes';
import { settleOwnTimes } from './quizOwnTimesSettle';

type Doc = Record<string, unknown>;

const MAX_EVENT_AGE_MS = 24 * 60 * 60_000;
const WATCHED = [
  'periodAccess',
  'passHold',
  'status',
  'dueAt',
  'dueLocks',
  'studentAccess',
  'studentAccessFrom',
  'studentOwnTimes',
] as const;

export async function handleQuizClassChange(
  db: admin.firestore.Firestore,
  sessionId: string,
  before: Doc | undefined,
  after: Doc | undefined,
  now: () => number = Date.now,
  changedAt = now()
): Promise<void> {
  if (!canHaveOwnTimes(after)) return;
  if (![before, after].some((s) => hasOwnTimesMark(s) || hasTakenOwnTimes(s)))
    return;
  if (
    WATCHED.every(
      (f) =>
        JSON.stringify(before?.[f] ?? null) === JSON.stringify(after[f] ?? null)
    )
  )
    return;
  await settleOwnTimes(db, sessionId, now, passMoves(before, after, changedAt));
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
      event.data?.after.data(),
      Date.now,
      Date.parse(event.time)
    );
  }
);
