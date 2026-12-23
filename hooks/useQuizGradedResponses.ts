import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { QuizResponse, QuizSession } from '@/types';
import { QUIZ_SESSIONS_COLLECTION } from '@/hooks/quizSession/collections';
import {
  QUIZ_GRADES_COLLECTION,
  quizGradeRef,
} from '@/hooks/quizAssignments/gradeDocs';
import { applyQuizGrades, type QuizGradesByKey } from '@/utils/applyQuizGrades';
import { readQuizGrade } from '@/utils/readQuizGrade';
import { resolveResultsVisibility } from '@/utils/quizResultsVisibility';
import { logError } from '@/utils/logError';

export function subscribeQuizGrades(
  sessionId: string,
  onGrades: (grades: QuizGradesByKey) => void
): () => void {
  return onSnapshot(
    collection(db, QUIZ_SESSIONS_COLLECTION, sessionId, QUIZ_GRADES_COLLECTION),
    (snap) => onGrades(new Map(snap.docs.map((d) => [d.id, d.data()]))),
    (err) => logError('subscribeQuizGrades', err, { sessionId })
  );
}

export function useQuizGradedResponses(
  sessionId: string | null | undefined,
  responses: QuizResponse[]
): QuizResponse[] {
  const listenId =
    sessionId && responses.some((r) => r.status === 'completed')
      ? sessionId
      : null;
  const [loaded, setLoaded] = useState<{
    sessionId: string;
    grades: QuizGradesByKey;
  } | null>(null);

  useEffect(() => {
    if (!listenId) return;
    return subscribeQuizGrades(listenId, (grades) =>
      setLoaded({ sessionId: listenId, grades })
    );
  }, [listenId]);

  const grades =
    listenId && loaded?.sessionId === listenId ? loaded.grades : null;
  return useMemo(() => applyQuizGrades(responses, grades), [responses, grades]);
}

type MyResponseSession = Parameters<typeof resolveResultsVisibility>[0] &
  Pick<QuizSession, 'id'>;

function gradeReadKey(
  session: MyResponseSession | null | undefined,
  response: QuizResponse | null | undefined
): string | null {
  if (!session || !response?._responseKey) return null;
  if (response.status !== 'completed') return null;
  return gradePublishedToStudent(session, response)
    ? response._responseKey
    : null;
}

export function gradePublishedToStudent(
  session: Parameters<typeof resolveResultsVisibility>[0],
  response: Parameters<typeof resolveResultsVisibility>[1]
): boolean {
  const published = resolveResultsVisibility(session, response);
  return published.source === 'student'
    ? published.visibility !== 'none'
    : (session?.scoreVisibility ?? 'none') !== 'none';
}

export function useMyGradedQuizResponse<T extends QuizResponse>(
  session: MyResponseSession | null | undefined,
  response: T | null
): T | null {
  const sessionId = session?.id;
  const responseKey = gradeReadKey(session, response);
  const [loaded, setLoaded] = useState<{
    path: string;
    grade: Record<string, unknown> | undefined;
  } | null>(null);

  useEffect(() => {
    if (!sessionId || !responseKey) return;
    const path = `${sessionId}/${responseKey}`;
    return onSnapshot(
      quizGradeRef(sessionId, responseKey),
      (snap) => setLoaded({ path, grade: snap.data() }),
      (err) => logError('useMyGradedQuizResponse', err, { sessionId })
    );
  }, [sessionId, responseKey]);

  const grade =
    responseKey && loaded?.path === `${sessionId}/${responseKey}`
      ? loaded.grade
      : undefined;
  return useMemo(
    () => (response ? readQuizGrade(response, grade) : response),
    [response, grade]
  );
}
