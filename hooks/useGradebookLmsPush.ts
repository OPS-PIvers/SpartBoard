import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useSchoologyToolColumnPush } from '@/hooks/useSchoologyToolColumnPush';
import { requestClassroomTeacherToken } from '@/components/classroomAddon/gisOAuth';
import {
  GRADE_PUSH_GENERIC_ERROR_MESSAGE,
  PUSH_PERMISSION_DENIED_MESSAGE,
  TOKEN_CANCELLED_MESSAGE,
  hasValidMaxPoints,
  runClassroomGradePush,
  MISSING_MAX_POINTS_MESSAGE,
} from '@/utils/runClassroomGradePush';
import { formatGradePushToast } from '@/utils/classroomGradePush';
import {
  awaitingSkippedNote,
  bucketLtiPushResults,
  formatLtiPushToast,
  ltiPushErrorMessage,
  type LtiPushGradesData,
  type LtiPushGradesRequest,
  LTI_PUSH_GRADES_CALL_OPTS,
} from '@/utils/ltiGradePush';
import { GRADEBOOK_SESSION_COLLECTIONS } from '@/functions/src/shared/gradebookCore';
import {
  buildGradebookPushPlan,
  isGradebookPushKind,
  readLmsLink,
  schoologyLinkedTargets,
  schoologyMaxPoints,
  type GradebookLmsLink,
  type GradebookPushPlan,
} from '@/utils/gradebook/lmsPush';
import { logError } from '@/utils/logError';
import type {
  GradebookCellData,
  GradebookColumnRef,
} from '@/components/gradebook/popovers/types';

export interface GradebookPushOutcome {
  ok: boolean;
  message: string;
}

export interface GradebookLmsPush {
  link: GradebookLmsLink | undefined;
  plan: GradebookPushPlan | null;
  push: () => Promise<GradebookPushOutcome | null>;
  dialog: React.ReactNode;
}

export function useGradebookLmsPush(
  column: GradebookColumnRef,
  cells: GradebookCellData[],
  onToolColumnDone?: (outcome: GradebookPushOutcome) => void
): GradebookLmsPush {
  const { user, canAccessFeature, orgId } = useAuth();
  const { rosters, addToast } = useDashboard();
  const linkedTargets = useMemo(
    () => schoologyLinkedTargets(rosters, orgId),
    [rosters, orgId]
  );
  const pushable = isGradebookPushKind(column.kind);
  const pushKind = column.kind === 'video-activity' ? 'va' : 'quiz';
  const scopeUids = cells.map((c) => c.student.uid);
  const [loaded, setLoaded] = useState<{
    sessionId: string;
    link: GradebookLmsLink;
  } | null>(null);

  useEffect(() => {
    if (!pushable || !user?.uid) return;
    let cancelled = false;
    getDoc(
      doc(db, GRADEBOOK_SESSION_COLLECTIONS[column.kind], column.sessionId)
    )
      .then((snap) => {
        if (cancelled) return;
        setLoaded({
          sessionId: column.sessionId,
          link: readLmsLink(snap.exists() ? snap.data() : null, linkedTargets),
        });
      })
      .catch((err: unknown) => {
        logError('gradebook.lmsLink', err, { sessionId: column.sessionId });
        if (!cancelled) setLoaded({ sessionId: column.sessionId, link: null });
      });
    return () => {
      cancelled = true;
    };
  }, [pushable, user?.uid, column.kind, column.sessionId, linkedTargets]);

  let link: GradebookLmsLink | undefined = !pushable
    ? null
    : loaded?.sessionId === column.sessionId
      ? loaded.link
      : undefined;
  if (link?.lms === 'classroom' && !canAccessFeature('google-classroom')) {
    link = null;
  }

  const classroomAttachments =
    link?.lms === 'classroom'
      ? link.attachments.filter((a) => hasValidMaxPoints(a.maxPoints))
      : [];
  const maxPoints =
    link?.lms === 'classroom'
      ? (classroomAttachments[0]?.maxPoints ?? null)
      : link?.lms === 'schoology'
        ? schoologyMaxPoints(cells, column.config)
        : null;
  const plan =
    maxPoints !== null && maxPoints > 0
      ? buildGradebookPushPlan(cells, maxPoints)
      : null;

  const toolColumn = useSchoologyToolColumnPush({
    sessionId: column.sessionId,
    kind: pushKind,
    title: column.title,
    closeAt: column.closeAt,
    dueAt: column.dueAt,
    buildPayload: () =>
      Promise.resolve(
        plan && maxPoints !== null
          ? {
              maxPoints,
              finalScores: { includeMissing: true, scopeUids },
              grades: [
                ...plan.entries,
                ...plan.missing.map((uid) => ({
                  pseudonymUid: uid,
                  missing: true as const,
                })),
              ],
            }
          : null
      ),
    onDone: (message, ok, retry) =>
      retry
        ? addToast(message, 'error', {
            label: 'Retry',
            onClick: retry,
            persist: true,
          })
        : onToolColumnDone?.({ ok, message }),
  });

  const push = async (): Promise<GradebookPushOutcome | null> => {
    if (!link) return null;
    if (!plan || maxPoints === null) {
      return {
        ok: false,
        message:
          link.lms === 'classroom'
            ? MISSING_MAX_POINTS_MESSAGE
            : 'This assignment has no point total to push against.',
      };
    }
    if (link.lms === 'schoology' && link.mode === 'tool-column') {
      await toolColumn.start();
      return null;
    }
    if (link.lms === 'schoology') {
      try {
        const call = httpsCallable<LtiPushGradesRequest, LtiPushGradesData>(
          functions,
          'ltiPushGradesForAssignmentV1',
          LTI_PUSH_GRADES_CALL_OPTS
        );
        const { data } = await call({
          sessionId: column.sessionId,
          kind: pushKind,
          source: 'final-scores',
          scopeUids,
        });
        if (data.total === 0) {
          return {
            ok: true,
            message:
              'No final scores to push yet.' +
              awaitingSkippedNote(data.awaiting),
          };
        }
        const bucket = bucketLtiPushResults(data);
        return {
          ok: bucket.failed === 0,
          message: formatLtiPushToast(bucket),
        };
      } catch (err) {
        logError('gradebook.pushSchoology', err, {
          sessionId: column.sessionId,
        });
        return { ok: false, message: ltiPushErrorMessage(err) };
      }
    }
    let outcome: GradebookPushOutcome | null = null;
    await runClassroomGradePush({
      functions,
      attachments: classroomAttachments.map((a) => ({
        courseId: a.courseId,
        itemId: a.itemId,
        attachmentId: a.attachmentId,
        maxPoints: a.maxPoints,
      })),
      requestToken: () =>
        requestClassroomTeacherToken(user?.email ?? undefined),
      finalScores: { sessionId: column.sessionId, kind: pushKind, scopeUids },
      distinctTokenCancel: true,
      logTag: 'gradebook.pushClassroom',
      logContext: { sessionId: column.sessionId },
      onStatus: (status) => {
        if (status.phase === 'token-cancelled') {
          outcome = { ok: false, message: TOKEN_CANCELLED_MESSAGE };
        } else if (status.phase === 'pushed') {
          const unreachable = status.unreachableCourses ?? 0;
          outcome = {
            ok: unreachable === 0 && status.data.failed === 0,
            message:
              formatGradePushToast(status.data) +
              (unreachable > 0
                ? ` Couldn't push to ${unreachable} course${unreachable === 1 ? '' : 's'}. Try again.`
                : ''),
          };
        } else if (status.phase === 'nothing-to-push') {
          outcome = {
            ok: true,
            message:
              'No final scores to push yet.' +
              awaitingSkippedNote(status.awaiting),
          };
        }
      },
      onError: ({ permissionDenied }) => {
        outcome = {
          ok: false,
          message: permissionDenied
            ? PUSH_PERMISSION_DENIED_MESSAGE
            : GRADE_PUSH_GENERIC_ERROR_MESSAGE,
        };
      },
    });
    return outcome;
  };

  return { link, plan, push, dialog: toolColumn.dialog };
}
