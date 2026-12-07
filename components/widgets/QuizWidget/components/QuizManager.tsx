/**
 * QuizManager — teacher's quiz library view.
 *
 * Wave 2-QZ refactor: this component now composes the shared Library
 * primitives (`LibraryShell`, `LibraryToolbar`, `LibraryGrid`,
 * `LibraryItemCard`, `useLibraryView`, `useSortableReorder`) rather than
 * hand-rolling 3-tab chrome + quiz cards. Assign opens `QuizAssignStepper`.
 * Archive rows delegate to `AssignmentArchiveCard`.
 *
 */

import React, {
  useCallback,
  useEffect,
  useMemo,
  useEffectEvent,
  useRef,
  useState,
} from 'react';
import { SUPPORT_STAFF_FEATURE_ID } from '@/utils/supportStaff/contract';
import { useQuizTranslations } from '@/hooks/useQuizTranslations';
import { useTranslation } from 'react-i18next';
import {
  tourAttr,
  tourFieldAttr,
  tourTypeAttr,
  type TourAnchorAttrs,
} from '@/config/tourAnchors';
import {
  Plus,
  PencilLine,
  FileUp,
  Play,
  Edit2,
  Trash2,
  BarChart3,
  CheckCircle2,
  Eye,
  EyeOff,
  Link2,
  Share2,
  AlertTriangle,
  Monitor,
  Rocket,
  Settings as SettingsIcon,
  Pause,
  PowerOff,
  RefreshCw,
  RotateCcw,
  Send,
  Calendar,
  Radio,
  Inbox,
  Loader2,
  AlertCircle,
  Cloud,
  CloudOff,
  Users2,
  UserCheck,
  GraduationCap,
  Combine,
  Target,
  Printer,
  KeyRound,
  ScanLine,
  ScanText,
  Library,
  CopyPlus,
  FolderInput,
  FolderMinus,
} from 'lucide-react';
import {
  AssignmentAudience,
  AssignmentMode,
  QuizMetadata,
  QuizConfig,
  ClassRoster,
  QuizAssignment,
  QuizData,
  StudentTargetRef,
  SyncedQuizGroup,
  QuizBehaviorSettings,
  Plc,
  PaperBoxSize,
  QuestionBankMetadata,
  QuizWidgetKind,
  PlcQuizEntry,
} from '@/types';
import type { BankSource } from '@/hooks/useBankSources';
import type { StudentViewVersion } from '@/utils/quizStudentViewVersions';
import { QuizBanksTab } from './QuizBanksTab';
import { useBankMenuActions } from './useBankMenuActions';
import { LibraryKindIcon } from './LibraryKindIcon';
import { visibleTeammateBanks } from './teammateBankRows';
import {
  DISTRICT_SOURCE_FOLDER,
  districtBankFolderId,
  districtSourceFolders,
  isDistrictSourceFolder,
} from './districtBankFolders';
import { shortTitle, type FolderMap } from '@/utils/districtLibraryFolders';
import type { LibraryLocation } from '@/components/common/library/folderView';
import { useCopyBankFoldersToLibrary } from './useCopyBankFoldersToLibrary';
import {
  makeEmptyPickerValue,
  type AssignClassPickerValue,
} from '@/components/common/AssignClassPicker.helpers';
import { usePlcs } from '@/hooks/usePlcs';
import { usePlcQuizzes } from '@/hooks/usePlcQuizzes';
import {
  mapLegacyClassIdsToRosterIds,
  resolveAssignmentTargets,
} from '@/utils/resolveAssignmentTargets';
import {
  LibraryShell,
  LibraryToolbar,
  LibraryRowSubtitle,
  LibrarySelectToggle,
  LibraryGrid,
  LibraryItemCard,
  LibraryPreviewPane,
  ViewOnlyShareModal,
  AssignmentArchiveCard,
  ViewCountBadge,
  FolderSidebar,
  FolderPickerPopover,
  LibraryDndContext,
  buildMoveToFolderAction,
  useFolderLibraryView,
  latestAssignedAt,
  useLibrarySelection,
  useSortableReorder,
  BulkActionBar,
  buildDuplicateAction,
  EMPTY_ASSIGN_TARGETING_VALUE,
  toOverrideEditorQuestions,
  type AssignTargetingValue,
  type AssignPeriodAccessContext,
  type BulkAction,
  type LibraryMenuAction,
  type LibrarySortOption,
  type AssignmentStatusBadge,
  type LibraryBadgeTone,
  type LibrarySelectionApi,
} from '@/components/common/library';
import { earliestDueAt } from '@/utils/perClassDueDates';
import { AssignmentClassNames } from '@/components/common/library/AssignmentClassNames';
import { pickedStudents } from '@/utils/assignedStudents';
import { applyWhen } from '@/utils/assignAvailability';
import { QuizAssignStepper } from './QuizAssignStepper';
import { studentsToTime } from '@/components/common/library/assignStepper/assignClassesValue';
import {
  quizOpenInputs,
  withoutLiveClasses,
} from '@/utils/openAssignmentClasses';
import type { PrintedGroupPick } from '@/components/common/library/assignStepper/modificationGroups';
import {
  DEFAULT_WRITTEN_ANSWERS,
  type WrittenAnswersValue,
} from '@/components/common/library/assignStepper/WrittenAnswersStep.format';
import {
  paperWrittenBoxRows,
  paperWrittenQuestionIds,
} from '@/utils/paperWrittenHybrid';
import {
  PAPER_MAX_BOX_PAGES,
  paperBoxImageChoices,
  withPaperBoxSizes,
  withPaperBoxStyles,
  type PaperBoxStylePick,
} from '@/utils/paperWritten';
import { sharingNeedsPlc } from '@/components/common/library/assignStepper/SharingStep.format';
import { defaultWhenValue } from '@/components/common/library/assignStepper/assignWhenValue';
import { useAssignAudience } from '@/components/common/library/assignStepper/assignAudience';
import type { AssignWhenValue } from '@/components/common/library/assignStepper/assignWhenValue';
import type { AssignClassesValue } from '@/utils/assignTargets';
import { useRubrics } from '@/hooks/useRubrics';
import { PersonalLearningTargetsModal } from './PersonalLearningTargetsModal';
import { countItemsByFolder } from '@/components/common/library/folderFilters';
import { useFolders } from '@/hooks/useFolders';
import { useSessionViewCount } from '@/hooks/useSessionViewCount';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { useAuth } from '@/context/useAuth';
import { canShowJoinCode, classBuildingIds } from '@/utils/anonymousJoin';
import { useQuizHandRaiseMode } from '@/hooks/useQuizHandRaiseMode';
import { QUIZ_TRANSLATION_FEATURE } from '@/config/quizTranslation';
import { useDialog } from '@/context/useDialog';
import { getQuizAssignPrefill } from '@/utils/quizBehavior';
import { useLastQuizAssignSettings } from '@/hooks/useLastQuizAssignSettings';
import { useAssignWhen } from '@/hooks/useLastAssignWhen';
import { needsKeyMessage } from '@/utils/quizNeedsKey';
import { useClaudeReview } from '@/hooks/useClaudeReview';
import { quizNeedsManualGrading } from '@/utils/quizScoreOnSubmit';
import { useFolderViewSidebar } from '@/components/common/library/useFolderViewSidebar';
import type { FolderDeleteActions } from '@/components/common/library/FolderSidebar';
import type { QuizLifecycle } from '@/hooks/useQuizClassActions';
import { QuizAssignedTab } from './QuizAssignedTab';
import { useMinuteClock } from '@/hooks/useMinuteClock';
import { todaysBell } from '@/hooks/usePeriodAccess';
import { libraryLinkText } from '@/components/common/library/assigned';
import {
  deriveAssignedStatus,
  quizAssignedInput,
} from '@/utils/assignedStatus';

export interface PlcOptions {
  plcMode: boolean;
  teacherName?: string;
  /** @deprecated Use periodNames instead. */
  periodName?: string;
  periodNames?: string[];
  /** PLC whose assessments pool this assignment's results (when `plcMode`). */
  plcId?: string;
  /** The PLC's quiz library, so runs of one quiz share a pool. */
  plcLibrary?: PlcQuizEntry[];
}

/* ─── Assign-modal options shape (internal) ───────────────────────────────── */

/**
 * Slimmed assign-modal options shape. Behavior settings live in separate
 * `assignBehavior` state (seeded from the quiz, editable per-assignment);
 * this shape only carries the targeting / PLC state that varies per-assign.
 */
/** What the assign stepper adds to an assign (D5a, D5b, D6). */
export interface QuizStepperAssign {
  classes: AssignClassesValue;
  /** Manual: every picked class gets a closed per-period gate, one class included. */
  manualStart: boolean;
  /** Staff: no classes; the link needs district Google sign-in. */
  audience?: AssignmentAudience;
  /** Written questions go on a printed sheet; spares print unassigned. */
  writtenOnPaper?: {
    spares: number;
    boxSizes: Record<string, PaperBoxSize>;
    boxStyles: Record<string, PaperBoxStylePick>;
  };
  /** Modification groups that print their version at assign. */
  printedGroups?: PrintedGroupPick[];
}

interface QuizAssignOptions {
  plcMode: boolean;
  /** Kept for the assignment record (sheet export's Teacher column); no input. */
  teacherName: string;
  /** Selected PLC id; empty string = none chosen yet. */
  plcId: string;
  /** Unified roster picker state. */
  picker: AssignClassPickerValue;
}

/**
 * Resolve the effective period-name labels from selected rosters. These
 * labels drive the post-PIN period picker on the student app and the PLC
 * Google Sheet export. Delegates to the shared `resolveAssignmentTargets`
 * so roster lookup + period-name dedup live in one place.
 */
function resolveEffectivePeriodNames(
  picker: AssignClassPickerValue,
  rosters: ClassRoster[]
): string[] {
  return resolveAssignmentTargets(picker, rosters).periodNames;
}

/**
 * Pre-check "Share results" when the quiz came from one of the teacher's
 * PLCs (its synced group carries that PLC's id) or the teacher has one PLC.
 * Falls back to the widget's remembered `plcMode` otherwise.
 */
function resolveDefaultPlcSelection(
  quiz: QuizMetadata | null,
  config: QuizConfig,
  plcs: readonly Plc[],
  syncedGroups: Map<string, SyncedQuizGroup> | undefined
): { plcMode: boolean; plcId: string } {
  const groupId = quiz?.sync?.groupId;
  const groupPlcId = groupId ? syncedGroups?.get(groupId)?.plcId : undefined;
  if (groupPlcId && plcs.some((p) => p.id === groupPlcId)) {
    return { plcMode: true, plcId: groupPlcId };
  }
  // Sharing starts on when there is one PLC, unless the quiz came from a different one.
  if (plcs.length === 1 && !groupPlcId)
    return { plcMode: true, plcId: plcs[0].id };
  return { plcMode: config.plcMode ?? false, plcId: '' };
}

function buildDefaultAssignOptions(
  config: QuizConfig,
  quizId: string | undefined,
  rosters: ClassRoster[],
  defaultTeacherName?: string,
  plcDefault: { plcMode: boolean; plcId: string } = {
    plcMode: config.plcMode ?? false,
    plcId: '',
  }
): QuizAssignOptions {
  // Prefer the unified `lastRosterIdsByQuizId` memory. Fall back to legacy
  // ClassLink-sourcedId maps (`lastClassIdsByQuizId` / `lastClassIdByQuizId`)
  // so teachers who upgraded from pre-unification configs don't lose their
  // per-quiz preselection on first launch.
  let rememberedRosters = quizId
    ? (config.lastRosterIdsByQuizId?.[quizId] ?? [])
    : [];
  if (rememberedRosters.length === 0 && quizId) {
    const legacyMulti = config.lastClassIdsByQuizId?.[quizId];
    const legacySingle = config.lastClassIdByQuizId?.[quizId];
    const legacyClassIds =
      legacyMulti ?? (legacySingle ? [legacySingle] : undefined);
    rememberedRosters = mapLegacyClassIdsToRosterIds(legacyClassIds, rosters);
  }
  return {
    plcMode: plcDefault.plcMode,
    teacherName: config.teacherName ?? defaultTeacherName ?? '',
    plcId: plcDefault.plcId,
    picker:
      rememberedRosters.length > 0
        ? { rosterIds: rememberedRosters }
        : makeEmptyPickerValue(),
  };
}

/* ─── Props ───────────────────────────────────────────────────────────────── */

export type QuizManagerTab = 'library' | 'banks' | 'active' | 'archive';

interface QuizManagerProps {
  /** Teacher's Firebase UID — used to scope the folders subcollection. */
  userId?: string;
  /** Which widget hosts the library; `review` swaps Assign for Start. */
  variant?: QuizWidgetKind;
  /** Review's launch; while absent, Start stays disabled. */
  onStartReview?: (quiz: QuizMetadata) => void;
  /** Opens Assign for this quiz once it is in the library (a shared board's linked copy). */
  assignOnOpen?: string;
  /** Called once `assignOnOpen` has been acted on, so it doesn't reopen on a remount. */
  onAssignOpened?: () => void;
  /** This widget instance's id, for live-tour anchor scoping. */
  widgetId?: string;
  /** Keeps the header's last button clear of the connection corner tab. */
  clearsConnectionTab?: boolean;
  /** Per-period start and windows in the assign modal; absent while the flag is off. */
  periodAccess?: AssignPeriodAccessContext;
  quizzes: QuizMetadata[];
  loading: boolean;
  error: string | null;
  onNew: () => void;
  onImport: () => void;
  /** OCR the printed test paper into question text; `undefined` hides the entry. */
  onReadPaperQuestions?: (quiz: QuizMetadata) => void;
  /** Fill missing answers from a key file; shown only on quizzes that need one (R31). */
  onAddAnswerKey?: (quiz: QuizMetadata) => void;
  /** Open the paper assign flow for a library quiz. Absent when the feature is off. */
  onAssignOnPaper?: (quiz: QuizMetadata) => void;
  /** Open the scan import for a paper assignment. */
  onImportPaperResponses?: (
    assignment: QuizAssignment,
    opts?: PaperStackChoice
  ) => void;
  /** Print a paper assignment's sheets again, same seats, for lost sheets. */
  onReprintPaperSheets?: (
    assignment: QuizAssignment,
    opts?: PaperStackChoice
  ) => void;
  /** Print copies of the assigned quiz with no student on them. Absent when the feature is off. */
  onPrintPaperCopies?: (assignment: QuizAssignment) => void;
  /** Import a stack with no Paper card (a teammate's print, or one from before Assign on paper). */
  onImportLooseStack?: (quiz: QuizMetadata) => void;
  /** The quiz has a printed stack that no paper assignment owns. */
  hasLooseStack?: (quizId: string) => boolean;
  /** Assign can put written questions on paper (`paper-written-hybrid` and the paper gates). */
  writtenOnPaperAvailable?: boolean;
  /** A modification group can print its version at assign (with the paper gates). */
  printedVersionsAvailable?: boolean;
  onEdit: (quiz: QuizMetadata) => void;
  onPreview: (quiz: QuizMetadata) => void;
  /** Take the quiz as students see it. Absent when the feature is off. */
  onStudentView?: (
    quiz: QuizMetadata,
    /** From Assign: the settings being picked and each modification group's version. */
    preview?: {
      behavior: QuizBehaviorSettings;
      versions: StudentViewVersion[];
      initialVersionId: string;
    }
  ) => void;
  /**
   * Assign callback. `behavior` is the per-assignment behavior snapshot —
   * seeded from the quiz's saved settings and possibly overridden by the
   * teacher inside the assign modal; the quiz doc itself is not modified.
   */
  onAssign: (
    quiz: QuizMetadata,
    behavior: QuizBehaviorSettings,
    plcOptions: PlcOptions,
    /** Selected roster IDs (unified picker output). */
    rosterIds: string[],
    /** Optional due date (epoch ms). null = no due date. */
    dueAt: number | null,
    /**
     * M17 individual-assignment targeting (spec §5 B3) — target mode, picked
     * students/groups, per-student overrides, and the assignment-level
     * open/close window. `targetMode: 'class'` (the default) is the unchanged
     * legacy flow; the Widget handler only invokes `setAssignmentTargetsV1`
     * when `targetMode === 'students'`.
     */
    targeting: AssignTargetingValue,
    /**
     * Full quiz content already loaded via `onLoadQuizData` for the B2
     * override editor (F1 fix) — present whenever the teacher expanded
     * "Edit or add modifications" during this modal session. The
     * Widget handler reuses this instead of re-fetching from Drive; `null`/
     * `undefined` means the class-wide path never needed it, so the handler
     * still fetches once itself.
     */
    preloadedQuizData?: QuizData | null,
    /** Per-class due dates by roster id; `dueAt` is then the earliest. */
    dueAtByRosterId?: Record<string, number>,
    /** Set only by the assign stepper: per-class student picks and Manual start. */
    stepper?: QuizStepperAssign
  ) => void | Promise<void>;
  /**
   * Loads full quiz content (questions) for the assign modal's B2 override
   * editor (question subset / MC-option hider / rubric swap need question
   * data the lightweight `QuizMetadata` doesn't carry). Omitted in test
   * harnesses that don't exercise individual targeting — the "+ Individual
   * students & overrides" affordance still renders, just with an empty
   * question list until this resolves.
   */
  onLoadQuizData?: (quiz: QuizMetadata) => Promise<QuizData | null>;
  /**
   * M17 individual-assignment targeting (spec §5 B3) — skipped-ref counts
   * from the most recent `setAssignmentTargetsV1` call, keyed by assignment
   * id. Renders a discreet row marker so a skipped student is never silent.
   */
  skippedTargetsByAssignmentId?: Record<
    string,
    { ref: StudentTargetRef; reason: string }[]
  >;
  /**
   * View-only Share callback — invoked when the org-wide assignment mode
   * for Quiz is `'view-only'` and the teacher clicks the Share button.
   * Bypasses the AssignModal entirely (no mode picker, no PLC, no
   * settings, no class targeting — none of which apply to view-only
   * shares). Should mint a session/assignment with view-only mode and
   * return the student-facing URL for the modal to display. Required
   * when `assignmentMode` is `'view-only'`; otherwise unused.
   */
  onCreateViewOnlyShare?: (quiz: QuizMetadata) => Promise<string>;
  onResults: (quiz: QuizMetadata) => void;
  /** Confirms and deletes one quiz (the widget's library delete policy). */
  onDelete: (quiz: QuizMetadata) => unknown;
  /**
   * Phase 5 — duplicate kebab item. Owns the actual `duplicateQuiz` call
   * (the widget already has the hook). When omitted, the Duplicate entry
   * is hidden — e.g. view-only / shared library surfaces where the
   * current user has no library to duplicate into.
   */
  onDuplicate?: (quiz: QuizMetadata) => void | Promise<void>;
  /**
   * Optional busy-state probe. When provided, the Duplicate kebab item
   * disables itself for any quiz id whose duplicate is currently
   * in-flight. Prevents the rapid double-click pattern that previously
   * fired the duplicate twice — both attempts computed the same
   * `suggestDuplicateTitle()` output and burned 2x Drive API quota for
   * one teacher intent.
   */
  isDuplicating?: (quizId: string) => boolean;
  /** Confirms and deletes the selected quizzes; resolves true when a delete was attempted (the selection clears). */
  onBulkDelete?: (quizzes: QuizMetadata[]) => Promise<boolean>;
  /** The widget's delete path for the folder delete dialog's "delete everything" choice. */
  folderDeleteActions?: FolderDeleteActions;
  bankFolderDeleteActions?: FolderDeleteActions;
  onShare: (quiz: QuizMetadata) => void;
  /**
   * Phase 2 — "Share with PLC". Invoked when the teacher picks the new
   * kebab item on a library card. The Widget owns the modal + the actual
   * share write (creating the synced group + the PLC subcoll doc); this
   * surface only triggers it. Kebab item is hidden when this prop is
   * omitted (e.g. test harnesses).
   */
  onShareWithPlc?: (quiz: QuizMetadata) => void;
  /**
   * Bulk-select "Share with PLC": opens the PLC picker for every selected
   * quiz at once. Owned by the Widget (it renders the picker modal).
   */
  onBulkShareWithPlc?: (quizzes: QuizMetadata[]) => void;
  /**
   * Bulk-select "Merge": combines the selected quizzes into a brand-new quiz
   * (sources untouched). Resolves `true` when a merge was performed (caller
   * clears the selection) and `false` on cancel/failure.
   */
  onMergeQuizzes?: (quizzes: QuizMetadata[]) => Promise<boolean>;
  rosters: ClassRoster[];
  config: QuizConfig;

  managerTab?: QuizManagerTab;
  /** On the Library page: this title in place of the tabs (Assigned is its own section there). */
  pageTitle?: string;
  /** Whole-assignment writes the Assigned tab's class actions drive (ASSIGNED_TAB.md D21). */
  classLifecycle?: QuizLifecycle;
  /** Opens the preview pane on this quiz; a new object reopens it. */
  revealRequest?: { quizId: string } | null;
  onTabChange?: (tab: QuizManagerTab) => void;
  /** Question banks; the Banks tab renders only when this is provided. */
  banks?: QuestionBankMetadata[];
  banksLoading?: boolean;
  /** Teammates' PLC-shared banks (kind 'plc'). */
  sharedBankSources?: BankSource[];
  /** District library banks the teacher added (kind 'district'). */
  districtBankSources?: BankSource[];
  onRemoveDistrictBank?: (source: BankSource) => void | Promise<void>;
  /** District folders when district banks file into the library's folders; null keeps them in Question banks. */
  districtFolders?: FolderMap | null;
  /** District folder of each added district item, by item id. */
  districtItemFolderIds?: ReadonlyMap<string, string | null>;
  /** Files a district bank in one of the teacher's folders; null returns it to the District library folder. */
  onMoveDistrictBank?: (
    source: BankSource,
    folderId: string | null
  ) => Promise<void>;
  onNewBank?: () => void;
  onImportBank?: () => void;
  /** Quizzes and banks the extension sent from Schoology, waiting for review. */
  schoologyInboxCount?: number;
  onOpenSchoologyInbox?: () => void;
  onEditBank?: (meta: QuestionBankMetadata) => void;
  onDuplicateBank?: (meta: QuestionBankMetadata) => void | Promise<void>;
  onDeleteBank?: (meta: QuestionBankMetadata) => unknown;
  onBulkDeleteBanks?: (banks: QuestionBankMetadata[]) => Promise<boolean>;
  onReorderBanks?: (orderedIds: string[]) => Promise<void> | void;
  /** Files a bank in a Quiz folder once banks share the Quiz library's folders. */
  onMoveBankToLibraryFolder?: (
    bankId: string,
    folderId: string | null
  ) => Promise<void>;
  /** Opens the widget's PLC picker for a bank. */
  onShareBankWithPlc?: (meta: QuestionBankMetadata) => void;
  onUnshareBankFromPlc?: (
    meta: QuestionBankMetadata,
    plcId: string
  ) => void | Promise<void>;
  onPreviewBank?: (source: BankSource) => void;
  assignments?: QuizAssignment[];
  assignmentsLoading?: boolean;
  /** Adds classes to an open assignment, from Assign's "Add to the X assignment". */
  onAddClassesToAssignment?: (
    assignmentId: string,
    rosterIds: string[]
  ) => Promise<boolean>;
  onArchiveCopyUrl?: (assignment: QuizAssignment) => void;
  onArchiveMonitor?: (assignment: QuizAssignment) => void | Promise<void>;
  /** Opens the frozen copy students have; absent without the quiz-student-view flag. */
  onArchiveStudentView?: (assignment: QuizAssignment) => void | Promise<void>;
  /** Start a paused assignment: resume + navigate to monitor. */
  onArchiveStart?: (assignment: QuizAssignment) => void | Promise<void>;
  onArchiveResults?: (assignment: QuizAssignment) => void | Promise<void>;
  onArchiveEditSettings?: (assignment: QuizAssignment) => void;
  onArchiveShare?: (assignment: QuizAssignment) => void | Promise<void>;
  /** Open the retroactive "Share results with PLC…" picker (D12). */
  onArchiveSharePlcResults?: (assignment: QuizAssignment) => void;
  /** Clear an assignment's PLC results link. */
  onArchiveStopSharingPlc?: (
    assignment: QuizAssignment
  ) => void | Promise<void>;
  /**
   * Open the "Assign to Google Classroom" flow for an assignment. Only provided
   * (and the kebab action only rendered) when CLASSROOM_ASSIGN_ENABLED is on, so
   * the gating lives entirely in the host widget.
   */
  onArchiveAssignToClassroom?: (assignment: QuizAssignment) => void;
  /**
   * Publish (or unpublish) student-facing score visibility for an
   * assignment. The widget owns the picker modal and the
   * `publishAssignmentScores` call; the manager just surfaces the
   * kebab affordance.
   */
  onArchivePublishScores?: (assignment: QuizAssignment) => void | Promise<void>;
  /**
   * Revoke published score visibility in one click (skips the picker
   * modal). Only surfaced when `assignment.scoreVisibility` is published.
   */
  onArchiveUnpublishScores?: (
    assignment: QuizAssignment
  ) => void | Promise<void>;
  onArchivePauseResume?: (assignment: QuizAssignment) => void | Promise<void>;
  onArchiveDeactivate?: (assignment: QuizAssignment) => void | Promise<void>;
  /** Reopen an ended assignment back to a paused state. */
  onArchiveReopen?: (assignment: QuizAssignment) => void | Promise<void>;
  /** Reopens an ended per-class quiz for picked students only. */
  onArchiveReopenStudents?: (assignment: QuizAssignment) => void;
  onArchiveDelete?: (assignment: QuizAssignment) => void | Promise<void>;
  /** Assigned tab bulk delete, already confirmed; resolves to how many failed. */
  onArchiveDeleteMany?: (assignments: QuizAssignment[]) => Promise<number>;
  /** Opens the publish dialog once for several closed assignments. */
  onArchivePublishMany?: (assignments: QuizAssignment[]) => void;
  /** Signed-in teacher's display name; default `teacherName` on new assignments. */
  defaultTeacherName?: string;
  /**
   * Live snapshot of `/synced_quizzes/{groupId}` docs the local user
   * participates in. Drives the "Synced" / "Sync available" pills on
   * library cards and the "Sync" button on assignment cards. The
   * absence of an entry for a quiz's `syncGroupId` (e.g. while the
   * subscription is hydrating) renders as "synced but version
   * unknown" — the badges hide, the actions stay disabled.
   */
  syncedGroups?: Map<string, SyncedQuizGroup>;
  /**
   * Pull the canonical content for a synced quiz into the local Drive
   * replica. Wired from Widget.tsx → useQuiz.pullSyncedQuiz.
   */
  onPullSyncedQuiz?: (quiz: QuizMetadata) => void | Promise<void>;
  /**
   * Detach a quiz from its synced group ("Stop syncing"). Wired from
   * Widget.tsx → useQuiz.detachSyncedQuiz.
   */
  onDetachSyncedQuiz?: (quiz: QuizMetadata) => void | Promise<void>;
  /**
   * Rebuild a synced assignment's session questions from the latest
   * canonical content. Wired from Widget.tsx →
   * useQuizAssignments.syncAssignmentToLatest.
   */
  onSyncAssignment?: (a: QuizAssignment) => void | Promise<void>;
  /** District library items that target this teacher; the toolbar button shows only when above zero. */
  districtLibraryCount?: number;
  onOpenDistrictLibrary?: () => void;
  /** True for a linked, read-only District library copy: no Edit or Share, and "Make my own copy". */
  isDistrictCopy?: (quiz: QuizMetadata) => boolean;
  onMakeOwnCopy?: (quiz: QuizMetadata) => void | Promise<void>;
  /** Org-wide assignment mode. Drives Assign-vs-Share button labels and the
   *  In-Progress-vs-Shared tab label. Defaults to `'submissions'`. */
  assignmentMode?: AssignmentMode;
  /**
   * Number of students in the currently-active assignment's session whose
   * results view is locked out (`response.resultsLockedOut === true`).
   * When `> 0`, the Monitor primary action on the matching assignment's
   * row renders a small rose badge so teachers see the attention-needing
   * count without opening the monitor. Only the active assignment's count
   * is available because we reuse the existing teacher session listener —
   * other assignments are not subscribed to.
   */
  activeAssignmentLockedCount?: number;
  /**
   * Optional persistence hook for manual drag-reorder of the library. Drag
   * reordering is only enabled when this callback is provided; otherwise the
   * library order remains fixed for the current session.
   */
  onReorderQuizzes?: (orderedIds: string[]) => Promise<void> | void;
  /** Surfaces a failed folder move (drag or bulk) as a toast. */
  onError?: (message: string) => void;
}

/* ─── Printed group copies on a device assignment card ─────────────────────── */

/** `copies` picks the printed versions over the written-answer stack on the same card. */
export interface PaperStackChoice {
  copies?: boolean;
}

const importCopiesAction = (
  a: QuizAssignment,
  onImport: (a: QuizAssignment, opts?: PaperStackChoice) => void
): LibraryMenuAction => ({
  id: 'import-copies',
  label: 'Import paper responses',
  icon: ScanLine,
  anchor: tourTypeAttr('quiz-library.import-paper-copies', 'quiz'),
  onClick: () => onImport(a, { copies: true }),
});

const reprintCopiesAction = (
  a: QuizAssignment,
  onReprint: (a: QuizAssignment, opts?: PaperStackChoice) => void
): LibraryMenuAction => ({
  id: 'reprint-copies',
  label: 'Print paper copies',
  icon: Printer,
  anchor: tourTypeAttr('quiz-library.reprint-paper-copies', 'quiz'),
  onClick: () => onReprint(a, { copies: true }),
});

const printCopiesAction = (
  a: QuizAssignment,
  onPrint: (a: QuizAssignment) => void
): LibraryMenuAction => ({
  id: 'print-copies',
  label: 'Print paper copies',
  icon: Printer,
  anchor: tourTypeAttr('quiz-library.print-paper-copies', 'quiz'),
  onClick: () => onPrint(a),
});

/* ─── Status resolver for archive cards ───────────────────────────────────── */

/** Folds related In Progress and Completed menu rows into side menus; a group of one stays a plain row. */
function groupArchiveSecondaries(
  rows: LibraryMenuAction[]
): LibraryMenuAction[] {
  const groups: Array<{
    ids: string[];
    id: string;
    label: string;
    icon: LibraryMenuAction['icon'];
    anchor: TourAnchorAttrs;
    rename?: Record<string, string>;
  }> = [
    {
      ids: [
        'import-paper',
        'import-written',
        'reprint-paper',
        'reprint-written',
        'import-copies',
        'reprint-copies',
        'print-copies',
      ],
      id: 'paper',
      label: 'Paper',
      icon: Printer,
      anchor: tourTypeAttr('quiz-library.archive-paper-menu', 'quiz'),
    },
    {
      ids: ['share', 'share-plc-results', 'stop-sharing-plc'],
      id: 'share-menu',
      label: 'Share',
      icon: Share2,
      anchor: tourTypeAttr('quiz-library.archive-share-menu', 'quiz'),
      rename: { share: 'Get link' },
    },
    {
      ids: ['publish-scores', 'unpublish-scores'],
      id: 'published-results',
      label: 'Published scores',
      icon: Send,
      anchor: tourTypeAttr('quiz-library.archive-published-menu', 'quiz'),
    },
  ];
  const out = [...rows];
  for (const g of groups) {
    const members = out.filter((r) => g.ids.includes(r.id));
    if (members.length < 2) continue;
    const first = out.indexOf(members[0]);
    const folded: LibraryMenuAction = {
      id: g.id,
      label: g.label,
      icon: g.icon,
      anchor: g.anchor,
      onClick: members[0].onClick,
      submenu: members.map((m) =>
        g.rename?.[m.id] ? { ...m, label: g.rename[m.id] } : m
      ),
    };
    out.splice(first, 1, folded);
    for (const m of members.slice(1)) out.splice(out.indexOf(m), 1);
  }
  return out;
}

function resolveStatus(
  status: QuizAssignment['status'],
  isViewOnly: boolean,
  paper = false
): AssignmentStatusBadge {
  if (paper && status !== 'inactive')
    return { label: 'Paper', tone: 'neutral' };
  // View-only shares get share-flavored labels so the active/archive UI
  // doesn't pretend submissions are happening when they aren't. "Closed"
  // is the cross-widget archive label (cf. MiniAppManager.statusBadge).
  if (isViewOnly) {
    if (status === 'inactive') {
      return { label: 'Closed', tone: 'neutral' };
    }
    return { label: 'Shared', tone: 'success', dot: true };
  }
  if (status === 'active') {
    return { label: 'Live', tone: 'success', dot: true };
  }
  if (status === 'paused') {
    return { label: 'Paused', tone: 'warn', dot: true };
  }
  return { label: 'Ended', tone: 'neutral' };
}

/* ─── Helpers for library sort ────────────────────────────────────────────── */

const SORT_OPTIONS: LibrarySortOption[] = [
  { key: 'manual', label: 'Manual', defaultDir: 'asc' },
  { key: 'updated', label: 'Last updated', defaultDir: 'desc' },
  { key: 'created', label: 'Date created', defaultDir: 'desc' },
  { key: 'title', label: 'Title', defaultDir: 'asc' },
  { key: 'questions', label: 'Question count', defaultDir: 'desc' },
];

/* Module-level constants passed to useLibraryView / useSortableReorder —
 * keeping these stable across renders prevents `visibleItems` from being
 * re-derived every render (which would drive `useSortableReorder` into a
 * setState-during-render loop). */

/**
 * How many of a quiz's questions still need an answer key
 * (docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D6). Read from the metadata so the
 * library never loads the quiz body from Drive to answer it; absent on
 * quizzes saved before the field existed, which is correctly "none".
 */
const quizNeedsKeyCount = (quiz: QuizMetadata): number =>
  quiz.needsKeyCount ?? 0;

/** Why Assign is off, named so the tooltip says what to do about it. */
const needsKeyAssignReason = needsKeyMessage;

// Title + the question-text blob written on save (see QuizMetadata.searchText)
// so search matches question content, not just titles.
const LIBRARY_SEARCH_FIELDS = (q: QuizMetadata): string =>
  q.searchText ? `${q.title} ${q.searchText}` : q.title;

const LIBRARY_INITIAL_SORT = { key: 'updated', dir: 'desc' as const };

const QUIZ_GET_ID = (q: QuizMetadata): string => q.id;
const QUIZ_NOUN = ['quiz', 'quizzes'] as const;
const MIXED_NOUN = ['item', 'items'] as const;

// Exported so tests exercise the real comparator rather than a re-declared
// lambda. Constant export on a component file is intentional here.
// eslint-disable-next-line react-refresh/only-export-components
export const SORT_COMPARATORS: Record<
  string,
  (a: QuizMetadata, b: QuizMetadata, dir: 'asc' | 'desc') => number
> = {
  manual: (a, b) => (a.order ?? 0) - (b.order ?? 0),
  updated: (a, b, dir) => {
    const av = a.updatedAt || a.createdAt;
    const bv = b.updatedAt || b.createdAt;
    return dir === 'asc' ? av - bv : bv - av;
  },
  created: (a, b, dir) => {
    return dir === 'asc'
      ? a.createdAt - b.createdAt
      : b.createdAt - a.createdAt;
  },
  title: (a, b, dir) => {
    const cmp = a.title.localeCompare(b.title);
    return dir === 'asc' ? cmp : -cmp;
  },
  questions: (a, b, dir) => {
    return dir === 'asc'
      ? a.questionCount - b.questionCount
      : b.questionCount - a.questionCount;
  },
};

/**
 * RefreshCw with `animate-spin` baked in. Used as the badge icon while a
 * synced-quiz pull is in flight so the user gets immediate visual feedback
 * even before the Firestore listener delivers the bumped version.
 */
const SpinningRefreshIcon: React.ComponentType<{
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}> = ({ className, ...rest }) => (
  <RefreshCw {...rest} className={`${className ?? ''} animate-spin`.trim()} />
);

/* ─── Main component ──────────────────────────────────────────────────────── */

export const QuizManager: React.FC<QuizManagerProps> = ({
  userId,
  widgetId,
  clearsConnectionTab = false,
  periodAccess,
  quizzes,
  loading,
  error,
  onNew,
  onImport,
  onReadPaperQuestions,
  onAddAnswerKey,
  onAssignOnPaper,
  onImportPaperResponses,
  onReprintPaperSheets,
  onPrintPaperCopies,
  onImportLooseStack,
  hasLooseStack,
  writtenOnPaperAvailable = false,
  printedVersionsAvailable = false,
  onEdit,
  onPreview,
  onStudentView,
  onAssign,
  onLoadQuizData,
  skippedTargetsByAssignmentId,
  onResults,
  onDelete,
  onDuplicate,
  isDuplicating,
  onBulkDelete,
  folderDeleteActions,
  bankFolderDeleteActions,
  onShare,
  onShareWithPlc,
  onBulkShareWithPlc,
  onMergeQuizzes,
  rosters,
  config,
  managerTab: managerTabProp = 'library',
  pageTitle,
  classLifecycle,
  revealRequest = null,
  onTabChange,
  banks,
  banksLoading = false,
  sharedBankSources,
  districtBankSources,
  onRemoveDistrictBank,
  districtFolders = null,
  districtItemFolderIds,
  onMoveDistrictBank,
  onNewBank,
  onImportBank,
  schoologyInboxCount = 0,
  onOpenSchoologyInbox,
  onEditBank,
  onDuplicateBank,
  onDeleteBank,
  onBulkDeleteBanks,
  onReorderBanks,
  onMoveBankToLibraryFolder,
  onShareBankWithPlc,
  onUnshareBankFromPlc,
  onPreviewBank,
  assignments = [],
  assignmentsLoading = false,
  onAddClassesToAssignment,
  onArchiveCopyUrl,
  onArchiveMonitor,
  onArchiveStudentView,
  onArchiveStart,
  onArchiveResults,
  onArchiveEditSettings,
  onArchiveShare,
  onArchiveSharePlcResults,
  onArchiveStopSharingPlc,
  onArchiveAssignToClassroom,
  onArchivePublishScores,
  onArchiveUnpublishScores,
  onArchivePauseResume,
  onArchiveDeactivate,
  onArchiveReopen,
  onArchiveReopenStudents,
  onArchiveDelete,
  onArchiveDeleteMany,
  onArchivePublishMany,
  defaultTeacherName,
  syncedGroups,
  onPullSyncedQuiz,
  onDetachSyncedQuiz,
  onSyncAssignment,
  districtLibraryCount = 0,
  onOpenDistrictLibrary,
  isDistrictCopy,
  onMakeOwnCopy,
  assignmentMode = 'submissions',
  onCreateViewOnlyShare,
  activeAssignmentLockedCount = 0,
  onReorderQuizzes,
  onError,
  variant = 'quiz',
  onStartReview,
  assignOnOpen,
  onAssignOpened,
}) => {
  const isReview = variant === 'review';
  const {
    canAccessFeature,
    user,
    featurePermissions: linkPermissions,
  } = useAuth();
  const supportStaffOn = canAccessFeature(SUPPORT_STAFF_FEATURE_ID);
  // ASSIGNED_TAB.md D12/D19: Library and Assigned, Quiz only, behind the preview flag.
  // ADR 0018: the assignment page design wins over the Assigned tab design when both are on (F2).
  const pageOn =
    !isReview && !!classLifecycle && canAccessFeature('assignment-page');
  const assignedOn =
    pageOn ||
    (!isReview && !!classLifecycle && canAccessFeature('assigned-tab'));
  const managerTab: QuizManagerTab =
    assignedOn && managerTabProp === 'archive' ? 'active' : managerTabProp;
  // Banks open from the Library sidebar instead of their own tab; Archive reads Completed.
  const banksInLibrary = !isReview && Boolean(banks && onNewBank && onEditBank);
  // Plan D12: the stepper always prefills last-used rules.
  const { lastUsed: lastAssignSettings } = useLastQuizAssignSettings(
    userId,
    !isReview
  );
  const isViewOnly = !isReview && assignmentMode === 'view-only';
  const primaryActionLabel = isReview
    ? 'Start'
    : isViewOnly
      ? 'Share'
      : 'Assign';
  const shellLabel = isReview ? 'Review' : 'Quiz';
  const noop = () => {
    /* action not wired */
  };

  const { t } = useTranslation();
  const { showConfirm } = useDialog();
  const claudeReview = useClaudeReview('quizzes');

  // ─── Assign stepper state ─────────────────────────────────────────────────
  const [assignTarget, setAssignTarget] = useState<QuizMetadata | null>(null);

  // ─── View-only Share modal state ──────────────────────────────────────────
  // Bypasses the assign stepper entirely — class targeting, PLC, mode picker,
  // and per-assignment settings are all meaningless for view-only shares.
  const [viewOnlyShareTarget, setViewOnlyShareTarget] =
    useState<QuizMetadata | null>(null);
  const [viewOnlyShareLink, setViewOnlyShareLink] = useState<string | null>(
    null
  );
  const [viewOnlyShareError, setViewOnlyShareError] = useState<string | null>(
    null
  );
  const [isCreatingViewOnlyShare, setIsCreatingViewOnlyShare] = useState(false);

  // ─── Synced-quiz pull in-flight tracking ──────────────────────────────────
  // The "Sync available" pill flips to a "Syncing…" pill the instant a pull
  // starts so the user gets immediate feedback before the Firestore listener
  // delivers the bumped version (which can lag a beat on slow connections,
  // making the click feel like nothing happened). The ref is the source of
  // truth for read-back in the handler; the state copy drives re-renders.
  const inFlightSyncRef = useRef<Set<string>>(new Set());
  const [syncingQuizIds, setSyncingQuizIds] = useState<ReadonlySet<string>>(
    new Set()
  );

  const handlePullSync = useCallback(
    async (quiz: QuizMetadata) => {
      if (!onPullSyncedQuiz) return;
      if (inFlightSyncRef.current.has(quiz.id)) return;
      inFlightSyncRef.current.add(quiz.id);
      setSyncingQuizIds(new Set(inFlightSyncRef.current));
      try {
        await onPullSyncedQuiz(quiz);
      } finally {
        inFlightSyncRef.current.delete(quiz.id);
        setSyncingQuizIds(new Set(inFlightSyncRef.current));
      }
    },
    [onPullSyncedQuiz]
  );

  // A view-only share carries no scoring, so an unanswered question can't
  // break it — only Assign is gated (D6).
  const assignDisabledReason = useCallback(
    (quiz: QuizMetadata): string | undefined => {
      if (isReview) return onStartReview ? undefined : 'Coming soon';
      if (isViewOnly) return undefined;
      const count = quizNeedsKeyCount(quiz);
      return count > 0 ? needsKeyAssignReason(count) : undefined;
    },
    [isViewOnly, isReview, onStartReview]
  );

  const openShareOrAssign = useCallback(
    (quiz: QuizMetadata) => {
      if (isReview) {
        onStartReview?.(quiz);
        return;
      }
      // Belt and braces: the row's Assign button is already disabled for a
      // quiz with unanswered questions, but a keyboard or programmatic path
      // must not create an assignment that can't be scored.
      if (!isViewOnly && quizNeedsKeyCount(quiz) > 0) return;
      claudeReview.whenReviewed(quiz, () => {
        if (isViewOnly) {
          setViewOnlyShareTarget(quiz);
          setViewOnlyShareLink(null);
          setViewOnlyShareError(null);
        } else {
          // Classroom posts from the assignment's menu, so there is no destination chooser.
          // eslint-disable-next-line react-hooks/immutability -- stable state setter referenced before its declaration
          setAssignBehavior(getQuizAssignPrefill(lastAssignSettings));
          setAssignTarget(quiz);
        }
      });
    },
    [isViewOnly, claudeReview, isReview, onStartReview, lastAssignSettings]
  );

  const handleConfirmViewOnlyShare = useCallback(async () => {
    if (!viewOnlyShareTarget || !onCreateViewOnlyShare) return;
    setIsCreatingViewOnlyShare(true);
    setViewOnlyShareError(null);
    try {
      const url = await onCreateViewOnlyShare(viewOnlyShareTarget);
      setViewOnlyShareLink(url);
    } catch (err) {
      setViewOnlyShareError(
        err instanceof Error ? err.message : 'Failed to create share link.'
      );
    } finally {
      setIsCreatingViewOnlyShare(false);
    }
  }, [viewOnlyShareTarget, onCreateViewOnlyShare]);

  const closeViewOnlyShareModal = useCallback(() => {
    setViewOnlyShareTarget(null);
    setViewOnlyShareLink(null);
    setViewOnlyShareError(null);
  }, []);
  const [assignOptions, setAssignOptions] = useState<QuizAssignOptions>(() =>
    buildDefaultAssignOptions(config, undefined, rosters, defaultTeacherName)
  );
  // Per-assignment behavior overrides, seeded from the quiz's saved settings
  // when the modal opens. Edits here never write back to the quiz doc.
  const [assignBehavior, setAssignBehavior] =
    useState<QuizBehaviorSettings | null>(null);
  // M17 individual-assignment targeting state (spec §5 B3). Default
  // 'class' mode renders none of B1/B2 — see `AssignTargetingSection`.
  const [assignTargeting, setAssignTargeting] = useState<AssignTargetingValue>(
    EMPTY_ASSIGN_TARGETING_VALUE
  );
  // Full quiz content for the current assign modal's question-override
  // fields (question subset / MC-option hider / rubric swap). `QuizMetadata`
  // doesn't carry questions — loaded on demand via `onLoadQuizData`.
  const [assignQuizData, setAssignQuizData] = useState<QuizData | null>(null);
  // Per-class student picks (D5a) and the When choice (D6).
  const [assignStudentsByClass, setAssignStudentsByClass] = useState<
    AssignClassesValue['studentsByClass']
  >({});
  const quizWhenSeed = (): AssignWhenValue =>
    defaultWhenValue({
      activity: 'quiz',
      bellAvailable: !!periodAccess,
      manualAvailable: true,
    });
  const assignWhenState = useAssignWhen('quiz', quizWhenSeed, {
    manualDue: true,
  });
  const assignWhen = assignWhenState.when;
  const setAssignWhen = assignWhenState.setWhen;
  const [assignWritten, setAssignWritten] = useState<WrittenAnswersValue>(
    DEFAULT_WRITTEN_ANSWERS
  );
  const [assignError, setAssignError] = useState<string | null>(null);
  const assignAudience = useAssignAudience();
  const assignToStaff = assignAudience.audience === 'staff';
  // Tracks the quiz id whose full content has been loaded/in-flight for the
  // current assign modal (F1 fix) — see `handleExpandIndividualTargeting`.
  const loadedAssignQuizDataForRef = useRef<string | null>(null);
  const { rubrics: assignRubrics } = useRubrics(userId);
  const handRaiseMode = useQuizHandRaiseMode();
  const translationAllowed = canAccessFeature(QUIZ_TRANSLATION_FEATURE);
  // §10 assign advisory: coverage comes from the in-memory index; Generate reuses the editor hook.
  const assignTranslations = useQuizTranslations(assignQuizData, assignTarget);

  // Subscribed at the parent so the stepper's Sharing step and
  // handleStepperAssign (effective-id resolution) read the same source.
  const { plcs } = usePlcs();

  // Reset assign form when modal re-opens (adjust-state-while-rendering)
  const [prevAssignTarget, setPrevAssignTarget] = useState<QuizMetadata | null>(
    null
  );
  if (assignTarget !== prevAssignTarget) {
    setPrevAssignTarget(assignTarget);
    if (assignTarget) {
      setAssignTargeting(EMPTY_ASSIGN_TARGETING_VALUE);
      setAssignQuizData(null);
      setAssignStudentsByClass({});
      setAssignWritten(DEFAULT_WRITTEN_ANSWERS);
      assignWhenState.reseed(quizWhenSeed());
      // eslint-disable-next-line react-hooks/refs -- reset with the adjust-state-while-rendering block
      loadedAssignQuizDataForRef.current = null;
      const defaults = buildDefaultAssignOptions(
        config,
        assignTarget.id,
        rosters,
        defaultTeacherName,
        resolveDefaultPlcSelection(assignTarget, config, plcs, syncedGroups)
      );
      // A remembered class that already has this quiz open would make a second copy.
      setAssignOptions({
        ...defaults,
        picker: {
          ...defaults.picker,
          rosterIds: withoutLiveClasses(
            defaults.picker.rosterIds,
            quizOpenInputs(assignments, assignTarget.id, rosters)
          ),
        },
      });
    }
  }

  // Lazily loads the assign modal's question data from an external system
  // (Drive) — ONLY when the teacher expands "+ Individual students &
  // overrides" (F1 fix). The class-wide path never touches `onLoadQuizData`,
  // so a class-wide assign fetches the quiz exactly once (at assign time in
  // the Widget handler), same as before this feature existed. Re-expanding
  // the same quiz's targeting section doesn't re-fetch, and the assign
  // handler below reuses whatever this resolved instead of fetching again.
  const handleExpandIndividualTargeting = (): void => {
    if (!assignTarget || !onLoadQuizData) return;
    if (loadedAssignQuizDataForRef.current === assignTarget.id) return;
    loadedAssignQuizDataForRef.current = assignTarget.id;
    const target = assignTarget;
    void onLoadQuizData(target).then((data) => {
      // Drop a response for a since-abandoned target (modal reopened on a
      // different quiz before this resolved).
      if (loadedAssignQuizDataForRef.current === target.id) {
        setAssignQuizData(data);
      }
    });
  };

  // Also loads in the background as soon as the assign modal opens (not
  // only on individual-targeting expand) — the recording advisory below
  // needs question content to know whether the quiz has any recording
  // questions. Same dedupe ref as the expand path, so a teacher who then
  // expands individual targeting doesn't trigger a second fetch.
  useEffect(() => {
    handleExpandIndividualTargeting();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assignTarget]);

  const arrivedQuiz = assignOnOpen
    ? quizzes.find((q) => q.id === assignOnOpen)
    : undefined;
  const openArrivedQuiz = useEffectEvent((quiz: QuizMetadata) => {
    onAssignOpened?.();
    const missingKeys = quizNeedsKeyCount(quiz);
    if (!isReview && !isViewOnly && missingKeys > 0) {
      onError?.(needsKeyAssignReason(missingKeys));
      return;
    }
    openShareOrAssign(quiz);
  });
  useEffect(() => {
    if (arrivedQuiz) openArrivedQuiz(arrivedQuiz);
  }, [arrivedQuiz]);

  // Live ClassLink fetching is no longer performed at assign time. Imported
  // ClassLink rosters carry their own `classlinkClassId` metadata so the
  // student SSO gate resolves purely from rosters; live ClassLink data is
  // reached only via the Classes sidebar's Import dialog.

  // ─── Folder navigation (Wave 3-B-3) ───────────────────────────────────────
  const folderState = useFolders(userId, 'quiz');
  const bankFolderState = useFolders(
    banksInLibrary ? userId : undefined,
    'question_bank'
  );
  useCopyBankFoldersToLibrary({
    enabled: banksInLibrary,
    userId,
    banks: banks ?? [],
    banksLoading,
    bankFolders: bankFolderState,
    quizFolders: folderState,
    move: onMoveBankToLibraryFolder,
  });
  // Banks sit beside quizzes in the Quiz folders; a missing folder means the top level.
  const libraryBanks = useMemo(
    () => (banksInLibrary ? (banks ?? []) : []),
    [banksInLibrary, banks]
  );
  const quizFolderIds = useMemo(
    () => new Set(folderState.folders.map((f) => f.id)),
    [folderState.folders]
  );
  const bankFolderOf = useCallback(
    (bank: QuestionBankMetadata): string | null =>
      bank.libraryFolderId && quizFolderIds.has(bank.libraryFolderId)
        ? bank.libraryFolderId
        : null,
    [quizFolderIds]
  );
  const bankById = useMemo(
    () => new Map(libraryBanks.map((b) => [b.id, b])),
    [libraryBanks]
  );
  // District banks file into a pinned District library folder that mirrors the district folders.
  const districtBanks = useMemo(
    () =>
      banksInLibrary && districtFolders
        ? (districtBankSources ?? []).filter((s) => s.kind === 'district')
        : [],
    [banksInLibrary, districtFolders, districtBankSources]
  );
  const districtByKey = useMemo(
    () => new Map(districtBanks.map((s) => [s.key, s])),
    [districtBanks]
  );
  const districtFolderOf = useCallback(
    (source: BankSource): string =>
      districtBankFolderId(
        districtFolders ?? {},
        districtItemFolderIds?.get(source.bankId),
        source.districtFolderId,
        quizFolderIds
      ),
    [districtFolders, districtItemFolderIds, quizFolderIds]
  );
  const libraryFolders = useMemo(() => {
    const pinned = districtFolders
      ? districtSourceFolders(
          districtFolders,
          districtBanks.map((s) => districtItemFolderIds?.get(s.bankId))
        )
      : [];
    return pinned.length > 0
      ? [...pinned, ...folderState.folders]
      : folderState.folders;
  }, [
    districtFolders,
    districtBanks,
    districtItemFolderIds,
    folderState.folders,
  ]);
  const bankFolderIds = useMemo(
    () =>
      banksInLibrary
        ? [
            ...libraryBanks.map(bankFolderOf),
            ...districtBanks.map(districtFolderOf),
          ]
        : undefined,
    [
      banksInLibrary,
      libraryBanks,
      bankFolderOf,
      districtBanks,
      districtFolderOf,
    ]
  );
  const bankFolderIdOf = useCallback(
    (id: string): string | null => {
      const bank = bankById.get(id);
      if (bank) return bankFolderOf(bank);
      const source = districtByKey.get(id);
      return source ? districtFolderOf(source) : null;
    },
    [bankById, bankFolderOf, districtByKey, districtFolderOf]
  );
  const [districtMoveTarget, setDistrictMoveTarget] =
    useState<BankSource | null>(null);
  const [bankPickerTarget, setBankPickerTarget] =
    useState<QuestionBankMetadata | null>(null);
  const { buildActions: buildBankActions } = useBankMenuActions({
    userId,
    plcs,
    onEditBank: onEditBank ?? noop,
    onDuplicateBank: onDuplicateBank ?? noop,
    onDeleteBank: onDeleteBank ?? noop,
    onShareBankWithPlc,
    onUnshareBankFromPlc,
  });
  const banksOpen = banksInLibrary && managerTab === 'banks';
  // Quiz whose "Move to folder" picker is open (null = picker closed).
  const [folderPickerTarget, setFolderPickerTarget] =
    useState<QuizMetadata | null>(null);

  // ─── Bulk selection (Step 8) ──────────────────────────────────────────────
  const selection = useLibrarySelection();
  const [selectionMode, setSelectionMode] = useState(false);
  const [targetsModalOpen, setTargetsModalOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  // Phase 5 follow-up — preview pane state. We store the id (not the
  // metadata object) so the pane always reflects the latest Firestore
  // snapshot for the previewed quiz. Storing the object pinned the pane
  // to a stale copy and routed the "Open editor" primary action to a
  // possibly-deleted quiz id (subagent review flag on PR #1588).
  const [previewQuizId, setPreviewQuizId] = useState<string | null>(
    revealRequest?.quizId ?? null
  );
  const [prevRevealRequest, setPrevRevealRequest] = useState(revealRequest);
  if (prevRevealRequest !== revealRequest) {
    setPrevRevealRequest(revealRequest);
    if (revealRequest) setPreviewQuizId(revealRequest.quizId);
  }
  // Exit selection mode if the user leaves the library tab
  const [prevManagerTab, setPrevManagerTab] = useState(managerTab);
  if (prevManagerTab !== managerTab) {
    setPrevManagerTab(managerTab);
    if (managerTab !== 'library' && selectionMode) {
      setSelectionMode(false);
      selection.clear();
    }
  }

  // Count quizzes per folder id (+ `root` for unfoldered items) for sidebar
  // badges.
  const folderItemCounts = useMemo(
    () => countItemsByFolder(quizzes),
    [quizzes]
  );
  const folderView = useFolderViewSidebar({
    setFolderColor: folderState.setFolderColor,
    reorderSiblings: folderState.reorderSiblings,
    noun: { one: 'quiz', many: 'quizzes' },
    items: quizzes,
    ...folderDeleteActions,
  });

  const lastAssignedAt = useMemo(
    () => latestAssignedAt(assignments, (a) => a.quizId),
    [assignments]
  );
  const quizRecentAt = useCallback(
    (q: QuizMetadata) =>
      Math.max(q.updatedAt ?? q.createdAt ?? 0, lastAssignedAt.get(q.id) ?? 0),
    [lastAssignedAt]
  );

  // ─── Library tab toolbar state ────────────────────────────────────────────
  const libraryView = useFolderLibraryView<QuizMetadata>({
    items: quizzes,
    folderView: {
      library: 'quiz',
      userId,
      folders: libraryFolders,
      foldersLoading: folderState.loading,
      reorderSiblings: folderState.reorderSiblings,
      getId: QUIZ_GET_ID,
      getRecentAt: quizRecentAt,
      itemNoun: banksInLibrary ? MIXED_NOUN : QUIZ_NOUN,
      extraItemFolderIds: bankFolderIds,
      extraFolderIdOf: banksInLibrary ? bankFolderIdOf : undefined,
    },
    initialSort: LIBRARY_INITIAL_SORT,
    // Phase 2 redesign: the library is list-only (monitor row idiom).
    initialViewMode: 'list',
    searchFields: LIBRARY_SEARCH_FIELDS,
    sortComparators: SORT_COMPARATORS,
  });

  const onReorderCommit = useCallback(
    async (orderedIds: string[]) => {
      if (onReorderQuizzes) {
        await onReorderQuizzes(orderedIds);
      }
    },
    [onReorderQuizzes]
  );

  const reorder = useSortableReorder<QuizMetadata>({
    items: libraryView.visibleItems,
    getId: QUIZ_GET_ID,
    onCommit: onReorderCommit,
  });

  // ─── Derived counts for tab badges ────────────────────────────────────────
  const activeAssignments = useMemo(
    () => assignments.filter((a) => a.status !== 'inactive'),
    [assignments]
  );
  const inactiveAssignments = useMemo(
    () => assignments.filter((a) => a.status === 'inactive'),
    [assignments]
  );

  const studentViewOn = canAccessFeature('quiz-student-view');
  const quizUpdatedAtById = useMemo(
    () =>
      studentViewOn
        ? new Map(quizzes.map((q) => [q.id, q.updatedAt]))
        : undefined,
    [quizzes, studentViewOn]
  );

  // Per-quiz assignment index for the library rows' status badges and
  // "Last assigned" metadata.
  const assignmentsByQuizId = useMemo(() => {
    const byQuiz = new Map<string, QuizAssignment[]>();
    for (const a of assignments) {
      const list = byQuiz.get(a.quizId);
      if (list) list.push(a);
      else byQuiz.set(a.quizId, [a]);
    }
    return byQuiz;
  }, [assignments]);

  // ─── Build per-quiz card actions ──────────────────────────────────────────
  // Sync availability: a quiz is "stale" when its `sync.lastSyncedVersion`
  // trails the canonical `/synced_quizzes/{groupId}.version`. We surface
  // a "Sync available" action only when both sides are populated;
  // hydration races (group hasn't subscribed yet) collapse to "no
  // action shown" rather than an enabled-but-broken button.
  const buildQuizSecondaryActions = (
    quiz: QuizMetadata
  ): LibraryMenuAction[] => {
    const group = quiz.sync ? syncedGroups?.get(quiz.sync.groupId) : undefined;
    const isStale =
      !!group && group.version > (quiz.sync?.lastSyncedVersion ?? 0);
    const actions: LibraryMenuAction[] = [
      onStudentView
        ? {
            id: 'preview',
            label: 'Preview',
            icon: Eye,
            onClick: () => onPreview(quiz),
            submenu: [
              {
                id: 'check-answers',
                label: 'Check answers',
                icon: CheckCircle2,
                onClick: () => onPreview(quiz),
              },
              {
                id: 'student-view',
                label: 'Student view',
                icon: Eye,
                onClick: () => onStudentView(quiz),
              },
            ],
          }
        : {
            id: 'preview',
            label: 'Check answers',
            icon: Eye,
            onClick: () => onPreview(quiz),
          },
      {
        id: 'edit',
        label: 'Edit',
        icon: Edit2,
        onClick: () => onEdit(quiz),
      },
      ...(onAddAnswerKey && quizNeedsKeyCount(quiz) > 0
        ? [
            {
              id: 'add-answer-key',
              label: 'Add answer key',
              icon: KeyRound,
              onClick: () => onAddAnswerKey(quiz),
            },
          ]
        : []),
      // Phase 5 — Duplicate. Rendered just below Edit so the visual
      // weight of the destructive action (Delete) stays at the bottom of
      // the menu. Hidden when no `onDuplicate` is wired (view-only and
      // test harnesses).
      ...(onDuplicate
        ? [
            buildDuplicateAction(quiz, () => void onDuplicate(quiz), {
              disabled: isDuplicating?.(quiz.id),
              disabledReason: 'Duplicating…',
            }),
          ]
        : []),
      // The assign dialog can't open for view-only libraries or a quiz missing answers, so paper printing stays in the menu there.
      ...(onAssignOnPaper && (isViewOnly || quizNeedsKeyCount(quiz) > 0)
        ? [
            {
              id: 'assign-paper',
              label: 'Assign on paper',
              icon: Printer,
              onClick: () => onAssignOnPaper(quiz),
            },
          ]
        : []),
      ...(onImportLooseStack && hasLooseStack?.(quiz.id)
        ? [
            {
              id: 'import-paper',
              label: 'Import responses',
              icon: ScanLine,
              onClick: () => onImportLooseStack(quiz),
              anchor: tourTypeAttr('quiz-library.import-stack', 'quiz'),
            },
          ]
        : []),
      ...(onReadPaperQuestions
        ? [
            {
              id: 'read-paper-questions',
              label: 'Import questions',
              icon: ScanText,
              onClick: () => onReadPaperQuestions(quiz),
              anchor: tourTypeAttr('quiz-library.import-questions', 'quiz'),
            },
          ]
        : []),
      onShareWithPlc
        ? {
            id: 'share',
            label: 'Share',
            icon: Share2,
            onClick: () => onShare(quiz),
            anchor: tourTypeAttr('quiz-library.card-share-menu', 'quiz'),
            submenu: [
              {
                id: 'get-link',
                label: 'Get link',
                icon: Link2,
                onClick: () => onShare(quiz),
              },
              {
                id: 'share-with-plc',
                label: 'Share with PLC',
                icon: Users2,
                onClick: () => onShareWithPlc(quiz),
                anchor: tourTypeAttr('quiz-library.card-share-plc', 'quiz'),
              },
            ],
          }
        : {
            id: 'share',
            label: 'Share',
            icon: Link2,
            onClick: () => onShare(quiz),
            anchor: tourTypeAttr('quiz-library.card-share', 'quiz'),
          },
    ];
    if (isStale && onPullSyncedQuiz) {
      const isSyncing = syncingQuizIds.has(quiz.id);
      actions.push({
        id: 'sync-now',
        label: isSyncing ? 'Syncing…' : 'Sync available',
        icon: isSyncing ? SpinningRefreshIcon : RefreshCw,
        disabled: isSyncing,
        onClick: () => void handlePullSync(quiz),
      });
    }
    if (quiz.sync && onDetachSyncedQuiz) {
      actions.push({
        id: 'stop-syncing',
        label: 'Stop syncing',
        icon: CloudOff,
        onClick: async () => {
          const ok = await showConfirm(
            `Stop syncing "${quiz.title}"? Your local copy will remain, but you won't see future changes from the synced group.`,
            {
              title: 'Stop Syncing',
              variant: 'warning',
              confirmLabel: 'Stop Syncing',
            }
          );
          if (ok) await onDetachSyncedQuiz(quiz);
        },
      });
    }
    if (isDistrictCopy?.(quiz)) {
      // Linked District library copy: an allowlist, so actions added later stay off until reviewed.
      const allowed = new Set([
        'preview',
        'assign-paper',
        'import-paper',
        'sync-now',
      ]);
      const kept = actions.filter((a) => allowed.has(a.id));
      actions.length = 0;
      actions.push(...kept);
      if (onMakeOwnCopy) {
        actions.push({
          id: 'make-own-copy',
          label: 'Make my own copy',
          icon: CopyPlus,
          anchor: tourTypeAttr('quiz-library.make-own-copy', 'quiz'),
          onClick: async () => {
            const ok = await showConfirm(
              `Make your own copy of "${quiz.title}"? You can edit your copy, but it won't get the district's corrections and its results won't be grouped with other teachers'.`,
              {
                title: 'Make my own copy',
                confirmLabel: 'Make a copy',
              }
            );
            if (ok) await onMakeOwnCopy(quiz);
          },
        });
      }
    }
    actions.push(
      buildMoveToFolderAction({
        onOpenPicker: () => setFolderPickerTarget(quiz),
        disabled: !userId,
      })
    );
    actions.push({
      id: 'delete',
      label: 'Delete',
      icon: Trash2,
      destructive: true,
      onClick: () => void onDelete(quiz),
    });
    return actions;
  };

  /**
   * Compute the badge list for a quiz library card. Reflects the synced-
   * group state — "Synced" (info tone) when the quiz participates in a
   * group, upgraded to "Sync available" (warn tone) when canonical
   * `version` exceeds local `lastSyncedVersion`.
   */
  // L4: the Library's one link opens the newest live assignment's page, else the newest one.
  const linkNow = useMinuteClock(pageOn);
  const pageLinkFor = (
    related: readonly QuizAssignment[]
  ): { label: string; open: () => void } | null => {
    const mine = related.filter((a) => a.mode !== 'view-only');
    if (mine.length === 0) return null;
    const newest = (list: readonly QuizAssignment[]) =>
      list.reduce((best, a) => (a.createdAt > best.createdAt ? a : best));
    const live = mine.filter((a) => a.status !== 'inactive');
    const a = newest(live.length > 0 ? live : mine);
    const status = deriveAssignedStatus(
      quizAssignedInput(a, {
        responses: null,
        needsGrading: null,
        bellFor: (access) =>
          todaysBell(access, rosters, linkPermissions, linkNow),
      }),
      linkNow
    );
    const allClosed = status.classes.every((c) => c.status === 'closed');
    return {
      label: libraryLinkText(status, linkNow),
      open: () =>
        void (allClosed
          ? (onArchiveResults ?? noop)(a)
          : (onArchiveMonitor ?? noop)(a)),
    };
  };

  const buildQuizBadges = (quiz: QuizMetadata) => {
    // Assignment-status badges first: "Live now" jumps to the monitor,
    // "Assigned" jumps to the In Progress tab, "Results" opens stats.
    const related = assignmentsByQuizId.get(quiz.id) ?? [];
    const liveAssignment = related.find((a) => a.status === 'active');
    const pausedCount = related.filter((a) => a.status === 'paused').length;
    const archivedCount = related.filter((a) => a.status === 'inactive').length;
    const statusBadges: Array<{
      label: string;
      tone: LibraryBadgeTone;
      dot?: boolean;
      actionLabel?: string;
      onClick?: () => void;
    }> = [];
    if (pageOn) {
      // L4: no status badges; the subtitle's link names the assignment.
    } else if (liveAssignment) {
      statusBadges.push({
        label: 'Live now',
        tone: 'success',
        dot: true,
        actionLabel: 'Open live monitor',
        ...(onArchiveMonitor
          ? { onClick: () => void onArchiveMonitor(liveAssignment) }
          : {}),
      });
    } else if (pausedCount > 0) {
      statusBadges.push({
        label: pausedCount === 1 ? 'Assigned' : `Assigned · ${pausedCount}`,
        tone: 'info',
        actionLabel: assignedOn ? 'View in Assigned' : 'View in In Progress',
        ...(onTabChange ? { onClick: () => onTabChange('active') } : {}),
      });
    }
    const unanswered = quizNeedsKeyCount(quiz);
    if (unanswered > 0) {
      statusBadges.push({
        label:
          unanswered === 1 ? 'Needs answer' : `Needs answers · ${unanswered}`,
        tone: 'warn',
      });
    }
    if (archivedCount > 0 && !isViewOnly && !pageOn) {
      statusBadges.push({
        label: 'Results',
        tone: 'neutral',
        actionLabel: 'View results',
        onClick: () => onResults(quiz),
      });
    }
    const review = claudeReview.badge(quiz, () => onEdit(quiz));
    return [
      ...(review ? [review] : []),
      ...statusBadges,
      ...buildQuizSyncBadges(quiz),
    ];
  };

  const buildQuizSyncBadges = (quiz: QuizMetadata) => {
    if (!quiz.sync) return [];

    // While a pull is in flight, show a disabled "Syncing…" pill with a
    // spinning icon. `disabled: true` makes BadgeChip render as a
    // disabled button — the browser swallows user clicks so the event
    // doesn't bubble to the card body and accidentally open the editor
    // (which a plain <span> would let happen).
    if (syncingQuizIds.has(quiz.id)) {
      return [
        {
          label: 'Syncing…',
          tone: 'info' as const,
          icon: SpinningRefreshIcon,
          disabled: true,
        },
      ];
    }

    if (isDistrictCopy?.(quiz)) {
      return [{ label: 'District library', tone: 'info' as const }];
    }
    const group = syncedGroups?.get(quiz.sync.groupId);
    if (group && group.version > quiz.sync.lastSyncedVersion) {
      // Actionable badge: click pulls the canonical content into the local
      // Drive replica. The kebab menu still surfaces a redundant "Sync
      // available" item so keyboard / power users have a familiar path.
      return [
        {
          label: 'Sync available',
          tone: 'warn' as const,
          dot: true,
          icon: RefreshCw,
          actionLabel: 'Sync now',
          ...(onPullSyncedQuiz
            ? { onClick: () => void handlePullSync(quiz) }
            : {}),
        },
      ];
    }
    return [{ label: 'Synced', tone: 'info' as const }];
  };

  // ─── Build archive-card actions ───────────────────────────────────────────
  // D12: retroactive PLC results link, offered on any owned assignment.
  const pushPlcResultsActions = (
    a: QuizAssignment,
    secondaries: LibraryMenuAction[]
  ): void => {
    if (a.plc) {
      if (!onArchiveStopSharingPlc) return;
      secondaries.push({
        id: 'stop-sharing-plc',
        label: `Stop sharing with ${a.plc.name}`,
        icon: Users2,
        onClick: () => void onArchiveStopSharingPlc(a),
      });
    } else if (onArchiveSharePlcResults && plcs.length > 0) {
      secondaries.push({
        id: 'share-plc-results',
        label: 'Share results with PLC…',
        icon: Users2,
        onClick: () => onArchiveSharePlcResults(a),
        anchor: tourTypeAttr('quiz-library.archive-plc-results', 'quiz'),
      });
    }
  };

  // Confirmation copy avoids promising "answers stay": students mid-attempt see the new questions on their next interaction.
  const confirmSyncAssignment = async (a: QuizAssignment): Promise<void> => {
    if (!onSyncAssignment) return;
    const liveWarning =
      a.status === 'active'
        ? ' Students currently taking the quiz will see the new questions on their next interaction.'
        : '';
    const ok = await showConfirm(
      `Update this assignment to the latest version of "${a.quizTitle}"?${liveWarning} Existing responses are kept and any answers submitted before this update will be tagged in results.`,
      {
        title: 'Sync Assignment',
        variant: 'warning',
        confirmLabel: 'Sync',
      }
    );
    if (ok) await onSyncAssignment(a);
  };

  // Reopen, with the student picker where the quiz can hold passes.
  const reopenAction = (a: QuizAssignment): LibraryMenuAction => {
    const reopenAll = () => void (onArchiveReopen ?? noop)(a);
    return {
      id: 'reopen',
      label: 'Reopen',
      icon: RefreshCw,
      anchor: tourTypeAttr('quiz-library.archive-reopen', 'quiz'),
      onClick: reopenAll,
      ...(onArchiveReopenStudents &&
      (a.periodAccess || (a.rosterIds?.length ?? 0) > 0) &&
      a.sessionMode === 'student'
        ? {
            submenu: [
              {
                id: 'reopen-all',
                label: 'All students',
                icon: Users2,
                anchor: tourTypeAttr('quiz-library.archive-reopen-all', 'quiz'),
                onClick: reopenAll,
              },
              {
                id: 'reopen-students',
                label: 'Select students…',
                icon: UserCheck,
                anchor: tourTypeAttr(
                  'quiz-library.archive-reopen-students',
                  'quiz'
                ),
                onClick: () => onArchiveReopenStudents(a),
              },
            ],
          }
        : {}),
    };
  };

  const buildArchiveActionsRaw = (
    a: QuizAssignment,
    mode: 'active' | 'archive'
  ): {
    primary: {
      label: string;
      icon: React.ComponentType<{ size?: number; className?: string }>;
      onClick: () => void;
      badgeCount?: number;
      badgeAriaLabel?: string;
      anchor?: TourAnchorAttrs;
    } | null;
    secondaries: LibraryMenuAction[];
  } => {
    const isActive = a.status === 'active';
    const urlLive = a.status !== 'inactive';
    // Per-assignment mode is frozen at creation. View-only shares have no
    // monitor / results to surface — collapse the action list accordingly.
    const assignmentIsViewOnly = a.mode === 'view-only';

    const secondaries: LibraryMenuAction[] = [];

    if (assignmentIsViewOnly) {
      // For archived (urlLive === false) view-only shares we keep the
      // "Reactivate" affordance as a kebab item rather than a primary
      // action — the card otherwise has no headline action, which matches
      // the "no Copy on dead link" rule (cf. F2 in the rollout plan).
      const primary = urlLive
        ? {
            label: 'Copy link',
            icon: Link2,
            onClick: () => (onArchiveCopyUrl ?? noop)(a),
          }
        : null;
      if (urlLive) {
        secondaries.push({
          id: 'deactivate',
          label: 'End share',
          icon: PowerOff,
          destructive: true,
          anchor: tourTypeAttr('quiz-library.archive-end', 'quiz'),
          // Confirm before tearing down the URL — accidental dismissal
          // shouldn't kill a tracked link silently. Copy is view-only
          // flavored (no submissions to preserve, no roster to retire).
          onClick: async () => {
            const ok = await showConfirm(
              `End "${a.quizTitle}"? The link will stop working.`,
              {
                title: 'End share',
                variant: 'danger',
                confirmLabel: 'End',
              }
            );
            if (ok) await (onArchiveDeactivate ?? noop)(a);
          },
        });
      }
      // Archived view-only share: surface "Reactivate" as a kebab item
      // (lifts the URL out of the dead state). Cf. F3 in the rollout plan;
      // mirrors VideoActivityManager.buildAssignmentSecondaryActions.
      if (!urlLive && onArchiveReopen) {
        secondaries.push({
          id: 'reactivate',
          label: 'Reactivate',
          icon: RotateCcw,
          anchor: tourTypeAttr('quiz-library.archive-reactivate', 'quiz'),
          onClick: () => void onArchiveReopen(a),
        });
      }
      secondaries.push({
        id: 'delete',
        label: 'Delete',
        icon: Trash2,
        destructive: true,
        anchor: tourTypeAttr('quiz-library.archive-delete', 'quiz'),
        onClick: async () => {
          const ok = await showConfirm(
            'Delete this share permanently? The link will stop working.',
            {
              title: 'Delete Share',
              variant: 'danger',
              confirmLabel: 'Delete',
            }
          );
          if (ok) await (onArchiveDelete ?? noop)(a);
        },
      });
      return {
        primary,
        secondaries: primary
          ? secondaries.filter((m) => m.label !== primary.label)
          : secondaries,
      };
    }

    if (mode === 'active' && a.paper) {
      // With paper sheets switched off the card keeps its badge but offers no import.
      const primary = onImportPaperResponses
        ? {
            label: 'Import responses',
            icon: ScanLine,
            onClick: () => onImportPaperResponses(a),
            anchor: tourTypeAttr('quiz-library.import-responses', 'quiz'),
          }
        : null;
      // One Print paper copies item replaces the reprint where it is on.
      if (onReprintPaperSheets && a.paperBatchId && !onPrintPaperCopies) {
        secondaries.push({
          id: 'reprint-paper',
          label: 'Print response sheets',
          icon: Printer,
          anchor: tourTypeAttr('quiz-library.reprint-sheets', 'quiz'),
          onClick: () => onReprintPaperSheets(a),
        });
      }
      if (onPrintPaperCopies)
        secondaries.push(printCopiesAction(a, onPrintPaperCopies));
      secondaries.push({
        id: 'delete',
        label: 'Delete',
        icon: Trash2,
        destructive: true,
        anchor: tourTypeAttr('quiz-library.archive-delete', 'quiz'),
        onClick: async () => {
          const ok = await showConfirm(
            'Delete this assignment and all responses? This cannot be undone.',
            {
              title: 'Delete Assignment',
              variant: 'danger',
              confirmLabel: 'Delete',
            }
          );
          if (ok) await (onArchiveDelete ?? noop)(a);
        },
      });
      return { primary, secondaries };
    }

    if (mode === 'active') {
      // Surface a rose badge on the Monitor button when the currently-
      // active assignment's session has students whose results view is
      // locked out. Only the active assignment carries a live `responses`
      // subscription (via `useQuizSessionTeacher` in Widget.tsx), so the
      // badge is gated on `a.id === config.activeAssignmentId` — other
      // rows have no count to display. The badge auto-clears when the
      // teacher unlocks the last student because the same Firestore
      // listener that drives the per-row monitor view also drives this
      // count.
      const showMonitorBadge =
        isActive &&
        a.id === config.activeAssignmentId &&
        activeAssignmentLockedCount > 0;
      // Primary: Monitor (active) or Start (paused)
      const primary = isActive
        ? {
            label: 'Monitor',
            icon: Monitor,
            onClick: () => void (onArchiveMonitor ?? noop)(a),
            ...(showMonitorBadge
              ? {
                  badgeCount: activeAssignmentLockedCount,
                  badgeAriaLabel: `${activeAssignmentLockedCount} student${
                    activeAssignmentLockedCount === 1 ? '' : 's'
                  } locked`,
                }
              : {}),
          }
        : {
            label: 'Start',
            icon: Rocket,
            onClick: () => void (onArchiveStart ?? noop)(a),
          };

      if (isActive) {
        secondaries.push({
          id: 'monitor',
          label: 'Monitor',
          icon: Monitor,
          onClick: () => void (onArchiveMonitor ?? noop)(a),
          anchor: tourTypeAttr('quiz-library.archive-monitor', 'quiz'),
        });
      }
      if (onArchiveStudentView && a.status !== 'inactive') {
        secondaries.push({
          id: 'student-view',
          label: 'Student view',
          icon: Eye,
          anchor: tourTypeAttr('quiz-library.archive-student-view', 'quiz'),
          onClick: () => void onArchiveStudentView(a),
        });
      }
      secondaries.push({
        id: 'results',
        label: 'Results',
        icon: BarChart3,
        anchor: tourTypeAttr('quiz-library.archive-results', 'quiz'),
        onClick: () => void (onArchiveResults ?? noop)(a),
      });
      if (a.writtenOnPaper && a.paperBatchId && onImportPaperResponses) {
        secondaries.push({
          id: 'import-written',
          label: 'Import written answers',
          icon: ScanLine,
          anchor: tourTypeAttr('quiz-library.import-written-answers', 'quiz'),
          onClick: () => onImportPaperResponses(a),
        });
      }
      if (a.paperCopyBatchIds?.length || a.paperCopyGroups?.length) {
        if (onImportPaperResponses && a.paperCopyBatchIds?.length)
          secondaries.push(importCopiesAction(a, onImportPaperResponses));
        if (onReprintPaperSheets && !onPrintPaperCopies)
          secondaries.push(reprintCopiesAction(a, onReprintPaperSheets));
      } else if (a.hasPaperResponses && !a.paper && onImportPaperResponses) {
        secondaries.push({
          id: 'import-paper',
          label: 'Import responses',
          icon: ScanLine,
          anchor: tourTypeAttr('quiz-library.import-responses', 'quiz'),
          onClick: () => onImportPaperResponses(a),
        });
      }
      if (a.writtenOnPaper && a.paperBatchId && onReprintPaperSheets) {
        secondaries.push({
          id: 'reprint-written',
          label: 'Print written response sheets',
          icon: Printer,
          anchor: tourTypeAttr('quiz-library.reprint-written-sheets', 'quiz'),
          onClick: () => onReprintPaperSheets(a),
        });
      }
      if (onPrintPaperCopies)
        secondaries.push(printCopiesAction(a, onPrintPaperCopies));
      // D32: Review rows have no settings dialog.
      if (onArchiveEditSettings) {
        secondaries.push({
          id: 'settings',
          label: 'Settings',
          icon: SettingsIcon,
          onClick: () => onArchiveEditSettings(a),
          anchor: tourTypeAttr('quiz-library.archive-settings', 'quiz'),
        });
      }
      secondaries.push({
        id: 'share',
        label: 'Share',
        icon: Share2,
        anchor: tourTypeAttr('quiz-library.archive-share', 'quiz'),
        onClick: () => void (onArchiveShare ?? noop)(a),
      });
      // "Assign to Google Classroom" — only when the host provides the handler
      // (i.e. CLASSROOM_ASSIGN_ENABLED is on). Creates the Classroom courseWork +
      // add-on attachment from SpartBoard (the partner-first flow).
      if (onArchiveAssignToClassroom) {
        secondaries.push({
          id: 'assign-to-classroom',
          label: 'Assign to Google Classroom',
          icon: GraduationCap,
          onClick: () => onArchiveAssignToClassroom(a),
        });
      }
      // Sync now: only when this assignment is part of a synced group
      // AND the canonical doc has a newer version than the session
      // currently reflects. Includes a confirm because the rebuild
      // overwrites `session.publicQuestions` mid-stream.
      if (a.sync && onSyncAssignment) {
        const group = syncedGroups?.get(a.sync.groupId);
        const assignmentStale = !!group && group.version > a.sync.syncedVersion;
        if (assignmentStale) {
          secondaries.push({
            id: 'sync-assignment',
            label: 'Sync now',
            icon: Cloud,
            onClick: () => confirmSyncAssignment(a),
          });
        }
      }
      if (isActive) {
        secondaries.push({
          id: 'pause',
          label: 'Pause',
          icon: Pause,
          anchor: tourTypeAttr('quiz-library.archive-pause', 'quiz'),
          onClick: () => void (onArchivePauseResume ?? noop)(a),
        });
      }
      secondaries.push({
        id: 'deactivate',
        label: 'End',
        icon: PowerOff,
        destructive: true,
        anchor: tourTypeAttr('quiz-library.archive-end', 'quiz'),
        onClick: async () => {
          const ok = await showConfirm(
            'End this assignment? The join URL will stop working. Responses are preserved.',
            {
              title: 'End Assignment',
              variant: 'warning',
              confirmLabel: 'End',
            }
          );
          if (ok) await (onArchiveDeactivate ?? noop)(a);
        },
      });
      secondaries.push({
        id: 'delete',
        label: 'Delete',
        icon: Trash2,
        destructive: true,
        anchor: tourTypeAttr('quiz-library.archive-delete', 'quiz'),
        onClick: async () => {
          const ok = await showConfirm(
            'Delete this assignment and all responses? This cannot be undone.',
            {
              title: 'Delete Assignment',
              variant: 'danger',
              confirmLabel: 'Delete',
            }
          );
          if (ok) await (onArchiveDelete ?? noop)(a);
        },
      });
      pushPlcResultsActions(a, secondaries);
      // Filter any item matching the primary label to avoid duplication.
      return {
        primary,
        secondaries: secondaries.filter((m) => m.label !== primary.label),
      };
    }

    // Archive mode — primary is Results
    const primary = {
      label: 'Results',
      icon: BarChart3,
      onClick: () => void (onArchiveResults ?? noop)(a),
    };
    // Written answers on paper can still be scanned after the assignment ends.
    if (a.writtenOnPaper && a.paperBatchId && onImportPaperResponses) {
      secondaries.push({
        id: 'import-written',
        label: 'Import written answers',
        icon: ScanLine,
        anchor: tourTypeAttr('quiz-library.import-written-answers', 'quiz'),
        onClick: () => onImportPaperResponses(a),
      });
    }
    // With Print paper copies on, a paper assignment's copies import with its own stack.
    if (
      !(a.paper && onPrintPaperCopies) &&
      (a.paperCopyBatchIds?.length || a.paperCopyGroups?.length)
    ) {
      if (onImportPaperResponses && a.paperCopyBatchIds?.length)
        secondaries.push(importCopiesAction(a, onImportPaperResponses));
      if (onReprintPaperSheets && !onPrintPaperCopies)
        secondaries.push(reprintCopiesAction(a, onReprintPaperSheets));
    }
    // More scans from the same stack (another class, make-ups) still import here.
    else if ((a.paper || a.hasPaperResponses) && onImportPaperResponses) {
      secondaries.push({
        id: 'import-paper',
        label: 'Import responses',
        icon: ScanLine,
        anchor: tourTypeAttr('quiz-library.import-responses', 'quiz'),
        onClick: () => onImportPaperResponses(a),
      });
    }
    if (a.paper) {
      // One Print paper copies item replaces the reprint where it is on.
      if (onReprintPaperSheets && a.paperBatchId && !onPrintPaperCopies) {
        secondaries.push({
          id: 'reprint-paper',
          label: 'Print response sheets',
          icon: Printer,
          anchor: tourTypeAttr('quiz-library.reprint-sheets', 'quiz'),
          onClick: () => onReprintPaperSheets(a),
        });
      }
    }
    if (onPrintPaperCopies)
      secondaries.push(printCopiesAction(a, onPrintPaperCopies));
    secondaries.push({
      id: 'monitor',
      label: 'Monitor',
      icon: Monitor,
      onClick: () => void (onArchiveMonitor ?? noop)(a),
      anchor: tourTypeAttr('quiz-library.archive-monitor', 'quiz'),
    });
    if (onArchiveEditSettings) {
      secondaries.push({
        id: 'settings',
        label: 'Settings',
        icon: SettingsIcon,
        onClick: () => onArchiveEditSettings(a),
        anchor: tourTypeAttr('quiz-library.archive-settings', 'quiz'),
      });
    }
    secondaries.push({
      id: 'share',
      label: 'Share',
      icon: Share2,
      anchor: tourTypeAttr('quiz-library.archive-share', 'quiz'),
      onClick: () => void (onArchiveShare ?? noop)(a),
    });
    if (onArchivePublishScores) {
      // Surface the same affordance regardless of current visibility — the
      // modal handles both first-publish and unpublish/re-publish flows.
      secondaries.push({
        id: 'publish-scores',
        anchor: tourTypeAttr('quiz-library.archive-publish-scores', 'quiz'),
        label:
          a.scoreVisibility && a.scoreVisibility !== 'none'
            ? 'Update published scores'
            : 'Publish scores',
        icon: Send,
        onClick: () => void onArchivePublishScores(a),
      });
    }
    if (
      onArchiveUnpublishScores &&
      a.scoreVisibility &&
      a.scoreVisibility !== 'none'
    ) {
      secondaries.push({
        id: 'unpublish-scores',
        label: 'Unpublish scores',
        icon: EyeOff,
        anchor: tourTypeAttr('quiz-library.archive-unpublish-scores', 'quiz'),
        onClick: async () => {
          const ok = await showConfirm(
            'Students will no longer be able to see their scores or responses. You can republish anytime.',
            {
              title: 'Unpublish scores',
              variant: 'danger',
              confirmLabel: 'Unpublish',
            }
          );
          if (ok) await onArchiveUnpublishScores(a);
        },
      });
    }
    secondaries.push(reopenAction(a));
    secondaries.push({
      id: 'delete',
      label: 'Delete',
      icon: Trash2,
      destructive: true,
      anchor: tourTypeAttr('quiz-library.archive-delete', 'quiz'),
      onClick: async () => {
        const ok = await showConfirm(
          'Delete this assignment and all responses? This cannot be undone.',
          {
            title: 'Delete Assignment',
            variant: 'danger',
            confirmLabel: 'Delete',
          }
        );
        if (ok) await (onArchiveDelete ?? noop)(a);
      },
    });
    pushPlcResultsActions(a, secondaries);
    return {
      primary,
      secondaries: secondaries.filter((m) => m.label !== primary.label),
    };
  };

  const buildArchiveActions = (
    a: QuizAssignment,
    mode: 'active' | 'archive'
  ): ReturnType<typeof buildArchiveActionsRaw> => {
    const built = buildArchiveActionsRaw(a, mode);
    return {
      ...built,
      secondaries: groupArchiveSecondaries(built.secondaries),
    };
  };

  // ─── PLC pooling (title-aware) ────────────────────────────────────────────
  // Explicit choice wins; otherwise the sole PLC. Shared with the slot below.
  const assignExplicitPlc = plcs.find((p) => p.id === assignOptions.plcId);
  const assignEffectivePlcId =
    assignExplicitPlc?.id ?? (plcs.length === 1 ? plcs[0].id : '');
  // Library listener only lives while the dialog is open with a PLC chosen.
  const { quizzes: assignPlcLibrary } = usePlcQuizzes(
    assignTarget && assignOptions.plcMode && assignEffectivePlcId
      ? assignEffectivePlcId
      : null
  );
  const assignQuizContext = {
    questions: toOverrideEditorQuestions(assignQuizData),
    ...(supportStaffOn && assignTarget && user?.uid && user.email
      ? {
          studentVersions: {
            teacherUid: user.uid,
            quizId: assignTarget.id,
            myEmail: user.email.toLowerCase(),
          },
        }
      : {}),
    rubrics: assignRubrics,
    // Bank draws and a teacher's own printed test (fixed numbering) can't take a subset.
    fewerQuestions:
      !assignQuizData?.bankSlots?.length &&
      !assignQuizData?.questions.some((q) => q.paperOwnTest),
    ...(translationAllowed
      ? {
          translation: {
            index: assignTarget?.translations,
            hasBankSlots: (assignQuizData?.bankSlots?.length ?? 0) > 0,
            sourceLanguage: assignTarget?.language,
            generating: Object.values(assignTranslations.loading).some(Boolean),
            cap: assignTranslations.cap,
            error: assignTranslations.error,
            onGenerate: (locales: string[]) => {
              for (const locale of locales)
                void assignTranslations.generate(locale);
            },
          },
        }
      : {}),
  };

  const resetAssign = (): void => {
    setAssignTarget(null);
    setAssignError(null);
    setAssignBehavior(null);
    setAssignTargeting(EMPTY_ASSIGN_TARGETING_VALUE);
    setAssignQuizData(null);
    setAssignStudentsByClass({});
    setAssignWritten(DEFAULT_WRITTEN_ANSWERS);
    assignAudience.setAudience('students');
  };

  // Stepper confirm: always Assessment Mode; Manual starts every class paused (D6).
  const writtenStepCount =
    writtenOnPaperAvailable && !assignToStaff && assignQuizData
      ? paperWrittenQuestionIds(assignQuizData).length
      : 0;
  const writtenStepRows = useMemo(
    () =>
      writtenStepCount > 0 && assignQuizData
        ? paperWrittenBoxRows(
            withPaperBoxStyles(
              withPaperBoxSizes(assignQuizData, assignWritten.boxSizes),
              assignWritten.boxStyles
            )
          )
        : [],
    [writtenStepCount, assignQuizData, assignWritten]
  );
  const writtenStepImages = useMemo(
    () => paperBoxImageChoices(assignQuizData?.stimuli ?? []),
    [assignQuizData]
  );
  const handleStepperAssign = (extra?: {
    printedGroups: PrintedGroupPick[];
    overridesByKey?: AssignTargetingValue['overridesByKey'];
  }): void | Promise<void> => {
    if (!assignTarget) return;
    if (plcs.length > 0 && sharingNeedsPlc(assignOptions, plcs)) return;
    const behavior: QuizBehaviorSettings = {
      ...(assignBehavior ?? getQuizAssignPrefill(lastAssignSettings)),
      sessionMode: 'student',
    };
    const validRosters = assignToStaff
      ? []
      : rosters.filter(
          (r) => !r.loadError && assignOptions.picker.rosterIds.includes(r.id)
        );
    const validRosterIds = validRosters.map((r) => r.id);
    const effectivePeriodNames = resolveEffectivePeriodNames(
      { rosterIds: validRosterIds },
      rosters
    );
    const plcOptions: PlcOptions = {
      plcMode: assignOptions.plcMode,
      teacherName: assignOptions.teacherName || undefined,
      periodName: effectivePeriodNames[0] || undefined,
      periodNames:
        effectivePeriodNames.length > 0 ? effectivePeriodNames : undefined,
      plcId: assignEffectivePlcId || undefined,
      ...(assignOptions.plcMode ? { plcLibrary: assignPlcLibrary } : {}),
    };
    const bellWindow = periodAccess?.bellWindow;
    const timedStudents =
      !assignToStaff && canAccessFeature('student-times-assign')
        ? studentsToTime(
            {
              classIds: validRosterIds,
              studentsByClass: assignStudentsByClass,
            },
            validRosters
          )
        : undefined;
    const applied = applyWhen(
      {
        ...(assignToStaff
          ? EMPTY_ASSIGN_TARGETING_VALUE
          : extra?.overridesByKey
            ? { ...assignTargeting, overridesByKey: extra.overridesByKey }
            : assignTargeting),
        availability: assignToStaff
          ? { ...assignWhen.availability, manualDue: undefined }
          : assignWhen.availability,
      },
      {
        mode: assignWhen.mode,
        manualAvailable: true,
        rosters: validRosters,
        bellWindow,
        students: timedStudents,
      }
    );
    const perClassDue = applied.dueAtByRosterId;
    const studentsByClass = Object.fromEntries(
      Object.entries(assignStudentsByClass).filter(([id]) =>
        validRosterIds.includes(id)
      )
    );
    setAssignError(null);
    const saved = onAssign(
      assignTarget,
      behavior,
      plcOptions,
      validRosterIds,
      perClassDue
        ? earliestDueAt(perClassDue)
        : (applied.targeting.dueAt ?? null),
      applied.targeting,
      assignQuizData,
      perClassDue,
      {
        classes: { classIds: validRosterIds, studentsByClass },
        manualStart: assignWhen.mode === 'manual',
        ...(assignToStaff ? { audience: 'staff' as const } : {}),
        ...(writtenStepCount > 0 && assignWritten.where === 'paper'
          ? {
              writtenOnPaper: {
                spares: assignWritten.spares,
                boxSizes: assignWritten.boxSizes,
                boxStyles: assignWritten.boxStyles,
              },
            }
          : {}),
        ...(!assignToStaff && extra?.printedGroups.length
          ? { printedGroups: extra.printedGroups }
          : {}),
      }
    );
    // The stepper keeps its spinner until the save settles and stays open on failure.
    return Promise.resolve(saved).then(
      () => {
        if (!assignToStaff) assignWhenState.remember(assignWhen);
        resetAssign();
      },
      (err: unknown) => {
        setAssignError(
          err instanceof Error ? err.message : 'Failed to create assignment'
        );
      }
    );
  };

  // ─── Drop-to-folder handler ───────────────────────────────────────────────
  const { moveItem } = folderState;
  const handleDropOnFolder = useCallback(
    async (itemId: string, folderId: string | null): Promise<void> => {
      if (!userId) return;
      if (bankById.has(itemId)) {
        try {
          await onMoveBankToLibraryFolder?.(itemId, folderId);
        } catch {
          onError?.('That question bank could not be moved.');
        }
        return;
      }
      try {
        await moveItem(itemId, folderId);
      } catch {
        onError?.('That quiz could not be moved.');
      }
    },
    [userId, moveItem, onError, bankById, onMoveBankToLibraryFolder]
  );

  // ─── Card-to-card reorder drop handler ───────────────────────────────────
  const handleReorderDrop = useCallback(
    async (nextOrderedIds: string[]): Promise<void> => {
      if (!onReorderQuizzes) return;
      if (!libraryView.prepareReorder()) return;
      await reorder.handleReorder(nextOrderedIds);
    },
    [libraryView, onReorderQuizzes, reorder]
  );

  // ─── Bulk handlers (Step 8) ───────────────────────────────────────────────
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
            `${failed} quiz${failed === 1 ? '' : 'zes'} failed to move.`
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
    const targets = quizzes.filter((q) => selection.selectedIds.has(q.id));
    if (targets.length === 0) return;
    setBulkBusy(true);
    try {
      // A cancelled confirm keeps the selection so the teacher can retry.
      const didAttempt = (await onBulkDelete?.(targets)) ?? false;
      if (didAttempt) {
        selection.clear();
        setSelectionMode(false);
      }
    } finally {
      setBulkBusy(false);
    }
  }, [selection, quizzes, onBulkDelete]);

  // Selected metas in selection order (Set preserves insertion order) —
  // merge assembles the new quiz's questions in this order.
  const getSelectedMetas = useCallback(
    (): QuizMetadata[] =>
      Array.from(selection.selectedIds)
        .map((id) => quizzes.find((q) => q.id === id))
        .filter((q): q is QuizMetadata => Boolean(q)),
    [selection, quizzes]
  );

  const handleBulkMerge = useCallback(async (): Promise<void> => {
    if (!onMergeQuizzes) return;
    const metas = getSelectedMetas();
    if (metas.length < 2 || metas.some((q) => isDistrictCopy?.(q))) return;
    setBulkBusy(true);
    try {
      const merged = await onMergeQuizzes(metas);
      if (merged) {
        selection.clear();
        setSelectionMode(false);
      }
    } finally {
      setBulkBusy(false);
    }
  }, [onMergeQuizzes, getSelectedMetas, selection, isDistrictCopy]);

  const handleBulkSharePlc = useCallback((): void => {
    if (!onBulkShareWithPlc) return;
    const metas = getSelectedMetas();
    if (metas.length === 0 || metas.some((q) => isDistrictCopy?.(q))) return;
    onBulkShareWithPlc(metas);
  }, [onBulkShareWithPlc, getSelectedMetas, isDistrictCopy]);

  const selectionHasDistrictCopy =
    !!isDistrictCopy && getSelectedMetas().some((q) => isDistrictCopy(q));
  const extraBulkActions: BulkAction[] = [
    ...(onMergeQuizzes
      ? [
          {
            id: 'merge',
            label: 'Merge',
            icon: Combine,
            onClick: () => void handleBulkMerge(),
            disabled: selection.count < 2 || selectionHasDistrictCopy,

            anchor: tourTypeAttr('quiz-library.bulk-merge', 'quiz'),
          },
        ]
      : []),
    ...(onBulkShareWithPlc
      ? [
          {
            id: 'share-plc',
            label: 'Share with PLC',
            icon: Users2,
            onClick: handleBulkSharePlc,
            disabled: selectionHasDistrictCopy,

            anchor: tourTypeAttr('quiz-library.bulk-share-plc', 'quiz'),
          },
        ]
      : []),
  ];

  // Richer row subtitle: question count · updated · last assigned.
  const renderQuizSubtitle = (quiz: QuizMetadata): React.ReactNode => {
    const related = assignmentsByQuizId.get(quiz.id) ?? [];
    const lastAssignedAt = related.reduce(
      (max, a) => Math.max(max, a.createdAt ?? 0),
      0
    );
    const linked = pageOn ? pageLinkFor(related) : null;
    return (
      <LibraryRowSubtitle
        assignedLink={
          linked
            ? {
                label: linked.label,
                onClick: linked.open,
                anchor: tourFieldAttr(
                  'library-shell.assigned-library-link',
                  variant,
                  quiz.id
                ),
              }
            : undefined
        }
        countLabel={`${quiz.questionCount} Qs`}
        status={`Updated ${new Date(quiz.updatedAt || quiz.createdAt).toLocaleDateString()}`}
        lastAssignedAt={lastAssignedAt}
        lastAssignedLabel={isViewOnly ? 'Last shared' : 'Last assigned'}
      />
    );
  };

  // ─── Folder sidebar (Library tab only) ────────────────────────────────────
  // With banks in the library, the Question banks list keeps this sidebar; picking a place leaves it.
  const quizFolderView = libraryView.folderView;
  const sidebarFolderView =
    banksOpen && quizFolderView
      ? {
          ...quizFolderView,
          navigate: (location: LibraryLocation) => {
            onTabChange?.('library');
            quizFolderView.navigate(location);
          },
        }
      : quizFolderView;
  const folderSidebarSlot =
    (managerTab === 'library' || banksOpen) && userId ? (
      <FolderSidebar
        widget="quiz"
        folders={libraryFolders}
        loading={folderState.loading}
        error={folderState.error}
        selectedFolderId={libraryView.selectedFolderId}
        onSelectFolder={(folderId) => {
          if (banksOpen) onTabChange?.('library');
          libraryView.onSelectFolder(folderId);
        }}
        itemCounts={folderItemCounts}
        folderView={sidebarFolderView}
        onCreateFolder={folderState.createFolder}
        onRenameFolder={folderState.renameFolder}
        onMoveFolder={folderState.moveFolder}
        onDeleteFolder={folderState.deleteFolder}
        {...folderView}
        enableDrop
        extraNav={
          banksInLibrary
            ? [
                {
                  id: 'banks',
                  icon: Library,
                  label: 'Question banks',
                  count: libraryBanks.length,
                  selected: banksOpen,
                  onClick: () => onTabChange?.('banks'),
                  anchor: tourTypeAttr('quiz-library.banks-link', 'quiz'),
                },
              ]
            : undefined
        }
        anchors={{
          newFolder: tourTypeAttr('quiz-library.folder-new', 'quiz'),
          root: tourTypeAttr('quiz-library.folder-root', 'quiz'),
          newFolderInput: tourTypeAttr('quiz-library.folder-name', 'quiz'),
        }}
      />
    ) : undefined;

  // ─── Banks filed beside quizzes ───────────────────────────────────────────
  const visibleBanks = ((): QuestionBankMetadata[] => {
    if (!banksInLibrary || managerTab !== 'library') return [];
    if (quizFolderView) {
      return visibleTeammateBanks(
        libraryBanks.map((bank) => ({ key: bank.id, title: bank.title, bank })),
        quizFolderView,
        libraryView.state.search,
        bankFolderIdOf
      ).map((row) => row.bank);
    }
    const query = libraryView.state.search.trim().toLowerCase();
    const folderId = libraryView.selectedFolderId;
    return libraryBanks.filter(
      (bank) =>
        bank.title.toLowerCase().includes(query) &&
        (folderId === null || bankFolderOf(bank) === folderId)
    );
  })();
  const renderBankRow = (
    bank: QuestionBankMetadata,
    overlay = false
  ): React.ReactElement => (
    <LibraryItemCard<QuestionBankMetadata>
      key={bank.id}
      id={bank.id}
      title={bank.title}
      thumbnail={<LibraryKindIcon kind="bank" />}
      subtitle={
        <span>
          Question bank · {bank.questionCount} question
          {bank.questionCount === 1 ? '' : 's'}
        </span>
      }
      primaryAction={{
        label: 'Edit',
        icon: Edit2,
        onClick: () => onEditBank?.(bank),
      }}
      secondaryActions={buildBankActions(bank, () => setBankPickerTarget(bank))}
      onDoubleClick={() => onEditBank?.(bank)}
      viewMode="list"
      sortable={!overlay && Boolean(userId) && !selectionMode}
      isDragOverlay={overlay}
      meta={bank}
    />
  );
  const visibleDistrictBanks =
    managerTab === 'library' && quizFolderView && districtBanks.length > 0
      ? visibleTeammateBanks(
          districtBanks,
          quizFolderView,
          libraryView.state.search,
          (key) => {
            const source = districtByKey.get(key);
            return source ? districtFolderOf(source) : null;
          }
        )
      : [];
  const renderDistrictBankRow = (source: BankSource): React.ReactElement => {
    const inDistrict =
      !libraryView.state.search.trim() &&
      isDistrictSourceFolder(libraryView.selectedFolderId);
    return (
      <LibraryItemCard<BankSource>
        key={source.key}
        id={source.key}
        title={inDistrict ? shortTitle(source.title) : source.title}
        thumbnail={<LibraryKindIcon kind="bank" />}
        subtitle={
          <span>
            Question bank · {source.questionCount} question
            {source.questionCount === 1 ? '' : 's'} · Read-only
            {source.unavailable ? ' · No longer shared with you' : ''}
          </span>
        }
        badges={inDistrict ? [] : [{ label: 'District library', tone: 'info' }]}
        primaryAction={
          onPreviewBank && !source.unavailable
            ? {
                label: 'Preview',
                icon: Eye,
                onClick: () => onPreviewBank(source),
                anchor: tourFieldAttr(
                  'quiz-banks.district-preview',
                  'quiz',
                  source.key
                ),
              }
            : undefined
        }
        onDoubleClick={
          onPreviewBank && !source.unavailable
            ? () => onPreviewBank(source)
            : undefined
        }
        secondaryActions={[
          ...(onMoveDistrictBank
            ? [
                {
                  id: 'move-district-bank',
                  label: 'Move to folder',
                  icon: FolderInput,
                  onClick: () => setDistrictMoveTarget(source),
                },
              ]
            : []),
          ...(onRemoveDistrictBank
            ? [
                {
                  id: 'remove-district-bank',
                  label: 'Remove from my banks',
                  icon: FolderMinus,
                  onClick: () =>
                    void Promise.resolve(onRemoveDistrictBank(source)).catch(
                      () => onError?.('Could not remove that bank. Try again.')
                    ),
                },
              ]
            : []),
        ]}
        viewMode="list"
        sortable={false}
        meta={source}
      />
    );
  };
  const bankRows = [
    ...visibleBanks.map((bank) => renderBankRow(bank)),
    ...visibleDistrictBanks.map(renderDistrictBankRow),
  ];

  // ─── Shell header actions ─────────────────────────────────────────────────
  // New Quiz always opens a menu so every create path starts in one place.
  // Item ids keep the old positional tour keys so saved live tours still find them.
  const primaryAction =
    managerTab === 'library' || (banksInLibrary && managerTab === 'banks')
      ? {
          label: banksInLibrary ? 'New' : 'New Quiz',
          icon: Plus,
          onClick: onNew,
          menuItems: [
            {
              id: 'item-1',
              label: banksInLibrary ? 'Create quiz' : 'Create',
              icon: PencilLine,
              onClick: onNew,
            },
            ...(banksInLibrary && onNewBank
              ? [
                  {
                    id: 'create-bank',
                    label: 'Create bank',
                    icon: Library,
                    onClick: onNewBank,
                  },
                ]
              : []),
            {
              id: 'item-2',
              label: banksInLibrary ? 'Import test' : 'Import',
              icon: FileUp,
              onClick: onImport,
            },
            ...(banksInLibrary && onImportBank
              ? [
                  {
                    id: 'import-bank',
                    label: 'Import bank',
                    icon: FileUp,
                    onClick: onImportBank,
                  },
                ]
              : []),
          ],
        }
      : undefined;

  // ─── Toolbar for library tab ──────────────────────────────────────────────
  const toolbar =
    managerTab === 'library' ? (
      <LibraryToolbar
        {...libraryView.toolbarProps}
        searchPlaceholder="Search quizzes…"
        sortOptions={SORT_OPTIONS}
        widgetType="quiz"
        rightSlot={
          userId ? (
            <>
              {schoologyInboxCount > 0 && onOpenSchoologyInbox && (
                <button
                  type="button"
                  onClick={onOpenSchoologyInbox}
                  {...tourAttr('quiz.schoology-inbox', widgetId, 'quiz')}
                  className="inline-flex items-center rounded-lg bg-brand-blue-primary font-bold uppercase tracking-wider text-white transition-colors hover:bg-brand-blue-dark"
                  style={{
                    gap: 'min(6px, 1.5cqmin)',
                    padding: 'min(6px, 1.5cqmin) min(10px, 2.5cqmin)',
                    fontSize:
                      'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
                  }}
                  title="Review what you sent from Schoology"
                >
                  <Inbox
                    style={{
                      width: 'min(14px, 3.5cqmin)',
                      height: 'min(14px, 3.5cqmin)',
                    }}
                    aria-hidden="true"
                  />
                  {schoologyInboxCount} from Schoology
                </button>
              )}
              {districtLibraryCount > 0 && onOpenDistrictLibrary && (
                <button
                  type="button"
                  onClick={onOpenDistrictLibrary}
                  {...tourAttr('quiz.district-library', widgetId, 'quiz')}
                  className="inline-flex items-center rounded-lg bg-white/70 font-bold uppercase tracking-wider text-slate-600 transition-colors hover:bg-white hover:text-slate-800"
                  style={{
                    gap: 'min(6px, 1.5cqmin)',
                    padding: 'min(6px, 1.5cqmin) min(10px, 2.5cqmin)',
                    fontSize:
                      'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
                  }}
                  title="Quizzes and banks from your district"
                >
                  <Library
                    style={{
                      width: 'min(14px, 3.5cqmin)',
                      height: 'min(14px, 3.5cqmin)',
                    }}
                    aria-hidden="true"
                  />
                  District · {districtLibraryCount}
                </button>
              )}
              <button
                type="button"
                onClick={() => setTargetsModalOpen(true)}
                {...tourAttr('quiz.personal-targets', widgetId, 'quiz')}
                className="inline-flex items-center rounded-lg bg-white/70 font-bold uppercase tracking-wider text-slate-600 transition-colors hover:bg-white hover:text-slate-800"
                style={{
                  gap: 'min(6px, 1.5cqmin)',
                  padding: 'min(6px, 1.5cqmin) min(10px, 2.5cqmin)',
                  fontSize:
                    'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
                }}
                title={t('learningTargets.personal.title', {
                  defaultValue: 'My learning targets',
                })}
              >
                <Target
                  style={{
                    width: 'min(14px, 3.5cqmin)',
                    height: 'min(14px, 3.5cqmin)',
                  }}
                  aria-hidden="true"
                />
                {t('learningTargets.personal.button', {
                  defaultValue: 'Targets',
                })}
              </button>
              <LibrarySelectToggle
                selectionMode={selectionMode}
                onChange={(next) => {
                  if (!next) selection.clear();
                  setSelectionMode(next);
                }}
                anchor={tourAttr('quiz.select-mode', widgetId, 'quiz')}
              />
            </>
          ) : undefined
        }
      />
    ) : undefined;

  // ─── Shared tab chrome ────────────────────────────────────────────────────
  const tabCounts = {
    library: quizzes.length,
    ...(banks && !banksInLibrary ? { banks: banks.length } : {}),
    // The Assigned tab's Active section depends on grading, so it shows no count.
    active: assignedOn ? undefined : activeAssignments.length,
    archive: assignedOn ? undefined : inactiveAssignments.length,
  };
  const tabLabels =
    isViewOnly || banksInLibrary
      ? {
          ...(isViewOnly ? { active: 'Shared' } : {}),
          ...(banksInLibrary ? { archive: 'Completed' } : {}),
        }
      : undefined;

  if (managerTab === 'banks' && banks && onNewBank && onEditBank) {
    return (
      <QuizBanksTab
        userId={userId}
        banks={banks}
        loading={banksLoading}
        sharedBankSources={sharedBankSources ?? []}
        districtBankSources={districtBankSources}
        onRemoveDistrictBank={onRemoveDistrictBank}
        onOpenDistrictFolder={
          districtBanks.length > 0
            ? () => {
                onTabChange?.('library');
                libraryView.onSelectFolder(DISTRICT_SOURCE_FOLDER);
              }
            : undefined
        }
        plcs={plcs}
        shell={{
          widgetLabel: 'Quiz',
          widgetType: 'quiz',
          tab: banksInLibrary ? 'library' : managerTab,
          onTabChange: (t) => onTabChange?.(t),
          counts: tabCounts,
          tabLabels,
          clearsConnectionTab,
          assignedLayout: assignedOn,
          pageTitle,
        }}
        headerAction={banksInLibrary ? primaryAction : undefined}
        libraryFolders={
          banksInLibrary
            ? {
                state: folderState,
                folderOf: bankFolderOf,
                move: async (bankId, folderId) => {
                  await onMoveBankToLibraryFolder?.(bankId, folderId);
                },
                sidebar: folderSidebarSlot,
              }
            : undefined
        }
        onNewBank={onNewBank}
        onImportBank={onImportBank}
        onEditBank={onEditBank}
        onDuplicateBank={onDuplicateBank ?? noop}
        onDeleteBank={onDeleteBank ?? noop}
        onBulkDeleteBanks={onBulkDeleteBanks}
        folderDeleteActions={bankFolderDeleteActions}
        onReorderBanks={onReorderBanks}
        onShareBankWithPlc={onShareBankWithPlc}
        onUnshareBankFromPlc={onUnshareBankFromPlc}
        onPreviewBank={onPreviewBank}
        onError={onError}
      />
    );
  }

  // Loading renders inside the same shell tree so an open New menu survives the load.
  const libraryLoading = loading && managerTab === 'library';

  // ─── Ordered ids for LibraryDndContext (for overlay + reorder routing) ───
  const orderedIds = reorder.orderedItems.map(QUIZ_GET_ID);
  const renderDragOverlay = (activeId: string): React.ReactNode => {
    const draggedBank = bankById.get(activeId);
    if (draggedBank) return renderBankRow(draggedBank, true);
    const quiz = reorder.orderedItems.find((q) => q.id === activeId);
    if (!quiz) return null;
    return (
      <LibraryItemCard<QuizMetadata>
        id={quiz.id}
        title={quiz.title}
        thumbnail={banksInLibrary ? <LibraryKindIcon kind="quiz" /> : undefined}
        subtitle={renderQuizSubtitle(quiz)}
        primaryAction={{
          label: primaryActionLabel,
          icon: Play,
          onClick: () => openShareOrAssign(quiz),
          ...(isViewOnly || quizNeedsKeyCount(quiz) === 0
            ? {}
            : {
                disabled: true,
                disabledReason: needsKeyAssignReason(quizNeedsKeyCount(quiz)),
              }),
        }}
        secondaryActions={buildQuizSecondaryActions(quiz)}
        viewMode="list"
        sortable={false}
        isDragOverlay
        meta={quiz}
      />
    );
  };

  // ─── Render ───────────────────────────────────────────────────────────────
  const shell = (
    <LibraryShell
      widgetLabel={shellLabel}
      widgetType={variant}
      clearsConnectionTab={clearsConnectionTab}
      tab={managerTab}
      onTabChange={(t) => onTabChange?.(t)}
      counts={tabCounts}
      tabLabels={tabLabels}
      assignedLayout={assignedOn}
      pageTitle={pageTitle}
      primaryAction={primaryAction}
      toolbarSlot={toolbar}
      filterSidebarSlot={folderSidebarSlot}
      folderView={libraryLoading ? undefined : libraryView.folderView}
      folderViewMode={libraryView.state.viewMode}
    >
      {libraryLoading && (
        <div
          className="flex flex-col items-center justify-center h-full text-brand-blue-primary"
          style={{ gap: 'min(12px, 3cqmin)', padding: 'min(40px, 10cqmin) 0' }}
        >
          <Loader2
            className="animate-spin"
            style={{ width: 'min(32px, 8cqmin)', height: 'min(32px, 8cqmin)' }}
          />
          <span
            className="font-medium"
            style={{
              fontSize:
                'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            Loading quizzes…
          </span>
        </div>
      )}
      {managerTab === 'library' && !libraryLoading && (
        <LibraryTabContent
          tourWidgetType={variant}
          error={error}
          orderedItems={reorder.orderedItems}
          onAssignClick={(q) => openShareOrAssign(q)}
          buildSecondaryActions={buildQuizSecondaryActions}
          buildBadges={buildQuizBadges}
          renderSubtitle={renderQuizSubtitle}
          extraBulkActions={extraBulkActions}
          onEdit={onEdit}
          onImport={onImport}
          totalCount={quizzes.length}
          trailingRows={bankRows}
          showKindIcon={banksInLibrary}
          reorderLocked={libraryView.reorderLocked}
          reorderLockedReason={libraryView.reorderLockedReason}
          enableCardDrag={Boolean(userId)}
          viewMode={libraryView.state.viewMode}
          selection={selection}
          selectionMode={selectionMode}
          bulkBusy={bulkBusy}
          folders={folderState.folders}
          onBulkMove={handleBulkMove}
          onBulkDelete={handleBulkDelete}
          primaryActionLabel={primaryActionLabel}
          assignDisabledReason={assignDisabledReason}
          // Derive the live snapshot from `quizzes` so Firestore updates
          // (rename / question edit / sync push) flow through the pane.
          // When the previewed quiz is deleted upstream, `find` returns
          // undefined and the pane unmounts.
          previewQuiz={
            previewQuizId
              ? (quizzes.find((q) => q.id === previewQuizId) ?? null)
              : null
          }
          onPreviewQuiz={(quiz) => setPreviewQuizId(quiz ? quiz.id : null)}
          onOpenFullPreview={onPreview}
        />
      )}

      {managerTab === 'active' && assignedOn && classLifecycle && (
        <QuizAssignedTab
          assignments={assignments}
          loading={assignmentsLoading}
          quizzes={quizzes}
          loadQuizData={onLoadQuizData}
          rosters={rosters}
          lifecycle={classLifecycle}
          pinnedId={config.activeAssignmentId ?? null}
          onBulkDelete={onArchiveDeleteMany}
          onBulkPublish={onArchivePublishMany}
          page={pageOn}
          metaFor={(a) => (
            <QuizAssignedNotes
              assignment={a}
              syncedGroups={syncedGroups}
              quizUpdatedAtById={quizUpdatedAtById}
              onSyncNow={onSyncAssignment ? confirmSyncAssignment : undefined}
            />
          )}
          emptyTitle={pageOn ? 'Nothing assigned yet' : 'Nothing active'}
          emptySub={
            isViewOnly
              ? 'Share a quiz from the Library.'
              : 'Assign a quiz from the Library.'
          }
          onMonitor={(a) => void (onArchiveMonitor ?? noop)(a)}
          onResults={(a) => void (onArchiveResults ?? noop)(a)}
          onPublish={
            onArchivePublishScores
              ? (a) => void onArchivePublishScores(a)
              : undefined
          }
          legacyPrimary={(a) => {
            const { primary } = buildArchiveActions(a, 'active');
            return primary
              ? { label: primary.label, onClick: primary.onClick }
              : null;
          }}
          menu={(a) =>
            a.status === 'inactive'
              ? buildArchiveActionsRaw(a, 'archive').secondaries
              : // Classes can all be closed while the quiz itself has not ended.
                [
                  ...buildArchiveActionsRaw(a, 'active').secondaries,
                  ...(a.mode === 'view-only' ? [] : [reopenAction(a)]),
                ]
          }
          monitorBadge={(a) =>
            a.id === config.activeAssignmentId &&
            activeAssignmentLockedCount > 0
              ? {
                  count: activeAssignmentLockedCount,
                  label: `${activeAssignmentLockedCount} student${
                    activeAssignmentLockedCount === 1 ? '' : 's'
                  } locked`,
                }
              : null
          }
        />
      )}

      {managerTab === 'active' && !assignedOn && (
        <AssignmentsList
          assignments={activeAssignments}
          loading={assignmentsLoading}
          mode="active"
          buildActions={buildArchiveActions}
          syncedGroups={syncedGroups}
          quizUpdatedAtById={quizUpdatedAtById}
          onSyncNow={onSyncAssignment ? confirmSyncAssignment : undefined}
          skippedTargetsByAssignmentId={skippedTargetsByAssignmentId}
          rosters={rosters}
          emptyTitle={
            isViewOnly ? 'No active shares' : 'No quizzes in progress'
          }
          tourWidgetType={isReview ? 'review' : 'quiz'}
          emptySub={
            isViewOnly
              ? 'Share a quiz from the Library tab.'
              : 'Assign a quiz from the Library tab.'
          }
        />
      )}

      {managerTab === 'archive' && (
        <AssignmentsList
          assignments={inactiveAssignments}
          loading={assignmentsLoading}
          mode="archive"
          buildActions={buildArchiveActions}
          syncedGroups={syncedGroups}
          quizUpdatedAtById={quizUpdatedAtById}
          rosters={rosters}
          emptyTitle={
            isViewOnly
              ? 'No archived shares'
              : banksInLibrary
                ? 'No completed assignments'
                : 'No archived assignments'
          }
          tourWidgetType={isReview ? 'review' : 'quiz'}
          emptySub={
            isViewOnly
              ? 'Ended share links will appear here.'
              : 'Ended assignments appear here.'
          }
        />
      )}
    </LibraryShell>
  );

  return (
    <>
      {userId && managerTab === 'library' ? (
        <LibraryDndContext
          folderView={libraryView.folderView}
          selectedIds={selection.selectedIds}
          folderActions={folderState}
          itemIds={orderedIds}
          onReorder={onReorderQuizzes ? handleReorderDrop : undefined}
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
          rootAnchor={tourTypeAttr('quiz-library.folder-picker-root', 'quiz')}
          rowAnchor={(id) =>
            tourFieldAttr('quiz-library.folder-picker-folder', 'quiz', id)
          }
        />
      )}

      {bankPickerTarget && (
        <FolderPickerPopover
          variant="dialog"
          folders={folderState.folders}
          selectedFolderId={bankFolderOf(bankPickerTarget)}
          onSelect={(folderId) => {
            void handleDropOnFolder(bankPickerTarget.id, folderId);
          }}
          onClose={() => setBankPickerTarget(null)}
          title={`Move "${bankPickerTarget.title}" to…`}
          rootAnchor={tourTypeAttr('quiz-library.folder-picker-root', 'quiz')}
          rowAnchor={(id) =>
            tourFieldAttr('quiz-library.folder-picker-folder', 'quiz', id)
          }
        />
      )}

      {districtMoveTarget && onMoveDistrictBank && (
        <FolderPickerPopover
          variant="dialog"
          folders={folderState.folders}
          selectedFolderId={
            isDistrictSourceFolder(districtFolderOf(districtMoveTarget))
              ? null
              : districtFolderOf(districtMoveTarget)
          }
          onSelect={(folderId) => {
            const source = districtMoveTarget;
            setDistrictMoveTarget(null);
            void onMoveDistrictBank(source, folderId).catch(() =>
              onError?.('That question bank could not be moved.')
            );
          }}
          onClose={() => setDistrictMoveTarget(null)}
          title={`Move "${districtMoveTarget.title}" to…`}
          rootLabel="District library"
          rootAnchor={tourTypeAttr('quiz-library.folder-picker-root', 'quiz')}
          rowAnchor={(id) =>
            tourFieldAttr('quiz-library.folder-picker-folder', 'quiz', id)
          }
        />
      )}

      {assignTarget && !isViewOnly && assignBehavior && (
        <QuizAssignStepper
          title={assignTarget.title}
          rosters={rosters}
          classes={{
            classIds: assignOptions.picker.rosterIds,
            studentsByClass: assignStudentsByClass,
          }}
          onClassesChange={(next) => {
            setAssignOptions({
              ...assignOptions,
              picker: { ...assignOptions.picker, rosterIds: next.classIds },
            });
            setAssignStudentsByClass(next.studentsByClass);
          }}
          when={assignWhen}
          onWhenChange={setAssignWhen}
          behavior={assignBehavior}
          onBehaviorChange={setAssignBehavior}
          modifications={{
            targeting: assignTargeting,
            onTargetingChange: setAssignTargeting,
            quizContext: assignQuizContext,
            hasQuestionTimeLimits: (assignQuizData?.questions ?? []).some(
              (q) => q.timeLimit > 0
            ),
            // A bank draw may bring modified questions in too.
            hasModifiedQuestions:
              (assignQuizData?.questions ?? []).some(
                (q) =>
                  !!q.modifiedText?.trim() ||
                  !!q.modifiedRubricSnapshot ||
                  !!q.modifiedStimulusIds?.length ||
                  !!q.modifiedPromptAudio
              ) || (assignQuizData?.bankSlots?.length ?? 0) > 0,
          }}
          sharing={{
            value: assignOptions,
            onChange: ({ plcMode, plcId }) =>
              setAssignOptions({ ...assignOptions, plcMode, plcId }),
            plcs,
          }}
          periodAccess={periodAccess}
          audience={assignAudience}
          hasManualGrading={quizNeedsManualGrading(
            assignQuizData?.questions ?? []
          )}
          handRaiseMode={handRaiseMode}
          submitLabel="Assign"
          {...(writtenStepCount > 0
            ? {
                written: {
                  value: assignWritten,
                  onChange: setAssignWritten,
                  count: writtenStepCount,
                  rows: writtenStepRows,
                  images: writtenStepImages,
                  maxPages: PAPER_MAX_BOX_PAGES,
                },
              }
            : {})}
          {...(onAssignOnPaper
            ? {
                onAssignOnPaper: () => {
                  const quiz = assignTarget;
                  resetAssign();
                  onAssignOnPaper(quiz);
                },
              }
            : {})}
          // A bank draw differs per student, so there is no one version to print.
          printedVersionsAvailable={
            printedVersionsAvailable &&
            !!assignQuizData &&
            !assignQuizData.bankSlots?.length
          }
          onClose={resetAssign}
          onSubmit={handleStepperAssign}
          error={assignError}
          {...(onAddClassesToAssignment
            ? {
                openAssignments: quizOpenInputs(
                  assignments,
                  assignTarget.id,
                  rosters
                ),
                onAddToOpen: async (id: string, rosterIds: string[]) => {
                  if (await onAddClassesToAssignment(id, rosterIds))
                    resetAssign();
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

      {targetsModalOpen && (
        <PersonalLearningTargetsModal
          isOpen
          onClose={() => setTargetsModalOpen(false)}
        />
      )}
    </>
  );
};

/* ─── LibraryTabContent ──────────────────────────────────────────────────── */

const LibraryTabContent: React.FC<{
  error: string | null;
  orderedItems: QuizMetadata[];
  onAssignClick: (quiz: QuizMetadata) => void;
  buildSecondaryActions: (quiz: QuizMetadata) => LibraryMenuAction[];
  /**
   * Resolves the badge list for a single quiz card. Surfaces the
   * "Synced" / "Sync available" pills produced by the parent.
   */
  buildBadges?: (
    quiz: QuizMetadata
  ) => { label: string; tone: LibraryBadgeTone; dot?: boolean }[];
  onEdit: (quiz: QuizMetadata) => void;
  onImport: () => void;
  /** Row subtitle (question count · updated · last assigned). */
  renderSubtitle: (quiz: QuizMetadata) => React.ReactNode;
  /** Extra bulk-bar actions (Merge, Share with PLC) rendered before Move/Delete. */
  extraBulkActions: BulkAction[];
  totalCount: number;
  /** Question banks filed in the open folder, listed after its quizzes. */
  trailingRows?: React.ReactNode[];
  showKindIcon?: boolean;
  reorderLocked: boolean;
  reorderLockedReason: string | undefined;
  /**
   * When true, cards are draggable (to folders) via the external
   * `LibraryDndContext`. Quiz has no card-to-card reorder, but we still
   * enable drag when a teacher is signed in so drag-to-folder works.
   */
  enableCardDrag: boolean;
  viewMode: 'grid' | 'list';
  selection: LibrarySelectionApi;
  selectionMode: boolean;
  bulkBusy: boolean;
  folders: import('@/types').LibraryFolder[];
  onBulkMove: (folderId: string | null) => Promise<void>;
  onBulkDelete: () => void | Promise<void>;
  primaryActionLabel: string;
  /** Tooltip when the row's Assign is off; undefined leaves it enabled. */
  assignDisabledReason: (quiz: QuizMetadata) => string | undefined;
  /**
   * Phase 5 follow-up — preview pane state. `previewQuiz` is the
   * currently-shown item (or null); single-click on a card sets it,
   * double-click on a card opens the editor directly. When set, a
   * `LibraryPreviewPane` renders as a right-side sibling of the grid.
   */
  previewQuiz: QuizMetadata | null;
  onPreviewQuiz: (quiz: QuizMetadata | null) => void;
  /**
   * Heavyweight full-screen QuizPreview entry point — the same callback
   * the kebab's `Preview` item already uses. Surfaced from the pane as
   * a secondary "Check answers" action.
   */
  onOpenFullPreview: (quiz: QuizMetadata) => void;
  tourWidgetType: QuizWidgetKind;
}> = ({
  error,
  orderedItems,
  onAssignClick,
  buildSecondaryActions,
  buildBadges,
  onEdit,
  onImport,
  renderSubtitle,
  extraBulkActions,
  totalCount,
  trailingRows,
  showKindIcon,
  reorderLocked,
  reorderLockedReason,
  enableCardDrag,
  viewMode,
  selection,
  selectionMode,
  bulkBusy,
  folders,
  onBulkMove,
  onBulkDelete,
  primaryActionLabel,
  assignDisabledReason,
  previewQuiz,
  onPreviewQuiz,
  onOpenFullPreview,
  tourWidgetType,
}) => {
  const emptyState =
    totalCount === 0 ? (
      <ScaledEmptyState
        icon={FileUp}
        title="No Quizzes Yet"
        subtitle="Create or import a quiz."
        iconClassName="text-brand-blue-primary"
        titleClassName="text-brand-blue-primary"
        subtitleClassName="text-brand-blue-primary/60"
        action={
          <button
            type="button"
            onClick={onImport}
            {...tourTypeAttr('quiz-library.empty-import', tourWidgetType)}
            className="flex items-center bg-brand-blue-primary hover:bg-brand-blue-dark text-white font-bold rounded-2xl transition-all shadow-md active:scale-95"
            style={{
              gap: 'min(8px, 2cqmin)',
              padding: 'min(10px, 2.5cqmin) min(20px, 5cqmin)',
              fontSize:
                'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            <Plus
              style={{
                width: 'min(16px, 4cqmin)',
                height: 'min(16px, 4cqmin)',
              }}
            />
            Start Importing
          </button>
        }
      />
    ) : (
      <div
        className="font-medium text-slate-500 text-center"
        style={{
          fontSize: 'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
          padding: 'min(32px, 8cqmin) 0',
        }}
      >
        No quizzes match your search.
      </div>
    );

  return (
    <div className="flex" style={{ gap: 'min(12px, 3cqmin)' }}>
      <div className="flex-1 min-w-0 flex flex-col">
        {error && (
          <div
            className="flex items-center bg-brand-red-lighter/40 border border-brand-red-primary/30 rounded-xl text-brand-red-dark font-medium"
            style={{
              marginBottom: 'min(16px, 4cqmin)',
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
              actions={extraBulkActions}
              folders={folders}
              onMove={onBulkMove}
              onDelete={onBulkDelete}
              busy={bulkBusy}
            />
          </div>
        )}

        <LibraryGrid<QuizMetadata>
          items={orderedItems}
          getId={(q) => q.id}
          dragDisabled={!enableCardDrag}
          // Mirror VideoActivityManager: when the external DnD context is active
          // (signed in, not in selection mode) suppress the reorder-lock visual.
          // handleReorderDrop still blocks an actual reorder while locked, and
          // folder-drag stays available — surfacing the lock here would be
          // misleading. Only show it when card drag is fully disabled.
          reorderLocked={enableCardDrag ? false : reorderLocked}
          reorderLockedReason={enableCardDrag ? undefined : reorderLockedReason}
          layout={viewMode}
          emptyState={emptyState}
          useExternalDndContext={enableCardDrag}
          trailingRows={trailingRows}
          renderCard={(quiz, index) => (
            <LibraryItemCard<QuizMetadata>
              key={quiz.id}
              id={quiz.id}
              title={quiz.title}
              thumbnail={
                showKindIcon ? <LibraryKindIcon kind="quiz" /> : undefined
              }
              tourIndex={index}
              tourWidgetType={tourWidgetType}
              subtitle={renderSubtitle(quiz)}
              primaryAction={{
                label: primaryActionLabel,
                icon: Play,
                onClick: () => onAssignClick(quiz),
                ...(assignDisabledReason(quiz)
                  ? {
                      disabled: true,
                      disabledReason: assignDisabledReason(quiz) as string,
                    }
                  : {}),
              }}
              secondaryActions={buildSecondaryActions(quiz)}
              badges={buildBadges?.(quiz)}
              // Phase 5 follow-up — single-click opens the preview pane,
              // double-click opens the editor directly. The
              // delay-and-cancel coordination (`DBLCLICK_DELAY_MS`) is
              // owned by `LibraryItemCard`.
              onClick={() => onPreviewQuiz(quiz)}
              onDoubleClick={() => onEdit(quiz)}
              viewMode={viewMode}
              sortable={enableCardDrag}
              meta={quiz}
              selectionMode={selectionMode}
              selected={selection.isSelected(quiz.id)}
              onSelectionToggle={() => selection.toggle(quiz.id)}
            />
          )}
        />
      </div>
      {previewQuiz && (
        <LibraryPreviewPane
          isOpen={true}
          onClose={() => onPreviewQuiz(null)}
          closeAnchor={tourTypeAttr('quiz-library.preview-close', 'quiz')}
          title={previewQuiz.title}
          subtitle={
            <>
              {previewQuiz.questionCount}{' '}
              {previewQuiz.questionCount === 1 ? 'question' : 'questions'}
              {previewQuiz.updatedAt
                ? ` · Updated ${new Date(previewQuiz.updatedAt).toLocaleDateString()}`
                : ''}
            </>
          }
          primaryAction={{
            label: 'Open editor',
            icon: Edit2,
            anchor: tourTypeAttr('quiz-library.preview-open-editor', 'quiz'),
            onClick: () => {
              const q = previewQuiz;
              onPreviewQuiz(null);
              onEdit(q);
            },
          }}
          secondaryActions={[
            {
              label: 'Check answers',
              icon: Eye,
              anchor: tourTypeAttr(
                'quiz-library.preview-check-answers',
                'quiz'
              ),
              onClick: () => {
                const q = previewQuiz;
                onPreviewQuiz(null);
                onOpenFullPreview(q);
              },
            },
          ]}
        >
          <QuizPreviewPaneContent quiz={previewQuiz} />
        </LibraryPreviewPane>
      )}
    </div>
  );
};

/**
 * Lightweight preview pane content for the QuizManager. Renders only
 * metadata that's already on the `QuizMetadata` doc — no Drive load,
 * so the pane is responsive on click. For interactive question-by-
 * question preview, the pane's secondary action routes to the existing
 * heavyweight `onOpenFullPreview` flow.
 */
const QuizPreviewPaneContent: React.FC<{ quiz: QuizMetadata }> = ({ quiz }) => {
  const created = quiz.createdAt
    ? new Date(quiz.createdAt).toLocaleDateString()
    : null;
  const updated = quiz.updatedAt
    ? new Date(quiz.updatedAt).toLocaleDateString()
    : null;
  return (
    <div
      className="flex flex-col text-slate-700"
      style={{
        gap: 'min(12px, 3cqmin)',
        fontSize: 'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      <div className="grid grid-cols-2" style={{ gap: 'min(12px, 3cqmin)' }}>
        <Stat label="Questions" value={String(quiz.questionCount)} />
        {created && <Stat label="Created" value={created} />}
        {updated && <Stat label="Last updated" value={updated} />}
        {quiz.sync && <Stat label="Sync group" value="Active" />}
      </div>
    </div>
  );
};

const Stat: React.FC<{ label: string; value: string }> = ({ label, value }) => (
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

/* ─── AssignmentsList (for active + archive tabs) ────────────────────────── */

const AssignmentsList: React.FC<{
  assignments: QuizAssignment[];
  loading: boolean;
  mode: 'active' | 'archive';
  buildActions: (
    a: QuizAssignment,
    mode: 'active' | 'archive'
  ) => {
    /**
     * `null` when the card has no headline action — view-only archive cards
     * surface "Reactivate" via the kebab and intentionally omit the primary
     * to avoid a Copy-link button on a dead URL (cf. F2 in the rollout plan).
     */
    primary: {
      label: string;
      icon: React.ComponentType<{ size?: number; className?: string }>;
      onClick: () => void;
      badgeCount?: number;
      badgeAriaLabel?: string;
      anchor?: TourAnchorAttrs;
    } | null;
    secondaries: LibraryMenuAction[];
  };
  /**
   * Synced-group state used to label assignment cards as "Synced" / "Sync
   * available" in the meta line. Optional — undefined collapses to the
   * legacy "no sync indicator" rendering.
   */
  syncedGroups?: Map<string, SyncedQuizGroup>;
  /** Library quiz id to its last content save, for the "Edited since assigned" note. */
  quizUpdatedAtById?: ReadonlyMap<string, number>;
  onSyncNow?: (a: QuizAssignment) => void | Promise<void>;
  rosters: ClassRoster[];
  skippedTargetsByAssignmentId?: Record<
    string,
    { ref: StudentTargetRef; reason: string }[]
  >;
  emptyTitle: string;
  emptySub: string;
  tourWidgetType: 'quiz' | 'review';
}> = ({
  assignments,
  loading,
  mode,
  buildActions,
  syncedGroups,
  quizUpdatedAtById,
  onSyncNow,
  skippedTargetsByAssignmentId,
  rosters,
  emptyTitle,
  emptySub,
  tourWidgetType,
}) => {
  if (loading) {
    return (
      <div
        className="flex flex-col items-center justify-center flex-1 text-brand-blue-primary/60"
        style={{ gap: 'min(12px, 3cqmin)', padding: 'min(40px, 10cqmin) 0' }}
      >
        <Loader2
          className="animate-spin"
          style={{ width: 'min(28px, 7cqmin)', height: 'min(28px, 7cqmin)' }}
        />
        <span
          style={{
            fontSize: 'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          Loading assignments…
        </span>
      </div>
    );
  }
  if (assignments.length === 0) {
    return (
      <ScaledEmptyState icon={Inbox} title={emptyTitle} subtitle={emptySub} />
    );
  }

  return (
    <div className="flex flex-col">
      {assignments.map((a, index) => (
        <QuizArchiveRow
          key={a.id}
          assignment={a}
          mode={mode}
          buildActions={buildActions}
          syncedGroups={syncedGroups}
          quizUpdatedAtById={quizUpdatedAtById}
          onSyncNow={onSyncNow}
          skippedTargets={skippedTargetsByAssignmentId?.[a.id]}
          rosters={rosters}
          tourIndex={index}
          tourWidgetType={tourWidgetType}
        />
      ))}
    </div>
  );
};

/* ─── Archive row wrapper (per-row hooks for view-count fetch) ────────────── */

interface QuizArchiveRowProps {
  assignment: QuizAssignment;
  mode: 'active' | 'archive';
  buildActions: (
    a: QuizAssignment,
    mode: 'active' | 'archive'
  ) => {
    primary: {
      label: string;
      icon: React.ComponentType<{ size?: number; className?: string }>;
      onClick: () => void;
      badgeCount?: number;
      badgeAriaLabel?: string;
      anchor?: TourAnchorAttrs;
    } | null;
    secondaries: LibraryMenuAction[];
  };
  /**
   * Synced-group state used to label assignment cards as "Synced" / "Sync
   * available" in the meta line. Optional — undefined collapses to the
   * legacy "no sync indicator" rendering.
   */
  syncedGroups?: Map<string, SyncedQuizGroup>;
  /** Library quiz id to its last content save, for the "Edited since assigned" note. */
  quizUpdatedAtById?: ReadonlyMap<string, number>;
  /** Makes the Sync available pill a button that starts the sync. */
  onSyncNow?: (a: QuizAssignment) => void | Promise<void>;
  /** M17 skipped-ref row marker (spec §5 B3) — see `skippedTargetsByAssignmentId`. */
  skippedTargets?: { ref: StudentTargetRef; reason: string }[];
  rosters: ClassRoster[];
  tourIndex?: number;
  tourWidgetType: 'quiz' | 'review';
}

/** The assigned quiz's sync pill: Synced, or Sync available as a button (ASSIGNED_LIST_AND_PAGE "Capabilities kept"). */
const QuizSyncNotes: React.FC<{
  assignment: QuizAssignment;
  syncBadge: { label: string; tone: 'info' | 'warn' } | null;
  editedSinceAssigned: boolean;
  onSyncNow?: (a: QuizAssignment) => void | Promise<void>;
}> = ({ assignment: a, syncBadge, editedSinceAssigned, onSyncNow }) => (
  <>
    {syncBadge &&
      (() => {
        const pillClass = `inline-flex items-center rounded-full font-bold uppercase tracking-wider ${
          syncBadge.tone === 'warn'
            ? 'bg-amber-100 text-amber-700'
            : 'bg-blue-100 text-blue-700'
        }`;
        const pillStyle = {
          gap: 'min(4px, 1cqmin)',
          padding: 'min(2px, 0.5cqmin) min(6px, 1.5cqmin)',
          fontSize: 'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
        };
        const pillInner = (
          <>
            <Cloud
              style={{
                width: 'min(10px, 2.5cqmin)',
                height: 'min(10px, 2.5cqmin)',
              }}
            />
            {syncBadge.label}
          </>
        );
        if (syncBadge.tone === 'warn' && onSyncNow) {
          return (
            // no-tour-anchor: same action as the Sync now menu row
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void onSyncNow(a);
              }}
              title="Sync now"
              aria-label="Sync now"
              className={`${pillClass} touch-target-expand relative cursor-pointer transition-colors hover:bg-amber-200 active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-offset-1`}
              style={pillStyle}
            >
              {pillInner}
            </button>
          );
        }
        return (
          <span className={pillClass} style={pillStyle}>
            {pillInner}
          </span>
        );
      })()}
    {editedSinceAssigned && <EditedSinceAssigned />}
  </>
);

const EditedSinceAssigned: React.FC = () => (
  <span
    title="Students still have the assigned version."
    className="inline-flex items-center font-medium text-slate-500"
    style={{ gap: 'min(3px, 0.75cqmin)' }}
  >
    <PencilLine
      aria-hidden
      style={{
        width: 'min(10px, 2.5cqmin)',
        height: 'min(10px, 2.5cqmin)',
      }}
    />
    Edited since assigned
  </span>
);

/** The sync badge for an assigned quiz; null when it isn't synced or is view-only. */
function quizSyncBadge(
  a: QuizAssignment,
  syncedGroups: Map<string, SyncedQuizGroup> | undefined
): { label: string; tone: 'info' | 'warn' } | null {
  if (a.mode === 'view-only' || !a.sync) return null;
  const group = syncedGroups?.get(a.sync.groupId);
  if (group && group.version > a.sync.syncedVersion)
    return { label: 'Sync available', tone: 'warn' };
  return { label: 'Synced', tone: 'info' };
}

/** Sync pill and "Edited since assigned" for an Assigned row. */
const QuizAssignedNotes: React.FC<{
  assignment: QuizAssignment;
  syncedGroups?: Map<string, SyncedQuizGroup>;
  quizUpdatedAtById?: ReadonlyMap<string, number>;
  onSyncNow?: (a: QuizAssignment) => void | Promise<void>;
}> = ({ assignment: a, syncedGroups, quizUpdatedAtById, onSyncNow }) => (
  <QuizSyncNotes
    assignment={a}
    syncBadge={quizSyncBadge(a, syncedGroups)}
    editedSinceAssigned={
      a.mode !== 'view-only' &&
      !a.paper &&
      !a.sync &&
      a.status !== 'inactive' &&
      (quizUpdatedAtById?.get(a.quizId) ?? 0) > a.createdAt
    }
    onSyncNow={onSyncNow}
  />
);

/**
 * Per-row hook host. View-only quizzes annotate the meta line with a view
 * count fetched from the session's `views/` subcollection on mount; synced
 * assignments get a "Synced" / "Sync available" pill driven by the
 * canonical group's version vs. the assignment's snapshotted version.
 */
const QuizArchiveRow: React.FC<QuizArchiveRowProps> = ({
  assignment: a,
  mode,
  buildActions,
  syncedGroups,
  quizUpdatedAtById,
  onSyncNow,
  skippedTargets,
  rosters,
  tourIndex,
  tourWidgetType,
}) => {
  const picked = useMemo(() => pickedStudents(a, rosters), [a, rosters]);
  const assignmentIsViewOnly = a.mode === 'view-only';
  // Skipped-ref durability (canonical rule) — prefer the in-memory names
  // from this session's `setAssignmentTargetsV1` call; fall back to the
  // persisted PII-free count so the marker survives a reload.
  const skippedCount = skippedTargets?.length ?? a.targetSkippedCount ?? 0;
  const { primary, secondaries } = buildActions(a, mode);
  const status = resolveStatus(a.status, assignmentIsViewOnly, !!a.paper);
  // Schoology LTI assignments get `periodNames` written onto the assignment doc
  // too (by the picker at creation and the launch-exchange CF as a backstop), so
  // the section shows here with no extra client read — same source as a
  // roster-targeted assignment.
  const periods = a.periodNames ?? (a.periodName ? [a.periodName] : []);
  const urlLive = a.status !== 'inactive';
  const noPeriods = periods.length === 0 && mode === 'active';

  // Admin-only by default — view-count display fires one Firestore
  // aggregation per visible card per dashboard tab-focus, gated behind the
  // `share-link-tracking` global permission.
  const auth = useAuth();
  const trackingEnabled = auth.canAccessFeature('share-link-tracking');
  const showJoinCode =
    urlLive && !a.paper && canShowJoinCode(auth, classBuildingIds(a, rosters));
  const { count } = useSessionViewCount(
    'quiz_sessions',
    // Quiz assignment id is also the underlying session id (1:1 — see the
    // QuizAssignment type's "Assignment UUID — also the sessionId" note).
    a.id,
    assignmentIsViewOnly && trackingEnabled
  );

  // Synced indicator: present iff this assignment was imported (or shared)
  // under sync mode AND the canonical group has been observed by the
  // parent's listener. Collapses to "Synced" when versions match, or
  // "Sync available" (warn) when canonical outpaces the assignment's
  // snapshotted version. Hidden on view-only shares — sync semantics
  // apply to submission-mode assignments only.
  const assignmentSync = a.sync;
  const syncBadge: { label: string; tone: 'info' | 'warn' } | null =
    !assignmentIsViewOnly && assignmentSync
      ? (() => {
          const group = syncedGroups?.get(assignmentSync.groupId);
          if (!group) {
            return { label: 'Synced', tone: 'info' };
          }
          if (group.version > assignmentSync.syncedVersion) {
            return { label: 'Sync available', tone: 'warn' };
          }
          return { label: 'Synced', tone: 'info' };
        })()
      : null;

  // A plain quiz saved after it was assigned: students still have the assigned copy.
  const editedSinceAssigned =
    mode === 'active' &&
    !assignmentIsViewOnly &&
    !a.paper &&
    !assignmentSync &&
    (quizUpdatedAtById?.get(a.quizId) ?? 0) > a.createdAt;

  // Meta line composes per-mode. View-only shares show date + view count
  // only — the join code, class targeting, and live-radio dot all relate to
  // submissions plumbing that doesn't apply. Submissions show the full row.
  const dateChip = (
    <span
      className="inline-flex items-center"
      style={{ gap: 'min(2px, 0.5cqmin)' }}
    >
      <Calendar
        style={{ width: 'min(12px, 3cqmin)', height: 'min(12px, 3cqmin)' }}
      />
      {new Date(a.createdAt).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })}
    </span>
  );

  let meta: React.ReactNode;
  if (assignmentIsViewOnly) {
    meta = (
      <>
        {dateChip}
        {trackingEnabled && <ViewCountBadge count={count} />}
      </>
    );
  } else {
    meta = (
      <>
        {dateChip}
        {a.writtenOnPaper && a.paperWrittenSeats != null && (
          <span className="font-semibold tabular-nums">
            Paper {a.paperWrittenScanned ?? 0}/{a.paperWrittenSeats} scanned
          </span>
        )}
        {showJoinCode && (
          <span className="font-mono tracking-wider">{a.code}</span>
        )}
        {status.tone === 'success' && (
          <span className="inline-flex items-center">
            <Radio
              style={{
                width: 'min(12px, 3cqmin)',
                height: 'min(12px, 3cqmin)',
              }}
            />
          </span>
        )}
        <QuizSyncNotes
          assignment={a}
          syncBadge={syncBadge}
          editedSinceAssigned={false}
          onSyncNow={onSyncNow}
        />
        {mode === 'active' && (a.reopenedFor?.length ?? 0) > 0 && (
          <span className="inline-flex items-center font-medium text-slate-500">
            Open for {a.reopenedFor?.length} student
            {a.reopenedFor?.length === 1 ? '' : 's'}
          </span>
        )}
        {editedSinceAssigned && <EditedSinceAssigned />}
        {skippedCount > 0 && (
          <span
            title={`${skippedCount} student${skippedCount === 1 ? '' : 's'} could not be individually targeted`}
            className="inline-flex items-center rounded-full font-bold uppercase tracking-wider bg-amber-100 text-amber-700"
            style={{
              gap: 'min(4px, 1cqmin)',
              padding: 'min(2px, 0.5cqmin) min(6px, 1.5cqmin)',
              fontSize:
                'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            <AlertTriangle
              style={{
                width: 'min(10px, 2.5cqmin)',
                height: 'min(10px, 2.5cqmin)',
              }}
            />
            {skippedCount} skipped
          </span>
        )}
        {/* Last, so a long class list wraps under the shorter items. */}
        {noPeriods && a.audience === 'staff' ? (
          <span className="font-semibold">Staff</span>
        ) : noPeriods ? (
          <span className="font-semibold text-amber-600">No classes</span>
        ) : (
          <AssignmentClassNames names={periods} picked={picked} />
        )}
      </>
    );
  }

  return (
    <AssignmentArchiveCard<QuizAssignment>
      assignment={a}
      mode={mode}
      status={status}
      title={a.quizTitle}
      subtitle={a.className?.trim() ? a.className : undefined}
      meta={meta}
      primaryAction={
        primary
          ? {
              label: primary.label,
              icon: primary.icon,
              onClick: primary.onClick,
              badgeCount: primary.badgeCount,
              badgeAriaLabel: primary.badgeAriaLabel,
              anchor: primary.anchor,
            }
          : undefined
      }
      secondaryActions={secondaries}
      tourIndex={tourIndex}
      tourWidgetType={tourWidgetType}
    />
  );
};

/* ─── Type exports kept so callers don't break if they re-import them ────── */

export type { LibraryBadgeTone };
