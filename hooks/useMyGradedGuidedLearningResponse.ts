import { useEffect, useMemo, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';
import type { GuidedLearningResponse, GuidedLearningSession } from '@/types';
import { glGradeRef } from '@/utils/guidedLearningGradeDocs';
import {
  glSubmittedAt,
  readGuidedLearningGrade,
} from '@/functions/src/shared/readGuidedLearningGrade';
import { resultsPublishedToStudent } from '@/utils/quizResultsVisibility';
import { logError } from '@/utils/logError';

export function useMyGradedGuidedLearningResponse(
  session: GuidedLearningSession | null | undefined,
  response: GuidedLearningResponse | null
): GuidedLearningResponse | null {
  const sessionId = session?.id;
  const responseKey =
    session &&
    response &&
    glSubmittedAt(response) !== null &&
    !Number.isFinite(response.score) &&
    resultsPublishedToStudent(session, response)
      ? response.studentAnonymousId
      : null;
  const [loaded, setLoaded] = useState<{
    path: string;
    grade: Record<string, unknown> | undefined;
  } | null>(null);

  useEffect(() => {
    if (!sessionId || !responseKey) return;
    const path = `${sessionId}/${responseKey}`;
    return onSnapshot(
      glGradeRef(sessionId, responseKey),
      (snap) => setLoaded({ path, grade: snap.data() }),
      (err) => {
        if (err.code === 'permission-denied') return;
        logError('useMyGradedGuidedLearningResponse', err, { sessionId });
      }
    );
  }, [sessionId, responseKey]);

  const grade =
    responseKey && loaded?.path === `${sessionId}/${responseKey}`
      ? loaded.grade
      : undefined;
  return useMemo(
    () => (response ? readGuidedLearningGrade(response, grade) : response),
    [response, grade]
  );
}
