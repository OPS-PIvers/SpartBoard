// Teacher deletes one of a student's quiz attempts; deleting the latest puts the one before it back as submitted.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import * as logger from 'firebase-functions/logger';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { isSiteSuperAdmin } from './authz';
import {
  GRADE_INDEX,
  isGradeIndexEnabled,
  markSessionDirty,
} from './gradebook/gradeIndex';
import { legacyRowId, rowId } from './gradebook/gradeRowMath';
import type { IndexAttempt } from './gradebook/types';
import {
  QUIZ_ATTEMPTS_SUBCOLLECTION,
  QUIZ_ATTEMPT_SCORES_COLLECTION,
  restorePatch,
} from './quizAttemptHistory';

type Firestore = admin.firestore.Firestore;
type Doc = Record<string, unknown>;

const MAX_ID_LENGTH = 128;
const MAX_ATTEMPT = 1000;

export interface DeleteAttemptCaller {
  uid: string;
  email: string;
  anonymous: boolean;
  studentRole: boolean;
}

export interface DeleteAttemptResult {
  /** The attempt the student is on now. */
  current: number;
}

const isId = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.length > 0 &&
  v.length <= MAX_ID_LENGTH &&
  !v.includes('/');

const count = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;

/** The number of the attempt the live response holds: a finished one, or the retake in progress. */
export function liveAttemptNumber(live: Doc): number {
  const done = count(live.completedAttempts);
  return live.status === 'completed' ? Math.max(done, 1) : done + 1;
}

export async function handleDeleteQuizAttempt(
  db: Firestore,
  caller: DeleteAttemptCaller | null,
  raw: unknown
): Promise<DeleteAttemptResult> {
  if (!caller) throw new HttpsError('unauthenticated', 'Sign in required.');
  if (caller.anonymous || caller.studentRole)
    throw new HttpsError('permission-denied', 'Teachers only.');
  const data = (raw ?? {}) as Doc;
  const { sessionId, responseKey, attempt } = data;
  if (
    !isId(sessionId) ||
    !isId(responseKey) ||
    typeof attempt !== 'number' ||
    !Number.isInteger(attempt) ||
    attempt < 1 ||
    attempt > MAX_ATTEMPT
  )
    throw new HttpsError(
      'invalid-argument',
      'sessionId, responseKey and attempt are required.'
    );

  const sessionRef = db.collection('quiz_sessions').doc(sessionId);
  const session = (await sessionRef.get()).data();
  if (!session) throw new HttpsError('not-found', 'Quiz not found.');
  const owner = session.teacherUid === caller.uid;
  if (
    !owner &&
    !(caller.email && (await isSiteSuperAdmin(db, caller.email.toLowerCase())))
  )
    throw new HttpsError(
      'permission-denied',
      'Only the teacher who owns this quiz can delete an attempt.'
    );

  const liveRef = sessionRef.collection('responses').doc(responseKey);
  const listRef = sessionRef
    .collection(QUIZ_ATTEMPT_SCORES_COLLECTION)
    .doc(responseKey);
  const indexOn = await isGradeIndexEnabled(db);
  const now = Date.now();

  const current = await db.runTransaction(async (tx) => {
    const liveSnap = await tx.get(liveRef);
    const live: Doc | undefined = liveSnap.data();
    if (!live) throw new HttpsError('not-found', 'Student not found.');
    const copies = (
      await tx.get(liveRef.collection(QUIZ_ATTEMPTS_SUBCOLLECTION))
    ).docs
      .map((d) => ({ ref: d.ref, data: d.data() ?? {} }))
      .map((c) => ({ ...c, n: Number(c.data.n) || Number(c.ref.id) || 0 }));
    const list = await tx.get(listRef);
    const studentUid =
      typeof live.studentUid === 'string' ? live.studentUid : '';
    const indexRef =
      indexOn && studentUid
        ? db.collection(GRADE_INDEX).doc(rowId('quiz', sessionId, studentUid))
        : null;
    const newSnap = indexRef ? await tx.get(indexRef) : null;
    const legacyRef =
      indexRef && !newSnap?.exists
        ? db.collection(GRADE_INDEX).doc(legacyRowId(sessionId, studentUid))
        : null;
    const legacySnap = legacyRef ? await tx.get(legacyRef) : null;
    const indexSnap = newSnap?.exists ? newSnap : legacySnap;
    const rowRef = newSnap?.exists ? indexRef : legacyRef;

    const latest = liveAttemptNumber(live);
    let keep: (n: number) => boolean;
    let nowOn: number;
    if (attempt === latest) {
      // The attempt before it comes back as the submitted one; the deleted attempt gives its slot back.
      const back = copies
        .filter((c) => c.data.closed === true && c.n < latest)
        .sort((a, b) => b.n - a.n)[0];
      if (!back)
        throw new HttpsError(
          'failed-precondition',
          'No earlier attempt is saved.'
        );
      tx.update(liveRef, {
        ...restorePatch(back.data, back.n),
        unlockKind: admin.firestore.FieldValue.delete(),
        // The redo of the deleted attempt reuses its number, so it can be scored on submit again.
        ...(typeof live.scoredOnSubmitAttempt === 'number' &&
        live.scoredOnSubmitAttempt > back.n
          ? { scoredOnSubmitAttempt: back.n }
          : {}),
      });
      // The copy is the live attempt's again, so later grades follow it.
      tx.update(back.ref, {
        closed: admin.firestore.FieldValue.delete(),
        eventAt: now,
      });
      for (const c of copies) if (c.n > back.n) tx.delete(c.ref);
      keep = (n) => n <= back.n;
      nowOn = back.n;
    } else if (attempt < latest) {
      // Numbers stay put: questions with random values are seeded by the attempt number.
      const gone = copies.find(
        (c) => c.n === attempt && c.data.closed === true
      );
      if (!gone)
        throw new HttpsError('not-found', 'That attempt is not saved.');
      tx.delete(gone.ref);
      keep = (n) => n !== attempt;
      nowOn = latest;
    } else {
      throw new HttpsError('not-found', 'That attempt is not saved.');
    }

    const trim = (raw: unknown): IndexAttempt[] =>
      (Array.isArray(raw) ? (raw as IndexAttempt[]) : []).filter((a) =>
        keep(a.n)
      );
    if (list.exists)
      tx.update(listRef, {
        attempts: trim(list.data()?.attempts),
        updatedAt: now,
      });
    if (
      rowRef &&
      indexSnap?.exists &&
      (indexSnap.data()?.kind ?? 'quiz') === 'quiz'
    )
      tx.update(rowRef, {
        attempts: trim(indexSnap.data()?.attempts),
        updatedAt: now,
      });
    return nowOn;
  });

  logger.info('deleteQuizAttempt: deleted', {
    sessionId,
    responseKey,
    attempt,
    current,
    byOwner: owner,
  });
  if (indexOn)
    await markSessionDirty(db, 'quiz', sessionId).catch((err: unknown) =>
      logger.warn('deleteQuizAttempt: recompute request failed', {
        sessionId,
        error: err instanceof Error ? err.message : String(err),
      })
    );
  return { current };
}

export const deleteQuizAttemptV1 = onCall(
  { memory: '256MiB', invoker: 'public', cors: ALLOWED_ORIGINS },
  async (request) => {
    await assertViewAsAllowed(request);
    const auth = request.auth;
    const caller = auth
      ? {
          uid: auth.uid,
          email: typeof auth.token.email === 'string' ? auth.token.email : '',
          anonymous: auth.token.firebase?.sign_in_provider === 'anonymous',
          studentRole: auth.token.studentRole === true,
        }
      : null;
    return handleDeleteQuizAttempt(admin.firestore(), caller, request.data);
  }
);
