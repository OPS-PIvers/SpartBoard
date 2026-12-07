/**
 * VideoActivityManager — teacher's video activity library built on the shared
 * Wave-1 library primitives (`LibraryShell`, `LibraryGrid`, `LibraryToolbar`,
 * `useLibraryView`, `useSortableReorder`, `VideoAssignStepper`).
 *
 * Three tabs (Library / In Progress / Archive) mirror QuizManager's proven
 * pattern. The In Progress + Archive tabs render the persisted assignments
 * surfaced by `useVideoActivityAssignments()`; the assignment runtime itself
 * (the live monitor / student join-URL flow) isn't shipped here — it will
 * follow in a later wave. This component only surfaces the list states so
 * teachers can copy URLs, pause/resume, and delete archived rows.
 */

import { tourAttr, tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { EDIT_CLASSES_LABEL } from '@/components/common/library/AssignmentClassesModal';
import {
  openInputsFor,
  withoutLiveClasses,
} from '@/utils/openAssignmentClasses';
import { canEditAssignmentClasses } from '@/utils/assignmentClassEdit';
import React, { useCallback, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BarChart3,
  Ban,
  CheckSquare,
  Copy,
  Edit2,
  EyeOff,
  FileUp,
  Link2,
  Loader2,
  Monitor,
  PlayCircle,
  Plus,
  RotateCcw,
  Send,
  Settings as SettingsIcon,
  Share2,
  Trash2,
  Users2,
  GraduationCap,
} from 'lucide-react';
import { LibraryShell } from '@/components/common/library/LibraryShell';
import { LibraryToolbar } from '@/components/common/library/LibraryToolbar';
import { LibraryGrid } from '@/components/common/library/LibraryGrid';
import { LibraryItemCard } from '@/components/common/library/LibraryItemCard';
import type { AssignTargetingValue } from '@/components/common/library/AssignTargetingSection';
import type { AssignPeriodAccessContext } from '@/components/common/library/AssignPeriodAccessSection';
import { EMPTY_ASSIGN_TARGETING_VALUE } from '@/utils/studentTargetRef';
import { ViewOnlyShareModal } from '@/components/common/library/ViewOnlyShareModal';
import {
  VideoAssignStepper,
  type VideoAssignStepperResult,
} from '@/components/common/library/assignStepper/VideoAssignStepper';
import type { AssignClassesValue } from '@/components/common/library/assignStepper/assignClassesValue';
import { useLastVideoAssignPacing } from '@/hooks/useLastVideoAssignPacing';
import { useLastVideoAssignSettings } from '@/hooks/useLastVideoAssignSettings';
import {
  videoRulesPrefill,
  type VideoAssignRules,
} from '@/components/common/library/assignStepper/VideoRuleStepValues';
import { getVideoActivityBehavior } from '@/utils/videoActivityBehavior';
import { AssignmentArchiveCard } from '@/components/common/library/AssignmentArchiveCard';
import { AssignmentClassNames } from '@/components/common/library/AssignmentClassNames';
import { pickedStudents } from '@/utils/assignedStudents';
import { ViewCountBadge } from '@/components/common/library/ViewCountBadge';
import { useSessionViewCount } from '@/hooks/useSessionViewCount';
import { useAuth } from '@/context/useAuth';
import { useDialog } from '@/context/useDialog';
import { useClaudeReview } from '@/hooks/useClaudeReview';
import { FolderSidebar } from '@/components/common/library/FolderSidebar';
import { FolderPickerPopover } from '@/components/common/library/FolderPickerPopover';
import { buildMoveToFolderAction } from '@/components/common/library/folderMenuAction';
import { LibraryDndContext } from '@/components/common/library/LibraryDndContext';
import { useFolderLibraryView } from '@/components/common/library/useFolderLibraryView';
import { latestAssignedAt } from '@/components/common/library/folderView';
import { useLibrarySelection } from '@/components/common/library/useLibrarySelection';
import { useSortableReorder } from '@/components/common/library/useSortableReorder';
import { BulkActionBar } from '@/components/common/library/BulkActionBar';
import { LibraryPreviewPane } from '@/components/common/library/LibraryPreviewPane';
import { countItemsByFolder } from '@/components/common/library/folderFilters';
import { useFolders } from '@/hooks/useFolders';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import type {
  AssignmentStatusBadge,
  LibraryBadge,
  LibraryMenuAction,
  LibrarySortDir,
  LibraryTab,
} from '@/components/common/library/types';
import { buildDuplicateAction } from '@/components/common/library/libraryDuplicate';
import type {
  AssignmentAudience,
  AssignmentMode,
  ClassRoster,
  Plc,
  StudentTargetRef,
  VideoActivityAssignment,
  VideoActivityAssignmentStatus,
  VideoActivityMetadata,
  VideoActivitySession,
  VideoActivitySessionMode,
  VideoActivitySessionSettings,
} from '@/types';
import {
  makeEmptyPickerValue,
  type AssignClassPickerValue,
} from '@/components/common/AssignClassPicker.helpers';
import { mapLegacyClassIdsToRosterIds } from '@/utils/resolveAssignmentTargets';
import { extractYouTubeId } from '@/utils/youtube';
import { useFolderViewSidebar } from '@/components/common/library/useFolderViewSidebar';
import type { FolderDeleteActions } from '@/components/common/library/FolderSidebar';
import type { VideoActivityLifecycle } from '../videoActivityLifecycle';
import { VideoActivityAssignedTab } from './VideoActivityAssignedTab';

/* ─── Props ───────────────────────────────────────────────────────────────── */

/** What only the assign stepper sends (docs/plans/shipped/ASSIGN_STEPPER.md). */
export interface VideoActivityAssignExtras {
  /** Picked classes with per-class student picks (D5b). */
  classes: AssignClassesValue;
  /** Manual: every class starts closed until the teacher starts it. */
  manualStart: boolean;
  /** Each picked class's own due date by roster id. */
  dueAtByRosterId?: Record<string, number>;
  /** Share results with this PLC (D10). */
  plc: Plc | null;
  /** The assignment's own rules; null keeps the activity's and the board's. */
  rules?: VideoAssignRules | null;
  /** Staff: the link needs district Google sign-in. */
  audience?: AssignmentAudience;
}

/** A self-paced assign to open pre-filled, e.g. a live session's make-up (D18). */
export interface VideoActivityPendingAssign {
  /** Changes per request so the same activity can be re-opened. */
  key: string;
  activityId: string;
  rosterIds: string[];
  /** Empty keeps class-wide targeting. */
  targetStudents: StudentTargetRef[];
  /** Keep the teacher's last pacing rather than the make-up default. */
  keepLastPacing?: boolean;
}

export interface VideoActivityManagerProps {
  /** The tab it opens on; fixture pages use it to start on Assigned. */
  initialTab?: LibraryTab;
  /** The Library page: the library list only, without tabs or the header buttons. */
  libraryOnly?: boolean;
  /** Teacher's Firebase UID — scopes the folders subcollection. */
  userId?: string;
  // Library (activity templates)
  activities: VideoActivityMetadata[];
  loading: boolean;
  error: string | null;
  onNew: () => void;
  onImport: () => void;
  onEdit: (activity: VideoActivityMetadata) => void;
  /** Confirms and deletes one activity (the widget's library delete policy). */
  onDelete: (activity: VideoActivityMetadata) => unknown;
  /** Confirms and deletes the selection; resolves true when a delete was attempted. */
  onBulkDelete?: (activities: VideoActivityMetadata[]) => Promise<boolean>;
  /** The widget's delete path for the folder delete dialog's "delete everything" choice. */
  folderDeleteActions?: FolderDeleteActions;
  /**
   * Phase 5 — duplicate kebab item. Owns the actual `duplicateActivity`
   * call. When omitted, the entry is hidden (view-only / test
   * harnesses).
   */
  onDuplicate?: (activity: VideoActivityMetadata) => void | Promise<void>;
  /**
   * Phase 4 — "Share with PLC". Invoked when the teacher picks the new
   * kebab item on a library card. The Widget owns the PLC picker modal
   * + the actual share write (creating the synced group + the PLC
   * subcoll doc); this prop is the seam. The kebab entry is hidden when
   * omitted (e.g. test harnesses).
   */
  onShareWithPlc?: (activity: VideoActivityMetadata) => void;
  /**
   * Optional busy-state probe. When provided, the Duplicate kebab item
   * disables itself for any activity id whose duplicate is currently
   * in-flight. Prevents rapid double-click → two identical copies.
   */
  isDuplicating?: (activityId: string) => boolean;
  /**
   * Optional per-activity results view. New work prefers the assignment-
   * archive tab; kept for backwards-compatibility while the legacy Widget
   * still wires a per-activity session history modal.
   */
  onResults?: (activity: VideoActivityMetadata) => void;
  /**
   * Slimmed assign callback (VA Task 9 parity with Quiz Task 9).
   * Behavior settings (sessionOptions, attemptLimit) are now on the activity
   * itself and sourced via `getVideoActivityBehavior(meta)` in Widget.tsx at
   * confirm time. This shape only carries targeting + due-date.
   *
   * Args: activity meta, selected roster IDs, optional due-date (epoch ms) or null.
   */
  onAssign: (
    activity: VideoActivityMetadata,
    /** Selected roster IDs (unified picker output). */
    rosterIds: string[],
    /** Optional due date (epoch ms). null = no due date. */
    dueAt: number | null,
    /** M17 B3 — individual targeting/overrides/window (spec §5 B3). */
    targeting: AssignTargetingValue,
    /** 'teacher' opens a live, board-paced session (one class, no schedule). */
    sessionMode: VideoActivitySessionMode,
    /** Set only by the assign stepper. */
    extras?: VideoActivityAssignExtras
  ) => Promise<string>;
  /** The teacher's PLCs, for the stepper's Sharing step. */
  plcs?: readonly Plc[];
  /** This board's player rules; prefill the Video step when nothing was used before (VA_QUIZ_ALIGNMENT V4). */
  boardPlayerSettings?: VideoActivitySessionSettings;
  /** Rosters to populate the picker. */
  rosters: ClassRoster[];
  /** Per-period access choices in the assign modal; undefined while the flag is off. */
  periodAccess?: AssignPeriodAccessContext;
  /**
   * Per-activity memory of the last roster selection. Pre-selects the picker
   * on re-launch.
   */
  lastRosterIdsByActivityId?: Record<string, string[]>;
  /**
   * @deprecated Read-only fallback for pre-unification widget configs.
   * Holds ClassLink class `sourcedId`s; mapped to rosterIds via
   * `mapLegacyClassIdsToRosterIds` when `lastRosterIdsByActivityId` is absent.
   */
  lastClassIdsByActivityId?: Record<string, string[]>;
  /** @deprecated See `lastClassIdsByActivityId`. */
  lastClassIdByActivityId?: Record<string, string>;
  /**
   * Optional persistence hook for manual drag-reorder of the library. Drag
   * reordering is only enabled when this callback is provided; otherwise the
   * library order remains fixed for the current session.
   */
  onReorderActivities?: (orderedIds: string[]) => Promise<void> | void;

  // Assignments (persisted archive)
  assignments: VideoActivityAssignment[];
  assignmentsLoading: boolean;
  onArchiveCopyUrl?: (assignment: VideoActivityAssignment) => void;
  onArchivePauseResume?: (assignment: VideoActivityAssignment) => Promise<void>;
  onArchiveDeactivate?: (assignment: VideoActivityAssignment) => Promise<void>;
  /**
   * Re-open a previously deactivated view-only share. Required for the
   * archive-tab "Reactivate" action to render; omit if the parent doesn't
   * implement reactivation.
   */
  onArchiveReactivate?: (assignment: VideoActivityAssignment) => Promise<void>;
  onArchiveDelete?: (assignment: VideoActivityAssignment) => Promise<void>;
  /** Assigned tab bulk delete, already confirmed; resolves to how many failed. */
  onArchiveDeleteMany?: (
    assignments: VideoActivityAssignment[]
  ) => Promise<number>;
  /** Opens the publish dialog once for several closed assignments. */
  onArchivePublishMany?: (assignments: VideoActivityAssignment[]) => void;
  onArchiveResults?: (assignment: VideoActivityAssignment) => void;
  /**
   * PR3 PLC sharing — invoked when the teacher picks "Share with PLC" on an
   * assignment's kebab menu. Implementation lives in `Widget.tsx` and calls
   * `useVideoActivityAssignments.shareAssignment` after hydrating the
   * activity from Drive. The handler is responsible for copying the
   * resulting share URL to the clipboard and surfacing toasts.
   */
  onArchiveShare?: (assignment: VideoActivityAssignment) => Promise<void>;
  /**
   * Open the "Assign to Google Classroom" flow for a submission assignment. Only
   * provided (and the kebab action only rendered) when CLASSROOM_ASSIGN_ENABLED
   * is on, so the gating lives entirely in the host widget. View-only shares are
   * excluded (no grade passback).
   */
  onArchiveAssignToClassroom?: (assignment: VideoActivityAssignment) => void;
  /**
   * Open the live teacher monitor for an active assignment. Surfaced as the
   * In Progress tab's primary CTA when wired; mirrors the Quiz manager.
   */
  onArchiveMonitor?: (
    assignment: VideoActivityAssignment
  ) => void | Promise<void>;
  /**
   * PR3c — open the publish-scores modal for this assignment. Set ⇒ the
   * archive kebab gains a "Publish scores" / "Update published scores"
   * entry that calls back through to `Widget.tsx`'s
   * `useVideoActivityAssignments.publishAssignmentScores` hook.
   */
  onArchivePublishScores?: (assignment: VideoActivityAssignment) => void;
  /**
   * Revoke published score visibility in one click (skips the picker
   * modal). Only surfaced when `assignment.scoreVisibility` is published.
   */
  onArchiveUnpublishScores?: (
    assignment: VideoActivityAssignment
  ) => void | Promise<void>;
  /** Opens the Edit classes dialog for an in-progress assignment. */
  onArchiveEditClasses?: (assignment: VideoActivityAssignment) => void;
  /** Adds classes to an open assignment, from Assign's "Add to the X assignment". */
  onAddClassesToAssignment?: (
    assignmentId: string,
    rosterIds: string[]
  ) => Promise<boolean>;
  /** Opens Settings (When and the rule steps) for a self-paced assignment. */
  onArchiveEditSettings?: (assignment: VideoActivityAssignment) => void;

  // Legacy per-activity session view (one-off session history). Kept for
  // backwards compatibility with existing Widget.tsx wiring; new work should
  // prefer the assignment archive instead.
  onSessionResults?: (session: VideoActivitySession) => void;

  /** Org-wide assignment mode. Drives Assign-vs-Share button labels and the
   *  In-Progress-vs-Shared tab label. Defaults to `'submissions'`. */
  assignmentMode?: AssignmentMode;
  /** Surfaces a failed folder move (drag or bulk) as a toast. */
  onError?: (message: string) => void;
  /** Opens the self-paced Assign dialog pre-filled once its activity is in the library. */
  pendingAssign?: VideoActivityPendingAssign | null;
  /** Called when the pre-filled dialog closes, assigned or not. */
  onPendingAssignDone?: () => void;
  /** Whole-assignment writes the Assigned tab's class actions drive (ASSIGNED_TAB.md D21). */
  classLifecycle?: VideoActivityLifecycle;
}

/* ─── Library hook option constants (module-level for referential stability) ─

 * Passing these as inline literals inside the component causes `useLibraryView`
 * to re-derive `visibleItems` on every render, which in turn triggers a
 * re-render loop through `useSortableReorder`. Keeping them at module scope
 * makes the references stable. */

const LIBRARY_SEARCH_FIELDS = (a: VideoActivityMetadata): string[] => [
  a.title,
  a.youtubeUrl,
];

const LIBRARY_SORT_COMPARATORS = {
  manual: (a: VideoActivityMetadata, b: VideoActivityMetadata) =>
    (a.order ?? 0) - (b.order ?? 0),
  updated: (
    a: VideoActivityMetadata,
    b: VideoActivityMetadata,
    dir: 'asc' | 'desc'
  ) => {
    const av = a.updatedAt || a.createdAt;
    const bv = b.updatedAt || b.createdAt;
    return dir === 'asc' ? av - bv : bv - av;
  },
  created: (
    a: VideoActivityMetadata,
    b: VideoActivityMetadata,
    dir: 'asc' | 'desc'
  ) => (dir === 'asc' ? a.createdAt - b.createdAt : b.createdAt - a.createdAt),
  title: (
    a: VideoActivityMetadata,
    b: VideoActivityMetadata,
    dir: 'asc' | 'desc'
  ) => {
    const cmp = a.title.localeCompare(b.title);
    return dir === 'asc' ? cmp : -cmp;
  },
  questionCount: (
    a: VideoActivityMetadata,
    b: VideoActivityMetadata,
    dir: 'asc' | 'desc'
  ) => {
    const cmp = a.questionCount - b.questionCount;
    return dir === 'asc' ? cmp : -cmp;
  },
};

const LIBRARY_INITIAL_SORT = { key: 'updated', dir: 'desc' as LibrarySortDir };

const ACTIVITY_GET_ID = (a: VideoActivityMetadata): string => a.id;
const NO_PLCS: readonly Plc[] = [];
const ACTIVITY_NOUN = ['activity', 'activities'] as const;

/* ─── Assignment status → badge mapping ───────────────────────────────────── */

function statusToBadge(
  status: VideoActivityAssignmentStatus,
  isViewOnly = false
): AssignmentStatusBadge {
  switch (status) {
    case 'active':
      return {
        label: isViewOnly ? 'Shared' : 'Live',
        tone: 'success',
        dot: true,
      };
    case 'paused':
      // View-only shares don't expose pause/resume — keeping the active
      // badge label consistent ("Shared") prevents a "Paused" chip from
      // implying the link is dead.
      return isViewOnly
        ? { label: 'Shared', tone: 'success', dot: true }
        : { label: 'Paused', tone: 'warn', dot: true };
    case 'inactive':
    default:
      return {
        // Single-word "Closed" reads cleaner and is consistent across
        // widgets; cf. MiniAppManager.statusBadge / QuizManager.resolveStatus.
        label: isViewOnly ? 'Closed' : 'Ended',
        tone: 'neutral',
      };
  }
}

/* ─── Archive row wrapper (per-row hooks for view-count fetch) ────────────── */

interface VideoActivityArchiveRowProps {
  assignment: VideoActivityAssignment;
  mode: 'active' | 'archive';
  secondaryActions: LibraryMenuAction[];
  onArchiveCopyUrl?: (assignment: VideoActivityAssignment) => void;
  onArchiveMonitor?: (
    assignment: VideoActivityAssignment
  ) => void | Promise<void>;
  onArchiveResults?: (assignment: VideoActivityAssignment) => void;
  rosters: readonly ClassRoster[];
  tourIndex?: number;
}

/**
 * Per-row hook host for view-count fetch. Owns the primary-action selection
 * and the meta-line layout for both Active and Archive tabs across
 * submissions and view-only modes.
 */
const VideoActivityArchiveRow: React.FC<VideoActivityArchiveRowProps> = ({
  assignment,
  mode,
  secondaryActions,
  onArchiveCopyUrl,
  onArchiveMonitor,
  onArchiveResults,
  rosters,
  tourIndex,
}) => {
  const assignmentIsViewOnly = assignment.mode === 'view-only';
  const status = statusToBadge(assignment.status, assignmentIsViewOnly);

  // Primary action priority:
  //   - View-only + active: Copy link (the link is the entire UX).
  //   - View-only + archive: omit — link is dead, Reactivate lives in kebab.
  //   - Submissions + active+live: Monitor when wired.
  //   - Submissions + active+paused or no monitor wired: Copy link.
  //   - Submissions + archive: Results.
  const isLiveActive = mode === 'active' && assignment.status === 'active';
  const { canAccessFeature } = useAuth();
  // No-sign-in join links are gated; view-only shares are not joins.
  const canCopyLink =
    assignmentIsViewOnly || canAccessFeature('anonymous-join');
  const primaryAction: { label: string; icon: typeof Copy } | null =
    assignmentIsViewOnly
      ? mode === 'active'
        ? { label: 'Copy link', icon: Copy }
        : null
      : mode === 'active'
        ? isLiveActive && onArchiveMonitor
          ? { label: 'Monitor', icon: Monitor }
          : canCopyLink
            ? { label: 'Copy link', icon: Copy }
            : null
        : { label: 'Results', icon: BarChart3 };

  // Admin-only by default — view-count display fires one Firestore
  // aggregation per visible card per dashboard tab-focus, gated behind the
  // `share-link-tracking` global permission.
  const trackingEnabled = canAccessFeature('share-link-tracking');
  const { count } = useSessionViewCount(
    'video_activity_sessions',
    assignment.id,
    assignmentIsViewOnly && trackingEnabled
  );

  return (
    <AssignmentArchiveCard<VideoActivityAssignment>
      assignment={assignment}
      mode={mode}
      status={status}
      title={assignment.className ?? assignment.activityTitle}
      subtitle={assignment.className ? assignment.activityTitle : undefined}
      meta={
        <>
          <span>{new Date(assignment.updatedAt).toLocaleDateString()}</span>
          {assignmentIsViewOnly && trackingEnabled && (
            <ViewCountBadge count={count} />
          )}
          {!!assignment.targetSkippedCount &&
            assignment.targetSkippedCount > 0 && (
              <span
                className="font-semibold text-amber-600"
                title="These students could not be individually targeted — see PLC/roster changes since assignment"
              >
                {assignment.targetSkippedCount} skipped
              </span>
            )}
          <AssignmentClassNames
            names={
              assignment.periodNames ??
              (assignment.periodName ? [assignment.periodName] : [])
            }
            picked={pickedStudents(assignment, rosters)}
          />
        </>
      }
      primaryAction={
        primaryAction
          ? {
              label: primaryAction.label,
              icon: primaryAction.icon,
              onClick: () => {
                if (assignmentIsViewOnly) {
                  if (onArchiveCopyUrl) onArchiveCopyUrl(assignment);
                } else if (mode === 'active') {
                  if (isLiveActive && onArchiveMonitor) {
                    void onArchiveMonitor(assignment);
                  } else if (onArchiveCopyUrl) {
                    onArchiveCopyUrl(assignment);
                  }
                } else if (onArchiveResults) {
                  onArchiveResults(assignment);
                }
              },
            }
          : undefined
      }
      secondaryActions={secondaryActions}
      tourIndex={tourIndex}
      tourWidgetType="video-activity"
    />
  );
};

/* ─── Main component ──────────────────────────────────────────────────────── */

export const VideoActivityManager: React.FC<VideoActivityManagerProps> = ({
  initialTab = 'library',
  libraryOnly = false,
  userId,
  activities,
  loading,
  error,
  onNew,
  onImport,
  onEdit,
  onDelete,
  onBulkDelete,
  folderDeleteActions,
  onDuplicate,
  onShareWithPlc,
  isDuplicating,
  onResults,
  onAssign,
  onReorderActivities,
  assignments,
  assignmentsLoading,
  onArchiveCopyUrl,
  onArchivePauseResume,
  onArchiveDeactivate,
  onArchiveReactivate,
  onArchiveDelete,
  onArchiveDeleteMany,
  onArchivePublishMany,
  onArchiveResults,
  onArchiveShare,
  onArchiveAssignToClassroom,
  onArchiveMonitor,
  onArchivePublishScores,
  onArchiveUnpublishScores,
  onArchiveEditClasses,
  onAddClassesToAssignment,
  onArchiveEditSettings,
  rosters,
  periodAccess,
  plcs = NO_PLCS,
  boardPlayerSettings,
  lastRosterIdsByActivityId,
  lastClassIdsByActivityId,
  lastClassIdByActivityId,
  assignmentMode = 'submissions',
  onError,
  pendingAssign,
  onPendingAssignDone,
  classLifecycle,
}) => {
  const { showConfirm } = useDialog();
  const { canAccessFeature } = useAuth();
  const canOfferAnonymousJoin = canAccessFeature('anonymous-join');
  const openInputs = (activityId: string) =>
    openInputsFor(
      assignments,
      rosters,
      (a) => a.activityId === activityId,
      (a) => a.status !== 'inactive',
      {
        canAddClasses: (a) => a.sessionMode !== 'teacher',
        kindOf: (a) => (a.sessionMode === 'teacher' ? 'teacher' : 'student'),
      }
    );
  // Live sessions play on a board; the Library page assigns self-paced only.
  const canAssignLive = !libraryOnly && canAccessFeature('video-activity-live');
  const lastPacing = useLastVideoAssignPacing(userId, canAssignLive);
  const lastRules = useLastVideoAssignSettings(userId, true);
  const claudeReview = useClaudeReview('video_activities');
  const isViewOnly = assignmentMode === 'view-only';
  const primaryActionLabel = isViewOnly ? 'Share' : 'Assign';
  const [tabState, setTab] = useState<LibraryTab>(initialTab);
  // ASSIGNED_TAB.md D12/D19: Library and Assigned, behind the preview flag.
  // ADR 0018: the assignment page design wins over the Assigned tab design when both are on (F2).
  const pageOn = !!classLifecycle && canAccessFeature('assignment-page');
  const assignedOn =
    pageOn || (!!classLifecycle && canAccessFeature('assigned-tab'));
  const tab: LibraryTab =
    assignedOn && tabState === 'archive' ? 'active' : tabState;
  const [lastAssignedId, setLastAssignedId] = useState<string | null>(null);

  // Assign modal state (submissions mode)
  const [assignTarget, setAssignTarget] =
    useState<VideoActivityMetadata | null>(null);

  // View-only Share modal state — bypasses the assign stepper entirely
  // because class targeting has no functional effect on view-only sessions
  // (rules don't gate views by class; sessions are filtered out of
  // /my-assignments anyway).
  const [viewOnlyShareTarget, setViewOnlyShareTarget] =
    useState<VideoActivityMetadata | null>(null);
  const [viewOnlyShareLink, setViewOnlyShareLink] = useState<string | null>(
    null
  );
  const [viewOnlyShareError, setViewOnlyShareError] = useState<string | null>(
    null
  );
  const [isCreatingViewOnlyShare, setIsCreatingViewOnlyShare] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);
  // Unified roster picker state. Seeded from the per-activity roster memory
  // on open so repeated assignments don't require re-picking.
  const [pickerValue, setPickerValue] = useState<AssignClassPickerValue>(() =>
    makeEmptyPickerValue()
  );

  // Adjust state during render when the assign target changes — avoids the
  // set-state-in-effect anti-pattern while keeping form fields reset per open.
  const [prevAssignTargetId, setPrevAssignTargetId] = useState<string | null>(
    null
  );
  // A pending pre-filled assign opens once its activity is in the library.
  const [openedPendingKey, setOpenedPendingKey] = useState<string | null>(null);
  const pendingMeta = pendingAssign
    ? activities.find((a) => a.id === pendingAssign.activityId)
    : undefined;
  if (pendingAssign && pendingMeta && pendingAssign.key !== openedPendingKey) {
    setOpenedPendingKey(pendingAssign.key);
    setAssignTarget(pendingMeta);
    setPrevAssignTargetId(null);
  }
  const activePending =
    pendingAssign &&
    pendingAssign.key === openedPendingKey &&
    pendingAssign.activityId === assignTarget?.id
      ? pendingAssign
      : null;
  const closeAssign = () => {
    setAssignTarget(null);
    if (pendingAssign) onPendingAssignDone?.();
  };

  if (assignTarget && assignTarget.id !== prevAssignTargetId) {
    setPrevAssignTargetId(assignTarget.id);
    setAssignError(null);
    // Prefer unified roster memory; fall back to legacy ClassLink-sourcedId
    // maps so teachers upgrading from pre-unification configs don't lose
    // their per-activity preselection on first launch.
    let rememberedRosters = lastRosterIdsByActivityId?.[assignTarget.id] ?? [];
    if (rememberedRosters.length === 0) {
      const legacyMulti = lastClassIdsByActivityId?.[assignTarget.id];
      const legacySingle = lastClassIdByActivityId?.[assignTarget.id];
      const legacyClassIds =
        legacyMulti ?? (legacySingle ? [legacySingle] : undefined);
      rememberedRosters = mapLegacyClassIdsToRosterIds(legacyClassIds, rosters);
    }
    setPickerValue({
      rosterIds: activePending
        ? activePending.rosterIds
        : withoutLiveClasses(
            rememberedRosters,
            openInputs(assignTarget.id),
            'student'
          ),
    });
  } else if (!assignTarget && prevAssignTargetId !== null) {
    setPrevAssignTargetId(null);
  }

  // NOTE: The legacy `classLinkService.getRosters()` fetch was removed when
  // the picker moved to roster-only targeting. Imported ClassLink rosters
  // carry their own metadata (classlinkClassId) so the student SSO gate
  // still works; live ClassLink data is now reached only via the Import
  // dialog.

  /* ─── Folder navigation (Wave 3-B-3) ──────────────────────────────────── */
  const folderState = useFolders(userId, 'video_activity');
  const [folderPickerTarget, setFolderPickerTarget] =
    useState<VideoActivityMetadata | null>(null);

  /* ─── Bulk selection (Step 8) ─────────────────────────────────────────── */
  const selection = useLibrarySelection();
  const [selectionMode, setSelectionMode] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  // Phase 5 follow-up — preview pane state. Stores id only so the pane
  // always reflects the latest snapshot in `activities` (subagent
  // review flag on PR #1588).
  const [previewActivityId, setPreviewActivityId] = useState<string | null>(
    null
  );
  const previewActivity =
    previewActivityId != null
      ? (activities.find((a) => a.id === previewActivityId) ?? null)
      : null;
  const [prevManagerTab, setPrevManagerTab] = useState(tab);
  if (prevManagerTab !== tab) {
    setPrevManagerTab(tab);
    if (tab !== 'library' && selectionMode) {
      setSelectionMode(false);
      selection.clear();
    }
  }

  const folderItemCounts = useMemo(
    () => countItemsByFolder(activities),
    [activities]
  );
  const folderView = useFolderViewSidebar({
    setFolderColor: folderState.setFolderColor,
    reorderSiblings: folderState.reorderSiblings,
    noun: { one: 'video activity', many: 'video activities' },
    items: activities,
    ...folderDeleteActions,
  });

  const lastAssignedAt = useMemo(
    () => latestAssignedAt(assignments, (a) => a.activityId),
    [assignments]
  );
  const activityRecentAt = useCallback(
    (a: VideoActivityMetadata) =>
      Math.max(a.updatedAt ?? a.createdAt ?? 0, lastAssignedAt.get(a.id) ?? 0),
    [lastAssignedAt]
  );

  /* ─── Library (activities) view state ─────────────────────────────────── */

  const libraryView = useFolderLibraryView<VideoActivityMetadata>({
    items: activities,
    folderView: {
      library: 'video_activity',
      userId: userId,
      folders: folderState.folders,
      foldersLoading: folderState.loading,
      reorderSiblings: folderState.reorderSiblings,
      getId: ACTIVITY_GET_ID,
      getRecentAt: activityRecentAt,
      itemNoun: ACTIVITY_NOUN,
    },
    initialSort: LIBRARY_INITIAL_SORT,
    // Phase 2 redesign: the library is list-only (monitor row idiom).
    initialViewMode: 'list',
    searchFields: LIBRARY_SEARCH_FIELDS,
    sortComparators: LIBRARY_SORT_COMPARATORS,
  });

  const onReorderCommit = useCallback(
    async (orderedIds: string[]) => {
      if (onReorderActivities) {
        await Promise.resolve(onReorderActivities(orderedIds));
      }
    },
    [onReorderActivities]
  );

  const reorder = useSortableReorder<VideoActivityMetadata>({
    items: libraryView.visibleItems,
    getId: ACTIVITY_GET_ID,
    onCommit: onReorderCommit,
  });

  /* ─── Drop-to-folder handler ──────────────────────────────────────────── */
  const { moveItem } = folderState;
  const handleDropOnFolder = useCallback(
    async (itemId: string, folderId: string | null): Promise<void> => {
      if (!userId) return;
      try {
        await moveItem(itemId, folderId);
      } catch {
        onError?.('That activity could not be moved.');
      }
    },
    [userId, moveItem, onError]
  );

  /* ─── Bulk handlers (Step 8) ──────────────────────────────────────────── */
  const handleBulkMove = useCallback(
    async (folderId: string | null): Promise<void> => {
      if (!userId || selection.count === 0) return;
      const ids = Array.from(selection.selectedIds);
      setBulkBusy(true);
      try {
        const results = await Promise.allSettled(
          ids.map((id) => moveItem(id, folderId))
        );
        const failed = results.filter((r) => r.status === 'rejected').length;
        if (failed > 0) {
          onError?.(
            `${failed} activit${failed === 1 ? 'y' : 'ies'} failed to move.`
          );
        }
        selection.clear();
        setSelectionMode(false);
      } finally {
        setBulkBusy(false);
      }
    },
    [userId, selection, moveItem, onError]
  );

  const handleBulkDelete = useCallback(async (): Promise<void> => {
    if (selection.count === 0) return;
    const targets = activities.filter((a) => selection.selectedIds.has(a.id));
    setBulkBusy(true);
    try {
      if (await onBulkDelete?.(targets)) {
        selection.clear();
        setSelectionMode(false);
      }
    } finally {
      setBulkBusy(false);
    }
  }, [selection, activities, onBulkDelete]);

  const handleReorderDrop = useCallback(
    async (nextOrderedIds: string[]): Promise<void> => {
      if (!onReorderActivities) return;
      if (!libraryView.prepareReorder()) return;
      await reorder.handleReorder(nextOrderedIds);
    },
    [libraryView, onReorderActivities, reorder]
  );

  /* ─── Assignment splits ───────────────────────────────────────────────── */

  const activeAssignments = useMemo(
    () => assignments.filter((a) => a.status !== 'inactive'),
    [assignments]
  );
  const inactiveAssignments = useMemo(
    () => assignments.filter((a) => a.status === 'inactive'),
    [assignments]
  );

  /* ─── Tab counts ──────────────────────────────────────────────────────── */

  const tabCounts = {
    library: activities.length,
    // The Assigned tab's Active section depends on grading, so it shows no count.
    active: assignedOn ? undefined : activeAssignments.length,
    archive: assignedOn ? undefined : inactiveAssignments.length,
  };

  /* ─── Handlers ────────────────────────────────────────────────────────── */

  const handleStepperSubmit = async (
    result: VideoAssignStepperResult
  ): Promise<void> => {
    if (!assignTarget) return;
    setAssignError(null);
    const live = result.pacing === 'teacher';
    try {
      const assignedId = await onAssign(
        assignTarget,
        result.classes.classIds,
        live ? null : (result.targeting.dueAt ?? null),
        result.targeting,
        result.pacing,
        {
          classes: result.classes,
          manualStart: result.manualStart,
          ...(result.dueAtByRosterId
            ? { dueAtByRosterId: result.dueAtByRosterId }
            : {}),
          plc: result.plc,
          rules: result.rules,
          audience: result.audience,
        }
      );
      if (canAssignLive) lastPacing.save(result.pacing);
      if (result.rules) lastRules.save(result.rules);
      // D17: a self-paced assign lands on Assigned with the new row on top.
      if (assignedOn && !live) {
        setLastAssignedId(assignedId);
        setTab('active');
      }
      closeAssign();
    } catch (err) {
      setAssignError(
        err instanceof Error ? err.message : 'Failed to create assignment'
      );
    }
  };

  // View-only share confirm: mints the session via the same `onAssign`
  // callback the parent already wires for submissions, with default settings
  // and an auto-generated share name. The session/assignment docs carry
  // the org-wide view-only mode (the parent reads `assignmentMode` via
  // useAuth), so the rules block submissions and the URL serves as a
  // read-only share link.
  const handleConfirmViewOnlyShare = async (): Promise<void> => {
    if (!viewOnlyShareTarget) return;
    setIsCreatingViewOnlyShare(true);
    setViewOnlyShareError(null);
    try {
      // View-only shares: no class targeting (rosterIds=[]) and no due date.
      // The session/assignment carry the org-wide view-only mode so rules
      // block submissions; class targeting has no functional effect here.
      const sessionId = await onAssign(
        viewOnlyShareTarget,
        [],
        null,
        EMPTY_ASSIGN_TARGETING_VALUE,
        'student'
      );
      setViewOnlyShareLink(
        `${window.location.origin}/activity/${encodeURIComponent(sessionId)}`
      );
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

  /* ─── Loading state ───────────────────────────────────────────────────── */

  if (loading) {
    return (
      <div
        className="flex items-center justify-center h-full text-brand-blue-primary"
        style={{ gap: 'min(8px, 2cqmin)' }}
      >
        <Loader2
          className="animate-spin"
          style={{ width: 'min(20px, 5cqmin)', height: 'min(20px, 5cqmin)' }}
        />
        <span
          className="font-medium"
          style={{
            fontSize: 'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          Loading activities…
        </span>
      </div>
    );
  }

  /* ─── Library tab content ─────────────────────────────────────────────── */

  const activityBadges = (a: VideoActivityMetadata): LibraryBadge[] => {
    const review = claudeReview.badge(a, () => onEdit(a));
    return [
      ...(review ? [review] : []),
      { label: `${a.questionCount} Qs`, tone: 'info' },
    ];
  };

  const libraryEmptyState = (
    <ScaledEmptyState
      icon={PlayCircle}
      title="No Activities"
      subtitle="Create your first interactive video activity to get started."
      action={
        <button
          {...tourAttr('video-activity.empty-create')}
          type="button"
          onClick={onNew}
          className="inline-flex items-center justify-center rounded-xl bg-brand-blue-primary text-white font-bold shadow-xs hover:bg-brand-blue-dark transition-colors"
          style={{
            padding: 'min(8px, 2cqmin) min(16px, 4cqmin)',
            fontSize: 'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          Create Activity
        </button>
      }
    />
  );

  const useExternalDnd = Boolean(userId);
  const cardDragEnabled =
    useExternalDnd || (Boolean(onReorderActivities) && !selectionMode);

  const renderLibraryTab = (): React.ReactElement => (
    <div className="flex" style={{ gap: 'min(12px, 3cqmin)' }}>
      <div className="flex-1 min-w-0 flex flex-col">
        {error && (
          <div
            className="flex items-center rounded-xl border border-brand-red-primary/30 bg-brand-red-lighter/40 font-medium text-brand-red-dark"
            style={{
              marginBottom: 'min(12px, 3cqmin)',
              gap: 'min(8px, 2cqmin)',
              padding: 'min(8px, 2cqmin) min(12px, 3cqmin)',
              fontSize:
                'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            <AlertCircle
              className="shrink-0"
              style={{
                width: 'min(16px, 4cqmin)',
                height: 'min(16px, 4cqmin)',
              }}
              aria-hidden="true"
            />
            {error}
          </div>
        )}

        {selectionMode && selection.count > 0 && (
          <div style={{ marginBottom: 'min(12px, 3cqmin)' }}>
            <BulkActionBar
              count={selection.count}
              onClear={() => selection.clear()}
              folders={folderState.folders}
              onMove={handleBulkMove}
              onDelete={handleBulkDelete}
              busy={bulkBusy}
            />
          </div>
        )}

        <LibraryGrid<VideoActivityMetadata>
          items={reorder.orderedItems}
          getId={(a) => a.id}
          onReorder={handleReorderDrop}
          dragDisabled={!cardDragEnabled}
          reorderLocked={useExternalDnd ? false : libraryView.reorderLocked}
          reorderLockedReason={
            useExternalDnd ? undefined : libraryView.reorderLockedReason
          }
          layout={libraryView.state.viewMode}
          emptyState={libraryEmptyState}
          useExternalDndContext={useExternalDnd}
          renderCard={(activity, index) => {
            const secondaryActions: LibraryMenuAction[] = [
              {
                id: 'edit',
                label: 'Edit',
                icon: Edit2,
                onClick: () => onEdit(activity),
              },
              ...(onResults
                ? [
                    {
                      id: 'results',
                      label: 'Results',
                      icon: BarChart3,
                      onClick: () => onResults(activity),
                    } satisfies LibraryMenuAction,
                  ]
                : []),
              // Phase 5 — Duplicate. Stacked below Edit (and Results when
              // wired) so the destructive Delete remains the last entry.
              ...(onDuplicate
                ? [
                    buildDuplicateAction(
                      activity,
                      () => void onDuplicate(activity),
                      {
                        disabled: isDuplicating?.(activity.id),
                        disabledReason: 'Duplicating…',
                      }
                    ),
                  ]
                : []),
              buildMoveToFolderAction({
                onOpenPicker: () => setFolderPickerTarget(activity),
                disabled: !userId,
              }),
              ...(onShareWithPlc
                ? [
                    {
                      id: 'share-with-plc',
                      label: 'Share with PLC',
                      icon: Users2,
                      onClick: () => onShareWithPlc(activity),
                    } satisfies LibraryMenuAction,
                  ]
                : []),
              {
                id: 'delete',
                label: 'Delete',
                icon: Trash2,
                destructive: true,
                onClick: () => void onDelete(activity),
              },
            ];
            return (
              <LibraryItemCard<VideoActivityMetadata>
                key={activity.id}
                id={activity.id}
                title={activity.title}
                subtitle={
                  <span className="truncate">
                    Updated{' '}
                    {new Date(
                      activity.updatedAt || activity.createdAt
                    ).toLocaleDateString()}
                  </span>
                }
                badges={activityBadges(activity)}
                primaryAction={{
                  label: primaryActionLabel,
                  icon: Link2,
                  onClick: () => {
                    if (isViewOnly) {
                      // View-only: skip the AssignModal/picker flow entirely.
                      setViewOnlyShareTarget(activity);
                      setViewOnlyShareLink(null);
                      setViewOnlyShareError(null);
                    } else {
                      claudeReview.whenReviewed(activity, () =>
                        setAssignTarget(activity)
                      );
                    }
                  },
                }}
                secondaryActions={secondaryActions}
                // Phase 5 follow-up — single-click opens preview pane,
                // double-click opens editor. See QuizManager for rationale.
                onClick={() => setPreviewActivityId(activity.id)}
                onDoubleClick={() => onEdit(activity)}
                viewMode={libraryView.state.viewMode}
                meta={activity}
                selectionMode={selectionMode}
                selected={selection.isSelected(activity.id)}
                onSelectionToggle={() => selection.toggle(activity.id)}
                tourIndex={index}
                tourWidgetType="video-activity"
              />
            );
          }}
        />
      </div>
      {previewActivity && (
        <LibraryPreviewPane
          isOpen={true}
          onClose={() => setPreviewActivityId(null)}
          closeAnchor={tourAttr('video-activity.preview-close')}
          title={previewActivity.title}
          subtitle={
            <>
              {previewActivity.questionCount}{' '}
              {previewActivity.questionCount === 1 ? 'question' : 'questions'}
              {previewActivity.updatedAt
                ? ` · Updated ${new Date(previewActivity.updatedAt).toLocaleDateString()}`
                : ''}
            </>
          }
          primaryAction={{
            label: 'Open editor',
            icon: Edit2,
            anchor: tourAttr('video-activity.preview-open-editor'),
            onClick: () => {
              const a = previewActivity;
              setPreviewActivityId(null);
              onEdit(a);
            },
          }}
        >
          <VideoActivityPreviewPaneContent activity={previewActivity} />
        </LibraryPreviewPane>
      )}
    </div>
  );

  /* ─── In Progress / Archive tab content ──────────────────────────────── */

  const renderAssignmentList = (
    list: VideoActivityAssignment[],
    mode: 'active' | 'archive'
  ): React.ReactElement => {
    if (assignmentsLoading) {
      return (
        <div
          className="flex items-center justify-center text-brand-blue-primary"
          style={{ padding: 'min(40px, 10cqmin) 0', gap: 'min(8px, 2cqmin)' }}
        >
          <Loader2
            className="animate-spin"
            style={{ width: 'min(20px, 5cqmin)', height: 'min(20px, 5cqmin)' }}
          />
          <span
            className="font-medium"
            style={{
              fontSize:
                'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            Loading assignments…
          </span>
        </div>
      );
    }

    if (list.length === 0) {
      return (
        <ScaledEmptyState
          icon={mode === 'active' ? Activity : PlayCircle}
          title={
            mode === 'active'
              ? 'No active assignments yet'
              : 'No archived assignments'
          }
          subtitle={
            mode === 'active'
              ? 'Assign an activity from the Library tab to see it here.'
              : 'Ended assignments will show up here for review.'
          }
        />
      );
    }

    return (
      <div className="flex flex-col">
        {list.map((assignment, index) => (
          <VideoActivityArchiveRow
            key={assignment.id}
            assignment={assignment}
            mode={mode}
            secondaryActions={buildAssignmentSecondaryActions(assignment, mode)}
            onArchiveCopyUrl={onArchiveCopyUrl}
            onArchiveMonitor={onArchiveMonitor}
            onArchiveResults={onArchiveResults}
            rosters={rosters}
            tourIndex={index}
          />
        ))}
      </div>
    );
  };

  /**
   * Build the per-assignment overflow-menu action list. Extracted from the
   * render loop so the pause/resume/deactivate/results/delete wiring lives
   * in one place and the list-render stays declarative.
   */
  function buildAssignmentSecondaryActions(
    assignment: VideoActivityAssignment,
    mode: 'active' | 'archive'
  ): LibraryMenuAction[] {
    const actions: LibraryMenuAction[] = [];
    const isPaused = assignment.status === 'paused';
    const assignmentIsViewOnly = assignment.mode === 'view-only';

    if (mode === 'active') {
      // Submissions cards keep "Copy link" in the kebab as a stable
      // secondary surface (the primary may be Monitor/Start/Results
      // depending on state). View-only Shared cards already pin "Copy
      // link" as the primary action — duplicating it in the kebab is just
      // visual noise.
      if (onArchiveCopyUrl && !assignmentIsViewOnly && canOfferAnonymousJoin) {
        actions.push({
          id: 'copy-url',
          label: 'Copy link',
          icon: Copy,
          onClick: () => onArchiveCopyUrl(assignment),
        });
      }
      // Pause/Resume is meaningful only for submission assignments — view-only
      // shares are either live or ended, with no "paused while collecting" state.
      // Live runs are board-paced: pausing would end the session for the class.
      if (
        onArchivePauseResume &&
        !assignmentIsViewOnly &&
        assignment.sessionMode !== 'teacher'
      ) {
        actions.push({
          id: 'pause-resume',
          label: isPaused ? 'Resume' : 'Pause',
          icon: isPaused ? PlayCircle : Ban,
          onClick: () => {
            void onArchivePauseResume(assignment);
          },
        });
      }
      if (
        onArchiveEditClasses &&
        !assignmentIsViewOnly &&
        assignment.sessionMode !== 'teacher' &&
        canEditAssignmentClasses(assignment)
      ) {
        actions.push({
          id: 'edit-classes',
          label: EDIT_CLASSES_LABEL,
          icon: Users2,
          onClick: () => onArchiveEditClasses(assignment),
          anchor: tourTypeAttr(
            'library-shell.archive-edit-classes',
            'video-activity'
          ),
        });
      }
      if (onArchiveDeactivate) {
        actions.push({
          id: 'deactivate',
          label: assignmentIsViewOnly ? 'End share' : 'End assignment',
          icon: Ban,
          onClick: () => {
            void onArchiveDeactivate(assignment);
          },
        });
      }
      // PR3 cross-teacher sharing — works for any submission assignment
      // (PLC linkage is optional in PR3a; the share doc carries the
      // teacher's settings either way and peers can import it). Label
      // says "peers" rather than "PLC" because the button isn't gated
      // on `assignment.plc` — it's a generic peer-handoff affordance.
      if (onArchiveShare && !assignmentIsViewOnly) {
        actions.push({
          id: 'share-with-peers',
          label: 'Share with peers',
          icon: Share2,
          onClick: () => {
            void onArchiveShare(assignment);
          },
        });
      }
      // "Assign to Google Classroom" — only when the host provides the handler
      // (CLASSROOM_ASSIGN_ENABLED) and the assignment collects submissions.
      if (onArchiveAssignToClassroom && !assignmentIsViewOnly) {
        actions.push({
          id: 'assign-to-classroom',
          label: 'Assign to Google Classroom',
          icon: GraduationCap,
          onClick: () => onArchiveAssignToClassroom(assignment),
        });
      }
    }

    // Reactivate is view-only-only, archive-only — flips status back to
    // active so the URL works again. Cf. MiniAppManager.assignmentSecondary.
    if (
      mode === 'archive' &&
      assignmentIsViewOnly &&
      onArchiveReactivate !== undefined
    ) {
      actions.push({
        id: 'reactivate',
        label: 'Reactivate',
        icon: RotateCcw,
        onClick: () => {
          void onArchiveReactivate(assignment);
        },
      });
    }

    // Rules belong to the assignment once they leave the editor (VA_QUIZ_ALIGNMENT V2).
    if (
      onArchiveEditSettings &&
      !assignmentIsViewOnly &&
      assignment.sessionMode !== 'teacher'
    ) {
      actions.push({
        id: 'settings',
        label: 'Settings',
        icon: SettingsIcon,
        onClick: () => onArchiveEditSettings(assignment),
        anchor: tourAttr('video-activity.archive-settings'),
      });
    }

    // View-only shares have no responses to surface.
    if (onArchiveResults && !assignmentIsViewOnly) {
      actions.push({
        id: 'results',
        label: 'Results',
        icon: BarChart3,
        onClick: () => onArchiveResults(assignment),
      });
    }

    // PR3c — surface "Publish scores" on the archive kebab when the
    // assignment carries submissions. Label flips to "Update published
    // scores" once a level is set so the teacher sees that re-opening
    // the modal will replace, not stack.
    if (onArchivePublishScores && !assignmentIsViewOnly) {
      const isPublished =
        assignment.scoreVisibility !== undefined &&
        assignment.scoreVisibility !== 'none';
      actions.push({
        id: 'publish-scores',
        label: isPublished ? 'Update published scores' : 'Publish scores',
        icon: Send,
        onClick: () => onArchivePublishScores(assignment),
      });
    }
    if (
      onArchiveUnpublishScores &&
      !assignmentIsViewOnly &&
      assignment.scoreVisibility !== undefined &&
      assignment.scoreVisibility !== 'none'
    ) {
      actions.push({
        id: 'unpublish-scores',
        label: 'Unpublish scores',
        icon: EyeOff,
        onClick: async () => {
          const ok = await showConfirm(
            'Students will no longer be able to see their scores or responses. You can republish anytime.',
            {
              title: 'Unpublish scores',
              variant: 'danger',
              confirmLabel: 'Unpublish',
            }
          );
          if (ok) await onArchiveUnpublishScores(assignment);
        },
      });
    }

    if (onArchiveDelete) {
      actions.push({
        id: 'delete',
        label: 'Delete',
        icon: Trash2,
        destructive: true,
        onClick: async () => {
          const ok = await showConfirm(
            'Delete this assignment and all responses? This cannot be undone.',
            {
              title: 'Delete Assignment',
              variant: 'danger',
              confirmLabel: 'Delete',
            }
          );
          if (ok) await onArchiveDelete(assignment);
        },
      });
    }

    return actions;
  }

  /* ─── Toolbar (library tab only) ─────────────────────────────────────── */

  const toolbar =
    tab === 'library' ? (
      <LibraryToolbar
        {...libraryView.toolbarProps}
        searchPlaceholder="Search activities…"
        widgetType="video-activity"
        sortOptions={[
          {
            key: 'manual',
            label: 'Manual',
            defaultDir: 'asc',
          },
          { key: 'updated', label: 'Recently updated', defaultDir: 'desc' },
          { key: 'created', label: 'Recently created', defaultDir: 'desc' },
          { key: 'title', label: 'Title', defaultDir: 'asc' },
          { key: 'questionCount', label: 'Question count', defaultDir: 'desc' },
        ]}
        rightSlot={
          userId ? (
            <button
              {...tourAttr('video-activity.selection-toggle')}
              type="button"
              onClick={() => {
                if (selectionMode) {
                  selection.clear();
                  setSelectionMode(false);
                } else {
                  setSelectionMode(true);
                }
              }}
              className={`inline-flex items-center rounded-lg font-bold uppercase tracking-wider transition-colors ${
                selectionMode
                  ? 'bg-brand-blue-primary text-white hover:bg-brand-blue-dark'
                  : 'bg-white/70 text-slate-600 hover:bg-white hover:text-slate-800'
              }`}
              style={{
                gap: 'min(6px, 1.5cqmin)',
                padding: 'min(6px, 1.5cqmin) min(10px, 2.5cqmin)',
                fontSize:
                  'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
              }}
              aria-pressed={selectionMode}
              title={
                selectionMode ? 'Exit selection mode' : 'Enter selection mode'
              }
            >
              <CheckSquare
                style={{
                  width: 'min(14px, 3.5cqmin)',
                  height: 'min(14px, 3.5cqmin)',
                }}
              />
              {selectionMode ? 'Cancel' : 'Select'}
            </button>
          ) : undefined
        }
      />
    ) : null;

  /* ─── Render ──────────────────────────────────────────────────────────── */

  const folderSidebarSlot =
    tab === 'library' && userId ? (
      <FolderSidebar
        widget="video_activity"
        folders={folderState.folders}
        loading={folderState.loading}
        error={folderState.error}
        selectedFolderId={libraryView.selectedFolderId}
        onSelectFolder={libraryView.onSelectFolder}
        folderView={libraryView.folderView}
        itemCounts={folderItemCounts}
        onCreateFolder={folderState.createFolder}
        onRenameFolder={folderState.renameFolder}
        onMoveFolder={folderState.moveFolder}
        onDeleteFolder={folderState.deleteFolder}
        {...folderView}
        enableDrop
        anchors={{
          newFolder: tourAttr('video-activity.folder-new'),
          root: tourAttr('video-activity.folder-root'),
          newFolderInput: tourAttr('video-activity.folder-name'),
        }}
      />
    ) : undefined;

  const orderedIds = reorder.orderedItems.map(ACTIVITY_GET_ID);

  const renderDragOverlay = (activeId: string): React.ReactNode => {
    const activity = reorder.orderedItems.find((a) => a.id === activeId);
    if (!activity) return null;
    return (
      <LibraryItemCard<VideoActivityMetadata>
        id={activity.id}
        title={activity.title}
        subtitle={
          <span className="truncate">
            Updated{' '}
            {new Date(
              activity.updatedAt || activity.createdAt
            ).toLocaleDateString()}
          </span>
        }
        badges={activityBadges(activity)}
        primaryAction={{
          label: primaryActionLabel,
          icon: Link2,
          onClick: () => setAssignTarget(activity),
        }}
        viewMode={libraryView.state.viewMode}
        sortable={false}
        isDragOverlay
        meta={activity}
      />
    );
  };

  const shell = (
    <LibraryShell
      widgetLabel="Video Activity"
      widgetType="video-activity"
      folderView={libraryView.folderView}
      folderViewMode={libraryView.state.viewMode}
      tab={tab}
      onTabChange={setTab}
      counts={tabCounts}
      tabLabels={isViewOnly ? { active: 'Shared' } : undefined}
      assignedLayout={assignedOn}
      visibleTabs={libraryOnly ? [] : undefined}
      primaryAction={
        libraryOnly
          ? undefined
          : {
              label: 'New',
              icon: Plus,
              onClick: onNew,
            }
      }
      secondaryActions={
        libraryOnly
          ? undefined
          : [
              {
                label: 'Import',
                icon: FileUp,
                onClick: onImport,
              },
            ]
      }
      toolbarSlot={toolbar}
      filterSidebarSlot={folderSidebarSlot}
    >
      {tab === 'library' && renderLibraryTab()}
      {tab === 'active' && assignedOn && classLifecycle && (
        <VideoActivityAssignedTab
          split={pageOn}
          assignments={assignments}
          loading={assignmentsLoading}
          rosters={rosters}
          lifecycle={classLifecycle}
          pinnedId={lastAssignedId}
          onBulkDelete={onArchiveDeleteMany}
          onBulkPublish={onArchivePublishMany}
          emptyTitle="Nothing active"
          emptySub={
            isViewOnly
              ? 'Share a video activity from the Library.'
              : 'Assign a video activity from the Library.'
          }
          onMonitor={(a) => void onArchiveMonitor?.(a)}
          onResults={(a) => onArchiveResults?.(a)}
          onPublish={onArchivePublishScores}
          onCopyLink={onArchiveCopyUrl}
          menu={(a) =>
            buildAssignmentSecondaryActions(
              a,
              a.status === 'inactive' ? 'archive' : 'active'
            )
          }
        />
      )}
      {tab === 'active' &&
        !assignedOn &&
        renderAssignmentList(activeAssignments, 'active')}
      {tab === 'archive' &&
        renderAssignmentList(inactiveAssignments, 'archive')}
    </LibraryShell>
  );

  return (
    <>
      {useExternalDnd && tab === 'library' ? (
        <LibraryDndContext
          folderView={libraryView.folderView}
          selectedIds={selection.selectedIds}
          folderActions={folderState}
          itemIds={orderedIds}
          onReorder={handleReorderDrop}
          onDropOnFolder={handleDropOnFolder}
          renderOverlay={renderDragOverlay}
        >
          {shell}
        </LibraryDndContext>
      ) : (
        shell
      )}

      {folderPickerTarget && (
        <FolderPickerPopover
          variant="dialog"
          folders={folderState.folders}
          selectedFolderId={folderPickerTarget.folderId ?? null}
          onSelect={(folderId) => {
            void handleDropOnFolder(folderPickerTarget.id, folderId);
          }}
          onClose={() => setFolderPickerTarget(null)}
          title={`Move "${folderPickerTarget.title}" to…`}
          rootAnchor={tourAttr('video-activity.folder-picker-root')}
          rowAnchor={(id) =>
            tourFieldAttr(
              'video-activity.folder-picker-folder',
              'video-activity',
              id
            )
          }
        />
      )}

      {/* Waits for last-used rules so an early Assign can't overwrite them with the activity's. */}
      {assignTarget && !isViewOnly && lastRules.loaded && (
        <VideoAssignStepper
          key={`${assignTarget.id}:${activePending?.key ?? ''}`}
          onClose={closeAssign}
          title={assignTarget.title}
          rosters={rosters}
          periodAccess={periodAccess}
          plcs={plcs}
          canAssignLive={canAssignLive}
          lastPacing={
            activePending && !activePending.keepLastPacing
              ? 'student'
              : lastPacing.lastUsed
          }
          initialClassIds={pickerValue.rosterIds}
          initialStudents={activePending?.targetStudents}
          error={assignError}
          initialRules={videoRulesPrefill(
            getVideoActivityBehavior(assignTarget),
            lastRules.lastUsed,
            boardPlayerSettings
          )}
          onSubmit={handleStepperSubmit}
          {...(onAddClassesToAssignment && !activePending
            ? {
                openAssignments: openInputs(assignTarget.id),
                onAddToOpen: async (id: string, rosterIds: string[]) => {
                  if (await onAddClassesToAssignment(id, rosterIds))
                    closeAssign();
                },
              }
            : {})}
        />
      )}

      {viewOnlyShareTarget && (
        <ViewOnlyShareModal
          itemTitle={viewOnlyShareTarget.title}
          isCreating={isCreatingViewOnlyShare}
          createdLink={viewOnlyShareLink}
          error={viewOnlyShareError}
          onConfirm={() => void handleConfirmViewOnlyShare()}
          onClose={closeViewOnlyShareModal}
        />
      )}
    </>
  );
};

/* ─── Helpers ─────────────────────────────────────────────────────────────── */

/**
 * Lightweight preview pane content for the VideoActivityManager.
 * Renders metadata + an embedded YouTube thumbnail. Activity authoring
 * uses Google Drive for the full question data, which would require a
 * Drive load to render here — keeping the pane to metadata-only keeps
 * it responsive on click.
 */
const VideoActivityPreviewPaneContent: React.FC<{
  activity: VideoActivityMetadata;
}> = ({ activity }) => {
  const created = activity.createdAt
    ? new Date(activity.createdAt).toLocaleDateString()
    : null;
  const updated = activity.updatedAt
    ? new Date(activity.updatedAt).toLocaleDateString()
    : null;
  // Reuse the canonical YouTube-URL helper so the pane recognises the
  // full URL set the Creator path accepts (watch?v=, youtu.be/, embed/,
  // v/, shorts/, watch?…&v=). Returns null on anything else — pane
  // falls back to a neutral placeholder.
  const youtubeId = activity.youtubeUrl
    ? extractYouTubeId(activity.youtubeUrl)
    : null;
  return (
    <div
      className="flex flex-col text-slate-700"
      style={{
        gap: 'min(12px, 3cqmin)',
        fontSize: 'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      {youtubeId ? (
        <img
          src={`https://img.youtube.com/vi/${youtubeId}/hqdefault.jpg`}
          alt=""
          className="w-full rounded-lg border border-slate-200 bg-slate-100"
          loading="lazy"
        />
      ) : (
        <div
          className="flex aspect-video items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-slate-400"
          style={{
            fontSize: 'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          No video preview
        </div>
      )}
      <div className="grid grid-cols-2" style={{ gap: 'min(12px, 3cqmin)' }}>
        <VAStat label="Questions" value={String(activity.questionCount)} />
        {created && <VAStat label="Created" value={created} />}
        {updated && <VAStat label="Last updated" value={updated} />}
      </div>
    </div>
  );
};

const VAStat: React.FC<{ label: string; value: string }> = ({
  label,
  value,
}) => (
  <div
    className="rounded-lg border border-slate-200 bg-white"
    style={{ padding: 'min(8px, 2cqmin) min(12px, 3cqmin)' }}
  >
    <div
      className="font-bold uppercase tracking-wider text-slate-400"
      style={{
        fontSize: 'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      {label}
    </div>
    <div
      className="font-semibold text-slate-800"
      style={{
        fontSize: 'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
        marginTop: 'min(2px, 0.5cqmin)',
      }}
    >
      {value}
    </div>
  </div>
);
