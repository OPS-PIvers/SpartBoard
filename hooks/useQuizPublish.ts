import type {
  QuizAssignment,
  QuizData,
  QuizMetadata,
  ResultsProtection,
  Toast,
  WrittenReturnMode,
} from '@/types';
import type { AuthContextType } from '@/context/AuthContextValue';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { UseQuizAssignmentsResult } from '@/hooks/useQuizAssignments';
import type { PublishScoresVisibility } from '@/components/common/library/PublishScoresModal';
import { runBulkPublish } from '@/components/common/library/assigned/bulkPublish';
import { requestClassroomFinalGradeToken } from '@/components/classroomAddon/gisOAuth';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import { getClassroomAttachments } from '@/utils/classroomAttachments';
import { hasValidMaxPoints } from '@/utils/runClassroomGradePush';
import { runPublishGradePush } from '@/utils/publishGradePush';
import { logError } from '@/utils/logError';

interface UseQuizPublishArgs {
  user: AuthContextType['user'];
  quizzes: QuizMetadata[];
  addToast: DashboardContextValue['addToast'];
  canAssignToClassroom: boolean;
  paperSheets: { enabled: boolean };
  updateAppSettings: AuthContextType['updateAppSettings'];
  loadAnswerKeyQuizQuietly: (
    meta: QuizMetadata,
    assignment: Pick<
      QuizAssignment,
      'resolvedDriveFileId' | 'frozenDriveFileId'
    >
  ) => Promise<QuizData | null>;
  deactivateAssignment: UseQuizAssignmentsResult['deactivateAssignment'];
  publishAssignmentScores: UseQuizAssignmentsResult['publishAssignmentScores'];
  unpublishAssignmentScores: UseQuizAssignmentsResult['unpublishAssignmentScores'];
  publishingAssignment: QuizAssignment | null;
  setPublishingAssignment: (a: QuizAssignment | null) => void;
  bulkPublishing: QuizAssignment[] | null;
  settleBulkPublish: (confirmed: boolean) => void;
  publishEndsAssignment: boolean;
}

// Fresh handlers every render, as the inline JSX props and modal callback they replace were.
export const useQuizPublish = ({
  user,
  quizzes,
  addToast,
  canAssignToClassroom,
  paperSheets,
  updateAppSettings,
  loadAnswerKeyQuizQuietly,
  deactivateAssignment,
  publishAssignmentScores,
  unpublishAssignmentScores,
  publishingAssignment,
  setPublishingAssignment,
  bulkPublishing,
  settleBulkPublish,
  publishEndsAssignment,
}: UseQuizPublishArgs) => {
  // Publishes one assignment; throws on failure, false when the answer-key loader already said why.
  const publishQuizScoresFor = async (
    target: QuizAssignment,
    visibility: PublishScoresVisibility,
    protection: ResultsProtection | undefined,
    writtenReturnMode: WrittenReturnMode | undefined,
    {
      quiet,
      token,
      endsAssignment = false,
      toast = addToast,
    }: {
      quiet: boolean;
      token?: string | null;
      endsAssignment?: boolean;
      toast?: (message: string, type?: Toast['type']) => void;
    }
  ): Promise<boolean> => {
    if (visibility === 'none') {
      await unpublishAssignmentScores(target.id);
      if (!quiet) toast('Scores unpublished.', 'success');
      return true;
    }
    // Mint the Classroom token now, in the click, so the popup is not blocked; a null token skips the push.
    const classroomFinalAttachments = canAssignToClassroom
      ? getClassroomAttachments(target).filter(
          (a) => a.ownsCourseWork && hasValidMaxPoints(a.maxPoints)
        )
      : [];
    let classroomToken: string | null = token ?? null;
    if (token === undefined && classroomFinalAttachments.length > 0) {
      try {
        classroomToken = await requestClassroomFinalGradeToken(
          user?.email ?? undefined
        );
      } catch {
        classroomToken = null;
      }
    }
    const meta = quizzes.find((q) => q.id === target.quizId);
    if (!meta)
      throw new Error(
        'Quiz is no longer in your library — cannot publish scores.'
      );
    const data = await loadAnswerKeyQuizQuietly(meta, target);
    if (!data) return false;
    if (endsAssignment && target.status !== 'inactive') {
      await deactivateAssignment(target.id);
    }
    const result = await publishAssignmentScores(
      target.id,
      data,
      visibility,
      protection,
      writtenReturnMode
    );
    if (!quiet)
      toast(
        result.responsesUpdated > 0
          ? `Scores published to ${result.responsesUpdated} student${result.responsesUpdated === 1 ? '' : 's'}.`
          : 'Scores published. Students will see results once they submit.',
        'success'
      );
    // Paper has no class channel, so pointers put the result in My Assignments.
    if (
      paperSheets.enabled &&
      (target.hasPaperResponses || result.paperResponses > 0)
    ) {
      try {
        const link = httpsCallable<
          { assignmentId: string },
          {
            pointersWritten: number;
            unlinked: number;
            unplaced: number;
            foreign?: number;
          }
        >(functions, 'publishPaperResultsV1');
        const linked = (await link({ assignmentId: target.id })).data;
        if (linked.unlinked > 0) {
          toast(
            `${linked.unlinked} paper response${linked.unlinked === 1 ? ' has' : 's have'} no student login to link to; those students can see results only from your view.`,
            'info'
          );
        }
        if (linked.unplaced > 0) {
          toast(
            `${linked.unplaced} paper response${linked.unplaced === 1 ? ' belongs' : 's belong'} to a student whose roster has no class link yet; sync the roster and publish again to reach them.`,
            'info'
          );
        }
        if (linked.foreign) {
          toast(
            linked.foreign === 1
              ? "1 paper score was published. It won't show in that student's My Assignments."
              : `${linked.foreign} paper scores were published. They won't show in those students' My Assignments.`,
            'info'
          );
        }
      } catch (err) {
        logError('QuizWidget.publishPaperResults', err, {
          assignmentId: target.id,
        });
        toast(
          'Scores published, but paper results could not be linked to student accounts.',
          'error'
        );
      }
    }
    // Never throws: publish already committed, a push failure gets its own toast.
    await runPublishGradePush({
      functions,
      addToast: toast,
      kind: 'quiz',
      sessionId: target.id,
      classroomFinalAttachments,
      classroomToken,
    });
    return true;
  };
  const saveLastProtection = async (protection?: ResultsProtection) => {
    // Best-effort and outside the publish try/catch, so a failed save never reads as a failed publish.
    if (protection) {
      try {
        await updateAppSettings({
          lastResultsProtection: protection,
        });
      } catch (err) {
        logError('QuizWidget.updateAppSettings.lastProtection', err);
      }
    }
  };
  const publishTargets: QuizAssignment[] = publishingAssignment
    ? [publishingAssignment]
    : (bulkPublishing ?? []);
  const closePublish = () => {
    setPublishingAssignment(null);
    settleBulkPublish(false);
  };
  const onConfirmPublish = async (
    visibility: PublishScoresVisibility,
    protection?: ResultsProtection,
    writtenReturnMode?: WrittenReturnMode
  ) => {
    if (publishingAssignment) {
      const target = publishingAssignment;
      try {
        if (
          await publishQuizScoresFor(
            target,
            visibility,
            protection,
            writtenReturnMode,
            { quiet: false, endsAssignment: publishEndsAssignment }
          )
        )
          setPublishingAssignment(null);
        else return;
      } catch (err) {
        logError('QuizWidget.publishAssignmentScores', err, {
          assignmentId: target.id,
          visibility,
        });
        addToast(
          err instanceof Error ? err.message : 'Failed to publish scores',
          'error'
        );
        return;
      }
      await saveLastProtection(protection);
      return;
    }
    const targets = publishTargets;
    const ok = await runBulkPublish({
      targets,
      unpublish: visibility === 'none',
      mintToken:
        canAssignToClassroom &&
        targets.some((t) =>
          getClassroomAttachments(t).some(
            (a) => a.ownsCourseWork && hasValidMaxPoints(a.maxPoints)
          )
        )
          ? () => requestClassroomFinalGradeToken(user?.email ?? undefined)
          : undefined,
      publishOne: (t, token, toast) =>
        publishQuizScoresFor(
          t,
          visibility,
          protection,
          t.hasPaperWritten ? writtenReturnMode : undefined,
          {
            quiet: true,
            token,
            toast,
          }
        ),
      addToast,
      logKey: 'QuizWidget.bulkPublishScores',
    });
    settleBulkPublish(true);
    if (ok > 0) await saveLastProtection(protection);
  };
  const onUnpublishScores = async (a: QuizAssignment) => {
    // One click: a two-write batch, no Drive lookup or grading.
    try {
      await unpublishAssignmentScores(a.id);
      addToast('Scores unpublished.', 'success');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to unpublish scores',
        'error'
      );
    }
  };

  return {
    publishQuizScoresFor,
    saveLastProtection,
    publishTargets,
    closePublish,
    onConfirmPublish,
    onUnpublishScores,
  };
};
