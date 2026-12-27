import { doc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  QUIZ_SESSIONS_COLLECTION,
  RESPONSES_COLLECTION,
} from '@/hooks/quizSession/collections';

export const quizResponseRef = (sessionId: string, responseKey: string) =>
  doc(
    db,
    QUIZ_SESSIONS_COLLECTION,
    sessionId,
    RESPONSES_COLLECTION,
    responseKey
  );
