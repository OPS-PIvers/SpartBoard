import { type AssignPasswordsValue } from '@/utils/quizPasswords';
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
  PaperBoxSize,
  QuestionBankMetadata,
  QuizWidgetKind,
  PlcQuizEntry,
} from '@/types';
import type { BankSource } from '@/hooks/useBankSources';
import type { AssignedQuizLoaders } from './assignedGradingQuiz';
import type { StudentViewVersion } from '@/utils/quizStudentViewVersions';
import { type FolderMap } from '@/utils/districtLibraryFolders';
import {
  type AssignTargetingValue,
  type AssignPeriodAccessContext,
} from '@/components/common/library';
import type { PrintedGroupPick } from '@/components/common/library/assignStepper/modificationGroups';
import { type PaperBoxStylePick } from '@/utils/paperWritten';
import type { AssignClassesValue } from '@/utils/assignTargets';
import type { FolderDeleteActions } from '@/components/common/library/FolderSidebar';
import type { QuizLifecycle } from '@/hooks/useQuizClassActions';
import { type QuizFolderShare } from './quizFolderShare';
import type { LibraryTab } from '@/components/common/library/types';

export type QuizManagerTab = LibraryTab;

export interface PlcOptions {
  plcMode: boolean;
  teacherName?: string;
  /** @deprecated Use periodNames instead. */
  periodName?: string;
  periodNames?: string[];
  plcId?: string;
  plcLibrary?: PlcQuizEntry[];
}

export interface QuizStepperAssign {
  classes: AssignClassesValue;
  manualStart: boolean;
  audience?: AssignmentAudience;
  writtenOnPaper?: {
    spares: number;
    boxSizes: Record<string, PaperBoxSize>;
    boxStyles: Record<string, PaperBoxStylePick>;
  };
  printedGroups?: PrintedGroupPick[];
  passwords?: AssignPasswordsValue;
}

export interface PaperStackChoice {
  copies?: boolean;
}

export interface QuizManagerHost {
  userId?: string;
  variant?: QuizWidgetKind;
  assignOnOpen?: string;
  onAssignOpened?: () => void;
  widgetId?: string;
  clearsConnectionTab?: boolean;
  periodAccess?: AssignPeriodAccessContext;
  rosters: ClassRoster[];
  config: QuizConfig;
  defaultTeacherName?: string;
  assignmentMode?: AssignmentMode;
  onError?: (message: string) => void;
}

export interface QuizManagerTabs {
  managerTab?: QuizManagerTab;
  pageTitle?: string;
  onTabChange?: (tab: QuizManagerTab) => void;
}

export interface QuizManagerLibrary {
  quizzes: QuizMetadata[];
  loading: boolean;
  error: string | null;
  onNew: () => void;
  onImport: () => void;
  onExport?: (quiz: QuizMetadata) => void;
  onAddAnswerKey?: (quiz: QuizMetadata) => void;
  onEdit: (quiz: QuizMetadata) => void;
  onPreview: (quiz: QuizMetadata) => void;
  onStudentView?: (
    quiz: QuizMetadata,
    preview?: {
      behavior: QuizBehaviorSettings;
      versions: StudentViewVersion[];
      initialVersionId: string;
    }
  ) => void;
  onLoadQuizData?: (quiz: QuizMetadata) => Promise<QuizData | null>;
  assignedLoaders?: AssignedQuizLoaders;
  onResults: (quiz: QuizMetadata) => void;
  onDelete: (quiz: QuizMetadata) => unknown;
  onDuplicate?: (quiz: QuizMetadata) => void | Promise<void>;
  isDuplicating?: (quizId: string) => boolean;
  onBulkDelete?: (quizzes: QuizMetadata[]) => Promise<boolean>;
  folderDeleteActions?: FolderDeleteActions;
  onMergeQuizzes?: (quizzes: QuizMetadata[]) => Promise<boolean>;
  onReorderQuizzes?: (orderedIds: string[]) => Promise<void> | void;
}

export interface QuizManagerAssign {
  onStartReview?: (quiz: QuizMetadata) => void;
  onAssign: (
    quiz: QuizMetadata,
    behavior: QuizBehaviorSettings,
    plcOptions: PlcOptions,
    rosterIds: string[],
    dueAt: number | null,
    targeting: AssignTargetingValue,
    preloadedQuizData?: QuizData | null,
    dueAtByRosterId?: Record<string, number>,
    stepper?: QuizStepperAssign
  ) => void | Promise<void>;
  skippedTargetsByAssignmentId?: Record<
    string,
    { ref: StudentTargetRef; reason: string }[]
  >;
  onCreateViewOnlyShare?: (quiz: QuizMetadata) => Promise<string>;
}

export interface QuizManagerPaper {
  onReadPaperQuestions?: (quiz: QuizMetadata) => void;
  onAssignOnPaper?: (quiz: QuizMetadata, classes?: AssignClassesValue) => void;
  onImportPaperResponses?: (
    assignment: QuizAssignment,
    opts?: PaperStackChoice
  ) => void;
  onReprintPaperSheets?: (
    assignment: QuizAssignment,
    opts?: PaperStackChoice
  ) => void;
  onPrintPaperCopies?: (assignment: QuizAssignment) => void;
  onImportLooseStack?: (quiz: QuizMetadata) => void;
  hasLooseStack?: (quizId: string) => boolean;
  writtenOnPaperAvailable?: boolean;
  printedVersionsAvailable?: boolean;
}

export interface QuizManagerAssigned {
  classLifecycle?: QuizLifecycle;
  assignments?: QuizAssignment[];
  assignmentsLoading?: boolean;
  onAddClassesToAssignment?: (
    assignmentId: string,
    rosterIds: string[]
  ) => Promise<boolean>;
  onArchiveCopyUrl?: (assignment: QuizAssignment) => void;
  onArchiveMonitor?: (
    assignment: QuizAssignment,
    classKey?: string | null
  ) => void | Promise<void>;
  onArchiveStudentView?: (assignment: QuizAssignment) => void | Promise<void>;
  onArchiveStart?: (assignment: QuizAssignment) => void | Promise<void>;
  onArchiveResults?: (
    assignment: QuizAssignment,
    classKey?: string | null
  ) => void | Promise<void>;
  onArchiveEditSettings?: (assignment: QuizAssignment) => void;
  onArchiveShare?: (assignment: QuizAssignment) => void | Promise<void>;
  onArchiveSharePlcResults?: (assignment: QuizAssignment) => void;
  onArchiveStopSharingPlc?: (
    assignment: QuizAssignment
  ) => void | Promise<void>;
  onArchiveAssignToClassroom?: (assignment: QuizAssignment) => void;
  onArchivePublishScores?: (assignment: QuizAssignment) => void | Promise<void>;
  onArchiveUnpublishScores?: (
    assignment: QuizAssignment
  ) => void | Promise<void>;
  onArchivePauseResume?: (assignment: QuizAssignment) => void | Promise<void>;
  onArchiveDeactivate?: (assignment: QuizAssignment) => void | Promise<void>;
  onArchiveReopen?: (assignment: QuizAssignment) => void | Promise<void>;
  onArchiveReopenStudents?: (
    assignment: QuizAssignment,
    classKey?: string | null
  ) => void;
  onArchiveDelete?: (assignment: QuizAssignment) => void | Promise<void>;
  onArchiveDeleteMany?: (assignments: QuizAssignment[]) => Promise<number>;
  onArchivePublishMany?: (a: QuizAssignment[]) => void | Promise<boolean>;
  activeAssignmentLockedCount?: number;
}

export interface QuizManagerSharing {
  onShare: (quiz: QuizMetadata) => void;
  onShareWithPlc?: (quiz: QuizMetadata) => void;
  onBulkShareWithPlc?: (
    quizzes: QuizMetadata[],
    banks: QuestionBankMetadata[]
  ) => void;
  folderPlcShare?: QuizFolderShare;
  syncedGroups?: Map<string, SyncedQuizGroup>;
  onPullSyncedQuiz?: (quiz: QuizMetadata) => void | Promise<void>;
  onDetachSyncedQuiz?: (quiz: QuizMetadata) => void | Promise<void>;
  onSyncAssignment?: (a: QuizAssignment) => void | Promise<void>;
}

export interface QuizManagerBankLibrary {
  bankFolderDeleteActions?: FolderDeleteActions;
  banks?: QuestionBankMetadata[];
  banksLoading?: boolean;
  sharedBankSources?: BankSource[];
  onNewBank?: () => void;
  onImportBank?: () => void;
  schoologyInboxCount?: number;
  onOpenSchoologyInbox?: () => void;
  onEditBank?: (meta: QuestionBankMetadata) => void;
  onDuplicateBank?: (meta: QuestionBankMetadata) => void | Promise<void>;
  onDeleteBank?: (meta: QuestionBankMetadata) => unknown;
  onBulkDeleteBanks?: (banks: QuestionBankMetadata[]) => Promise<boolean>;
  onReorderBanks?: (orderedIds: string[]) => Promise<void> | void;
  onMoveBankToLibraryFolder?: (
    bankId: string,
    folderId: string | null
  ) => Promise<void>;
  onShareBankWithPlc?: (meta: QuestionBankMetadata) => void;
  onUnshareBankFromPlc?: (
    meta: QuestionBankMetadata,
    plcId: string
  ) => void | Promise<void>;
  onPreviewBank?: (source: BankSource) => void;
}

export interface QuizManagerDistrict {
  districtBankSources?: BankSource[];
  onRemoveDistrictBank?: (source: BankSource) => void | Promise<void>;
  districtFolders?: FolderMap | null;
  districtItemFolderIds?: ReadonlyMap<string, string | null>;
  onMoveDistrictBank?: (
    source: BankSource,
    folderId: string | null
  ) => Promise<void>;
  districtLibraryCount?: number;
  onOpenDistrictLibrary?: () => void;
  isDistrictCopy?: (quiz: QuizMetadata) => boolean;
  onMakeOwnCopy?: (quiz: QuizMetadata) => void | Promise<void>;
}

export interface QuizManagerProps {
  host: QuizManagerHost;
  tabs?: QuizManagerTabs;
  library: QuizManagerLibrary;
  assign: QuizManagerAssign;
  paper?: QuizManagerPaper;
  assigned?: QuizManagerAssigned;
  sharing: QuizManagerSharing;
  bankLibrary?: QuizManagerBankLibrary;
  district?: QuizManagerDistrict;
}

export type QuizManagerFlatProps = QuizManagerHost &
  QuizManagerTabs &
  QuizManagerLibrary &
  QuizManagerAssign &
  QuizManagerPaper &
  QuizManagerAssigned &
  QuizManagerSharing &
  QuizManagerBankLibrary &
  QuizManagerDistrict;
