import {
  arrayUnion,
  deleteField,
  getDoc,
  runTransaction,
  type DocumentReference,
  type WriteBatch,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  assignedQuestionsChanged,
  questionPoints,
  readSyncedPoints,
  replacedPoints,
  servedPoints,
  type SyncedPoints,
  type SyncedPointsById,
} from '@/functions/src/shared/syncedPoints';
import {
  attemptCopiesOf,
  rescoreEarlierAttemptGrades,
  rescoreResponseGrades,
  retakenKeys,
  type GradeRescorer,
} from '@/hooks/quizGradeRescore';
import type { QuizAttemptCopy } from '@/hooks/useQuizResponseAttempts';
import {
  isFreeResponseType,
  type QuizAssignment,
  type QuizAssignmentSyncLinkage,
  type QuizData,
  type QuizPublicQuestion,
  type QuizQuestion,
  type QuizResponse,
  type WrittenAnswerGrade,
} from '@/types';
import { logError } from '@/utils/logError';
import { mapWithConcurrency } from '@/utils/mapWithConcurrency';
import {
  questionHasRecordingSlot,
  questionIdOfGradingKey,
} from '@/utils/mediaGrading';
import { recomputeQuizAttemptScores } from '@/utils/rescoreQuizAttempts';
import {
  movePaperWithGrade,
  scalePaperScore,
  scaleScore,
  withScaledFrom,
} from '@/utils/scaleScore';

type ServedQuestions = ReadonlyMap<
  string,
  Pick<QuizPublicQuestion, 'type' | 'points'>
>;
type PointsQuestion = Pick<QuizQuestion, 'id' | 'type' | 'points'>;

export const assignedPoints = (
  questions: readonly PointsQuestion[]
): { syncedPoints: SyncedPointsById } => ({
  syncedPoints: Object.fromEntries(
    questions.map((q) => {
      const to = questionPoints(q.points);
      return [q.id, { from: [to], to }];
    })
  ),
});

export const syncedFromFields = (
  sync: QuizAssignmentSyncLinkage | undefined,
  questions: readonly PointsQuestion[]
): Partial<Pick<QuizAssignment, 'sync' | 'syncedPoints'>> =>
  sync ? { sync, ...assignedPoints(questions) } : {};

interface PointsPlan {
  points: SyncedPointsById;
  previous: Record<string, number>;
  moved: boolean;
}

const removedPoints = (
  served: ServedQuestions,
  ...recorded: SyncedPointsById[]
): SyncedPointsById =>
  Object.fromEntries(
    [...served]
      .filter(([id]) => !recorded.some((points) => Object.hasOwn(points, id)))
      .map(([id, shown]) => {
        const to = servedPoints(shown.points);
        return [id, { from: [to], to }];
      })
  );

export function planSyncedPoints(
  served: ServedQuestions,
  questions: readonly PointsQuestion[],
  recorded: unknown
): PointsPlan {
  const known = readSyncedPoints(recorded);
  const assignedBefore = served.size > 0 || Object.keys(known).length > 0;
  const points: SyncedPointsById = {};
  const previous: Record<string, number> = {};
  let moved = false;
  for (const q of questions) {
    const to = questionPoints(q.points);
    const before = Object.hasOwn(known, q.id) ? known[q.id] : undefined;
    const shown = served.get(q.id);
    const servesPoints =
      isFreeResponseType(q.type) && !!shown && isFreeResponseType(shown.type);
    const old = servesPoints ? servedPoints(shown.points) : before?.to;
    if (old !== undefined) {
      moved ||= servesPoints ? old !== servedPoints(to) : old !== to;
      previous[q.id] = old;
    }
    points[q.id] = {
      from: [
        ...new Set([
          ...(before ? [...before.from, before.to] : []),
          ...(old !== undefined ? [old] : []),
          to,
        ]),
      ],
      to,
      ...(before?.added || (assignedBefore && !before && !shown)
        ? { added: true }
        : {}),
    };
  }
  return {
    points: { ...removedPoints(served, points, known), ...points },
    previous,
    moved,
  };
}

function recordSyncedPoints(
  batch: WriteBatch,
  assignmentRef: DocumentReference,
  points: SyncedPointsById,
  pending: {
    version: number;
    tagged: boolean;
    previous: Record<string, number>;
  } | null
): void {
  batch.set(
    assignmentRef,
    {
      ...(pending
        ? {
            pendingSyncVersion: pending.version,
            pendingSyncTagged: pending.tagged,
            pendingSyncFrom: arrayUnion(pending.previous),
          }
        : {}),
      syncedPoints: Object.fromEntries(
        Object.entries(points).map(([id, { from, ...rest }]) => [
          id,
          { ...rest, from: arrayUnion(...from) },
        ])
      ),
    },
    { merge: true }
  );
}

export function scaleGradeToSyncedPoints(
  grade: WrittenAnswerGrade,
  synced: SyncedPoints
): WrittenAnswerGrade | null {
  const { to } = synced;
  const { pointsMax, pointsAwarded, paperScore } = grade;
  if (to <= 0 || grade.excused || pointsMax === undefined) return null;
  const replaced = replacedPoints(synced);
  const scaledPaper = paperScore && scalePaperScore(paperScore, replaced, to);
  if (!replaced.includes(pointsMax) || !Number.isFinite(pointsAwarded))
    return scaledPaper ? { ...grade, paperScore: scaledPaper } : null;
  const next = scaleScore(
    { points: pointsAwarded, scaledFrom: grade.scaledFrom },
    pointsMax,
    to
  );
  const paperIsGrade =
    paperScore?.max === undefined && paperScore?.score === pointsAwarded;
  const paper =
    scaledPaper ??
    (paperScore && paperIsGrade
      ? movePaperWithGrade(paperScore, next, to)
      : null);
  return withScaledFrom(
    {
      ...grade,
      pointsAwarded: next.points,
      pointsMax: to,
      ...(paper ? { paperScore: paper } : {}),
    },
    next.scaledFrom
  );
}

const syncedPointsRescorer =
  (synced: SyncedPointsById): GradeRescorer =>
  (grading) =>
    Object.entries(grading ?? {}).flatMap(([key, grade]) => {
      const id = questionIdOfGradingKey(key);
      if (!Object.hasOwn(synced, id)) return [];
      const scaled = scaleGradeToSyncedPoints(grade, synced[id]);
      return scaled ? [[key, scaled]] : [];
    });

function unscalableGrades(
  synced: SyncedPointsById,
  questions: readonly QuizQuestion[],
  mayHaveMoved: (questionId: string) => boolean = () => false
): (grading: QuizResponse['grading']) => boolean {
  const byId = new Map(questions.map((q) => [q.id, q]));
  return (grading) =>
    Object.entries(grading ?? {}).some(([key, grade]) => {
      const id = questionIdOfGradingKey(key);
      const question = byId.get(id);
      if (!question || grade.excused || !Object.hasOwn(synced, id))
        return false;
      const counts =
        grade.override === true ||
        isFreeResponseType(question.type) ||
        question.type === 'FIB' ||
        questionHasRecordingSlot(question);
      const replaced = replacedPoints(synced[id]);
      const { to } = synced[id];
      if (!counts || grade.pointsMax === to) return false;
      if (replaced.length === 0 && grade.pointsMax === undefined)
        return mayHaveMoved(id);
      return (
        to <= 0 ||
        grade.pointsMax === undefined ||
        !replaced.includes(grade.pointsMax)
      );
    });
}

async function anyAttemptMatches(
  sessionId: string,
  keys: readonly string[],
  matches: (grading: QuizResponse['grading']) => boolean
): Promise<boolean> {
  const found = await mapWithConcurrency(keys, 20, async (key) =>
    (await attemptCopiesOf(sessionId, key)).some((copy) =>
      matches((copy.data() as QuizAttemptCopy).grading)
    )
  );
  return found.includes(true);
}

const withPointsOf = (
  quiz: QuizData,
  points: Record<string, number>
): QuizData => ({
  ...quiz,
  questions: quiz.questions.map((q) => ({
    ...q,
    points: points[q.id] ?? q.points,
  })),
});

async function finishSyncedPoints(opts: {
  assignmentRef: DocumentReference;
  sessionId: string;
  quiz: QuizData;
  sync: QuizAssignmentSyncLinkage;
  moved: boolean;
}): Promise<void> {
  const { assignmentRef, sessionId, sync, moved } = opts;
  const stored = (await getDoc(assignmentRef)).data() as
    QuizAssignment | undefined;
  const synced = readSyncedPoints(stored?.syncedPoints);
  const earlierPoints = stored?.pendingSyncFrom ?? [];
  const quiz = {
    ...opts.quiz,
    questions: opts.quiz.questions.filter((q) => !synced[q.id]?.added),
  };
  const { added, removed } = assignedQuestionsChanged(
    synced,
    new Set(opts.quiz.questions.map((q) => q.id))
  );
  const regrade = syncedPointsRescorer(synced);
  const unscalable = unscalableGrades(synced, quiz.questions);
  const unsafeToRescore = unscalableGrades(
    synced,
    quiz.questions,
    (id) => !earlierPoints.every((was) => Object.hasOwn(was, id))
  );
  const responses = await rescoreResponseGrades({
    sessionId,
    quiz,
    regrade,
    includes: ({ grading, score }) =>
      regrade(grading).length > 0 || (moved && typeof score === 'number'),
    pointsOnly: {
      keepsScore: ({ grading }) => removed || unscalable(grading),
      earlier: earlierPoints.map((was) => withPointsOf(quiz, was)),
    },
  });
  const retaken = retakenKeys(responses);
  await rescoreEarlierAttemptGrades({
    sessionId,
    responseKeys: retaken,
    regrade: (grading) => (unscalable(grading) ? [] : regrade(grading)),
  });
  const changedIds = Object.keys(synced).filter(
    (id) => replacedPoints(synced[id]).length > 0
  );
  if (
    moved &&
    !added &&
    !removed &&
    retaken.length > 0 &&
    !responses.some(({ response }) => unsafeToRescore(response.grading)) &&
    !(await anyAttemptMatches(sessionId, retaken, unsafeToRescore))
  )
    await recomputeQuizAttemptScores(sessionId, changedIds).catch(
      (err: unknown) =>
        logError('quizSyncPoints.earlierAttempts', err, { sessionId })
    );
  await runTransaction(db, async (tx) => {
    const current = (await tx.get(assignmentRef)).data() as
      QuizAssignment | undefined;
    if (current?.pendingSyncVersion !== sync.syncedVersion) return;
    tx.update(assignmentRef, {
      sync,
      pendingSyncVersion: deleteField(),
      pendingSyncFrom: deleteField(),
      pendingSyncTagged: deleteField(),
    });
  });
}

export const taggedBefore = (
  assignment: QuizAssignment,
  version: number
): boolean =>
  assignment.pendingSyncVersion === version &&
  assignment.pendingSyncTagged === true;

export function startPointsSync(
  batch: WriteBatch,
  assignmentRef: DocumentReference,
  opts: {
    sessionId: string;
    assignment: QuizAssignment;
    previous: QuizAssignmentSyncLinkage;
    version: number;
    served: ServedQuestions;
    content: Omit<QuizData, 'id' | 'createdAt' | 'updatedAt'>;
    tagged: boolean;
  }
): { sync: QuizAssignmentSyncLinkage; finish: () => Promise<void> } {
  const { sessionId, assignment, previous, version, served, content } = opts;
  const sync = { groupId: previous.groupId, syncedVersion: version };
  const {
    points,
    previous: was,
    moved,
  } = planSyncedPoints(served, content.questions, assignment.syncedPoints);
  const resumes = assignment.pendingSyncVersion !== undefined;
  const rescales =
    resumes || Object.values(points).some((p) => replacedPoints(p).length > 0);
  if (content.questions.length > 0)
    recordSyncedPoints(
      batch,
      assignmentRef,
      points,
      rescales ? { version, tagged: opts.tagged, previous: was } : null
    );
  if (!rescales) return { sync, finish: () => Promise.resolve() };
  return {
    sync: previous,
    finish: () =>
      finishSyncedPoints({
        assignmentRef,
        sessionId,
        quiz: {
          ...content,
          id: assignment.quizId,
          createdAt: assignment.createdAt,
          updatedAt: Date.now(),
        },
        sync,
        moved: moved || resumes,
      }),
  };
}
