import {
  collection,
  doc,
  type DocumentReference,
  FieldPath,
  getDoc,
  getDocs,
  runTransaction,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type {
  QuizData,
  QuizResponse,
  QuizSession,
  WrittenAnswerGrade,
} from '@/types';
import {
  QUIZ_SESSIONS_COLLECTION,
  RESPONSES_COLLECTION,
} from '@/hooks/quizSession/collections';
import {
  applyGradeWrite,
  QUIZ_ASSIGNMENTS_COLLECTION,
} from '@/hooks/quizAssignments/writers';
import {
  buildResponseGradingContext,
  gradeResponseForPublish,
  publishScoreFields,
  refreshedKeyFields,
  rescoreReveals,
  verdictsPatch,
  type PublishGrade,
} from '@/hooks/quizAssignments/publishGrading';
import { quizGradeDoc, quizGradeRef } from '@/hooks/quizAssignments/gradeDocs';
import {
  hasEarlierAttempts,
  type QuizAttemptCopy,
} from '@/hooks/useQuizResponseAttempts';

export type GradeRescorer = (
  grading: QuizResponse['grading']
) => Array<[string, WrittenAnswerGrade]>;

export interface KeyedResponse {
  key: string;
  response: QuizResponse;
}

type FieldUpdate = [string | FieldPath, unknown];

function samePublishedScore(data: QuizResponse, graded: PublishGrade): boolean {
  const { score, scorePoints } = data;
  if (graded.score !== score) return false;
  if (
    scorePoints &&
    (Math.abs((graded.points?.earned ?? NaN) - scorePoints.earned) > 1e-6 ||
      Math.abs((graded.points?.possible ?? NaN) - scorePoints.possible) > 1e-6)
  )
    return false;
  return (data.answers ?? []).every(
    (a, i) =>
      typeof a.isCorrect !== 'boolean' ||
      graded.answers[i]?.isCorrect === a.isCorrect
  );
}

export async function rescoreResponseGrades(opts: {
  sessionId: string;
  quiz: QuizData;
  regrade: GradeRescorer;
  includes: (response: QuizResponse) => boolean;
  pointsOnly?: {
    keepsScore: (response: QuizResponse) => boolean;
    earlier: readonly QuizData[];
  };
}): Promise<KeyedResponse[]> {
  const { sessionId, regrade, pointsOnly } = opts;
  const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, sessionId);
  const session = (await getDoc(sessionRef)).data() as QuizSession | undefined;
  if (!session) return [];
  const assignmentSnap = await getDoc(
    doc(
      db,
      'users',
      session.teacherUid,
      QUIZ_ASSIGNMENTS_COLLECTION,
      session.assignmentId ?? sessionId
    )
  );
  const contextOf = (quiz: QuizData) => ({
    ...buildResponseGradingContext(quiz, assignmentSnap.data()),
    sections: session.sections?.length ? session.sections : undefined,
  });
  const ctx = contextOf(opts.quiz);
  const earlier = pointsOnly?.earlier.map(contextOf) ?? [];
  const mayRescore = (data: QuizResponse, key: string) =>
    typeof data.score === 'number' &&
    (!pointsOnly ||
      (!pointsOnly.keepsScore(data) &&
        earlier.some((was) =>
          samePublishedScore(data, gradeResponseForPublish(data, was, key))
        )));
  const responses = await getDocs(collection(sessionRef, RESPONSES_COLLECTION));
  const touched = responses.docs.filter((d) =>
    opts.includes(d.data() as QuizResponse)
  );
  const failures: unknown[] = [];
  for (let i = 0; i < touched.length; i += 20) {
    const results = await Promise.allSettled(
      touched.slice(i, i + 20).map((d) =>
        runTransaction(db, async (tx) => {
          const data = (await tx.get(d.ref)).data() as QuizResponse | undefined;
          if (!data) return;
          const regraded = regrade(data.grading);
          const fields: FieldUpdate[] = regraded.map(([key, grade]) => [
            new FieldPath('grading', key),
            grade,
          ]);
          const next: QuizResponse = regraded.length
            ? {
                ...data,
                grading: { ...data.grading, ...Object.fromEntries(regraded) },
              }
            : data;
          let rescored: PublishGrade | null = null;
          let written = next.answers;
          if (mayRescore(data, d.id)) {
            const graded = gradeResponseForPublish(next, ctx, d.id);
            if (graded.score !== null) {
              rescored = graded;
              const shown = rescoreReveals(data, session, Date.now());
              if (data.scoreClearedBy) fields.push(['scoreClearedBy', null]);
              fields.push(
                ...Object.entries({
                  ...publishScoreFields(graded),
                  ...(pointsOnly
                    ? {}
                    : refreshedKeyFields(
                        next,
                        graded,
                        opts.quiz,
                        d.id,
                        ctx,
                        shown.classKey
                      )),
                })
              );
              const answers = verdictsPatch(data, graded, shown.verdicts);
              if (answers) {
                fields.push(['answers', answers]);
                written = answers;
              }
            }
          }
          if (fields.length === 0) return;
          const [[field, value], ...rest] = fields;
          tx.update(d.ref, field, value, ...rest.flat());
          applyGradeWrite(tx, {
            ref: quizGradeRef(sessionId, d.id),
            data: quizGradeDoc(
              { ...next, answers: written },
              rescored,
              session.scoreVisibility,
              Date.now()
            ),
          });
        })
      )
    );
    for (const r of results)
      if (r.status === 'rejected') failures.push(r.reason);
  }
  if (failures.length) throw failures[0];
  return responses.docs.map((d) => ({
    key: d.id,
    response: d.data() as QuizResponse,
  }));
}

export const retakenKeys = (responses: readonly KeyedResponse[]): string[] =>
  responses
    .filter(({ response }) => hasEarlierAttempts(response))
    .map(({ key }) => key);

export const attemptCopiesOf = async (sessionId: string, responseKey: string) =>
  (
    await getDocs(
      collection(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        responseKey,
        'attempts'
      )
    )
  ).docs.filter((d) => (d.data() as QuizAttemptCopy).closed === true);

export async function rescoreEarlierAttemptGrades(opts: {
  sessionId: string;
  responseKeys: string[];
  regrade: GradeRescorer;
}): Promise<void> {
  const { regrade } = opts;
  const rescoreCopy = (ref: DocumentReference) =>
    runTransaction(db, async (tx) => {
      const data = (await tx.get(ref)).data() as QuizAttemptCopy | undefined;
      if (data?.closed !== true) return;
      const regraded = regrade(data.grading);
      if (regraded.length === 0) return;
      const [[field, value], ...rest] = regraded.map(
        ([gradeKey, grade]): FieldUpdate => [
          new FieldPath('grading', gradeKey),
          grade,
        ]
      );
      tx.update(ref, field, value, ...rest.flat());
    });
  const failures: unknown[] = [];
  for (let i = 0; i < opts.responseKeys.length; i += 20) {
    const results = await Promise.allSettled(
      opts.responseKeys.slice(i, i + 20).map(async (key) => {
        const copies = await attemptCopiesOf(opts.sessionId, key);
        const written = await Promise.allSettled(
          copies.map((copy) => rescoreCopy(copy.ref))
        );
        for (const w of written) if (w.status === 'rejected') throw w.reason;
      })
    );
    for (const r of results)
      if (r.status === 'rejected') failures.push(r.reason);
  }
  if (failures.length) throw failures[0];
}
