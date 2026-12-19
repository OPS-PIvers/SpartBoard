import { useEffect, useState } from 'react';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { AssignmentKind } from '@/components/assignmentsHub/useUnifiedAssignments';
import type { AssignmentStudentStatus } from '@/components/assignmentsHub/AssignmentStatusChip';
import {
  deriveQuizStudentStatus,
  deriveCompletedAtStudentStatus,
  deriveSubmissionStudentStatus,
  deriveWritingStudentStatus,
} from '@/utils/assignmentStudentStatus';

export const SESSIONS_COLLECTION_BY_KIND: Record<AssignmentKind, string> = {
  quiz: 'quiz_sessions',
  'video-activity': 'video_activity_sessions',
  'guided-learning': 'guided_learning_sessions',
  'mini-app': 'mini_app_sessions',
  flashcards: 'flashcard_sessions',
  writing: 'writing_assignment_sessions',
  'activity-wall': 'activity_wall_sessions',
};

export const SUBCOLLECTION_BY_KIND: Record<AssignmentKind, string> = {
  quiz: 'responses',
  'video-activity': 'responses',
  'guided-learning': 'responses',
  'mini-app': 'submissions',
  flashcards: 'progress',
  writing: 'responses',
  'activity-wall': 'submissions',
};

export interface AssignmentRosterStatusResult {
  statusByUid: Map<string, AssignmentStudentStatus>;
  totalQuestions: number | null;
  loading: boolean;
}

const EMPTY_RESULT: AssignmentRosterStatusResult = {
  statusByUid: new Map(),
  totalQuestions: null,
  loading: false,
};

const LOADING_RESULT: AssignmentRosterStatusResult = {
  statusByUid: new Map(),
  totalQuestions: null,
  loading: true,
};

export function useAssignmentRosterStatus(
  kind: AssignmentKind | null | undefined,
  sessionId: string | null | undefined
): AssignmentRosterStatusResult {
  const selectionKey = `${kind ?? ''}::${sessionId ?? ''}`;
  const [result, setResult] = useState<AssignmentRosterStatusResult>(() =>
    kind && sessionId ? LOADING_RESULT : EMPTY_RESULT
  );
  const [prevSelectionKey, setPrevSelectionKey] = useState(selectionKey);
  if (prevSelectionKey !== selectionKey) {
    setPrevSelectionKey(selectionKey);
    setResult(kind && sessionId ? LOADING_RESULT : EMPTY_RESULT);
  }

  useEffect(() => {
    if (!kind || !sessionId) return;

    const sessionsCollection = SESSIONS_COLLECTION_BY_KIND[kind];
    const subcollection = SUBCOLLECTION_BY_KIND[kind];

    let latestDocsStatus = new Map<string, AssignmentStudentStatus>();
    let latestTotalQuestions: number | null = null;
    let docsLoaded = false;
    let sessionLoaded = kind !== 'quiz';

    const emit = () => {
      if (!docsLoaded) return;
      setResult({
        statusByUid: new Map(latestDocsStatus),
        totalQuestions: latestTotalQuestions,
        loading: !sessionLoaded,
      });
    };

    const unsubDocs = onSnapshot(
      collection(db, sessionsCollection, sessionId, subcollection),
      (snap) => {
        const next = new Map<string, AssignmentStudentStatus>();
        snap.forEach((d) => {
          const data = d.data();
          if (kind === 'quiz') {
            next.set(d.id, deriveQuizStudentStatus(data));
          } else if (kind === 'writing') {
            next.set(d.id, deriveWritingStudentStatus(data));
          } else if (kind === 'mini-app') {
            next.set(d.id, deriveSubmissionStudentStatus(true));
          } else if (kind === 'flashcards') {
            const submittedAt =
              typeof data.submittedAt === 'number' ? data.submittedAt : null;
            next.set(d.id, deriveCompletedAtStudentStatus(submittedAt, true));
          } else {
            const completedAt =
              typeof data.completedAt === 'number' ? data.completedAt : null;
            next.set(d.id, deriveCompletedAtStudentStatus(completedAt, true));
          }
        });
        latestDocsStatus = next;
        docsLoaded = true;
        emit();
      },
      () => {
        docsLoaded = true;
        emit();
      }
    );

    const unsubSession =
      kind === 'quiz'
        ? onSnapshot(
            doc(db, sessionsCollection, sessionId),
            (snap) => {
              const data = snap.data();
              latestTotalQuestions =
                typeof data?.totalQuestions === 'number'
                  ? data.totalQuestions
                  : null;
              sessionLoaded = true;
              emit();
            },
            () => {
              sessionLoaded = true;
              emit();
            }
          )
        : null;

    return () => {
      unsubDocs();
      unsubSession?.();
    };
  }, [kind, sessionId]);

  return result;
}
