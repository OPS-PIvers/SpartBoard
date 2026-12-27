import { Button } from '@/components/common/Button';
import { useConnectionsEnabled } from '@/hooks/useConnectionsEnabled';
import { useClaudeReview } from '@/hooks/useClaudeReview';
import React, { useCallback, useMemo, useState } from 'react';
import {
  CloudOff,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  LayoutGrid,
  LibraryBig,
  Pencil,
  QrCode,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type {
  ActivityWallConfig,
  ActivityWallLibraryEntry,
  ActivityWallSubmission,
  WidgetData,
} from '@/types';
import type { WallPlacement } from '@/components/activityWall/render';
import { ComposerSheet } from '@/components/activityWall/submission/ComposerSheet';
import {
  PostSubmitError,
  createPost,
  updatePost,
  type PostDraft,
} from '@/components/activityWall/submission/submitPost';
import {
  useBoardLinkedShareHostUid,
  useBoardLinkedShareId,
} from '@/context/boardLinkedShare';
import {
  useDashboardActions,
  useDashboardCanvasSelector,
  useDashboardCanvasStateGetter,
  useGlobalStyle,
  useIsActiveBoardReadOnly,
} from '@/context/dashboardCanvasStore';
import { followConnection } from '@/utils/connectionEngine';
import { hasConnectionTab } from '@/components/connections/connectionSummary';
import { usePublishWidgetShareLink } from '@/utils/widgetShareLinks';
import { copyText } from '@/utils/copyText';
import {
  useLinkedShareHost,
  useLinkedShareMemberName,
} from '@/hooks/useLinkedShareHost';
import { useAuth } from '@/context/useAuth';
import { useDialog } from '@/context/useDialog';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { getFontClass, hexToRgba } from '@/utils/styles';
import { pickReadableForeground } from '@/utils/collectionColor';
import { useActivityWallLibrary } from '@/hooks/useActivityWallLibrary';
import { WidgetLayout } from '@/components/widgets/WidgetLayout';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import {
  LayoutRouter,
  WALL_IMAGE_SIZE_LABEL,
  isWallImageSize,
  nextWallImageSize,
} from '@/components/activityWall/render';
import { visibleSubmissions } from '@/components/activityWall/render/scale';
import { requestAndExchangeAuthCode } from '@/utils/googleOAuthRefresh';
import {
  buildGalleryLink,
  buildStudentWallLink,
} from '@/utils/activityWallLinks';
import { WallEditorModal } from './editor/WallEditorModal';
import { LAYOUT_OPTIONS } from './editor/layoutOptions';
import { WallLibraryModal } from './WallLibraryModal';
import { ActivityWallManager } from './ActivityWallManager';
import { ModerationDrawer } from './ModerationDrawer';
import { ActivityWallShareModal } from './ShareModal';
import { useActivityWallSession } from './hooks/useActivityWallSession';
import { useActivityWallAssignments } from '@/hooks/useActivityWallAssignments';
import { classWallsOf } from '@/utils/activityWallAssign';
import { useAssignmentPageIntent } from '@/components/libraryPage/assignmentPageIntent';
import { useLinkedBoardActivityWall } from './hooks/useLinkedBoardActivityWall';
import {
  diffSharedWallEdit,
  saveSharedActivityWall,
  sharedWallClassLock,
} from './sharedWallEdit';
import { normalizeActivityWallLibraryEntry } from '@/utils/activityWallNormalize';
import { teacherPostTypes } from '@/utils/activityWallTypes';
import { useSubShareActivityWall } from './useSubShareActivityWall';
import { useLegacyActivityWallMigration } from './hooks/useLegacyActivityWallMigration';
import { tourAttr } from '@/config/tourAnchors';
import { isLightWindow } from '@/config/widgetAppearance';
import { useTourMaterialEditor } from '@/components/tours/tourMaterials';
import { ImportWizard } from '@/components/common/library/importer';
import { suggestDuplicateTitle } from '@/components/common/library/libraryDuplicate';
import { useLibraryDuplicate } from '@/components/common/library/useLibraryDuplicate';
import {
  completeImportHandoff,
  cancelImportHandoff,
  useImportHandoff,
} from '@/components/import/importHandoff';
import { createActivityWallImportAdapter } from './adapters/activityWallImportAdapter';
import { resolveActivityWallBuildingDefaults } from './buildingDefaults';
import { Select } from '@/components/common/Select';

const EMPTY_POSTS: ActivityWallSubmission[] = [];

const teacherLabel = (displayName: string | null, email: string | null) => {
  const name = displayName?.trim();
  if (name) return name;
  const handle = email?.split('@')[0]?.trim();
  if (handle) return handle;
  return 'Teacher';
};

const toolbarButtonClass =
  'inline-flex items-center justify-center rounded-lg border border-white/25 bg-white/10 text-white transition-colors hover:bg-white/20 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-40';

const TOOLBAR_COMPACT_WIDTH = 460;
const LIGHT_EMPTY_TONE = {
  iconClassName: 'text-slate-500',
  titleClassName: 'text-slate-800',
  subtitleClassName: 'text-slate-800',
};
const RESIZE_CORNER_CLEARANCE_PX = 28;

const layoutSketch = (entry: ActivityWallLibraryEntry): React.ReactNode =>
  LAYOUT_OPTIONS.find((option) => option.layout === entry.layout)?.sketch ??
  null;

export const ActivityWallWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const { updateWidget, addWidget, addToast, updateDashboard } =
    useDashboardActions();
  const getCanvasState = useDashboardCanvasStateGetter();
  const isActiveBoardReadOnly = useIsActiveBoardReadOnly();
  const { user, canAccessFeature, featurePermissions, selectedBuildings } =
    useAuth();
  const connectionsFlag = useConnectionsEnabled();
  const isOnBoard = useDashboardCanvasSelector(
    (s) =>
      connectionsFlag &&
      !!s.activeDashboard?.widgets.some((w) => w.id === widget.id)
  );
  const hasTab = useDashboardCanvasSelector(
    (s) =>
      connectionsFlag &&
      hasConnectionTab(
        s.activeDashboard?.connections,
        s.activeDashboard?.widgets ?? [],
        widget.id
      )
  );
  const { showConfirm } = useDialog();
  const claudeReview = useClaudeReview('activity_wall_activities');
  const canOfferAnonymousJoin = canAccessFeature('anonymous-join');
  const config = widget.config as ActivityWallConfig;
  const imageSize = isWallImageSize(config.imageSize)
    ? config.imageSize
    : 'medium';
  const globalStyle = useGlobalStyle();
  const fontClass = getFontClass(
    config.fontFamily ?? 'global',
    globalStyle.fontFamily
  );
  const emptyTone = isLightWindow(
    widget.backgroundColor,
    widget.transparency ?? globalStyle.windowTransparency
  )
    ? LIGHT_EMPTY_TONE
    : undefined;
  const cardColor = config.cardColor ?? '#0f172a';
  const cardStyle = useMemo(
    () => ({
      background: hexToRgba(cardColor, config.cardOpacity ?? 0.7),
      color: config.fontColor ?? pickReadableForeground(cardColor),
    }),
    [cardColor, config.cardOpacity, config.fontColor]
  );

  const shared = useSubShareActivityWall(config.activeActivityId);
  const inSubShare = shared.active;

  const {
    activities: entries,
    loading: libraryLoading,
    saveActivity,
    deleteActivity,
    clearActivityPosts,
    reorderActivities,
  } = useActivityWallLibrary(inSubShare ? undefined : user?.uid);

  const ownEntry = useMemo(
    () => entries.find((entry) => entry.id === config.activeActivityId) ?? null,
    [entries, config.activeActivityId]
  );

  const boardShareId = useBoardLinkedShareId();
  const stampedOwner = config.activeActivityOwnerUid ?? null;
  const recordedHostUid = useBoardLinkedShareHostUid();
  const liveHostUid = useLinkedShareHost(inSubShare ? null : boardShareId);
  const shareHostUid =
    inSubShare || !liveHostUid || recordedHostUid !== liveHostUid
      ? null
      : liveHostUid;
  const boardShareEntry =
    boardShareId && shareHostUid ? `${boardShareId}/${shareHostUid}` : null;
  const foreignOwnerUid =
    inSubShare || !boardShareId || ownEntry
      ? null
      : stampedOwner && stampedOwner !== user?.uid
        ? stampedOwner
        : !stampedOwner && shareHostUid !== user?.uid
          ? shareHostUid
          : null;
  const linked = useLinkedBoardActivityWall(
    foreignOwnerUid,
    config.activeActivityId ?? null,
    boardShareId,
    !isActiveBoardReadOnly
  );
  const inShare = inSubShare || linked.active;
  const canModerate = !inShare || linked.moderating;
  const ownerName = useLinkedShareMemberName(
    linked.active ? boardShareId : null,
    linked.active ? foreignOwnerUid : null
  );
  const canEditLinked =
    linked.active &&
    !isActiveBoardReadOnly &&
    !!foreignOwnerUid &&
    !!boardShareId;
  const [sharedEditBase, setSharedEditBase] =
    useState<ActivityWallLibraryEntry | null>(null);
  const saveLinkedEdit = useCallback(
    async (next: ActivityWallLibraryEntry) => {
      if (!sharedEditBase || !foreignOwnerUid || !boardShareId || !user) return;
      const diff = diffSharedWallEdit(
        normalizeActivityWallLibraryEntry(sharedEditBase.id, sharedEditBase),
        next,
        user.uid
      );
      if (Object.keys(diff.changes).length === 0 && !diff.myClassIds) return;
      await saveSharedActivityWall({
        shareId: boardShareId,
        ownerUid: foreignOwnerUid,
        activityId: sharedEditBase.id,
        ...diff,
      });
    },
    [boardShareId, foreignOwnerUid, sharedEditBase, user]
  );

  const activeEntry: ActivityWallLibraryEntry | null = inSubShare
    ? shared.entry
    : linked.active
      ? linked.entry
      : ownEntry;

  const [editorEntry, setEditorEntry] = useState<
    ActivityWallLibraryEntry | null | undefined
  >(undefined);
  const [newWallFolderId, setNewWallFolderId] = useState<string | null>(null);
  const createWall = (folderId: string | null = null) => {
    setNewWallFolderId(folderId);
    setEditorEntry(null);
  };
  const handleEditEntry = (entry: ActivityWallLibraryEntry) => {
    claudeReview.markReviewed(entry);
    setEditorEntry(entry);
  };
  useTourMaterialEditor(widget.id, 'activity-wall', editorEntry?.id, (id) => {
    const entry = entries.find((e) => e.id === id);
    if (entry) setEditorEntry(entry);
  });
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [moderationOpen, setModerationOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [connectingDrive, setConnectingDrive] = useState(false);
  const [composer, setComposer] = useState<
    | { kind: 'create'; placement: WallPlacement }
    | { kind: 'edit'; post: ActivityWallSubmission }
    | null
  >(null);
  const [composerBusy, setComposerBusy] = useState(false);
  const [composerProgress, setComposerProgress] = useState<number | null>(null);
  const [composerError, setComposerError] = useState<string | null>(null);

  const clearLegacyActivities = useCallback(
    (widgetId: string) =>
      updateWidget(widgetId, { config: { activities: [] } }),
    [updateWidget]
  );

  useLegacyActivityWallMigration({
    uid: inSubShare ? undefined : user?.uid,
    config,
    widgetId: widget.id,
    libraryLoading,
    libraryCount: entries.length,
    saveActivity,
    clearLegacyActivities,
    addToast,
  });

  const { assignments: wallAssignments, loading: wallAssignmentsLoading } =
    useActivityWallAssignments(inShare ? undefined : user?.uid);
  const classWalls = useMemo(
    () => (activeEntry ? classWallsOf(wallAssignments, activeEntry.id) : []),
    [activeEntry, wallAssignments]
  );
  const activeClassWall =
    classWalls.find((a) => a.id === config.activeClassWallId) ?? null;

  const {
    sessionId,
    session: ownSession,
    submissions: ownSubmissions,
    pendingCount: ownPendingCount,
    driveSync,
    latestShareCode,
    latestShareId,
    approve: ownApprove,
    reject: ownReject,
    deletePost: ownDeletePost,
    movePost: ownMovePost,
    pinPost: ownPinPost,
    editPost: ownEditPost,
    setAcceptingResponses,
    setStudentsCanSeePosts,
    setTimelineDatesHidden,
  } = useActivityWallSession(
    inShare ? undefined : user?.uid,
    activeEntry,
    saveActivity,
    boardShareEntry,
    { classWall: activeClassWall, assignments: wallAssignments }
  );
  const session = inSubShare
    ? shared.session
    : linked.active
      ? linked.session
      : ownSession;
  const shownSubmissions = inSubShare
    ? (config.subSharePosts ?? EMPTY_POSTS)
    : linked.active
      ? linked.posts
      : ownSubmissions;
  const submissions = linked.moderating ? linked.posts : ownSubmissions;
  const pendingCount = linked.moderating
    ? linked.pendingCount
    : ownPendingCount;
  const { approve, reject, deletePost, movePost, pinPost, editPost } =
    linked.moderating
      ? linked.actions
      : {
          approve: ownApprove,
          reject: ownReject,
          deletePost: ownDeletePost,
          movePost: ownMovePost,
          pinPost: ownPinPost,
          editPost: ownEditPost,
        };

  const isOpenWall = activeClassWall
    ? activeClassWall.status === 'active'
    : activeEntry?.acceptingResponses !== false;
  const isVisibleWall = activeEntry?.studentsCanSeePosts !== false;
  const visibleCount = visibleSubmissions(shownSubmissions, 'widget').length;

  const studentUrl = useMemo(() => {
    if (!sessionId || !activeEntry) return '';
    return buildStudentWallLink(
      window.location.origin,
      sessionId,
      activeEntry.allowGuests ?? false
    );
  }, [activeEntry, sessionId]);

  const galleryUrl = useMemo(() => {
    if (latestShareCode)
      return `${window.location.origin}/r/${latestShareCode}`;
    if (latestShareId)
      return buildGalleryLink(window.location.origin, latestShareId);
    return '';
  }, [latestShareCode, latestShareId]);

  const setActiveEntry = useCallback(
    (entryId: string | null) => {
      updateWidget(
        widget.id,
        {
          config: {
            activeActivityId: entryId,
            activeActivityOwnerUid: entryId ? (user?.uid ?? null) : null,
            libraryOverWallId: null,
            activeClassWallId: null,
          },
        },
        { pickItem: true }
      );
    },
    [updateWidget, user?.uid, widget.id]
  );

  const libraryDialog = isActiveBoardReadOnly;
  const openLibrary = useCallback(() => {
    if (libraryDialog) {
      setLibraryOpen(true);
    } else {
      updateWidget(widget.id, {
        config: { libraryOverWallId: config.activeActivityId ?? null },
      });
    }
  }, [config.activeActivityId, libraryDialog, updateWidget, widget.id]);

  const showLibraryFace =
    !inShare &&
    ((!!config.activeActivityId &&
      config.libraryOverWallId === config.activeActivityId) ||
      (!foreignOwnerUid &&
        (!config.activeActivityId || (!libraryLoading && !activeEntry))));

  useAssignmentPageIntent({
    assignments: wallAssignments,
    loading: wallAssignmentsLoading || libraryLoading,
    open: (a) => {
      if (!entries.some((e) => e.id === a.activityId)) return false;
      updateWidget(
        widget.id,
        {
          config: {
            activeActivityId: a.activityId,
            activeActivityOwnerUid: user?.uid ?? null,
            libraryOverWallId: null,
            activeClassWallId: a.wallMode === 'per-class' ? a.id : null,
          },
        },
        { pickItem: true }
      );
      return true;
    },
    onPage: !showLibraryFace && !!activeEntry,
  });

  const importHandoff = useImportHandoff(widget.id);
  const wallImportAdapter = useMemo(
    () =>
      createActivityWallImportAdapter({
        defaults: resolveActivityWallBuildingDefaults(
          featurePermissions,
          selectedBuildings
        ),
        save: async (entry) => {
          await saveActivity(entry);
          setActiveEntry(entry.id);
        },
      }),
    [featurePermissions, selectedBuildings, saveActivity, setActiveEntry]
  );

  const toggleOpenClosed = useCallback(() => {
    if (!activeEntry) return;
    void setAcceptingResponses(!isOpenWall).catch((err) => {
      console.error('[ActivityWall] Failed to toggle wall state:', err);
      addToast('Could not change the wall state.', 'error');
    });
  }, [activeEntry, addToast, isOpenWall, setAcceptingResponses]);

  const toggleVisibleHidden = useCallback(() => {
    if (!activeEntry) return;
    void setStudentsCanSeePosts(!isVisibleWall).catch((err) => {
      console.error('[ActivityWall] Failed to toggle wall visibility:', err);
      addToast('Could not change who can see posts.', 'error');
    });
  }, [activeEntry, addToast, isVisibleWall, setStudentsCanSeePosts]);

  const composerSession = useMemo(
    () =>
      session && composer?.kind === 'create'
        ? {
            ...session,
            allowedTypes: teacherPostTypes(session, linked.moderating),
          }
        : session,
    [session, linked.moderating, composer?.kind]
  );

  const openTeacherComposer = useCallback((placement: WallPlacement = {}) => {
    setComposerError(null);
    setComposer({ kind: 'create', placement });
  }, []);

  const openTeacherEdit = useCallback(
    (submissionId: string) => {
      const post = submissions.find((entry) => entry.id === submissionId);
      if (!post) return;
      setComposerError(null);
      setComposer({ kind: 'edit', post });
    },
    [submissions]
  );

  const closeComposer = useCallback(() => {
    setComposer(null);
    setComposerProgress(null);
  }, []);

  const submitTeacherPost = useCallback(
    async (draft: PostDraft, placement: WallPlacement) => {
      if (!composer || !session || !user || composerBusy) return;
      setComposerBusy(true);
      setComposerError(null);
      try {
        if (composer.kind === 'edit') {
          const editDraft =
            linked.moderating && composer.post.type === 'link'
              ? { ...draft, url: composer.post.content }
              : draft;
          await updatePost(session, composer.post.id, editDraft, placement, {
            currentContent: composer.post.content,
          });
          addToast('Post updated.', 'success');
        } else {
          await createPost({
            session,
            uid: user.uid,
            isGuest: false,
            participantLabel: teacherLabel(user.displayName, user.email),
            myPosts: [],
            draft,
            placement,
            onProgress: setComposerProgress,
            author: 'teacher',
          });
          addToast('Posted to the wall.', 'success');
        }
        closeComposer();
      } catch (err) {
        console.error('[ActivityWall] Teacher post failed:', err);
        setComposerError(
          err instanceof PostSubmitError
            ? err.message
            : 'Could not save the post. Please try again.'
        );
      } finally {
        setComposerBusy(false);
      }
    },
    [
      addToast,
      closeComposer,
      composer,
      composerBusy,
      linked.moderating,
      session,
      user,
    ]
  );

  const copyStudentLink = useCallback(async () => {
    if (!studentUrl) return;
    if (await copyText(studentUrl)) {
      addToast('Student link copied!', 'success');
    } else {
      addToast('Could not copy link. Please copy manually.', 'error');
      setShareOpen(true);
    }
  }, [addToast, studentUrl]);

  const connectionsOn = connectionsFlag && isOnBoard;
  usePublishWidgetShareLink(
    widget.id,
    connectionsOn && studentUrl ? studentUrl : undefined
  );

  const spawnQrWidget = useCallback(() => {
    if (!studentUrl) return;
    const qrId = crypto.randomUUID();
    addWidget('qr', {
      id: qrId,
      w: 200,
      h: 250,
      config: { url: studentUrl, showUrl: false },
    });
    if (connectionsOn) {
      updateDashboard({
        connections: [
          ...(getCanvasState().activeDashboard?.connections ?? []),
          followConnection(widget.id, qrId),
        ],
      });
    }
    addToast('QR sticker added to board.', 'success');
  }, [
    addToast,
    addWidget,
    connectionsOn,
    getCanvasState,
    studentUrl,
    updateDashboard,
    widget.id,
  ]);

  const wallDuplicate = useLibraryDuplicate({
    duplicate: async (entry: ActivityWallLibraryEntry) => {
      const now = Date.now();
      const copy = {
        ...entry,
        id: crypto.randomUUID(),
        title: suggestDuplicateTitle(entry.title || 'Untitled wall'),
        createdAt: now,
        updatedAt: now,
      };
      await saveActivity(copy);
      return copy;
    },
    addToast,
    errorMessage: 'Could not duplicate the wall.',
    onError: (err) =>
      console.error('[ActivityWall] Failed to duplicate wall:', err),
  });

  const removeWall = useCallback(
    async (entryId: string) => {
      await deleteActivity(entryId);
      if (config.activeActivityId === entryId) setActiveEntry(null);
    },
    [config.activeActivityId, deleteActivity, setActiveEntry]
  );

  const openWallOnBoard = (entryId: string) => {
    const open = () => {
      setActiveEntry(entryId);
      setLibraryOpen(false);
    };
    const entry = entries.find((e) => e.id === entryId);
    if (entry) claudeReview.whenReviewed(entry, open, 'Open anyway');
    else open();
  };
  const wallBadgesFor = (entry: ActivityWallLibraryEntry) => {
    const review = claudeReview.badge(entry, () => handleEditEntry(entry));
    return review ? [review] : [];
  };
  const confirmDelete = (message: string) =>
    showConfirm(message, {
      title: 'Delete',
      variant: 'danger',
      confirmLabel: 'Delete',
    });

  const connectDrive = useCallback(async () => {
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as
      string | undefined;
    if (!clientId) {
      addToast('Google Drive sign-in is not configured.', 'error');
      return;
    }
    setConnectingDrive(true);
    try {
      const outcome = await requestAndExchangeAuthCode(
        clientId,
        user?.email ?? undefined
      );
      if (outcome.kind === 'success') {
        addToast(
          'Google Drive connected. Photos will sync shortly.',
          'success'
        );
      } else if (outcome.kind !== 'cancelled') {
        addToast('Could not connect Google Drive.', 'error');
      }
    } finally {
      setConnectingDrive(false);
    }
  }, [addToast, user?.email]);

  const driveIssues = driveSync.failed + driveSync.lost;

  const compactToolbar = widget.w < TOOLBAR_COMPACT_WIDTH;

  const iconButtonSize = {
    width: 'min(28px, 7.5cqmin)',
    height: 'min(28px, 7.5cqmin)',
  };

  const secondaryActions: {
    label: string;
    icon: LucideIcon;
    run: () => void;
    disabled: boolean;
    tourAttrs: ReturnType<typeof tourAttr>;
  }[] = [
    ...(canOfferAnonymousJoin
      ? [
          {
            label: 'Copy student link',
            icon: Copy,
            run: () => void copyStudentLink(),
            disabled: false,
            tourAttrs: tourAttr(
              'activity-wall.copy-link',
              widget.id,
              widget.type
            ),
          },
          {
            label: 'Add join QR to board',
            icon: QrCode,
            run: spawnQrWidget,
            disabled: isActiveBoardReadOnly,
            tourAttrs: tourAttr('activity-wall.add-qr', widget.id, widget.type),
          },
        ]
      : []),
    {
      label: 'Share',
      icon: Share2,
      run: () => setShareOpen(true),
      disabled: false,
      tourAttrs: tourAttr('activity-wall.share', widget.id, widget.type),
    },
    ...(studentUrl
      ? [
          {
            label: 'Open student view',
            icon: ExternalLink,
            run: () => window.open(studentUrl, '_blank', 'noopener'),
            disabled: false,
            tourAttrs: tourAttr(
              'activity-wall.open-student-view',
              widget.id,
              widget.type
            ),
          },
        ]
      : []),
    {
      label: `Image size: ${WALL_IMAGE_SIZE_LABEL[imageSize]}`,
      icon: ImageIcon,
      run: () =>
        updateWidget(widget.id, {
          config: { ...config, imageSize: nextWallImageSize(imageSize) },
        }),
      disabled: isActiveBoardReadOnly,
      tourAttrs: tourAttr('activity-wall.image-size', widget.id, widget.type),
    },
    {
      label: 'Open wall library',
      icon: LibraryBig,
      run: openLibrary,
      disabled: false,
      tourAttrs: tourAttr('activity-wall.library', widget.id, widget.type),
    },
  ];

  const moderateButton = activeEntry?.moderationEnabled && (
    <button
      type="button"
      {...tourAttr('activity-wall.moderate', widget.id, widget.type)}
      onClick={() => setModerationOpen(true)}
      aria-label={`Moderate posts, ${pendingCount} pending`}
      className={`${toolbarButtonClass} relative`}
      style={{ ...iconButtonSize, marginRight: 'min(4px, 1.2cqmin)' }}
    >
      <ShieldCheck style={{ width: '60%', height: '60%' }} />
      {pendingCount > 0 && (
        <span
          className="absolute rounded-full bg-rose-500 font-black text-white"
          style={{
            right: 'max(-4px, -1.2cqmin)',
            top: 'max(-4px, -1.2cqmin)',
            fontSize: 'calc(min(9px, 2.8cqmin) * var(--widget-text-scale, 1))',
            padding: '0 min(4px, 1.2cqmin)',
          }}
        >
          {pendingCount}
        </span>
      )}
    </button>
  );

  const header = activeEntry && (
    <div
      className="flex items-center justify-between border-b border-white/15 bg-slate-900/70 backdrop-blur-xs"
      style={{
        paddingBlock: 'min(8px, 2cqmin)',
        paddingLeft: 'min(10px, 2.5cqmin)',
        paddingRight: connectionsOn && hasTab ? 40 : RESIZE_CORNER_CLEARANCE_PX,
        gap: 'min(8px, 2cqmin)',
      }}
    >
      <div
        className="flex min-w-0 items-center"
        style={{ gap: 'min(8px, 2cqmin)' }}
      >
        <span
          className="shrink-0 text-slate-200"
          style={{ width: 'min(28px, 8cqmin)', height: 'min(20px, 6cqmin)' }}
        >
          {layoutSketch(activeEntry)}
        </span>
        <h2
          className="truncate font-black uppercase tracking-wide text-slate-100"
          style={{
            fontSize: 'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {activeEntry.title || 'Untitled wall'}
        </h2>
        {classWalls.length > 0 && (
          <Select
            anchor={tourAttr(
              'activity-wall.class-wall',
              widget.id,
              widget.type
            )}
            aria-label="Class wall"
            size="scaled"
            look="dark"
            scaledFontSize="calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))"
            className="w-auto min-w-0 shrink"
            value={activeClassWall?.id ?? ''}
            onChange={(value) =>
              updateWidget(widget.id, {
                config: { activeClassWallId: value || null },
              })
            }
            options={[
              { value: '', label: 'Shared wall' },
              ...classWalls.map((a) => ({
                value: a.id,
                label: `${a.className ?? 'Class wall'}${a.status === 'active' ? '' : ' · Closed'}`,
              })),
            ]}
          />
        )}
        {ownerName && (
          <span
            className="min-w-0 shrink-2 truncate font-semibold text-slate-300"
            style={{
              fontSize:
                'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            Shared by {ownerName}
          </span>
        )}
      </div>

      {/* Every control here writes the teacher's wall or launches for them. */}
      {linked.moderating && moderateButton}
      {!inShare && (
        <div
          className="flex shrink-0 items-center"
          style={{ gap: 'min(6px, 1.6cqmin)' }}
        >
          <button
            type="button"
            {...tourAttr('activity-wall.toggle-open', widget.id, widget.type)}
            onClick={toggleOpenClosed}
            disabled={isActiveBoardReadOnly}
            aria-pressed={isOpenWall}
            className={`rounded-full font-black uppercase tracking-wider transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-40 ${
              isOpenWall
                ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                : 'bg-slate-600 text-slate-100 hover:bg-slate-500'
            }`}
            style={{
              padding: 'min(4px, 1.2cqmin) min(10px, 2.6cqmin)',
              fontSize:
                'calc(min(10px, 3.2cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {isOpenWall ? 'Open' : 'Closed'}
          </button>

          <button
            type="button"
            {...tourAttr('activity-wall.visibility', widget.id, widget.type)}
            onClick={toggleVisibleHidden}
            disabled={isActiveBoardReadOnly}
            aria-pressed={isVisibleWall}
            aria-label={
              isVisibleWall
                ? 'Posts visible to students. Hide posts from students'
                : 'Posts hidden from students. Show posts to students'
            }
            className={`rounded-full font-black uppercase tracking-wider transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-40 ${
              isVisibleWall
                ? 'bg-sky-700 text-white hover:bg-sky-800'
                : 'bg-slate-600 text-slate-100 hover:bg-slate-500'
            }`}
            style={{
              padding: 'min(4px, 1.2cqmin) min(10px, 2.6cqmin)',
              fontSize:
                'calc(min(10px, 3.2cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {isVisibleWall ? 'Visible' : 'Hidden'}
          </button>

          {moderateButton}

          {compactToolbar ? (
            <OverflowMenu
              items={secondaryActions.map((action) => ({
                label: action.label,
                icon: action.icon,
                disabled: action.disabled,
                onClick: action.run,
                anchor: action.tourAttrs,
              }))}
              ariaLabel="More wall actions"
              triggerAnchor={tourAttr(
                'activity-wall.more-actions',
                widget.id,
                widget.type
              )}
              triggerClassName={toolbarButtonClass}
              triggerStyle={iconButtonSize}
              iconStyle={{ width: '55%', height: '55%' }}
              destructiveLast={false}
            />
          ) : (
            secondaryActions.map((action) => (
              <button
                key={action.label}
                type="button"
                {...action.tourAttrs}
                onClick={action.run}
                disabled={action.disabled}
                aria-label={action.label}
                className={toolbarButtonClass}
                style={iconButtonSize}
              >
                <action.icon style={{ width: '55%', height: '55%' }} />
              </button>
            ))
          )}
        </div>
      )}
      {canEditLinked && linked.editEntry && (
        <button
          type="button"
          {...tourAttr('activity-wall.edit-shared', widget.id, widget.type)}
          onClick={() => setSharedEditBase(linked.editEntry)}
          aria-label="Edit wall"
          title="Edit wall"
          className={`${toolbarButtonClass} shrink-0`}
          style={iconButtonSize}
        >
          <Pencil style={{ width: '55%', height: '55%' }} />
        </button>
      )}
    </div>
  );

  const driveBanner = activeEntry &&
    (driveIssues > 0 || driveSync.needsConsent > 0) && (
      <div
        className="flex items-center justify-between border-b border-amber-400/40 bg-amber-500/15 text-amber-100"
        style={{
          padding: 'min(6px, 1.6cqmin) min(10px, 2.5cqmin)',
          gap: 'min(8px, 2cqmin)',
          fontSize: 'calc(min(11px, 3.4cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        <span
          className="flex min-w-0 items-center"
          style={{ gap: 'min(6px, 1.6cqmin)' }}
        >
          <CloudOff
            aria-hidden="true"
            style={{ width: 'min(14px, 4cqmin)', height: 'min(14px, 4cqmin)' }}
          />
          <span className="truncate">
            {driveSync.needsConsent > 0
              ? `${driveSync.needsConsent} upload${driveSync.needsConsent === 1 ? '' : 's'} waiting on Google Drive access.`
              : `${driveIssues} upload${driveIssues === 1 ? '' : 's'} did not reach Drive.`}
          </span>
        </span>
        {driveSync.needsConsent > 0 && (
          <button
            type="button"
            {...tourAttr('activity-wall.connect-drive', widget.id, widget.type)}
            onClick={() => void connectDrive()}
            disabled={connectingDrive}
            className="shrink-0 rounded-lg bg-amber-400 font-bold text-amber-950 transition-colors hover:bg-amber-300 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-50"
            style={{
              padding: 'min(3px, 1cqmin) min(8px, 2cqmin)',
              fontSize:
                'calc(min(10px, 3.2cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            Connect Google Drive
          </button>
        )}
      </div>
    );

  const body = !activeEntry ? (
    inSubShare ? (
      <ScaledEmptyState
        {...emptyTone}
        icon={LayoutGrid}
        title="No wall"
        subtitle="This wall did not come along with the share."
      />
    ) : (
      <ScaledEmptyState
        {...emptyTone}
        icon={LayoutGrid}
        title="Choose a wall"
        subtitle="Open the library to pick or create an Activity Wall."
        action={
          <Button
            type="button"
            {...tourAttr(
              'activity-wall.empty-open-library',
              widget.id,
              widget.type
            )}
            onClick={openLibrary}
            textCase="sentence"
            size="sm"
            style={{
              padding: 'min(8px, 2cqmin) min(14px, 3.4cqmin)',
              fontSize:
                'calc(min(12px, 3.8cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            Open library
          </Button>
        }
      />
    )
  ) : inSubShare && visibleCount === 0 ? (
    <ScaledEmptyState
      {...emptyTone}
      icon={LayoutGrid}
      title="No posts"
      subtitle="This wall had no approved posts when your teacher shared it."
    />
  ) : !canModerate && visibleCount === 0 ? (
    <ScaledEmptyState {...emptyTone} icon={LayoutGrid} title="No posts yet" />
  ) : visibleCount === 0 ? (
    <ScaledEmptyState
      {...emptyTone}
      icon={LayoutGrid}
      title={
        pendingCount > 0
          ? `${pendingCount} post${pendingCount === 1 ? '' : 's'} waiting for review`
          : 'No posts yet'
      }
      subtitle={
        pendingCount > 0
          ? 'Approve them to show them on the board.'
          : isOpenWall
            ? 'Share the student link to start collecting posts.'
            : 'This wall is closed. Reopen it to collect posts.'
      }
      action={
        pendingCount > 0 ? (
          <Button
            type="button"
            {...tourAttr('activity-wall.review-posts', widget.id, widget.type)}
            onClick={() => setModerationOpen(true)}
            textCase="sentence"
            size="sm"
            style={{
              padding: 'min(8px, 2cqmin) min(14px, 3.4cqmin)',
              fontSize:
                'calc(min(12px, 3.8cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            Review posts
          </Button>
        ) : undefined
      }
    />
  ) : (
    session && (
      <div data-pii="" className={`h-full w-full ${fontClass}`}>
        <LayoutRouter
          session={session}
          submissions={shownSubmissions}
          mode="widget"
          showNames={activeEntry.showNames ?? false}
          imageSize={imageSize}
          cardStyle={cardStyle}
          onApprove={canModerate ? (id) => void approve(id) : undefined}
          onReject={canModerate ? (id) => void reject(id) : undefined}
          onDelete={canModerate ? (id) => void deletePost(id) : undefined}
          onPin={
            canModerate ? (id, pinned) => void pinPost(id, pinned) : undefined
          }
          onMove={
            canModerate ? (id, patch) => void movePost(id, patch) : undefined
          }
          onEdit={canModerate ? openTeacherEdit : undefined}
          tourWidgetId={widget.id}
          onToggleTimelineDates={
            inShare || isActiveBoardReadOnly
              ? undefined
              : (hidden) =>
                  void setTimelineDatesHidden(hidden).catch((err) => {
                    console.error(
                      '[ActivityWall] Failed to toggle dates:',
                      err
                    );
                    addToast('Could not change the dates.', 'error');
                  })
          }
          onAddAt={
            !canModerate || isActiveBoardReadOnly
              ? undefined
              : openTeacherComposer
          }
        />
      </div>
    )
  );

  return (
    <>
      {showLibraryFace ? (
        <WidgetLayout
          padding="p-0"
          contentClassName="flex-1 min-h-0"
          content={
            <ActivityWallManager
              widget={widget}
              uid={user?.uid}
              entries={entries}
              loading={libraryLoading}
              activeEntryId={config.activeActivityId ?? null}
              readOnly={isActiveBoardReadOnly}
              onOpenOnBoard={openWallOnBoard}
              onCreate={createWall}
              onEdit={handleEditEntry}
              badgesFor={wallBadgesFor}
              onDuplicate={wallDuplicate.duplicate}
              onDelete={removeWall}
              onClearPosts={clearActivityPosts}
              onReorder={reorderActivities}
              onConfigChange={(updates) =>
                updateWidget(widget.id, { config: updates })
              }
              addToast={addToast}
              confirm={confirmDelete}
              onSave={saveActivity}
            />
          }
        />
      ) : (
        <WidgetLayout
          padding="p-0"
          content={
            <div className="flex h-full w-full flex-col overflow-hidden">
              {header}
              {driveBanner}
              <div className="min-h-0 flex-1">{body}</div>
            </div>
          }
        />
      )}

      {!inShare && importHandoff?.target === 'activityWall' && (
        <ImportWizard
          key={importHandoff.id}
          isOpen
          onClose={() => cancelImportHandoff(widget.id)}
          adapter={wallImportAdapter}
          initialSource={importHandoff.source}
          onSaved={(title) => {
            addToast(`“${title}” imported.`, 'success');
            completeImportHandoff(widget.id);
          }}
        />
      )}

      {!inShare && editorEntry !== undefined && (
        <WallEditorModal
          open
          entry={editorEntry}
          newFolderId={newWallFolderId}
          widgetId={widget.id}
          widgetType={widget.type}
          onClose={() => setEditorEntry(undefined)}
          onSaved={(entry) => {
            setEditorEntry(undefined);
            setActiveEntry(entry.id);
            setLibraryOpen(false);
          }}
        />
      )}

      {canEditLinked && sharedEditBase && (
        <WallEditorModal
          open
          entry={sharedEditBase}
          widgetId={widget.id}
          widgetType={widget.type}
          onClose={() => setSharedEditBase(null)}
          onSaved={() => setSharedEditBase(null)}
          save={saveLinkedEdit}
          classLock={sharedWallClassLock(sharedEditBase, user?.uid ?? '')}
        />
      )}

      {!inShare && libraryDialog && (
        <WallLibraryModal
          open={libraryOpen}
          onClose={() => setLibraryOpen(false)}
          uid={user?.uid}
          entries={entries}
          activeEntryId={config.activeActivityId ?? null}
          readOnly={isActiveBoardReadOnly}
          onOpenOnBoard={openWallOnBoard}
          onCreate={() => createWall()}
          onEdit={handleEditEntry}
          badgesFor={wallBadgesFor}
          onDuplicate={wallDuplicate.duplicate}
          onDelete={removeWall}
          onClearPosts={clearActivityPosts}
          addToast={addToast}
          confirm={confirmDelete}
        />
      )}

      {canModerate && composer && composerSession && (
        <ComposerSheet
          key={composer.kind === 'edit' ? composer.post.id : 'create'}
          session={composerSession}
          placement={
            composer.kind === 'create' ? composer.placement : undefined
          }
          editing={composer.kind === 'edit' ? composer.post : undefined}
          onSubmit={(draft, placement) =>
            void submitTeacherPost(draft, placement)
          }
          onClose={closeComposer}
          busy={composerBusy}
          progress={composerProgress}
          error={composerError}
        />
      )}

      {canModerate && (
        <ModerationDrawer
          open={moderationOpen}
          onClose={() => setModerationOpen(false)}
          submissions={submissions}
          onApprove={(id) => void approve(id)}
          onReject={(id) => void reject(id)}
          onDelete={(id) => void deletePost(id)}
          onPin={(id, pinned) => void pinPost(id, pinned)}
          onEdit={(id, changes) => void editPost(id, changes)}
          sessionId={inShare ? null : sessionId}
        />
      )}

      {!inShare && (
        <ActivityWallShareModal
          key={`${activeEntry?.id ?? 'none'}:${shareOpen}`}
          isOpen={shareOpen}
          onClose={() => setShareOpen(false)}
          entry={activeEntry}
          sessionId={sessionId}
          teacherUid={user?.uid ?? null}
          teacherEmail={user?.email ?? null}
          studentUrl={studentUrl}
          existingGalleryUrl={galleryUrl || undefined}
          onAddQr={
            canOfferAnonymousJoin && !isActiveBoardReadOnly
              ? spawnQrWidget
              : undefined
          }
        />
      )}
    </>
  );
};
