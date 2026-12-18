import { useCallback, useEffect, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { AssignmentMode, MiniAppAssignment, MiniAppItem } from '@/types';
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
  expandClassTargeting,
  EMPTY_ASSIGN_TARGETING_VALUE,
} from '@/utils/studentTargetRef';
import {
  addToOpenAssignment,
  openInputsFor,
  withoutLiveClasses,
} from '@/utils/openAssignmentClasses';
import { logError } from '@/utils/logError';
import { miniAppCanSubmit } from '@/utils/miniAppSubmitCheck';
import { assignMiniApp } from './miniAppAssign';
import { MiniAppAssignStepper } from './components/MiniAppAssignStepper';
import { MiniAppAssignModal } from './components/MiniAppAssignModal';
import { AssignmentsModal } from './components/AssignmentsModal';
import {
  planMiniAppStepperAssign,
  type MiniAppStepperChoices,
} from './miniAppStepperAssign';

export interface MiniAppAssignFlowOptions {
  archive: ReturnType<typeof useMiniAppAssignments>;
  sessionTeacher: ReturnType<typeof useMiniAppSessionTeacher>;
  whenReviewed: (app: MiniAppItem, run: () => void) => void;
  rememberedRosterIds?: (appId: string) => string[];
  rememberRosters?: (appId: string, rosterIds: string[]) => void;
  onAssigned?: () => void;
  onEditAssignment?: (assignment: MiniAppAssignment) => void;
}

export function useMiniAppAssignFlow({
  archive,
  sessionTeacher,
  whenReviewed,
  rememberedRosterIds,
  rememberRosters,
  onAssigned,
  onEditAssignment,
}: MiniAppAssignFlowOptions) {
  const { user, getAssignmentMode, canAccessFeature } = useAuth();
  const joinCodeAllowed = canShowJoinCode(useAuth());
  const { rosters, addToast, updateRoster } = useDashboard();
  const assignPeriodCtx = useAssignPeriodAccess(updateRoster);
  const assignmentMode: AssignmentMode = getAssignmentMode('miniApp');
  const stepperOn = assignmentMode === 'submissions';
  const resultsOn = miniAppResultsOn(assignmentMode);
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
  const [assigningApp, setAssigningApp] = useState<MiniAppItem | null>(null);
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
      const expandedTargeting =
        stepperPlan?.targeting ??
        expandClassTargeting(targetingForSave, {
          rosters,
          selectedRosterIds: assignPickerValue.rosterIds,
        });

      const periodGate = stepperPlan?.periodGate;
      const results =
        resultsOn && resultsChoice
          ? {
              ...resultsChoice,
              key: await loadMiniAppKey(user.uid, assigningApp.id),
            }
          : undefined;
      const { sessionId, skippedNames } = await assignMiniApp(
        {
          uid: user.uid,
          rosters,
          createSession,
          createAssignment,
          setTargetSkippedCount,
          saveStandards: canAccessFeature('analysis'),
          addToast,
        },
        {
          app: assigningApp,
          assignmentName,
          selectedRosters,
          mode: assignmentMode,
          targeting: targetingForSave,
          expandedTargeting,
          ...(stepperPlan?.payload ? { payload: stepperPlan.payload } : {}),
          ...(periodGate ? { periodGate } : {}),
          ...(stepperPlan?.dueAtByClassId
            ? { dueAtByClassId: stepperPlan.dueAtByClassId }
            : {}),
          ...(stepper?.audience ? { audience: stepper.audience } : {}),
          ...(results ? { results } : {}),
          resultsWork,
          onAssigned,
        }
      );
      if (skippedNames.length > 0) setSkippedStudentNames(skippedNames);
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
      addToast(message, 'error');
    } finally {
      setIsCreatingSession(false);
    }
  };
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
      {...(onEditAssignment
        ? {
            onEditOpen: (id: string) => {
              const target = assignments.find((a) => a.id === id);
              if (!target) return;
              closeAssign();
              onEditAssignment(target);
            },
          }
        : {})}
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
    busy: !!assigningApp || !!assignmentsForApp,
    dialog: (
      <>
        {assignDialog}
        {assignmentsDialog}
      </>
    ),
  };
}
