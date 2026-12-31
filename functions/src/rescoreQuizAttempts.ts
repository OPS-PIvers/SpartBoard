import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import * as logger from 'firebase-functions/logger';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import {
  isGradeIndexEnabled,
  loadSessionContext,
  markSessionDirty,
  type SessionContext,
} from './gradebook/gradeIndex';
import type { RowScore } from './gradebook/types';
import { withAttemptLevel } from './quizAttemptLevel';
import {
  ids,
  keptAsStored,
  lacksAnswerKeys,
  productionDriveReader,
  withDriveKey,
  type AnswerKeyReader,
} from './quizDriveKey';
import { QUIZ_MEDIA_GOOGLE_SECRETS } from './quizMediaArchive';
import { markLinkedSessionDirty } from './markPlcAssessmentDirty';
import {
  QUIZ_ATTEMPTS_SUBCOLLECTION,
  rescoreAttemptCopy,
} from './quizAttemptHistory';
import { answerVerdict } from './quizAnswerVerdict';
import { scoreResponseTotal } from './quizResponseTotal';
import { calcAttemptKey } from './shared/quizCalculated';
import { parseChooseSections } from './quizSectionsChosen';
import {
  parseCompletedResponse,
  parsePaperWrittenQuestionIds,
} from './recomputePlcAssessments';
import { asRecord } from './utils/guards';
import { isShortId } from './utils/ids';

type Firestore = admin.firestore.Firestore;
type Doc = Record<string, unknown>;

const BATCH = 20;

export interface RescoreAttemptsCaller {
  uid: string;
  anonymous: boolean;
  studentRole: boolean;
}

const answered = (copy: Doc, questionId: string): boolean =>
  Array.isArray(copy.answers) &&
  copy.answers.some((a: unknown) => asRecord(a).questionId === questionId);

function acceptedAnswerPatch(
  ctx: SessionContext,
  responseKey: string,
  joinedAt: unknown,
  questionId: string
): (fresh: Doc, score: RowScore) => Doc | null {
  return (fresh, score) => {
    const quiz = ctx.quiz;
    if (!quiz) return null;
    const patch: Doc = {};
    if (
      typeof fresh.score === 'number' &&
      score.rawPct !== null &&
      Math.round(score.rawPct) > fresh.score
    )
      patch.score = Math.round(score.rawPct);

    const n = Number(fresh.n) || 0;
    const attempt = { ...fresh, status: 'completed', completedAttempts: n };
    const parsed = parseCompletedResponse(attempt);
    const uid = parsed.studentUid;
    const fib = quiz.fibAnswersByStudent(uid);
    const total = scoreResponseTotal({
      questions: quiz.questions,
      answers: parsed.answers,
      servedQuestionIds: parsed.servedQuestionIds?.length
        ? parsed.servedQuestionIds
        : quiz.overrideQuestionIds(uid),
      sections: parseChooseSections(ctx.session.sections),
      countedChoices: parsed.countedChoices,
      fibAnswersFor: (id) => fib[id],
      extraPickScoring: ctx.session.extraPickScoring === true,
      paperWrittenQuestionIds: parsePaperWrittenQuestionIds(
        ctx.session.paperWrittenQuestionIds
      ),
      calcKey: calcAttemptKey(responseKey, {
        joinedAt,
        status: 'completed',
        completedAttempts: n,
      }),
      modificationLevel: quiz.modificationLevel?.(uid, attempt) ?? 0,
      paperAttested: parsed.paperAttested,
      manualGrades: parsed.manualGrades,
      media: parsed.media,
    });
    const graded = total.questions.find((t) => t.question.id === questionId);
    const answer = graded?.answer;
    if (!graded || !answer || graded.state !== 'scored')
      return Object.keys(patch).length > 0 ? patch : null;

    const answers = (fresh.answers as unknown[]).map(asRecord);
    const at = answers.findIndex(
      (a) =>
        a.questionId === questionId &&
        a.answeredAt === answer.answeredAt &&
        a.takeIndex === answer.takeIndex &&
        a.answer === answer.answer
    );
    const entry = answers[at];
    if (entry && typeof entry.isCorrect === 'boolean') {
      const before =
        typeof entry.earnedPoints === 'number' ? entry.earnedPoints : null;
      const gained =
        (graded.grade.isCorrect && !entry.isCorrect) ||
        (before !== null && graded.grade.pointsEarned > before);
      if (gained)
        patch.answers = answers.map((a, i) =>
          i === at
            ? {
                ...a,
                ...answerVerdict(
                  graded.question,
                  answer.answer,
                  { ...graded.grade, state: graded.state },
                  before !== null
                ),
              }
            : a
        );
    }
    return Object.keys(patch).length > 0 ? patch : null;
  };
}

const MAX_QUESTION_IDS = 500;

async function recomputeServedCopies(
  db: Firestore,
  drive: AnswerKeyReader,
  sessionRef: admin.firestore.DocumentReference,
  questionIds: string[],
  failed: (responseKey: string, err: unknown) => void
): Promise<number> {
  const loaded = await loadSessionContext(db, 'quiz', sessionRef.id);
  if (!loaded) return 0;
  const fallback = lacksAnswerKeys(loaded)
    ? await withDriveKey(drive, loaded)
    : undefined;
  const indexOn = await isGradeIndexEnabled(db);
  const served = (copy: Doc): boolean => {
    const list = ids(copy.servedQuestionIds);
    return list.length === 0 || list.some((id) => questionIds.includes(id));
  };
  let attempts = 0;
  const responses = (await sessionRef.collection('responses').get()).docs;
  for (let i = 0; i < responses.length; i += BATCH) {
    await Promise.all(
      responses.slice(i, i + BATCH).map(async (response) => {
        try {
          const studentUid: unknown = response.data()?.studentUid;
          const copies = await response.ref
            .collection(QUIZ_ATTEMPTS_SUBCOLLECTION)
            .get();
          for (const copyDoc of copies.docs) {
            const copy = copyDoc.data() ?? {};
            const n = Number(copy.n) || Number(copyDoc.id) || 0;
            if (n < 1 || copy.studentUid !== studentUid || !served(copy))
              continue;
            const { unkeyed, stale, levelUnknown } = await rescoreAttemptCopy(
              db,
              loaded,
              indexOn,
              {
                sessionId: sessionRef.id,
                responseKey: response.id,
                n,
                automatic: true,
              },
              undefined,
              fallback
            );
            if (unkeyed || stale || levelUnknown)
              failed(
                response.id,
                new Error(
                  unkeyed
                    ? 'no answer key'
                    : levelUnknown
                      ? 'no saved modification level'
                      : 'rubric changed'
                )
              );
            else attempts++;
          }
        } catch (err) {
          failed(response.id, err);
        }
      })
    );
  }
  return attempts;
}

export async function handleRescoreQuizAttempts(
  db: Firestore,
  caller: RescoreAttemptsCaller | null,
  raw: unknown,
  drive: AnswerKeyReader
): Promise<{ attempts: number; failures: number }> {
  if (!caller) throw new HttpsError('unauthenticated', 'Sign in required.');
  if (caller.anonymous || caller.studentRole)
    throw new HttpsError('permission-denied', 'Teachers only.');
  const { sessionId, questionId, questionIds } = asRecord(raw);
  const rubricQuestionIds =
    questionId === undefined &&
    Array.isArray(questionIds) &&
    questionIds.length > 0 &&
    questionIds.length <= MAX_QUESTION_IDS &&
    questionIds.every(isShortId)
      ? questionIds
      : null;
  if (!isShortId(sessionId) || (!rubricQuestionIds && !isShortId(questionId)))
    throw new HttpsError(
      'invalid-argument',
      'sessionId and a question are required.'
    );

  const sessionRef = db.collection('quiz_sessions').doc(sessionId);
  const session = (await sessionRef.get()).data();
  if (!session) throw new HttpsError('not-found', 'Quiz not found.');
  if (session.teacherUid !== caller.uid)
    throw new HttpsError(
      'permission-denied',
      'Only the teacher who owns this quiz can re-score it.'
    );

  let attempts = 0;
  let failures = 0;
  const failed = (responseKey: string, err: unknown): void => {
    failures++;
    logger.error('rescoreQuizAttempts: attempt failed', {
      sessionId,
      responseKey,
      error: err instanceof Error ? err.message : String(err),
    });
  };
  try {
    if (rubricQuestionIds) {
      attempts = await recomputeServedCopies(
        db,
        drive,
        sessionRef,
        rubricQuestionIds,
        failed
      );
    } else if (isShortId(questionId)) {
      const loaded = await loadSessionContext(db, 'quiz', sessionId);
      const keysQuestion = (c: SessionContext): boolean =>
        c.quiz?.questions.some(
          (q) => q.id === questionId && q.correctAnswer !== null
        ) === true;
      const keyed =
        loaded && !keysQuestion(loaded)
          ? await withDriveKey(drive, loaded)
          : loaded && keptAsStored(loaded);
      if (keyed) {
        const { ctx, forCopy } = keyed;
        const hasAnswerKey = keysQuestion(ctx);
        const indexOn = await isGradeIndexEnabled(db);
        const responses = (
          await sessionRef.collection('responses').get()
        ).docs.filter((d) => {
          const data = d.data() ?? {};
          return (
            data.status === 'completed' || Number(data.completedAttempts) >= 1
          );
        });
        for (let i = 0; i < responses.length; i += BATCH) {
          await Promise.all(
            responses.slice(i, i + BATCH).map(async (response) => {
              const live = response.data() ?? {};
              try {
                const copies = await response.ref
                  .collection(QUIZ_ATTEMPTS_SUBCOLLECTION)
                  .get();
                for (const copyDoc of copies.docs) {
                  const copy = copyDoc.data() ?? {};
                  const n = Number(copy.n) || Number(copyDoc.id) || 0;
                  if (
                    n < 1 ||
                    copy.studentUid !== live.studentUid ||
                    !answered(copy, questionId)
                  )
                    continue;
                  const copyCtx = hasAnswerKey
                    ? forCopy(withAttemptLevel(ctx, copy, live))
                    : null;
                  if (!copyCtx) {
                    failures++;
                    continue;
                  }
                  try {
                    const { levelUnknown } = await rescoreAttemptCopy(
                      db,
                      copyCtx,
                      indexOn,
                      {
                        sessionId,
                        responseKey: response.id,
                        n,
                        automatic: true,
                      },
                      acceptedAnswerPatch(
                        copyCtx,
                        response.id,
                        live.joinedAt,
                        questionId
                      )
                    );
                    if (levelUnknown)
                      failed(
                        response.id,
                        new Error('no saved modification level')
                      );
                    else attempts++;
                  } catch (err) {
                    failed(response.id, err);
                  }
                }
              } catch (err) {
                failed(response.id, err);
              }
            })
          );
        }
      }
    }
  } finally {
    await markLinkedSessionDirty(db, sessionId, false);
    await markGradesDirty(db, sessionId);
  }
  logger.info('rescoreQuizAttempts: done', { sessionId, attempts, failures });
  return { attempts, failures };
}

async function markGradesDirty(
  db: Firestore,
  sessionId: string
): Promise<void> {
  try {
    if (await isGradeIndexEnabled(db))
      await markSessionDirty(db, 'quiz', sessionId);
  } catch (err) {
    logger.warn('rescoreQuizAttempts: recompute request failed', {
      sessionId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export const rescoreQuizAttemptsV1 = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 120,
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
    secrets: QUIZ_MEDIA_GOOGLE_SECRETS,
  },
  async (request) => {
    await assertViewAsAllowed(request);
    const auth = request.auth;
    const caller = auth
      ? {
          uid: auth.uid,
          anonymous: auth.token.firebase?.sign_in_provider === 'anonymous',
          studentRole: auth.token.studentRole === true,
        }
      : null;
    const db = admin.firestore();
    return handleRescoreQuizAttempts(
      db,
      caller,
      request.data,
      productionDriveReader(db)
    );
  }
);
