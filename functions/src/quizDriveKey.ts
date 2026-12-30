import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import type { SessionContext } from './gradebook/gradeIndex';
import {
  keyQuestions,
  scoreQuizResponse,
  type QuizContext,
} from './gradebook/gradeRowMath';
import { driveQuestions, type DriveQuizReader } from './paperRescore';
import {
  DRIVE_FILE_SCOPE,
  refreshGoogleAccessTokenForUid,
} from './googleOAuth';
import { downloadDriveFileById } from './getQuizArtifactPlaybackUrl';
import { asRecord } from './utils/guards';
import { isShortId } from './utils/ids';

type Doc = Record<string, unknown>;

export const productionDriveReader = (
  db: admin.firestore.Firestore
): DriveQuizReader => ({
  db,
  getAccessToken: async (uid) =>
    (await refreshGoogleAccessTokenForUid(uid, { scope: DRIVE_FILE_SCOPE }))
      .accessToken,
  downloadDriveFile: downloadDriveFileById,
});

export const lacksAnswerKeys = (ctx: SessionContext): boolean =>
  ctx.quiz?.questions.some(
    (q) => q.type !== 'free-response' && q.correctAnswer === null
  ) === true;

export interface KeyedContext {
  ctx: SessionContext;
  unsafeFromDrive: (copy: Doc) => boolean;
}

export const keptAsStored = (ctx: SessionContext): KeyedContext => ({
  ctx,
  unsafeFromDrive: () => false,
});

export const ids = (list: unknown): string[] =>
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

export async function withDriveKey(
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
    logger.warn('quizDriveKey: quiz file unreadable', {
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
