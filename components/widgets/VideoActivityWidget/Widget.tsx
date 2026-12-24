import { confirmCloseAll } from '@/components/common/library/assigned/closeAll';
import { useAssignmentPageIntent } from '@/components/libraryPage/assignmentPageIntent';

import {
  AssignmentPageViews,
  type AssignmentPageView,
} from '@/components/common/library/assigned/AssignmentPageViews';
import { canShowJoinCode } from '@/utils/anonymousJoin';
import { copyLinkWithToast } from '@/hooks/useCopyShortLink';
import {
  resultsClassName,
  useResultsClass,
} from '@/components/common/library/assigned/resultsClass';
import { useBulkPublishRequest } from '@/hooks/useBulkPublishRequest';
import React, {
  useState,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useMemo,
} from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db, functions } from '@/config/firebase';
import {
  EMPTY_ASSIGN_TARGETING_VALUE,
  type AssignTargetingValue,
} from '@/utils/studentTargetRef';
import {
  WidgetData,
  VideoActivityConfig,
  VideoActivityView,
  VideoActivityAssignment,
  VideoActivityMetadata,
  VideoActivityData,
  VideoActivitySessionSettings,
  VideoActivitySession,
  VideoActivitySessionMode,
  RESULTS_PROTECTION_DEFAULTS,
} from '@/types';
import type { ResultsProtection, Toast } from '@/types';
import {
  PublishScoresModal,
  type PublishScoresVisibility,
} from '@/components/common/library/PublishScoresModal';
import {
  runBulkPublish,
  sharedVisibility,
} from '@/components/common/library/assigned/bulkPublish';
import { AssignmentClassesModal } from '@/components/common/library/AssignmentClassesModal';
import { addToOpenAssignment } from '@/utils/openAssignmentClasses';
import { VideoAssignmentSettingsModal } from './components/VideoAssignmentSettingsModal';
import { AssignToClassroomModal } from '@/components/classroomAddon/AssignToClassroomModal';
import { requestClassroomFinalGradeToken } from '@/components/classroomAddon/gisOAuth';
import {
  CLASSROOM_ASSIGN_ENABLED,
  CLASSROOM_ASSIGN_ADMIN_ONLY,
} from '@/config/constants';
import { hasValidMaxPoints } from '@/utils/runClassroomGradePush';
import { getClassroomAttachments } from '@/utils/classroomAttachments';
import { runPublishGradePush } from '@/utils/publishGradePush';
import {
  offerToolColumnRemoval,
  offerToolColumnsRemoval,
  sessionHasToolColumn,
} from '@/utils/schoologyToolColumns';
import { useDialog } from '@/context/useDialog';
import { useDashboard } from '@/context/useDashboard';
import { useAssignPeriodAccess } from '@/hooks/useTeacherBellPeriods';
import { useInSubShare } from '@/hooks/useShareContent';
import { SubShareVideoActivityWidget } from './SubShareWidget';
import { SharedBoardVideoActivityView } from './SharedBoardVideoActivityView';
import {
  SharedBoardItemGate,
  type SharedBoardLocal,
} from '@/components/sharedBoard/SharedBoardItemGate';
import { SharedBoardItemUnavailable } from '@/components/sharedBoard/SharedBoardItemUnavailable';
import { useSharedBoardItemPublisher } from '@/hooks/useSharedBoardItem';
import {
  sharedBoardVideoActivityPayload,
  type SharedBoardVideoActivityPayload,
} from '@/utils/sharedBoardItems';
import { useAuth } from '@/context/useAuth';
import { useVideoActivityPlcSync } from '@/hooks/useVideoActivityPlcSync';
import { useVideoActivity } from '@/hooks/useVideoActivity';
import { useVideoActivitySessionTeacher } from '@/hooks/useVideoActivitySession';
import { useVideoActivityGradedResponses } from '@/hooks/useVideoActivityGradedResponses';
import {
  PartialSettingsSaveError,
  useVideoActivityAssignments,
} from '@/hooks/useVideoActivityAssignments';
import {
  markVideoRunClosed,
  videoActivityLifecycle,
} from './videoActivityLifecycle';
import { useSetAssignmentTargets } from '@/hooks/useSetAssignmentTargets';
import { useLibraryDuplicate } from '@/components/common/library/useLibraryDuplicate';
import { useVideoActivityDelete } from './useVideoActivityDelete';
import { useFolders } from '@/hooks/useFolders';
import { usePlcs } from '@/hooks/usePlcs';
import { shareVideoActivityWithPlc } from '@/hooks/videoActivityPlcShare';
import { PlcShareTargetModal } from '@/components/plc/PlcShareTargetModal';
import { linkVideoAssignmentToPlc } from './videoAssignmentPlcLink';
import { logError } from '@/utils/logError';
import { videoAssignmentTitles } from '@/utils/gradebook/gradebookModel';
import {
  VideoActivityManager,
  type VideoActivityPendingAssign,
} from './components/VideoActivityManager';
import { Creator } from './components/Creator';
import { Results } from './components/Results';
import { VideoActivityLiveMonitor } from './components/VideoActivityLiveMonitor';
import { VideoActivityLivePlayer } from './components/VideoActivityLivePlayer';
import { VideoActivityEditorModal } from './components/VideoActivityEditorModal';
import {
  announceVideoAssignment,
  assignVideoActivity,
} from './videoActivityAssign';
import { getVideoActivityBehavior } from '@/utils/videoActivityBehavior';
import { getPlcMemberEmail } from '@/utils/plc';
import { AlertTriangle, LogIn } from 'lucide-react';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { ViewAsDriveEmptyState } from '@/components/viewAs/ViewAsDriveEmptyState';
import { useViewAsDriveStatus } from '@/hooks/useViewAsDriveStatus';
import { deriveSessionTargetsFromRosters } from '@/utils/resolveAssignmentTargets';
import { useClaudeReview } from '@/hooks/useClaudeReview';
import { isSandboxed } from '@/utils/tourSandbox';
import { useTourMaterialEditor } from '@/components/tours/tourMaterials';
import {
  cancelImportHandoff,
  completeImportHandoff,
  useImportHandoff,
  type ImportHandoff,
} from '@/components/import/importHandoff';
import { attributionFor } from '@/components/import/attribution';
import { videoContentFromLesson } from '@/utils/videoActivityImport';
import {
  copyLessonPictures,
  removedPictureIds,
} from '@/utils/videoActivityImportPictures';
import { fetchImageThroughServer } from '@/utils/quizDocumentImport/remoteImageFetcher';
import { driveStimulusUploader } from '@/utils/quizDocumentImport/driveStimulusUploader';
import { useImageCompression } from '@/hooks/useImageCompression';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { usePublishedScoreSync } from '@/hooks/quizAssignments/publishedScoreSync';
import { useFlushPublishedScores } from '@/hooks/useFlushPublishedScores';
import { videoActivityPublishedSource } from '@/hooks/videoActivityPublishedSync';
import { Spinner } from '@/components/common/Spinner';

async function copyUrlToClipboard(
  url: string,
  addToast: (msg: string, tone: 'success' | 'error' | 'info') => void,
  {
    successMessage,
    errorMessage,
  }: {
    successMessage: string;
    errorMessage: string;
  }
): Promise<void> {
  await copyLinkWithToast(url, addToast, {
    success: successMessage,
    failure: errorMessage,
    failureType: 'info',
  });
}

const TeacherVideoActivityWidget: React.FC<{
  widget: WidgetData;
  local?: SharedBoardLocal;
}> = ({ widget, local }) => {
  const { updateWidget, addToast, rosters, updateRoster } = useDashboard();
  const { driveService } = useGoogleDrive();
  const compressImage = useImageCompression();
  const { showConfirm } = useDialog();
  const assignPeriodCtx = useAssignPeriodAccess(updateRoster);
  const {
    user,
    googleAccessToken,
    isAdmin,
    canAccessFeature,
    getAssignmentMode,
    appSettings,
    orgId,
  } = useAuth();
  const joinCodeAllowed = canShowJoinCode(useAuth());
  const viewAsDrive = useViewAsDriveStatus();
  const gradebookOn = canAccessFeature('gradebook');
  const claudeReview = useClaudeReview('video_activities');
  const vaAssignmentMode = getAssignmentMode('videoActivity');
  const config = widget.config as VideoActivityConfig;

  const {
    activities,
    loading,
    error,
    saveActivity,
    loadActivityData,
    deleteActivity,
    duplicateActivity,
    attachSyncLinkage,
    detachSyncLinkage,
    createTemplateSheet,
    isDriveConnected,
    reorderActivities,
  } = useVideoActivity(user?.uid);
  const plcSync = useVideoActivityPlcSync({
    attachSyncLinkage,
    detachSyncLinkage,
  });
  const boardActivity =
    !local && videoActivityItemView(config)
      ? activities.find((a) => a.id === config.selectedActivityId)
      : undefined;
  useSharedBoardItemPublisher({
    kind: 'videoActivity',
    itemId: boardActivity?.id,
    title: boardActivity?.title ?? '',
    version: boardActivity ? String(boardActivity.updatedAt) : null,
    build: async () => {
      if (!boardActivity) throw new Error('video activity left the board');
      return sharedBoardVideoActivityPayload(
        await loadActivityData(boardActivity.driveFileId)
      );
    },
    stampedOwnerUid: config.selectedActivityOwnerUid,
    stampOwner: (uid) =>
      updateWidget(widget.id, { config: { selectedActivityOwnerUid: uid } }),
  });

  const { plcs } = usePlcs();

  const {
    createSession,
    responses: rawResponses,
    liveSession,
    subscribeToSession,
    unsubscribeFromSession,
    unlockStudentAttempt,
  } = useVideoActivitySessionTeacher();
  const responses = useVideoActivityGradedResponses(
    liveSession?.id,
    rawResponses
  );

  const {
    assignments,
    loading: assignmentsLoading,
    pauseAssignment,
    resumeAssignment,
    deactivateAssignment,
    reactivateAssignment,
    deleteAssignment,
    shareAssignment,
    publishAssignmentScores,
    unpublishAssignmentScores,
    setAssignmentClasses,
    updateAssignmentSettings,
  } = useVideoActivityAssignments(user?.uid);
  const { setAssignmentTargets } = useSetAssignmentTargets();
  const uid = user?.uid;
  const assignedTabLifecycle = useMemo(
    () =>
      videoActivityLifecycle(
        {
          pauseAssignment,
          resumeAssignment,
          deactivateAssignment,
          reactivateAssignment,
        },
        uid ? { uid, setAssignmentTargets } : undefined
      ),
    [
      pauseAssignment,
      resumeAssignment,
      deactivateAssignment,
      reactivateAssignment,
      uid,
      setAssignmentTargets,
    ]
  );
  const endFromMonitor = async (assignmentId: string) => {
    await deactivateAssignment(assignmentId);
    if (!uid) return;
    try {
      await markVideoRunClosed(uid, assignmentId);
    } catch (err) {
      console.error('Close mark failed', err);
    }
  };

  const [editingClasses, setEditingClasses] =
    useState<VideoActivityAssignment | null>(null);
  const [editingSettings, setEditingSettings] =
    useState<VideoActivityAssignment | null>(null);
  const [publishingAssignment, setPublishingAssignment] =
    useState<VideoActivityAssignment | null>(null);
  const [bulkPublishing, setBulkPublishing] = useState<
    VideoActivityAssignment[] | null
  >(null);
  const publishTargets: VideoActivityAssignment[] = publishingAssignment
    ? [publishingAssignment]
    : (bulkPublishing ?? []);
  const bulkPublish = useBulkPublishRequest(setBulkPublishing);
  const closePublish = () => {
    setPublishingAssignment(null);
    bulkPublish.settle(false);
  };
  const [assigningToClassroom, setAssigningToClassroom] =
    useState<VideoActivityAssignment | null>(null);
  const canAssignToClassroom =
    CLASSROOM_ASSIGN_ENABLED &&
    (!CLASSROOM_ASSIGN_ADMIN_ONLY || isAdmin === true) &&
    canAccessFeature('google-classroom');

  const [shareWithPlcTarget, setShareWithPlcTarget] =
    useState<VideoActivityMetadata | null>(null);

  const [loadingActivity, setLoadingActivity] = useState(false);
  const [pendingAssign, setPendingAssign] =
    useState<VideoActivityPendingAssign | null>(() =>
      local?.assignOnOpen
        ? {
            key: `shared-board:${local.assignOnOpen}`,
            activityId: local.assignOnOpen,
            keepLastPacing: true,
            rosterIds: [],
            targetStudents: [],
          }
        : null
    );
  const [selectedSession, setSelectedSession] =
    useState<VideoActivitySession | null>(null);
  const sessionLoadAttemptRef = useRef(0);

  const [editingActivity, setEditingActivity] =
    useState<VideoActivityData | null>(null);
  const [editingMeta, setEditingMeta] = useState<VideoActivityMetadata | null>(
    null
  );
  const syncedAssignment = liveSession
    ? assignments.find((a) => a.id === liveSession.id)
    : undefined;
  const syncedVisibility = syncedAssignment?.scoreVisibility;
  const syncedPublishedAt = syncedAssignment?.scorePublishedAt;
  const syncedContentAt = activities.find(
    (a) => a.id === syncedAssignment?.activityId
  )?.updatedAt;
  const publishedSyncVersion = useMemo(
    () => ({
      visibility: syncedVisibility,
      publishedAt: syncedPublishedAt,
      contentAt: syncedContentAt,
    }),
    [syncedVisibility, syncedPublishedAt, syncedContentAt]
  );
  const publishedSync = {
    assignmentId:
      uid && !editingActivity && syncedVisibility && syncedVisibility !== 'none'
        ? syncedAssignment?.id
        : undefined,
    responses: rawResponses,
    loadSource: async () => {
      if (!uid || !syncedAssignment) return null;
      const data = await loadActivityData(syncedAssignment.activityDriveFileId);
      return data
        ? videoActivityPublishedSource(uid, syncedAssignment.id, data.questions)
        : null;
    },
  };
  usePublishedScoreSync({ ...publishedSync, version: publishedSyncVersion });
  useFlushPublishedScores(publishedSync);
  const [importedActivityId, setImportedActivityId] = useState<string | null>(
    null
  );
  const importHandoff = useImportHandoff(widget.id);
  const vaHandoff =
    importHandoff?.target === 'videoActivity' ? importHandoff : null;
  const [importedPictureIds, setImportedPictureIds] = useState<string[]>([]);
  const [importLeftOut, setImportLeftOut] = useState<string | null>(null);
  const openingHandoffRef = useRef<ImportHandoff | null>(null);
  const savedActivityIdRef = useRef<string | null>(null);
  const savedActivityRef = useRef<VideoActivityData | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const deletePictures = (ids: readonly string[]) => {
    for (const id of ids)
      void driveService?.deleteFile(id).catch(() => undefined);
  };
  const openVaHandoff = useEffectEvent(async (handoff: ImportHandoff) => {
    if (openingHandoffRef.current === handoff) return;
    openingHandoffRef.current = handoff;
    const now = Date.now();
    const importedFrom = attributionFor(handoff.source);
    const lesson = handoff.source.inboxItem?.video;
    let pictures = new Map<string, string>();
    if (lesson) {
      if (lesson.stops.some((s) => s.image)) {
        const copied = driveService
          ? await copyLessonPictures(lesson, {
              fetchImage: fetchImageThroughServer,
              uploader: driveStimulusUploader(driveService, compressImage),
            })
          : { byUrl: new Map<string, string>(), failed: -1 };
        pictures = copied.byUrl;
        if (!mountedRef.current) {
          deletePictures([...pictures.values()]);
          return;
        }
        if (copied.failed !== 0)
          addToast(
            copied.failed < 0
              ? "Connect Google Drive to bring in the lesson's pictures."
              : "Some pictures couldn't be copied, so those questions came in without one.",
            'info'
          );
      }
    }
    const { leftOut = null, ...content } = lesson
      ? videoContentFromLesson(lesson, { pictures })
      : {};
    const activity: VideoActivityData = {
      id: crypto.randomUUID(),
      title: (handoff.source.title ?? '').slice(0, 200),
      youtubeUrl: handoff.source.url ?? '',
      questions: [],
      ...content,
      ...(importedFrom ? { importedFrom } : {}),
      createdAt: now,
      updatedAt: now,
    };
    setImportedPictureIds([...pictures.values()]);
    setImportLeftOut(leftOut);
    setEditingActivity(activity);
    setEditingMeta(null);
    setImportedActivityId(activity.id);
  });
  useEffect(() => {
    if (vaHandoff) void Promise.resolve().then(() => openVaHandoff(vaHandoff));
    else openingHandoffRef.current = null;
  }, [vaHandoff]);

  const activityDelete = useVideoActivityDelete(deleteActivity, addToast);
  const activityDuplicate = useLibraryDuplicate({
    duplicate: duplicateActivity,
    addToast,
  });

  const { folders: videoActivityFolders, moveItem: moveVideoActivityItem } =
    useFolders(user?.uid, 'video_activity');

  const canUseAi =
    canAccessFeature('gemini-functions') &&
    canAccessFeature('video-activity-ai');

  const audioTranscriptionEnabled =
    isAdmin === true && canAccessFeature('video-activity-audio-transcription');

  const setView = useCallback(
    (view: VideoActivityConfig['view']) => {
      updateWidget(widget.id, {
        config: { ...config, view },
      });
    },
    [updateWidget, widget.id, config]
  );

  const loadActivity = useCallback(
    async (meta: VideoActivityMetadata): Promise<VideoActivityData | null> => {
      setLoadingActivity(true);
      try {
        const data = await loadActivityData(meta.driveFileId);
        return data;
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Failed to load activity';
        addToast(msg, 'error');
        return null;
      } finally {
        setLoadingActivity(false);
      }
    },
    [loadActivityData, addToast]
  );

  useTourMaterialEditor(
    widget.id,
    'video-activity',
    editingActivity?.id,
    (itemId) => {
      const meta = activities.find((a) => a.id === itemId);
      if (!meta) return;
      void loadActivity(meta).then((data) => {
        if (!data) return;
        setEditingActivity(data);
        setEditingMeta(meta);
      });
    }
  );

  const rawViewForGuard = config.view as
    VideoActivityView | 'editor' | undefined;
  const viewForGuard: VideoActivityView =
    rawViewForGuard === 'editor' || !rawViewForGuard
      ? 'manager'
      : rawViewForGuard;
  useEffect(() => {
    if (viewForGuard !== 'monitor' || !selectedSession || assignmentsLoading)
      return;
    const match = assignments.find((a) => a.id === selectedSession.id);
    if (match && match.status !== 'inactive') return;
    unsubscribeFromSession();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacts to the live assignments subscription ending the session
    setSelectedSession(null);
    addToast('Assignment is no longer active — returning to library.', 'info');
    updateWidget(widget.id, {
      config: {
        ...config,
        view: 'manager',
        resultsSessionId: null,
      },
    });
  }, [
    viewForGuard,
    selectedSession,
    assignments,
    assignmentsLoading,
    unsubscribeFromSession,
    addToast,
    updateWidget,
    widget.id,
    config,
  ]);

  const handleShareWithPlc = useCallback(
    async (
      activityMeta: VideoActivityMetadata,
      plcId: string
    ): Promise<void> => {
      if (!user) throw new Error('Not authenticated.');
      const plc = plcs.find((p) => p.id === plcId);
      if (!plc) {
        throw new Error('That PLC is no longer available.');
      }
      if (isSandboxed(activityMeta.id)) return;
      const data = await loadActivityData(activityMeta.driveFileId);
      await shareVideoActivityWithPlc({
        uid: user.uid,
        plcId,
        meta: activityMeta,
        data,
        sharedByName: user.displayName ?? '',
        sharedByEmail:
          getPlcMemberEmail(plc, user.uid) ??
          (user.email ? user.email.toLowerCase() : ''),
        attachSyncLinkage,
        detachSyncLinkage,
        logScope: 'VideoActivityWidget.shareWithPlc',
      });
    },
    [attachSyncLinkage, detachSyncLinkage, loadActivityData, plcs, user]
  );
  const folderPlcShare = useMemo(
    () => ({ plcs, shareOne: handleShareWithPlc }),
    [plcs, handleShareWithPlc]
  );

  const { classOf, setClass } = useResultsClass();
  const openArchiveResults = async (
    assignment: VideoActivityAssignment,
    classKey: string | null = null
  ): Promise<void> => {
    setClass(assignment.id, classKey);
    subscribeToSession(assignment.id);
    try {
      const snap = await getDoc(
        doc(db, 'video_activity_sessions', assignment.id)
      );
      if (snap.exists()) {
        setSelectedSession(snap.data() as VideoActivitySession);
      } else {
        setSelectedSession({
          id: assignment.id,
          activityId: assignment.activityId,
          activityTitle: assignment.activityTitle,
          assignmentName: assignment.className ?? assignment.activityTitle,
          teacherUid: assignment.teacherUid,
          youtubeUrl: '',
          questions: [],
          settings: assignment.sessionSettings,
          status: assignment.status === 'active' ? 'active' : 'ended',
          allowedPins: [],
          createdAt: assignment.createdAt,
        });
        addToast(
          'Session data no longer available — showing limited results.',
          'info'
        );
      }
    } catch (err) {
      unsubscribeFromSession();
      addToast(
        err instanceof Error
          ? err.message
          : 'Failed to load assignment results',
        'error'
      );
      return;
    }
    updateWidget(
      widget.id,
      {
        config: {
          ...config,
          view: 'results',
          selectedActivityId: assignment.activityId,
          selectedActivityOwnerUid: uid ?? null,
          selectedActivityTitle: assignment.activityTitle,
          resultsSessionId: assignment.id,
        },
      },
      { pickItem: true }
    );
  };

  const openArchiveMonitor = async (
    assignment: VideoActivityAssignment,
    classKey: string | null = null
  ): Promise<void> => {
    setClass(assignment.id, classKey);
    const myAttempt = ++sessionLoadAttemptRef.current;
    let sessionDoc: VideoActivitySession;
    try {
      const snap = await getDoc(
        doc(db, 'video_activity_sessions', assignment.id)
      );
      if (myAttempt !== sessionLoadAttemptRef.current) return;
      if (!snap.exists()) {
        addToast(
          'Session data no longer available — cannot open monitor.',
          'error'
        );
        return;
      }
      sessionDoc = snap.data() as VideoActivitySession;
    } catch (err) {
      if (myAttempt !== sessionLoadAttemptRef.current) return;
      addToast(
        err instanceof Error
          ? err.message
          : 'Failed to open assignment monitor',
        'error'
      );
      return;
    }
    setSelectedSession(sessionDoc);
    subscribeToSession(assignment.id);
    updateWidget(
      widget.id,
      {
        config: {
          ...config,
          view: 'monitor',
          selectedActivityId: assignment.activityId,
          selectedActivityOwnerUid: uid ?? null,
          selectedActivityTitle: assignment.activityTitle,
          resultsSessionId: assignment.id,
        },
      },
      { pickItem: true }
    );
  };

  useAssignmentPageIntent({
    assignments,
    loading: assignmentsLoading,
    open: (a, results) =>
      results ? openArchiveResults(a) : openArchiveMonitor(a),
    onPage: config.view === 'monitor' || config.view === 'results',
  });

  const rehydratingSessionRef = useRef<string | null>(null);
  const [rehydrateMissed, setRehydrateMissed] = useState<string | null>(null);
  const rehydrateSession = useEffectEvent((sessionId: string) => {
    const match = assignments.find((a) => a.id === sessionId);
    if (!match) {
      setRehydrateMissed(sessionId);
      return;
    }
    rehydratingSessionRef.current = sessionId;
    const open =
      config.view === 'results' ? openArchiveResults : openArchiveMonitor;
    void open(match).finally(() => {
      rehydratingSessionRef.current = null;
      setRehydrateMissed(sessionId);
    });
  });
  const restoringSessionId =
    (config.view === 'monitor' || config.view === 'results') &&
    !selectedSession &&
    !!uid &&
    config.selectedActivityOwnerUid === uid &&
    config.resultsSessionId !== rehydrateMissed
      ? (config.resultsSessionId ?? null)
      : null;
  const pendingSessionId = assignmentsLoading ? null : restoringSessionId;
  useEffect(() => {
    if (!pendingSessionId) return;
    if (rehydratingSessionRef.current === pendingSessionId) return;
    rehydrateSession(pendingSessionId);
  }, [pendingSessionId]);

  if (!user) {
    return <ScaledEmptyState icon={LogIn} title="Sign in required" />;
  }

  if (!isDriveConnected && !googleAccessToken) {
    if (viewAsDrive) return <ViewAsDriveEmptyState status={viewAsDrive} />;
    return (
      <ScaledEmptyState
        icon={AlertTriangle}
        title="Drive access needed"
        subtitle="Sign out and sign in again to grant Google Drive access."
      />
    );
  }

  if (loadingActivity || restoringSessionId) {
    return (
      <div
        className="flex flex-col items-center justify-center h-full text-slate-500"
        style={{ gap: 'min(12px, 3cqmin)' }}
      >
        <Spinner
          size="ml"
          style={{ width: 'min(32px, 8cqmin)', height: 'min(32px, 8cqmin)' }}
        />
        <span
          style={{
            fontSize: 'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          Loading activity…
        </span>
      </div>
    );
  }

  const rawView = config.view as VideoActivityView | 'editor' | undefined;
  const view: VideoActivityView =
    rawView === 'editor' || !rawView ? 'manager' : rawView;

  const defaultSessionSettings: VideoActivitySessionSettings = {
    autoPlay: config.autoPlay ?? false,
    requireCorrectAnswer: config.requireCorrectAnswer ?? true,
    allowSkipping: config.allowSkipping ?? false,
  };

  if (view === 'create') {
    return (
      <Creator
        onBack={() => setView('manager')}
        aiEnabled={canUseAi}
        audioTranscriptionEnabled={audioTranscriptionEnabled}
        createTemplateSheet={createTemplateSheet}
        onSave={async (activity) => {
          try {
            await saveActivity(activity);
            addToast('Activity saved to Drive!', 'success');
            setView('manager');
          } catch (err) {
            addToast(
              err instanceof Error ? err.message : 'Save failed',
              'error'
            );
          }
        }}
      />
    );
  }

  const pageAssignment = selectedSession
    ? assignments.find((a) => a.id === selectedSession.id)
    : undefined;
  const pageViews = (current: AssignmentPageView) =>
    canAccessFeature('assignment-page') &&
    pageAssignment &&
    pageAssignment.status !== 'inactive' &&
    pageAssignment.mode !== 'view-only' &&
    pageAssignment.sessionMode !== 'teacher' ? (
      <AssignmentPageViews
        view={current}
        onView={(next) => {
          if (next === current) return;
          updateWidget(widget.id, {
            config: {
              ...config,
              view: next === 'students' ? 'monitor' : 'results',
            },
          });
        }}
        tourWidgetType="video-activity"
      />
    ) : undefined;

  if (view === 'results' && selectedSession) {
    const resultsAssignment = assignments.find(
      (a) => a.id === selectedSession.id
    );
    const exitResults = () => {
      unsubscribeFromSession();
      setSelectedSession(null);
      updateWidget(widget.id, {
        config: {
          ...config,
          view: 'manager',
          resultsSessionId: null,
        },
      });
    };
    return (
      <Results
        session={
          liveSession?.id === selectedSession.id ? liveSession : selectedSession
        }
        title={videoAssignmentTitles(assignments).get(selectedSession.id)}
        responses={responses}
        plc={resultsAssignment?.plc}
        initialClass={resultsClassName(
          classOf(selectedSession.id),
          selectedSession
        )}
        onClassChange={(name) => setClass(selectedSession.id, name || null)}
        onBack={exitResults}
        pageViews={pageViews('results')}
        onAssignMakeUp={(targetStudents) => {
          const meta = activities.find(
            (a) =>
              a.id === selectedSession.activityId ||
              (!!resultsAssignment?.activityDriveFileId &&
                a.driveFileId === resultsAssignment.activityDriveFileId)
          );
          if (!meta) {
            addToast('This activity is no longer in your library.', 'error');
            return;
          }
          setPendingAssign({
            key: crypto.randomUUID(),
            activityId: meta.id,
            rosterIds: selectedSession.rosterIds ?? [],
            targetStudents,
          });
          exitResults();
        }}
      />
    );
  }

  const settingsModal = editingSettings ? (
    <VideoAssignmentSettingsModal
      rosters={rosters}
      assignment={editingSettings}
      plcs={plcs}
      onLinkPlc={
        plcSync
          ? async (plc) => {
              try {
                await linkVideoAssignmentToPlc(
                  {
                    user,
                    activities,
                    loadActivityData,
                    plcSync,
                    updateAssignmentSettings,
                  },
                  editingSettings,
                  plc
                );
              } catch (err) {
                logError('VideoActivityWidget.linkPlc', err, {
                  assignmentId: editingSettings.id,
                  plcId: plc.id,
                });
                addToast("Couldn't save settings.", 'error');
                throw err;
              }
            }
          : undefined
      }
      onClose={() => setEditingSettings(null)}
      onSave={async (patch) => {
        try {
          await updateAssignmentSettings(editingSettings.id, patch);
        } catch (err) {
          logError('VideoActivityWidget.editSettings', err, {
            assignmentId: editingSettings.id,
          });
          addToast(
            err instanceof PartialSettingsSaveError
              ? 'Settings saved. Some students did not get the new dates.'
              : "Couldn't save settings.",
            'error'
          );
          throw err;
        }
      }}
    />
  ) : null;

  if (view === 'monitor' && selectedSession) {
    const sessionForMonitor =
      liveSession && liveSession.id === selectedSession.id
        ? liveSession
        : selectedSession;
    const exitToManager = () => {
      unsubscribeFromSession();
      setSelectedSession(null);
      updateWidget(widget.id, {
        config: {
          ...config,
          view: 'manager',
          resultsSessionId: null,
        },
      });
    };
    if (sessionForMonitor.sessionMode === 'teacher') {
      return (
        <VideoActivityLivePlayer
          session={sessionForMonitor}
          responses={responses}
          onEnd={async () => {
            await endFromMonitor(selectedSession.id);
            addToast('Session ended.', 'success');
            exitToManager();
          }}
          onBack={exitToManager}
        />
      );
    }
    const monitorAssignment = assignments.find(
      (a) => a.id === selectedSession.id
    );
    return (
      <>
        <VideoActivityLiveMonitor
          session={sessionForMonitor}
          initialClass={resultsClassName(
            classOf(selectedSession.id),
            sessionForMonitor
          )}
          pageViews={pageViews('students')}
          onEditSettings={
            monitorAssignment &&
            monitorAssignment.mode !== 'view-only' &&
            monitorAssignment.sessionMode !== 'teacher'
              ? () => setEditingSettings(monitorAssignment)
              : undefined
          }
          responses={responses}
          makeUp={
            monitorAssignment &&
            canAccessFeature('assignment-page') &&
            monitorAssignment.mode !== 'view-only' &&
            Object.keys(monitorAssignment.periodAccess ?? {}).length > 0
              ? {
                  run: monitorAssignment,
                  lifecycle: assignedTabLifecycle,
                  onClosed: exitToManager,
                }
              : undefined
          }
          onEnd={async () => {
            try {
              await endFromMonitor(selectedSession.id);
              addToast('Assignment ended.', 'success');
            } catch (err) {
              addToast(
                err instanceof Error ? err.message : 'Failed to end assignment',
                'error'
              );
              return;
            }
            unsubscribeFromSession();
            setSelectedSession(null);
            updateWidget(widget.id, {
              config: {
                ...config,
                view: 'manager',
                resultsSessionId: null,
              },
            });
          }}
          onPause={async () => {
            try {
              await pauseAssignment(selectedSession.id);
              addToast('Assignment paused.', 'success');
            } catch (err) {
              addToast(
                err instanceof Error ? err.message : 'Failed to pause',
                'error'
              );
            }
          }}
          onResume={async () => {
            try {
              await resumeAssignment(selectedSession.id);
              addToast('Assignment resumed.', 'success');
            } catch (err) {
              addToast(
                err instanceof Error ? err.message : 'Failed to resume',
                'error'
              );
            }
          }}
          onUnlockStudent={unlockStudentAttempt}
          onBack={() => {
            unsubscribeFromSession();
            setSelectedSession(null);
            updateWidget(widget.id, {
              config: {
                ...config,
                view: 'manager',
                resultsSessionId: null,
              },
            });
          }}
        />
        {settingsModal}
      </>
    );
  }

  const publishVaScoresFor = async (
    target: VideoActivityAssignment,
    visibility: PublishScoresVisibility,
    protection: ResultsProtection | undefined,
    {
      quiet,
      token,
      toast = addToast,
    }: {
      quiet: boolean;
      token?: string | null;
      toast?: (message: string, type?: Toast['type']) => void;
    }
  ): Promise<boolean> => {
    if (visibility === 'none') {
      await unpublishAssignmentScores(target.id);
      if (!quiet) toast('Scores unpublished.', 'success');
      return true;
    }
    const classroomFinalAttachments = canAssignToClassroom
      ? getClassroomAttachments(target).filter(
          (a) => a.ownsCourseWork && hasValidMaxPoints(a.maxPoints)
        )
      : [];
    let classroomToken: string | null = token ?? null;
    if (token === undefined && classroomFinalAttachments.length > 0) {
      try {
        classroomToken = await requestClassroomFinalGradeToken(
          user?.email ?? undefined
        );
      } catch {
        classroomToken = null;
      }
    }
    const data = await loadActivityData(target.activityDriveFileId);
    if (!data)
      throw new Error('Activity content unavailable — cannot publish scores.');
    const result = await publishAssignmentScores(
      target.id,
      data,
      visibility,
      protection
    );
    if (!quiet)
      toast(
        result.responsesUpdated > 0
          ? `Scores published to ${result.responsesUpdated} student${result.responsesUpdated === 1 ? '' : 's'}.`
          : 'Scores published. Students will see results once they submit.',
        'success'
      );
    await runPublishGradePush({
      functions,
      addToast: toast,
      kind: 'va',
      sessionId: target.id,
      classroomFinalAttachments,
      classroomToken,
    });
    return true;
  };

  return (
    <>
      <VideoActivityManager
        onAddClassesToAssignment={(assignmentId, addRosterIds) =>
          addToOpenAssignment({
            assignments,
            assignmentId,
            rosters,
            addRosterIds,
            save: (a, edit) => setAssignmentClasses(a.id, edit),
            toast: addToast,
            onError: (err) =>
              logError('VideoActivityWidget.addClasses', err, {
                assignmentId,
              }),
          })
        }
        userId={user?.uid}
        assignmentMode={vaAssignmentMode}
        activities={activities}
        loading={loading}
        error={error}
        onReorderActivities={user?.uid ? reorderActivities : undefined}
        onNew={() => {
          const now = Date.now();
          setEditingActivity({
            id: crypto.randomUUID(),
            title: '',
            youtubeUrl: '',
            questions: [],
            createdAt: now,
            updatedAt: now,
          });
          setEditingMeta(null);
        }}
        onImport={() => setView('create')}
        onEdit={async (meta) => {
          const data = await loadActivity(meta);
          if (data) {
            setEditingActivity(data);
            setEditingMeta(meta);
            claudeReview.markReviewed(meta);
          }
        }}
        rosters={rosters}
        periodAccess={assignPeriodCtx}
        plcs={plcs}
        boardPlayerSettings={defaultSessionSettings}
        onAssign={async (
          meta,
          rosterIds,
          dueAt,
          targeting: AssignTargetingValue = EMPTY_ASSIGN_TARGETING_VALUE,
          sessionMode: VideoActivitySessionMode = 'student',
          extras
        ) => {
          const isLive = sessionMode === 'teacher';
          const sessionId = await assignVideoActivity(
            {
              user,
              createSession,
              loadActivityData,
              rosters,
              assignPeriodCtx,
              vaAssignmentMode,
              defaultSessionSettings,
              addToast,
              plcSync,
            },
            meta,
            rosterIds,
            dueAt,
            targeting,
            sessionMode,
            extras
          );
          const prevMap = config.lastRosterIdsByActivityId ?? {};
          const nextMap: Record<string, string[]> = { ...prevMap };
          if (rosterIds.length > 0) {
            nextMap[meta.id] = rosterIds;
          } else {
            delete nextMap[meta.id];
          }

          let openLive = false;
          if (isLive) {
            const snap = await getDoc(
              doc(db, 'video_activity_sessions', sessionId)
            );
            if (snap.exists()) {
              setSelectedSession(snap.data() as VideoActivitySession);
              subscribeToSession(sessionId);
              openLive = true;
            }
          }
          updateWidget(
            widget.id,
            {
              config: {
                ...config,
                ...(openLive ? { view: 'monitor' } : {}),
                selectedActivityId: meta.id,
                selectedActivityOwnerUid: uid ?? null,
                selectedActivityTitle: meta.title,
                resultsSessionId: sessionId,
                lastRosterIdsByActivityId: nextMap,
              },
            },
            { pickItem: true }
          );
          if (isLive) return sessionId;

          await announceVideoAssignment(
            sessionId,
            vaAssignmentMode,
            joinCodeAllowed,
            addToast
          );
          return sessionId;
        }}
        pendingAssign={pendingAssign}
        onPendingAssignDone={() => {
          if (pendingAssign?.keepLastPacing) local?.onAssignOpened();
          setPendingAssign(null);
        }}
        lastRosterIdsByActivityId={config.lastRosterIdsByActivityId}
        lastClassIdsByActivityId={config.lastClassIdsByActivityId}
        lastClassIdByActivityId={config.lastClassIdByActivityId}
        folderDeleteActions={activityDelete.folderActions(activities)}
        onDelete={activityDelete.deleteOne}
        onBulkDelete={activityDelete.deleteMany}
        onDuplicate={(meta) => void activityDuplicate.duplicate(meta)}
        isDuplicating={activityDuplicate.isDuplicating}
        assignments={assignments}
        assignmentsLoading={assignmentsLoading}
        onArchiveCopyUrl={(assignment) => {
          const url = `${window.location.origin}/activity/${encodeURIComponent(assignment.id)}`;
          void copyUrlToClipboard(url, addToast, {
            successMessage: 'Link copied to clipboard!',
            errorMessage: 'Could not copy link.',
          });
        }}
        onArchivePauseResume={async (assignment) => {
          try {
            if (assignment.status === 'paused') {
              await resumeAssignment(assignment.id);
              addToast('Assignment resumed.', 'success');
            } else {
              await pauseAssignment(assignment.id);
              addToast('Assignment paused.', 'success');
            }
          } catch (err) {
            addToast(
              err instanceof Error ? err.message : 'Failed to update status',
              'error'
            );
          }
        }}
        onArchiveDeactivate={async (assignment) => {
          const isViewOnlyAssignment = assignment.mode === 'view-only';
          if (
            !isViewOnlyAssignment &&
            !(await confirmCloseAll(showConfirm, assignment.activityTitle))
          )
            return;
          try {
            await deactivateAssignment(assignment.id);
            addToast(
              isViewOnlyAssignment
                ? 'Share ended.'
                : `${assignment.activityTitle} is closed for all classes.`,
              'success'
            );
          } catch (err) {
            addToast(
              err instanceof Error
                ? err.message
                : isViewOnlyAssignment
                  ? 'Failed to end share'
                  : 'Failed to end assignment',
              'error'
            );
          }
        }}
        onArchiveReactivate={async (assignment) => {
          try {
            await reactivateAssignment(assignment.id);
            addToast('Share reactivated.', 'success');
          } catch (err) {
            addToast(
              err instanceof Error ? err.message : 'Failed to reactivate share',
              'error'
            );
          }
        }}
        onArchiveDeleteMany={async (list) => {
          const columns: string[] = [];
          const results = await Promise.allSettled(
            list.map(async (a) => {
              const hadColumn = await sessionHasToolColumn('va', a.id);
              await deleteAssignment(a.id);
              if (hadColumn) columns.push(a.id);
            })
          );
          try {
            await offerToolColumnsRemoval({
              functions,
              sessionIds: columns,
              showConfirm,
              addToast,
            });
          } catch (err) {
            logError('bulkDelete.toolColumns', err);
          }
          return results.filter((r) => r.status === 'rejected').length;
        }}
        onArchiveDelete={async (assignment) => {
          try {
            const hadColumn = await sessionHasToolColumn('va', assignment.id);
            await deleteAssignment(assignment.id);
            addToast('Assignment deleted.', 'success');
            if (hadColumn) {
              await offerToolColumnRemoval({
                functions,
                sessionId: assignment.id,
                showConfirm,
                addToast,
              });
            }
          } catch (err) {
            addToast(
              err instanceof Error ? err.message : 'Delete failed',
              'error'
            );
          }
        }}
        onArchiveShare={async (assignment) => {
          try {
            const data = await loadActivityData(assignment.activityDriveFileId);
            if (!data) {
              addToast('Could not load activity content for sharing.', 'error');
              return;
            }
            const url = await shareAssignment(assignment.id, data);
            await copyUrlToClipboard(url, addToast, {
              successMessage: 'Share link copied! Send it to a peer teacher.',
              errorMessage:
                'Share link created, but it could not be copied. Visit the assignment to grab the link.',
            });
          } catch (err) {
            addToast(
              err instanceof Error ? err.message : 'Share failed',
              'error'
            );
          }
        }}
        onArchiveResults={openArchiveResults}
        onArchiveMonitor={openArchiveMonitor}
        onArchivePublishScores={(assignment) =>
          setPublishingAssignment(assignment)
        }
        onArchivePublishMany={bulkPublish.request}
        onArchiveAssignToClassroom={
          canAssignToClassroom
            ? (assignment) => setAssigningToClassroom(assignment)
            : undefined
        }
        onArchiveUnpublishScores={async (assignment) => {
          try {
            await unpublishAssignmentScores(assignment.id);
            addToast('Scores unpublished.', 'success');
          } catch (err) {
            addToast(
              err instanceof Error ? err.message : 'Failed to unpublish scores',
              'error'
            );
          }
        }}
        onArchiveEditClasses={setEditingClasses}
        classLifecycle={assignedTabLifecycle}
        onArchiveEditSettings={setEditingSettings}
        folderPlcShare={folderPlcShare}
        onShareWithPlc={(meta) => {
          if (plcs.length === 0) {
            addToast(
              'Join a team under My Teams in the sidebar to share video activities with teammates.',
              'info'
            );
            return;
          }
          setShareWithPlcTarget(meta);
        }}
        onError={(message) => addToast(message, 'error')}
      />
      {editingClasses && (
        <AssignmentClassesModal
          rosters={rosters}
          assignment={editingClasses}
          orgId={orgId}
          onClose={() => setEditingClasses(null)}
          onSave={async (edit) => {
            try {
              await setAssignmentClasses(editingClasses.id, edit);
            } catch (err) {
              logError('VideoActivityWidget.editClasses', err, {
                assignmentId: editingClasses.id,
              });
              addToast("Couldn't save classes.", 'error');
              throw err;
            }
          }}
        />
      )}
      {settingsModal}
      {publishTargets.length > 0 && (
        <PublishScoresModal
          assignmentTitle={
            publishTargets.length === 1
              ? (videoAssignmentTitles(assignments).get(publishTargets[0].id) ??
                publishTargets[0].activityTitle)
              : `${publishTargets.length} assignments`
          }
          currentVisibility={sharedVisibility(publishTargets)}
          showProtection={gradebookOn}
          initialProtection={
            appSettings?.lastResultsProtection ?? RESULTS_PROTECTION_DEFAULTS
          }
          onClose={closePublish}
          onConfirm={async (visibility, protection) => {
            if (publishingAssignment) {
              try {
                await publishVaScoresFor(
                  publishingAssignment,
                  visibility,
                  protection,
                  { quiet: false }
                );
                setPublishingAssignment(null);
              } catch (err) {
                addToast(
                  err instanceof Error
                    ? err.message
                    : 'Failed to publish scores',
                  'error'
                );
              }
              return;
            }
            const targets = publishTargets;
            await runBulkPublish({
              targets,
              unpublish: visibility === 'none',
              mintToken:
                canAssignToClassroom &&
                targets.some((t) =>
                  getClassroomAttachments(t).some(
                    (a) => a.ownsCourseWork && hasValidMaxPoints(a.maxPoints)
                  )
                )
                  ? () =>
                      requestClassroomFinalGradeToken(user?.email ?? undefined)
                  : undefined,
              publishOne: (t, token, toast) =>
                publishVaScoresFor(t, visibility, protection, {
                  quiet: true,
                  token,
                  toast,
                }),
              addToast,
              logKey: 'VideoActivityWidget.bulkPublishScores',
            });
            bulkPublish.settle(true);
          }}
        />
      )}
      {canAssignToClassroom && assigningToClassroom && (
        <AssignToClassroomModal
          isOpen
          onClose={() => setAssigningToClassroom(null)}
          kind="va"
          sessionId={assigningToClassroom.id}
          title={
            assigningToClassroom.className ?? assigningToClassroom.activityTitle
          }
          initialDueAt={assigningToClassroom.sessionOptions?.dueAt ?? null}
          initialDueAtHasTime={
            assigningToClassroom.sessionOptions?.dueAtHasTime
          }
          classlinkClassIds={
            deriveSessionTargetsFromRosters(
              rosters.filter((r) =>
                assigningToClassroom.rosterIds?.includes(r.id)
              )
            ).classIds
          }
          addToast={addToast}
        />
      )}
      <VideoActivityEditorModal
        isOpen={!!editingActivity}
        activity={editingActivity}
        autosave={!editingMeta?.sync}
        folders={editingMeta ? videoActivityFolders : undefined}
        folderId={editingMeta?.folderId ?? null}
        behavior={
          editingMeta ? getVideoActivityBehavior(editingMeta) : undefined
        }
        onFolderChange={
          editingMeta
            ? async (folderId) => {
                try {
                  await moveVideoActivityItem(editingMeta.id, folderId);
                  addToast('Folder updated.', 'success');
                } catch (err) {
                  addToast(
                    err instanceof Error
                      ? err.message
                      : 'Failed to update folder',
                    'error'
                  );
                }
              }
            : undefined
        }
        importLeftOut={
          importedActivityId && editingActivity?.id === importedActivityId
            ? importLeftOut
            : null
        }
        startWithAi={
          !!importedActivityId &&
          editingActivity?.id === importedActivityId &&
          editingActivity.questions.length === 0 &&
          canAccessFeature('video-import-ai')
        }
        onClose={() => {
          if (importedActivityId) {
            if (
              editingMeta ||
              savedActivityIdRef.current === importedActivityId
            ) {
              completeImportHandoff(widget.id);
              const saved = savedActivityRef.current;
              if (saved?.id === importedActivityId)
                deletePictures(removedPictureIds(importedPictureIds, saved));
            } else {
              cancelImportHandoff(widget.id);
              deletePictures(importedPictureIds);
            }
            setImportedActivityId(null);
            setImportedPictureIds([]);
            setImportLeftOut(null);
          }
          setEditingActivity(null);
          setEditingMeta(null);
        }}
        onSave={async (updated, behavior) => {
          const isNew = !editingMeta;
          const saved = await saveActivity(
            updated,
            editingMeta?.driveFileId,
            behavior
          );
          setEditingMeta(saved);
          savedActivityIdRef.current = updated.id;
          savedActivityRef.current = updated;
          if (isNew) addToast('Activity created!', 'success');
          else if (editingMeta?.sync)
            addToast('Update published to your PLC.', 'success');
        }}
      />
      {shareWithPlcTarget && (
        <PlcShareTargetModal
          plcs={plcs}
          quizTitle={shareWithPlcTarget.title}
          onConfirm={async (plcId) => {
            try {
              await handleShareWithPlc(shareWithPlcTarget, plcId);
              const plcName =
                plcs.find((p) => p.id === plcId)?.name ?? 'your PLC';
              addToast(`Shared with ${plcName}.`, 'success');
              setShareWithPlcTarget(null);
            } catch (err) {
              logError('VideoActivityWidget.shareWithPlc', err, {
                plcId,
                activityId: shareWithPlcTarget.id,
              });
              throw err instanceof Error
                ? err
                : new Error('Share with PLC failed.');
            }
          }}
          onClose={() => setShareWithPlcTarget(null)}
        />
      )}
    </>
  );
};

function videoActivityItemView(config: VideoActivityConfig): string | null {
  return config.view === 'monitor' || config.view === 'results'
    ? config.selectedActivityId
    : null;
}

const VIDEO_ACTIVITY_LIBRARY_CONFIG = {
  view: 'manager',
  selectedActivityId: null,
  selectedActivityTitle: null,
  selectedActivityOwnerUid: null,
  resultsSessionId: null,
} satisfies Partial<VideoActivityConfig>;

export const VideoActivityWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) =>
  useInSubShare() ? (
    <SubShareVideoActivityWidget widget={widget} />
  ) : (
    <SharedBoardItemGate<SharedBoardVideoActivityPayload>
      widget={widget}
      kind="videoActivity"
      itemId={videoActivityItemView(widget.config as VideoActivityConfig)}
      ownerUid={(widget.config as VideoActivityConfig).selectedActivityOwnerUid}
      label="Video Activity"
      libraryConfig={VIDEO_ACTIVITY_LIBRARY_CONFIG}
      renderShared={(item, onCopied) => (
        <SharedBoardVideoActivityView item={item} onCopied={onCopied} />
      )}
      renderOwn={(own, local) => (
        <TeacherVideoActivityWidget widget={own} local={local} />
      )}
      renderUnavailable={(loading) => (
        <SharedBoardItemUnavailable
          label="Video Activity"
          loading={loading}
          title={(widget.config as VideoActivityConfig).selectedActivityTitle}
          ownerUid={
            (widget.config as VideoActivityConfig).selectedActivityOwnerUid
          }
        />
      )}
    />
  );
