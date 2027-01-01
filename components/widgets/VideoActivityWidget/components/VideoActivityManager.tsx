import { assignmentRowOpen } from '@/components/common/library/assignmentRowOpen';
import { CLOSE_ALL_LABEL } from '@/components/common/library/assigned/closeAll';
import { Button } from '@/components/common/Button';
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
import { useAssignedRowLink } from '@/components/common/library/assigned/useAssignedRowLink';
import { VIDEO_ACTIVITY_ROW_LINK } from '@/components/common/library/assigned/rowLinkSources';
import { SubtitleWithAssignedLink } from '@/components/common/library/assigned/SubtitleWithAssignedLink';
import type { AssignTargetingValue } from '@/components/common/library/AssignTargetingSection';
import type { AssignPeriodAccessContext } from '@/components/common/library/AssignPeriodAccessSection';
import { EMPTY_ASSIGN_TARGETING_VALUE } from '@/utils/studentTargetRef';
import { ViewOnlyShareModal } from '@/components/common/library/ViewOnlyShareModal';
import {
  VideoAssignStepper,
  type VideoAssignStepperResult,
} from '@/components/common/library/assignStepper/VideoAssignStepper';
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
import { videoAssignmentTitles } from '@/utils/gradebook/gradebookModel';
import { useLibrarySelection } from '@/components/common/library/useLibrarySelection';
import { useSortableReorder } from '@/components/common/library/useSortableReorder';
import { BulkActionBar } from '@/components/common/library/BulkActionBar';
import {
  syncGroupFolderAdapter,
  type FolderPlcShareProp,
} from '@/components/common/library/folderShare';
import { itemFolderLink } from '@/components/common/library/folderLink';
import { useLibraryFolderShare } from '@/components/common/library/useLibraryFolderShare';
import type { LibraryCopyLink } from '@/utils/libraryCopyLink';
import {
  videoSyncOf,
  withFreshSync,
} from '@/components/common/library/freshSync';
import { loadPlcEntries } from '@/hooks/usePlcLibraryEntries';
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
import { useFolderViewSidebar } from '@/components/common/library/useFolderViewSidebar';
import type { FolderDeleteActions } from '@/components/common/library/FolderSidebar';
import type { VideoActivityLifecycle } from '../videoActivityLifecycle';
import { VideoActivityAssignedTab } from './VideoActivityAssignedTab';
import { LibraryListLoading } from '@/components/common/library/LibraryListLoading';
import { Spinner } from '@/components/common/Spinner';

export interface VideoActivityAssignExtras extends Pick<
  VideoAssignStepperResult,
  'classes' | 'manualStart' | 'dueAtByRosterId' | 'plc'
> {
  rules?: VideoAssignRules | null;
  audience?: AssignmentAudience;
}

export interface VideoActivityPendingAssign {
  key: string;
  activityId: string;
  rosterIds: string[];
  targetStudents: StudentTargetRef[];
  keepLastPacing?: boolean;
}

export interface VideoActivityManagerProps {
  initialTab?: LibraryTab;
  libraryOnly?: boolean;
  userId?: string;
  activities: VideoActivityMetadata[];
  loading: boolean;
  error: string | null;
  onNew: () => void;
  onImport: () => void;
  onEdit: (activity: VideoActivityMetadata) => void;
  onDelete: (activity: VideoActivityMetadata) => unknown;
  onBulkDelete?: (activities: VideoActivityMetadata[]) => Promise<boolean>;
  folderDeleteActions?: FolderDeleteActions;
  onDuplicate?: (activity: VideoActivityMetadata) => void | Promise<void>;
  onShareWithPlc?: (activity: VideoActivityMetadata) => void;
  copyLink?: LibraryCopyLink<VideoActivityMetadata>;
  folderPlcShare?: FolderPlcShareProp<VideoActivityMetadata>;
  isDuplicating?: (activityId: string) => boolean;
  onResults?: (activity: VideoActivityMetadata) => void;
  onAssign: (
    activity: VideoActivityMetadata,
    rosterIds: string[],
    dueAt: number | null,
    targeting: AssignTargetingValue,
    sessionMode: VideoActivitySessionMode,
    extras?: VideoActivityAssignExtras
  ) => Promise<string>;
  plcs?: readonly Plc[];
  boardPlayerSettings?: VideoActivitySessionSettings;
  rosters: ClassRoster[];
  periodAccess?: AssignPeriodAccessContext;
  lastRosterIdsByActivityId?: Record<string, string[]>;
  /**
   * @deprecated Read-only fallback for pre-unification widget configs.
   * Holds ClassLink class `sourcedId`s; mapped to rosterIds via
   * `mapLegacyClassIdsToRosterIds` when `lastRosterIdsByActivityId` is absent.
   */
  lastClassIdsByActivityId?: Record<string, string[]>;
  /** @deprecated See `lastClassIdsByActivityId`. */
  lastClassIdByActivityId?: Record<string, string>;
  onReorderActivities?: (orderedIds: string[]) => Promise<void> | void;

  assignments: VideoActivityAssignment[];
  assignmentsLoading: boolean;
  onArchiveCopyUrl?: (assignment: VideoActivityAssignment) => void;
  onArchivePauseResume?: (assignment: VideoActivityAssignment) => Promise<void>;
  onArchiveDeactivate?: (assignment: VideoActivityAssignment) => Promise<void>;
  onArchiveReactivate?: (assignment: VideoActivityAssignment) => Promise<void>;
  onArchiveDelete?: (assignment: VideoActivityAssignment) => Promise<void>;
  onArchiveDeleteMany?: (
    assignments: VideoActivityAssignment[]
  ) => Promise<number>;
  onArchivePublishMany?: (
    assignments: VideoActivityAssignment[]
  ) => void | Promise<boolean>;
  onArchiveResults?: (
    assignment: VideoActivityAssignment,
    classKey?: string | null
  ) => void;
  onArchiveShare?: (assignment: VideoActivityAssignment) => Promise<void>;
  onArchiveAssignToClassroom?: (assignment: VideoActivityAssignment) => void;
  onArchiveMonitor?: (
    assignment: VideoActivityAssignment,
    classKey?: string | null
  ) => void | Promise<void>;
  onArchivePublishScores?: (assignment: VideoActivityAssignment) => void;
  onArchiveUnpublishScores?: (
    assignment: VideoActivityAssignment
  ) => void | Promise<void>;
  onArchiveEditClasses?: (assignment: VideoActivityAssignment) => void;
  onAddClassesToAssignment?: (
    assignmentId: string,
    rosterIds: string[]
  ) => Promise<boolean>;
  onArchiveEditSettings?: (assignment: VideoActivityAssignment) => void;

  onSessionResults?: (session: VideoActivitySession) => void;

  assignmentMode?: AssignmentMode;
  onError?: (message: string) => void;
  pendingAssign?: VideoActivityPendingAssign | null;
  onPendingAssignDone?: () => void;
  classLifecycle?: VideoActivityLifecycle;
}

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
      return isViewOnly
        ? { label: 'Shared', tone: 'success', dot: true }
        : { label: 'Paused', tone: 'warn', dot: true };
    case 'inactive':
    default:
      return {
        label: isViewOnly ? 'Closed' : 'Ended',
        tone: 'neutral',
      };
  }
}

interface VideoActivityArchiveRowProps {
  assignment: VideoActivityAssignment;
  title: string;
  mode: 'active' | 'archive';
  secondaryActions: LibraryMenuAction[];
  onArchiveCopyUrl?: (assignment: VideoActivityAssignment) => void;
  onArchiveMonitor?: (
    assignment: VideoActivityAssignment,
    classKey?: string | null
  ) => void | Promise<void>;
  onArchiveResults?: (
    assignment: VideoActivityAssignment,
    classKey?: string | null
  ) => void;
  rosters: readonly ClassRoster[];
  tourIndex?: number;
}

const VideoActivityArchiveRow: React.FC<VideoActivityArchiveRowProps> = ({
  assignment,
  title,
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

  const isLiveActive = mode === 'active' && assignment.status === 'active';
  const { canAccessFeature, orgId } = useAuth();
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
      title={title}
      subtitle={
        title === assignment.activityTitle
          ? undefined
          : assignment.activityTitle
      }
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
            picked={pickedStudents(assignment, rosters, orgId)}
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
      onOpen={assignmentRowOpen(
        { live: isLiveActive, viewOnly: assignmentIsViewOnly },
        {
          monitor:
            onArchiveMonitor && (() => void onArchiveMonitor(assignment)),
          results: onArchiveResults && (() => onArchiveResults(assignment)),
        }
      )}
    />
  );
};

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
  copyLink,
  folderPlcShare,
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
  const { canAccessFeature, orgId } = useAuth();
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
  const canAssignLive =
    canAccessFeature('video-activity-live') &&
    (!libraryOnly || canAccessFeature('video-activity-live-launch'));
  const lastPacing = useLastVideoAssignPacing(userId, canAssignLive);
  const lastRules = useLastVideoAssignSettings(userId, true);
  const claudeReview = useClaudeReview('video_activities');
  const isViewOnly = assignmentMode === 'view-only';
  const primaryActionLabel = isViewOnly ? 'Share' : 'Assign';
  const [tabState, setTab] = useState<LibraryTab>(initialTab);
  const pageOn = !!classLifecycle && canAccessFeature('assignment-page');
  const assignedOn =
    pageOn || (!!classLifecycle && canAccessFeature('assigned-tab'));
  const tab: LibraryTab =
    assignedOn && tabState === 'archive' ? 'active' : tabState;
  const [lastAssignedId, setLastAssignedId] = useState<string | null>(null);
  const showAssigned = useCallback(() => setTab('active'), []);
  const assignedLinkFor = useAssignedRowLink(VIDEO_ACTIVITY_ROW_LINK, {
    assignments,
    flagOn: canAccessFeature('assignment-page'),
    inWidget: !!classLifecycle,
    rosters,
    onShowAssigned: showAssigned,
  });

  const [assignTarget, setAssignTarget] =
    useState<VideoActivityMetadata | null>(null);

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
  const [pickerValue, setPickerValue] = useState<AssignClassPickerValue>(() =>
    makeEmptyPickerValue()
  );

  const [prevAssignTargetId, setPrevAssignTargetId] = useState<string | null>(
    null
  );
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
    let rememberedRosters = lastRosterIdsByActivityId?.[assignTarget.id] ?? [];
    if (rememberedRosters.length === 0) {
      const legacyMulti = lastClassIdsByActivityId?.[assignTarget.id];
      const legacySingle = lastClassIdByActivityId?.[assignTarget.id];
      const legacyClassIds =
        legacyMulti ?? (legacySingle ? [legacySingle] : undefined);
      rememberedRosters = mapLegacyClassIdsToRosterIds(
        legacyClassIds,
        rosters,
        orgId
      );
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

  const folderState = useFolders(userId, 'video_activity');
  const [folderPickerTarget, setFolderPickerTarget] =
    useState<VideoActivityMetadata | null>(null);

  const selection = useLibrarySelection();
  const [selectionMode, setSelectionMode] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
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

  const folderPlcAdapter = useMemo(
    () =>
      folderPlcShare && userId
        ? syncGroupFolderAdapter({
            plcs: folderPlcShare.plcs,
            items: activities,
            folderOf: (a) => a.folderId ?? null,
            syncGroupOf: (a) => a.sync?.groupId,
            refresh: (current) =>
              withFreshSync(userId, 'video_activities', current, videoSyncOf),
            loadEntries: (plc) => loadPlcEntries(plc.id, 'video_activities'),
            shareOne: (a, plc) => folderPlcShare.shareOne(a, plc.id),
            logScope: 'VideoActivityFolderShare',
          })
        : undefined,
    [folderPlcShare, userId, activities]
  );
  const folderShare = useLibraryFolderShare({
    folders: folderState.folders,
    setFolderPlcSync: folderState.setFolderPlcSync,
    adapter: folderPlcAdapter,
    link: copyLink
      ? itemFolderLink('videoActivity', activities, copyLink.create)
      : undefined,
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

  const shortTitles = useMemo(
    () => videoAssignmentTitles(assignments),
    [assignments]
  );
  const activeAssignments = useMemo(
    () => assignments.filter((a) => a.status !== 'inactive'),
    [assignments]
  );
  const inactiveAssignments = useMemo(
    () => assignments.filter((a) => a.status === 'inactive'),
    [assignments]
  );

  const assignmentCount = (n: number) => (assignmentsLoading ? null : n);
  const tabCounts = {
    library: loading ? null : activities.length,
    active: assignedOn ? undefined : assignmentCount(activeAssignments.length),
    archive: assignedOn
      ? undefined
      : assignmentCount(inactiveAssignments.length),
  };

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

  const handleConfirmViewOnlyShare = async (): Promise<void> => {
    if (!viewOnlyShareTarget) return;
    setIsCreatingViewOnlyShare(true);
    setViewOnlyShareError(null);
    try {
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

  if (loading) {
    return (
      <LibraryListLoading>
        <div
          className="flex items-center justify-center h-full text-brand-blue-primary"
          style={{ gap: 'min(8px, 2cqmin)' }}
        >
          <Spinner
            size="ml"
            style={{ width: 'min(20px, 5cqmin)', height: 'min(20px, 5cqmin)' }}
          />
          <span
            className="font-medium"
            style={{
              fontSize:
                'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            Loading activities…
          </span>
        </div>
      </LibraryListLoading>
    );
  }

  const activityBadges = (a: VideoActivityMetadata): LibraryBadge[] => {
    const review = claudeReview.badge(a, () => onEdit(a));
    return [
      ...(review ? [review] : []),
      { label: `${a.questionCount} Qs`, tone: 'info' },
    ];
  };

  const shareActions = (a: VideoActivityMetadata): LibraryMenuAction[] => {
    const withPlc: LibraryMenuAction[] = onShareWithPlc
      ? [
          {
            id: 'share-with-plc',
            label: 'Share with PLC',
            icon: Users2,
            onClick: () => onShareWithPlc(a),
          },
        ]
      : [];
    if (!copyLink) return withPlc;
    const getLink = () => void copyLink.copy(a);
    const share: LibraryMenuAction = {
      id: 'share',
      label: 'Share',
      icon: Share2,
      onClick: getLink,
      anchor: tourTypeAttr('video-activity.card-share', 'video-activity'),
    };
    return withPlc.length === 0
      ? [share]
      : [
          {
            ...share,
            anchor: tourTypeAttr(
              'video-activity.card-share-menu',
              'video-activity'
            ),
            submenu: [
              {
                id: 'get-link',
                label: 'Get link',
                icon: Link2,
                onClick: getLink,
                anchor: tourTypeAttr(
                  'video-activity.card-share-link',
                  'video-activity'
                ),
              },
              ...withPlc,
            ],
          },
        ];
  };

  const libraryEmptyState = (
    <ScaledEmptyState
      icon={PlayCircle}
      title="No Activities"
      titleClassName="text-slate-700"
      subtitleClassName="text-slate-500"
      subtitle="Create your first interactive video activity to get started."
      action={
        <Button
          {...tourAttr('video-activity.empty-create')}
          type="button"
          onClick={onNew}
          textCase="sentence"
          size="sm"
          shape="xl"
          style={{
            padding: 'min(8px, 2cqmin) min(16px, 4cqmin)',
            fontSize: 'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          Create Activity
        </Button>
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
          <BulkActionBar
            count={selection.count}
            onClear={() => selection.clear()}
            folders={folderState.folders}
            onMove={handleBulkMove}
            onDelete={handleBulkDelete}
            busy={bulkBusy}
          />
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
              ...shareActions(activity),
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
                  <SubtitleWithAssignedLink link={assignedLinkFor(activity.id)}>
                    <span className="truncate">
                      Updated{' '}
                      {new Date(
                        activity.updatedAt || activity.createdAt
                      ).toLocaleDateString()}
                    </span>
                  </SubtitleWithAssignedLink>
                }
                badges={activityBadges(activity)}
                primaryAction={{
                  label: primaryActionLabel,
                  icon: Link2,
                  onClick: () => {
                    if (isViewOnly) {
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
                onClick={() => onEdit(activity)}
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
    </div>
  );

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
          <Spinner
            size="ml"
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
          titleClassName="text-slate-700"
          subtitleClassName="text-slate-500"
        />
      );
    }

    return (
      <div className="flex flex-col">
        {list.map((assignment, index) => (
          <VideoActivityArchiveRow
            key={assignment.id}
            assignment={assignment}
            title={shortTitles.get(assignment.id) ?? assignment.activityTitle}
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

  function buildAssignmentSecondaryActions(
    assignment: VideoActivityAssignment,
    mode: 'active' | 'archive'
  ): LibraryMenuAction[] {
    const actions: LibraryMenuAction[] = [];
    const isPaused = assignment.status === 'paused';
    const assignmentIsViewOnly = assignment.mode === 'view-only';

    if (mode === 'active') {
      if (onArchiveCopyUrl && !assignmentIsViewOnly && canOfferAnonymousJoin) {
        actions.push({
          id: 'copy-url',
          label: 'Copy link',
          icon: Copy,
          onClick: () => onArchiveCopyUrl(assignment),
        });
      }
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
          label: assignmentIsViewOnly ? 'End share' : CLOSE_ALL_LABEL,
          icon: Ban,
          onClick: () => {
            void onArchiveDeactivate(assignment);
          },
        });
      }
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
      if (onArchiveAssignToClassroom && !assignmentIsViewOnly) {
        actions.push({
          id: 'assign-to-classroom',
          label: 'Assign to Google Classroom',
          icon: GraduationCap,
          onClick: () => onArchiveAssignToClassroom(assignment),
        });
      }
    }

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

    if (onArchiveResults && !assignmentIsViewOnly) {
      actions.push({
        id: 'results',
        label: 'Results',
        icon: BarChart3,
        onClick: () => onArchiveResults(assignment),
      });
    }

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

  const folderSidebarSlot =
    tab === 'library' && userId ? (
      <FolderSidebar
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
        {...folderShare.sidebarProps}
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
      primaryAction={{
        label: libraryOnly ? 'New activity' : 'New',
        icon: Plus,
        onClick: onNew,
      }}
      secondaryActions={[
        {
          label: 'Import',
          icon: FileUp,
          onClick: onImport,
        },
      ]}
      toolbarSlot={toolbar}
      filterSidebarSlot={folderSidebarSlot}
    >
      {tab === 'library' && renderLibraryTab()}
      {tab === 'active' && assignedOn && classLifecycle && (
        <VideoActivityAssignedTab
          page={pageOn}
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
          onMonitor={(a, key) => void onArchiveMonitor?.(a, key)}
          onResults={(a, key) => onArchiveResults?.(a, key)}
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
          {...((onArchiveEditClasses ?? onArchiveEditSettings) && !activePending
            ? {
                onEditOpen: (id: string) => {
                  const target = assignments.find((a) => a.id === id);
                  const open = onArchiveEditClasses ?? onArchiveEditSettings;
                  if (!target || !open) return;
                  closeAssign();
                  open(target);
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
      {folderShare.dialog}
    </>
  );
};
