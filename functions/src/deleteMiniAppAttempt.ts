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
import { beatsAttempt, bestFromAttempt } from './miniAppResults';
import {
  buildPublishedResult,
  latestSavedAttempt,
  type MiniAppScoreVisibility,
} from './miniAppPublish';
import { isFiniteNumber, isRecord } from './utils/guards';

type Doc = Record<string, unknown>;

const isShownLevel = (
  v: unknown
): v is Exclude<MiniAppScoreVisibility, 'none'> =>
  v === 'score-only' ||
  v === 'score-and-responses' ||
  v === 'score-responses-and-answers';

const bestOf = (attempts: Doc[]): Doc | null =>
  attempts.reduce<Doc | null>((best, attempt) => {
    const next = bestFromAttempt(attempt);
    return next && beatsAttempt(next, best) ? next : best;
  }, null);

export async function handleDeleteMiniAppAttempt(
  db: admin.firestore.Firestore,
  caller: DeleteAttemptCaller | null,
  raw: unknown
): Promise<DeleteAttemptResult> {
  assertAttemptStaff(caller);
  const { sessionId, responseKey, attempt } = parseDeleteAttemptInput(raw);
  const { latest, submittedAt } = isRecord(raw) ? raw : {};
  if (!isFiniteNumber(latest) || !isFiniteNumber(submittedAt))
    throw new HttpsError(
      'invalid-argument',
      'latest and submittedAt are required.'
    );

  const sessionRef = db.collection('mini_app_sessions').doc(sessionId);
  const session: Doc | undefined = (await sessionRef.get()).data();
  if (!session) throw new HttpsError('not-found', 'Assignment not found.');
  const owner = await assertAttemptOwner(
    db,
    caller,
    session.teacherUid,
    'assignment'
  );

  const summaryRef = sessionRef.collection('submissions').doc(responseKey);
  const receiptRef = sessionRef.collection('receipts').doc(responseKey);
  const keyRef = sessionRef.collection('private').doc('key');
  const overrideRef = sessionRef
    .collection('publishedOverride')
    .doc(responseKey);
  const publishedRefs = [
    sessionRef.collection('published').doc(responseKey),
    overrideRef,
  ];

  const current = await db.runTransaction(async (tx) => {
    const summary: Doc | undefined = (await tx.get(summaryRef)).data();
    if (!summary) throw new HttpsError('not-found', 'Student not found.');
    const saved: {
      ref: admin.firestore.DocumentReference;
      data: Doc;
      n: number;
    }[] = (await tx.get(summaryRef.collection('attempts'))).docs
      .map((d) => ({ ref: d.ref, data: d.data(), n: Number(d.id) }))
      .sort((a, b) => a.n - b.n);
    const receipt = await tx.get(receiptRef);
    const keyRaw: unknown = (await tx.get(keyRef)).data() ?? null;
    const published = await Promise.all(
      publishedRefs.map((ref) => tx.get(ref))
    );

    const target = saved.find((a) => a.n === attempt);
    if (!target)
      throw new HttpsError('not-found', 'That attempt is not saved.');
    const newest = saved[saved.length - 1].n;
    if (newest !== latest || target.data.submittedAt !== submittedAt)
      throw new HttpsError('aborted', 'The attempts have changed.');
    const kept = saved.filter((a) => a.n !== attempt);
    const back = attempt === newest ? kept[kept.length - 1] : null;
    if (back === undefined)
      throw new HttpsError(
        'failed-precondition',
        'No earlier attempt is saved.'
      );

    const used = isFiniteNumber(summary.attemptCount)
      ? summary.attemptCount
      : newest;
    const attemptCount = back ? used - 1 : used;
    const keptNumbers = new Set(kept.map((a) => a.n));
    const restored =
      back && summary.lastSubmittedAt === target.data.submittedAt ? back : null;
    const lostBest =
      isRecord(summary.best) && summary.best.attemptNo === attempt;
    const patch: Doc = {
      attemptCount,
      deletedAttempts: Array.from(
        { length: attemptCount },
        (_, i) => i + 1
      ).filter((n) => !keptNumbers.has(n)),
      ...(lostBest ? { best: bestOf(kept.map((a) => a.data)) } : {}),
      ...(restored
        ? {
            submittedAt: restored.data.submittedAt,
            lastSubmittedAt: restored.data.submittedAt,
            payload: {
              ...(isRecord(restored.data.payload) ? restored.data.payload : {}),
              ...(isRecord(summary.payload) &&
              summary.payload.completed === true
                ? { completed: true }
                : {}),
            },
          }
        : {}),
    };
    const next: Doc = { ...summary, ...patch };

    tx.delete(target.ref);
    if (lostBest || back) {
      const shownNo = isRecord(next.best)
        ? next.best.attemptNo
        : latestSavedAttempt(next);
      const shown = kept.find((a) => a.n === shownNo)?.data ?? null;
      for (const snap of published) {
        const copy: Doc | undefined = snap.data();
        if (!copy || !isShownLevel(copy.visibility)) continue;
        const rebuilt = buildPublishedResult(
          next,
          shown,
          session,
          keyRaw,
          copy.visibility,
          isFiniteNumber(copy.publishedAt) ? copy.publishedAt : Date.now()
        );
        if (rebuilt)
          tx.set(snap.ref, {
            ...rebuilt,
            ...('expiresAt' in copy ? { expiresAt: copy.expiresAt } : {}),
          });
        else {
          tx.delete(snap.ref);
          if (snap.ref.path === overrideRef.path)
            patch.resultsOverride = admin.firestore.FieldValue.delete();
        }
      }
    }
    tx.update(summaryRef, patch);
    if (back && receipt.exists)
      tx.update(receiptRef, {
        attemptCount,
        ...(restored ? { submittedAt: restored.data.submittedAt } : {}),
      });
    return back ? back.n : newest;
  });

  logger.info('deleteMiniAppAttempt: deleted', {
    sessionId,
    responseKey,
    attempt,
    current,
    byOwner: owner,
  });
  return { current };
}

export const deleteMiniAppAttemptV1 = onCall(
  { memory: '256MiB', invoker: 'public', cors: ALLOWED_ORIGINS },
  async (request) => {
    await assertViewAsAllowed(request);
    return handleDeleteMiniAppAttempt(
      admin.firestore(),
      deleteAttemptCaller(request.auth),
      request.data
    );
  }
);
