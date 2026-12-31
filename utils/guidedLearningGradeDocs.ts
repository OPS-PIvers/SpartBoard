import { doc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { GuidedLearningResponse, TurnInStamp } from '@/types';
import { quizGradeStamp } from '@/functions/src/shared/readQuizGrade';
import { glSubmittedAt } from '@/functions/src/shared/readGuidedLearningGrade';

export const GL_GRADES_COLLECTION = 'grades';

export interface GlGradeDoc {
  score: number;
  attempt: number;
  updatedAt: number;
}

export const glGradeRef = (sessionId: string, responseKey: string) =>
  doc(
    db,
    'guided_learning_sessions',
    sessionId,
    GL_GRADES_COLLECTION,
    responseKey
  );

export const glGradeDoc = (
  response: Pick<GuidedLearningResponse, 'completedAt'> & {
    turnIn?: TurnInStamp;
  },
  score: number,
  now: number
): GlGradeDoc => ({
  score,
  attempt: 0,
  updatedAt: quizGradeStamp({ submittedAt: glSubmittedAt(response) }, now),
});
