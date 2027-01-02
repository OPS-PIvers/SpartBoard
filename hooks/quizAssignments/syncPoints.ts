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
  questionPoints,
  readSyncedPoints,
  replacedPoints,
  servedPoints,
  type SyncedPoints,
  type SyncedPointsById,
} from '@/functions/src/shared/syncedPoints';
import {
  rescoreEarlierAttemptGrades,
  rescoreResponseGrades,
  type GradeRescorer,
} from '@/hooks/quizGradeRescore';
import type {
  QuizAssignment,
  QuizAssignmentSyncLinkage,
  QuizData,
  QuizPublicQuestion,
  QuizQuestion,
  WrittenAnswerGrade,
} from '@/types';
import { questionIdOfGradingKey } from '@/utils/mediaGrading';
import {
  movePaperWithGrade,
  scalePaperScore,
  scaleScore,
  withScaledFrom,
} from '@/utils/scaleScore';

export function planSyncedPoints(
  served: ReadonlyMap<string, Pick<QuizPublicQuestion, 'points'>>,
  questions: readonly Pick<QuizQuestion, 'id' | 'points'>[],
  recorded: unknown
): SyncedPointsById | null {
  const known = readSyncedPoints(recorded);
  const plan: SyncedPointsById = {};
  for (const q of questions) {
    const to = questionPoints(q.points);
    const shown = served.get(q.id);
    const before = Object.hasOwn(known, q.id) ? known[q.id] : undefined;
    const moved =
      !!shown && servedPoints(shown.points) !== servedPoints(q.points);
    if (!before && !moved) continue;
    plan[q.id] = {
      from: [
        ...new Set([
          ...(before ? [...before.from, before.to] : []),
          ...(moved ? [servedPoints(shown.points)] : []),
          to,
        ]),
      ],
      to,
    };
  }
  return Object.keys(plan).length > 0 ? plan : null;
}

function recordSyncedPoints(
  batch: WriteBatch,
  assignmentRef: DocumentReference,
  plan: SyncedPointsById,
  version: number
): void {
  batch.set(
    assignmentRef,
    {
      pendingSyncVersion: version,
      syncedPoints: Object.fromEntries(
        Object.entries(plan).map(([id, { from, to }]) => [
          id,
          { from: arrayUnion(...from), to },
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

async function finishSyncedPoints(opts: {
  assignmentRef: DocumentReference;
  sessionId: string;
  quiz: QuizData;
  sync: QuizAssignmentSyncLinkage;
}): Promise<void> {
  const { assignmentRef, sessionId, quiz, sync } = opts;
  const regrade = syncedPointsRescorer(
    readSyncedPoints((await getDoc(assignmentRef)).data()?.syncedPoints)
  );
  const retaken = await rescoreResponseGrades({
    sessionId,
    quiz,
    regrade,
    includes: (response) => regrade(response.grading).length > 0,
  });
  await rescoreEarlierAttemptGrades({
    sessionId,
    responseKeys: retaken,
    regrade,
  });
  await runTransaction(db, async (tx) => {
    const current = (await tx.get(assignmentRef)).data() as
      QuizAssignment | undefined;
    if (current?.pendingSyncVersion !== sync.syncedVersion) return;
    tx.update(assignmentRef, { sync, pendingSyncVersion: deleteField() });
  });
}

export function startPointsSync(
  batch: WriteBatch,
  assignmentRef: DocumentReference,
  opts: {
    sessionId: string;
    assignment: QuizAssignment;
    previous: QuizAssignmentSyncLinkage;
    version: number;
    served: ReadonlyMap<string, Pick<QuizPublicQuestion, 'points'>>;
    content: Omit<QuizData, 'id' | 'createdAt' | 'updatedAt'>;
  }
): { sync: QuizAssignmentSyncLinkage; finish: () => Promise<void> } {
  const { sessionId, assignment, previous, version, served, content } = opts;
  const sync = { groupId: previous.groupId, syncedVersion: version };
  const plan = planSyncedPoints(
    served,
    content.questions,
    assignment.syncedPoints
  );
  if (!plan) return { sync, finish: () => Promise.resolve() };
  recordSyncedPoints(batch, assignmentRef, plan, version);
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
      }),
  };
}
