import { useAssignmentPageIntent } from '@/components/libraryPage/assignmentPageIntent';
import { useBulkPublishRequest } from '@/hooks/useBulkPublishRequest';
import { copyLinkWithToast } from '@/hooks/useCopyShortLink';
import { useConnectionsEnabled } from '@/hooks/useConnectionsEnabled';
import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  useLayoutEffect,
  useMemo,
  useEffectEvent,
} from 'react';
import { miniAppResultsOn, publishMiniAppScores } from '@/utils/miniAppResults';
import { createPortal } from 'react-dom';
import { useDashboard } from '@/context/useDashboard';
import { useSetAssignmentTargets } from '@/hooks/useSetAssignmentTargets';
import { miniAppLifecycle } from './utils/miniAppClassLifecycle';
import {
  AssignmentMode,
  MiniAppItem,
  MiniAppConfig,
  MiniAppAssignment,
  WidgetComponentProps,
} from '@/types';
import {
  LayoutGrid,
  Save,
  X,
  Link2,
  BarChart3,
  Bookmark,
  QrCode,
} from 'lucide-react';
import { Z_INDEX } from '@/config/zIndex';
import { logError } from '@/utils/logError';

import { WidgetLayout } from '../WidgetLayout';
import { useAuth } from '@/context/useAuth';
import { followConnection, followerIds } from '@/utils/connectionEngine';
import { hasConnectionTab } from '@/components/connections/connectionSummary';
import { useMiniAppSessionTeacher } from '@/hooks/useMiniAppSession';
import { useMiniAppAssignments } from '@/hooks/useMiniAppAssignments';
import { collection, doc, setDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';

import { mapLegacyClassIdsToRosterIds } from '@/utils/resolveAssignmentTargets';

import { MiniAppEditorModal } from './components/MiniAppEditorModal';

import { MiniAppAssignmentMonitor } from './components/MiniAppAssignmentMonitor';
import { MiniAppManager } from './components/MiniAppManager';
import { AssignmentClassesModal } from '@/components/common/library/AssignmentClassesModal';
import { PublishScoresModal } from '@/components/common/library/PublishScoresModal';
import {
  assignmentCount,
  runBulkPublish,
  sharedVisibility,
} from '@/components/common/library/assigned/bulkPublish';
import { SaveAsWidgetModal } from './components/SaveAsWidgetModal';

import { useMiniAppSync } from './hooks/useMiniAppSync';
import { useMiniAppLibrary } from './hooks/useMiniAppLibrary';
import { MiniAppRunningBar } from './components/MiniAppRunningBar';
import { useMiniAppAssignFlow } from './useMiniAppAssignFlow';
import { useDialog } from '@/context/useDialog';
import { useSavedWidgets } from '@/context/useSavedWidgets';
import { ImportWizard } from '@/components/common/library/importer';
import {
  completeImportHandoff,
  takeImportHandoff,
  useImportHandoff,
} from '@/components/import/importHandoff';
import { type MiniAppImportData } from './adapters/miniAppImportAdapter';
import type { LibraryTab } from '@/components/common/library/types';
import { useInSubShare } from '@/hooks/useShareContent';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { useClaudeReview } from '@/hooks/useClaudeReview';
import { tourTypeAttr } from '@/config/tourAnchors';
import { withoutClaudeReview } from '@/utils/claudeReview';

import {
  sandboxMiniAppWrite,
  useMiniAppKeeper,
  useSandboxedMiniApps,
} from '@/hooks/useTourSandboxed';

import { useTourMaterialEditor } from '@/components/tours/tourMaterials';
import { stampSubmitCheck } from '@/utils/miniAppSubmitCheck';
import { useMiniAppHtml } from '@/hooks/useMiniAppHtml';
import { useMiniAppHtmlStore } from '@/hooks/useMiniAppHtmlStore';
import { MiniAppHtmlGate } from '@/components/miniApp/MiniAppHtmlGate';
import { injectStorageShim } from '@/utils/miniAppHelper';
import { Spinner } from '@/components/common/Spinner';

// --- MAIN WIDGET COMPONENT ---
export const MiniAppWidget: React.FC<WidgetComponentProps> = ({
  widget,
  isStudentView,
}) => {
  const {
    updateWidget,
    addToast,
    rosters,
    addWidget,
    selectedWidgetId,
    isActiveBoardReadOnly,
    activeDashboard,
    updateDashboard,
  } = useDashboard();
  const { user, getAssignmentMode, canAccessFeature } = useAuth();
  const connectionsOn = useConnectionsEnabled();
  const assignmentMode: AssignmentMode = getAssignmentMode('miniApp');
  const resultsOn = miniAppResultsOn(canAccessFeature, assignmentMode);
  const { showConfirm } = useDialog();
  const claudeReview = useClaudeReview('miniapps');
  const { saveSavedWidget } = useSavedWidgets();
  const config = (widget.config ?? {}) as MiniAppConfig;
  const activeApp = config.activeApp ?? null;
  const activeHtml = useMiniAppHtml(activeApp);
  const activeRaw = activeHtml.status === 'ready' ? activeHtml.html : '';
  const activeDoc = useMemo(() => injectStorageShim(activeRaw), [activeRaw]);
  const storeHtml = useMiniAppHtmlStore();

  const sessionTeacher = useMiniAppSessionTeacher();
  const { createSession } = sessionTeacher;

  // A substitute's own library and assignment archive have no place on the
  // teacher's board, so neither listener opens in a share.
  const inShare = useInSubShare();
  const {
    library: realLibrary,
    globalLibrary,
    loaded: libraryLoaded,
  } = useMiniAppSync(addToast, !inShare);
  // A tour's sandbox adds its own apps and keeps its writes in memory.
  const library = useSandboxedMiniApps(realLibrary);
  useMiniAppKeeper(async (app) => {
    if (!user) return;
    await setDoc(doc(db, 'users', user.uid, 'miniapps', app.id), app);
  });
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const [managerTab, setManagerTab] = useState<LibraryTab>('library');
  const [showImportWizard, setShowImportWizard] = useState(false);
  const importHandoff = useImportHandoff(widget.id);
  const miniAppHandoff =
    importHandoff?.target === 'miniApp' ? importHandoff : null;
  const closeImportWizard = () => {
    if (miniAppHandoff) takeImportHandoff(widget.id);
    setShowImportWizard(false);
  };
  const miniApps = useMiniAppLibrary({ library, realLibrary, addToast });
  const appDuplicate = miniApps.appDuplicate;

  // Per-teacher MiniApp assignment archive — populates the In Progress /
  // Archive tabs. Lives in `/users/{uid}/miniapp_assignments/`.
  const archive = useMiniAppAssignments(inShare ? undefined : user?.uid);
  const {
    assignments,
    loading: assignmentsLoading,
    createAssignment,
    endAssignment,
    reactivateAssignment,
    deleteAssignment,
    setAssignmentClasses,
  } = archive;
  // Older submissions assignments stay reachable after Mini Apps turn view-only.
  const activeAppHasSubmissions =
    !!activeApp &&
    assignments.some((a) => a.appId === activeApp.id && a.mode !== 'view-only');
  const { setAssignmentTargets: setTargets } = useSetAssignmentTargets();
  const uid = user?.uid;
  // ASSIGNED_TAB.md D21: the whole-run writes the Assigned tab's class actions drive.
  const classLifecycle = useMemo(
    () =>
      uid
        ? miniAppLifecycle(uid, {
            endAssignment,
            reactivateAssignment,
            setAssignmentTargets: setTargets,
          })
        : null,
    [uid, endAssignment, reactivateAssignment, setTargets]
  );
  const assignedTabOn =
    canAccessFeature('assignment-page') || canAccessFeature('assigned-tab');
  const [editingClasses, setEditingClasses] =
    useState<MiniAppAssignment | null>(null);
  const [monitoring, setMonitoring] = useState<{
    assignment: MiniAppAssignment;
    view: 'monitor' | 'results';
  } | null>(null);
  const [publishingScores, setPublishingScores] =
    useState<MiniAppAssignment | null>(null);
  const [bulkPublishing, setBulkPublishing] = useState<
    MiniAppAssignment[] | null
  >(null);
  const bulkPublish = useBulkPublishRequest(setBulkPublishing);

  const assign = useMiniAppAssignFlow({
    archive,
    onEditAssignment: setEditingClasses,
    sessionTeacher,
    whenReviewed: claudeReview.whenReviewed,
    // Prefer unified roster memory; fall back to the legacy ClassLink-sourcedId map.
    rememberedRosterIds: (appId) => {
      const ids = config.lastRosterIdsByAppId?.[appId] ?? [];
      return ids.length > 0
        ? ids
        : mapLegacyClassIdsToRosterIds(
            config.lastClassIdsByAppId?.[appId],
            rosters
          );
    },
    rememberRosters: (appId, rosterIds) => {
      const next: Record<string, string[]> = {
        ...(config.lastRosterIdsByAppId ?? {}),
      };
      if (rosterIds.length > 0) next[appId] = rosterIds;
      else delete next[appId];
      updateWidget(widget.id, {
        config: { ...config, lastRosterIdsByAppId: next },
      });
    },
    onAssigned: () => {
      if (assignedTabOn) setManagerTab('active');
    },
  });
  const handleOpenAssign = assign.openAssign;
  const handleOpenAssignments = assign.openAssignments;
  const [editingApp, setEditingApp] = useState<MiniAppItem | null>(null);

  // Unsaved paste state: shown as an overlay when activeAppUnsaved is true
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [pendingSaveTitle, setPendingSaveTitle] = useState('');

  // "Save as Widget" — surface the active mini app as a one-tap shortcut in
  // the user's dock + Widget Library. Distinct from `showSaveForm` (which
  // saves an unsaved-paste app to the user's Mini App library).
  const [showSaveAsWidget, setShowSaveAsWidget] = useState(false);
  const [isSavingAsWidget, setIsSavingAsWidget] = useState(false);

  const handleSaveAsWidget = useCallback(
    async (values: { title: string; icon: string; color: string }) => {
      if (!activeApp) return;
      setIsSavingAsWidget(true);
      try {
        await saveSavedWidget({
          widgetType: 'miniApp',
          title: values.title,
          icon: values.icon,
          color: values.color,
          pinnedToDock: true,
          // Snapshot the mini app so the saved widget keeps working even if
          // the original library entry is renamed or deleted. Keep the
          // original `title` on the MiniAppItem so the assignment flow,
          // session names, and the in-widget chrome still show the app's
          // real name — `values.title` is the *widget shortcut* label, not
          // the mini app's name.
          config: {
            activeApp: {
              id: activeApp.id,
              title: activeApp.title,
              html: activeApp.html,
              ...(activeApp.htmlFile ? { htmlFile: activeApp.htmlFile } : {}),
              createdAt: activeApp.createdAt,
            },
          },
        });
        addToast(`"${values.title}" added to your dock!`, 'success');
        setShowSaveAsWidget(false);
      } catch (err) {
        console.error('[MiniAppWidget] Failed to save as widget', err);
        addToast('Failed to save widget', 'error');
      } finally {
        setIsSavingAsWidget(false);
      }
    },
    [activeApp, saveSavedWidget, addToast]
  );

  // --- FLOATING TOOLBAR ANCHORING ---
  // The running-mode action toolbar lives in a portal under <body> so it
  // never overlaps the iframe content (the old hover-revealed buttons sat
  // on top of the app). Pattern copied from EmbedWidget — same rect-tracking
  // observers, but no hover gating: the toolbar is always visible while a
  // mini app is running because hover doesn't reliably fire on touch.
  const runningContentRef = useRef<HTMLDivElement | null>(null);
  const [widgetEl, setWidgetEl] = useState<HTMLElement | null>(null);
  const [widgetRect, setWidgetRect] = useState<DOMRect | null>(null);

  useEffect(() => {
    const el =
      runningContentRef.current?.closest<HTMLElement>(
        `[data-widget-id="${widget.id}"]`
      ) ?? null;
    setWidgetEl(el);
    if (el) setWidgetRect(el.getBoundingClientRect());
  }, [widget.id, activeApp]);

  const updateWidgetRect = useCallback(() => {
    if (!widgetEl) return;
    setWidgetRect(widgetEl.getBoundingClientRect());
  }, [widgetEl]);

  useEffect(() => {
    if (!widgetEl) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- DOM measurement of the widget rect
    updateWidgetRect();

    // Coalesce all rect updates into one per animation frame. DraggableWindow
    // updates inline `transform`/`left`/`top` on every pointermove during
    // drag, which would otherwise trigger a synchronous getBoundingClientRect
    // + setState + re-render at pointer rate.
    let rafId: number | null = null;
    const scheduleUpdate = () => {
      if (rafId != null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        updateWidgetRect();
      });
    };

    const resizeObserver = new ResizeObserver(scheduleUpdate);
    resizeObserver.observe(widgetEl);

    const mutationObserver = new MutationObserver(scheduleUpdate);
    mutationObserver.observe(widgetEl, {
      attributes: true,
      attributeFilter: ['style'],
    });

    window.addEventListener('scroll', scheduleUpdate, true);
    window.addEventListener('resize', scheduleUpdate);

    return () => {
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener('scroll', scheduleUpdate, true);
      window.removeEventListener('resize', scheduleUpdate);
      if (rafId != null) window.cancelAnimationFrame(rafId);
    };
  }, [widgetEl, updateWidgetRect]);

  // --- QR SHARE ---
  // Tap the QR icon to one-shot create a view-only share session and spawn
  // a QR-code widget pre-loaded with the student URL. Always view-only,
  // regardless of the widget's admin-configured assignmentMode — the QR
  // flow is inherently a "students view on iPads" use case.
  const [isCreatingQrShare, setIsCreatingQrShare] = useState(false);
  const latestBoardRef = useRef(activeDashboard);
  const mountedRef = useRef(true);
  useLayoutEffect(() => {
    latestBoardRef.current = activeDashboard;
  });
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleCreateQrShare = useCallback(async () => {
    if (!user) {
      addToast('Sign in to create a share link', 'info');
      return;
    }
    if (!activeApp) return;
    if (isCreatingQrShare) return;
    setIsCreatingQrShare(true);
    const startBoardId = latestBoardRef.current?.id;
    try {
      const sessionId = await createSession(activeApp, user.uid, '', {
        mode: 'view-only',
      });
      // Mirror into the per-teacher archive so this share appears in the
      // Shared tab and can be renamed / ended / reactivated later from the
      // library UI. Matches the handleConfirmAssign flow above. Failures
      // here are non-fatal — the session itself still exists.
      try {
        await createAssignment({
          sessionId,
          app: { id: activeApp.id, title: activeApp.title },
          assignmentName: '',
          mode: 'view-only',
        });
      } catch (archiveErr) {
        console.warn(
          '[MiniAppWidget] Failed to archive QR share assignment',
          archiveErr
        );
      }
      const url = `${window.location.origin}/miniapp/${sessionId}`;
      // Read after the awaits, so a connection made meanwhile isn't dropped.
      const latestBoard = latestBoardRef.current;
      const widgets = latestBoard?.widgets ?? [];
      const connections = latestBoard?.connections;
      // With Connections, a QR that Follows this app gets the new link instead of adding another.
      // Only while this app's board is still the one on screen, so another board's connections are never replaced.
      const linked =
        connectionsOn &&
        mountedRef.current &&
        !!startBoardId &&
        latestBoard?.id === startBoardId &&
        widgets.some((w) => w.id === widget.id);
      const linkedQrs = linked
        ? followerIds(connections, widgets, widget.id).filter(
            (id) => widgets.find((w) => w.id === id)?.type === 'qr'
          )
        : [];
      if (linkedQrs.length > 0) {
        linkedQrs.forEach((id) => updateWidget(id, { config: { url } }));
      } else {
        const qrId = crypto.randomUUID();
        addWidget('qr', { id: qrId, config: { url, showUrl: true } });
        if (linked) {
          updateDashboard({
            connections: [
              ...(connections ?? []),
              followConnection(widget.id, qrId),
            ],
          });
        }
      }
      addToast('Share link ready — students can scan the QR code', 'success');
    } catch (err) {
      console.error('[MiniAppWidget] Failed to create QR share', err);
      addToast('Could not create share link', 'error');
    } finally {
      setIsCreatingQrShare(false);
    }
  }, [
    user,
    activeApp,
    isCreatingQrShare,
    createSession,
    createAssignment,
    addWidget,
    addToast,
    connectionsOn,
    updateDashboard,
    updateWidget,
    widget.id,
  ]);

  // --- HANDLERS ---

  const handleRun = (app: MiniAppItem) => {
    updateWidget(widget.id, {
      config: { ...config, activeApp: app },
    });
  };

  const handleCloseActive = () => {
    updateWidget(widget.id, {
      config: { ...config, activeApp: null, activeAppUnsaved: false },
    });
  };

  const pasteSaveOn = canAccessFeature('mini-app-paste-save');

  const savePastedApp = async (title: string, toast: string) => {
    if (!user || !activeApp) return;
    try {
      const id = activeApp.id;
      const appsRef = collection(db, 'users', user.uid, 'miniapps');
      const appData: MiniAppItem = await storeHtml(
        stampSubmitCheck({
          id,
          title,
          html: activeApp.html,
          createdAt: activeApp.createdAt,
          order:
            library.length > 0
              ? library.reduce((min, a) => Math.min(min, a.order ?? 0), 0) - 1
              : 0,
        })
      );
      if (!sandboxMiniAppWrite(appData, realLibrary))
        await setDoc(doc(appsRef, id), appData);
      // Clear unsaved flag and update title
      updateWidget(widget.id, {
        config: {
          ...config,
          activeApp: appData.htmlFile
            ? { ...activeApp, title, html: '', htmlFile: appData.htmlFile }
            : { ...activeApp, title },
          activeAppUnsaved: false,
        },
      });
      setShowSaveForm(false);
      setPendingSaveTitle('');
      addToast(toast, 'success');
    } catch (err) {
      console.error(err);
      addToast(
        pasteSaveOn
          ? "Couldn't save this app to your library. Select Save to library to try again."
          : 'Failed to save app',
        'error'
      );
    }
  };

  const handleSavePasted = () => {
    if (!activeApp) return;
    const title =
      pendingSaveTitle.trim() || (activeApp.title ?? 'Untitled App');
    void savePastedApp(title, `"${title}" saved to library!`);
  };

  // A pasted app saves itself once the library has loaded, so it lands at the top.
  const autoSaveId =
    pasteSaveOn &&
    config.activeAppUnsaved &&
    activeApp &&
    libraryLoaded &&
    user &&
    !isStudentView &&
    !isActiveBoardReadOnly &&
    !inShare
      ? activeApp.id
      : null;
  const autoSavedIdRef = useRef<string | null>(null);
  const autoSavePasted = useEffectEvent(() => {
    if (!activeApp) return;
    if (library.some((a) => a.id === activeApp.id)) {
      updateWidget(widget.id, {
        config: { ...config, activeAppUnsaved: false },
      });
      return;
    }
    const title = activeApp.title || 'Untitled App';
    void savePastedApp(title, `"${title}" added to your library`);
  });
  useEffect(() => {
    if (!autoSaveId || autoSavedIdRef.current === autoSaveId) return;
    autoSavedIdRef.current = autoSaveId;
    autoSavePasted();
  }, [autoSaveId]);

  const handleCreate = () => {
    setEditingApp(miniApps.newApp());
  };

  const handleEdit = (app: MiniAppItem) => {
    claudeReview.markReviewed(app);
    setEditingApp(withoutClaudeReview({ ...app }));
  };
  // A live tour can open one of the teacher's apps in the editor.
  useTourMaterialEditor(widget.id, 'mini-app', editingApp?.id, (id) => {
    const app = library.find((a) => a.id === id);
    if (app) setEditingApp(withoutClaudeReview({ ...app }));
  });

  const appDelete = miniApps.appDelete;
  const shareOn = !inShare;

  // Archive / In Progress handlers ─────────────────────────────────────────
  const handleArchiveCopyUrl = useCallback(
    async (assignment: MiniAppAssignment) => {
      const url = `${window.location.origin}/miniapp/${assignment.sessionId}`;
      await copyLinkWithToast(url, addToast, {
        success: 'Link copied to clipboard',
        failure: `Link: ${url}`,
        failureType: 'info',
      });
    },
    [addToast]
  );

  const handleArchiveEnd = useCallback(
    async (assignment: MiniAppAssignment) => {
      // Branch all of the user-visible copy on the assignment's frozen mode.
      // For view-only shares "submit" is the wrong verb (no submissions are
      // collected) and "Assignment" is the wrong noun (it's a tracked link).
      const isViewOnlyAssignment = assignment.mode === 'view-only';
      const confirmed = await showConfirm(
        isViewOnlyAssignment
          ? `End "${assignment.assignmentName}"? The link will stop working.`
          : `End "${assignment.assignmentName}"? Students will no longer be able to submit.`,
        {
          title: isViewOnlyAssignment ? 'End share' : 'End Assignment',
          variant: 'danger',
          confirmLabel: 'End',
        }
      );
      if (!confirmed) return;
      try {
        await endAssignment(assignment.id);
        addToast(
          isViewOnlyAssignment ? 'Share ended' : 'Assignment ended',
          'info'
        );
      } catch (err) {
        console.error(err);
        addToast(
          isViewOnlyAssignment
            ? 'Failed to end share'
            : 'Failed to end assignment',
          'error'
        );
      }
    },
    [endAssignment, showConfirm, addToast]
  );

  const handleArchiveReactivate = useCallback(
    async (assignment: MiniAppAssignment) => {
      try {
        await reactivateAssignment(assignment.id);
        addToast('Share reactivated', 'success');
      } catch (err) {
        console.error(err);
        addToast('Failed to reactivate share', 'error');
      }
    },
    [reactivateAssignment, addToast]
  );

  const handleArchiveDelete = useCallback(
    async (assignment: MiniAppAssignment) => {
      const confirmed = await showConfirm(
        `Delete "${assignment.assignmentName}" from the archive?`,
        {
          title: 'Delete Assignment',
          variant: 'danger',
          confirmLabel: 'Delete',
        }
      );
      if (!confirmed) return;
      try {
        await deleteAssignment(assignment.id);
        addToast('Assignment deleted', 'info');
      } catch (err) {
        console.error(err);
        addToast('Failed to delete assignment', 'error');
      }
    },
    [deleteAssignment, showConfirm, addToast]
  );

  const importAdapter = miniApps.importAdapter;

  const handleImportSaved = useCallback(() => {
    addToast('Mini-apps imported', 'success');
  }, [addToast]);

  // Library page (LIBRARY_PAGE.md L2): opens one assignment's page in this widget.
  useAssignmentPageIntent({
    assignments,
    loading: assignmentsLoading,
    open: (assignment, results) => {
      if (!canAccessFeature('mini-app-results')) return false;
      setMonitoring({ assignment, view: results ? 'results' : 'monitor' });
      return true;
    },
    onPage: monitoring != null,
  });

  const editClassesModal = editingClasses && (
    <AssignmentClassesModal
      rosters={rosters}
      assignment={editingClasses}
      onClose={() => setEditingClasses(null)}
      onSave={async (edit) => {
        try {
          await setAssignmentClasses(editingClasses.id, edit);
        } catch (err) {
          logError('MiniAppWidget.editClasses', err, {
            assignmentId: editingClasses.id,
          });
          addToast("Couldn't save classes.", 'error');
          throw err;
        }
      }}
    />
  );

  // --- RENDER: RUNNING MODE ---
  if (activeApp) {
    const canAuthor = !isActiveBoardReadOnly;
    const runningBar =
      pasteSaveOn && !isStudentView ? (
        <MiniAppRunningBar
          title={activeApp.title}
          assignLabel="Assign"
          onLibrary={inShare ? undefined : handleCloseActive}
          onSave={
            config.activeAppUnsaved && canAuthor
              ? () => {
                  setPendingSaveTitle(
                    activeApp.title !== 'Untitled App' ? activeApp.title : ''
                  );
                  setShowSaveForm(true);
                }
              : undefined
          }
          onAssign={
            canAuthor && assignmentMode !== 'view-only'
              ? () => handleOpenAssign(activeApp)
              : undefined
          }
          onAssignments={
            canAuthor &&
            (assignmentMode !== 'view-only' || activeAppHasSubmissions)
              ? () => handleOpenAssignments(activeApp)
              : undefined
          }
          onQrShare={
            canAuthor && user ? () => void handleCreateQrShare() : undefined
          }
          qrBusy={isCreatingQrShare}
          onSaveAsWidget={
            canAuthor && user && !config.activeAppUnsaved
              ? () => setShowSaveAsWidget(true)
              : undefined
          }
        />
      ) : null;
    return (
      <WidgetLayout
        padding="p-0"
        content={
          <div
            ref={runningContentRef}
            className="w-full h-full flex flex-col relative overflow-hidden"
          >
            {!isStudentView &&
              !pasteSaveOn &&
              widgetRect &&
              !widget.minimized &&
              !widget.flipped &&
              // Mirror the DraggableWindow chrome: only show the floating
              // toolbar while this widget is the selected one. Avoids leaving
              // an orphaned action bar floating below an unfocused widget.
              selectedWidgetId === widget.id &&
              // Hide the action bar while a running-mode dialog is open over the widget.
              !assign.busy &&
              !showSaveAsWidget &&
              !showSaveForm &&
              typeof document !== 'undefined' &&
              // allow-popover: widget action bar, not an anchored panel
              createPortal(
                (() => {
                  // Smart flip: render above the widget when there isn't room
                  // below. The toolbar is single-row (no flex-wrap) — labels
                  // are dropped instead of wrapping when the widget gets
                  // narrow, so 48px is a tight upper bound.
                  const TOOLBAR_GAP = 8;
                  const ESTIMATED_TOOLBAR_HEIGHT = 48;
                  const flipAbove =
                    widgetRect.bottom + ESTIMATED_TOOLBAR_HEIGHT + TOOLBAR_GAP >
                    window.innerHeight;
                  // Show button labels only when the widget is wide enough
                  // to fit them. The toolbar's width tracks the widget
                  // (`width: widgetRect.width`), so gating on viewport-based
                  // `sm:` would let labels render-then-overflow on a narrow
                  // widget on a wide screen. 480px clears all five labeled
                  // buttons (Assign / Assignments / QR Share / Save as Widget
                  // / Library) at default sizing without horizontal clipping;
                  // narrower widgets fall back to icons-only.
                  const showLabels = widgetRect.width >= 480;
                  const labelStyle: React.CSSProperties = {
                    display: showLabels ? 'inline' : 'none',
                  };
                  // The toolbar is portaled to document.body, so it lives
                  // outside the widget's container query context. Mirror the
                  // `min(Xpx, Ycqmin)` cqmin-cap pattern used inside the
                  // widget by computing a `cqmin` unit in JS from widgetRect
                  // and applying caps at the same px values as the original
                  // Tailwind utilities. At the default 500×600 widget size
                  // every value matches its Tailwind original; small widgets
                  // scale down proportionally.
                  // Floor at 1 so a zero `widgetRect` (before the
                  // ResizeObserver fires) doesn't collapse every size to 0
                  // and render an invisible toolbar.
                  const cqmin =
                    Math.max(Math.min(widgetRect.width, widgetRect.height), 1) /
                    100;
                  // Round to whole pixels so `gap` / `height` / `padding` /
                  // `fontSize` don't pick up hairline sub-pixel differences
                  // across display densities. The original Tailwind utilities
                  // always produced integer pixel values.
                  const px = (cap: number, factor: number) =>
                    Math.round(Math.min(cap, cqmin * factor));
                  const sz = {
                    barGap: px(6, 1.5),
                    barPaddingX: px(8, 2),
                    barPaddingY: px(6, 1.5),
                    buttonGap: px(6, 1.5),
                    buttonHeight: px(32, 8),
                    buttonPaddingX: px(12, 3),
                    badgePaddingX: px(8, 2),
                    fontXs: px(12, 4.5),
                    fontBadge: px(10, 3.5),
                    icon: px(14, 4),
                    dividerHeight: px(20, 5),
                    dividerMarginX: px(2, 0.5),
                  };
                  const iconStyle: React.CSSProperties = {
                    width: sz.icon,
                    height: sz.icon,
                  };
                  const buttonBaseStyle: React.CSSProperties = {
                    height: sz.buttonHeight,
                    paddingLeft: sz.buttonPaddingX,
                    paddingRight: sz.buttonPaddingX,
                    gap: sz.buttonGap,
                    fontSize: `calc(${sz.fontXs}px * var(--widget-text-scale, 1))`,
                  };
                  return (
                    <div
                      data-settings-exclude
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        position: 'fixed',
                        left: widgetRect.left,
                        width: widgetRect.width,
                        top: flipAbove
                          ? widgetRect.top - TOOLBAR_GAP
                          : widgetRect.bottom + TOOLBAR_GAP,
                        transform: flipAbove ? 'translateY(-100%)' : undefined,
                        zIndex: Z_INDEX.widgetActionBar,
                        display: 'flex',
                        justifyContent: 'center',
                        pointerEvents: 'none',
                      }}
                    >
                      <div
                        className="flex items-center bg-white/90 backdrop-blur-md border border-slate-200/60 shadow-lg rounded-xl max-w-full"
                        style={{
                          pointerEvents: 'auto',
                          gap: sz.barGap,
                          paddingLeft: sz.barPaddingX,
                          paddingRight: sz.barPaddingX,
                          paddingTop: sz.barPaddingY,
                          paddingBottom: sz.barPaddingY,
                        }}
                      >
                        {/* Left group: Assign / Assignments — hidden in
                            view-only mode (these are submission-tracking
                            flows that don't apply), and on a read-only board,
                            where a substitute or viewer pressing Assign would
                            open a session under their own account (D8). */}
                        {(assignmentMode !== 'view-only' ||
                          activeAppHasSubmissions) &&
                          !isActiveBoardReadOnly && (
                            <>
                              {assignmentMode !== 'view-only' && (
                                <button
                                  onClick={() => handleOpenAssign(activeApp)}
                                  className="bg-indigo-600 hover:bg-indigo-500 text-white flex items-center font-black uppercase tracking-widest transition-colors rounded-lg shadow-xs"
                                  style={buttonBaseStyle}
                                  title="Assign (copy student link)"
                                  {...tourTypeAttr(
                                    'mini-app.toolbar-student-link',
                                    'miniApp'
                                  )}
                                >
                                  <Link2 style={iconStyle} />
                                  <span style={labelStyle}>Assign</span>
                                </button>
                              )}
                              <button
                                onClick={() => handleOpenAssignments(activeApp)}
                                className="bg-white hover:bg-slate-50 text-slate-700 flex items-center font-black uppercase tracking-widest transition-colors rounded-lg shadow-xs border border-slate-200/60"
                                style={buttonBaseStyle}
                                title="View assignments"
                                {...tourTypeAttr(
                                  'mini-app.toolbar-sessions',
                                  'miniApp'
                                )}
                              >
                                <BarChart3 style={iconStyle} />
                                <span style={labelStyle}>Assignments</span>
                              </button>
                              <div
                                className="bg-slate-200/80"
                                style={{
                                  width: 1,
                                  height: sz.dividerHeight,
                                  marginLeft: sz.dividerMarginX,
                                  marginRight: sz.dividerMarginX,
                                }}
                              />
                            </>
                          )}

                        {/* Right group: QR Share + Save-as-Widget + Library
                            (or Unsaved + Save when activeAppUnsaved). */}
                        {/* Substitute / view-only boards hide every active-
                            app authoring affordance below. Save to library,
                            QR Share (which adds a NEW widget to the board),
                            and Save as Widget all alter the teacher's
                            content. The active app itself still runs and the
                            "Back to library" button (further down) stays. */}
                        {config.activeAppUnsaved && !isActiveBoardReadOnly && (
                          <>
                            <div
                              className="bg-red-500 text-white font-black uppercase tracking-tighter rounded-lg shadow-xs animate-pulse flex items-center justify-center border border-red-400"
                              style={{
                                height: sz.buttonHeight,
                                paddingLeft: sz.badgePaddingX,
                                paddingRight: sz.badgePaddingX,
                                fontSize: `calc(${sz.fontBadge}px * var(--widget-text-scale, 1))`,
                              }}
                            >
                              Unsaved
                            </div>
                            <button
                              onClick={() => {
                                setPendingSaveTitle(
                                  activeApp.title !== 'Untitled App'
                                    ? activeApp.title
                                    : ''
                                );
                                setShowSaveForm(true);
                              }}
                              className="bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg uppercase tracking-wider flex items-center shadow-xs border border-indigo-500 font-black transition-colors"
                              style={buttonBaseStyle}
                              title="Save to library"
                              {...tourTypeAttr(
                                'mini-app.toolbar-save',
                                'miniApp'
                              )}
                            >
                              <Save style={iconStyle} />
                              <span style={labelStyle}>Save</span>
                            </button>
                          </>
                        )}
                        {!isActiveBoardReadOnly && (
                          <button
                            onClick={() => void handleCreateQrShare()}
                            disabled={isCreatingQrShare || !user}
                            className="bg-white hover:bg-slate-50 text-slate-700 rounded-lg uppercase tracking-wider flex items-center shadow-xs border border-slate-200/60 font-black transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                            style={buttonBaseStyle}
                            title="Share via QR — drops a QR-code widget that students can scan"
                            {...tourTypeAttr('mini-app.toolbar-qr', 'miniApp')}
                          >
                            {isCreatingQrShare ? (
                              <Spinner size="ml" style={iconStyle} />
                            ) : (
                              <QrCode style={iconStyle} />
                            )}
                            <span style={labelStyle}>QR Share</span>
                          </button>
                        )}
                        {!config.activeAppUnsaved &&
                          user &&
                          !isActiveBoardReadOnly && (
                            <button
                              onClick={() => setShowSaveAsWidget(true)}
                              className="bg-white hover:bg-slate-50 text-slate-700 rounded-lg uppercase tracking-wider flex items-center shadow-xs border border-slate-200/60 font-black transition-colors"
                              style={buttonBaseStyle}
                              title="Save as widget — pin this mini app to your dock"
                              {...tourTypeAttr(
                                'mini-app.toolbar-save-as-widget',
                                'miniApp'
                              )}
                            >
                              <Bookmark style={iconStyle} />
                              <span style={labelStyle}>Save as Widget</span>
                            </button>
                          )}
                        {/* Back to library would land the substitute in their
                            own mini-app library, on the teacher's board. */}
                        {!inShare && (
                          <button
                            onClick={handleCloseActive}
                            className="bg-white hover:bg-slate-50 text-slate-700 rounded-lg uppercase tracking-wider flex items-center shadow-xs border border-slate-200/60 font-black transition-colors"
                            style={buttonBaseStyle}
                            title="Back to library"
                            {...tourTypeAttr(
                              'mini-app.toolbar-library',
                              'miniApp'
                            )}
                          >
                            <LayoutGrid style={iconStyle} />
                            <span style={labelStyle}>Library</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })(),
                document.body
              )}
            {runningBar}
            <div className="flex-1 min-h-0 w-full flex flex-col bg-white">
              <MiniAppHtmlGate state={activeHtml}>
                {() => (
                  <iframe
                    ref={iframeRef}
                    srcDoc={activeDoc}
                    className="flex-1 min-h-0 w-full border-none bg-white" // Keep bg-white for iframe content visibility
                    // No allow-same-origin: untrusted app html + srcDoc would inherit the parent's origin (DOM/localStorage access); the init/result protocol is postMessage-only.
                    sandbox="allow-scripts allow-forms allow-popups allow-modals"
                    title={activeApp.title}
                  />
                )}
              </MiniAppHtmlGate>
            </div>
            {/* Save-to-library overlay (shown when user pastes HTML and hasn't saved yet) */}
            {showSaveForm && (
              <div
                className="absolute inset-0 z-20 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center animate-in fade-in duration-150"
                style={{ padding: 'min(16px, 4cqmin)' }}
              >
                <div
                  className="bg-white rounded-2xl shadow-2xl w-full max-w-xs flex flex-col animate-in zoom-in-95 duration-150"
                  style={{
                    padding: 'min(20px, 5cqmin)',
                    gap: 'min(12px, 3cqmin)',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <h4
                      className="font-black text-slate-800 uppercase tracking-tight flex items-center"
                      style={{
                        fontSize:
                          'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
                        gap: 'min(6px, 1.5cqmin)',
                      }}
                    >
                      <Save
                        className="text-indigo-500"
                        style={{
                          width: 'min(14px, 4.5cqmin)',
                          height: 'min(14px, 4.5cqmin)',
                        }}
                      />
                      Save to Library
                    </h4>
                    <button
                      onClick={() => setShowSaveForm(false)}
                      className="rounded-lg hover:bg-slate-100 text-slate-400"
                      style={{ padding: 'min(4px, 1cqmin)' }}
                      aria-label="Cancel save"
                      {...tourTypeAttr('mini-app.save-cancel', 'miniApp')}
                    >
                      <X
                        style={{
                          width: 'min(14px, 4.5cqmin)',
                          height: 'min(14px, 4.5cqmin)',
                        }}
                      />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={pendingSaveTitle}
                    onChange={(e) => setPendingSaveTitle(e.target.value)}
                    placeholder="App title…"
                    autoFocus
                    {...tourTypeAttr('mini-app.save-title', 'miniApp')}
                    className="w-full bg-slate-100 rounded-xl font-bold text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                    style={{
                      paddingLeft: 'min(12px, 3cqmin)',
                      paddingRight: 'min(12px, 3cqmin)',
                      paddingTop: 'min(8px, 2cqmin)',
                      paddingBottom: 'min(8px, 2cqmin)',
                      fontSize:
                        'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSavePasted();
                      if (e.key === 'Escape') setShowSaveForm(false);
                    }}
                  />
                  <button
                    onClick={handleSavePasted}
                    {...tourTypeAttr('mini-app.save-app', 'miniApp')}
                    className="w-full bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-black uppercase tracking-widest shadow-md transition-all flex items-center justify-center active:scale-95"
                    style={{
                      paddingTop: 'min(10px, 2.5cqmin)',
                      paddingBottom: 'min(10px, 2.5cqmin)',
                      fontSize:
                        'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
                      gap: 'min(6px, 1.5cqmin)',
                    }}
                  >
                    <Save
                      style={{
                        width: 'min(14px, 4.5cqmin)',
                        height: 'min(14px, 4.5cqmin)',
                      }}
                    />{' '}
                    Save App
                  </button>
                </div>
              </div>
            )}
            {!isStudentView && assign.dialog}
            {editClassesModal}
            {/* Save-as-Widget modal — conditional render so each open is a
                fresh mount with state derived from `activeApp.title`. */}
            {!isStudentView && activeApp && showSaveAsWidget && (
              <SaveAsWidgetModal
                defaultTitle={activeApp.title}
                isSaving={isSavingAsWidget}
                onSave={(values) => void handleSaveAsWidget(values)}
                onClose={() => setShowSaveAsWidget(false)}
              />
            )}
          </div>
        }
      />
    );
  }

  // --- RENDER: LIBRARY MODE ---
  // In a share this would be the substitute's own library, not the teacher's.
  if (inShare) {
    return (
      <ScaledEmptyState
        icon={LayoutGrid}
        title="No mini app"
        subtitle="This widget had no app open when it was shared."
      />
    );
  }

  return (
    <>
      {/* Editor Modal (rendered as sibling — always mounted, controlled by isOpen) */}
      <MiniAppEditorModal
        isOpen={!!editingApp}
        app={editingApp}
        folders={editingApp ? miniApps.folders : undefined}
        folderId={editingApp?.folderId ?? null}
        onFolderChange={
          editingApp
            ? (folderId) => void miniApps.moveToFolder(editingApp.id, folderId)
            : undefined
        }
        onClose={() => setEditingApp(null)}
        onSave={miniApps.saveApp}
        resultsOn={resultsOn}
      />
      {/* Import wizard (Wave 2 shared primitive) */}
      {importAdapter && (
        <ImportWizard<MiniAppImportData>
          key={miniAppHandoff?.id ?? 'import'}
          isOpen={showImportWizard || !!miniAppHandoff}
          onClose={closeImportWizard}
          initialSource={miniAppHandoff?.source}
          adapter={importAdapter}
          onSaved={() => {
            if (miniAppHandoff) completeImportHandoff(widget.id);
            handleImportSaved();
          }}
        />
      )}
      <WidgetLayout
        padding="p-0"
        content={
          <div className="relative flex flex-col w-full h-full min-h-0">
            <MiniAppManager
              userId={user?.uid}
              clearsConnectionTab={
                connectionsOn &&
                hasConnectionTab(
                  activeDashboard?.connections,
                  activeDashboard?.widgets ?? [],
                  widget.id
                )
              }
              tab={managerTab}
              onTabChange={setManagerTab}
              personalLibrary={library}
              globalLibrary={globalLibrary}
              assignments={assignments}
              assignmentsLoading={assignmentsLoading}
              onCreate={handleCreate}
              onEdit={handleEdit}
              onDelete={appDelete.deleteOne}
              onBulkDelete={appDelete.deleteMany}
              folderDeleteActions={appDelete.folderActions(library)}
              onDuplicate={(app) => {
                if (user) void appDuplicate.duplicate(app);
              }}
              isDuplicating={appDuplicate.isDuplicating}
              onShare={shareOn ? (app) => void miniApps.share(app) : undefined}
              onRun={handleRun}
              onAssign={handleOpenAssign}
              badgesFor={(app) => {
                const review = claudeReview.badge(app, () => handleEdit(app));
                return review ? [review] : [];
              }}
              onShowAssignments={handleOpenAssignments}
              onReorder={miniApps.reorder}
              onSaveGlobalToLibrary={(app) =>
                void miniApps.saveGlobalToLibrary(app)
              }
              savingGlobalId={miniApps.savingGlobalId}
              onImport={() => setShowImportWizard(true)}
              onExport={miniApps.exportLibrary}
              onArchiveCopyUrl={(a) => void handleArchiveCopyUrl(a)}
              onArchiveEnd={(a) => void handleArchiveEnd(a)}
              onArchiveReactivate={(a) => void handleArchiveReactivate(a)}
              onArchiveDelete={(a) => void handleArchiveDelete(a)}
              onArchiveDeleteMany={async (list) => {
                const results = await Promise.allSettled(
                  list.map((a) => deleteAssignment(a.id))
                );
                return results.filter((r) => r.status === 'rejected').length;
              }}
              onArchiveEditClasses={setEditingClasses}
              onArchivePublishScores={
                canAccessFeature('mini-app-results')
                  ? setPublishingScores
                  : undefined
              }
              onArchivePublishMany={
                canAccessFeature('mini-app-results')
                  ? bulkPublish.request
                  : undefined
              }
              onArchiveMonitor={
                canAccessFeature('mini-app-results')
                  ? (assignment) =>
                      setMonitoring({ assignment, view: 'monitor' })
                  : undefined
              }
              onArchiveResults={
                canAccessFeature('mini-app-results')
                  ? (assignment) =>
                      setMonitoring({ assignment, view: 'results' })
                  : undefined
              }
              assignmentClassNames={(assignment) =>
                rosters
                  .filter((r) => assignment.rosterIds?.includes(r.id))
                  .map((r) => r.name)
              }
              assignmentMode={assignmentMode}
              readOnly={isActiveBoardReadOnly}
              classLifecycle={classLifecycle}
              rosters={rosters}
            />
            {!isStudentView && assign.dialog}
            {monitoring && (
              <MiniAppAssignmentMonitor
                key={monitoring.assignment.id}
                assignment={monitoring.assignment}
                view={monitoring.view}
                onClose={() => setMonitoring(null)}
                onView={
                  canAccessFeature('assignment-page')
                    ? (view) =>
                        setMonitoring({
                          assignment: monitoring.assignment,
                          view,
                        })
                    : undefined
                }
                onMissing={() => {
                  setMonitoring(null);
                  addToast("Couldn't open this assignment.", 'error');
                }}
              />
            )}
            {publishingScores && (
              <PublishScoresModal
                assignmentTitle={publishingScores.assignmentName}
                currentVisibility={publishingScores.scoreVisibility}
                onClose={() => setPublishingScores(null)}
                onConfirm={async (visibility) => {
                  const target = publishingScores;
                  try {
                    const { published } = await publishMiniAppScores(
                      target.sessionId,
                      visibility
                    );
                    addToast(
                      visibility === 'none'
                        ? 'Scores unpublished.'
                        : `Scores published to ${published} student${published === 1 ? '' : 's'}.`,
                      'success'
                    );
                    setPublishingScores(null);
                  } catch (err) {
                    logError('MiniAppWidget.publishScores', err, {
                      assignmentId: target.id,
                    });
                    addToast(
                      err instanceof Error && err.message
                        ? err.message
                        : "Couldn't publish scores.",
                      'error'
                    );
                  }
                }}
              />
            )}
            {bulkPublishing && (
              <PublishScoresModal
                assignmentTitle={assignmentCount(bulkPublishing.length)}
                currentVisibility={sharedVisibility(bulkPublishing)}
                onClose={() => bulkPublish.settle(false)}
                onConfirm={async (visibility) => {
                  await runBulkPublish({
                    targets: bulkPublishing,
                    unpublish: visibility === 'none',
                    publishOne: async (t) => {
                      await publishMiniAppScores(t.sessionId, visibility);
                      return true;
                    },
                    addToast,
                    logKey: 'MiniAppWidget.bulkPublishScores',
                  });
                  bulkPublish.settle(true);
                }}
              />
            )}
            {editClassesModal}
          </div>
        }
      />
    </>
  );
};
