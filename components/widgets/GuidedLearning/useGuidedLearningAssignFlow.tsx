// The Guided Learning assign and Share flow, shared by the widget and the Library page.
import { useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import type {
  AssignmentAudience,
  AssignmentMode,
  GuidedLearningBuildingSetIndex,
  GuidedLearningSet,
  StudentOverride,
  StudentTargetRef,
} from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { canShowJoinCode } from '@/utils/anonymousJoin';
import { copyText } from '@/utils/copyText';
import { audienceSessionFields } from '@/utils/staffAudience';
import { useAssignPeriodAccess } from '@/hooks/useTeacherBellPeriods';
import { dueAtByClassIdFromRosters } from '@/utils/perClassDueDates';
import { buildPeriodGate, DEFAULT_PERIOD_PLAN } from '@/utils/periodPlan';
import {
  buildMixedTargetsPayload,
  expandMixedTargeting,
} from '@/utils/assignTargets';
import { resolveWorkKind } from '@/utils/gradebook/gradebookCore';
import {
  makeEmptyPickerValue,
  type AssignClassPickerValue,
} from '@/components/common/AssignClassPicker.helpers';
import { deriveSessionTargetsFromRosters } from '@/utils/resolveAssignmentTargets';
import {
  buildSetAssignmentTargetsPayload,
  expandClassTargeting,
  payloadRequiresCall,
  EMPTY_ASSIGN_TARGETING_VALUE,
} from '@/utils/studentTargetRef';
import {
  ViewOnlyShareModal,
  type AssignTargetingValue,
} from '@/components/common/library';
import {
  addToOpenAssignment,
  openInputsFor,
  withoutLiveClasses,
} from '@/utils/openAssignmentClasses';
import { logError } from '@/utils/logError';
import { isSandboxId } from '@/utils/tourSandbox';
import { skippedTargetsToastMessage } from '@/utils/assignTargetingSkippedToast';
import type { AssignClassesValue } from '@/components/common/library/assignStepper/assignClassesValue';
import type { useGuidedLearningSessionTeacher } from '@/hooks/useGuidedLearningSession';
import type { useGuidedLearningAssignments } from '@/hooks/useGuidedLearningAssignments';
import {
  GuidedLearningAssignStepper,
  type GuidedLearningStepperAssign,
} from './components/GuidedLearningAssignStepper';
import {
  answerKeysForSteps,
  stepTargetsForSteps,
} from './utils/resultsScoring';

/**
 * Mirrors `functions/src/studentAssignmentTargets.ts`'s
 * `SetAssignmentTargetsInput`/`Result` — `functions/` isn't resolvable from
 * the client bundle, so the shape is duplicated here (spec §5 B3).
 */
interface SetAssignmentTargetsCallableInput {
  assignmentId: string;
  kind: 'guided-learning';
  sessionId: string;
  add: StudentTargetRef[];
  remove: StudentTargetRef[];
  overridesBySourcedId: Record<string, StudentOverride | null>;
  excludedTargets?: StudentTargetRef[];
  window: {
    openAt?: number | null;
    closeAt?: number | null;
    dueAt?: number | null;
  };
  targetMode?: 'class' | 'students';
  studentTargetClassIds?: string[];
}
interface SetAssignmentTargetsCallableResult {
  written: number;
  removed: number;
  skipped: { ref: StudentTargetRef; reason: string }[];
  skippedExclusions?: { ref: StudentTargetRef; reason: string }[];
}

/**
 * Pending Assign-dialog target (Phase 3C). Holds the already-loaded set
 * and its source hint so the confirm step can create the matching
 * assignment doc once the teacher picks (or skips) a ClassLink target
 * class.
 */
interface AssignDialogTarget {
  set: GuidedLearningSet;
  source: 'personal' | 'building';
  originSetId: string;
}

export interface GuidedLearningAssignFlowOptions {
  /** The teacher's assignment archive (useGuidedLearningAssignments). */
  archive: ReturnType<typeof useGuidedLearningAssignments>;
  createSession: ReturnType<
    typeof useGuidedLearningSessionTeacher
  >['createSession'];
  /** Loads the full set; null when it couldn't load. */
  loadSet: (
    setId: string,
    driveFileId?: string,
    buildingEntry?: GuidedLearningBuildingSetIndex
  ) => Promise<GuidedLearningSet | null>;
  /** Classes last assigned this set, to check again. */
  rememberedRosterIds?: (setId: string) => string[];
  rememberRosters?: (setId: string, rosterIds: string[]) => void;
  /** A session was created for this set. */
  onSessionCreated?: (setId: string, sessionId: string) => void;
  /** The assignment record was written. */
  onAssigned?: () => void;
}

export function useGuidedLearningAssignFlow({
  archive,
  createSession,
  loadSet,
  rememberedRosterIds,
  rememberRosters,
  onSessionCreated,
  onAssigned,
}: GuidedLearningAssignFlowOptions) {
  const { user, getAssignmentMode } = useAuth();
  const joinCodeAllowed = canShowJoinCode(useAuth());
  const { rosters, addToast, updateRoster } = useDashboard();
  const assignPeriodCtx = useAssignPeriodAccess(updateRoster);
  const assignmentMode: AssignmentMode = getAssignmentMode('guidedLearning');
  const isViewOnly = assignmentMode === 'view-only';
  const { assignments, createAssignment, setAssignmentClasses } = archive;

  const openInputs = (target: AssignDialogTarget) =>
    openInputsFor(
      assignments,
      rosters,
      (a) => a.setId === target.originSetId || a.setId === target.set.id,
      (a) => a.status !== 'archived'
    );

  // When a teacher clicks "Assign", we pause to let them optionally pick
  // target rosters before actually creating the session.
  const [assignTarget, setAssignTarget] = useState<AssignDialogTarget | null>(
    null
  );
  const [pickerValue, setPickerValue] = useState<AssignClassPickerValue>(() =>
    makeEmptyPickerValue()
  );

  // Reset the picker when the dialog re-opens for a different set
  // (adjust-state-while-rendering pattern — no effect needed).
  const [prevAssignTarget, setPrevAssignTarget] =
    useState<AssignDialogTarget | null>(null);
  if (assignTarget !== prevAssignTarget) {
    setPrevAssignTarget(assignTarget);
    if (assignTarget) {
      const rememberedRosters =
        rememberedRosterIds?.(assignTarget.originSetId) ?? [];
      setPickerValue({
        rosterIds: withoutLiveClasses(
          rememberedRosters,
          openInputs(assignTarget)
        ),
      });
    }
  }

  // Actually create the session + matching assignment doc. Shared between
  // the classic direct-assign path (no ClassLink/rosters), the picker
  // dialog confirm path, and the view-only Share confirm path. `classIds`
  // is the selected ClassLink sourcedId list; `periodNames` is the list of
  // post-PIN period labels (empty when the teacher targeted nothing).
  //
  // When `silent` is true, the function returns the URL without writing to
  // the clipboard or showing a toast — the caller is responsible for the
  // post-creation UI (used by the view-only Share modal which displays the
  // link inline). Throws on failure so callers can surface their own error
  // path; non-silent callers swallow + toast.
  const performAssign = async (
    data: GuidedLearningSet,
    source: 'personal' | 'building',
    originSetId: string,
    rosterIds: string[],
    targeting: AssignTargetingValue = EMPTY_ASSIGN_TARGETING_VALUE,
    options?: {
      silent?: boolean;
      /** The stepper's Classes value: partly picked classes target only their students. */
      classes?: AssignClassesValue;
      /** The stepper's Manual: one class also gets a closed gate. */
      manualStart?: boolean;
      audience?: AssignmentAudience;
      /** Each class's own due date by roster id. */
      dueAtByRosterId?: Record<string, number>;
    }
  ): Promise<string | null> => {
    const silent = options?.silent === true;
    // Snapshot the checked classes now; later roster edits never reshape it.
    const mixed = options?.classes
      ? expandMixedTargeting(targeting, options.classes, rosters)
      : null;
    const expandedTargeting =
      mixed?.targeting ??
      expandClassTargeting(targeting, {
        rosters,
        selectedRosterIds: rosterIds,
      });
    try {
      const selectedRosters = rosters.filter((r) => rosterIds.includes(r.id));
      const derived = deriveSessionTargetsFromRosters(selectedRosters);
      const periodGate = buildPeriodGate({
        plan: targeting.periodPlan ?? DEFAULT_PERIOD_PLAN,
        rosters: selectedRosters,
        sharedWindow: targeting,
        bellWindow: assignPeriodCtx?.bellWindow,
        manualStart: options?.manualStart,
      });
      const url = await createSession(
        data,
        derived.classIds,
        derived.periodNames,
        derived.rosterIds,
        assignmentMode,
        // Per-period sessions carry each period's window instead of a shared one.
        {
          openAt: periodGate ? undefined : targeting.openAt,
          closeAt: periodGate ? undefined : targeting.closeAt,
          dueAt: targeting.dueAt,
          ...(options?.dueAtByRosterId
            ? {
                dueAtByClassId: dueAtByClassIdFromRosters(
                  options.dueAtByRosterId,
                  selectedRosters
                ),
              }
            : {}),
        },
        { workKind: targeting.workKind, audience: options?.audience },
        periodGate
      );
      const sessionId = url.split('/').pop() ?? '';
      onSessionCreated?.(originSetId, sessionId);
      if (sessionId) {
        try {
          await createAssignment({
            sessionId,
            setId: data.id,
            setTitle: data.title,
            source,
            rosterIds: derived.rosterIds,
            assignmentMode,
            targetGroupIds: expandedTargeting.targetGroupIds,
            overridesBySourcedId: expandedTargeting.overridesByKey,
            openAt: periodGate ? undefined : expandedTargeting.openAt,
            closeAt: periodGate ? undefined : expandedTargeting.closeAt,
            dueAt: expandedTargeting.dueAt,
            ...(periodGate ? { periodGate } : {}),
            ...audienceSessionFields(options?.audience),
            answerKeys: answerKeysForSteps(data.steps),
            stepTargets: stepTargetsForSteps(data.steps),
          });
          // D17: the teacher lands on Assigned with the new row on top.
          onAssigned?.();
        } catch (err) {
          console.warn('[GuidedLearning] Failed to record assignment:', err);
        }
        // Call the CF strictly when the teacher chose per-student targeting
        // — a class-wide assignment, even with a Schedule window, never
        // depends on this callable (window fields already landed on the
        // session/assignment docs above via createSession/createAssignment),
        // so a Cloud Functions hiccup can't regress today's plain assign.
        const payload = mixed
          ? buildMixedTargetsPayload(undefined, mixed)
          : buildSetAssignmentTargetsPayload(undefined, expandedTargeting);
        if (!isSandboxId(sessionId) && payloadRequiresCall(payload)) {
          try {
            const callable = httpsCallable<
              SetAssignmentTargetsCallableInput,
              SetAssignmentTargetsCallableResult
            >(functions, 'setAssignmentTargetsV1');
            const res = await callable({
              assignmentId: sessionId,
              kind: 'guided-learning',
              sessionId,
              ...payload,
            });
            const skippedCount = res.data.skipped?.length ?? 0;
            if (skippedCount > 0) {
              addToast(
                skippedTargetsToastMessage(
                  skippedCount,
                  res.data.skippedExclusions?.length ?? 0
                ),
                'error'
              );
              // D3 edit-in-place must also refresh targetSkippedCount on re-assign.
              await updateDoc(
                doc(
                  db,
                  'users',
                  user?.uid ?? '',
                  'guided_learning_assignments',
                  sessionId
                ),
                { targetSkippedCount: skippedCount }
              );
            }
          } catch (err) {
            console.warn(
              '[GuidedLearning] Failed to apply individual targeting:',
              err
            );
            addToast(
              'Could not apply individual targeting. Try editing the assignment again.',
              'error'
            );
          }
        }
      }
      // Persist the teacher's last-used roster selection per set.
      rememberRosters?.(originSetId, rosterIds);
      if (!silent) {
        if (!isViewOnly && !joinCodeAllowed) {
          addToast('Assignment created.', 'success');
        } else if (await copyText(url)) {
          addToast(
            isViewOnly ? 'Share link copied.' : 'Student link copied.',
            'success'
          );
        } else {
          addToast(
            isViewOnly
              ? `Share link created. Link: ${url}`
              : `Assignment created. Student link: ${url}`,
            'info'
          );
        }
      }
      return url;
    } catch (err) {
      if (silent) {
        // Re-throw so the view-only modal's own catch path can render
        // the inline error.
        throw err;
      }
      const msg =
        err instanceof Error ? err.message : 'Failed to create session';
      addToast(msg, 'error');
      return null;
    }
  };

  // ─── View-only Share modal state ────────────────────────────────────────
  // View-only "shares" deliberately bypass the assign stepper
  // because class targeting has no functional effect on view-only sessions
  // (Firestore rules don't gate views by class; sessions are filtered out
  // of /my-assignments anyway). The teacher gets a single confirmation
  // modal with a description + Create Share Link button.
  const [viewOnlyShareTarget, setViewOnlyShareTarget] =
    useState<AssignDialogTarget | null>(null);
  const [viewOnlyShareLink, setViewOnlyShareLink] = useState<string | null>(
    null
  );
  const [viewOnlyShareError, setViewOnlyShareError] = useState<string | null>(
    null
  );
  const [isCreatingViewOnlyShare, setIsCreatingViewOnlyShare] = useState(false);

  const handleAssign = async (
    setId: string,
    driveFileId?: string,
    buildingEntry?: GuidedLearningBuildingSetIndex
  ) => {
    const data = await loadSet(setId, driveFileId, buildingEntry);
    if (!data) return;
    const source: 'personal' | 'building' = buildingEntry
      ? 'building'
      : 'personal';
    // View-only flows skip the picker entirely — open the simplified Share
    // modal instead.
    if (isViewOnly) {
      setViewOnlyShareTarget({ set: data, source, originSetId: setId });
      setViewOnlyShareLink(null);
      setViewOnlyShareError(null);
      return;
    }
    // If the teacher has no rosters at all, skip the dialog entirely and
    // preserve the classic join-link flow.
    if (rosters.length === 0) {
      await performAssign(data, source, setId, []);
      return;
    }
    // Otherwise open the dialog so they can optionally pick rosters.
    setAssignTarget({ set: data, source, originSetId: setId });
  };

  const handleConfirmViewOnlyShare = async (): Promise<void> => {
    if (!viewOnlyShareTarget) return;
    setIsCreatingViewOnlyShare(true);
    setViewOnlyShareError(null);
    try {
      const { set, source, originSetId } = viewOnlyShareTarget;
      const url = await performAssign(
        set,
        source,
        originSetId,
        [],
        EMPTY_ASSIGN_TARGETING_VALUE,
        { silent: true }
      );
      if (url) setViewOnlyShareLink(url);
    } catch (err) {
      setViewOnlyShareError(
        err instanceof Error ? err.message : 'Failed to create share link.'
      );
    } finally {
      setIsCreatingViewOnlyShare(false);
    }
  };

  const closeViewOnlyShareModal = () => {
    setViewOnlyShareTarget(null);
    setViewOnlyShareLink(null);
    setViewOnlyShareError(null);
  };

  const handleStepperAssign = async ({
    classes,
    targeting,
    manualStart,
    audience,
    dueAtByRosterId,
  }: GuidedLearningStepperAssign): Promise<void> => {
    if (!assignTarget) return;
    const { set, source, originSetId } = assignTarget;
    setAssignTarget(null);
    await performAssign(set, source, originSetId, classes.classIds, targeting, {
      classes,
      manualStart,
      audience,
      dueAtByRosterId,
    });
  };

  const dialogs = (
    <>
      {assignTarget && (
        <GuidedLearningAssignStepper
          title={assignTarget.set.title || 'Untitled set'}
          rosters={rosters}
          initialRosterIds={pickerValue.rosterIds}
          canCollectWork={assignmentMode === 'submissions'}
          defaultKind={resolveWorkKind('guided-learning', null)}
          periodAccess={assignPeriodCtx}
          onClose={() => setAssignTarget(null)}
          onAssign={handleStepperAssign}
          openAssignments={openInputs(assignTarget)}
          onAddToOpen={async (assignmentId: string, addRosterIds: string[]) => {
            const added = await addToOpenAssignment({
              assignments,
              assignmentId,
              rosters,
              addRosterIds,
              save: (a, edit) => setAssignmentClasses(a.id, edit),
              toast: addToast,
              onError: (err) =>
                logError('GuidedLearning.addClasses', err, {
                  assignmentId,
                }),
            });
            if (added) setAssignTarget(null);
          }}
        />
      )}

      {viewOnlyShareTarget && (
        <ViewOnlyShareModal
          itemTitle={viewOnlyShareTarget.set.title || 'Untitled set'}
          isCreating={isCreatingViewOnlyShare}
          createdLink={viewOnlyShareLink}
          error={viewOnlyShareError}
          onConfirm={() => void handleConfirmViewOnlyShare()}
          onClose={closeViewOnlyShareModal}
        />
      )}
    </>
  );

  return { handleAssign, dialogs, isViewOnly, assignmentMode };
}
