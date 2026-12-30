import { collection } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { QuizResponse } from '@/types';
import { readAllDocsPaged } from '@/utils/firestorePaging';
import {
  QUIZ_SESSIONS_COLLECTION,
  RESPONSES_COLLECTION,
} from '../useQuizSession';
import { hasStudentsWithAttemptsLeft } from './publishGrading';
import { readPublishSession } from './writers';

export async function loadHasAttemptsLeft(
  assignmentId: string
): Promise<boolean> {
  const { session } = await readPublishSession(assignmentId);
  if (!hasStudentsWithAttemptsLeft(session, [])) return false;
  if ((session?.attemptLimit ?? null) === null) return true;
  const docs = await readAllDocsPaged(
    collection(db, QUIZ_SESSIONS_COLLECTION, assignmentId, RESPONSES_COLLECTION)
  );
  return hasStudentsWithAttemptsLeft(
    session,
    docs.map((d) => d.data() as QuizResponse)
  );
}
