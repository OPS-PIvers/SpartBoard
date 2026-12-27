import {
  arrayUnion,
  collection,
  doc,
  FieldPath,
  getDoc,
  getDocs,
  runTransaction,
  updateDoc,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { QuizData, QuizResponse, QuizSession } from '@/types';
import {
  buildResponseGradingContext,
  gradeResponseForPublish,
  publishScoreFields,
  rescoreReveals,
  verdictsPatch,
} from '@/hooks/useQuizAssignments';
import {
  QUIZ_SESSIONS_COLLECTION,
  RESPONSES_COLLECTION,
} from '@/hooks/useQuizSession';
import { ANY_LOCALE } from '@/utils/quizFibAnswers';
import { quizGradeDoc, quizGradeRef } from '@/hooks/quizAssignments/gradeDocs';
import { applyGradeWrite } from '@/hooks/quizAssignments/writers';
import { rescoreQuizAttempts } from '@/utils/rescoreQuizAttempts';
import { logError } from '@/utils/logError';

const takesRescore = (data: QuizResponse): boolean =>
  typeof data.score === 'number' ||
  (data.scoreClearedBy === 'newScan' && data.status === 'completed');

export async function acceptFibAnswer(opts: {
  sessionId: string;
  questionId: string;
  answer: string;
  quiz: QuizData;
}): Promise<boolean> {
  const answer = opts.answer.trim();
  if (!answer) return false;
  const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, opts.sessionId);
  const session = (await getDoc(sessionRef)).data() as QuizSession | undefined;
  if (!session) throw new Error('This assignment is no longer available.');
  const assignmentRef = doc(
    db,
    'users',
    session.teacherUid,
    'quiz_assignments',
    session.assignmentId ?? opts.sessionId
  );
  await updateDoc(
    assignmentRef,
    new FieldPath('localizedFibAnswers', opts.questionId, ANY_LOCALE),
    arrayUnion(answer)
  );
  const ctx = {
    ...buildResponseGradingContext(
      opts.quiz,
      (await getDoc(assignmentRef)).data()
    ),
    sections: session.sections?.length ? session.sections : undefined,
  };
  const responses = await getDocs(collection(sessionRef, RESPONSES_COLLECTION));
  const scored = responses.docs.filter((d) =>
    takesRescore(d.data() as QuizResponse)
  );
  for (let i = 0; i < scored.length; i += 20) {
    await Promise.all(
      scored.slice(i, i + 20).map((d) =>
        runTransaction(db, async (tx) => {
          const fresh = await tx.get(d.ref);
          const data = fresh.data() as QuizResponse | undefined;
          if (!data || !takesRescore(data)) return;
          const graded = gradeResponseForPublish(data, ctx, d.id);
          if (graded.score === null) return;
          const cleared = typeof data.score !== 'number';
          const reveals = rescoreReveals(
            cleared ? { ...data, score: graded.score } : data,
            session,
            Date.now()
          ).verdicts;
          const answers =
            cleared && reveals
              ? graded.answers
              : verdictsPatch(data, graded, reveals);
          tx.update(d.ref, {
            ...publishScoreFields(graded),
            ...(answers ? { answers } : {}),
            ...(data.scoreClearedBy ? { scoreClearedBy: null } : {}),
          });
          applyGradeWrite(tx, {
            ref: quizGradeRef(opts.sessionId, d.id),
            data: quizGradeDoc(
              { ...data, answers: answers ?? data.answers },
              graded,
              session.scoreVisibility,
              Date.now()
            ),
          });
        })
      )
    );
  }
  try {
    const { failures } = await rescoreQuizAttempts(
      opts.sessionId,
      opts.questionId
    );
    return !(failures > 0);
  } catch (err) {
    logError('acceptFibAnswer.rescoreQuizAttempts', err, {
      sessionId: opts.sessionId,
    });
    return false;
  }
}
