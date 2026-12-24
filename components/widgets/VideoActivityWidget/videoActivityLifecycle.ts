import { doc, getDoc, runTransaction } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { UseVideoActivityAssignmentsResult } from '@/hooks/useVideoActivityAssignments';
import { END_TURN_IN_DELAY_MS } from '@/utils/quizFinalizeOpenResponses';
import { finalizeClassVideoResponses } from './videoClassTurnIn';
import type { UseSetAssignmentTargetsResult } from '@/hooks/useSetAssignmentTargets';
import {
  clearedWindowRule,
  syncPointerWindows,
} from '@/utils/pointerWindowSync';

export const VIDEO_ACTIVITY_RUN_COLLECTIONS = {
  sessionCollection: 'video_activity_sessions',
  assignmentCollection: 'video_activity_assignments',
} as const;

export const VIDEO_ACTIVITY_CLASS_COLLECTIONS = {
  ...VIDEO_ACTIVITY_RUN_COLLECTIONS,
  refreshIdle: false,
};

export interface VideoActivityLifecycle {
  pause: (assignmentId: string) => Promise<void>;
  resume: (assignmentId: string) => Promise<void>;
  end: (assignmentId: string) => Promise<void>;
  reopen: (assignmentId: string) => Promise<void>;
  turnInClass: (
    sessionId: string,
    classKey: string,
    closedAt: number
  ) => Promise<void>;
  turnInDelayMs: number;
  endTurnsIn: false;
  keepLiveForPasses: 'assignment-page';
  onWindowCleared?: (
    assignmentId: string,
    patch: { openAt?: null; closeAt?: null }
  ) => Promise<void>;
}

export interface VideoActivityPointerSync extends Pick<
  UseSetAssignmentTargetsResult,
  'setAssignmentTargets'
> {
  uid: string;
}

export const LIVE_REOPEN_REASON =
  'A live video run cannot be reopened. Assign it again.';
export const LIVE_PAUSE_REASON = 'A live video run cannot be paused.';

async function isLiveRun(
  assignmentId: string
): Promise<{ live: boolean; ended: boolean }> {
  const snap = await getDoc(
    doc(db, VIDEO_ACTIVITY_RUN_COLLECTIONS.sessionCollection, assignmentId)
  );
  const s = snap.data() as
    { sessionMode?: unknown; status?: unknown } | undefined;
  return { live: s?.sessionMode === 'teacher', ended: s?.status === 'ended' };
}

export function videoActivityLifecycle(
  hook: Pick<
    UseVideoActivityAssignmentsResult,
    | 'pauseAssignment'
    | 'resumeAssignment'
    | 'deactivateAssignment'
    | 'reactivateAssignment'
  >,
  pointers?: VideoActivityPointerSync
): VideoActivityLifecycle {
  return {
    keepLiveForPasses: 'assignment-page',
    ...(pointers
      ? {
          onWindowCleared: (
            assignmentId: string,
            patch: { openAt?: null; closeAt?: null }
          ) =>
            syncPointerWindows(
              pointers.setAssignmentTargets,
              {
                uid: pointers.uid,
                kind: 'video-activity',
                assignmentCollection:
                  VIDEO_ACTIVITY_RUN_COLLECTIONS.assignmentCollection,
                assignmentId,
              },
              patch,
              clearedWindowRule(patch)
            ),
        }
      : {}),
    pause: async (assignmentId) => {
      if ((await isLiveRun(assignmentId)).live)
        throw new Error(LIVE_PAUSE_REASON);
      await hook.pauseAssignment(assignmentId);
    },
    resume: hook.resumeAssignment,
    end: hook.deactivateAssignment,
    reopen: async (assignmentId) => {
      const run = await isLiveRun(assignmentId);
      if (run.live && run.ended) throw new Error(LIVE_REOPEN_REASON);
      await hook.reactivateAssignment(assignmentId);
    },
    turnInClass: (sessionId, classKey, closedAt) =>
      finalizeClassVideoResponses(sessionId, classKey, closedAt),
    turnInDelayMs: END_TURN_IN_DELAY_MS,
    endTurnsIn: false,
  };
}

export async function markVideoRunClosed(
  uid: string,
  assignmentId: string
): Promise<void> {
  const ref = doc(
    db,
    'users',
    uid,
    VIDEO_ACTIVITY_RUN_COLLECTIONS.assignmentCollection,
    assignmentId
  );
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists() || snap.data().closedAt != null) return;
    tx.update(ref, { closedAt: Date.now() });
  });
}
