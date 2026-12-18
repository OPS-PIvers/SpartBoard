import { httpsCallable, type Functions } from 'firebase/functions';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { ClassroomAttachmentLink, Toast } from '@/types';
import { logError } from '@/utils/logError';
import {
  pushClassroomFinalGradesForAssignment,
  formatGradePushToast,
} from '@/utils/classroomGradePush';
import {
  hasValidMaxPoints,
  isPushPermissionDenied,
  GRADE_PUSH_GENERIC_ERROR_MESSAGE,
} from '@/utils/runClassroomGradePush';
import {
  bucketLtiPushResults,
  formatLtiPushToast,
  ltiPushErrorMessage,
  type LtiPushGradesData,
  type LtiPushGradesRequest,
  LTI_PUSH_GRADES_CALL_OPTS,
} from '@/utils/ltiGradePush';
import {
  formatToolColumnPushToast,
  pushToolColumn,
} from '@/utils/schoologyToolColumns';

export const CLASSROOM_PUSH_SKIPPED_NO_TOKEN =
  'Scores published. Google Classroom grades weren’t sent (sign-in needed) — use “Push grades” on the Results screen to send them.';

export const CLASSROOM_FINAL_PUSH_PERMISSION_DENIED =
  'Only the teacher who assigned this to Google Classroom can push its final grades.';

export interface RunPublishGradePushOptions {
  functions: Functions;
  addToast: (message: string, type: Toast['type']) => void;
  kind: 'quiz' | 'va';
  sessionId: string;
  classroomFinalAttachments: ClassroomAttachmentLink[];
  classroomToken: string | null;
}

function sessionCollectionForKind(kind: 'quiz' | 'va'): string {
  return kind === 'va' ? 'video_activity_sessions' : 'quiz_sessions';
}

export async function runPublishGradePush({
  functions,
  addToast,
  kind,
  sessionId,
  classroomFinalAttachments,
  classroomToken,
}: RunPublishGradePushOptions): Promise<void> {
  const gcAttachments = classroomFinalAttachments.filter((a) =>
    hasValidMaxPoints(a.maxPoints)
  );
  const needGcPush = gcAttachments.length > 0 && !!classroomToken;

  if (gcAttachments.length > 0 && !classroomToken) {
    addToast(CLASSROOM_PUSH_SKIPPED_NO_TOKEN, 'info');
  }

  let ltiLinked = false;
  let toolColumn = false;
  try {
    const sessSnap = await getDoc(
      doc(db, sessionCollectionForKind(kind), sessionId)
    );
    const sess = sessSnap.data() as
      { ltiAttachment?: unknown; ltiToolColumn?: unknown } | undefined;
    ltiLinked = !!sess?.ltiAttachment;
    toolColumn = !ltiLinked && sess?.ltiToolColumn === true;
  } catch (err) {
    logError('publishGradePush.readSession', err, { sessionId, kind });
  }

  if (!needGcPush && !ltiLinked && !toolColumn) return;

  await runFinalScorePublishPush({
    functions,
    addToast,
    kind,
    sessionId,
    gcAttachments: needGcPush ? gcAttachments : [],
    classroomToken,
    ltiLinked,
    toolColumn,
  });
}

async function runFinalScorePublishPush({
  functions,
  addToast,
  kind,
  sessionId,
  gcAttachments,
  classroomToken,
  ltiLinked,
  toolColumn,
}: {
  functions: Functions;
  addToast: (message: string, type: Toast['type']) => void;
  kind: 'quiz' | 'va';
  sessionId: string;
  gcAttachments: ClassroomAttachmentLink[];
  classroomToken: string | null;
  ltiLinked: boolean;
  toolColumn: boolean;
}): Promise<void> {
  if (gcAttachments.length > 0 && classroomToken) {
    const agg = { pushed: 0, skipped: 0, failed: 0, awaiting: 0 };
    let sent = 0;
    let permissionDenied = false;
    let unreachableCourses = 0;
    for (const att of gcAttachments) {
      try {
        const data = await pushClassroomFinalGradesForAssignment(functions, {
          courseId: att.courseId,
          itemId: att.itemId,
          attachmentId: att.attachmentId,
          accessToken: classroomToken,
          maxPoints: att.maxPoints,
          source: 'final-scores',
          sessionId,
          kind,
        });
        sent = Math.max(sent, data.results.length);
        agg.pushed += data.pushed;
        agg.skipped += data.skipped;
        agg.failed += data.failed;
        agg.awaiting = data.awaiting ?? agg.awaiting;
      } catch (err) {
        logError('publishGradePush.classroom', err, {
          sessionId,
          courseId: att.courseId,
        });
        if (isPushPermissionDenied(err)) permissionDenied = true;
        unreachableCourses += 1;
      }
    }
    if (gcAttachments.length > 1) {
      agg.skipped = Math.max(0, sent - agg.pushed - agg.failed);
    }
    if (agg.pushed === 0 && (permissionDenied || unreachableCourses > 0)) {
      addToast(
        permissionDenied
          ? CLASSROOM_FINAL_PUSH_PERMISSION_DENIED
          : GRADE_PUSH_GENERIC_ERROR_MESSAGE,
        'error'
      );
    } else if (sent > 0) {
      const suffix =
        unreachableCourses > 0
          ? ` Couldn’t push to ${unreachableCourses} course${unreachableCourses === 1 ? '' : 's'} — retry.`
          : '';
      addToast(
        formatGradePushToast({ results: [], ...agg }) + suffix,
        agg.failed > 0 || unreachableCourses > 0 ? 'error' : 'success'
      );
    }
  }

  if (ltiLinked) {
    try {
      const push = httpsCallable<LtiPushGradesRequest, LtiPushGradesData>(
        functions,
        'ltiPushGradesForAssignmentV1',
        LTI_PUSH_GRADES_CALL_OPTS
      );
      const { data } = await push({
        sessionId,
        kind,
        source: 'final-scores',
      });
      if (data.total > 0) {
        const bucket = bucketLtiPushResults(data);
        addToast(
          formatLtiPushToast(bucket),
          bucket.failed > 0 ? 'error' : 'success'
        );
      }
    } catch (err) {
      logError('publishGradePush.schoology', err, { sessionId });
      addToast(ltiPushErrorMessage(err), 'error');
    }
  }

  if (toolColumn) {
    try {
      const data = await pushToolColumn(functions, {
        sessionId,
        kind,
        maxPoints: 0,
        grades: [],
        source: 'final-scores',
        includeMissing: false,
        create: false,
      });
      if (data.total > 0) {
        const { message, failed } = formatToolColumnPushToast(data);
        addToast(message, failed > 0 ? 'error' : 'success');
      }
    } catch (err) {
      logError('publishGradePush.schoologyToolColumn', err, { sessionId });
      addToast(ltiPushErrorMessage(err), 'error');
    }
  }
}
