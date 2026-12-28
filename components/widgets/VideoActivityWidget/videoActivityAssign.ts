import { withIssuedClassIds } from '@/utils/sessionClassIds';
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
import { videoActivityPlcLink } from '@/utils/plcVideoResults';
import { mintVideoActivitySyncGroup } from '@/hooks/videoActivityPlcShare';
import { callLeaveSyncedVideoActivityGroup } from '@/hooks/useSyncedVideoActivityGroups';
import type { UseVideoActivityResult } from '@/hooks/useVideoActivity';
import { rollbackMintedSyncGroup } from '@/utils/plcSyncRollback';
import { logError } from '@/utils/logError';
import { writePlcAssignmentIndexEntry } from '@/hooks/usePlcAssignmentIndex';
import { deriveSessionTargetsFromRosters } from '@/utils/resolveAssignmentTargets';
import { audienceSessionFields } from '@/utils/staffAudience';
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
  defaultSessionSettings: VideoActivitySessionSettings;
  addToast: AddToast;
  plcSync?: Pick<
    UseVideoActivityResult,
    'attachSyncLinkage' | 'detachSyncLinkage'
  >;
}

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
    plcSync,
  } = deps;
  const isLive = sessionMode === 'teacher';
  const data = await loadActivityData(meta.driveFileId);
  if (!data) throw new Error('Failed to load activity data');
  const blocker = videoActivityAssignBlocker(data);
  if (blocker)
    throw new Error(`This activity can't be assigned yet: ${blocker}.`);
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
  const assignmentName = `${meta.title} - ${new Date().toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })}`;
  const selectedRosters = rosters.filter((r) => rosterIds.includes(r.id));
  const derived = deriveSessionTargetsFromRosters(selectedRosters);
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
  let mintedGroupId: string | undefined;
  if (plcSync && plcLinkage && !meta.sync?.groupId && !isSandboxId(meta.id)) {
    try {
      mintedGroupId = await mintVideoActivitySyncGroup({
        uid: user.uid,
        plcId: plcLinkage.id,
        meta,
        data,
        attachSyncLinkage: plcSync.attachSyncLinkage,
        logScope: 'assignVideoActivity',
      });
    } catch (err) {
      logError('assignVideoActivity.promoteSync', err, {
        plcId: plcLinkage.id,
        activityId: meta.id,
      });
    }
  }
  const plcLink = videoActivityPlcLink({
    plcId: plcLinkage?.id,
    syncGroupId: meta.sync?.groupId ?? mintedGroupId,
    activityId: data.id,
    now: Date.now(),
  });
  const sessionDueAt = dueAt ?? targeting.dueAt ?? null;
  let sessionId: string;
  try {
    sessionId = await createSession(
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
      },
      plcLink
    );
  } catch (err) {
    if (mintedGroupId && plcSync) {
      await rollbackMintedSyncGroup({
        itemId: meta.id,
        groupId: mintedGroupId,
        detachSyncLinkage: plcSync.detachSyncLinkage,
        leaveGroup: callLeaveSyncedVideoActivityGroup,
        logScope: 'assignVideoActivity',
        context: { plcId: plcLinkage?.id },
      });
    }
    throw err;
  }
  const sandboxed = isSandboxId(sessionId);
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
    ...audienceSessionFields(extras?.audience),
    sessionSettings,
    ...(sessionOptions ? { sessionOptions } : {}),
    ...(derived.periodNames.length > 0
      ? { periodNames: derived.periodNames }
      : {}),
    ...(derived.rosterIds.length > 0 ? { rosterIds: derived.rosterIds } : {}),
    mode: vaAssignmentMode,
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
      await withIssuedClassIds(assignmentDoc)
    );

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
    const attemptTargeting = async (): Promise<void> => {
      try {
        await runSetAssignmentTargets();
      } catch (err) {
        addToast(
          `Assignment created, but individual student targeting failed${
            err instanceof Error ? `: ${err.message}` : '.'
          } Retry targeting?`,
          'error',
          {
            label: 'Retry',
            onClick: () => void attemptTargeting(),
          }
        );
      }
    };
    await attemptTargeting();
  }

  return sessionId;
}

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
