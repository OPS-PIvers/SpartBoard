import { useAssignmentPageIntent } from '@/components/libraryPage/assignmentPageIntent';
import { copyText } from '@/utils/copyText';
import { canShowJoinCode } from '@/utils/anonymousJoin';
import { copyLinkWithToast } from '@/hooks/useCopyShortLink';
import { useConnectionsEnabled } from '@/hooks/useConnectionsEnabled';
import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  useLayoutEffect,
  useMemo,
} from 'react';
import {
  DEFAULT_MINI_APP_RESULTS,
  loadMiniAppKey,
  miniAppResultsOn,
  publishMiniAppScores,
  type MiniAppResultsChoice,
} from '@/utils/miniAppResults';
import { createPortal } from 'react-dom';
import { useDashboard } from '@/context/useDashboard';
import { useLibraryDuplicate } from '@/components/common/library/useLibraryDuplicate';
import { useLibraryDelete } from '@/components/common/library/useLibraryDelete';
import { LIBRARY_ITEM_NOUNS } from '@/components/common/library/useLibraryDeleteConfirm';
import { useSetAssignmentTargets } from '@/hooks/useSetAssignmentTargets';
import { miniAppLifecycle } from './utils/miniAppClassLifecycle';
import {
  AssignmentMode,
  MiniAppItem,
  MiniAppConfig,
  GlobalMiniAppItem,
  MiniAppAssignment,
  WidgetComponentProps,
} from '@/types';
import {
  LayoutGrid,
  Save,
  X,
  Link2,
  Copy,
  Check,
  BarChart3,
  Loader2,
  CheckCircle2,
  ExternalLink,
  Bookmark,
  QrCode,
} from 'lucide-react';
import { Z_INDEX } from '@/config/zIndex';
import { suggestDuplicateTitle } from '@/components/common/library/libraryDuplicate';
import { logError } from '@/utils/logError';
import { shareMiniApp } from '@/utils/miniAppShare';
import { skippedTargetsToastMessage } from '@/utils/assignTargetingSkippedToast';
import { buildMiniAppExportFilename } from './exportFilename';
import { WidgetLayout } from '../WidgetLayout';
import { useAuth } from '@/context/useAuth';
import { followConnection, followerIds } from '@/utils/connectionEngine';
import { hasConnectionTab } from '@/components/connections/connectionSummary';
import { useMiniAppSessionTeacher } from '@/hooks/useMiniAppSession';
import { useMiniAppAssignments } from '@/hooks/useMiniAppAssignments';
import { useFolders } from '@/hooks/useFolders';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  setDoc,
  deleteDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, functions } from '@/config/firebase';
import { httpsCallable } from 'firebase/functions';
import {
  makeEmptyPickerValue,
  resolveSelectedRosters,
  type AssignClassPickerValue,
} from '@/components/common/AssignClassPicker.helpers';
import {
  deriveSessionTargetsFromRosters,
  mapLegacyClassIdsToRosterIds,
} from '@/utils/resolveAssignmentTargets';
import { useAssignPeriodAccess } from '@/hooks/useTeacherBellPeriods';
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
import type { StudentOverride, StudentTargetRef } from '@/types';
import { MiniAppEditorModal } from './components/MiniAppEditorModal';
import { MiniAppAssignStepper } from './components/MiniAppAssignStepper';
import {
  planMiniAppStepperAssign,
  type MiniAppStepperChoices,
} from './miniAppStepperAssign';
import { AssignmentsModal } from './components/AssignmentsModal';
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
import {
  addToOpenAssignment,
  openInputsFor,
  withoutLiveClasses,
} from '@/utils/openAssignmentClasses';
import { useMiniAppSync } from './hooks/useMiniAppSync';
import { useDialog } from '@/context/useDialog';
import { useSavedWidgets } from '@/context/useSavedWidgets';
import { ImportWizard } from '@/components/common/library/importer';
import {
  completeImportHandoff,
  takeImportHandoff,
  useImportHandoff,
} from '@/components/import/importHandoff';
import {
  createMiniAppImportAdapter,
  type MiniAppImportData,
} from './adapters/miniAppImportAdapter';
import type { LibraryTab } from '@/components/common/library/types';
import { useInSubShare } from '@/hooks/useShareContent';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { useClaudeReview } from '@/hooks/useClaudeReview';
import { tourTypeAttr } from '@/config/tourAnchors';
import { withoutClaudeReview } from '@/utils/claudeReview';
import { useViewAsOutward, VIEW_AS_WRITES } from '@/hooks/useViewAsOutward';
import {
  sandboxMiniAppWrite,
  useMiniAppKeeper,
  useSandboxedMiniApps,
} from '@/hooks/useTourSandboxed';
import { isSandboxId, isTourSandboxActive } from '@/utils/tourSandbox';
import { useTourMaterialEditor } from '@/components/tours/tourMaterials';
import { markPreviewUsed } from '@/utils/previewUsage';
import { miniAppCanSubmit, stampSubmitCheck } from '@/utils/miniAppSubmitCheck';

// --- M17 B3: setAssignmentTargetsV1 client caller ---
// Mirrors `functions/src/studentAssignmentTargets.ts` — kept local (not the
// shared `utils/studentTargetRef.ts`) so each B3 PR's save-wiring stays
// independent per the spec's "differ only in save-wiring" contract.
interface SetAssignmentTargetsParams {
  assignmentId: string;
  kind: 'quiz' | 'video-activity' | 'guided-learning' | 'mini-app';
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
interface SetAssignmentTargetsResult {
  written: number;
  removed: number;
  skipped: { ref: StudentTargetRef; reason: string }[];
  skippedExclusions?: { ref: StudentTargetRef; reason: string }[];
}

// --- ASSIGN / SHARE MODAL ---
interface MiniAppAssignModalProps {
  appTitle: string;
  assignmentName: string;
  isCreating: boolean;
  createdSessionId: string | null;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
  /** Org-wide mode. Drives the modal copy (Assign vs Share). */
  mode: AssignmentMode;
  /** M17 B3 — names of students `setAssignmentTargetsV1` could not target,
   *  surfaced after creation so a skip is never silent (spec §5 B3(4)). */
  skippedStudentNames: string[];
}

export const MiniAppAssignModal: React.FC<MiniAppAssignModalProps> = ({
  appTitle,
  assignmentName,
  isCreating,
  createdSessionId,
  error,
  onConfirm,
  onClose,
  mode,
  skippedStudentNames,
}) => {
  const outward = useViewAsOutward();
  const isViewOnly = mode === 'view-only';
  const link = createdSessionId
    ? `${window.location.origin}/miniapp/${createdSessionId}`
    : null;
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!link) return;
    if (!(await copyText(link))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="absolute inset-0 z-overlay bg-brand-blue-dark/60 backdrop-blur-xs flex items-center justify-center"
      style={{ padding: 'min(16px, 4cqmin)' }}
    >
      <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div
          className={`flex items-center justify-between ${createdSessionId ? 'bg-emerald-600' : 'bg-brand-blue-primary'}`}
          style={{ padding: 'min(16px, 4cqmin)' }}
        >
          <div
            className="flex items-center text-white"
            style={{ gap: 'min(8px, 2cqmin)' }}
          >
            {createdSessionId ? (
              <CheckCircle2
                style={{
                  width: 'min(20px, 6cqmin)',
                  height: 'min(20px, 6cqmin)',
                }}
              />
            ) : (
              <Link2
                style={{
                  width: 'min(20px, 6cqmin)',
                  height: 'min(20px, 6cqmin)',
                }}
              />
            )}
            <span className="font-black uppercase tracking-tight">
              {createdSessionId
                ? isViewOnly
                  ? 'Share Link Ready'
                  : 'Assignment Created'
                : isViewOnly
                  ? 'Share'
                  : 'Assign'}
            </span>
          </div>
          <button
            onClick={onClose}
            {...tourTypeAttr('mini-app.dialog-close', 'miniApp')}
            className="text-white/60 hover:text-white transition-colors"
          >
            <X
              style={{
                width: 'min(20px, 6cqmin)',
                height: 'min(20px, 6cqmin)',
              }}
            />
          </button>
        </div>

        <div style={{ padding: 'min(20px, 5cqmin)' }} className="space-y-4">
          {createdSessionId && link ? (
            /* Post-creation: show link */
            <>
              <div className="text-center">
                <p
                  className="font-bold text-brand-blue-dark truncate"
                  style={{
                    fontSize:
                      'calc(min(16px, 6cqmin) * var(--widget-text-scale, 1))',
                    paddingLeft: 'min(8px, 2cqmin)',
                    paddingRight: 'min(8px, 2cqmin)',
                  }}
                >
                  {assignmentName}
                </p>
              </div>
              {skippedStudentNames.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
                  <p
                    className="font-bold text-amber-800"
                    style={{
                      fontSize:
                        'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    Couldn&apos;t target {skippedStudentNames.length} student
                    {skippedStudentNames.length === 1 ? '' : 's'}
                  </p>
                  <ul
                    className="text-amber-700 list-disc list-inside"
                    style={{
                      marginTop: 'min(4px, 1cqmin)',
                      fontSize:
                        'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    {skippedStudentNames.map((name) => (
                      <li key={name}>{name}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div
                className="bg-slate-50 border border-slate-200 rounded-xl break-all text-slate-700 font-mono"
                style={{
                  padding: 'min(12px, 3cqmin)',
                  fontSize:
                    'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                {link}
              </div>
              <div className="grid" style={{ gap: 'min(8px, 2cqmin)' }}>
                <button
                  onClick={() => void handleCopy()}
                  {...tourTypeAttr('mini-app.copy-link', 'miniApp')}
                  className="w-full flex items-center justify-center bg-brand-blue-primary hover:bg-brand-blue-dark text-white font-bold rounded-xl transition-all active:scale-95 shadow-xs"
                  style={{
                    gap: 'min(8px, 2cqmin)',
                    paddingTop: 'min(12px, 3cqmin)',
                    paddingBottom: 'min(12px, 3cqmin)',
                    fontSize:
                      'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  {copied ? (
                    <>
                      <Check
                        style={{
                          width: 'min(16px, 5cqmin)',
                          height: 'min(16px, 5cqmin)',
                        }}
                      />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy
                        style={{
                          width: 'min(16px, 5cqmin)',
                          height: 'min(16px, 5cqmin)',
                        }}
                      />
                      Copy Link
                    </>
                  )}
                </button>
                <a
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition-colors"
                  style={{
                    gap: 'min(8px, 2cqmin)',
                    paddingTop: 'min(12px, 3cqmin)',
                    paddingBottom: 'min(12px, 3cqmin)',
                    fontSize:
                      'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  <ExternalLink
                    style={{
                      width: 'min(16px, 5cqmin)',
                      height: 'min(16px, 5cqmin)',
                    }}
                  />
                  Open in New Tab
                </a>
              </div>
            </>
          ) : (
            /* Pre-creation (view-only only): zero form fields. Class targeting
               has no effect (rules don't gate views by class; sessions are
               filtered out of /my-assignments anyway). The auto-generated share
               name is used behind the scenes for the Shared archive. */
            <>
              <div className="text-center">
                <p
                  className="font-bold text-brand-blue-dark truncate"
                  style={{
                    fontSize:
                      'calc(min(16px, 6cqmin) * var(--widget-text-scale, 1))',
                    paddingLeft: 'min(8px, 2cqmin)',
                    paddingRight: 'min(8px, 2cqmin)',
                  }}
                >
                  {appTitle}
                </p>
                <p
                  className="text-brand-blue-primary/60 font-black uppercase tracking-widest"
                  style={{
                    marginTop: 'min(4px, 1cqmin)',
                    fontSize:
                      'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  {isViewOnly ? 'Create Share Link' : 'Create Assignment Link'}
                </p>
              </div>
              <p
                className="text-slate-600 text-center"
                style={{
                  fontSize:
                    'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                Anyone with the link can open it.
              </p>
              {error && (
                <p
                  className="text-brand-red-primary text-center font-medium"
                  style={{
                    fontSize:
                      'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  {error}
                </p>
              )}
              <button
                onClick={() =>
                  outward.run(
                    isViewOnly ? 'Create share link' : 'Assign',
                    onConfirm,
                    VIEW_AS_WRITES.assign
                  )
                }
                disabled={isCreating || outward.locked}
                {...tourTypeAttr('mini-app.assign-confirm', 'miniApp')}
                title={outward.lockedTitle}
                className="w-full flex items-center justify-center bg-brand-blue-primary hover:bg-brand-blue-dark text-white font-bold rounded-xl transition-all active:scale-95 shadow-xs disabled:opacity-60"
                style={{
                  gap: 'min(8px, 2cqmin)',
                  paddingTop: 'min(12px, 3cqmin)',
                  paddingBottom: 'min(12px, 3cqmin)',
                  fontSize:
                    'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                {isCreating ? (
                  <Loader2
                    style={{
                      width: 'min(16px, 5cqmin)',
                      height: 'min(16px, 5cqmin)',
                    }}
                    className="animate-spin"
                  />
                ) : (
                  <Link2
                    style={{
                      width: 'min(16px, 5cqmin)',
                      height: 'min(16px, 5cqmin)',
                    }}
                  />
                )}
                {isCreating
                  ? 'Creating…'
                  : isViewOnly
                    ? 'Create Share Link'
                    : 'Create Assignment Link'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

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
    updateRoster,
    activeDashboard,
    updateDashboard,
  } = useDashboard();
  const assignPeriodCtx = useAssignPeriodAccess(updateRoster);
  const { user, getAssignmentMode, canAccessFeature } = useAuth();
  const joinCodeAllowed = canShowJoinCode(useAuth());
  const connectionsOn = useConnectionsEnabled();
  const assignmentMode: AssignmentMode = getAssignmentMode('miniApp');
  // View-only shares a link with no classes, so it keeps its own dialog (D20).
  const stepperOn = assignmentMode === 'submissions';
  const resultsOn = miniAppResultsOn(canAccessFeature, assignmentMode);
  const { showConfirm } = useDialog();
  const claudeReview = useClaudeReview('miniapps');
  const { saveSavedWidget } = useSavedWidgets();
  const config = (widget.config ?? {}) as MiniAppConfig;
  const activeApp = config.activeApp ?? null;

  const {
    createSession,
    sessions,
    sessionsLoading,
    subscribeToAppSessions,
    unsubscribeFromAppSessions,
    renameSession,
    endSession,
  } = useMiniAppSessionTeacher();

  // A substitute's own library and assignment archive have no place on the
  // teacher's board, so neither listener opens in a share.
  const inShare = useInSubShare();
  const { library: realLibrary, globalLibrary } = useMiniAppSync(
    addToast,
    !inShare
  );
  // A tour's sandbox adds its own apps and keeps its writes in memory.
  const library = useSandboxedMiniApps(realLibrary);
  useMiniAppKeeper(async (app) => {
    if (!user) return;
    await setDoc(doc(db, 'users', user.uid, 'miniapps', app.id), app);
  });
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const [managerTab, setManagerTab] = useState<LibraryTab>('library');
  const [savingGlobalId, setSavingGlobalId] = useState<string | null>(null);
  const [showImportWizard, setShowImportWizard] = useState(false);
  const importHandoff = useImportHandoff(widget.id);
  const miniAppHandoff =
    importHandoff?.target === 'miniApp' ? importHandoff : null;
  const closeImportWizard = () => {
    if (miniAppHandoff) takeImportHandoff(widget.id);
    setShowImportWizard(false);
  };
  const appDuplicate = useLibraryDuplicate({
    duplicate: (app: MiniAppItem) => duplicateMiniApp(app),
    addToast,
    onError: (err, app) =>
      logError('MiniAppWidget.handleDuplicate', err, {
        userId: user?.uid,
        sourceAppId: app.id,
      }),
  });

  // Per-teacher MiniApp assignment archive — populates the In Progress /
  // Archive tabs. Lives in `/users/{uid}/miniapp_assignments/`.
  const {
    assignments,
    loading: assignmentsLoading,
    createAssignment,
    endAssignment,
    reactivateAssignment,
    deleteAssignment,
    setTargetSkippedCount,
    setAssignmentClasses,
  } = useMiniAppAssignments(inShare ? undefined : user?.uid);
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
  const openInputs = (appId: string) =>
    openInputsFor(
      assignments,
      rosters,
      (a) => a.appId === appId,
      (a) => a.status !== 'inactive',
      { kindOf: (a) => (a.submissionsEnabled ? 'work' : 'resource') }
    );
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

  // Assign flow state
  const [assigningApp, setAssigningApp] = useState<MiniAppItem | null>(null);
  // An app that collects results counts as Work, so its scores reach the Gradebook (MINI_APP_RESULTS.md D13).
  const submitCheckOn = canAccessFeature('mini-app-submit-check');
  const assigningCanSubmit =
    !submitCheckOn || !assigningApp || miniAppCanSubmit(assigningApp);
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
    claudeReview.whenReviewed(app, () => openAssign(app));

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
    let lastRosterIds = config.lastRosterIdsByAppId?.[app.id] ?? [];
    if (lastRosterIds.length === 0) {
      lastRosterIds = mapLegacyClassIdsToRosterIds(
        config.lastClassIdsByAppId?.[app.id],
        rosters
      );
    }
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
        if (assignedTabOn) setManagerTab('active');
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
      try {
        const prevRosters = config.lastRosterIdsByAppId ?? {};
        const nextRosters: Record<string, string[]> = { ...prevRosters };
        if (derived.rosterIds.length > 0) {
          nextRosters[assigningApp.id] = derived.rosterIds;
        } else {
          delete nextRosters[assigningApp.id];
        }
        updateWidget(widget.id, {
          config: {
            ...config,
            lastRosterIdsByAppId: nextRosters,
          },
        });
      } catch (cfgErr) {
        console.warn(
          '[MiniAppWidget] Failed to persist last-assign config',
          cfgErr
        );
      }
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
  const [editingApp, setEditingApp] = useState<MiniAppItem | null>(null);

  const { folders: miniAppFolders, moveItem: moveMiniAppItem } = useFolders(
    user?.uid,
    'miniapp'
  );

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

  const handleSavePasted = async () => {
    if (!user || !activeApp) return;
    const title =
      pendingSaveTitle.trim() || (activeApp.title ?? 'Untitled App');
    try {
      const id = activeApp.id;
      const appsRef = collection(db, 'users', user.uid, 'miniapps');
      const appData: MiniAppItem = stampSubmitCheck({
        id,
        title,
        html: activeApp.html,
        createdAt: activeApp.createdAt,
        order:
          library.length > 0
            ? library.reduce((min, a) => Math.min(min, a.order ?? 0), 0) - 1
            : 0,
      });
      if (!sandboxMiniAppWrite(appData, realLibrary))
        await setDoc(doc(appsRef, id), appData);
      // Clear unsaved flag and update title
      updateWidget(widget.id, {
        config: {
          ...config,
          activeApp: { ...activeApp, title },
          activeAppUnsaved: false,
        },
      });
      setShowSaveForm(false);
      setPendingSaveTitle('');
      addToast(`"${title}" saved to library!`, 'success');
    } catch (err) {
      console.error(err);
      addToast('Failed to save app', 'error');
    }
  };

  const handleCreate = () => {
    setEditingApp({
      id: crypto.randomUUID(),
      title: '',
      html: '',
      createdAt: Date.now(),
      order:
        library.length > 0
          ? library.reduce((min, a) => Math.min(min, a.order ?? 0), 0) - 1
          : 0,
    });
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

  const removeMiniApp = async (app: MiniAppItem) => {
    if (!user) throw new Error('Not signed in.');
    if (!sandboxMiniAppWrite(app, realLibrary, true))
      await deleteDoc(doc(db, 'users', user.uid, 'miniapps', app.id));
  };
  const appDelete = useLibraryDelete<MiniAppItem>({
    noun: LIBRARY_ITEM_NOUNS.miniApp,
    titleOf: (app) => app.title,
    remove: (app) => removeMiniApp(app),
    addToast,
    onError: (err) => console.error(err),
  });

  /**
   * Phase 5 — duplicate a mini-app. MiniApps are Firestore-only (no
   * Drive backing), so this is a simple deep-clone + new id + suggested
   * title. Ordering uses the same "new items go to the front" rule that
   * `handleCreate` uses, so the duplicate appears at the top of the
   * personal library where the teacher just acted.
   */
  const duplicateMiniApp = async (app: MiniAppItem): Promise<MiniAppItem> => {
    if (!user) throw new Error('Not signed in.');
    const copy: MiniAppItem = {
      ...app,
      id: crypto.randomUUID(),
      title: suggestDuplicateTitle(app.title),
      createdAt: Date.now(),
      order:
        library.length > 0
          ? library.reduce((min, a) => Math.min(min, a.order ?? 0), 0) - 1
          : 0,
    };
    const appsRef = collection(db, 'users', user.uid, 'miniapps');
    if (!sandboxMiniAppWrite(copy, realLibrary))
      await setDoc(doc(appsRef, copy.id), copy);
    return copy;
  };

  const saveMiniApp = async (updated: MiniAppItem) => {
    if (!user) throw new Error('Not authenticated');
    const existing = library.find((a) => a.id === updated.id);
    const appData: MiniAppItem = stampSubmitCheck({
      ...withoutClaudeReview(updated),
      createdAt: existing?.createdAt ?? updated.createdAt,
      order: existing?.order ?? updated.order ?? 0,
    });
    const docRef = doc(db, 'users', user.uid, 'miniapps', appData.id);
    if (!sandboxMiniAppWrite(appData, realLibrary))
      await setDoc(docRef, appData);
    // The editor autosaves, so only the first write is news.
    if (!existing) addToast('App created!', 'success');
  };

  const handleReorder = useCallback(
    async (nextOrderedIds: string[]) => {
      if (!user || isTourSandboxActive()) return;

      const byId = new Map(library.map((a) => [a.id, a]));
      const orderedIdSet = new Set(nextOrderedIds);
      const reordered: MiniAppItem[] = [];
      for (const id of nextOrderedIds) {
        const app = byId.get(id);
        if (app) reordered.push(app);
      }
      // Append any library items whose ids weren't in the requested ordering
      // (defensive — should not happen, but keeps data consistent). Using a
      // Set keeps this O(n) even if the teacher's library grows large.
      for (const app of library) {
        if (!orderedIdSet.has(app.id)) reordered.push(app);
      }

      const batch = writeBatch(db);
      reordered.forEach((app, index) => {
        const docRef = doc(db, 'users', user.uid, 'miniapps', app.id);
        batch.set(docRef, { ...app, order: index });
      });

      try {
        await batch.commit();
      } catch (err) {
        console.error('Failed to save reorder', err);
        addToast('Failed to save order', 'error');
      }
    },
    [library, user, addToast]
  );

  const handleSaveToLibrary = async (app: GlobalMiniAppItem) => {
    if (!user) return;
    if (library.some((a) => a.title === app.title && a.html === app.html)) {
      addToast('App is already in your library', 'info');
      return;
    }
    setSavingGlobalId(app.id);
    try {
      const id = crypto.randomUUID() as string;
      const appsRef = collection(db, 'users', user.uid, 'miniapps');
      const appData: MiniAppItem = stampSubmitCheck({
        id,
        title: app.title,
        html: app.html,
        createdAt: Date.now(),
        order: library.length,
      });
      if (!sandboxMiniAppWrite(appData, realLibrary))
        await setDoc(doc(appsRef, id), appData);
      addToast(`"${app.title}" added to your library`, 'success');
    } catch (err) {
      console.error(err);
      addToast('Failed to save app', 'error');
    } finally {
      setSavingGlobalId(null);
    }
  };

  const shareOn = canAccessFeature('mini-app-share-link') && !inShare;
  const handleShare = async (app: MiniAppItem) => {
    if (!user) return;
    let url: string;
    try {
      url = await shareMiniApp(user.uid, app);
    } catch (err) {
      logError('MiniAppWidget.handleShare', err, { appId: app.id });
      addToast("Couldn't create a share link. Try again.", 'error');
      return;
    }
    await copyLinkWithToast(url, addToast, {
      success: 'Share link copied.',
      failure: `Share link: ${url}`,
      failureType: 'info',
    });
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(library, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = buildMiniAppExportFilename();
    a.click();
    URL.revokeObjectURL(url);
    addToast('Library exported successfully', 'success');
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

  // Import Wizard adapter (rebuilt per user so save() closes over uid).
  // eslint-disable-next-line react-hooks/preserve-manual-memoization -- deps kept as written
  const importAdapter = React.useMemo(() => {
    if (!user?.uid) return null;
    return createMiniAppImportAdapter(user.uid);
  }, [user?.uid]);

  const handleImportSaved = useCallback(() => {
    addToast('Mini-apps imported', 'success');
  }, [addToast]);

  const closeAssign = () => {
    setAssigningApp(null);
    setCreatedSessionId(null);
    setAssignError(null);
    setAssignPickerValue(makeEmptyPickerValue());
    setSkippedStudentNames([]);
  };

  // The stepper takes over until the assignment exists; the link view that follows stays as is.
  const assignDialog =
    isStudentView || !assigningApp ? null : stepperOn && !createdSessionId ? (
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

  // --- RENDER: RUNNING MODE ---
  if (activeApp) {
    return (
      <WidgetLayout
        padding="p-0"
        content={
          <div
            ref={runningContentRef}
            className="w-full h-full flex flex-col relative overflow-hidden"
          >
            {!isStudentView &&
              widgetRect &&
              !widget.minimized &&
              !widget.flipped &&
              // Mirror the DraggableWindow chrome: only show the floating
              // toolbar while this widget is the selected one. Avoids leaving
              // an orphaned action bar floating below an unfocused widget.
              selectedWidgetId === widget.id &&
              // Hide the action bar while a running-mode dialog is open over the widget.
              !assigningApp &&
              !assignmentsForApp &&
              !showSaveAsWidget &&
              !showSaveForm &&
              typeof document !== 'undefined' &&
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
                              <Loader2
                                style={iconStyle}
                                className="animate-spin"
                              />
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
            <iframe
              ref={iframeRef}
              srcDoc={activeApp.html}
              className="flex-1 min-h-0 w-full border-none bg-white" // Keep bg-white for iframe content visibility
              // No allow-same-origin: untrusted app html + srcDoc would inherit the parent's origin (DOM/localStorage access); the init/result protocol is postMessage-only.
              sandbox="allow-scripts allow-forms allow-popups allow-modals"
              title={activeApp.title}
            />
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
                      if (e.key === 'Enter') void handleSavePasted();
                      if (e.key === 'Escape') setShowSaveForm(false);
                    }}
                  />
                  <button
                    onClick={() => void handleSavePasted()}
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
            {/* Assign modal */}
            {assignDialog}
            {/* Assignments modal */}
            {!isStudentView && assignmentsForApp && (
              <AssignmentsModal
                appTitle={assignmentsForApp.title}
                sessions={sessions}
                loading={sessionsLoading}
                onClose={handleCloseAssignments}
                onRenameSession={renameSession}
                onEndSession={handleEndSessionFromModal}
              />
            )}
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
        folders={editingApp ? miniAppFolders : undefined}
        folderId={editingApp?.folderId ?? null}
        onFolderChange={
          editingApp
            ? async (folderId) => {
                try {
                  await moveMiniAppItem(editingApp.id, folderId);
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
        onClose={() => setEditingApp(null)}
        onSave={saveMiniApp}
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
              onShare={
                shareOn
                  ? (app) => {
                      markPreviewUsed('mini-app-share-link');
                      void handleShare(app);
                    }
                  : undefined
              }
              onRun={handleRun}
              onAssign={handleOpenAssign}
              markNoResults={submitCheckOn}
              badgesFor={(app) => {
                const review = claudeReview.badge(app, () => handleEdit(app));
                return review ? [review] : [];
              }}
              onShowAssignments={handleOpenAssignments}
              onReorder={handleReorder}
              onSaveGlobalToLibrary={(app) => void handleSaveToLibrary(app)}
              savingGlobalId={savingGlobalId}
              onImport={() => setShowImportWizard(true)}
              onExport={handleExport}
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
                  ? setBulkPublishing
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
            {/* Assign modal */}
            {assignDialog}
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
                onClose={() => setBulkPublishing(null)}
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
                  setBulkPublishing(null);
                }}
              />
            )}
            {editingClasses && (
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
            )}
            {/* Assignments modal (live sessions for a specific app) */}
            {!isStudentView && assignmentsForApp && (
              <AssignmentsModal
                appTitle={assignmentsForApp.title}
                sessions={sessions}
                loading={sessionsLoading}
                onClose={handleCloseAssignments}
                onRenameSession={renameSession}
                onEndSession={handleEndSessionFromModal}
              />
            )}
          </div>
        }
      />
    </>
  );
};
