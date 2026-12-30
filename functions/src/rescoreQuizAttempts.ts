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
import {
  keyQuestions,
  scoreQuizResponse,
  type QuizContext,
} from './gradebook/gradeRowMath';
import { driveQuestions, type DriveQuizReader } from './paperRescore';
import { QUIZ_MEDIA_GOOGLE_SECRETS } from './quizMediaArchive';
import {
  DRIVE_FILE_SCOPE,
  refreshGoogleAccessTokenForUid,
} from './googleOAuth';
import { downloadDriveFileById } from './getQuizArtifactPlaybackUrl';
import { markLinkedSessionDirty } from './markPlcAssessmentDirty';
import {
  QUIZ_ATTEMPTS_SUBCOLLECTION,
  rescoreAttemptCopy,
} from './quizAttemptHistory';
import { answerVerdict } from './quizAnswerVerdict';
import { scoreResponseTotal } from './quizResponseTotal';
import { calcAttemptKey } from './quizCalculated';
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

interface KeyedContext {
  ctx: SessionContext;
  unsafeFromDrive: (copy: Doc) => boolean;
}

const keptAsStored = (ctx: SessionContext): KeyedContext => ({
  ctx,
  unsafeFromDrive: () => false,
});

const ids = (list: unknown): string[] =>
  (Array.isArray(list) ? list : [])
    .map((q: unknown) => (typeof q === 'string' ? q : asRecord(q).id))
    .filter((id): id is string => typeof id === 'string');

function driveCopyGuard(
  quiz: QuizContext,
  raw: unknown[],
  publicRaw: unknown
): (copy: Doc) => boolean {
  const driveTypes = new Map(
    raw.map((q) => [asRecord(q).id, asRecord(q).type] as const)
  );
  const recorded = new Set(
    raw.filter((q) => !!asRecord(q).recording).map((q) => asRecord(q).id)
  );
  const hasCalc = raw.some((q) => !!asRecord(q).calc);
  const publicQuestions = (Array.isArray(publicRaw) ? publicRaw : []).map(
    asRecord
  );
  const typeChanged = publicQuestions.some(
    (q) => driveTypes.has(q.id) && driveTypes.get(q.id) !== q.type
  );
  const publicIds = ids(publicQuestions);
  return (copy) => {
    if (typeChanged) return true;
    const servedIds = ids(copy.servedQuestionIds);
    const served = servedIds.length > 0 ? servedIds : publicIds;
    if (
      served.length === 0 ||
      served.some((id) => !driveTypes.has(id) || recorded.has(id))
    )
      return true;
    return (
      hasCalc &&
      (quiz.modificationLevel?.(String(copy.studentUid), copy) ?? 0) > 0
    );
  };
}

async function withDriveKey(
  drive: DriveQuizReader,
  ctx: SessionContext
): Promise<KeyedContext> {
  const unchanged = keptAsStored(ctx);
  const quiz = ctx.quiz;
  const teacherUid = ctx.session.teacherUid;
  if (!quiz || typeof teacherUid !== 'string') return unchanged;
  const assignmentRef = drive.db
    .collection('users')
    .doc(teacherUid)
    .collection('quiz_assignments')
    .doc(
      isShortId(ctx.session.assignmentId)
        ? ctx.session.assignmentId
        : ctx.sessionId
    );
  const [assignmentSnap, keySnap] = await Promise.all([
    assignmentRef.get(),
    assignmentRef.collection('key').doc('answers').get(),
  ]);
  if (keySnap.exists) return unchanged;
  const assignment = assignmentSnap.data() ?? {};
  let raw: unknown[] | null = null;
  try {
    raw = await driveQuestions(drive, teacherUid, assignment);
  } catch (err) {
    logger.warn('rescoreQuizAttempts: quiz file unreadable', {
      sessionId: ctx.sessionId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
  if (!raw) return unchanged;
  const keyed: QuizContext = {
    ...quiz,
    questions: keyQuestions(
      raw,
      assignment.questionSnapshot,
      ctx.session.publicQuestions
    ),
  };
  return {
    ctx: {
      ...ctx,
      quiz: keyed,
      score: (_uid, response, docId) =>
        scoreQuizResponse(ctx.session, response, keyed, docId),
    },
    unsafeFromDrive: driveCopyGuard(quiz, raw, ctx.session.publicQuestions),
  };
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
  sessionRef: admin.firestore.DocumentReference,
  questionIds: string[],
  failed: (responseKey: string, err: unknown) => void
): Promise<number> {
  const ctx = await loadSessionContext(db, 'quiz', sessionRef.id);
  if (!ctx) return 0;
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
            await rescoreAttemptCopy(db, ctx, indexOn, {
              sessionId: sessionRef.id,
              responseKey: response.id,
              n,
            });
            attempts++;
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
  drive: DriveQuizReader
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
        const { ctx, unsafeFromDrive } = keyed;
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
              const patch = acceptedAnswerPatch(
                ctx,
                response.id,
                live.joinedAt,
                questionId
              );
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
                  if (!hasAnswerKey || unsafeFromDrive(copy)) {
                    failures++;
                    continue;
                  }
                  try {
                    await rescoreAttemptCopy(
                      db,
                      ctx,
                      indexOn,
                      { sessionId, responseKey: response.id, n },
                      patch
                    );
                    attempts++;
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
    return handleRescoreQuizAttempts(db, caller, request.data, {
      db,
      getAccessToken: async (uid) =>
        (await refreshGoogleAccessTokenForUid(uid, { scope: DRIVE_FILE_SCOPE }))
          .accessToken,
      downloadDriveFile: downloadDriveFileById,
    });
  }
);
