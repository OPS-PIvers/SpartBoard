import {
  collection,
  doc,
  FieldPath,
  getDoc,
  getDocs,
  runTransaction,
  updateDoc,
  type DocumentReference,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  questionPoints,
  type SyncedPoints,
} from '@/functions/src/shared/syncedPoints';
import {
  QUIZ_SESSIONS_COLLECTION,
  RESPONSES_COLLECTION,
} from '@/hooks/quizSession/collections';
import {
  hasEarlierAttempts,
  type QuizAttemptCopy,
} from '@/hooks/useQuizResponseAttempts';
import {
  isFreeResponseType,
  type QuizPublicQuestion,
  type QuizQuestion,
  type QuizResponse,
  type QuizSession,
  type WrittenAnswerGrade,
} from '@/types';
import { mapWithConcurrency } from '@/utils/mapWithConcurrency';
import { questionIdOfGradingKey } from '@/utils/mediaGrading';
import {
  movePaperWithGrade,
  scalePaperScore,
  scaleScore,
  withScaledFrom,
} from '@/utils/scaleScore';
import { quizGradeDoc, quizGradeRef } from './gradeDocs';
import { applyGradeWrite } from './writers';

async function keyedPoints(
  keyRef: DocumentReference
): Promise<Map<string, number>> {
  const questions: unknown = (await getDoc(keyRef)).data()?.questions;
  return new Map(
    (Array.isArray(questions)
      ? (questions as Pick<QuizQuestion, 'id' | 'points'>[])
      : []
    ).map((q) => [q.id, questionPoints(q.points)])
  );
}

export async function pointsOfSync(
  version: number,
  at: number,
  questions: readonly Pick<QuizQuestion, 'id' | 'points'>[],
  served: ReadonlyMap<string, Pick<QuizPublicQuestion, 'type' | 'points'>>,
  last: SyncedPoints | undefined,
  keyRef: DocumentReference
): Promise<SyncedPoints> {
  const keyed = last ? null : await keyedPoints(keyRef);
  const before = (id: string): number | undefined => {
    const question = served.get(id);
    if (!question) return undefined;
    return isFreeResponseType(question.type)
      ? questionPoints(question.points)
      : (last?.points[id] ?? keyed?.get(id));
  };
  const moved = questions.flatMap(({ id, points }) => {
    const old = before(id);
    return old === undefined || old === questionPoints(points) ? [] : [id];
  });
  return {
    version,
    at,
    points: {
      ...last?.points,
      ...Object.fromEntries(
        questions.map((q) => [q.id, questionPoints(q.points)])
      ),
    },
    moved: [...new Set([...(last?.moved ?? []), ...moved])],
  };
}

export function scaleGradeTo(
  grade: WrittenAnswerGrade,
  to: number
): WrittenAnswerGrade | null {
  const { pointsMax, pointsAwarded, paperScore } = grade;
  if (to <= 0 || grade.excused || pointsMax === undefined) return null;
  const scaledPaper =
    paperScore?.max === undefined
      ? null
      : scalePaperScore(paperScore, [paperScore.max], to);
  if (pointsMax <= 0 || pointsMax === to || !Number.isFinite(pointsAwarded))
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

function scaledGrading(
  grading: QuizResponse['grading'],
  points: SyncedPoints['points']
): Record<string, WrittenAnswerGrade> | null {
  const scaled = Object.entries(grading ?? {}).flatMap(([key, grade]) => {
    const id = questionIdOfGradingKey(key);
    const next = Object.hasOwn(points, id)
      ? scaleGradeTo(grade, points[id])
      : null;
    return next ? [[key, next] as const] : [];
  });
  return scaled.length > 0 ? Object.fromEntries(scaled) : null;
}

async function scaleSavedGrades(
  sessionId: string,
  points: SyncedPoints['points'],
  scoreVisibility: QuizSession['scoreVisibility']
): Promise<void> {
  const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, sessionId);
  const scaleIn = (ref: DocumentReference, isResponse: boolean) =>
    runTransaction(db, async (tx) => {
      const data = (await tx.get(ref)).data() as QuizResponse | undefined;
      const scaled = scaledGrading(data?.grading, points);
      if (!data || !scaled) return;
      const [[field, value], ...rest] = Object.entries(scaled).map(
        ([key, grade]) => [new FieldPath('grading', key), grade] as const
      );
      tx.update(ref, field, value, ...rest.flat());
      if (!isResponse) return;
      applyGradeWrite(tx, {
        ref: quizGradeRef(sessionId, ref.id),
        data: quizGradeDoc(
          { ...data, grading: { ...data.grading, ...scaled } },
          null,
          scoreVisibility,
          Date.now()
        ),
      });
    });
  const responses = (
    await getDocs(collection(sessionRef, RESPONSES_COLLECTION))
  ).docs;
  await mapWithConcurrency(responses, 20, async (d) => {
    const data = d.data() as QuizResponse;
    if (scaledGrading(data.grading, points)) await scaleIn(d.ref, true);
    if (!hasEarlierAttempts(data)) return;
    const copies = await getDocs(collection(d.ref, 'attempts'));
    for (const copy of copies.docs) {
      const { closed, grading } = copy.data() as QuizAttemptCopy;
      if (closed === true && scaledGrading(grading, points))
        await scaleIn(copy.ref, false);
    }
  });
}

export async function finishSync(
  assignmentRef: DocumentReference,
  { version, points }: SyncedPoints,
  {
    groupId,
    scoreVisibility,
  }: { groupId: string } & Pick<QuizSession, 'scoreVisibility'>
): Promise<void> {
  await scaleSavedGrades(assignmentRef.id, points, scoreVisibility);
  await updateDoc(assignmentRef, { sync: { groupId, syncedVersion: version } });
}
