// The one Video Activity assign path, shared by the widget and the Library page.
import { doc, setDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import type { User } from 'firebase/auth';
import { db, functions } from '@/config/firebase';
import {
  buildSetAssignmentTargetsPayload,
  expandClassTargeting,
  payloadRequiresCall,
  EMPTY_ASSIGN_TARGETING_VALUE,
  type AssignTargetingValue,
} from '@/utils/studentTargetRef';
import type {
  AssignmentMode,
  ClassRoster,
  VideoActivityAssignment,
  VideoActivityData,
  VideoActivityMetadata,
  VideoActivitySessionMode,
  VideoActivitySessionOptions,
  VideoActivitySessionSettings,
} from '@/types';
import type { Toast } from '@/types';
import { videoActivityAssignBlocker } from '@/utils/activityCompleteness';
import { getVideoActivityBehavior } from '@/utils/videoActivityBehavior';
import { videoRulesSessionFields } from '@/components/common/library/assignStepper/VideoRuleStepValues';
import { buildPeriodGate } from '@/utils/periodPlan';
import { dueAtByClassIdFromRosters } from '@/utils/perClassDueDates';
import {
  buildMixedTargetsPayload,
  expandMixedTargeting,
} from '@/utils/assignTargets';
import { buildPlcLinkage } from '@/utils/plcLinkage';
import { writePlcAssignmentIndexEntry } from '@/hooks/usePlcAssignmentIndex';
import { deriveSessionTargetsFromRosters } from '@/utils/resolveAssignmentTargets';
import { isSandboxId } from '@/utils/tourSandbox';
import { skippedTargetsToastMessage } from '@/utils/assignTargetingSkippedToast';
import { copyLinkWithToast } from '@/hooks/useCopyShortLink';
import type { useVideoActivitySessionTeacher } from '@/hooks/useVideoActivitySession';
import type { AssignPeriodAccessContext } from '@/components/common/library/AssignPeriodAccessSection';
import type { VideoActivityAssignExtras } from './components/VideoActivityManager';

type AddToast = (
  message: string,
  type?: Toast['type'],
  action?: Toast['action']
) => void;

export interface VideoActivityAssignDeps {
  user: User;
  createSession: ReturnType<
    typeof useVideoActivitySessionTeacher
  >['createSession'];
  loadActivityData: (driveFileId: string) => Promise<VideoActivityData | null>;
  rosters: ClassRoster[];
  assignPeriodCtx?: AssignPeriodAccessContext;
  vaAssignmentMode: AssignmentMode;
  /** Player rules used when the stepper sends none (the board's, or the defaults off a board). */
  defaultSessionSettings: VideoActivitySessionSettings;
  addToast: AddToast;
}

/** Player rules for an assign made away from a board. */
export const DEFAULT_VIDEO_PLAYER_SETTINGS: VideoActivitySessionSettings = {
  autoPlay: false,
  requireCorrectAnswer: true,
  allowSkipping: false,
};

/** Creates the session, the assignment record and any per-student targets; resolves to the session id. */
export async function assignVideoActivity(
  deps: VideoActivityAssignDeps,
  meta: VideoActivityMetadata,
  rosterIds: string[],
  dueAt: number | null,
  targeting: AssignTargetingValue = EMPTY_ASSIGN_TARGETING_VALUE,
  sessionMode: VideoActivitySessionMode = 'student',
  extras?: VideoActivityAssignExtras
): Promise<string> {
  const {
    user,
    createSession,
    loadActivityData,
    rosters,
    assignPeriodCtx,
    vaAssignmentMode,
    defaultSessionSettings,
    addToast,
  } = deps;
  const isLive = sessionMode === 'teacher';
  // Use loadActivityData directly to avoid setting loadingActivity
  // which would cause the Manager component to unmount and destroy the modal
  const data = await loadActivityData(meta.driveFileId);
  if (!data) throw new Error('Failed to load activity data');
  // Autosave persists unfinished work, so assign checks; the modal
  // catches the throw and shows it inline.
  const blocker = videoActivityAssignBlocker(data);
  if (blocker)
    throw new Error(`This activity can't be assigned yet: ${blocker}.`);
  // The stepper's rules win; otherwise the activity's behavior and the board's player rules.
  const rules = isLive ? null : (extras?.rules ?? null);
  const behavior = getVideoActivityBehavior(meta);
  const fromRules = rules ? videoRulesSessionFields(rules) : null;
  const sessionOptions: VideoActivitySessionOptions = {
    ...(fromRules?.sessionOptions ?? {
      ...behavior.sessionOptions,
      attemptLimit: behavior.attemptLimit,
    }),
    ...(dueAt != null ? { dueAt, dueAtHasTime: true } : {}),
  };
  const sessionSettings: VideoActivitySessionSettings =
    fromRules?.sessionSettings ?? defaultSessionSettings;
  // Auto-generate the assignment name from the activity title.
  const assignmentName = `${meta.title} - ${new Date().toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })}`;
  // Resolve rosterIds against the current rosters and derive
  // ClassLink sourcedIds / period names / students in one shot.
  const selectedRosters = rosters.filter((r) => rosterIds.includes(r.id));
  const derived = deriveSessionTargetsFromRosters(selectedRosters);
  // Snapshot the checked classes now; later roster edits never reshape it.
  // The stepper narrows classes to picked students (D5b).
  const mixed = extras
    ? expandMixedTargeting(targeting, extras.classes, rosters)
    : null;
  const expandedTargeting =
    mixed?.targeting ??
    expandClassTargeting(targeting, {
      rosters,
      selectedRosterIds: rosterIds,
    });
  const periodGate = buildPeriodGate({
    plan: targeting.periodPlan,
    rosters: selectedRosters,
    sharedWindow: targeting,
    bellWindow: assignPeriodCtx?.bellWindow,
    manualStart: extras?.manualStart,
  });
  const plcLinkage = buildPlcLinkage(extras?.plc ?? undefined);
  // `dueAt` also goes top-level: /my-assignments reads it off the session doc.
  const sessionDueAt = dueAt ?? targeting.dueAt ?? null;
  const sessionId = await createSession(
    data,
    user.uid,
    [],
    sessionSettings,
    assignmentName,
    derived.classIds,
    derived.periodNames,
    derived.rosterIds,
    vaAssignmentMode,
    derived.classPeriodByClassId,
    sessionOptions,
    periodGate,
    sessionMode,
    extras?.audience,
    {
      openAt: targeting.openAt,
      closeAt: targeting.closeAt,
      dueAt: sessionDueAt,
      ...(extras?.dueAtByRosterId
        ? {
            dueAtByClassId: dueAtByClassIdFromRosters(
              extras.dueAtByRosterId,
              selectedRosters
            ),
          }
        : {}),
      workKind: targeting.workKind,
    }
  );
  // A tour's sandbox hands back a made-up session with no docs behind it.
  const sandboxed = isSandboxId(sessionId);
  // The archive doc is required by `setAssignmentTargetsV1`'s ownership check.
  const nowTs = Date.now();
  const assignmentDoc: VideoActivityAssignment = {
    id: sessionId,
    activityId: data.id,
    activityTitle: data.title,
    activityDriveFileId: meta.driveFileId,
    teacherUid: user.uid,
    status: 'active',
    ...(isLive ? { sessionMode: 'teacher' as const } : {}),
    createdAt: nowTs,
    updatedAt: nowTs,
    className: assignmentName,
    sessionSettings,
    ...(sessionOptions ? { sessionOptions } : {}),
    ...(derived.periodNames.length > 0
      ? { periodNames: derived.periodNames }
      : {}),
    ...(derived.rosterIds.length > 0 ? { rosterIds: derived.rosterIds } : {}),
    mode: vaAssignmentMode,
    // `targetMode`/`targetStudents` are deliberately absent — the client
    // never writes them; `setAssignmentTargetsV1` is the sole writer
    // (M17 §5 B3 canonical rules), avoiding a doc that claims
    // students-targeting the CF never actually persisted.
    ...(expandedTargeting.targetGroupIds.length > 0
      ? { targetGroupIds: expandedTargeting.targetGroupIds }
      : {}),
    ...(Object.keys(expandedTargeting.overridesByKey).length > 0
      ? { overridesBySourcedId: expandedTargeting.overridesByKey }
      : {}),
    ...(expandedTargeting.dueAt != null
      ? { dueAt: expandedTargeting.dueAt }
      : {}),
    ...(extras?.dueAtByRosterId
      ? { dueAtByRosterId: extras.dueAtByRosterId }
      : {}),
    ...(expandedTargeting.openAt != null && !periodGate
      ? { openAt: expandedTargeting.openAt }
      : {}),
    ...(expandedTargeting.closeAt != null && !periodGate
      ? { closeAt: expandedTargeting.closeAt }
      : {}),
    ...(periodGate ?? {}),
    ...(plcLinkage ? { plc: plcLinkage } : {}),
  };
  if (!sandboxed)
    await setDoc(
      doc(db, 'users', user.uid, 'video_activity_assignments', sessionId),
      assignmentDoc
    );

  // Call the CF strictly when the teacher chose per-student targeting
  // (§3a-G) — a class-wide assignment, even with a Schedule window,
  // never depends on this callable, so a Cloud Functions hiccup can't
  // regress today's plain assign.
  const targetsPayload = mixed
    ? buildMixedTargetsPayload(undefined, mixed)
    : buildSetAssignmentTargetsPayload(undefined, expandedTargeting);
  if (!sandboxed && plcLinkage) {
    void writePlcAssignmentIndexEntry(plcLinkage.id, {
      id: sessionId,
      kind: 'video-activity',
      ownerUid: user.uid,
      ownerName: user.displayName ?? '',
      ownerEmail: (user.email ?? '').toLowerCase(),
      title: data.title,
      sheetUrl: '',
      status: 'active',
      createdAt: nowTs,
    });
  }
  if (!sandboxed && payloadRequiresCall(targetsPayload)) {
    const runSetAssignmentTargets = async (): Promise<void> => {
      const setAssignmentTargets = httpsCallable(
        functions,
        'setAssignmentTargetsV1'
      );
      const result = await setAssignmentTargets({
        assignmentId: sessionId,
        kind: 'video-activity',
        sessionId,
        ...targetsPayload,
      });
      const data2 = result.data as {
        skipped?: { ref: unknown; reason: string }[];
        skippedExclusions?: { ref: unknown; reason: string }[];
      };
      const skippedCount = data2.skipped?.length ?? 0;
      // Durable, PII-free marker for list rows — the toast below is
      // ephemeral and names nothing, but a teacher who dismisses it
      // still needs to see "N skipped" later (M17 §5 B3 canonical rules).
      await setDoc(
        doc(db, 'users', user.uid, 'video_activity_assignments', sessionId),
        { targetSkippedCount: skippedCount },
        { merge: true }
      );
      if (skippedCount > 0) {
        addToast(
          skippedTargetsToastMessage(
            skippedCount,
            data2.skippedExclusions?.length ?? 0
          ),
          'info'
        );
      }
    };
    try {
      await runSetAssignmentTargets();
    } catch (err) {
      // The session/assignment doc were already created above — only
      // the per-student targeting failed. Say so explicitly and offer
      // a retry instead of the plain success toast further down.
      addToast(
        `Assignment created, but individual student targeting failed${
          err instanceof Error ? `: ${err.message}` : '.'
        } Retry targeting?`,
        'error',
        {
          label: 'Retry',
          onClick: () => void runSetAssignmentTargets(),
        }
      );
    }
  }

  return sessionId;
}

/** Copies the student or share link after a self-paced assign, or says it was created. */
export async function announceVideoAssignment(
  sessionId: string,
  mode: AssignmentMode,
  joinCodeAllowed: boolean,
  addToast: AddToast
): Promise<void> {
  const url = `${window.location.origin}/activity/${encodeURIComponent(sessionId)}`;
  const isViewOnly = mode === 'view-only';
  if (!isViewOnly && !joinCodeAllowed) {
    addToast('Assignment created.', 'success');
    return;
  }
  await copyLinkWithToast(url, addToast, {
    success: isViewOnly ? 'Share link copied.' : 'Student link copied.',
    failure: isViewOnly
      ? 'Share link created. The link could not be copied.'
      : 'Assignment created. The student link could not be copied.',
    failureType: 'info',
  });
}
