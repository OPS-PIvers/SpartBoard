import type { Firestore } from 'firebase-admin/firestore';
import {
  parseKeyQuestions,
  scoreAttempt,
  servedFibAnswers,
  withoutVerdicts,
} from './quizScoreOnSubmit';
import {
  currentShortAnswerGrading,
  parseManualGrades,
  parsePaperWrittenQuestionIds,
} from './recomputePlcAssessments';
import { parseChooseSections } from './quizSectionsChosen';
import { syncedPointsOf, withSyncedPoints } from './shared/syncedPoints';
import { servedLevelOf } from './shared/quizModificationLevels';
import {
  resolveServerResultsVisibility,
  visibilityIncludesResponses,
} from './quizResultsVisibilityServer';
import { quizGradeDoc, quizGradeRef } from './quizGradeDocs';
import { safeErr } from './safeLog';

export const SCORE_CLEARED_BY_NEW_SCAN = 'newScan';

export interface PaperRescoreDeps {
  db: Firestore;
  now: () => number;
  getAccessToken: (uid: string) => Promise<string>;
  downloadDriveFile: (accessToken: string, fileId: string) => Promise<Buffer>;
}

export type DriveQuizReader = Pick<
  PaperRescoreDeps,
  'db' | 'getAccessToken' | 'downloadDriveFile'
>;

type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec =>
  !!v && typeof v === 'object' && !Array.isArray(v);

const rec = (v: unknown): Rec => (isRec(v) ? v : {});

const docId = (v: unknown): string | null =>
  typeof v === 'string' && v && !v.includes('/') ? v : null;

const awaitsRescore = (data: Rec): boolean =>
  data.scoreClearedBy === SCORE_CLEARED_BY_NEW_SCAN &&
  typeof data.score !== 'number' &&
  data.status === 'completed';

const hasGradeNeedingClient = (grading: unknown): boolean =>
  Object.entries(rec(grading)).some(
    ([key, grade]) => key.includes('::') || rec(grade).excused === true
  );

async function driveQuestions(
  deps: DriveQuizReader,
  teacherUid: string,
  assignment: Rec
): Promise<unknown[] | null> {
  const quizId = docId(assignment.quizId);
  const library = quizId
    ? (
        await deps.db
          .collection('users')
          .doc(teacherUid)
          .collection('quizzes')
          .doc(quizId)
          .get()
      ).data()
    : undefined;
  const libraryFileId: unknown = library?.driveFileId;
  if (typeof libraryFileId !== 'string' || !libraryFileId) return null;
  const usedFileId: unknown =
    assignment.resolvedDriveFileId ??
    assignment.frozenDriveFileId ??
    libraryFileId;
  if (usedFileId !== libraryFileId) return null;
  const token = await deps.getAccessToken(teacherUid);
  const file = await deps.downloadDriveFile(token, libraryFileId);
  const quiz: unknown = JSON.parse(file.toString('utf8'));
  const questions = rec(quiz).questions;
  if (!Array.isArray(questions)) return null;
  return withSyncedPoints(
    questions as unknown[],
    rec(quiz).updatedAt,
    syncedPointsOf(assignment)
  ).map((q) => (rec(q).recording ? { ...rec(q), recording: true } : q));
}

async function rescore(
  deps: PaperRescoreDeps,
  sessionId: string,
  responseKey: string
): Promise<boolean> {
  const sessionRef = deps.db.collection('quiz_sessions').doc(sessionId);
  const responseRef = sessionRef.collection('responses').doc(responseKey);
  const first = (await responseRef.get()).data();
  if (!first || !awaitsRescore(first)) return false;
  const session = (await sessionRef.get()).data();
  const teacherUid = docId(session?.teacherUid);
  if (!session || !teacherUid) return false;
  const assignmentRef = deps.db
    .collection('users')
    .doc(teacherUid)
    .collection('quiz_assignments')
    .doc(docId(session.assignmentId) ?? sessionId);
  const [keySnap, assignmentSnap] = await Promise.all([
    assignmentRef.collection('key').doc('answers').get(),
    assignmentRef.get(),
  ]);
  const assignment = assignmentSnap.data() ?? {};
  const keyed: unknown = keySnap.data()?.questions;
  const fromDrive = !Array.isArray(keyed);
  const raw = Array.isArray(keyed)
    ? (keyed as unknown[])
    : await driveQuestions(deps, teacherUid, assignment);
  if (!raw) return false;
  const questions = parseKeyQuestions(raw);
  const recorded = new Set(
    raw.filter((q) => !!rec(q).recording).map((q) => rec(q).id)
  );

  return deps.db.runTransaction(async (tx) => {
    const [snap, liveSessionSnap] = await Promise.all([
      tx.get(responseRef),
      tx.get(sessionRef),
    ]);
    const data = snap.data();
    if (!data || !awaitsRescore(data)) return false;
    if (hasGradeNeedingClient(data.grading)) return false;
    const studentUid =
      typeof data.studentUid === 'string' ? data.studentUid : '';
    const override = rec(rec(assignment.overridesByStudentUid)[studentUid]);
    const level =
      session.sessionMode === 'student' ? servedLevelOf(data, override) : 0;
    if (fromDrive && level > 0 && raw.some((q) => !!rec(q).calc)) return false;
    const served =
      Array.isArray(data.servedQuestionIds) && data.servedQuestionIds.length
        ? (data.servedQuestionIds as unknown[])
        : Array.isArray(override.questionIds)
          ? (override.questionIds as unknown[])
          : null;
    if ([...recorded].some((id) => !served || served.includes(id)))
      return false;
    const liveSession = liveSessionSnap.data() ?? session;
    const result = scoreAttempt(
      data,
      {
        questions,
        sections: parseChooseSections(liveSession.sections),
        overrideQuestionIds: Array.isArray(override.questionIds)
          ? override.questionIds.filter(
              (id): id is string => typeof id === 'string'
            )
          : [],
        fibAnswersByQuestion: servedFibAnswers(assignment, studentUid),
        paperWrittenQuestionIds: parsePaperWrittenQuestionIds(
          liveSession.paperWrittenQuestionIds
        ),
        answerPoints: liveSession.answerPoints === true,
        extraPickScoring: liveSession.extraPickScoring === true,
        modificationLevel: level,
        paperAttested: !!(data.paperBatchId || data.paperWrittenBatchId),
        manualGrades:
          parseManualGrades(
            currentShortAnswerGrading(data.grading, data.answers)
          ) ?? {},
      },
      responseKey
    );
    if (!result) return false;
    const now = deps.now();
    const { visibility } = resolveServerResultsVisibility(
      liveSession,
      { ...data, score: result.score, answers: result.answers },
      now
    );
    const patch = {
      score: result.score,
      scorePoints: result.points,
      scoreClearedBy: null,
      answers: visibilityIncludesResponses(visibility)
        ? result.answers
        : withoutVerdicts(result.answers),
    };
    tx.update(responseRef, patch);
    tx.set(
      quizGradeRef(sessionRef, responseKey),
      quizGradeDoc({ ...data, ...patch }, liveSession.scoreVisibility, now)
    );
    return true;
  });
}

export async function rescoreClearedPaperResponse(
  deps: PaperRescoreDeps,
  sessionId: string,
  responseKey: string
): Promise<void> {
  try {
    await rescore(deps, sessionId, responseKey);
  } catch (error) {
    console.error('[paperRescore] failed', sessionId, safeErr(error));
  }
}
