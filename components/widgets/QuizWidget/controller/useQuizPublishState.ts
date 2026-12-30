import { useState, useMemo } from 'react';
import { useBulkPublishRequest } from '@/hooks/useBulkPublishRequest';
import { type QuizAssignment } from '@/types';

import type { UseQuizAssignmentsResult } from '@/hooks/useQuizAssignments';

interface UseQuizPublishStateArgs {
  countPendingPaperTranscripts: UseQuizAssignmentsResult['countPendingPaperTranscripts'];
  loadHasAttemptsLeft: (assignmentId: string) => Promise<boolean>;
}

export const useQuizPublishState = ({
  countPendingPaperTranscripts,
  loadHasAttemptsLeft,
}: UseQuizPublishStateArgs) => {
  const [publishingAssignment, setPublishingAssignment] =
    useState<QuizAssignment | null>(null);
  const [publishInProgressFor, setPublishInProgressFor] =
    useState<QuizAssignment | null>(null);
  const [publishEndsAssignment, setPublishEndsAssignment] = useState(false);
  const [bulkPublishing, setBulkPublishing] = useState<QuizAssignment[] | null>(
    null
  );
  const bulkPublish = useBulkPublishRequest(setBulkPublishing);
  const requestPublishScores = (a: QuizAssignment) => {
    setPublishEndsAssignment(false);
    if (a.status === 'inactive') setPublishingAssignment(a);
    else setPublishInProgressFor(a);
  };
  const publishWrittenReturn = useMemo(() => {
    if (publishingAssignment)
      return publishingAssignment.hasPaperWritten
        ? {
            initialMode: publishingAssignment.writtenReturnMode,
            loadPendingCount: () =>
              countPendingPaperTranscripts(publishingAssignment.id),
          }
        : undefined;
    const paper = (bulkPublishing ?? []).filter((a) => a.hasPaperWritten);
    return paper.length > 0
      ? {
          initialMode: paper.every(
            (a) => a.writtenReturnMode === paper[0].writtenReturnMode
          )
            ? paper[0].writtenReturnMode
            : undefined,
          loadPendingCount: async () =>
            (
              await Promise.all(
                paper.map((a) => countPendingPaperTranscripts(a.id))
              )
            ).reduce((x, y) => x + y, 0),
        }
      : undefined;
  }, [publishingAssignment, bulkPublishing, countPendingPaperTranscripts]);

  const loadAnswersHeld = useMemo(() => {
    const open = (
      publishingAssignment
        ? publishEndsAssignment
          ? []
          : [publishingAssignment]
        : (bulkPublishing ?? [])
    ).filter((a) => a.status !== 'inactive');
    return open.length > 0
      ? async () =>
          (await Promise.all(open.map((a) => loadHasAttemptsLeft(a.id)))).some(
            Boolean
          )
      : undefined;
  }, [
    publishingAssignment,
    publishEndsAssignment,
    bulkPublishing,
    loadHasAttemptsLeft,
  ]);

  return {
    publishingAssignment,
    setPublishingAssignment,
    publishInProgressFor,
    setPublishInProgressFor,
    publishEndsAssignment,
    setPublishEndsAssignment,
    bulkPublishing,
    bulkPublish,
    requestPublishScores,
    publishWrittenReturn,
    loadAnswersHeld,
  };
};
