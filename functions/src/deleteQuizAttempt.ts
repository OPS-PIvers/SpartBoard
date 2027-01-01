import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import * as logger from 'firebase-functions/logger';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import {
  assertAttemptOwner,
  assertAttemptStaff,
  deleteAttemptCaller,
  parseDeleteAttemptInput,
  type DeleteAttemptCaller,
  type DeleteAttemptResult,
} from './attemptDeleteAccess';
import {
  GRADE_INDEX,
  isGradeIndexEnabled,
  markSessionDirty,
} from './gradebook/gradeIndex';
import { legacyRowId, rowId, toMillis } from './gradebook/gradeRowMath';
import type { IndexAttempt } from './gradebook/types';
import {
  DELETED_ATTEMPTS_FIELD,
  DISCARDED_ATTEMPTS_FIELD,
  QUIZ_ATTEMPTS_SUBCOLLECTION,
  QUIZ_ATTEMPT_SCORES_COLLECTION,
  restorePatch,
} from './quizAttemptHistory';
import { MAX_RETRY_AGE_MS } from './retryBudget';
import { earlierAttemptCopies } from './shared/quizAttemptCopies';
import { isFiniteNumber, isRecord } from './utils/guards';

type Firestore = admin.firestore.Firestore;
type Doc = Record<string, unknown>;

export type { DeleteAttemptCaller };

const count = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;

export function liveAttemptNumber(live: Doc): number {
  const done = count(live.completedAttempts);
  return live.status === 'completed' ? Math.max(done, 1) : done + 1;
}

interface ExpectedAttempt {
  latest: number;
  submittedAt: number | null;
  backTo: number | null;
}

function parseExpectedAttempt(raw: unknown): ExpectedAttempt | null {
  const { latest, submittedAt, backTo } = isRecord(raw) ? raw : {};
  if (latest === undefined && submittedAt === undefined) return null;
  if (
    !isFiniteNumber(latest) ||
    !(submittedAt === null || isFiniteNumber(submittedAt))
  )
    throw new HttpsError(
      'invalid-argument',
      'latest and submittedAt go together.'
    );
  return {
    latest,
    submittedAt,
    backTo: isFiniteNumber(backTo) ? backTo : null,
  };
}

const missedItsClose = (copy: Doc, now: number): boolean =>
  isFiniteNumber(copy.eventAt) && now - copy.eventAt > MAX_RETRY_AGE_MS;

const listedDeletions = (live: Doc): number[] => {
  const listed: unknown = live[DELETED_ATTEMPTS_FIELD];
  return Array.isArray(listed) ? listed.filter(isFiniteNumber) : [];
};

const resubmitMayBePending = (
  live: Doc,
  copySubmittedAt: number | null,
  now: number
): boolean => {
  const unlockedAt = toMillis(live.unlockedAt);
  if (unlockedAt === null || unlockedAt <= (copySubmittedAt ?? 0)) return false;
  const lastWrite = Math.max(unlockedAt, toMillis(live.lastWriteAt) ?? 0);
  return now - lastWrite <= MAX_RETRY_AGE_MS;
};

const attemptsChanged = () =>
  new HttpsError('aborted', 'The attempts have changed.');

export async function handleDeleteQuizAttempt(
  db: Firestore,
  caller: DeleteAttemptCaller | null,
  raw: unknown
): Promise<DeleteAttemptResult> {
  assertAttemptStaff(caller);
  const { sessionId, responseKey, attempt } = parseDeleteAttemptInput(raw);
  const expected = parseExpectedAttempt(raw);

  const sessionRef = db.collection('quiz_sessions').doc(sessionId);
  const session = (await sessionRef.get()).data();
  if (!session) throw new HttpsError('not-found', 'Quiz not found.');
  const owner = await assertAttemptOwner(
    db,
    caller,
    session.teacherUid,
    'quiz'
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
      .map((c) => ({
        ...c,
        n: Number(c.data.n) || Number(c.ref.id) || 0,
        closed: c.data.closed === true,
        submittedAt: toMillis(c.data.submittedAt),
      }));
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

    const ledgerRef = studentUid
      ? db.collection('quiz_attempt_ledger').doc(`${sessionId}__${studentUid}`)
      : null;
    const ledger = ledgerRef ? await tx.get(ledgerRef) : null;

    const latest = liveAttemptNumber(live);
    const target =
      attempt === latest ? live : copies.find((c) => c.n === attempt)?.data;
    if (
      expected &&
      target &&
      (expected.latest !== latest ||
        expected.submittedAt !== toMillis(target.submittedAt))
    )
      throw attemptsChanged();
    let keep: (n: number) => boolean;
    let nowOn: number;
    if (attempt === latest) {
      const earlier = earlierAttemptCopies(
        {
          latest,
          completed: live.status === 'completed',
          submittedAt: toMillis(live.submittedAt),
          unlocked: live.unlocked === true,
          unlockedAt: toMillis(live.unlockedAt),
        },
        copies
      );
      const back = earlier[0];
      if (!back)
        throw new HttpsError(
          'failed-precondition',
          'No earlier attempt is saved.'
        );
      if (
        !back.closed &&
        (!missedItsClose(back.data, now) ||
          resubmitMayBePending(live, back.submittedAt, now))
      )
        throw attemptsChanged();
      if (expected?.backTo != null && expected.backTo !== back.n)
        throw attemptsChanged();
      const discarded = count(live[DISCARDED_ATTEMPTS_FIELD]);
      const used = latest - 1 + discarded;
      const completed = Math.max(1, Math.min(back.n, used));
      const stillCounted = Math.max(0, used - completed);
      tx.update(liveRef, {
        ...restorePatch(back.data, completed),
        [DELETED_ATTEMPTS_FIELD]: listedDeletions(live).filter(
          (n) => n < completed
        ),
        ...(stillCounted !== discarded
          ? { [DISCARDED_ATTEMPTS_FIELD]: stillCounted }
          : {}),
        unlockKind: admin.firestore.FieldValue.delete(),
        ...(typeof live.scoredOnSubmitAttempt === 'number' &&
        live.scoredOnSubmitAttempt > completed
          ? { scoredOnSubmitAttempt: completed }
          : {}),
      });
      tx.update(back.ref, {
        closed: admin.firestore.FieldValue.delete(),
        eventAt: now,
      });
      const kept = new Set(earlier.map((c) => c.n));
      const own = copies.filter((c) => !kept.has(c.n));
      for (const c of own) tx.delete(c.ref);
      if (ledgerRef && ledger?.exists && live.status === 'completed')
        tx.update(ledgerRef, {
          completedAttempts: Math.max(
            0,
            count(ledger.data()?.completedAttempts) - 1
          ),
        });
      keep = (n) => n <= back.n && !own.some((c) => c.n === n);
      nowOn = completed;
    } else if (attempt < latest) {
      const gone = copies.find((c) => c.n === attempt && c.closed);
      if (!gone)
        throw new HttpsError('not-found', 'That attempt is not saved.');
      tx.delete(gone.ref);
      tx.update(liveRef, {
        [DELETED_ATTEMPTS_FIELD]: [
          ...new Set([...listedDeletions(live), attempt]),
        ]
          .filter((n) => n < latest)
          .sort((a, b) => a - b),
      });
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
    return handleDeleteQuizAttempt(
      admin.firestore(),
      deleteAttemptCaller(request.auth),
      request.data
    );
  }
);
