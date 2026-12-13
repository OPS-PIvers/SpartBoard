// The Guided Learning assign and Share flow, shared by the widget and the Library page.
import { useState } from 'react';
import type {
  AssignmentAudience,
  AssignmentMode,
  GuidedLearningAssignment,
  GuidedLearningBuildingSetIndex,
  GuidedLearningSet,
} from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { canShowJoinCode } from '@/utils/anonymousJoin';
import { copyText } from '@/utils/copyText';
import { useAssignPeriodAccess } from '@/hooks/useTeacherBellPeriods';
import { resolveWorkKind } from '@/utils/gradebook/gradebookCore';
import {
  makeEmptyPickerValue,
  type AssignClassPickerValue,
} from '@/components/common/AssignClassPicker.helpers';
import { EMPTY_ASSIGN_TARGETING_VALUE } from '@/utils/studentTargetRef';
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
import type { AssignClassesValue } from '@/components/common/library/assignStepper/assignClassesValue';
import type { useGuidedLearningSessionTeacher } from '@/hooks/useGuidedLearningSession';
import type { useGuidedLearningAssignments } from '@/hooks/useGuidedLearningAssignments';
import {
  GuidedLearningAssignStepper,
  type GuidedLearningStepperAssign,
} from './components/GuidedLearningAssignStepper';
import { assignGuidedLearning } from './guidedLearningAssign';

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
  /** Opens a live assignment's Edit classes, from Assign's live-class choice. */
  onEditAssignment?: (assignment: GuidedLearningAssignment) => void;
}

export function useGuidedLearningAssignFlow({
  archive,
  createSession,
  loadSet,
  rememberedRosterIds,
  rememberRosters,
  onSessionCreated,
  onAssigned,
  onEditAssignment,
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
    try {
      const { url } = await assignGuidedLearning(
        {
          uid: user?.uid ?? '',
          rosters,
          createSession,
          createAssignment,
          assignmentMode,
          bellWindow: assignPeriodCtx?.bellWindow,
          addToast,
        },
        data,
        source,
        rosterIds,
        targeting,
        {
          classes: options?.classes,
          manualStart: options?.manualStart,
          audience: options?.audience,
          dueAtByRosterId: options?.dueAtByRosterId,
          onSessionCreated: (sessionId) =>
            onSessionCreated?.(originSetId, sessionId),
          onAssigned,
        }
      );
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
          {...(onEditAssignment
            ? {
                onEditOpen: (id: string) => {
                  const target = assignments.find((a) => a.id === id);
                  if (!target) return;
                  setAssignTarget(null);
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
