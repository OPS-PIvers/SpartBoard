// The Mini Apps assign and View assignments flows, shared by the widget and the Library page.
import { useCallback, useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db, functions } from '@/config/firebase';
import type { AssignmentMode, MiniAppItem } from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { canShowJoinCode } from '@/utils/anonymousJoin';
import { copyLinkWithToast } from '@/hooks/useCopyShortLink';
import { useAssignPeriodAccess } from '@/hooks/useTeacherBellPeriods';
import type { useMiniAppSessionTeacher } from '@/hooks/useMiniAppSession';
import type { useMiniAppAssignments } from '@/hooks/useMiniAppAssignments';
import {
  DEFAULT_MINI_APP_RESULTS,
  loadMiniAppKey,
  miniAppResultsOn,
  type MiniAppResultsChoice,
} from '@/utils/miniAppResults';
import {
  makeEmptyPickerValue,
  resolveSelectedRosters,
  type AssignClassPickerValue,
} from '@/components/common/AssignClassPicker.helpers';
import { deriveSessionTargetsFromRosters } from '@/utils/resolveAssignmentTargets';
import {
  applyAvailability,
  type WorkKindSetting,
} from '@/utils/assignAvailability';
import { resolveWorkKind } from '@/utils/gradebook/gradebookCore';
import {
  buildSetAssignmentTargetsPayload,
  expandClassTargeting,
  payloadRequiresCall,
  EMPTY_ASSIGN_TARGETING_VALUE,
} from '@/utils/studentTargetRef';
import { skippedTargetsToastMessage } from '@/utils/assignTargetingSkippedToast';
import {
  addToOpenAssignment,
  openInputsFor,
  withoutLiveClasses,
} from '@/utils/openAssignmentClasses';
import { logError } from '@/utils/logError';
import { isSandboxId } from '@/utils/tourSandbox';
import { saveAssignedStandards } from '@/hooks/gradebook/useGradebookColumnWrites';
import { miniAppCanSubmit } from '@/utils/miniAppSubmitCheck';
import { MiniAppAssignStepper } from './components/MiniAppAssignStepper';
import { MiniAppAssignModal } from './components/MiniAppAssignModal';
import { AssignmentsModal } from './components/AssignmentsModal';
import {
  planMiniAppStepperAssign,
  type MiniAppStepperChoices,
} from './miniAppStepperAssign';
import type {
  SetAssignmentTargetsParams,
  SetAssignmentTargetsResult,
} from './components/MiniAppAssignModal';

export interface MiniAppAssignFlowOptions {
  /** The teacher's Mini App assignment archive (useMiniAppAssignments). */
  archive: ReturnType<typeof useMiniAppAssignments>;
  /** The session hooks (useMiniAppSessionTeacher). */
  sessionTeacher: ReturnType<typeof useMiniAppSessionTeacher>;
  /** Runs the assign step once the app's Claude review is settled. */
  whenReviewed: (app: MiniAppItem, run: () => void) => void;
  /** Classes last assigned this app, to check again. */
  rememberedRosterIds?: (appId: string) => string[];
  rememberRosters?: (appId: string, rosterIds: string[]) => void;
  /** Called after an assignment is created. */
  onAssigned?: () => void;
}

export function useMiniAppAssignFlow({
  archive,
  sessionTeacher,
  whenReviewed,
  rememberedRosterIds,
  rememberRosters,
  onAssigned,
}: MiniAppAssignFlowOptions) {
  const { user, getAssignmentMode, canAccessFeature } = useAuth();
  const joinCodeAllowed = canShowJoinCode(useAuth());
  const { rosters, addToast, updateRoster } = useDashboard();
  const assignPeriodCtx = useAssignPeriodAccess(updateRoster);
  const assignmentMode: AssignmentMode = getAssignmentMode('miniApp');
  const stepperOn = assignmentMode === 'submissions';
  const resultsOn = miniAppResultsOn(canAccessFeature, assignmentMode);
  const {
    assignments,
    createAssignment,
    endAssignment,
    setTargetSkippedCount,
    setAssignmentClasses,
  } = archive;
  const {
    createSession,
    sessions,
    sessionsLoading,
    subscribeToAppSessions,
    unsubscribeFromAppSessions,
    renameSession,
    endSession,
  } = sessionTeacher;

  const openInputs = (appId: string) =>
    openInputsFor(
      assignments,
      rosters,
      (a) => a.appId === appId,
      (a) => a.status !== 'inactive',
      { kindOf: (a) => (a.submissionsEnabled ? 'work' : 'resource') }
    );
  // Assign flow state
  const [assigningApp, setAssigningApp] = useState<MiniAppItem | null>(null);
  // An app that collects results counts as Work, so its scores reach the Gradebook (MINI_APP_RESULTS.md D13).
  const assigningCanSubmit = !assigningApp || miniAppCanSubmit(assigningApp);
  const resultsWork =
    resultsOn && assigningCanSubmit && assigningApp?.collectsResults === true;
  const defaultWorkKind = !assigningCanSubmit
    ? 'resource'
    : resultsWork
      ? 'work'
      : resolveWorkKind('mini-app', null);
  const workKindSetting: WorkKindSetting = { default: defaultWorkKind };
  const [assignmentName, setAssignmentName] = useState('');
  const [isCreatingSession, setIsCreatingSession] = useState(false);
  const [createdSessionId, setCreatedSessionId] = useState<string | null>(null);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [assignPickerValue, setAssignPickerValue] =
    useState<AssignClassPickerValue>(makeEmptyPickerValue());
  const [assignmentsForApp, setAssignmentsForApp] =
    useState<MiniAppItem | null>(null);
  const [skippedStudentNames, setSkippedStudentNames] = useState<string[]>([]);

  const handleOpenAssign = (app: MiniAppItem) =>
    whenReviewed(app, () => openAssign(app));

  const openAssign = (app: MiniAppItem) => {
    setAssigningApp(app);
    setAssignmentName(app.title);
    setCreatedSessionId(null);
    setAssignError(null);
    setSkippedStudentNames([]);
    // Pre-populate the roster picker with the teacher's last selection for
    // this app. Prefer unified roster memory; fall back to the legacy
    // ClassLink-sourcedId map so teachers upgrading from pre-unification
    // configs keep their preselection.
    const lastRosterIds = rememberedRosterIds?.(app.id) ?? [];
    setAssignPickerValue({
      rosterIds: withoutLiveClasses(
        lastRosterIds,
        openInputs(app.id),
        defaultWorkKind
      ),
    });
  };

  const handleOpenAssignments = (app: MiniAppItem) => {
    setAssignmentsForApp(app);
  };

  const handleCloseAssignments = () => {
    setAssignmentsForApp(null);
  };

  // Subscribe to sessions only when the Assignments modal is open. The
  // previous `?? activeApp?.id` fallback kept this listener live whenever a
  // teacher had ever opened a mini-app (since `activeApp` is persisted in
  // `widget.config.activeApp`), producing constant `mini_app_sessions`
  // listener traffic and "requires an index" console spam for users who
  // never open the Assignments modal.
  const targetAppId = assignmentsForApp?.id;
  useEffect(() => {
    if (!user?.uid || !targetAppId) {
      unsubscribeFromAppSessions();
      return;
    }
    subscribeToAppSessions(targetAppId, user.uid);
    return () => unsubscribeFromAppSessions();
  }, [
    targetAppId,
    user?.uid,
    subscribeToAppSessions,
    unsubscribeFromAppSessions,
  ]);

  const handleConfirmAssign = async (
    stepper?: MiniAppStepperChoices,
    resultsChoice?: MiniAppResultsChoice
  ) => {
    if (!user || !assigningApp) return;
    setIsCreatingSession(true);
    setAssignError(null);
    try {
      const stepperPlan = stepper
        ? planMiniAppStepperAssign(stepper, {
            rosters,
            bellWindow: assignPeriodCtx?.bellWindow,
          })
        : null;
      // Resolve the picker selection against current rosters — dropped IDs
      // (deleted) or rosters that failed to load students from Drive
      // (`loadError`) are silently filtered so we never produce a session
      // with zero PINs that no student can join.
      const selectedRosters =
        stepperPlan?.selectedRosters ??
        resolveSelectedRosters(assignPickerValue, rosters).filter(
          (r) => !r.loadError
        );
      const derived = deriveSessionTargetsFromRosters(selectedRosters);
      const { targeting: targetingForSave } = stepperPlan
        ? { targeting: stepperPlan.targeting }
        : applyAvailability(EMPTY_ASSIGN_TARGETING_VALUE, {
            enabled: false,
            rosters: selectedRosters,
            bellWindow: assignPeriodCtx?.bellWindow,
            workKind: workKindSetting,
          });
      // Snapshot the checked classes now; later roster edits never reshape it.
      const expandedTargeting =
        stepperPlan?.targeting ??
        expandClassTargeting(targetingForSave, {
          rosters,
          selectedRosterIds: assignPickerValue.rosterIds,
        });

      // NOTE ON GATING ASYMMETRY: `mini_app_sessions` Firestore rules use
      // `passesStudentClassGateList`, which treats an empty `classIds[]` as
      // "open to any student-role user." This means local-only rosters (no
      // `classlinkClassId` metadata) still let any SSO student see the
      // session — matching today's behavior. For the strict-gate collections
      // (quiz, video activity, guided learning), empty classIds block SSO
      // students entirely; PIN-joining students still pass.
      // Mode is locked org-wide by the admin and frozen onto the session at
      // creation. The session/assignment hooks derive `submissionsEnabled`
      // from `mode` so the two fields can never diverge.
      // One UUID for the archive row, the session doc and the pointer key, as Quiz/VA/GL do.
      const generatedAssignmentId = crypto.randomUUID();
      const periodGate = stepperPlan?.periodGate;
      const results =
        resultsOn && resultsChoice
          ? {
              ...resultsChoice,
              key: await loadMiniAppKey(user.uid, assigningApp.id),
            }
          : undefined;
      const sessionId = await createSession(
        assigningApp,
        user.uid,
        assignmentName,
        {
          ...(results ? { results } : {}),
          classIds: derived.classIds,
          rosterIds: derived.rosterIds,
          mode: assignmentMode,
          // Per-period sessions carry each period's window instead of a shared one.
          openAt: periodGate ? null : (targetingForSave.openAt ?? null),
          closeAt: periodGate ? null : (targetingForSave.closeAt ?? null),
          dueAt: targetingForSave.dueAt ?? null,
          ...(stepperPlan?.dueAtByClassId
            ? { dueAtByClassId: stepperPlan.dueAtByClassId }
            : {}),
          ...(targetingForSave.workKind
            ? { workKind: targetingForSave.workKind }
            : results && resultsWork
              ? { workKind: 'work' as const }
              : {}),
          assignmentId: generatedAssignmentId,
          ...(periodGate ? { periodGate } : {}),
          ...(stepper?.audience ? { audience: stepper.audience } : {}),
        }
      );
      if (canAccessFeature('analysis') && !isSandboxId(sessionId))
        saveAssignedStandards(
          user.uid,
          'mini-app',
          sessionId,
          assigningApp.targets,
          (message) => addToast(message, 'error')
        );
      // Mirror the new session into the per-teacher archive so it shows up
      // in the In Progress / Archive tabs. Failures here are non-fatal —
      // the session itself still exists. NOTE: only roster-level targeting
      // (`rosterIds`) is mirrored; `classIds` lives on the session doc for
      // the student SSO gate, matching the Quiz/VA/GL assignment shape.
      let assignmentId: string | null = null;
      try {
        assignmentId = await createAssignment({
          id: generatedAssignmentId,
          sessionId,
          app: { id: assigningApp.id, title: assigningApp.title },
          assignmentName,
          rosterIds: derived.rosterIds,
          mode: assignmentMode,
          ...(results ? { resultsVersion: 2 as const } : {}),
          targetMode: expandedTargeting.targetMode,
          targetGroupIds: expandedTargeting.targetGroupIds,
          overridesBySourcedId: expandedTargeting.overridesByKey,
          dueAt: expandedTargeting.dueAt ?? null,
          openAt: periodGate ? null : (expandedTargeting.openAt ?? null),
          closeAt: periodGate ? null : (expandedTargeting.closeAt ?? null),
          ...(periodGate ? { periodGate } : {}),
        });
        // D17: the teacher lands on Assigned with the new row on top.
        onAssigned?.();
      } catch (archiveErr) {
        console.warn(
          '[MiniAppWidget] Failed to archive assignment',
          archiveErr
        );
      }

      // Fan out per-student pointer docs. Only invoked when the teacher
      // actually used individual targeting — `targetMode:'class'` never
      // touches the Cloud Function, keeping the class-wide flow's click
      // count and latency unchanged from today (spec §3a-G).
      // A per-period session's pointers carry no shared window either.
      const payload =
        stepperPlan?.payload ??
        buildSetAssignmentTargetsPayload(
          undefined,
          periodGate
            ? { ...expandedTargeting, openAt: undefined, closeAt: undefined }
            : expandedTargeting
        );
      if (
        payloadRequiresCall(payload) &&
        assignmentId &&
        !isSandboxId(assignmentId)
      ) {
        try {
          const setAssignmentTargets = httpsCallable<
            SetAssignmentTargetsParams,
            SetAssignmentTargetsResult
          >(functions, 'setAssignmentTargetsV1');
          const result = await setAssignmentTargets({
            assignmentId,
            kind: 'mini-app',
            sessionId,
            ...payload,
          });
          const skipped = result.data.skipped ?? [];
          if (skipped.length > 0) {
            // Durability: persist a plain PII-free count onto the teacher's
            // own assignment doc so the "N skipped" marker survives beyond
            // this toast/modal session (canonical B3 skipped-ref rule).
            // Best-effort — the toast below still surfaces the names now
            // regardless of whether this write succeeds.
            try {
              await setTargetSkippedCount(assignmentId, skipped.length);
            } catch (persistErr) {
              console.warn(
                '[MiniAppWidget] Failed to persist targetSkippedCount',
                persistErr
              );
            }
            // Names, not raw refs — resolve via the same student index the
            // targeting section already built, so the teacher sees who was
            // dropped rather than an opaque sourcedId/email (spec §5 B3(4)).
            const nameByKey = new Map<string, string>();
            for (const roster of rosters) {
              for (const student of roster.students) {
                if (student.classLinkSourcedId) {
                  nameByKey.set(
                    `classlink:${student.classLinkSourcedId}`,
                    `${student.firstName} ${student.lastName}`.trim()
                  );
                } else if (roster.testClassId && student.email) {
                  nameByKey.set(
                    `test:${student.email.toLowerCase()}`,
                    `${student.firstName} ${student.lastName}`.trim()
                  );
                }
              }
            }
            const names = skipped.map(({ ref }) => {
              const key =
                ref.kind === 'classlink'
                  ? `classlink:${ref.sourcedId}`
                  : `test:${ref.email.toLowerCase()}`;
              return nameByKey.get(key) ?? key;
            });
            setSkippedStudentNames(names);
            addToast(
              skippedTargetsToastMessage(
                names.length,
                result.data.skippedExclusions?.length ?? 0
              ),
              'error'
            );
          }
        } catch (targetErr) {
          console.error(
            '[MiniAppWidget] Failed to set individual assignment targets',
            targetErr
          );
          addToast(
            'Assignment created, but individual student targeting failed to apply. Edit the assignment to retry.',
            'error'
          );
        }
      }
      // Remember the teacher's roster picker selection for next time. The
      // legacy `lastSubmissionsEnabledByAppId` per-assignment toggle is
      // intentionally no longer written — submissions/view-only is now an
      // org-wide admin setting (see GlobalPermissionsManager).
      rememberRosters?.(assigningApp.id, derived.rosterIds);
      setCreatedSessionId(sessionId);
      if (assignmentMode !== 'view-only' && !joinCodeAllowed) {
        addToast('Assignment created.', 'success');
        return;
      }
      const url = `${window.location.origin}/miniapp/${sessionId}`;
      const viewOnly = assignmentMode === 'view-only';
      await copyLinkWithToast(url, addToast, {
        success: viewOnly ? 'Share link copied.' : 'Student link copied.',
        failure: viewOnly
          ? `Share link created. Link: ${url}`
          : `Assignment created. Student link: ${url}`,
        failureType: 'info',
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to create assignment.';
      setAssignError(message);
      // Also surface as a toast so the user sees the failure even if they
      // dismissed the modal mid-error. Matches the Quiz / GL widgets'
      // outer-error UX.
      addToast(message, 'error');
    } finally {
      setIsCreatingSession(false);
    }
  };
  // Ends a session from the AssignmentsModal and keeps the miniapp_assignments
  // archive row in sync. If an active assignment row already exists for the
  // session, endAssignment handles both the row and the session doc. For old
  // sessions that predate the miniapp_assignments collection (no row exists),
  // we fall back to ending the session doc directly so the student's
  // /my-assignments view clears immediately.
  //
  // The local `assignments` snapshot can be stale (still loading, or the
  // row was just created and the listener hasn't fired yet). When the
  // local lookup misses we re-query Firestore by sessionId before falling
  // back to a bare `endSession`, otherwise the archive row could stay
  // stuck as `active` even though the session ended.
  const handleEndSessionFromModal = useCallback(
    // eslint-disable-next-line react-hooks/preserve-manual-memoization -- deps kept as written
    async (sessionId: string) => {
      const localMatch = assignments.find(
        (a) => a.sessionId === sessionId && a.status === 'active'
      );
      if (localMatch) {
        await endAssignment(localMatch.id);
        return;
      }

      if (user?.uid) {
        let rowId: string | undefined;
        try {
          const snap = await getDocs(
            query(
              collection(db, 'users', user.uid, 'miniapp_assignments'),
              where('sessionId', '==', sessionId),
              where('status', '==', 'active'),
              limit(1)
            )
          );
          rowId = snap.docs[0]?.id;
        } catch (err) {
          // Fall through to endSession; logging only.
          console.warn(
            '[MiniAppWidget] miniapp_assignments lookup failed; ending session directly',
            err
          );
        }
        if (rowId) {
          await endAssignment(rowId);
          return;
        }
      }

      await endSession(sessionId);
    },
    [endSession, endAssignment, assignments, user?.uid]
  );

  const closeAssign = () => {
    setAssigningApp(null);
    setCreatedSessionId(null);
    setAssignError(null);
    setAssignPickerValue(makeEmptyPickerValue());
    setSkippedStudentNames([]);
  };

  // The stepper takes over until the assignment exists; the link view that follows stays as is.
  const assignDialog = !assigningApp ? null : stepperOn && !createdSessionId ? (
    <MiniAppAssignStepper
      appTitle={assigningApp.title}
      assignmentName={assignmentName}
      onNameChange={setAssignmentName}
      rosters={rosters}
      initialClassIds={assignPickerValue.rosterIds}
      defaultKind={defaultWorkKind}
      canSubmit={assigningCanSubmit}
      periodAccess={assignPeriodCtx}
      submitting={isCreatingSession}
      onSubmit={handleConfirmAssign}
      onClose={closeAssign}
      resultsDefault={resultsOn ? DEFAULT_MINI_APP_RESULTS : undefined}
      openAssignments={openInputs(assigningApp.id)}
      onAddToOpen={async (assignmentId: string, addRosterIds: string[]) => {
        const added = await addToOpenAssignment({
          assignments,
          assignmentId,
          rosters,
          addRosterIds,
          save: (a, edit) => setAssignmentClasses(a.id, edit),
          toast: addToast,
          onError: (err) =>
            logError('MiniAppWidget.addClasses', err, {
              assignmentId,
            }),
        });
        if (added) closeAssign();
      }}
    />
  ) : (
    <MiniAppAssignModal
      appTitle={assigningApp.title}
      assignmentName={assignmentName}
      isCreating={isCreatingSession}
      createdSessionId={createdSessionId}
      error={assignError}
      mode={assignmentMode}
      skippedStudentNames={skippedStudentNames}
      onConfirm={() => void handleConfirmAssign()}
      onClose={closeAssign}
    />
  );

  const assignmentsDialog = assignmentsForApp ? (
    <AssignmentsModal
      appTitle={assignmentsForApp.title}
      sessions={sessions}
      loading={sessionsLoading}
      onClose={handleCloseAssignments}
      onRenameSession={renameSession}
      onEndSession={handleEndSessionFromModal}
    />
  ) : null;

  return {
    openAssign: handleOpenAssign,
    openAssignments: handleOpenAssignments,
    /** True while the assign or View assignments dialog is open. */
    busy: !!assigningApp || !!assignmentsForApp,
    dialog: (
      <>
        {assignDialog}
        {assignmentsDialog}
      </>
    ),
  };
}
