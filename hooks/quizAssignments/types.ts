import type { PeriodRoster } from '@/utils/periodPlan';
import type {
  AccessMode,
  QuizSessionOptions,
  AssignmentMode,
  AudienceSessionFields,
  PeriodAccess,
  Plc,
  PlcLinkage,
  QuestionBankData,
  QuizAssignment,
  QuizAssignmentSettings,
  QuizAssignmentStatus,
  QuizAssignmentSyncLinkage,
  QuizData,
  QuizMetadataSyncLinkage,
  QuizOrderEntry,
  QuizQuestion,
  QuizScoreVisibility,
  QuizSection,
  QuizSessionBankSlot,
  QuizStimulus,
  QuizTranslationIndexEntry,
  QuizWidgetKind,
  ResultsProtection,
  StudentOverride,
  WrittenReturnMode,
} from '@/types';
import type { WorkKind } from '@/utils/gradebook/gradebookCore';
import type { PeriodAccessWindowEdits } from '@/utils/assignAvailability';
import type { LoadBankContentsForQuiz } from '@/utils/quizShareContent';
import type { SessionTargets } from '@/utils/resolveAssignmentTargets';
import type { ResponseDocKey } from '../useQuizSession';

export type SharedAssignmentImportMode = 'sync' | 'copy';

export interface CreateAssignmentOptions extends AudienceSessionFields {
  initialStatus?: QuizAssignmentStatus;
  paperBatchId?: string;
  paperWritten?: { batchId: string; questionIds: string[]; seats: number };
  widgetKind?: QuizWidgetKind;
  gameDurationMs?: number;
  classIds?: string[];
  rosterIds?: string[];
  classPeriodByClassId?: Record<string, string>;
  dueAtByClassId?: Record<string, number>;
  syncedFrom?: QuizAssignmentSyncLinkage;
  mode?: AssignmentMode;
  skipPlcTemplateWrite?: boolean;
  plcTemplateSyncGroupId?: string;
  plcPoolSyncGroupId?: string;
  targetMode?: 'class' | 'students';
  targetGroupIds?: string[];
  overridesBySourcedId?: Record<string, StudentOverride>;
  openAt?: number | null;
  closeAt?: number | null;
  workKind?: WorkKind;
  bankSlots?: QuizSessionBankSlot[];
  translationIndex?: Record<string, QuizTranslationIndexEntry>;
  lenientTranslatedFib?: boolean;
  accessMode?: AccessMode;
  periodAccess?: Record<string, PeriodAccess>;
  manualLate?: boolean;
  manualDue?: boolean;
  studentTimes?: boolean;
  passwordAll?: boolean;
}

export interface AssignmentQuizRef {
  id: string;
  title: string;
  driveFileId: string;
  questions: QuizQuestion[];
  stimuli?: QuizStimulus[];
  language?: string;
  order?: QuizOrderEntry[];
  sections?: QuizSection[];
}

export type QuizAssignmentSettingsPatch = Partial<
  Omit<QuizAssignmentSettings, 'sessionOptions'>
> &
  Pick<QuizAssignment, 'openAt' | 'closeAt'> & {
    periodAccessEdits?: PeriodAccessWindowEdits;
    periodAccessRows?: Record<string, PeriodAccess | null>;
    sessionOptionEdits?: Partial<Record<keyof QuizSessionOptions, unknown>>;
  };

export interface UseQuizAssignmentsResult {
  assignments: QuizAssignment[];
  loading: boolean;
  error: string | null;
  createAssignment: (
    quiz: AssignmentQuizRef,
    settings: QuizAssignmentSettings,
    options?: CreateAssignmentOptions
  ) => Promise<{ id: string; code: string }>;
  pauseAssignment: (assignmentId: string) => Promise<void>;
  resumeAssignment: (assignmentId: string) => Promise<void>;
  deactivateAssignment: (assignmentId: string) => Promise<void>;
  reopenAssignment: (assignmentId: string) => Promise<void>;
  reopenForStudents: (
    assignmentId: string,
    picks: {
      uids: string[];
      letInUids: string[];
      until: number;
      rosters?: readonly PeriodRoster[];
    }
  ) => Promise<void>;
  deleteAssignment: (assignmentId: string) => Promise<void>;
  updateAssignmentSettings: (
    assignmentId: string,
    patch: QuizAssignmentSettingsPatch,
    dueAtByClassId?: Record<string, number>
  ) => Promise<void>;
  setAssignmentRosters: (
    assignmentId: string,
    targets: SessionTargets,
    periodAccessRows?: Record<string, PeriodAccess | null>,
    removedRosterNames?: string[],
    removedClassIds?: string[],
    issuerOrgId?: string | null
  ) => Promise<void>;
  setAssignmentExportUrl: (assignmentId: string, url: string) => Promise<void>;
  setAssignmentTargetSkippedCount: (
    assignmentId: string,
    count: number
  ) => Promise<void>;
  setAssignmentExportedResponseIds: (
    assignmentId: string,
    responseIds: ResponseDocKey[],
    attempts?: Record<string, number>
  ) => Promise<void>;
  shareAssignment: (
    assignmentId: string,
    quizData: QuizData,
    loadBankContents?: LoadBankContentsForQuiz,
    districtOrigin?: readonly string[]
  ) => Promise<string>;
  peekSharedAssignment: (shareId: string) => Promise<{
    title: string;
    originalAuthor: string;
    syncGroupId?: string;
    plc?: PlcLinkage;
  }>;
  importSharedAssignment: (
    shareId: string,
    saveQuiz: (quiz: QuizData) => Promise<{ id: string; driveFileId: string }>,
    rollbackQuiz?: (saved: {
      id: string;
      driveFileId: string;
    }) => Promise<void>,
    plcHandling?: {
      isMember: (plcId: string) => boolean;
      onNonMember: (info: { plcId: string; plcName: string }) => void;
      liveLinkage?: (plcId: string) => PlcLinkage | undefined;
    },
    options?: {
      mode?: SharedAssignmentImportMode;
      attachSyncLinkage?: (
        quizId: string,
        linkage: QuizMetadataSyncLinkage
      ) => Promise<void>;
      saveBank?: (bank: QuestionBankData) => Promise<unknown>;
      saveDriveSnapshot?: (quiz: QuizData) => Promise<string>;
    }
  ) => Promise<string>;
  previewSyncRemovals: (
    assignmentId: string,
    options: { linkedCopy: boolean }
  ) => Promise<{ removed: string[]; responseCount: number }>;
  syncAssignmentToLatest: (assignmentId: string) => Promise<{
    updated: boolean;
    version: number;
    taggedResponseCount: number;
  }>;
  publishAssignmentScores: (
    assignmentId: string,
    quizData: QuizData,
    visibility: Exclude<QuizScoreVisibility, 'none'>,
    protection?: ResultsProtection,
    writtenReturnMode?: WrittenReturnMode
  ) => Promise<{
    responsesUpdated: number;
    paperResponses: number;
  }>;
  unpublishAssignmentScores: (assignmentId: string) => Promise<void>;
  countPendingPaperTranscripts: (assignmentId: string) => Promise<number>;
  publishResultsForStudents: (
    assignmentId: string,
    quizData: QuizData,
    responseKeys: string[],
    visibility: Exclude<QuizScoreVisibility, 'none'>,
    expiresAt: number | null,
    protection?: ResultsProtection
  ) => Promise<{ responsesUpdated: number; skipped: number }>;
  hideResultsForStudents: (
    assignmentId: string,
    responseKeys: string[]
  ) => Promise<void>;
  clearResultsOverride: (
    assignmentId: string,
    responseKeys: string[],
    quizData?: QuizData
  ) => Promise<void>;
  shareAssignmentWithPlc: (
    assignmentId: string,
    opts: { plc: Plc; poolSyncGroupId: string }
  ) => Promise<void>;
  stopSharingAssignmentWithPlc: (assignmentId: string) => Promise<void>;
}
