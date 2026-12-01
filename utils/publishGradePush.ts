/**
 * publishGradePush — the "Publish = Push" chaining shared by the quiz and
 * video-activity Publish-Scores flows. After a SpartBoard publish succeeds, this
 * also pushes grades to whichever LMS the assignment is linked to, in the SAME
 * action, so the teacher never has to separately remember to "Push grades".
 *
 * Two pushes, independent and non-fatal:
 *   - Google Classroom → the FINAL-grade CF (assignedGrade + return), using a
 *     `classroom.coursework.students` token the CALLER pre-mints from the Publish
 *     click (a user gesture — `requestClassroomFinalGradeToken`); passing it in
 *     keeps the GIS popup out of the post-publish await chain where it'd be
 *     blocked. A null token (unlinked, or the teacher dismissed consent) skips
 *     the GC push with a clear "use Push grades to retry" note.
 *   - Schoology → the existing AGS push CF (server-side, no popup).
 *
 * The SpartBoard publish has ALREADY committed before this runs, so a push
 * failure must NEVER throw — it's reported as its own toast and the publish
 * stands. The server builds every push from the gradebook final scores (AB-389).
 */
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

/** Copy shown when an assignment is Classroom-linked but no token was minted. */
export const CLASSROOM_PUSH_SKIPPED_NO_TOKEN =
  'Scores published. Google Classroom grades weren’t sent (sign-in needed) — use “Push grades” on the Results screen to send them.';

/**
 * Classroom-specific permission-denied copy. The final push is gated on the
 * Google Classroom course link (who assigned it), NOT the ClassLink roster link,
 * so the generic `PUSH_PERMISSION_DENIED_MESSAGE` ("link to ClassLink") would be
 * the wrong remediation here.
 */
export const CLASSROOM_FINAL_PUSH_PERMISSION_DENIED =
  'Only the teacher who assigned this to Google Classroom can push its final grades.';

export interface RunPublishGradePushOptions {
  functions: Functions;
  addToast: (message: string, type: Toast['type']) => void;
  kind: 'quiz' | 'va';
  /** Session id (== assignmentId). Identifies the responses + the Schoology line item. */
  sessionId: string;
  /**
   * The Google Classroom attachments eligible for the FINAL-grade auto-push —
   * ALREADY filtered by the caller to partner-first (SpartBoard owns the
   * courseWork) AND the feature being enabled. One per linked course (Item D
   * multi-course fan-out); empty when not eligible (student-initiated, flag off,
   * or unlinked), in which case GC is skipped silently and the manual draft
   * "Push grades" button remains the path. Pre-filtering here is ALSO what keeps
   * the restricted `classroom.coursework.students` token behind the feature flag.
   */
  classroomFinalAttachments: ClassroomAttachmentLink[];
  /**
   * A `classroom.coursework.students` token pre-minted from the Publish click —
   * only when there are eligible attachments. null → the teacher dismissed the
   * popup.
   */
  classroomToken: string | null;
}

/** The Firestore session collection a runner kind targets. */
function sessionCollectionForKind(kind: 'quiz' | 'va'): string {
  return kind === 'va' ? 'video_activity_sessions' : 'quiz_sessions';
}

/**
 * Chain the LMS grade push(es) after a successful publish. Never throws — every
 * failure is surfaced as a toast so the (already-committed) publish stands.
 */
export async function runPublishGradePush({
  functions,
  addToast,
  kind,
  sessionId,
  classroomFinalAttachments,
  classroomToken,
}: RunPublishGradePushOptions): Promise<void> {
  // The attachments are pre-filtered to partner-first + flag-on, with a valid
  // grade scale (defensive re-check below). A student-initiated attachment is
  // never here — its courseWork isn't SpartBoard's to set assignedGrade on, so
  // the manual draft "Push grades" button remains its path.
  const gcAttachments = classroomFinalAttachments.filter((a) =>
    hasValidMaxPoints(a.maxPoints)
  );
  const needGcPush = gcAttachments.length > 0 && !!classroomToken;

  // Eligible but no token → the teacher dismissed consent (or it's a re-publish
  // without a fresh popup). Publish already stood; nudge toward the manual push.
  if (gcAttachments.length > 0 && !classroomToken) {
    addToast(CLASSROOM_PUSH_SKIPPED_NO_TOKEN, 'info');
  }

  // Schoology linkage lives on the SESSION doc (not the assignment), so read it
  // here. One cheap getDoc on an infrequent action; failures fall back to "not
  // linked" (the Schoology push is then skipped).
  let ltiLinked = false;
  let toolColumn = false;
  try {
    const sessSnap = await getDoc(
      doc(db, sessionCollectionForKind(kind), sessionId)
    );
    const sess = sessSnap.data() as
      { ltiAttachment?: unknown; ltiToolColumn?: unknown } | undefined;
    ltiLinked = !!sess?.ltiAttachment;
    // Updates a column SpartBoard already made (never creates one).
    toolColumn = !ltiLinked && sess?.ltiToolColumn === true;
  } catch (err) {
    logError('publishGradePush.readSession', err, { sessionId, kind });
  }

  // Nothing to push → done.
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

/** AB-389 Publish = Push: each callable builds its grades from the gradebook final scores. */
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
    // Every course gets the same grades, so cross-course skips collapse to the payload size.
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

  // Tool column: scores only; Missing is an explicit push (SCHOOLOGY_TOOL_COLUMNS.md D6).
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
