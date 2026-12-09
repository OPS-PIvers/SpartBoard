/**
 * QuizResults — aggregated results view for a completed quiz session.
 * Shows score distribution, per-question accuracy, and per-student breakdown.
 * Allows exporting to Google Sheets.
 */

import { Button } from '@/components/common/Button';
import { roundScore } from '@/utils/formatScore';
import { promptLabel } from '@/utils/quizPromptText';
import { MathText } from '@/components/common/MathText';
import { plainMathText } from '@/utils/promptMath';
import { AnswerPictureText } from '@/components/quiz/AnswerPictureText';
import {
  imageOnlyPictures,
  type AnswerPicture,
} from '@/utils/quizAnswerImages';
import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
  useEffectEvent,
  useContext,
} from 'react';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { TabExitsPopover } from '@/components/common/TabExitsPopover';
import { BadgePopover } from '@/components/common/BadgePopover';
import { LiveLogList } from './monitor/LiveLogList';
import { useQuizLiveLog } from '@/hooks/useQuizLiveLog';
import { QUIZ_LIVE_VIEW_FEATURE } from '@/utils/quizLiveView';
import { InputSignalsBadge } from '@/components/common/InputSignalsPopover';
import { WritingPlaybackBadge } from '@/components/common/WritingPlayback';
import { questionWordCounts } from '@/utils/inputSignals';
import {
  ArrowLeft,
  FileSpreadsheet,
  BarChart3,
  ChevronRight,
  CheckCircle2,
  XCircle,
  Trophy,
  Loader2,
  ExternalLink,
  AlertTriangle,
  User,
  Hash,
  Trash2,
  RefreshCw,
  Lock,
  FileScan,
  GraduationCap,
  Paperclip,
  Send,
  Eye,
  EyeOff,
  Layers,
  MinusCircle,
  History,
  Monitor,
  MousePointerClick,
  Printer,
  UserCheck,
  ListChecks,
} from 'lucide-react';
import {
  QuizResponse,
  QuizData,
  QuizQuestion,
  QuizConfig,
  QuizSessionSection,
  isFreeResponseType,
  type QuizWidgetKind,
  type QuizLiveLogEntry,
  type Rubric,
} from '@/types';
import {
  buildReviewRanking,
  type ReviewRankRow,
  canShowResultsScore,
  classAverage,
  classFirstTryAccuracy,
  classStatResponses,
  gameFirstTry,
  isGameSession,
  isResultsFinished,
  resultsDisplayScore,
  resultsInPoints,
} from '@/utils/reviewResults';
import { useAuth } from '@/context/useAuth';
import { usePlcs } from '@/hooks/usePlcs';
import { useMyNormingFlags } from '@/hooks/usePlcNorming';
import { normingFlagKey } from '@/utils/plcNorming';
import { PlcNormingFlagControl } from '@/components/plc/norming/PlcNormingFlagControl';
import {
  PlcSheetMissingError,
  PlcSheetSchemaMismatchError,
  QuizDriveService,
} from '@/utils/quizDriveService';
import { getPlcTeammateEmails } from '@/utils/plc';
import { logError } from '@/utils/logError';
import {
  REOPEN_ENDED_REASON,
  canTeacherSubmit,
  isTabLockedOut,
} from '@/utils/quizTeacherSubmit';
import { resolveStudentTabWarningThreshold } from '@/utils/tabWarningThreshold';
import { getResponseDocKey, type ResponseDocKey } from '@/hooks/useQuizSession';
import { useDashboard } from '@/context/useDashboard';
import { useDialog } from '@/context/useDialog';
import {
  buildPinToNameMap,
  buildPinToExportNameMap,
  buildScoreboardTeams,
  canScoreResponse,
  getResponseScore,
  getResponseScoreBreakdown,
  getScoreSuffix,
  getEarnedPoints,
  isResponseAwaitingGrade,
  resolvePinName,
  selectPushableResponses,
} from '../utils/quizScoreboard';
import {
  resolveResponseDisplayName,
  resolveResponseExportName,
} from '../utils/resolveDisplayName';
import { useClickOutside } from '@/hooks/useClickOutside';
import { useAssignmentPseudonymsMulti } from '@/hooks/useAssignmentPseudonyms';
import { useLtiSessionNames } from '@/hooks/useLtiSessionNames';
import { ltiSectionsKey } from '@/utils/ltiSectionsKey';
import {
  SessionBadge,
  ScorePill,
  LaunchedBySubTag,
} from '@/components/common/sessionViews';
import { scoreColorClasses } from '@/utils/scoreColor';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { FreeResponseGrader } from './FreeResponseGrader';
import {
  StudentResultsSelectionContext,
  useStudentResultsSelection,
  useStudentResultsSelectionState,
  type StudentResultsActions,
} from './results/studentResultsSelection';
import {
  ResultsOverrideBadge,
  StudentResultsControl,
} from './results/StudentResultsControl';
import { StudentResultsBulkBar } from './results/StudentResultsBulkBar';
import { DrilldownNameList } from './results/DrilldownNameList';
import {
  ResultsDrillRow,
  ResultsSummaryCard,
  ScoreDistributionBars,
} from './results/ResultsHome';
import { SegmentedToggle } from './results/SegmentedToggle';
import {
  readStudentView,
  writeStudentView,
  type StudentView,
} from './results/studentViewPrefs';
import { FinalScoreRow } from './results/FinalScoreRow';
import { saveAttemptPolicy } from '@/hooks/gradebook/useGradebookColumnWrites';
import {
  DEFAULT_ATTEMPT_POLICY,
  type AttemptPolicy,
} from '@/utils/gradebook/gradebookCore';
import { useFinalScoreOverlay } from '@/hooks/gradebook/useFinalScoreOverlay';
import {
  applyFinalScoresToEntries,
  attemptPolicyApplies,
  finalPillPct,
  finalScoreFor,
  type FinalScoreOverlay,
} from '@/utils/gradebook/finalScoreOverlay';
import { quizLiveRaw } from '@/utils/gradebook/liveRawScores';
import {
  attemptAsResponse,
  hasEarlierAttempts,
  loadEveryAttempt,
  QuizAttemptSourceContext,
  useEveryQuizAttempt,
  useQuizResponseAttempts,
} from '@/hooks/useQuizResponseAttempts';
import { FinalScoreNote } from '@/components/gradebook/FinalScoreNote';
import { CountedChoicesPicker } from './results/CountedChoicesPicker';
import { saveCountedChoices } from '@/hooks/quizCountedChoicesWrite';
import { acceptFibAnswer } from '@/hooks/quizAcceptFibAnswer';
import { refreshRubricForSession } from '@/hooks/quizRubricRefresh';
import { languageDisplayLabel } from '@/utils/languageDisplayLabel';
import { overAnsweredResponseSections } from '@/utils/quizSections';
import {
  countedChoiceSections,
  type SaveCountedChoices,
} from '@/utils/quizCountedChoices';
import { StudentAnswerLine } from './results/StudentAnswerLine';
import {
  UploadStudentAudioButton,
  type RenderUploadAudio,
} from './results/UploadStudentAudioButton';
import {
  questionTakesTeacherAudio,
  responseTakesTeacherAudio,
  TEACHER_AUDIO_UPLOAD_FEATURE,
} from '@/utils/teacherAudioUpload';
import {
  computeQuestionStats,
  makeQuestionGradeFn,
  type QuestionStat,
} from '@/utils/quizQuestionStats';
import {
  computeStudentDrilldown,
  type StudentQuestionLine,
} from '@/utils/quizStudentDrilldown';
import { selectRepresentativeAnswers } from '@/utils/answerTakeOrdering';
import {
  printStudentReport,
  type StudentReportTarget,
} from '@/utils/quizStudentReportPrint';
import { resolveRubricForResponse } from '@/utils/rubricOverrideResolution';
import {
  applyRubricEdit,
  rescoreRubricGrades,
  rubricConversionChanged,
  RubricSaveCancelled,
  RUBRIC_SCORES_FAILED,
  saveRubricThenRescore,
} from '@/utils/rubricPoints';
import { ResultsPrintModal } from './ResultsPrintModal';
import {
  computeQuestionDrilldowns,
  type DrilldownOrderingItemRow,
  type DrilldownStudent,
  type QuestionDrilldown,
} from '@/utils/quizQuestionDrilldown';
import { ordinal } from '@/utils/quizOrderingPlacement';
import { createDriveTakeUrlResolver } from '@/utils/quizMediaPlayback';
import {
  PAPER_CROP_CALLABLE,
  PAPER_WRITTEN_CALLABLES,
  createPaperCropResolver,
  type GetPaperWrittenCropRequest,
  type GetPaperWrittenCropResponse,
  type PaperWrittenActions,
} from '@/utils/paperCropFetch';
import { isPaperFibOwed, isPaperWrittenAnswer } from '@/utils/paperWritten';
import { usePaperPrivateAnswers } from '@/hooks/usePaperPrivateAnswers';
import { requestAndExchangeAuthCode } from '@/utils/googleOAuthRefresh';
import { deleteField, doc, updateDoc, FieldPath } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import { quizMaxPoints } from '@/utils/quizMaxPoints';
import { servedVersionLabels } from '@/utils/quizBalancedDeal';
import { reducedQuestionsLabel } from '@/utils/quizOverrideServing';
import {
  buildQuizClassroomGradeEntries,
  type ClassroomGradeEntry,
} from '@/utils/classroomGradePush';
import {
  awaitingSkippedNote,
  bucketLtiPushResults,
  formatLtiPushToast,
  ltiPushErrorMessage,
  type LtiPushGradesRequest,
  type LtiPushGradesData,
  LTI_PUSH_GRADES_CALL_OPTS,
} from '@/utils/ltiGradePush';
import {
  runClassroomGradePush,
  createToastGradePushHandlers,
  hasValidMaxPoints,
  MISSING_MAX_POINTS_MESSAGE,
  NOTHING_TO_PUSH_TOAST,
} from '@/utils/runClassroomGradePush';
import { requestClassroomTeacherToken } from '@/components/classroomAddon/gisOAuth';
import { getClassroomAttachments } from '@/utils/classroomAttachments';
import {
  QUIZ_SESSIONS_COLLECTION,
  RESPONSES_COLLECTION,
} from '@/hooks/useQuizSession';
import { Pencil } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_MASTERY_CUTOFFS } from '@/utils/learningTargets';
import {
  computeTargetStats,
  type QuizTargetStats,
} from '@/utils/quizTargetStats';
import {
  servedLocaleForResponse,
  type FibGradingContext,
  type LocalizedFibAnswers,
} from '@/utils/quizFibAnswers';
import { displayFibAnswer } from '@/utils/quizFibBlanks';
import { computeDokStats, quizHasDok } from '@/utils/quizDok';
import { explanationsForQuestion } from '@/utils/quizExplanations';
import { QuizTargetResults } from './QuizTargetResults';
import { useViewAsOutward, VIEW_AS_WRITES } from '@/hooks/useViewAsOutward';
import { useSchoologyToolColumnPush } from '@/hooks/useSchoologyToolColumnPush';
import { readLmsLink, schoologyLinkedTargets } from '@/utils/gradebook/lmsPush';
import { buildToolColumnGrades } from '@/utils/schoologyToolColumns';
import { ViewAsStudentButton } from '@/components/viewAs/ViewAsStudentButton';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { MODIFICATION_LEVELS_FEATURE } from '@/utils/quizModificationLevels';
import { ModificationLevelBadge } from './results/ModificationLevelBadge';
import { modificationLevelForResponse } from '@/utils/quizCalcResponse';
import { lastFirst } from '@/utils/studentName';
import { Checkbox } from '@/components/common/Checkbox';
import { SectionLabel } from '@/components/common/SectionLabel';

/**
 * Export-error banner state. Generic errors render as a plain message; a
 * schema mismatch carries the header arrays from PlcSheetSchemaMismatchError
 * so the banner can show *which* column drifted and offer a
 * "export to my own sheet instead" recovery without touching the
 * assignment doc's PLC exportUrl.
 */
type ExportErrorState =
  | { kind: 'generic'; message: string }
  | {
      kind: 'schemaMismatch';
      message: string;
      existingHeaders: string[];
      expectedHeaders: string[];
      /** Set after a successful recovery export — render an "Open My Sheet" link. */
      recoveryUrl?: string;
    };

/**
 * Translate a PLC schema-mismatch into a human-readable diff. Length drift
 * (new question added/removed in the lead's copy after the sheet was first
 * written) is the common case; a single-column rename is the second. Anything
 * else falls back to a generic message — the user still has the recovery
 * button.
 */
function buildSchemaMismatchMessage(
  existing: string[],
  expected: string[]
): string {
  if (existing.length !== expected.length) {
    return (
      `The shared sheet has ${existing.length} columns but your quiz produces ${expected.length}. ` +
      'The lead probably edited the quiz after the sheet was created — your local copy is out of sync.'
    );
  }
  const idx = existing.findIndex((cell, i) => cell !== expected[i]);
  if (idx === -1) {
    return 'The shared sheet and your quiz produce identical headers, but the schema check still failed.';
  }
  return (
    `Column ${idx + 1} differs: the shared sheet has "${existing[idx]}", your quiz produces "${expected[idx]}". ` +
    'The lead probably edited the quiz after the sheet was created.'
  );
}

interface QuizResultsProps {
  /** Assignment page (flag `assignment-page`): the Students / Results switch and ⋯ under the header. */
  pageViews?: React.ReactNode;
  quiz: QuizData;
  responses: QuizResponse[];
  config: QuizConfig;
  onBack: () => void;
  tabWarningsEnabled?: boolean;
  session?: import('@/types').QuizSession | null;
  /** Printed group stacks; a response scanned from one shows a Paper badge. */
  paperCopyBatchIds?: readonly string[];
  /**
   * Delete a single student response by its deterministic Firestore doc key
   * (falls back to `studentUid` for legacy docs written before keying moved
   * to `pin-{period}-{pin}`). The snapshot listener will remove the row and
   * all derived stats/exports will recompute automatically.
   */
  onDeleteResponse?: (responseKey: string) => Promise<void>;
  /**
   * Unlock a student's results-view lockout (triggered when the
   * `resultsTabWarnings` threshold was hit while viewing published results).
   * Decrements warnings by 1 and clears the lockout — one more tab-switch
   * after this re-locks them. Pass the response's deterministic doc key
   * (`getResponseDocKey(r)`), same key used by `onDeleteResponse`.
   */
  onUnlockResultsForStudent?: (responseKey: string) => Promise<void>;
  /** Sends one submitted student back into the live quiz with their answers kept. */
  onReopenStudent?: (responseKey: string) => Promise<void>;
  /** Unlocks a tab-locked student with the one-exit rule; when set, Reopen sends those students here. */
  onUnlockTabLockedStudent?: (responseKey: string) => Promise<void>;
  /** Turns in one unfinished student's saved answers. */
  onSubmitStudent?: (responseKey: string) => Promise<void>;
  /**
   * Called after the 404 stale-sheet recovery replaces a missing PLC sheet
   * with a fresh one. Lets the parent widget persist the new URL onto the
   * widget config and the active assignment doc so future exports don't
   * keep re-triggering the regenerate flow against the stale URL.
   */
  onPlcSheetUrlReplaced?: (newUrl: string) => Promise<void> | void;
  /** Saves a rubric edited from the grader's full rubric table. */
  onSaveRubric?: (rubric: import('@/types').Rubric) => Promise<void>;
  /** Attaches a rubric to a written question that has none, after assigning. */
  onAttachRubric?: (
    questionId: string,
    rubric: import('@/types').Rubric
  ) => Promise<void>;
  /**
   * Previously saved export URL for this assignment, read from the
   * `quiz_assignments` doc. When present, the Export button is replaced by
   * "Open Sheet" on mount so re-entering Results doesn't require re-exporting.
   */
  initialExportUrl?: string | null;
  /**
   * The PLC-mode export destination for the *active* assignment, sourced
   * from `assignment.plc.sheetUrl`. With per-assignment PLC sheets we can
   * no longer rely on `config.plcSheetUrl` (which used to mirror the
   * cached PLC-doc URL); each assignment has its own sheet and the
   * authoritative copy lives on the assignment doc. `config.plcSheetUrl`
   * is a fallback only when it matches one of the teacher's own PLC sheets.
   */
  plcSheetUrl?: string | null;
  /**
   * Persist a fresh export URL back to the assignment doc so it survives
   * QuizResults remounts (the parent remounts it on Results re-entry to
   * recompute aggregate stats) and full tab reloads.
   */
  onExportUrlSaved?: (url: string) => Promise<void> | void;
  /**
   * Response keys ALREADY exported to the linked sheet, read from the
   * assignment doc. Used by the UPDATE SHEET button to determine which
   * responses still need to be appended.
   */
  initialExportedResponseIds?: string[] | null;
  /**
   * Persist the latest set of exported response keys back to the assignment
   * doc so re-entering Results doesn't re-export rows that were already
   * appended. Accepts `ResponseDocKey[]` to enforce caller-side correctness
   * — the implementation re-casts to `string[]` at the Firestore write
   * boundary (the wire format hasn't changed).
   */
  onExportedResponseIdsSaved?: (
    ids: ResponseDocKey[],
    attempts?: Record<string, number>
  ) => Promise<void> | void;
  /** Finished attempts per key when the PLC sheet was last written. */
  initialExportedAttempts?: Record<string, number> | null;
  /**
   * Per-student rubric overrides from the active assignment doc
   * (`assignment.overridesBySourcedId`), passed through to the written-
   * response grader (M17 §5 C4). Undefined for assignments with no
   * individual targeting — grading is unaffected.
   */
  overridesBySourcedId?: Record<
    string,
    import('@/types').StudentOverride
  > | null;
  /** Translated FIB answer keys snapshotted on the assignment doc (PR4). */
  localizedFibAnswers?: LocalizedFibAnswers | null;
  /** Served locales graded with typo leniency. */
  lenientFibLocales?: readonly string[] | null;
  /** Per-student overrides keyed by pseudonym uid; names each student's served locale. */
  overridesByStudentUid?: Record<
    string,
    import('@/types').StudentOverride
  > | null;
  /** Write-once served language per uid; grades a de-targeted student's old work. */
  servedLanguageByStudentUid?: Record<string, string> | null;
  /** PLC page mount: question results show counts only, never student names (D24). */
  plcView?: boolean;
  /** Paper answer sheets are on for this teacher; the results print offers sheet reprints. */
  paperSheetsEnabled?: boolean;
  /** Dev harness: replaces the Firestore save of which answers count. */
  countedChoicesSaver?: SaveCountedChoices;
  /** Dev harness: replaces the Firestore write behind Accept. */
  fibAnswerAccepter?: AcceptFibAnswer;
  /** Opens the assignment's Publish results dialog; the footer button renders only when provided. */
  onPublishScores?: () => void;
  /** Per-student publishing handlers; the controls render only when provided. */
  studentResultsActions?: StudentResultsActions;
  /** Review results: points and ranking, with no grading, publishing or grade push (D27). */
  variant?: QuizWidgetKind;
  /** A paper session names no classes; its stack's classes decide the Schoology push. */
  paperRosterIds?: readonly string[];
}

/** Adds a typed answer to this assignment's fill-in-the-blank key. */
type AcceptFibAnswer = (questionId: string, answer: string) => Promise<void>;
const NAMES_LOADING_TITLE = 'Loading student names…';

const HIDE_NAMES_KEY = 'spartboard.quizResults.hideNames';

const readHideNames = (uid: string | undefined): boolean => {
  try {
    return localStorage.getItem(`${HIDE_NAMES_KEY}.${uid ?? 'anon'}`) === '1';
  } catch {
    return false;
  }
};

const writeHideNames = (uid: string | undefined, on: boolean): void => {
  try {
    localStorage.setItem(`${HIDE_NAMES_KEY}.${uid ?? 'anon'}`, on ? '1' : '0');
  } catch {
    // Storage blocked: the toggle still works for this visit.
  }
};

const responseDocKeyString = (r: QuizResponse): string => getResponseDocKey(r);

type GraderTarget = {
  questionId: string;
  responseKey: string;
  /** An earlier attempt's number; grades then go to its saved copy. */
  attempt?: number;
};

export const QuizResults: React.FC<QuizResultsProps> = (props) => {
  const selection = useStudentResultsSelectionState();
  return (
    <StudentResultsSelectionContext.Provider
      value={props.studentResultsActions ? selection : null}
    >
      <QuizResultsContent {...props} />
    </StudentResultsSelectionContext.Provider>
  );
};

const QuizResultsContent: React.FC<QuizResultsProps> = ({
  paperCopyBatchIds,
  paperRosterIds,
  quiz,
  responses: rawResponses,
  config,
  onBack,
  pageViews,
  tabWarningsEnabled,
  session,
  onDeleteResponse,
  onUnlockResultsForStudent,
  onReopenStudent,
  onUnlockTabLockedStudent,
  onSubmitStudent,
  onPlcSheetUrlReplaced,
  onSaveRubric,
  onAttachRubric,
  initialExportUrl,
  plcSheetUrl: assignmentPlcSheetUrl,
  onExportUrlSaved,
  initialExportedResponseIds,
  initialExportedAttempts,
  onExportedResponseIdsSaved,
  overridesBySourcedId,
  localizedFibAnswers = null,
  lenientFibLocales = null,
  overridesByStudentUid = null,
  servedLanguageByStudentUid = null,
  plcView = false,
  paperSheetsEnabled = false,
  studentResultsActions,
  onPublishScores,
  countedChoicesSaver,
  fibAnswerAccepter,
  variant = 'quiz',
}) => {
  const outward = useViewAsOutward();
  const isReview = variant === 'review';
  const isGame = isGameSession(session);
  const { activeDashboard, updateWidget, addWidget, addToast, rosters } =
    useDashboard();
  const fibGrading = useMemo<FibGradingContext>(
    () => ({
      answers: localizedFibAnswers,
      lenientLocales: lenientFibLocales,
      overridesByStudentUid,
      overridesBySourcedId,
      servedLanguageByStudentUid,
      sessionMode: session?.sessionMode,
      extraPickScoring: session?.extraPickScoring === true,
    }),
    [
      localizedFibAnswers,
      lenientFibLocales,
      overridesByStudentUid,
      overridesBySourcedId,
      servedLanguageByStudentUid,
      session?.sessionMode,
      session?.extraPickScoring,
    ]
  );
  const {
    ensureGoogleScope,
    user,
    orgId,
    canAccessFeature,
    isExternalUser,
    googleAccessToken,
    refreshGoogleToken,
    canAccessQuizMediaResponse,
    quizGraderMode,
    quizGraderAutoAdvance,
    updateAccountPreferences,
  } = useAuth();
  const { t } = useTranslation();
  const { showConfirm } = useDialog();
  const { plcs, clearPlcSharedSheetUrl, setPlcSharedSheetUrl } = usePlcs();
  const liveLogByKey = useQuizLiveLog(
    canAccessFeature(QUIZ_LIVE_VIEW_FEATURE) &&
      !!session &&
      user?.uid === session.teacherUid
      ? session
      : null
  );
  const normingEnabled = !!session?.plcId && !!session.syncGroupId;
  const myNormingFlags = useMyNormingFlags(
    user?.uid,
    session?.id,
    normingEnabled
  );
  const normingLabels = normingEnabled
    ? plcs.find((p) => p.id === session?.plcId)?.normingLevelLabels
    : undefined;
  const finalOverlay = useFinalScoreOverlay({
    kind: 'quiz',
    sessionId: session?.id,
    teacherUid: session?.teacherUid,
    dueAt: session?.dueAt,
    closeAt: session?.closeAt,
  });
  const [overlayNow] = useState(() => Date.now());
  // The picked Final score shows at once; the column listener then confirms it.
  const [pickedPolicy, setPickedPolicy] = useState<{
    sessionId: string;
    policy: AttemptPolicy;
  } | null>(null);
  const savedPolicy =
    finalOverlay?.column?.attemptPolicy ?? DEFAULT_ATTEMPT_POLICY;
  // Once the listener shows the pick, the saved value leads again (a Gradebook edit included).
  if (
    pickedPolicy &&
    finalOverlay?.column?.attemptPolicy === pickedPolicy.policy
  )
    setPickedPolicy(null);
  const shownPolicy =
    pickedPolicy && pickedPolicy.sessionId === session?.id
      ? pickedPolicy.policy
      : savedPolicy;
  const hasRetakes = useMemo(
    () =>
      [...(finalOverlay?.attempts?.values() ?? [])].some((a) => a.length > 1),
    [finalOverlay]
  );
  const showFinalScoreRow =
    !!finalOverlay &&
    !!session &&
    !isReview &&
    !isGame &&
    !plcView &&
    ((session.attemptLimit ?? null) !== 1 || hasRetakes);
  const changeFinalScore = async (policy: AttemptPolicy) => {
    if (!user?.uid || !session?.id || policy === shownPolicy || outward.locked)
      return;
    const sessionId = session.id;
    setPickedPolicy({ sessionId, policy });
    try {
      await saveAttemptPolicy(user.uid, sessionId, 'quiz', policy);
    } catch (err) {
      logError('QuizResults.finalScore', err, { sessionId });
      setPickedPolicy((cur) => (cur?.policy === policy ? null : cur));
      addToast("Couldn't save the final score. Try again.", 'error');
    }
  };
  // The Final score percent for a student whose latest attempt doesn't count alone.
  const finalPctFor = useCallback(
    (r: QuizResponse): number | null => {
      if (!finalOverlay || !r.studentUid || isGame) return null;
      if (!attemptPolicyApplies(finalOverlay, r.studentUid)) return null;
      const final = finalScoreFor(
        finalOverlay,
        r.studentUid,
        quizLiveRaw(
          r,
          quiz.questions,
          fibGrading,
          session?.paperWrittenQuestionIds
        ),
        overlayNow
      );
      return final.status === 'scored' &&
        final.source === 'raw' &&
        final.pct !== null
        ? Math.round(final.pct)
        : null;
    },
    [finalOverlay, isGame, quiz.questions, fibGrading, session, overlayNow]
  );
  const withFinalScores = (
    entries: ClassroomGradeEntry[],
    maxPoints: number
  ): ClassroomGradeEntry[] => {
    if (!finalOverlay) return entries;
    const byUid = new Map(completed.map((r) => [r.studentUid, r]));
    return applyFinalScoresToEntries(
      entries,
      maxPoints,
      finalOverlay,
      (uid) => {
        const r = byUid.get(uid);
        return r
          ? quizLiveRaw(
              r,
              quiz.questions,
              fibGrading,
              session?.paperWrittenQuestionIds
            )
          : null;
      },
      // eslint-disable-next-line react-hooks/purity -- called from export handlers, not during render
      Date.now()
    );
  };
  const [exporting, setExporting] = useState(false);
  const [pushingGrades, setPushingGrades] = useState(false);
  const [pushingSchoologyGrades, setPushingSchoologyGrades] = useState(false);
  const [exportUrl, setExportUrl] = useState<string | null>(
    initialExportUrl ?? null
  );
  // Sync from the prop when the parent hydrates assignments after mount —
  // e.g. a hard reload where `assignments` is briefly empty before Firestore
  // populates it, so `initialExportUrl` starts null and transitions to a real
  // URL. Uses the "adjusting state while rendering" pattern so the button
  // swap ("EXPORT" → "OPEN SHEET") happens in the same commit as the prop
  // change, without an extra render pass from useEffect.
  const [lastInitialExportUrl, setLastInitialExportUrl] = useState<
    string | null | undefined
  >(initialExportUrl);
  if (initialExportUrl !== lastInitialExportUrl) {
    setLastInitialExportUrl(initialExportUrl);
    setExportUrl(initialExportUrl ?? null);
  }
  // Internally we use the ResponseDocKey brand to enforce that callers
  // never confuse a raw `string` with a response-doc key. The wire format
  // (initialExportedResponseIds prop / Firestore `exportedResponseIds`)
  // stays `string[]` for backwards compatibility — the cast happens at the
  // boundary on read; the persist callback (`onExportedResponseIdsSaved`)
  // accepts `ResponseDocKey[]` so the implementation can re-cast for
  // Firestore.
  const [exportedResponseIds, setExportedResponseIds] = useState<
    ResponseDocKey[]
  >((initialExportedResponseIds ?? []) as ResponseDocKey[]);
  const [lastInitialExportedResponseIds, setLastInitialExportedResponseIds] =
    useState<string[] | null | undefined>(initialExportedResponseIds);
  if (initialExportedResponseIds !== lastInitialExportedResponseIds) {
    setLastInitialExportedResponseIds(initialExportedResponseIds);
    setExportedResponseIds(
      (initialExportedResponseIds ?? []) as ResponseDocKey[]
    );
  }
  const [exportedAttempts, setExportedAttempts] = useState(
    initialExportedAttempts ?? null
  );
  const [lastInitialExportedAttempts, setLastInitialExportedAttempts] =
    useState(initialExportedAttempts);
  if (initialExportedAttempts !== lastInitialExportedAttempts) {
    setLastInitialExportedAttempts(initialExportedAttempts);
    setExportedAttempts(initialExportedAttempts ?? null);
  }
  const [updatingSheet, setUpdatingSheet] = useState(false);
  const [exportError, setExportError] = useState<ExportErrorState | null>(null);
  const [showGrader, setShowGrader] = useState(false);
  const [graderTarget, setGraderTarget] = useState<GraderTarget | undefined>();
  const [hideNames, setHideNames] = useState(() => readHideNames(user?.uid));
  const toggleHideNames = () => {
    const next = !hideNames;
    setHideNames(next);
    writeHideNames(user?.uid, next);
  };
  const [studentView, setStudentView] = useState(() =>
    readStudentView(user?.uid)
  );
  const changeStudentView = (next: StudentView) => {
    setStudentView(next);
    writeStudentView(user?.uid, next);
  };
  const levelsOn = canAccessFeature(MODIFICATION_LEVELS_FEATURE);
  const selection = useStudentResultsSelection();
  // In-widget screen navigation, mirroring the live monitor's calm-default
  // shell: a summary home face with drill-down screens instead of tabs.
  const [screen, setScreen] = useState<
    'home' | 'questions' | 'targets' | 'students'
  >('home');
  const [showScoreboardPrompt, setShowScoreboardPrompt] = useState(false);
  const scoreboardPromptRef = useRef<HTMLDivElement>(null);

  // Close popup on click-outside or Escape
  const closeScoreboardPrompt = useCallback(() => {
    setShowScoreboardPrompt(false);
  }, [setShowScoreboardPrompt]);
  useClickOutside(scoreboardPromptRef, closeScoreboardPrompt);
  useEffect(() => {
    if (!showScoreboardPrompt) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowScoreboardPrompt(false);
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [showScoreboardPrompt]);

  // Legacy fallback: map classlinkClassId / testClassId → roster name
  // (= period name) so we can resolve a class period for SSO responses
  // that lack `classPeriod` directly. New responses already carry
  // `classPeriod` because `joinQuizSession` reads it off
  // `session.classPeriodByClassId` at SSO join time and writes it
  // alongside `classId`. This map only rescues IN-FLIGHT responses that
  // joined before that fix shipped — and then only when the teacher's
  // rosters still resolve.
  const classIdToPeriodName = useMemo(() => {
    const map = new Map<string, string>();
    for (const roster of rosters) {
      if (roster.classlinkClassId) {
        map.set(roster.classlinkClassId, roster.name);
      }
      if (roster.testClassId) {
        map.set(roster.testClassId, roster.name);
      }
    }
    return map;
  }, [rosters]);

  // Enriched view of responses: every row has `classPeriod` populated when
  // either (a) the student picked one at join time, or (b) we can resolve
  // their `classId` claim back to a roster name on the teacher side. Used
  // for the period filter, the export, and every downstream tab — keeping
  // SSO students visible in the period dropdown and in the "Class Period"
  // column of the shared sheet.
  const responses = useMemo(() => {
    return rawResponses.map((r) => {
      if (r.classPeriod) return r;
      if (r.classId) {
        const resolved = classIdToPeriodName.get(r.classId);
        if (resolved) return { ...r, classPeriod: resolved };
      }
      return r;
    });
  }, [rawResponses, classIdToPeriodName]);
  const paperPrivate = usePaperPrivateAnswers(
    session?.id,
    responses,
    showGrader
  );

  const completed = responses.filter((r) => r.status === 'completed');

  const resolvedPeriods = useMemo(
    () => config.periodNames ?? (config.periodName ? [config.periodName] : []),
    [config.periodNames, config.periodName]
  );
  const pinToName = useMemo(
    () => buildPinToNameMap(rosters, resolvedPeriods),
    [rosters, resolvedPeriods]
  );

  // ClassLink name resolution — pulls names for every classId the session
  // targets, so multi-class assignments resolve names for students from
  // every targeted period (not just `classIds[0]`). The fallback to
  // `[session.classId]` keeps single-class sessions working. For legacy
  // code+PIN sessions both maps are empty and pinToName handles display.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization -- deps on classIds/classId keep the array stable across session updates
  const sessionClassIds = useMemo(() => {
    if (session?.classIds && session.classIds.length > 0)
      return session.classIds;
    return session?.classId ? [session.classId] : [];
  }, [session?.classIds, session?.classId]);
  const {
    byStudentUid: classLinkNames,
    targetRefKeyByStudentUid,
    loading: namesLoading,
  } = useAssignmentPseudonymsMulti(session?.id ?? null, sessionClassIds, orgId);
  // Schoology LTI students aren't in any ClassLink roster — resolve their names
  // on-read via NRPS and merge in (ClassLink wins on the rare uid collision).
  // Gated on `ltiNrps` so non-LTI sessions never make the call.
  const ltiNames = useLtiSessionNames(
    session?.id ?? null,
    session?.ltiNrps === true,
    'quiz',
    ltiSectionsKey(session)
  );
  const byStudentUid = useMemo(() => {
    if (ltiNames.size === 0) return classLinkNames;
    const merged = new Map(classLinkNames);
    for (const [uid, name] of ltiNames) {
      if (!merged.has(uid)) merged.set(uid, name);
    }
    return merged;
  }, [classLinkNames, ltiNames]);
  const exportPinToName = useMemo(
    () => buildPinToExportNameMap(rosters, resolvedPeriods),
    [rosters, resolvedPeriods]
  );
  const hasNames = Object.keys(pinToName).length > 0;
  const resolveTargetExportName = useCallback(
    (response: QuizResponse) =>
      resolveResponseExportName(response, exportPinToName, byStudentUid),
    [exportPinToName, byStudentUid]
  );

  // Whether the underlying quiz contains any manual-grade question
  // types. Used to surface the "Grade Written" entry-point only when
  // it's actually useful.
  const hasWrittenQuestions = useMemo(
    () =>
      quiz.questions.some((q) => isFreeResponseType(q.type)) ||
      rawResponses.some((r) => r.answers?.some((a) => isPaperFibOwed(a))),
    [quiz.questions, rawResponses]
  );
  // D16: the grader also lists auto-scored answers, so any score can be overridden.
  const overrideAutoScores = canAccessFeature('quiz-roster-grading');

  // Hidden, not disabled, when the fail-closed gate is off or the session was
  // assigned by a client that never enabled media responses.
  const showMediaGrading =
    canAccessQuizMediaResponse() &&
    session?.mediaResponseEnabled === true &&
    quiz.questions.some((q) => !!q.recording);

  const resolveTakeUrl = useMemo(
    () =>
      createDriveTakeUrlResolver({
        getToken: () => googleAccessToken,
        refreshToken: refreshGoogleToken,
      }),
    [googleAccessToken, refreshGoogleToken]
  );

  const resolvePaperCrop = useMemo(
    () =>
      createPaperCropResolver({
        resolveDriveFile: resolveTakeUrl,
        callCrop: async (req) =>
          (
            await httpsCallable<
              GetPaperWrittenCropRequest,
              GetPaperWrittenCropResponse
            >(
              functions,
              PAPER_CROP_CALLABLE
            )(req)
          ).data,
      }),
    [resolveTakeUrl]
  );

  const paperActions = useMemo<PaperWrittenActions>(() => {
    const call =
      <Req, Res>(name: string) =>
      async (req: Req): Promise<Res> =>
        (await httpsCallable<Req, Res>(functions, name)(req)).data;
    return {
      updateTranscript: call(PAPER_WRITTEN_CALLABLES.updateTranscript),
      applyNewerScan: call(PAPER_WRITTEN_CALLABLES.applyNewerScan),
      transcribeBlank: call(PAPER_WRITTEN_CALLABLES.transcribeBlank),
      retry: call(PAPER_WRITTEN_CALLABLES.retry),
    };
  }, []);

  const connectDrive = useCallback(async () => {
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as
      string | undefined;
    if (!clientId) {
      addToast('Google Drive sign-in is not configured.', 'error');
      return;
    }
    const outcome = await requestAndExchangeAuthCode(
      clientId,
      user?.email ?? undefined
    );
    if (outcome.kind === 'success') {
      addToast('Google Drive connected.', 'success');
    } else if (outcome.kind !== 'cancelled') {
      addToast('Could not connect Google Drive.', 'error');
    }
  }, [addToast, user?.email]);

  // Build a display-name lookup keyed by the response's deterministic
  // doc key so the grader can show a real student name in its header
  // rather than the raw uid/pin.
  // The grader lists students "Last, First", like the exports.
  const graderNameByResponseKey = useMemo(() => {
    const m = new Map<string, string>();
    responses.forEach((r) => {
      const key = r._responseKey ?? r.studentUid;
      if (!key) return;
      const name = resolveTargetExportName(r);
      if (name) m.set(key, name);
    });
    return m;
  }, [responses, resolveTargetExportName]);

  // Only the assigning teacher's Drive holds student audio, so only they upload for a student.
  const canUploadStudentAudio =
    canAccessFeature(TEACHER_AUDIO_UPLOAD_FEATURE) &&
    showMediaGrading &&
    !plcView &&
    !isReview &&
    !!session &&
    !!user?.uid &&
    user.uid === session.teacherUid;
  const renderUploadAudio = useMemo<RenderUploadAudio | undefined>(() => {
    if (!canUploadStudentAudio || !session) return undefined;
    const byKey = new Map(
      responses.map((r) => [getResponseDocKey(r) as string, r])
    );
    const questionById = new Map(quiz.questions.map((q) => [q.id, q]));
    const RenderUpload: RenderUploadAudio = (args) => {
      const response = byKey.get(args.responseKey);
      const question = questionById.get(args.questionId);
      if (
        !response ||
        !questionTakesTeacherAudio(question) ||
        !responseTakesTeacherAudio(response, session.status)
      )
        return null;
      return (
        <UploadStudentAudioButton
          key={`${args.responseKey}::${args.questionId}`}
          sessionId={session.id}
          quizTitle={quiz.title}
          responseKey={args.responseKey}
          questionId={args.questionId}
          questionNumber={args.questionNumber}
          studentName={graderNameByResponseKey.get(args.responseKey) ?? ''}
          addToast={addToast}
          expect={{
            completedAttempts: response.completedAttempts ?? 0,
            sessionEnded: session.status === 'ended',
          }}
          variant={args.variant}
          style={args.style}
          iconStyle={args.iconStyle}
        />
      );
    };
    return RenderUpload;
  }, [
    canUploadStudentAudio,
    session,
    responses,
    quiz.questions,
    quiz.title,
    graderNameByResponseKey,
    addToast,
  ]);

  // Save a manual grade for a single response/question pair. Uses
  // Firestore's dotted-field-path syntax so concurrent grades on
  // different questions of the same response don't clobber each other
  // (which would happen if we read-modify-wrote the whole `grading`
  // map). Field-path updates merge atomically at the map-key level on
  // the server.
  const saveWrittenGrade = useCallback(
    async (
      responseKey: string,
      gradingKeyStr: string,
      grade: import('@/types').WrittenAnswerGrade
    ) => {
      const sessionId = session?.id;
      if (!sessionId) {
        throw new Error(
          'Cannot save grade: no active session in scope. Reopen the quiz results and try again.'
        );
      }
      const ref = doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        responseKey
      );
      // FieldPath, not dot notation: a composite `qid::addendum` key is not a
      // parseable dotted path. Still merges this one map key only.
      await updateDoc(ref, new FieldPath('grading', gradingKeyStr), grade);
    },
    [session?.id]
  );

  // Students graded at a level take its new points; typed overrides keep theirs.
  const saveRubricAndRescore = onSaveRubric
    ? async (rubric: import('@/types').Rubric) => {
        const { before, questions: edited } = applyRubricEdit(
          quiz.questions,
          rubric
        );
        // A new Total points or Scale recalculates graded answers, so the teacher confirms first (D8).
        if (before && rubricConversionChanged(before, rubric)) {
          const count = responses.filter(
            (r) =>
              r.grading &&
              rescoreRubricGrades(before, rubric, r.grading).length > 0
          ).length;
          if (
            count > 0 &&
            !(await showConfirm(
              `This change will recalculate the score for ${count} student${count === 1 ? '' : 's'}. Send grades again if they were already sent.`,
              {
                title: 'Recalculate scores?',
                variant: 'warning',
                confirmLabel: 'Recalculate',
              }
            ))
          )
            throw new RubricSaveCancelled();
        }
        await saveRubricThenRescore(
          () => onSaveRubric(rubric),
          async () => {
            if (!before || !session || user?.uid !== session.teacherUid) return;
            // Served questions, the server key and saved scores follow the new total.
            await refreshRubricForSession({
              sessionId: session.id,
              rubric,
              before,
              quiz: { ...quiz, questions: edited },
            }).catch(() => {
              throw new Error(RUBRIC_SCORES_FAILED);
            });
          }
        );
      }
    : undefined;

  // Only the session's teacher picks which answers count; the pick re-scores a scored response.
  const saveCountedChoicesFor = useMemo<SaveCountedChoices | undefined>(() => {
    const sessionId = session?.id;
    if (
      !sessionId ||
      plcView ||
      isReview ||
      !user?.uid ||
      user.uid !== session?.teacherUid ||
      !session.sections?.some((s) => s.chooseCount)
    ) {
      return undefined;
    }
    return (
      countedChoicesSaver ??
      ((responseKey, sectionId, picked) =>
        saveCountedChoices({ sessionId, responseKey, sectionId, picked, quiz }))
    );
  }, [session, plcView, isReview, user?.uid, quiz, countedChoicesSaver]);

  // Only the session's teacher accepts an answer; it joins this assignment's key and re-scores.
  const viewerUid = user?.uid;
  const acceptFibAnswerFor = useMemo<AcceptFibAnswer | undefined>(() => {
    const sessionId = session?.id;
    if (
      !sessionId ||
      plcView ||
      isReview ||
      !viewerUid ||
      viewerUid !== session?.teacherUid
    )
      return undefined;
    return (
      fibAnswerAccepter ??
      ((questionId, answer) =>
        acceptFibAnswer({ sessionId, questionId, answer, quiz }))
    );
  }, [session, plcView, isReview, viewerUid, quiz, fibAnswerAccepter]);

  // Same teacher-owner path as the grade write; a dotted path keeps the other hashes.
  const saveBackTranslation = useCallback(
    async (
      responseKey: string,
      hash: string,
      entry: import('@/types').QuizResponseBackTranslation
    ) => {
      const sessionId = session?.id;
      if (!sessionId) {
        throw new Error(
          'Cannot save translation: no active session in scope. Reopen the quiz results and try again.'
        );
      }
      const ref = doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        responseKey
      );
      await updateDoc(ref, { [`backTranslations.${hash}`]: entry });
    },
    [session?.id]
  );

  // Undo path for the media grader: removing the key returns the slot to
  // "still owed a grade" — writing an empty grade would read as a real 0.
  const clearWrittenGrade = useCallback(
    async (responseKey: string, gradingKeyStr: string) => {
      const sessionId = session?.id;
      if (!sessionId) {
        throw new Error(
          'Cannot clear grade: no active session in scope. Reopen the quiz results and try again.'
        );
      }
      const ref = doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        responseKey
      );
      await updateDoc(
        ref,
        new FieldPath('grading', gradingKeyStr),
        deleteField()
      );
    },
    [session?.id]
  );

  // The grader lists every attempt; a grade on an earlier one goes to its saved copy.
  const graderAttempts = useEveryQuizAttempt(
    session?.id,
    responses,
    responseDocKeyString,
    showGrader,
    session?.sections
  );
  const attemptGradeRef = (responseKey: string, attempt: number) => {
    if (!session?.id) {
      throw new Error('Cannot save grade: no attempt in scope.');
    }
    return doc(
      db,
      QUIZ_SESSIONS_COLLECTION,
      session.id,
      RESPONSES_COLLECTION,
      responseKey,
      'attempts',
      String(attempt)
    );
  };
  const saveGraderGrade = async (
    responseKey: string,
    gradingKeyStr: string,
    grade: import('@/types').WrittenAnswerGrade,
    attempt?: number
  ) => {
    if (attempt === undefined) {
      return saveWrittenGrade(responseKey, gradingKeyStr, grade);
    }
    await updateDoc(
      attemptGradeRef(responseKey, attempt),
      new FieldPath('grading', gradingKeyStr),
      grade
    );
  };
  const clearGraderGrade = async (
    responseKey: string,
    gradingKeyStr: string,
    attempt?: number
  ) => {
    if (attempt === undefined) {
      return clearWrittenGrade(responseKey, gradingKeyStr);
    }
    await updateDoc(
      attemptGradeRef(responseKey, attempt),
      new FieldPath('grading', gradingKeyStr),
      deleteField()
    );
  };

  // Per-period filtering — uses classPeriod set on each response at join time.
  const [periodFilter, setPeriodFilter] = useState<string>('all');
  const availablePeriods = useMemo(() => {
    const periods = new Set<string>();
    for (const r of responses) {
      if (r.classPeriod) periods.add(r.classPeriod);
    }
    return Array.from(periods).sort();
  }, [responses]);

  const filteredResponses = useMemo(
    () =>
      periodFilter === 'all'
        ? responses
        : responses.filter((r) => r.classPeriod === periodFilter),
    [responses, periodFilter]
  );
  const filteredCompleted = useMemo(
    () => filteredResponses.filter((r) => isResultsFinished(r, session)),
    [filteredResponses, session]
  );
  // Only average responses we can actually score. A completed response that
  // can't be graded yet (answer key not loaded, or question-id drift) would
  // otherwise contribute a phantom 0 and drag the class average down — see
  // `canScoreResponse`.
  const filteredScoreable = useMemo(
    () =>
      filteredCompleted.filter((r) =>
        canShowResultsScore(r, quiz.questions, session)
      ),
    [filteredCompleted, quiz.questions, session]
  );
  // Ungraded answers leave each score; a student with nothing graded yet sits out.
  const {
    average: filteredAvgScore,
    provisional: avgIsProvisional,
    skipped: avgSkippedAwaiting,
  } = useMemo(
    () =>
      classAverage(
        filteredScoreable,
        quiz.questions,
        session,
        fibGrading,
        finalPctFor
      ),
    [filteredScoreable, quiz.questions, session, fibGrading, finalPctFor]
  );
  const firstTryAccuracy = useMemo(
    () => (isGame ? classFirstTryAccuracy(filteredCompleted) : null),
    [isGame, filteredCompleted]
  );
  const ranking = useMemo(
    () =>
      isReview
        ? buildReviewRanking(
            filteredResponses,
            quiz.questions,
            session,
            fibGrading
          )
        : [],
    [isReview, filteredResponses, quiz.questions, session, fibGrading]
  );
  // A game's `answers` hold only each student's first attempt (D25).
  const questionsLabel = isGame ? 'First-attempt results' : 'Question results';
  const targetStats = useMemo(
    () =>
      computeTargetStats(
        quiz.questions,
        filteredResponses,
        DEFAULT_MASTERY_CUTOFFS,
        fibGrading
      ),
    [quiz.questions, filteredResponses, fibGrading]
  );
  // A quiz can contain tagged pool questions that no attempt happened to
  // draw. Keep the drill-down hidden until at least one tagged question was
  // genuinely served in the current period filter.
  const hasTargetResults = targetStats.targets.some(
    (row) => row.servedCount > 0
  );
  // The Group by switch and DOK rows exist only when a question has a DOK level.
  const dokOn = quizHasDok(quiz.questions);
  const [groupByChoice, setGroupByChoice] = useState<'target' | 'dok'>(
    'target'
  );
  const dokStats = useMemo(
    () =>
      dokOn
        ? computeDokStats(
            quiz.questions,
            filteredResponses,
            DEFAULT_MASTERY_CUTOFFS,
            fibGrading
          )
        : null,
    [dokOn, quiz.questions, filteredResponses, fibGrading]
  );
  const hasDokResults =
    dokStats?.targets.some((row) => row.servedCount > 0) ?? false;
  const hasTargetsScreen = hasTargetResults || hasDokResults;
  const groupBy: 'target' | 'dok' =
    dokStats && hasDokResults && (groupByChoice === 'dok' || !hasTargetResults)
      ? 'dok'
      : 'target';
  const shownTargetStats =
    groupBy === 'dok' && dokStats ? dokStats : targetStats;
  const resolveTargetStudentName = useCallback(
    (response: QuizResponse) =>
      resolveResponseDisplayName(response, pinToName, byStudentUid),
    [pinToName, byStudentUid]
  );

  // Numbered by real name across every period, so "Student 3" is the same student on every screen.
  const maskedNameByResponseKey = useMemo(() => {
    const rows = responses.map((r) => ({
      key: getResponseDocKey(r),
      name: resolveResponseDisplayName(r, pinToName, byStudentUid),
    }));
    rows.sort(
      (a, b) =>
        a.name.localeCompare(b.name) ||
        (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
    );
    return new Map(rows.map((row, i) => [row.key, `Student ${i + 1}`]));
  }, [responses, pinToName, byStudentUid]);
  const resolveShownName = useCallback(
    (response: QuizResponse) =>
      hideNames
        ? (maskedNameByResponseKey.get(getResponseDocKey(response)) ??
          'Student')
        : resolveResponseDisplayName(response, pinToName, byStudentUid),
    [hideNames, maskedNameByResponseKey, pinToName, byStudentUid]
  );

  // Every drill-down name renders through here, so a names mask has one place to hook in.
  const formatStudentName = useCallback(
    (student: DrilldownStudent) =>
      hideNames
        ? (maskedNameByResponseKey.get(student.responseKey) ?? 'Student')
        : student.name,
    [hideNames, maskedNameByResponseKey]
  );

  // Group actions feed the Students screen's bulk bar (D20).
  const handleSelectStudents = useMemo(
    () =>
      selection && studentResultsActions && !plcView
        ? (keys: string[]) => {
            // The bar acts on exactly this group.
            selection.setSelection(keys);
            setScreen('students');
          }
        : undefined,
    [selection, studentResultsActions, plcView, setScreen]
  );

  // The Students screen's open row, lifted so item analysis can jump to a student.
  const [expandedStudentKey, setExpandedStudentKey] = useState<string | null>(
    null
  );
  const [focusStudentKey, setFocusStudentKey] = useState<string | null>(null);
  const handleOpenStudent = useMemo(
    () =>
      !plcView
        ? (responseKey: string) => {
            setExpandedStudentKey(responseKey);
            setFocusStudentKey(responseKey);
            setScreen('students');
          }
        : undefined,
    [plcView, setScreen]
  );

  // Printing to hand back (docs/plans/shipped/QUIZ_RESULTS_PRINT.md); never for PLC teammates (D7).
  const canPrintResults = !plcView && !isReview;

  const handleReopenStudents = async (keys: string[]): Promise<boolean> => {
    if (!onReopenStudent) return false;
    const wanted = new Set(keys);
    const done = responses
      .filter(
        (r) => wanted.has(getResponseDocKey(r)) && r.status === 'completed'
      )
      .map((r) => getResponseDocKey(r) as string);
    if (done.length === 0) return false;
    const label = `${done.length} student${done.length === 1 ? '' : 's'}`;
    const ok = await showConfirm(
      `Reopen the quiz for ${label}? They keep their answers, can change them and submit again. Their score is cleared until they do.`,
      { title: 'Reopen for selected students', confirmLabel: 'Reopen' }
    );
    if (!ok) return false;
    const tabLocked = new Set(
      onUnlockTabLockedStudent
        ? responses
            .filter((r) =>
              isTabLockedOut(
                r,
                resolveStudentTabWarningThreshold(
                  session?.tabWarningThreshold,
                  r.studentUid,
                  overridesBySourcedId,
                  targetRefKeyByStudentUid
                )
              )
            )
            .map((r) => getResponseDocKey(r) as string)
        : []
    );
    // Each reopen is its own small batch, so run them side by side.
    const outcomes = await Promise.allSettled(
      done.map((key) =>
        tabLocked.has(key) && onUnlockTabLockedStudent
          ? onUnlockTabLockedStudent(key)
          : onReopenStudent(key)
      )
    );
    const failed = outcomes.filter((o) => {
      if (o.status === 'fulfilled') return false;
      logError('QuizResults.reopenStudent', o.reason);
      return true;
    }).length;
    const reopened = done.length - failed;
    if (failed > 0) {
      addToast(
        `Reopened for ${reopened} of ${done.length}. Try the rest again.`,
        'error'
      );
      return false;
    }
    addToast(`Reopened for ${label}.`, 'success');
    return true;
  };
  const handleSubmitStudents = async (keys: string[]): Promise<boolean> => {
    if (!onSubmitStudent) return false;
    const wanted = new Set(keys);
    const open = responses
      .filter((r) => wanted.has(getResponseDocKey(r)) && canTeacherSubmit(r))
      .map((r) => getResponseDocKey(r) as string);
    if (open.length === 0) return false;
    const label = `${open.length} student${open.length === 1 ? '' : 's'}`;
    const ok = await showConfirm(
      `Submit the quiz for ${label}? Responses may be incomplete.`,
      { title: 'Submit for selected students', confirmLabel: 'Submit' }
    );
    if (!ok) return false;
    const outcomes = await Promise.allSettled(
      open.map((key) => onSubmitStudent(key))
    );
    const failed = outcomes.filter((o) => {
      if (o.status === 'fulfilled') return false;
      logError('QuizResults.submitStudent', o.reason);
      return true;
    }).length;
    if (failed > 0) {
      addToast(
        `Submitted for ${open.length - failed} of ${open.length}. Try the rest again.`,
        'error'
      );
      return false;
    }
    addToast(`Submitted for ${label}.`, 'success');
    return true;
  };
  const reopenBlockedReason =
    session?.status === 'ended' ? REOPEN_ENDED_REASON : null;
  const [printSelection, setPrintSelection] = useState<
    readonly string[] | null | undefined
  >(undefined);
  const openPrint = useCallback(
    (keys: string[] | null) => {
      if (namesLoading) {
        addToast(NAMES_LOADING_TITLE, 'info');
        return;
      }
      setPrintSelection(keys);
    },
    [namesLoading, addToast]
  );
  const attemptSource = useContext(QuizAttemptSourceContext);
  const printOpen = printSelection !== undefined;
  const printSessionId = session?.id;
  const [printAttempts, setPrintAttempts] = useState<ReadonlyMap<
    string,
    QuizResponse[]
  > | null>(null);
  const loadPrintAttempts = useEffectEvent(() => {
    if (!printSessionId) return () => undefined;
    const retakers = filteredResponses.filter(hasEarlierAttempts);
    if (retakers.length === 0) return () => undefined;
    let live = true;
    loadEveryAttempt(
      printSessionId,
      retakers,
      (r) => getResponseDocKey(r),
      attemptSource,
      session?.sections
    )
      .then((every) => {
        if (!live) return;
        const earlier = new Map<string, QuizResponse[]>();
        for (const [key, list] of every) {
          if (list.length > 1) earlier.set(key, list.slice(0, -1));
        }
        setPrintAttempts(earlier);
      })
      .catch((err: unknown) =>
        logError('QuizResults.loadPrintAttempts', err, {
          sessionId: printSessionId,
        })
      );
    return () => {
      live = false;
    };
  });
  useEffect(() => {
    if (!printOpen) return;
    return loadPrintAttempts();
  }, [printOpen]);
  const printGradeFn = useMemo(
    () => makeQuestionGradeFn(fibGrading),
    [fibGrading]
  );
  const printSortName = useCallback(
    (response: QuizResponse) => {
      const sso = lastFirst(byStudentUid.get(response.studentUid));
      if (sso) return sso;
      const rosterName = response.pin
        ? resolvePinName(
            exportPinToName,
            response.classPeriod,
            response.pin,
            response.joinedAt
          )
        : null;
      if (rosterName) return rosterName;
      return resolveTargetStudentName(response);
    },
    [byStudentUid, exportPinToName, resolveTargetStudentName]
  );
  const printTargets = useCallback(
    (response: QuizResponse) =>
      studentReportTargets(targetStats, getResponseDocKey(response) as string),
    [targetStats]
  );
  const printRubric = useCallback(
    (response: QuizResponse, question: QuizQuestion) =>
      resolveRubricForResponse(
        question,
        response.studentUid,
        overridesBySourcedId,
        targetRefKeyByStudentUid,
        response.modificationLevel
      ).rubric,
    [overridesBySourcedId, targetRefKeyByStudentUid]
  );
  // The session's own classes first, so a period name matches the class it was assigned to.
  const printRosters = useMemo(() => {
    const ids = session?.rosterIds ?? [];
    return [
      ...rosters.filter((r) => ids.includes(r.id)),
      ...rosters.filter((r) => !ids.includes(r.id)),
    ];
  }, [rosters, session?.rosterIds]);
  const printListName = useCallback(
    (response: QuizResponse) =>
      hideNames
        ? resolveShownName(response)
        : resolveTargetExportName(response),
    [hideNames, resolveShownName, resolveTargetExportName]
  );
  const printPeriodOrder = useMemo(
    () => [
      ...resolvedPeriods,
      ...availablePeriods.filter((p) => !resolvedPeriods.includes(p)),
    ],
    [resolvedPeriods, availablePeriods]
  );

  const canOpenGrader = !!session?.id && !!user?.uid;
  const canGradeQuestion = useCallback(
    (question: QuizQuestion) =>
      canOpenGrader &&
      (isFreeResponseType(question.type)
        ? showMediaGrading || !question.recording
        : overrideAutoScores && !question.recording),
    [canOpenGrader, showMediaGrading, overrideAutoScores]
  );
  const openGrader = useCallback(
    (target?: GraderTarget) => {
      setGraderTarget(target);
      setShowGrader(true);
    },
    [setGraderTarget, setShowGrader]
  );

  const handleSendToScoreboard = useCallback(
    (mode: 'pin' | 'name') => {
      setShowScoreboardPrompt(false);

      if (filteredCompleted.length === 0) {
        addToast('No completed students yet', 'error');
        return;
      }

      // The Scoreboard publishes a FINAL score, so an ungraded written response
      // is held back rather than seated at its provisional 0 — same fence as the
      // Classroom push (`buildQuizClassroomGradeEntries`).
      const pushable = selectPushableResponses(
        filteredCompleted,
        quiz.questions,
        session?.paperWrittenQuestionIds
      );
      const awaitingCount = filteredCompleted.filter((r) =>
        isResponseAwaitingGrade(
          r,
          quiz.questions,
          session?.paperWrittenQuestionIds
        )
      ).length;
      const awaitingNote =
        awaitingCount > 0
          ? ` ${awaitingCount} still being graded — not included.`
          : '';

      const newTeams = buildScoreboardTeams(
        pushable,
        quiz.questions,
        mode,
        pinToName,
        session,
        byStudentUid,
        fibGrading
      );

      // buildScoreboardTeams drops responses that can't be scored yet (answer
      // key still loading / id drift), so `completed` can be non-empty while
      // `newTeams` is empty. Bail before touching the widget — otherwise we'd
      // overwrite an already-populated scoreboard with an empty roster and toast
      // a misleading "0 students" success.
      if (newTeams.length === 0) {
        addToast(
          awaitingCount > 0
            ? `No final scores yet — ${awaitingCount} response${awaitingCount === 1 ? ' is' : 's are'} still being graded.`
            : 'No scoreable students yet — the answer key may still be loading.',
          'info'
        );
        return;
      }

      const existingScoreboard = activeDashboard?.widgets.find(
        (w) => w.type === 'scoreboard'
      );

      if (existingScoreboard) {
        updateWidget(existingScoreboard.id, {
          config: {
            ...existingScoreboard.config,
            teams: newTeams,
          },
        });
        addToast(
          `Updated scoreboard with ${newTeams.length} students.${awaitingNote}`,
          'success'
        );
      } else {
        addWidget('scoreboard', {
          config: {
            teams: newTeams,
          },
        });
        addToast(
          `Created scoreboard with ${newTeams.length} students.${awaitingNote}`,
          'success'
        );
      }
    },
    [
      fibGrading,
      filteredCompleted,
      quiz.questions,
      pinToName,
      byStudentUid,
      session,
      activeDashboard?.widgets,
      updateWidget,
      addWidget,
      addToast,
      setShowScoreboardPrompt,
    ]
  );

  const handleScoreboardClick = useCallback(() => {
    if (filteredCompleted.length === 0) {
      addToast('No completed students yet', 'error');
      return;
    }
    if (hasNames) {
      setShowScoreboardPrompt(true);
    } else {
      handleSendToScoreboard('pin');
    }
  }, [
    filteredCompleted.length,
    hasNames,
    addToast,
    handleSendToScoreboard,
    setShowScoreboardPrompt,
  ]);

  // Recovery path shared by handleExport (initial export) and
  // handleUpdateSheet (delta append). When the configured PLC sheet is
  // gone (404) or this teacher lacks access (403):
  //   - 404 with a uniquely-resolved owning PLC: clear the cached URL,
  //     create a fresh sheet in this teacher's Drive, share with
  //     teammates, persist the canonical URL, then re-run the caller's
  //     export via `retryExport` with the new URL substituted in.
  //   - 403 with a uniquely-resolved owning PLC: throw a clear
  //     "ask the PLC lead for access to {plcName}" message — the sheet
  //     exists, regenerating would orphan it for teammates.
  //   - Ambiguous matches or no PLC match: re-throw the original error
  //     so we don't touch the wrong plcs/{id}.
  // Returns the new sheet URL on successful regenerate, so callers can
  // sync local state (e.g. `exportUrl`) to the canonical URL.
  const recoverFromPlcSheetError = async (
    exportErr: unknown,
    exportOpts: Parameters<QuizDriveService['exportResultsToSheet']>[3],
    retryExport: (
      newOpts: Parameters<QuizDriveService['exportResultsToSheet']>[3]
    ) => Promise<string>,
    // The fresh Sheets token from the calling handler's ensureGoogleScope.
    // Passed explicitly rather than read from the `googleAccessToken` closure:
    // after a never-granted user consents in the same handler tick, the closure
    // is still stale-null (state updates next render), so the closure guard
    // would wrongly bail before recovery.
    token: string
  ): Promise<{ url: string; canonical: string }> => {
    if (
      !(exportErr instanceof PlcSheetMissingError) ||
      !user ||
      !exportOpts?.plcSheetUrl
    ) {
      throw exportErr;
    }
    // Use filter + require exactly-one match. `find` would silently
    // pick the first when two PLCs accidentally share the same URL
    // (legacy manual-paste assignments); we'd rather surface the
    // original error than touch the wrong plcs/{id}.
    const matchingPlcs = plcs.filter(
      (p) => p.sharedSheetUrl === exportOpts.plcSheetUrl
    );
    const owningPlc = matchingPlcs.length === 1 ? matchingPlcs[0] : null;
    if (exportErr.status === 403) {
      // Don't toast here — both `handleExport` and `handleUpdateSheet` catch
      // and toast `err.message`, so toasting from inside the helper produced
      // duplicate toasts (Copilot review on PR #1442). The thrown Error
      // carries the actionable message so the call-site toast stays clear.
      const accessDeniedMessage = owningPlc
        ? `You don't have access to the ${owningPlc.name} PLC sheet yet — ask the PLC lead to grant you writer access.`
        : "You don't have access to this PLC sheet — ask the PLC lead to grant you writer access.";
      throw new Error(accessDeniedMessage);
    }
    if (!owningPlc) {
      throw exportErr;
    }
    const svc = new QuizDriveService(token, refreshGoogleToken);
    await clearPlcSharedSheetUrl(owningPlc.id);
    const created = await svc.createPlcSheetAndShare({
      plcName: owningPlc.name,
      quizTitle: quiz.title,
      memberEmailsToShareWith: getPlcTeammateEmails(owningPlc, user.uid),
    });
    const canonical = await setPlcSharedSheetUrl(owningPlc.id, created.url);
    if (onPlcSheetUrlReplaced) {
      try {
        await onPlcSheetUrlReplaced(canonical);
      } catch (persistErr) {
        console.error(
          '[QuizResults] Failed to persist regenerated PLC URL:',
          persistErr
        );
      }
    }
    const url = await retryExport({ ...exportOpts, plcSheetUrl: canonical });
    addToast(
      'The previous PLC sheet was missing — created a fresh one.',
      'info'
    );
    return { url, canonical };
  };

  // Widget config can come from another teacher's board, so it counts only when it is one of this teacher's PLC sheets.
  const configPlcSheetUrl =
    config.plcSheetUrl &&
    plcs.some((p) => p.sharedSheetUrl === config.plcSheetUrl)
      ? config.plcSheetUrl
      : null;
  const plcSheetCandidate = assignmentPlcSheetUrl ?? configPlcSheetUrl;
  const sharedSheetUrl =
    config.plcMode && plcSheetCandidate ? plcSheetCandidate : null;
  const exportsToSharedSheet = !!sharedSheetUrl;

  // Solo sheets only; a PLC sheet keeps its column layout.
  const exportAttempts = async () => {
    if (
      exportsToSharedSheet ||
      !session?.id ||
      !responses.some(hasEarlierAttempts)
    )
      return undefined;
    let every: Map<string, QuizResponse[]>;
    try {
      every = await loadEveryAttempt(
        session.id,
        responses,
        (r) => getResponseDocKey(r),
        attemptSource,
        session.sections
      );
    } catch (err) {
      // The export still goes out, just without the attempt columns.
      logError('QuizResults.exportAttempts', err);
      return undefined;
    }
    return {
      countFor: (r: QuizResponse) =>
        String(r.completedAttempts ?? (r.status === 'completed' ? 1 : 0)),
      // Finished attempts only; a retake in progress stays on the Results tab.
      everyAttempt: [...every.values()]
        .flat()
        .filter((r) => r.status === 'completed'),
    };
  };

  const handleExport = async () => {
    if (
      outward.active &&
      !(await outward.confirm('Export to Sheets', VIEW_AS_WRITES.exportSheets))
    )
      return;
    // Scope depends on mode. SOLO export CREATES a brand-new sheet the user
    // owns → the non-sensitive `drive.file` login scope suffices (silent, no
    // consent — it's always in the login grant). PLC export APPENDS to a shared
    // sheet a teammate may own → that genuinely needs the broad `spreadsheets`
    // scope (acquired on demand, Path B: silent for already-granted users, a
    // one-time consent popup otherwise — this is a user gesture, so
    // interactive). Null → reuse the existing "Google access required" branch.
    const token = await ensureGoogleScope(
      exportsToSharedSheet ? 'spreadsheets' : 'drive.file',
      { interactive: true }
    );
    if (!token) {
      setExportError({
        kind: 'generic',
        message: 'Google access token not available. Please sign in again.',
      });
      return;
    }
    // Captured before we overwrite exportUrl — used below to distinguish
    // the first solo export (silent success, button transitions to OPEN
    // SHEET) from a solo re-export (toast acknowledging that the previous
    // sheet is now an orphan in the teacher's Drive).
    const previousExportUrl = exportUrl;
    setExporting(true);
    setExportError(null);
    try {
      const svc = new QuizDriveService(token, refreshGoogleToken);
      const exportOpts = {
        pinToName: exportPinToName,
        byStudentUid,
        teacherName: config.teacherName,
        plcMode: exportsToSharedSheet,
        plcSheetUrl: sharedSheetUrl ?? undefined,
        fibGrading,
        paperWrittenQuestionIds: session?.paperWrittenQuestionIds,
        timeAway: canAccessFeature('tab-away-timer'),
        attempts: await exportAttempts(),
      };
      let url: string;
      try {
        url = await svc.exportResultsToSheet(
          quiz.title,
          responses,
          quiz.questions,
          exportOpts
        );
      } catch (exportErr) {
        if (!exportsToSharedSheet) {
          throw exportErr;
        }
        const recovered = await recoverFromPlcSheetError(
          exportErr,
          exportOpts,
          (newOpts) =>
            svc.exportResultsToSheet(
              quiz.title,
              responses,
              quiz.questions,
              newOpts
            ),
          token
        );
        url = recovered.url;
      }
      setExportUrl(url);
      // Snapshot every response key we just exported so the UPDATE SHEET
      // button can later append only the rows that come in afterwards.
      const exportedIds = responses.map((r) => getResponseDocKey(r));
      setExportedResponseIds(exportedIds);
      const exportedAttemptMap = attemptSnapshot();
      setExportedAttempts(exportedAttemptMap);
      if (onExportUrlSaved) {
        // Fire-and-forget: lower-stakes than the exported-IDs persist
        // below. Worst case the button reverts to EXPORT on next remount.
        void Promise.resolve(onExportUrlSaved(url)).catch((err: unknown) => {
          console.error(
            '[QuizResults] failed to persist exportUrl to assignment doc',
            err
          );
        });
      }
      if (onExportedResponseIdsSaved) {
        // Await: a failed persist here means the assignment doc keeps
        // stale exported IDs. Next session re-seeds from stale Firestore
        // and UPDATE SHEET re-appends already-exported rows. Surface a
        // warning toast and don't claim success.
        try {
          await onExportedResponseIdsSaved(exportedIds, exportedAttemptMap);
        } catch (persistErr) {
          console.error(
            '[QuizResults] failed to persist exportedResponseIds to assignment doc',
            persistErr
          );
          addToast(
            'Export succeeded, but we could not record which rows were saved. Avoid using UPDATE SHEET in this session.',
            'error'
          );
          return;
        }
      }
      if (exportsToSharedSheet) {
        addToast('Results exported to shared PLC sheet', 'success');
      } else if (previousExportUrl) {
        addToast(
          'Re-exported to a fresh sheet. The previous sheet remains in your Drive.',
          'success'
        );
      }
    } catch (err) {
      if (err instanceof PlcSheetSchemaMismatchError) {
        setExportError({
          kind: 'schemaMismatch',
          message: buildSchemaMismatchMessage(
            err.existingHeaders,
            err.expectedHeaders
          ),
          existingHeaders: err.existingHeaders,
          expectedHeaders: err.expectedHeaders,
        });
        // Short toast — the diff itself lives in the banner so it's visible
        // alongside the recovery button rather than fading away.
        addToast(
          'Export blocked: the shared sheet was built from a different version of this quiz.',
          'error'
        );
      } else {
        const msg = err instanceof Error ? err.message : 'Export failed';
        setExportError({ kind: 'generic', message: msg });
        addToast(msg, 'error');
      }
    } finally {
      setExporting(false);
    }
  };

  /**
   * Schema-mismatch escape hatch: when the shared PLC sheet's header row
   * doesn't match what the current quiz produces, the regular append refuses
   * to write to avoid column-shifted rows. This handler re-runs the export
   * with `plcMode: false` so the service goes through the solo branch and
   * mints a fresh personal sheet the teacher owns — same workflow Tatum used
   * when her assignment couldn't append to Jen's sheet. The teacher then
   * copy/pastes rows into the shared sheet manually.
   *
   * Intentionally does NOT call `onExportUrlSaved`. That callback writes to
   * the assignment doc's `exportUrl`, which is reserved for the PLC sheet.
   * Overwriting it would (a) break UPDATE SHEET (it'd start updating the
   * personal sheet instead of the PLC one) and (b) cause future sessions to
   * rehydrate from the throwaway sheet, masking the underlying PLC mismatch.
   */
  const handleSchemaMismatchRecovery = async () => {
    // Always creates a fresh PERSONAL sheet (plcMode:false below) → the
    // non-sensitive `drive.file` login scope is sufficient; no `spreadsheets`.
    const token = await ensureGoogleScope('drive.file', {
      interactive: true,
    });
    if (!token) {
      addToast(
        'Google access token not available. Please sign in again.',
        'error'
      );
      return;
    }
    setExporting(true);
    try {
      const svc = new QuizDriveService(token, refreshGoogleToken);
      const url = await svc.exportResultsToSheet(
        quiz.title,
        responses,
        quiz.questions,
        {
          pinToName: exportPinToName,
          byStudentUid,
          teacherName: config.teacherName,
          plcMode: false,
          plcSheetUrl: undefined,
          fibGrading,
          paperWrittenQuestionIds: session?.paperWrittenQuestionIds,
          timeAway: canAccessFeature('tab-away-timer'),
        }
      );
      setExportError((prev) =>
        prev?.kind === 'schemaMismatch' ? { ...prev, recoveryUrl: url } : prev
      );
      addToast(
        'Exported to your own sheet. Copy rows into the PLC sheet.',
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Recovery export failed';
      addToast(msg, 'error');
    } finally {
      setExporting(false);
    }
  };

  // Finished attempts per key, saved with each PLC sheet write so a retake can force a rebuild.
  const attemptSnapshot = (): Record<string, number> =>
    Object.fromEntries(
      responses.map((r) => [
        getResponseDocKey(r),
        r.completedAttempts ?? (r.status === 'completed' ? 1 : 0),
      ])
    );
  // Exported students who have finished a newer attempt since; their sheet rows are stale.
  const retakenSinceExport = useMemo(() => {
    if (!exportUrl || !exportedAttempts) return 0;
    return responses.filter((r) => {
      const was = exportedAttempts[getResponseDocKey(r)];
      return (
        was !== undefined &&
        was >= 1 &&
        r.status === 'completed' &&
        (r.completedAttempts ?? 1) > was
      );
    }).length;
  }, [exportUrl, exportedAttempts, responses]);

  const newResponsesToAppend = useMemo(() => {
    if (!exportUrl) return [];
    const exportedSet = new Set(exportedResponseIds);
    return responses.filter((r) => !exportedSet.has(getResponseDocKey(r)));
  }, [exportUrl, exportedResponseIds, responses]);

  // Tracking is "initialized" once a per-response export-id snapshot exists
  // for this assignment. Two cases set it: (1) the prop hydrated with a
  // non-null array from Firestore, (2) we just ran an in-session export which
  // populated `exportedResponseIds` locally. Without tracking, an UPDATE
  // SHEET click would treat the empty set as "everything is new" and
  // duplicate-append every row to the sheet — see Copilot review on PR #1442.
  const trackingInitialized =
    exportedResponseIds.length > 0 || initialExportedResponseIds != null;
  // Solo-mode export sheets carry a "Question Analysis" stats block at the
  // bottom (see quizDriveService.exportResultsToSheet solo branch). Appending
  // would land NEW response rows AFTER the stats, fragmenting the sheet.
  // PLC-mode sheets are append-friendly by construction (Results tab is
  // header + rows, no trailing blocks).
  const canShowUpdateSheet = exportsToSharedSheet && trackingInitialized;
  // Solo mode equivalent: a "Re-export" button that creates a fresh sheet
  // each time `handleExport` runs. Reuses the existing solo export path
  // (which always creates a new spreadsheet) so the teacher has a way to
  // refresh after deleting the old sheet, after a bug fix changes export
  // output, or just to rebuild with the latest responses. The previous
  // sheet remains in Drive — the teacher cleans it up manually.
  const canShowSoloReExport = !exportsToSharedSheet && !!exportUrl;

  const handleUpdateSheet = async () => {
    if (!exportUrl) return;
    // PLC-only (gated by `canShowUpdateSheet = exportsToSharedSheet && …`): appends
    // to / regenerates the shared sheet a teammate may own → keeps the broad
    // `spreadsheets` scope. This is an org-only surface, so external users never
    // reach it. (Solo paths above use the non-sensitive `drive.file` scope.)
    const token = await ensureGoogleScope('spreadsheets', {
      interactive: true,
    });
    if (!token) {
      setExportError({
        kind: 'generic',
        message: 'Google access token not available. Please sign in again.',
      });
      return;
    }
    setUpdatingSheet(true);
    setExportError(null);
    try {
      const svc = new QuizDriveService(token, refreshGoogleToken);
      // Smart re-export: when there's an append-delta, append. When there
      // isn't, do a clear-and-rewrite ("regenerate") on the same sheet so
      // the teacher has a way to force a clean rebuild without abandoning
      // the canonical URL. This branches on newResponsesToAppend.length —
      // empty delta = rebuild, non-empty delta = append. Re-export Sheet
      // is gated on `exportsToSharedSheet` upstream (`canShowUpdateSheet`).
      const isFullRebuild =
        newResponsesToAppend.length === 0 || retakenSinceExport > 0;
      const exportOpts = {
        pinToName: exportPinToName,
        byStudentUid,
        teacherName: config.teacherName,
        plcMode: true,
        plcSheetUrl: exportUrl,
        fibGrading,
        paperWrittenQuestionIds: session?.paperWrittenQuestionIds,
      };
      let regeneratedSheet = false;
      try {
        if (isFullRebuild) {
          // Rebuild from scratch: clear every row on the existing sheet
          // and write headers + all responses. Preserves the URL so PLC
          // peers keep their bookmarks.
          await svc.regeneratePlcSheet(
            exportUrl,
            responses,
            quiz.questions,
            exportOpts
          );
        } else {
          await svc.exportResultsToSheet(
            quiz.title,
            newResponsesToAppend,
            quiz.questions,
            exportOpts
          );
        }
      } catch (updateErr) {
        // Only attempt PLC recovery for PLC-linked sheets; a solo sheet
        // 404/403 has no plcs/{id} to update and we should surface as-is.
        if (!exportsToSharedSheet) {
          throw updateErr;
        }
        const recovered = await recoverFromPlcSheetError(
          updateErr,
          exportOpts,
          (newOpts) =>
            // The regenerated sheet is empty, so we re-export ALL
            // responses (not just the previously-pending delta). The
            // exportedResponseIds reset below mirrors that.
            svc.exportResultsToSheet(
              quiz.title,
              responses,
              quiz.questions,
              newOpts
            ),
          token
        );
        regeneratedSheet = true;
        // Sync local "OPEN SHEET" link to the new sheet so the teacher
        // doesn't click through to the now-stale URL.
        setExportUrl(recovered.canonical);
        // Persist the regenerated URL onto the assignment doc too —
        // without this, a reload rehydrates `initialExportUrl` from the
        // stale dead URL, OPEN SHEET points at the wrong place, and the
        // next UPDATE SHEET re-triggers the same 404 → regenerate cycle
        // creating yet another orphan sheet. (Final-review finding on
        // PR #1442.)
        if (onExportUrlSaved) {
          void Promise.resolve(onExportUrlSaved(recovered.canonical)).catch(
            (persistErr: unknown) => {
              console.error(
                '[QuizResults] failed to persist regenerated exportUrl after update',
                persistErr
              );
            }
          );
        }
      }
      // After a regenerated-sheet retry the sheet now contains every
      // response (we passed `responses` to retry), so the exported set
      // is the full list. The non-recovery path also lands here with
      // the same all-IDs snapshot — newResponsesToAppend was the delta
      // BEFORE the append, so post-append the union is every response.
      const allIds = responses.map((r) => getResponseDocKey(r));
      setExportedResponseIds(allIds);
      const allAttempts = attemptSnapshot();
      setExportedAttempts(allAttempts);
      if (onExportedResponseIdsSaved) {
        // Await: same rationale as handleExport — fire-and-forget here
        // would let UPDATE SHEET silently re-append duplicate rows on
        // the next session if the persist fails.
        try {
          await onExportedResponseIdsSaved(allIds, allAttempts);
        } catch (persistErr) {
          console.error(
            '[QuizResults] failed to persist exportedResponseIds after update',
            persistErr
          );
          addToast(
            'Update succeeded, but we could not record which rows were saved. Avoid using UPDATE SHEET again in this session.',
            'error'
          );
          return;
        }
      }
      addToast(
        regeneratedSheet
          ? `The previous PLC sheet was missing — created a fresh one and exported all ${responses.length} response${
              responses.length === 1 ? '' : 's'
            }.`
          : isFullRebuild
            ? `Sheet rebuilt from scratch — wrote ${responses.length} response${
                responses.length === 1 ? '' : 's'
              }.`
            : `Added ${newResponsesToAppend.length} new response${
                newResponsesToAppend.length === 1 ? '' : 's'
              } to the sheet.`,
        'success'
      );
    } catch (err) {
      // UPDATE SHEET hits a sheet that previously appended cleanly, so a
      // schema-mismatch here is far less likely than on initial EXPORT —
      // but it's possible if the lead edited the quiz after this teacher's
      // first append. Route it through the same banner so the recovery
      // button is available.
      if (err instanceof PlcSheetSchemaMismatchError) {
        setExportError({
          kind: 'schemaMismatch',
          message: buildSchemaMismatchMessage(
            err.existingHeaders,
            err.expectedHeaders
          ),
          existingHeaders: err.existingHeaders,
          expectedHeaders: err.expectedHeaders,
        });
        addToast(
          'Update blocked: the shared sheet was built from a different version of this quiz.',
          'error'
        );
      } else {
        const msg = err instanceof Error ? err.message : 'Update failed';
        setExportError({ kind: 'generic', message: msg });
        addToast(msg, 'error');
      }
    } finally {
      setUpdatingSheet(false);
    }
  };

  // Push the SpartBoard quiz scores into the linked Google Classroom
  // gradebook as DRAFT grades. Only available when this assignment was
  // attached to one or more Classroom coursework items via the add-on (which
  // writes `session.classroomAttachments`, back-compat singular
  // `classroomAttachment`). The grade scale is the quiz's total points
  // (`maxPoints`), and we push each student's RAW earned points capped to that
  // total — so a 17/20 quiz reads as 17/20 in Classroom, never a percentage out
  // of 100. Students map to their Classroom grade by `r.studentUid`, which
  // equals the ClassLink SSO pseudonym key the batch CF resolves to a Classroom
  // userId. When the assignment is linked to multiple courses, the SAME payload
  // fans out to each (Item D multi-course).
  const classroomAttachments = getClassroomAttachments(session);
  const handlePushGrades = async () => {
    const sessionId = session?.id;
    if (!sessionId) return;
    // Guard the grade scale FIRST (a malformed/stale attachment could carry
    // NaN/0 maxPoints, scaling every grade to 0/NaN), then the eligible list —
    // completed responses with a resolvable pseudonym THAT CAN BE SCORED — so we
    // never pop a consent dialog when there's nothing to push. The eligible
    // filter mirrors buildQuizClassroomGradeEntries (which also drops
    // unscoreable responses), so the confirm-dialog count matches what actually
    // gets pushed and we don't confirm only to toast "nothing to push". The
    // eligible list and the grade payload both reflect the responses/quiz
    // captured when the teacher clicked (this closure); a brief mid-dialog
    // Firestore update isn't re-read. All linked courses share this assignment's
    // frozen denominator, so we validate + build once and fan out.
    const validAttachments = classroomAttachments.filter((a) =>
      hasValidMaxPoints(a.maxPoints)
    );
    if (validAttachments.length === 0) {
      addToast(MISSING_MAX_POINTS_MESSAGE, 'error');
      return;
    }
    const maxPoints = validAttachments[0].maxPoints;
    const eligible = completed.filter(
      (r) => !!r.studentUid && canScoreResponse(r, quiz.questions)
    );
    if (eligible.length === 0) {
      addToast(NOTHING_TO_PUSH_TOAST, 'info');
      return;
    }
    const finalGrades = finalOverlay
      ? withFinalScores(
          buildQuizClassroomGradeEntries(
            completed,
            quiz.questions,
            maxPoints,
            fibGrading,
            session?.paperWrittenQuestionIds
          ),
          maxPoints
        )
      : null;
    if (finalGrades && finalGrades.length === 0) {
      addToast(NOTHING_TO_PUSH_TOAST, 'info');
      return;
    }
    const pushCount = finalGrades ? finalGrades.length : eligible.length;

    // Shared push flow (token mint → CF → result toast); QuizResults supplies
    // only its grade builder (correctness points scaled onto the frozen
    // denominator via the single-source-of-truth scaler the in-iframe grader
    // also uses) and the toast reporter.
    const courseCount = validAttachments.length;
    await runClassroomGradePush({
      functions,
      attachments: validAttachments.map((a) => ({
        courseId: a.courseId,
        itemId: a.itemId,
        attachmentId: a.attachmentId,
        maxPoints: a.maxPoints,
      })),
      requestToken: () =>
        requestClassroomTeacherToken(user?.email ?? undefined),
      // The server sends each student's gradebook final score (AB-389).
      finalScores: { sessionId, kind: 'quiz' },
      confirm: () =>
        showConfirm(
          `Push ${pushCount} grade${pushCount === 1 ? '' : 's'} to Google ` +
            `Classroom${courseCount > 1 ? ` (${courseCount} courses)` : ''}? This writes draft grades to the assignment gradebook — ` +
            'you still review and return them in Classroom.',
          {
            title: 'Push grades to Google Classroom',
            confirmLabel: 'Push grades',
            cancelLabel: 'Cancel',
          }
        ),
      distinctTokenCancel: true,
      logTag: 'QuizResults.pushClassroomGrades',
      logContext: {
        sessionId: session?.id,
        attachmentId: validAttachments[0].attachmentId,
      },
      ...createToastGradePushHandlers(addToast, setPushingGrades),
    });
  };

  // Push the SpartBoard quiz scores into the linked Schoology gradebook via
  // AGS. Only available when this assignment was launched from Schoology
  // (`session.ltiAttachment` present — set server-side on first student
  // launch). An assignment is EITHER a Classroom add-on attachment OR a
  // Schoology LTI launch, never both, so this is a separate, independent
  // action from `handlePushGrades`. Unlike Classroom, there's no client token
  // mint or resource-link to pass — the CF derives the AGS resource link from
  // the session and clamps scores server-side; we only send the grade payload.
  // The denominator (`maxPoints`) is the quiz's total points (the single
  // source of truth `quizMaxPoints` computes), and each student's CORRECTNESS
  // points are scaled onto it by `buildQuizClassroomGradeEntries` (no
  // speed/streak bonus) — the same builder Classroom uses, so written-response
  // grades flow into Schoology for free via `getEarnedPoints`.
  const ltiAttachment = session?.ltiAttachment ?? null;
  const schoologyGrades = useMemo(() => {
    if (!ltiAttachment) return [] as ClassroomGradeEntry[];
    return buildQuizClassroomGradeEntries(
      completed,
      quiz.questions,
      quizMaxPoints(quiz.questions, session?.sections, session?.bankSlots),
      fibGrading,
      session?.paperWrittenQuestionIds
    );
  }, [
    ltiAttachment,
    completed,
    quiz.questions,
    fibGrading,
    session?.sections,
    session?.bankSlots,
    session?.paperWrittenQuestionIds,
  ]);
  const handlePushSchoologyGrades = async () => {
    if (!ltiAttachment || !session?.id) return;
    setPushingSchoologyGrades(true);
    try {
      const push = httpsCallable<LtiPushGradesRequest, LtiPushGradesData>(
        functions,
        'ltiPushGradesForAssignmentV1',
        LTI_PUSH_GRADES_CALL_OPTS
      );
      const { data } = await push({
        sessionId: session.id,
        kind: 'quiz',
        source: 'final-scores',
      });
      if (data.total === 0) {
        addToast(
          'No completed responses to push yet.' +
            awaitingSkippedNote(data.awaiting),
          'info'
        );
        return;
      }
      const bucket = bucketLtiPushResults(data);
      addToast(
        formatLtiPushToast(bucket),
        bucket.failed > 0 ? 'error' : 'success'
      );
    } catch (err) {
      logError('QuizResults.pushSchoologyGrades', err, {
        sessionId: session?.id,
      });
      addToast(ltiPushErrorMessage(err), 'error');
    } finally {
      setPushingSchoologyGrades(false);
    }
  };

  // Sheets is the only export; once a sheet exists the button opens it and the icon beside it rebuilds or appends.
  const showSheetsExport = !exportUrl && !isExternalUser;
  const sheetRefresh = canShowUpdateSheet
    ? {
        label:
          retakenSinceExport > 0
            ? `Re-export sheet (rebuild: ${retakenSinceExport} ${retakenSinceExport === 1 ? 'student has' : 'students have'} a newer attempt)`
            : newResponsesToAppend.length === 0
              ? 'Re-export sheet (rebuild from scratch)'
              : `Re-export sheet (${newResponsesToAppend.length} new responses to append)`,
        busy: updatingSheet,
        run: () => void handleUpdateSheet(),
      }
    : canShowSoloReExport
      ? {
          label: 'Re-export sheet (creates a new sheet)',
          busy: exporting,
          run: () => void handleExport(),
        }
      : null;
  const footerButtonClass =
    'inline-flex items-center bg-white border border-brand-gray-lighter hover:border-brand-blue-light text-brand-blue-primary font-sans font-semibold rounded-md transition-colors disabled:opacity-60';
  const footerButtonStyle = {
    gap: 'min(6px, 1.5cqmin)',
    padding: 'min(8px, 2cqmin) min(14px, 3cqmin)',
    fontSize: 'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
  };
  const footerIconButtonStyle = { padding: 'min(8px, 2cqmin)' };
  const footerIcon = {
    width: 'min(14px, 4.5cqmin)',
    height: 'min(14px, 4.5cqmin)',
  };

  // Visible primary push: Classroom when this assignment is add-on-attached
  // (and the admin gate permits), otherwise Schoology when LTI-launched. Same
  // gating conditions/handlers as before — only the placement changes.
  const showClassroomPush =
    !isReview &&
    classroomAttachments.length > 0 &&
    canAccessFeature('google-classroom');
  const schoologyTargets = useMemo(
    () => schoologyLinkedTargets(rosters),
    [rosters]
  );
  const lmsLink = readLmsLink(
    session && !session.rosterIds?.length && paperRosterIds?.length
      ? { ...session, rosterIds: [...paperRosterIds] }
      : (session ?? null),
    schoologyTargets
  );
  // SpartBoard makes the Schoology column itself (SCHOOLOGY_TOOL_COLUMNS.md D9).
  const toolColumnMode =
    !isReview && lmsLink?.lms === 'schoology' && lmsLink.mode === 'tool-column';
  const toolColumnPush = useSchoologyToolColumnPush({
    sessionId: session?.id,
    kind: 'quiz',
    title: quiz.title,
    closeAt: session?.closeAt,
    dueAt: session?.dueAt,
    endedAt: session?.endedAt,
    buildPayload: async () => {
      const maxPoints = quizMaxPoints(
        quiz.questions,
        session?.sections,
        session?.bankSlots
      );
      const scored = withFinalScores(
        buildQuizClassroomGradeEntries(
          completed,
          quiz.questions,
          maxPoints,
          fibGrading,
          session?.paperWrittenQuestionIds
        ),
        maxPoints
      );
      if (!session?.id) return null;
      return {
        maxPoints,
        finalScores: { includeMissing: true },
        grades: await buildToolColumnGrades({
          kind: 'quiz',
          ownerUid: user?.uid,
          sessionId: session.id,
          assignmentId: session.assignmentId,
          scored,
          rosterUids: classLinkNames.keys(),
          refKeyByUid: targetRefKeyByStudentUid,
          submittedUids: new Set(completed.map((r) => r.studentUid)),
        }),
      };
    },
    onDone: (message, ok, retry) =>
      addToast(
        message,
        ok ? 'success' : 'error',
        retry ? { label: 'Retry', onClick: retry, persist: true } : undefined
      ),
  });
  const showSchoologyPush = !isReview && (!!ltiAttachment || toolColumnMode);

  // With zero responses the body shows the empty state, so the shell behaves
  // as home (title + back-out semantics) even if a drill-down was open when
  // the last response was deleted.
  const effectiveScreen =
    responses.length === 0 || (screen === 'targets' && !hasTargetsScreen)
      ? 'home'
      : screen;
  const headerTitle =
    effectiveScreen === 'home'
      ? quiz.title
      : effectiveScreen === 'questions'
        ? questionsLabel
        : effectiveScreen === 'targets'
          ? 'Targets'
          : effectiveScreen === 'students'
            ? 'Students'
            : 'PLC results';

  return (
    <div className="flex flex-col h-full font-sans bg-white text-brand-gray-dark relative">
      {/* Header in the widget's own color, matching the live monitor shell */}
      <div
        className="flex items-center bg-brand-blue-primary text-white shrink-0"
        style={{
          backgroundColor:
            LIBRARY_HEADER_ACCENTS[session?.widgetKind ?? 'quiz'],
          gap: 'min(8px, 2cqmin)',
          padding: 'min(10px, 2.5cqmin) min(12px, 3cqmin)',
        }}
      >
        <button
          onClick={() =>
            effectiveScreen === 'home' ? onBack() : setScreen('home')
          }
          aria-label="Back"
          {...tourTypeAttr('quiz-results.back', 'quiz')}
          className="rounded-md hover:bg-white/15 transition-colors"
          style={{ padding: 'min(4px, 1cqmin)' }}
        >
          <ArrowLeft
            style={{
              width: 'min(16px, 5cqmin)',
              height: 'min(16px, 5cqmin)',
            }}
          />
        </button>
        <p
          className="font-sans font-semibold truncate flex-1"
          style={{
            fontSize: 'calc(min(14px, 5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {headerTitle}
        </p>
        {canPrintResults && filteredResponses.length > 0 && (
          <button
            type="button"
            onClick={() => openPrint(null)}
            disabled={namesLoading}
            aria-label="Print results"
            {...tourTypeAttr('quiz-results.print', 'quiz')}
            title={namesLoading ? NAMES_LOADING_TITLE : 'Print results'}
            className="shrink-0 rounded-md hover:bg-white/15 transition-colors disabled:opacity-50 disabled:hover:bg-transparent"
            style={{ padding: 'min(4px, 1cqmin)' }}
          >
            <Printer
              aria-hidden
              style={{
                width: 'min(16px, 5cqmin)',
                height: 'min(16px, 5cqmin)',
              }}
            />
          </button>
        )}
        {effectiveScreen === 'students' &&
          levelsOn &&
          filteredResponses.some(
            (r) => modificationLevelForResponse(r, fibGrading) > 0
          ) && (
            <button
              type="button"
              onClick={() =>
                changeStudentView({
                  ...studentView,
                  levels: !studentView.levels,
                })
              }
              aria-pressed={studentView.levels}
              aria-label="Show levels"
              {...tourTypeAttr('quiz-results.students-levels', 'quiz')}
              title={studentView.levels ? 'Hide levels' : 'Show levels'}
              className={`shrink-0 rounded-md transition-colors ${studentView.levels ? 'bg-white/25' : 'hover:bg-white/15'}`}
              style={{ padding: 'min(4px, 1cqmin)' }}
            >
              <Layers
                aria-hidden
                style={{
                  width: 'min(16px, 5cqmin)',
                  height: 'min(16px, 5cqmin)',
                }}
              />
            </button>
          )}
        <button
          type="button"
          onClick={toggleHideNames}
          aria-pressed={hideNames}
          aria-label="Hide student names"
          {...tourTypeAttr('quiz-results.hide-names', 'quiz')}
          title={hideNames ? 'Show student names' : 'Hide student names'}
          className="shrink-0 rounded-md hover:bg-white/15 transition-colors"
          style={{ padding: 'min(4px, 1cqmin)' }}
        >
          {hideNames ? (
            <EyeOff
              aria-hidden
              style={{
                width: 'min(16px, 5cqmin)',
                height: 'min(16px, 5cqmin)',
              }}
            />
          ) : (
            <Eye
              aria-hidden
              style={{
                width: 'min(16px, 5cqmin)',
                height: 'min(16px, 5cqmin)',
              }}
            />
          )}
        </button>
        {!pageViews && (
          <span
            className="shrink-0 rounded-full font-sans font-semibold uppercase tracking-wider bg-black/20 text-white"
            style={{
              fontSize:
                'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
              padding: 'min(2px, 0.5cqmin) min(8px, 2cqmin)',
            }}
          >
            Results
          </span>
        )}
      </div>
      {effectiveScreen === 'home' && pageViews}

      {session?.launchedBy && (
        <div
          className="flex shrink-0 items-center border-b border-slate-200"
          style={{
            paddingInline: 'min(12px, 3cqmin)',
            paddingBlock: 'min(6px, 1.6cqmin)',
          }}
        >
          <LaunchedBySubTag
            launchedBy={session.launchedBy}
            at={session.startedAt}
          />
        </div>
      )}

      {exportError &&
        !(exportError.kind === 'schemaMismatch' && exportError.recoveryUrl) && (
          <div
            className="mx-4 mt-3 p-3 bg-brand-red-lighter/40 border border-brand-red-primary/20 rounded-xl text-brand-red-dark"
            style={{
              fontSize:
                'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            <div className="font-bold text-center">{exportError.message}</div>
            {exportError.kind === 'schemaMismatch' && (
              <div className="mt-2 flex items-center justify-center gap-3">
                <Button
                  type="button"
                  onClick={() => void handleSchemaMismatchRecovery()}
                  {...tourTypeAttr('quiz-results.sheet-recovery', 'quiz')}
                  disabled={exporting || namesLoading}
                  variant="danger-solid"
                  textCase="sentence"
                  size="sm"
                >
                  Export to my own sheet instead
                </Button>
              </div>
            )}
          </div>
        )}

      {/* After a successful schema-mismatch recovery, swap the red error
          banner for a success banner with the personal-sheet link. Keeps
          the user out of the "did the recovery work?" ambiguity that the
          original implementation left them in (the red banner stayed up
          alongside the new link). */}
      {exportError?.kind === 'schemaMismatch' && exportError.recoveryUrl && (
        <div
          className="mx-4 mt-3 p-3 bg-emerald-50 border border-emerald-300 rounded-xl text-emerald-900"
          style={{
            fontSize: 'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          <div className="font-bold text-center">
            Exported to your own sheet. Copy rows into the PLC sheet.
          </div>
          <div className="mt-2 flex items-center justify-center gap-3">
            <a
              href={exportError.recoveryUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-bold inline-flex items-center gap-1"
            >
              Open My Sheet
              <ExternalLink style={{ width: '1em', height: '1em' }} />
            </a>
          </div>
        </div>
      )}

      {responses.length === 0 ? (
        <ScaledEmptyState
          icon={BarChart3}
          title="No data available yet"
          subtitle="Results appear here once students submit."
        />
      ) : (
        <div
          className="flex-1 overflow-y-auto custom-scrollbar"
          style={{ padding: 'min(12px, 3cqmin)' }}
        >
          {effectiveScreen === 'home' && (
            <div
              className="flex flex-col"
              style={{ gap: 'min(10px, 2.5cqmin)' }}
            >
              {/* Period chips (only when responses carry classPeriod data).
                  Single-select with an All chip — the filter carries into
                  every drill-down screen and the export/scoreboard actions. */}
              {availablePeriods.length > 1 && (
                <div
                  className="flex flex-wrap"
                  style={{ gap: 'min(4px, 1cqmin)' }}
                >
                  {['all', ...availablePeriods].map((p) => {
                    const on = periodFilter === p;
                    const count =
                      p === 'all'
                        ? responses.length
                        : responses.filter((r) => r.classPeriod === p).length;
                    return (
                      <button
                        key={p}
                        onClick={() => setPeriodFilter(p)}
                        {...tourFieldAttr(
                          'quiz-results.period-filter',
                          'quiz',
                          p
                        )}
                        aria-pressed={on}
                        className={`rounded-full border font-sans transition-colors ${
                          on
                            ? 'bg-brand-blue-lighter border-brand-blue-primary text-brand-blue-dark'
                            : 'bg-white border-brand-gray-lighter text-brand-gray-primary'
                        }`}
                        style={{
                          fontSize:
                            'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
                          padding: 'min(2px, 0.5cqmin) min(8px, 2cqmin)',
                        }}
                      >
                        {p === 'all' ? 'All' : p} ({count})
                      </button>
                    );
                  })}
                </div>
              )}

              <ResultsSummaryCard
                label={isGame ? 'First-attempt accuracy' : 'Class average'}
                value={
                  isGame
                    ? firstTryAccuracy !== null
                      ? `${firstTryAccuracy}%`
                      : '—'
                    : filteredAvgScore !== null
                      ? `${filteredAvgScore}${getScoreSuffix(session)}`
                      : '—'
                }
                detail={
                  isGame
                    ? `${filteredCompleted.length} student${filteredCompleted.length === 1 ? '' : 's'} played`
                    : `${filteredCompleted.length} of ${filteredResponses.length} students finished`
                }
                note={
                  (filteredAvgScore !== null && avgIsProvisional) ||
                  avgSkippedAwaiting > 0 ? (
                    <p
                      className="font-sans font-semibold text-amber-800"
                      style={{
                        fontSize:
                          'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
                      }}
                    >
                      Written answers need grading.
                    </p>
                  ) : undefined
                }
              />

              {showFinalScoreRow && (
                <FinalScoreRow
                  value={shownPolicy}
                  onChange={(p) => void changeFinalScore(p)}
                />
              )}

              {!isReview && (
                <ScoreDistribution
                  completed={filteredCompleted}
                  questions={quiz.questions}
                  session={session}
                  fibGrading={fibGrading}
                  finalPctFor={finalPctFor}
                />
              )}

              {/* Drill-down rows */}
              <div
                className="flex flex-col"
                style={{ gap: 'min(6px, 1.5cqmin)' }}
              >
                <ResultsDrillRow
                  label={questionsLabel}
                  detail={`${quiz.questions.length} question${quiz.questions.length === 1 ? '' : 's'}`}
                  onClick={() => setScreen('questions')}
                  anchor={tourTypeAttr('quiz-results.drill-questions', 'quiz')}
                />
                {hasTargetsScreen && (
                  <ResultsDrillRow
                    label={groupBy === 'dok' ? 'DOK' : 'Targets'}
                    detail={`${shownTargetStats.targets.filter((row) => row.servedCount > 0).length} ${groupBy === 'dok' ? 'level' : 'target'}${
                      shownTargetStats.targets.filter(
                        (row) => row.servedCount > 0
                      ).length === 1
                        ? ''
                        : 's'
                    }`}
                    onClick={() => setScreen('targets')}
                    anchor={tourTypeAttr('quiz-results.drill-targets', 'quiz')}
                  />
                )}
                <ResultsDrillRow
                  label="Students"
                  detail={`${filteredResponses.length} student${filteredResponses.length === 1 ? '' : 's'}`}
                  onClick={() => setScreen('students')}
                  anchor={tourTypeAttr('quiz-results.drill-students', 'quiz')}
                />
              </div>

              {isReview && ranking.length > 0 && (
                <ReviewRanking rows={ranking} resolveName={resolveShownName} />
              )}
            </div>
          )}
          {effectiveScreen === 'questions' && (
            <QuestionsScreen
              questions={quiz.questions}
              responses={filteredResponses}
              fibGrading={fibGrading}
              resolveStudentName={resolveTargetStudentName}
              formatStudentName={formatStudentName}
              showStudentNames={!plcView}
              onSelectStudents={handleSelectStudents}
              onOpenStudent={handleOpenStudent}
            />
          )}
          {effectiveScreen === 'targets' && hasTargetsScreen && (
            <QuizTargetResults
              quizTitle={quiz.title}
              responses={filteredResponses}
              stats={shownTargetStats}
              groupBy={groupBy}
              onGroupByChange={
                dokOn && hasTargetResults && hasDokResults
                  ? setGroupByChoice
                  : undefined
              }
              resolveName={resolveShownName}
              resolveExportName={resolveTargetExportName}
            />
          )}
          {effectiveScreen === 'students' && (
            <StudentsScreen
              levelsOn={levelsOn && studentView.levels}
              rubricFor={printRubric}
              liveLogByKey={liveLogByKey}
              paperCopyBatchIds={paperCopyBatchIds}
              quizTitle={quiz.title}
              responses={filteredResponses}
              questions={quiz.questions}
              resolveName={resolveShownName}
              resolveCopyName={resolveTargetStudentName}
              targetStats={targetStats}
              canGradeQuestion={canGradeQuestion}
              onOpenGrader={openGrader}
              tabWarningsEnabled={tabWarningsEnabled ?? true}
              session={session}
              onDeleteResponse={onDeleteResponse}
              onUnlockResultsForStudent={onUnlockResultsForStudent}
              resultsTabWarningThreshold={
                session?.protection?.tabWarningThreshold ?? 3
              }
              addToast={addToast}
              fibGrading={fibGrading}
              studentResultsActions={studentResultsActions}
              onPrintStudents={canPrintResults ? openPrint : undefined}
              onReopenStudents={
                !plcView && !isReview && onReopenStudent
                  ? handleReopenStudents
                  : undefined
              }
              reopenBlockedReason={reopenBlockedReason}
              onSubmitStudents={
                !plcView && !isReview && onSubmitStudent
                  ? handleSubmitStudents
                  : undefined
              }
              expandedKey={expandedStudentKey}
              onExpandedKeyChange={setExpandedStudentKey}
              onSaveCountedChoices={saveCountedChoicesFor}
              renderUploadAudio={renderUploadAudio}
              onAcceptFibAnswer={acceptFibAnswerFor}
              focusKey={focusStudentKey}
              onFocused={() => setFocusStudentKey(null)}
              finalOverlay={finalOverlay}
              overlayNow={overlayNow}
              finalPctFor={finalPctFor}
              // Hidden names sort by the masked label so the order can't hint at real last names.
              sortNameFor={hideNames ? resolveShownName : printSortName}
              view={studentView}
              onViewChange={changeStudentView}
            />
          )}
        </div>
      )}

      {/* Footer — primary actions live here, mirroring the monitor shell */}
      {effectiveScreen === 'home' && (
        <div
          className="flex items-center border-t border-brand-gray-lightest shrink-0"
          style={{
            gap: 'min(8px, 2cqmin)',
            padding: 'min(10px, 2.5cqmin) min(12px, 3cqmin)',
          }}
        >
          {(hasWrittenQuestions || overrideAutoScores) && !isReview && (
            <button
              onClick={() => openGrader()}
              {...tourTypeAttr('quiz-grading.open', 'quiz')}
              className="inline-flex items-center bg-white border border-brand-gray-lighter hover:border-brand-blue-light text-brand-blue-primary font-sans font-semibold rounded-md transition-colors"
              style={{
                gap: 'min(6px, 1.5cqmin)',
                padding: 'min(8px, 2cqmin) min(14px, 3cqmin)',
                fontSize:
                  'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              <Pencil
                style={{
                  width: 'min(14px, 4.5cqmin)',
                  height: 'min(14px, 4.5cqmin)',
                }}
              />
              {t('quizMediaResponse.results.gradeButton')}
            </button>
          )}
          {onPublishScores && !isReview && (
            <button
              type="button"
              onClick={onPublishScores}
              {...tourTypeAttr('quiz-results.publish', 'quiz')}
              className={footerButtonClass}
              style={footerButtonStyle}
            >
              <Eye aria-hidden style={footerIcon} />
              Publish results
            </button>
          )}
          {/* Admin-managed `google-classroom` gate hides the draft grade-push
              entry point for users below the doc's minTier. */}
          {showClassroomPush && (
            <Button
              onClick={() => void handlePushGrades()}
              {...tourTypeAttr('quiz-results.push-grades', 'quiz')}
              disabled={pushingGrades}
              type="button"
              textCase="sentence"
              size="sm"
              style={{
                gap: 'min(6px, 1.5cqmin)',
                padding: 'min(8px, 2cqmin) min(14px, 3cqmin)',
                fontSize:
                  'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {pushingGrades ? (
                <Loader2
                  className="animate-spin"
                  style={{
                    width: 'min(14px, 4.5cqmin)',
                    height: 'min(14px, 4.5cqmin)',
                  }}
                />
              ) : (
                <GraduationCap
                  style={{
                    width: 'min(14px, 4.5cqmin)',
                    height: 'min(14px, 4.5cqmin)',
                  }}
                />
              )}
              Push Grades
            </Button>
          )}
          {toolColumnPush.dialog}
          {showSchoologyPush && (
            <Button
              onClick={() =>
                void (ltiAttachment
                  ? handlePushSchoologyGrades()
                  : toolColumnPush.start())
              }
              {...tourTypeAttr('quiz-results.push-schoology', 'quiz')}
              disabled={
                ltiAttachment
                  ? pushingSchoologyGrades || schoologyGrades.length === 0
                  : toolColumnPush.busy
              }
              type="button"
              textCase="sentence"
              size="sm"
              style={{
                gap: 'min(6px, 1.5cqmin)',
                padding: 'min(8px, 2cqmin) min(14px, 3cqmin)',
                fontSize:
                  'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {pushingSchoologyGrades || toolColumnPush.busy ? (
                <Loader2
                  className="animate-spin"
                  style={{
                    width: 'min(14px, 4.5cqmin)',
                    height: 'min(14px, 4.5cqmin)',
                  }}
                />
              ) : (
                <Send
                  style={{
                    width: 'min(14px, 4.5cqmin)',
                    height: 'min(14px, 4.5cqmin)',
                  }}
                />
              )}
              Push to Schoology
            </Button>
          )}
          <div
            className="ml-auto flex items-center shrink-0"
            style={{ gap: 'min(6px, 1.5cqmin)' }}
          >
            {isReview && filteredCompleted.length > 0 && (
              <button
                type="button"
                onClick={handleScoreboardClick}
                disabled={namesLoading}
                aria-label="Send to Scoreboard"
                {...tourTypeAttr('quiz-results.scoreboard', 'quiz')}
                title={
                  namesLoading ? NAMES_LOADING_TITLE : 'Send to Scoreboard'
                }
                className={footerButtonClass}
                style={footerIconButtonStyle}
              >
                <Trophy aria-hidden style={footerIcon} />
              </button>
            )}
            {sheetRefresh && (
              <button
                type="button"
                onClick={sheetRefresh.run}
                {...tourTypeAttr('quiz-results.sheet-refresh', 'quiz')}
                disabled={sheetRefresh.busy || namesLoading}
                aria-label={sheetRefresh.label}
                title={namesLoading ? NAMES_LOADING_TITLE : sheetRefresh.label}
                className={footerButtonClass}
                style={footerIconButtonStyle}
              >
                {sheetRefresh.busy ? (
                  <Loader2
                    aria-hidden
                    className="animate-spin"
                    style={footerIcon}
                  />
                ) : (
                  <RefreshCw aria-hidden style={footerIcon} />
                )}
              </button>
            )}
            {exportUrl && (
              <a
                href={exportUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={footerButtonClass}
                style={footerButtonStyle}
              >
                <ExternalLink aria-hidden style={footerIcon} />
                Open Sheet
              </a>
            )}
            {showSheetsExport && (
              <button
                type="button"
                onClick={() => void handleExport()}
                disabled={
                  exporting ||
                  responses.length === 0 ||
                  outward.locked ||
                  namesLoading
                }
                title={namesLoading ? NAMES_LOADING_TITLE : outward.lockedTitle}
                {...tourTypeAttr('quiz-results.export-sheets', 'quiz')}
                className={footerButtonClass}
                style={footerButtonStyle}
              >
                {exporting ? (
                  <Loader2
                    aria-hidden
                    className="animate-spin"
                    style={footerIcon}
                  />
                ) : (
                  <FileSpreadsheet aria-hidden style={footerIcon} />
                )}
                Export to Sheets
              </button>
            )}
          </div>
          {/* Anchored separately from the footer buttons so deleting the last
              completed student can't unmount the prompt mid-interaction. */}
          {showScoreboardPrompt && (
            <div className="relative shrink-0">
              <div
                ref={scoreboardPromptRef}
                className="absolute right-0 bottom-full mb-2 bg-white rounded-2xl shadow-xl border border-brand-blue-primary/10 z-50 animate-in fade-in slide-in-from-bottom-2 duration-200"
                style={{
                  padding: 'min(16px, 4cqmin)',
                  width: 'max(220px, 50cqw)',
                }}
              >
                <SectionLabel
                  as="p"
                  size="inherit"
                  weight="black"
                  tracking="wider"
                  tone="brandDark"
                  space="none"
                  className="text-center"
                  style={{
                    fontSize:
                      'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
                    marginBottom: 'min(12px, 3cqmin)',
                  }}
                >
                  How should students appear?
                </SectionLabel>
                <div
                  className="flex flex-col"
                  style={{ gap: 'min(8px, 2cqmin)' }}
                >
                  <Button
                    onClick={() => handleSendToScoreboard('name')}
                    {...tourTypeAttr('quiz-results.scoreboard-names', 'quiz')}
                    type="button"
                    textCase="sentence"
                    size="sm"
                    shape="xl"
                    fullWidth
                    style={{
                      gap: 'min(8px, 2cqmin)',
                      padding: 'min(10px, 2.5cqmin) min(14px, 3.5cqmin)',
                      fontSize:
                        'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    <User
                      style={{
                        width: 'min(16px, 4cqmin)',
                        height: 'min(16px, 4cqmin)',
                      }}
                    />
                    Student Names
                  </Button>
                  <button
                    onClick={() => handleSendToScoreboard('pin')}
                    {...tourTypeAttr('quiz-results.scoreboard-pins', 'quiz')}
                    className="flex items-center w-full bg-slate-100 hover:bg-slate-200 text-brand-blue-dark font-bold rounded-xl transition-all active:scale-95"
                    style={{
                      gap: 'min(8px, 2cqmin)',
                      padding: 'min(10px, 2.5cqmin) min(14px, 3.5cqmin)',
                      fontSize:
                        'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    <Hash
                      style={{
                        width: 'min(16px, 4cqmin)',
                        height: 'min(16px, 4cqmin)',
                      }}
                    />
                    PINs Only
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {canPrintResults && printSelection !== undefined && (
        <ResultsPrintModal
          quiz={quiz}
          responses={filteredResponses}
          initialSelection={printSelection}
          resolveName={resolveTargetStudentName}
          resolveShownName={resolveShownName}
          sortNameFor={printSortName}
          targetsFor={printTargets}
          gradeFn={printGradeFn}
          modified={fibGrading}
          rubricFor={printRubric}
          drawOrder={!!session?.bankSlots?.length}
          periodOrder={printPeriodOrder}
          rosters={printRosters}
          listNameFor={printListName}
          sessionLive={!!session && session.status !== 'ended'}
          sheetsAvailable={paperSheetsEnabled}
          reportChoice
          teacherUid={user?.uid ?? null}
          sessionId={session?.id}
          writtenReturnMode={session?.writtenReturnMode}
          resolvePaperCrop={resolvePaperCrop}
          earlierAttempts={printAttempts ?? undefined}
          onClose={() => {
            setPrintSelection(undefined);
            setPrintAttempts(null);
          }}
          onError={(message) => addToast(message, 'error')}
        />
      )}

      {showGrader && session?.id && user?.uid && (
        <FreeResponseGrader
          quiz={quiz}
          responses={responses}
          headerAccent={LIBRARY_HEADER_ACCENTS[session.widgetKind ?? 'quiz']}
          attemptsByResponseKey={graderAttempts}
          countedChoices={
            saveCountedChoicesFor && session?.sections
              ? { sections: session.sections, onSave: saveCountedChoicesFor }
              : undefined
          }
          displayNameByResponseKey={
            hideNames ? maskedNameByResponseKey : graderNameByResponseKey
          }
          initialTarget={graderTarget}
          renderNormingFlag={
            normingEnabled
              ? (answer) => (
                  <PlcNormingFlagControl
                    key={normingFlagKey(
                      answer.responseKey,
                      answer.questionId,
                      answer.slot
                    )}
                    sessionId={session.id}
                    {...answer}
                    level={
                      myNormingFlags.get(
                        normingFlagKey(
                          answer.responseKey,
                          answer.questionId,
                          answer.slot
                        )
                      ) ?? null
                    }
                    labels={normingLabels}
                    onError={(message) => addToast(message, 'error')}
                  />
                )
              : undefined
          }
          teacherUid={user.uid}
          resolveTakeUrl={showMediaGrading ? resolveTakeUrl : undefined}
          renderUploadAudio={
            renderUploadAudio
              ? (args) =>
                  renderUploadAudio({
                    ...args,
                    questionNumber:
                      quiz.questions.findIndex(
                        (q) => q.id === args.questionId
                      ) + 1,
                    variant: 'button',
                  })
              : undefined
          }
          sessionId={session.id}
          paperPrivate={paperPrivate}
          resolvePaperCrop={resolvePaperCrop}
          paperActions={paperActions}
          onConnectDrive={() => void connectDrive()}
          onSaveGrade={saveGraderGrade}
          onSaveBackTranslation={saveBackTranslation}
          onClearGrade={clearGraderGrade}
          overrideAutoScores={overrideAutoScores}
          fibGrading={fibGrading}
          overridesBySourcedId={overridesBySourcedId}
          targetRefKeyByStudentUid={targetRefKeyByStudentUid}
          graderMode={quizGraderMode}
          autoAdvance={quizGraderAutoAdvance}
          onGraderModeChange={(mode) =>
            void updateAccountPreferences({ quizGraderMode: mode }).catch(
              () => undefined
            )
          }
          onAutoAdvanceChange={(enabled) =>
            void updateAccountPreferences({
              quizGraderAutoAdvance: enabled,
            }).catch(() => undefined)
          }
          onSaveRubric={saveRubricAndRescore}
          onAttachRubric={plcView || isReview ? undefined : onAttachRubric}
          classFilter={periodFilter}
          classOptions={availablePeriods}
          onClassFilterChange={setPeriodFilter}
          onClose={() => {
            setShowGrader(false);
            setGraderTarget(undefined);
          }}
        />
      )}
    </div>
  );
};

// ─── Screens ──────────────────────────────────────────────────────────────────

const ReviewRanking: React.FC<{
  rows: ReviewRankRow[];
  resolveName: (response: QuizResponse) => string;
}> = ({ rows, resolveName }) => (
  <div className="flex flex-col" style={{ gap: 'min(6px, 1.5cqmin)' }}>
    <SectionLabel
      as="p"
      size="inherit"
      weight="semibold"
      tracking="wider"
      tone="brand"
      space="none"
      className="font-sans"
      style={{
        fontSize: 'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      Final ranking
    </SectionLabel>
    <ol className="flex flex-col" aria-label="Final ranking">
      {rows.map((row) => (
        <li
          key={getResponseDocKey(row.response)}
          className="flex items-center border-b border-brand-gray-lightest last:border-b-0"
          style={{
            gap: 'min(10px, 2.5cqmin)',
            padding: 'min(6px, 1.5cqmin) min(4px, 1cqmin)',
            fontSize: 'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          <span
            className="shrink-0 font-sans font-bold text-brand-blue-dark tabular-nums text-right"
            style={{ width: 'min(28px, 8cqmin)' }}
          >
            {row.rank}
          </span>
          <span className="flex-1 min-w-0 truncate font-sans text-brand-gray-dark">
            {resolveName(row.response)}
          </span>
          <span className="shrink-0 font-sans font-semibold text-brand-blue-dark tabular-nums">
            {row.score.toLocaleString()} pts
          </span>
        </li>
      ))}
    </ol>
  </div>
);

const ScoreDistribution: React.FC<{
  completed: QuizResponse[];
  questions: QuizQuestion[];
  session?: import('@/types').QuizSession | null;
  fibGrading?: FibGradingContext | null;
  /** The Final score percent where it differs from the latest attempt. */
  finalPctFor?: (r: QuizResponse) => number | null;
}> = ({ completed, questions, session, fibGrading, finalPctFor }) => {
  // ⚡ Bolt: Pre-calculate scores for all completed responses once
  // This avoids calculating `getResponseScore` inside the `buckets.map` filter
  // which was O(B*R*Q), changing it to O(R*Q + B*R).
  // Distribution chart always uses percentage scores for meaningful bucketing,
  // even when gamification is active (points would not fit 0-100% buckets).
  const completedScores = React.useMemo(() => {
    return classStatResponses(
      completed.filter((r) => canScoreResponse(r, questions)),
      questions,
      session
    ).map(
      (r) =>
        finalPctFor?.(r) ?? getResponseScore(r, questions, session, fibGrading)
    );
  }, [completed, questions, session, fibGrading, finalPctFor]);

  // Denominator is the scoreable population, so unscoreable responses can't make the buckets under-sum.
  return <ScoreDistributionBars scores={completedScores} />;
};

const EMPTY_QUESTION_STAT: QuestionStat = {
  answered: 0,
  autoTotal: 0,
  correct: 0,
  manualTotal: 0,
  graded: 0,
  scoredCount: 0,
  ratioSum: 0,
  averagePct: null,
};

type QuestionSort = 'order' | 'missed';

const pctOf = (count: number, total: number): number =>
  total > 0 ? Math.round((count / total) * 100) : 0;

const SMALL_TEXT = {
  fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
} as const;
const SMALL_ICON = {
  width: 'min(12px, 3.8cqmin)',
  height: 'min(12px, 3.8cqmin)',
} as const;

const SelectStudentsButton: React.FC<{
  students: DrilldownStudent[];
  onSelect: (keys: string[]) => void;
  anchor?: TourAnchorAttrs;
}> = ({ students, onSelect, anchor }) => (
  <button
    {...anchor}
    type="button"
    onClick={() => onSelect(students.map((s) => s.responseKey))}
    {...tourTypeAttr('quiz-results.select-students', 'quiz')}
    className="inline-flex items-center font-sans font-semibold text-brand-blue-primary hover:text-brand-blue-dark hover:underline rounded-sm focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-blue-primary"
    style={{
      ...SMALL_TEXT,
      gap: 'min(4px, 1cqmin)',
      marginTop: 'min(4px, 1cqmin)',
    }}
  >
    <UserCheck aria-hidden style={SMALL_ICON} />
    Select these students
  </button>
);

/** Picture-only answers of the open question, by label. */
const PicturesContext = React.createContext<ReadonlyMap<string, AnswerPicture>>(
  new Map()
);

/** An answer label with its picture when the answer is only a picture. */
const ResultLabel: React.FC<{ text: string }> = ({ text }) => (
  <AnswerPictureText
    text={text}
    pictures={React.useContext(PicturesContext)}
    showLabel
    size="min(32px, 8cqmin)"
  />
);

/** One distribution line; with names shown it toggles its name chips (D16). */
const DistributionRow: React.FC<{
  label: string;
  count: number;
  total: number;
  correct: boolean;
  countLabel: string;
  students: DrilldownStudent[];
  studentsLabel: string;
  isOpen: boolean;
  onToggle: () => void;
  showStudentNames: boolean;
  formatStudentName: (student: DrilldownStudent) => string;
  onSelectStudents?: (keys: string[]) => void;
  onOpenStudent?: (responseKey: string) => void;
}> = ({
  label,
  count,
  total,
  correct,
  countLabel,
  students,
  studentsLabel,
  isOpen,
  onToggle,
  showStudentNames,
  formatStudentName,
  onSelectStudents,
  onOpenStudent,
}) => {
  const pct = pctOf(count, total);
  const canOpen = showStudentNames && students.length > 0;
  const line = (
    <>
      <span
        className="flex items-center justify-between"
        style={{ gap: 'min(8px, 2cqmin)' }}
      >
        <span
          className={`flex items-center min-w-0 font-sans ${correct ? 'text-emerald-700 font-semibold' : 'text-brand-gray-darkest'}`}
          style={{ ...SMALL_TEXT, gap: 'min(4px, 1cqmin)' }}
        >
          {canOpen && (
            <ChevronRight
              aria-hidden
              className={`shrink-0 transition-transform ${isOpen ? 'rotate-90' : ''}`}
              style={SMALL_ICON}
            />
          )}
          {correct && (
            <CheckCircle2
              aria-label="Correct answer"
              className="shrink-0"
              style={SMALL_ICON}
            />
          )}
          <span className="truncate">
            <ResultLabel text={label} />
          </span>
        </span>
        <span
          className="font-sans text-brand-gray-dark tabular-nums shrink-0"
          style={SMALL_TEXT}
        >
          {countLabel} · {pct}%
        </span>
      </span>
      <span
        aria-hidden
        className="block bg-brand-gray-lightest rounded-full overflow-hidden"
        style={{
          height: 'min(6px, 1.5cqmin)',
          marginTop: 'min(3px, 0.8cqmin)',
        }}
      >
        <span
          className={`block h-full rounded-full ${correct ? 'bg-emerald-500' : 'bg-brand-gray-light'}`}
          style={{ width: `${pct}%` }}
        />
      </span>
    </>
  );
  return (
    <li>
      {canOpen ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={isOpen}
          {...tourFieldAttr('quiz-results.outcome-row', 'quiz', label)}
          className="block w-full text-left rounded-sm hover:bg-brand-gray-lightest/60 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-blue-primary"
        >
          {line}
        </button>
      ) : (
        line
      )}
      {canOpen && isOpen && (
        <div role="group" aria-label={studentsLabel}>
          <DrilldownNameList
            students={students}
            formatStudentName={formatStudentName}
            onOpenStudent={onOpenStudent}
          />
          {onSelectStudents && (
            <SelectStudentsButton
              students={students}
              onSelect={onSelectStudents}
            />
          )}
        </div>
      )}
    </li>
  );
};

/** One Ordering key item: how many had it in order, and who had it out of order. */
const OrderingItemRow: React.FC<{
  row: DrilldownOrderingItemRow;
  total: number;
  isOpen: boolean;
  onToggle: () => void;
  showStudentNames: boolean;
  formatStudentName: (student: DrilldownStudent) => string;
  onSelectStudents?: (keys: string[]) => void;
  onOpenStudent?: (responseKey: string) => void;
}> = ({
  row,
  total,
  isOpen,
  onToggle,
  showStudentNames,
  formatStudentName,
  onSelectStudents,
  onOpenStudent,
}) => {
  const pct = pctOf(row.inOrderCount, total);
  const outCount = row.outOfOrder.length;
  const canOpen = showStudentNames && outCount > 0;
  const outText =
    outCount === 0
      ? null
      : `${outCount} out of order${row.usualSpot === null ? '' : `, ${outCount === 1 ? 'put' : 'often put'} ${ordinal(row.usualSpot)}`}`;
  const outLine = outText && (
    <span
      className="flex items-center font-sans font-medium text-brand-red-dark"
      style={{ ...SMALL_TEXT, gap: 'min(4px, 1cqmin)' }}
    >
      {canOpen && (
        <ChevronRight
          aria-hidden
          className={`shrink-0 transition-transform ${isOpen ? 'rotate-90' : ''}`}
          style={SMALL_ICON}
        />
      )}
      <XCircle aria-hidden className="shrink-0" style={SMALL_ICON} />
      {outText}
    </span>
  );
  return (
    <li
      className="grid"
      data-testid={`ordering-item-${row.position}`}
      style={{
        gridTemplateColumns: 'min(20px, 5cqmin) minmax(0, 1fr)',
        columnGap: 'min(6px, 1.5cqmin)',
      }}
    >
      <span
        className="font-sans font-semibold text-brand-gray-primary tabular-nums text-right"
        style={SMALL_TEXT}
      >
        {row.position}.
      </span>
      <div className="min-w-0">
        <span
          className="flex items-start justify-between"
          style={{ gap: 'min(8px, 2cqmin)' }}
        >
          <span
            className="font-sans text-brand-gray-darkest min-w-0 wrap-break-word"
            style={SMALL_TEXT}
          >
            <ResultLabel text={row.label} />
          </span>
          <span
            className="font-sans text-brand-gray-dark tabular-nums shrink-0"
            style={SMALL_TEXT}
          >
            {`${row.inOrderCount} in order · ${pct}%`}
          </span>
        </span>
        <span
          aria-hidden
          className="block bg-brand-gray-lightest rounded-full overflow-hidden"
          style={{
            height: 'min(6px, 1.5cqmin)',
            marginTop: 'min(3px, 0.8cqmin)',
          }}
        >
          <span
            className="block h-full rounded-full bg-emerald-500"
            style={{ width: `${pct}%` }}
          />
        </span>
        {outLine &&
          (canOpen ? (
            <button
              type="button"
              onClick={onToggle}
              aria-expanded={isOpen}
              {...tourFieldAttr(
                'quiz-results.ordering-item-row',
                'quiz',
                String(row.position)
              )}
              className="block text-left rounded-sm hover:bg-brand-gray-lightest/60 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-blue-primary"
              style={{ marginTop: 'min(3px, 0.8cqmin)' }}
            >
              {outLine}
            </button>
          ) : (
            <span className="block" style={{ marginTop: 'min(3px, 0.8cqmin)' }}>
              {outLine}
            </span>
          ))}
        {canOpen && isOpen && (
          <div role="group" aria-label={`Out of order: ${row.label}`}>
            <DrilldownNameList
              students={row.outOfOrder}
              formatStudentName={formatStudentName}
              onOpenStudent={onOpenStudent}
            />
            {onSelectStudents && (
              <SelectStudentsButton
                students={row.outOfOrder}
                onSelect={onSelectStudents}
              />
            )}
          </div>
        )}
      </div>
    </li>
  );
};

const OUTCOME_COLUMNS: {
  key: 'correct' | 'partial' | 'incorrect';
  label: string;
  icon: typeof CheckCircle2;
  className: string;
}[] = [
  {
    key: 'correct',
    label: 'Correct',
    icon: CheckCircle2,
    className: 'text-emerald-700',
  },
  {
    key: 'partial',
    label: 'Partial',
    icon: MinusCircle,
    className: 'text-amber-700',
  },
  {
    key: 'incorrect',
    label: 'Incorrect',
    icon: XCircle,
    className: 'text-brand-red-primary',
  },
];

const OUTCOME_STRIPS: {
  key: 'ungraded' | 'noAnswer' | 'excused' | 'notChosen';
  label: string;
}[] = [
  { key: 'ungraded', label: 'Ungraded' },
  { key: 'noAnswer', label: 'No answer' },
  { key: 'excused', label: 'Excused' },
  { key: 'notChosen', label: 'Not chosen' },
];

const QuestionDrilldownPanel: React.FC<{
  id: string;
  drilldown: QuestionDrilldown;
  showStudentNames: boolean;
  formatStudentName: (student: DrilldownStudent) => string;
  onSelectStudents?: (keys: string[]) => void;
  onOpenStudent?: (responseKey: string) => void;
  isOrdering: boolean;
  pictures: ReadonlyMap<string, AnswerPicture>;
  /** The question's explanations, shown to the teacher when the feature is on. */
  explanation?: ReturnType<typeof explanationsForQuestion>;
}> = ({
  pictures,
  explanation,
  id,
  drilldown,
  showStudentNames,
  formatStudentName,
  onSelectStudents,
  onOpenStudent,
  isOrdering,
}) => {
  const { t } = useTranslation();
  const openStudent = showStudentNames ? onOpenStudent : undefined;
  const selectStudents = showStudentNames ? onSelectStudents : undefined;
  const [openRows, setOpenRows] = useState<Set<string>>(() => new Set());
  const toggleRow = (key: string) =>
    setOpenRows((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const { servedCount, outcomes, distribution } = drilldown;
  const columns = OUTCOME_COLUMNS.filter(
    (c) => c.key !== 'partial' || outcomes.partial.length > 0
  );
  const strips = OUTCOME_STRIPS.filter((s) => outcomes[s.key].length > 0);
  const rowProps = (key: string) => ({
    total: servedCount,
    isOpen: openRows.has(key),
    onToggle: () => toggleRow(key),
    showStudentNames,
    formatStudentName,
    onSelectStudents: selectStudents,
    onOpenStudent: openStudent,
  });

  return (
    <PicturesContext.Provider value={pictures}>
      <div
        id={id}
        className="flex flex-col border-t border-brand-gray-lightest"
        style={{
          gap: 'min(10px, 2.5cqmin)',
          marginTop: 'min(8px, 2cqmin)',
          paddingTop: 'min(8px, 2cqmin)',
        }}
      >
        {servedCount === 0 && (
          <p className="font-sans text-brand-gray-primary" style={SMALL_TEXT}>
            No students have answered this question yet.
          </p>
        )}

        {explanation && (
          <div className="font-sans text-brand-gray-dark" style={SMALL_TEXT}>
            <SectionLabel
              as="p"
              size="inherit"
              weight="semibold"
              tracking="wider"
              tone="gray"
              space="none"
              style={{
                fontSize:
                  'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {t('quizExplanations.heading', 'Explanation')}
            </SectionLabel>
            {explanation.explanation && (
              <p className="whitespace-pre-wrap">{explanation.explanation}</p>
            )}
            {Object.entries(explanation.options ?? {}).map(([option, text]) => (
              <p key={option} className="wrap-break-word">
                <span className="font-semibold">{option}:</span> {text}
              </p>
            ))}
          </div>
        )}

        {servedCount > 0 &&
          isOrdering &&
          (drilldown.orderingItems?.length ?? 0) > 0 && (
            <div>
              <SectionLabel
                as="p"
                size="inherit"
                weight="semibold"
                tracking="wider"
                tone="gray"
                space="none"
                className="font-sans"
                style={{
                  fontSize:
                    'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                Items in the correct order
              </SectionLabel>
              <ol
                className="flex flex-col"
                style={{
                  gap: 'min(6px, 1.5cqmin)',
                  marginTop: 'min(4px, 1cqmin)',
                }}
              >
                {drilldown.orderingItems?.map((row) => (
                  <OrderingItemRow
                    key={row.key}
                    {...rowProps(`item:${row.key}`)}
                    row={row}
                  />
                ))}
              </ol>
            </div>
          )}

        {servedCount > 0 &&
          !isOrdering &&
          distribution.kind !== 'none' &&
          distribution.rows.length > 0 && (
            <div>
              <SectionLabel
                as="p"
                size="inherit"
                weight="semibold"
                tracking="wider"
                tone="gray"
                space="none"
                className="font-sans"
                style={{
                  fontSize:
                    'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                {distribution.kind === 'pairs'
                  ? 'Pairs matched correctly'
                  : distribution.kind === 'orders'
                    ? 'Most common wrong orders'
                    : 'Answers'}
              </SectionLabel>
              <ul
                className="flex flex-col"
                style={{
                  gap: 'min(6px, 1.5cqmin)',
                  marginTop: 'min(4px, 1cqmin)',
                }}
              >
                {distribution.kind === 'pairs'
                  ? distribution.rows.map((row) => (
                      <DistributionRow
                        key={row.key}
                        {...rowProps(row.key)}
                        label={`${row.prompt} → ${row.answer}`}
                        count={row.correctCount}
                        correct={false}
                        countLabel={`${row.correctCount} correct`}
                        students={row.missedBy}
                        studentsLabel={`Missed ${row.prompt}`}
                      />
                    ))
                  : distribution.rows.map((row) => (
                      <DistributionRow
                        key={row.key}
                        {...rowProps(row.key)}
                        label={row.label || '(blank)'}
                        count={row.students.length}
                        correct={row.isCorrect}
                        countLabel={`${row.students.length}`}
                        students={row.students}
                        studentsLabel={`Answered ${plainMathText(row.label)}`}
                      />
                    ))}
              </ul>
            </div>
          )}

        {servedCount > 0 && (
          <div
            className="grid"
            style={{
              gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))`,
              gap: 'min(8px, 2cqmin)',
            }}
          >
            {columns.map((c) => {
              const list = outcomes[c.key];
              const Marker = c.icon;
              return (
                <div key={c.key} data-testid={`drilldown-column-${c.key}`}>
                  <p
                    className="flex items-center font-sans font-semibold text-brand-gray-dark"
                    style={{ ...SMALL_TEXT, gap: 'min(4px, 1cqmin)' }}
                  >
                    <Marker
                      aria-hidden
                      className={`shrink-0 ${c.className}`}
                      style={SMALL_ICON}
                    />
                    {`${c.label} · ${list.length} (${pctOf(list.length, servedCount)}%)`}
                  </p>
                  {showStudentNames && list.length > 0 && (
                    <DrilldownNameList
                      students={list}
                      formatStudentName={formatStudentName}
                      onOpenStudent={openStudent}
                    />
                  )}
                  {selectStudents && list.length > 0 && (
                    <SelectStudentsButton
                      students={list}
                      onSelect={selectStudents}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}

        {strips.map((s) => (
          <div
            key={s.key}
            data-testid={`drilldown-strip-${s.key}`}
            className="border-t border-brand-gray-lightest"
            style={{ paddingTop: 'min(6px, 1.5cqmin)' }}
          >
            <p
              className="font-sans font-semibold text-brand-gray-dark"
              style={SMALL_TEXT}
            >
              {`${s.label} · ${outcomes[s.key].length}`}
            </p>
            {showStudentNames && (
              <DrilldownNameList
                students={outcomes[s.key]}
                formatStudentName={formatStudentName}
                onOpenStudent={openStudent}
              />
            )}
            {selectStudents && (
              <SelectStudentsButton
                students={outcomes[s.key]}
                onSelect={selectStudents}
              />
            )}
          </div>
        ))}
      </div>
    </PicturesContext.Provider>
  );
};

const QuestionsScreen: React.FC<{
  questions: QuizData['questions'];
  responses: QuizResponse[];
  fibGrading?: FibGradingContext | null;
  resolveStudentName: (response: QuizResponse) => string;
  /** The single place a drill-down student becomes display text. */
  formatStudentName: (student: DrilldownStudent) => string;
  /** False in the PLC view: counts and percentages only (D24). */
  showStudentNames: boolean;
  onSelectStudents?: (keys: string[]) => void;
  onOpenStudent?: (responseKey: string) => void;
}> = ({
  questions,
  responses,
  fibGrading,
  resolveStudentName,
  formatStudentName,
  showStudentNames,
  onSelectStudents,
  onOpenStudent,
}) => {
  const { t } = useTranslation();
  const [sortBy, setSortBy] = useState<QuestionSort>('order');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const gradeFn = React.useMemo(
    () => makeQuestionGradeFn(fibGrading),
    [fibGrading]
  );
  const questionStats = React.useMemo(
    () => computeQuestionStats(questions, responses, gradeFn),
    [responses, questions, gradeFn]
  );
  const drilldowns = React.useMemo(
    () =>
      computeQuestionDrilldowns(
        questions,
        responses,
        resolveStudentName,
        gradeFn
      ),
    [questions, responses, resolveStudentName, gradeFn]
  );

  const rows = React.useMemo(() => {
    const built = questions.map((q, index) => {
      const stats = questionStats.get(q.id) ?? EMPTY_QUESTION_STAT;
      const autoPct =
        stats.autoTotal > 0
          ? Math.round((stats.correct / stats.autoTotal) * 100)
          : null;
      // Until a mixed question's addendum is graded, the auto part is all that is known.
      return { q, index, stats, pct: stats.averagePct ?? autoPct };
    });
    if (sortBy === 'order') return built;
    return [...built].sort(
      (a, b) =>
        (a.pct ?? Number.POSITIVE_INFINITY) -
          (b.pct ?? Number.POSITIVE_INFINITY) || a.index - b.index
    );
  }, [questions, questionStats, sortBy]);

  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="flex flex-col" style={{ gap: 'min(6px, 1.5cqmin)' }}>
      {questions.length > 1 && (
        <div
          role="group"
          aria-label="Sort questions"
          className="flex flex-wrap"
          style={{ gap: 'min(4px, 1cqmin)' }}
        >
          {(
            [
              ['order', 'Quiz order'],
              ['missed', 'Most missed'],
            ] as const
          ).map(([value, label]) => {
            const on = sortBy === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => setSortBy(value)}
                {...tourFieldAttr('quiz-results.question-sort', 'quiz', value)}
                aria-pressed={on}
                className={`rounded-full border font-sans transition-colors ${
                  on
                    ? 'bg-brand-blue-lighter border-brand-blue-primary text-brand-blue-dark'
                    : 'bg-white border-brand-gray-lighter text-brand-gray-primary'
                }`}
                style={{
                  fontSize:
                    'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
                  padding: 'min(2px, 0.5cqmin) min(8px, 2cqmin)',
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}
      {rows.map(({ q, index: i, stats, pct }) => {
        const drilldown = drilldowns.get(q.id);
        const isOpen = expanded.has(q.id);
        const panelId = `quiz-results-question-${q.id}`;
        // With no responses yet, fall back to the question's own shape.
        const manualByShape = isFreeResponseType(q.type) || !!q.recording;
        const showAuto =
          stats.autoTotal > 0 || (stats.manualTotal === 0 && !manualByShape);
        const showManual =
          stats.manualTotal > 0 || (stats.autoTotal === 0 && manualByShape);
        const caption = !showManual
          ? null
          : pct === null
            ? t('quizResults.stats.notGradedYet')
            : t('quizResults.stats.gradedOf', {
                n: stats.graded,
                m: stats.manualTotal,
              });
        const byItem = q.type === 'Ordering';
        const commonWrong = byItem
          ? null
          : (drilldown?.commonWrongAnswer ?? null);
        const oftenOut = byItem ? (drilldown?.oftenOutOfOrder ?? []) : [];

        return (
          <div
            key={q.id}
            className="bg-white border border-brand-gray-lighter rounded-lg"
            style={{ padding: 'min(10px, 2.5cqmin) min(12px, 3cqmin)' }}
          >
            <button
              type="button"
              onClick={() => toggleExpanded(q.id)}
              aria-expanded={isOpen}
              aria-controls={isOpen ? panelId : undefined}
              {...tourFieldAttr(
                'quiz-results.question-toggle',
                'quiz',
                String(i)
              )}
              className="block w-full text-left rounded-sm focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-blue-primary"
            >
              <span
                className="flex items-center justify-between"
                style={{ gap: 'min(8px, 2cqmin)' }}
              >
                <SectionLabel
                  as="span"
                  size="inherit"
                  weight="semibold"
                  tracking="wider"
                  tone="brand"
                  block={false}
                  className="flex items-center font-sans shrink-0"
                  style={{
                    fontSize:
                      'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
                    gap: 'min(4px, 1cqmin)',
                  }}
                >
                  <ChevronRight
                    aria-hidden
                    className={`transition-transform ${isOpen ? 'rotate-90' : ''}`}
                    style={SMALL_ICON}
                  />
                  Q{i + 1}
                </SectionLabel>
                {(q.stimulusIds?.length ?? 0) > 0 && (
                  <Paperclip
                    className="text-brand-gray-primary shrink-0"
                    aria-label="Question has attached stimuli"
                    style={{
                      width: 'min(12px, 4cqmin)',
                      height: 'min(12px, 4cqmin)',
                    }}
                  />
                )}
                {showManual && <SessionBadge tone="warn" label="Manual" />}
                {caption && (
                  <span
                    className="font-sans text-brand-gray-dark shrink-0 ml-auto"
                    style={SMALL_TEXT}
                  >
                    {caption}
                  </span>
                )}
                {pct !== null && (
                  <span
                    className={`font-sans font-semibold tabular-nums shrink-0 ${scoreColorClasses(pct).text}`}
                    style={{
                      fontSize:
                        'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    {pct}%
                  </span>
                )}
              </span>
              <span
                className="block font-sans text-brand-gray-dark truncate"
                style={{
                  fontSize:
                    'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                <MathText text={promptLabel(q)} format />
              </span>
            </button>

            {commonWrong && (
              <p
                className="flex items-center font-sans font-medium text-amber-800 min-w-0"
                style={{
                  ...SMALL_TEXT,
                  gap: 'min(4px, 1cqmin)',
                  marginTop: 'min(4px, 1cqmin)',
                }}
              >
                <AlertTriangle
                  aria-hidden
                  className="shrink-0"
                  style={SMALL_ICON}
                />
                <span className="truncate">
                  {`Common wrong answer: ${commonWrong.label}`}
                </span>
              </p>
            )}
            {oftenOut.length > 0 && (
              <p
                className="flex items-start font-sans font-medium text-amber-800 min-w-0"
                style={{
                  ...SMALL_TEXT,
                  gap: 'min(4px, 1cqmin)',
                  marginTop: 'min(4px, 1cqmin)',
                }}
              >
                <AlertTriangle
                  aria-hidden
                  className="shrink-0"
                  style={{ ...SMALL_ICON, marginTop: 'min(1px, 0.3cqmin)' }}
                />
                <span className="min-w-0 wrap-break-word">
                  {'Often out of order: '}
                  <AnswerPictureText
                    text={oftenOut.join(', ')}
                    pictures={imageOnlyPictures(q)}
                    showLabel
                    size="1.5em"
                  />
                </span>
              </p>
            )}

            <div
              className="flex items-center flex-wrap"
              style={{
                gap: 'min(12px, 3cqmin)',
                marginTop: 'min(6px, 1.5cqmin)',
              }}
            >
              {showAuto && (
                <>
                  <div
                    className="flex items-center text-emerald-700 font-sans font-medium shrink-0"
                    style={{
                      gap: 'min(4px, 1cqmin)',
                      fontSize:
                        'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    <CheckCircle2
                      aria-hidden
                      style={{
                        width: 'min(13px, 4cqmin)',
                        height: 'min(13px, 4cqmin)',
                      }}
                    />
                    {stats.correct} Correct
                  </div>
                  <div
                    className="flex items-center text-brand-red-primary font-sans font-medium shrink-0"
                    style={{
                      gap: 'min(4px, 1cqmin)',
                      fontSize:
                        'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    <XCircle
                      aria-hidden
                      style={{
                        width: 'min(13px, 4cqmin)',
                        height: 'min(13px, 4cqmin)',
                      }}
                    />
                    {stats.autoTotal - stats.correct} Missed
                  </div>
                </>
              )}
              {showManual && (
                <>
                  <div
                    className="flex items-center text-emerald-700 font-sans font-medium shrink-0"
                    style={{
                      gap: 'min(4px, 1cqmin)',
                      fontSize:
                        'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    <CheckCircle2
                      aria-hidden
                      style={{
                        width: 'min(13px, 4cqmin)',
                        height: 'min(13px, 4cqmin)',
                      }}
                    />
                    {stats.graded} Graded
                  </div>
                  <div
                    className="flex items-center text-brand-red-primary font-sans font-medium shrink-0"
                    style={{
                      gap: 'min(4px, 1cqmin)',
                      fontSize:
                        'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    <XCircle
                      aria-hidden
                      style={{
                        width: 'min(13px, 4cqmin)',
                        height: 'min(13px, 4cqmin)',
                      }}
                    />
                    {stats.manualTotal - stats.graded} Ungraded
                  </div>
                </>
              )}
              <div
                role="img"
                aria-label={
                  pct === null
                    ? t('quizResults.stats.notGradedYet')
                    : t('quizResults.stats.barLabel', { pct })
                }
                className="flex-1 bg-brand-gray-lightest rounded-full overflow-hidden min-w-0"
                style={{ height: 'min(8px, 2cqmin)' }}
              >
                <div
                  data-testid={`question-stat-bar-${q.id}`}
                  className={`h-full rounded-full ${scoreColorClasses(pct ?? 0).bar}`}
                  style={{ width: `${pct ?? 0}%` }}
                />
              </div>
            </div>
            {isOpen && drilldown && (
              <QuestionDrilldownPanel
                id={panelId}
                drilldown={drilldown}
                showStudentNames={showStudentNames}
                formatStudentName={formatStudentName}
                onSelectStudents={onSelectStudents}
                onOpenStudent={onOpenStudent}
                isOrdering={byItem}
                pictures={imageOnlyPictures(q)}
                explanation={explanationsForQuestion(q)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
};

/** One student's served learning targets, as the printed report lists them. */
function studentReportTargets(
  targetStats: QuizTargetStats,
  responseKey: string
): StudentReportTarget[] {
  const studentTargets = targetStats.byStudent.get(responseKey);
  return targetStats.targets.flatMap((row) => {
    const stat = studentTargets?.get(row.target.id);
    if (!stat || stat.servedCount === 0) return [];
    return [
      {
        label: row.target.code
          ? `${row.target.code} — ${row.target.label}`
          : row.target.label,
        percent: stat.correctPercent,
        band: stat.band,
      },
    ];
  });
}

/** The expanded student row: publish control, per-question lines, print (D11-D13, D23). */
const StudentDrilldownPanel: React.FC<{
  rubricFor: (
    response: QuizResponse,
    question: QuizQuestion
  ) => Rubric | undefined;
  /** Bank session: list questions in the order the student drew them. */
  drawOrder: boolean;
  id: string;
  quizTitle: string;
  response: QuizResponse;
  displayName: string;
  questions: QuizQuestion[];
  fibGrading: FibGradingContext | null;
  targetStats: QuizTargetStats;
  canGradeQuestion: (question: QuizQuestion) => boolean;
  onOpenGrader: (target: GraderTarget) => void;
  resultsControl: React.ReactNode;
  addToast: (message: string, type?: import('@/types').Toast['type']) => void;
  /** Opens the print modal; absent keeps the one-checkbox report. */
  onPrintStudents?: (responseKeys: string[]) => void;
  /** The session whose saved attempts the attempt picker lists. */
  sessionId?: string;
  /** The session's sections, so an earlier attempt's choose-N picks are its own. */
  sections?: readonly QuizSessionSection[];
  /** Hybrid paper quiz: unscanned paper answers keep an attempt's score open. */
  paperWrittenQuestionIds?: readonly string[];
  /** Saves which answers count in an over-answered section; absent hides the picker. */
  onSaveCountedChoices?: SaveCountedChoices;
  /** Accepts a typed fill-in-the-blank answer for this assignment; absent hides Accept. */
  onAcceptFibAnswer?: AcceptFibAnswer;
  renderUploadAudio?: RenderUploadAudio;
}> = ({
  rubricFor,
  drawOrder,
  id,
  quizTitle,
  response: liveResponse,
  displayName,
  questions,
  fibGrading,
  targetStats,
  canGradeQuestion,
  onOpenGrader,
  resultsControl,
  addToast,
  onPrintStudents,
  sessionId,
  sections,
  paperWrittenQuestionIds,
  onSaveCountedChoices,
  onAcceptFibAnswer,
  renderUploadAudio,
}) => {
  const [includeAnswers, setIncludeAnswers] = useState(true);
  const liveKey = getResponseDocKey(liveResponse) as string;
  const copies = useQuizResponseAttempts(sessionId, liveKey, true);
  const earlier = useMemo(
    () => (copies ?? []).filter((c) => c.closed === true),
    [copies]
  );
  const [pickedAttempt, setPickedAttempt] = useState<number | null>(null);
  const picked = earlier.find((c) => c.n === pickedAttempt) ?? null;
  const response = useMemo(
    (): QuizResponse =>
      picked ? attemptAsResponse(liveResponse, picked, sections) : liveResponse,
    [picked, liveResponse, sections]
  );
  const attemptOptions = useMemo((): (readonly [string, string])[] => {
    if (earlier.length === 0) return [];
    const label = (n: number, r: QuizResponse): string => {
      const raw = quizLiveRaw(
        r,
        questions,
        fibGrading,
        paperWrittenQuestionIds
      );
      return raw.points !== null && raw.max
        ? `${n} · ${Math.round((raw.points / raw.max) * 100)}%`
        : String(n);
    };
    const currentN = Math.max(...earlier.map((c) => c.n)) + 1;
    return [
      ...earlier.map(
        (c) =>
          [
            String(c.n),
            label(c.n, attemptAsResponse(liveResponse, c, sections)),
          ] as const
      ),
      ['current', label(currentN, liveResponse)] as const,
    ];
  }, [
    earlier,
    liveResponse,
    questions,
    fibGrading,
    sections,
    paperWrittenQuestionIds,
  ]);
  const drilldown = useMemo(
    () =>
      computeStudentDrilldown(
        questions,
        response,
        makeQuestionGradeFn(fibGrading),
        {
          showExtraAnswers: true,
          rubricFor: (q) => rubricFor(response, q),
          drawOrder,
          modified: fibGrading,
        }
      ),
    [questions, response, fibGrading, rubricFor, drawOrder]
  );
  const questionById = useMemo(
    () => new Map(questions.map((q) => [q.id, q])),
    [questions]
  );
  const responseKey = getResponseDocKey(response) as string;
  const overAnswered = useMemo(() => {
    if (!onSaveCountedChoices || picked) return [];
    // The picker uses the same Q numbers as the lines below it.
    const numberOf = new Map(
      drilldown.lines.map((l) => [l.questionId, l.number])
    );
    return countedChoiceSections(liveResponse, sections, questions).map(
      (o) => ({
        ...o,
        options: o.options.map((x) => ({
          ...x,
          number: numberOf.get(x.questionId) ?? x.number,
        })),
      })
    );
  }, [
    onSaveCountedChoices,
    picked,
    liveResponse,
    sections,
    questions,
    drilldown,
  ]);
  const servedLocale = servedLocaleForResponse(liveResponse, fibGrading);
  const translatedKeyFor = (questionId: string) => {
    const key = servedLocale
      ? fibGrading?.answers?.[questionId]?.[servedLocale]?.[0]
      : undefined;
    return servedLocale && key?.trim()
      ? {
          label: `${languageDisplayLabel(servedLocale)} answer`,
          text: displayFibAnswer(key),
        }
      : undefined;
  };
  const [accepting, setAccepting] = useState<string | null>(null);
  const acceptFor = (line: StudentQuestionLine) => {
    const raw = selectRepresentativeAnswers(liveResponse.answers ?? []).get(
      line.questionId
    )?.answer;
    if (
      !onAcceptFibAnswer ||
      picked ||
      line.type !== 'FIB' ||
      line.mark !== 'incorrect' ||
      !raw?.trim()
    )
      return undefined;
    return async () => {
      setAccepting(line.questionId);
      try {
        await onAcceptFibAnswer(line.questionId, raw);
        addToast(
          'Answer accepted. Earlier attempts keep their scores.',
          'success'
        );
      } catch (err) {
        addToast(
          err instanceof Error ? err.message : 'Could not accept.',
          'error'
        );
      } finally {
        setAccepting(null);
      }
    };
  };
  const saveCounted = async (sectionId: string, ids: string[] | null) => {
    if (!onSaveCountedChoices) return;
    try {
      await onSaveCountedChoices(responseKey, sectionId, ids);
      addToast('Saved.', 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Could not save.', 'error');
    }
  };
  const countInsteadFor = (questionId: string) => {
    const hit = overAnswered.find(
      (o) => o.count === 1 && o.options.some((x) => x.questionId === questionId)
    );
    return hit && !hit.counted.includes(questionId)
      ? () => void saveCounted(hit.sectionId, [questionId])
      : undefined;
  };

  const handlePrint = () => {
    if (onPrintStudents) {
      onPrintStudents([responseKey]);
      return;
    }
    const targets = studentReportTargets(targetStats, responseKey);
    try {
      printStudentReport({
        quizTitle,
        studentName: displayName,
        drilldown,
        targets,
        includeCorrectAnswers: includeAnswers,
      });
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Could not print.',
        'error'
      );
    }
  };

  return (
    <div
      id={id}
      className="flex flex-col border-t border-brand-gray-lightest"
      style={{
        gap: 'min(6px, 1.5cqmin)',
        marginTop: 'min(6px, 1.5cqmin)',
        paddingTop: 'min(6px, 1.5cqmin)',
      }}
    >
      {resultsControl}
      {attemptOptions.length > 0 && (
        <div
          className="flex flex-wrap items-center font-sans text-brand-gray-dark"
          style={{ ...SMALL_TEXT, gap: 'min(6px, 1.5cqmin)' }}
        >
          <span className="font-semibold">Attempt</span>
          <SegmentedToggle
            label="Attempt"
            value={picked ? String(picked.n) : 'current'}
            options={attemptOptions}
            onChange={(v) =>
              setPickedAttempt(v === 'current' ? null : Number(v))
            }
            anchor={() => tourTypeAttr('quiz-results.student-attempt', 'quiz')}
          />
        </div>
      )}
      {drilldown.lines.length === 0 ? (
        <p className="font-sans text-brand-gray-primary" style={SMALL_TEXT}>
          No questions served to this student yet.
        </p>
      ) : (
        <>
          {overAnswered.map((o) => (
            <CountedChoicesPicker
              key={o.sectionId}
              sectionId={o.sectionId}
              sectionTitle={o.title}
              count={o.count}
              options={o.options}
              counted={o.counted}
              teacherPicked={o.teacherPicked}
              onSave={(ids) => saveCounted(o.sectionId, ids)}
            />
          ))}
          <ul className="flex flex-col" style={{ gap: 'min(8px, 2cqmin)' }}>
            {drilldown.lines.map((line) => {
              const question = questionById.get(line.questionId);
              const gradable =
                line.manual &&
                line.mark !== 'noAnswer' &&
                line.mark !== 'notChosen' &&
                !!question &&
                canGradeQuestion(question);
              return (
                <StudentAnswerLine
                  key={line.questionId}
                  line={line}
                  translatedKey={translatedKeyFor(line.questionId)}
                  onAccept={acceptFor(line)}
                  accepting={accepting === line.questionId}
                  dictated={
                    !picked &&
                    (liveResponse.dictated ?? []).includes(line.questionId)
                  }
                  uploadAction={
                    !picked && line.mark !== 'notChosen' && renderUploadAudio
                      ? renderUploadAudio({
                          responseKey,
                          questionId: line.questionId,
                          questionNumber: line.number,
                          variant: 'link',
                          style: SMALL_TEXT,
                          iconStyle: SMALL_ICON,
                        })
                      : undefined
                  }
                  onCountInstead={
                    line.mark === 'notChosen' && line.answerText
                      ? countInsteadFor(line.questionId)
                      : undefined
                  }
                  onOpenGrader={
                    gradable
                      ? () =>
                          onOpenGrader({
                            questionId: line.questionId,
                            responseKey,
                            ...(picked ? { attempt: picked.n } : {}),
                          })
                      : undefined
                  }
                />
              );
            })}
          </ul>
        </>
      )}
      <div
        className="flex flex-wrap items-center justify-end border-t border-brand-gray-lightest"
        style={{ gap: 'min(8px, 2cqmin)', paddingTop: 'min(6px, 1.5cqmin)' }}
      >
        {!onPrintStudents && (
          <label
            className="flex items-center font-sans text-brand-gray-dark cursor-pointer"
            style={{ ...SMALL_TEXT, gap: 'min(4px, 1cqmin)' }}
          >
            <Checkbox
              checked={includeAnswers}
              onChange={(checked) => setIncludeAnswers(checked)}
              anchor={tourTypeAttr(
                'quiz-results.student-print-answers',
                'quiz'
              )}
              style={SMALL_ICON}
            />
            Include correct answers
          </label>
        )}
        <button
          type="button"
          onClick={handlePrint}
          {...tourTypeAttr('quiz-results.student-print', 'quiz')}
          className="inline-flex items-center rounded-md border border-brand-gray-lighter bg-white font-sans font-semibold text-brand-blue-primary hover:border-brand-blue-light transition-colors"
          style={{
            ...SMALL_TEXT,
            gap: 'min(4px, 1cqmin)',
            padding: 'min(4px, 1cqmin) min(10px, 2.5cqmin)',
          }}
        >
          <Printer aria-hidden style={SMALL_ICON} />
          Print report
        </button>
      </div>
    </div>
  );
};

const collator = new Intl.Collator(undefined, {
  sensitivity: 'base',
  numeric: true,
});

const StudentsScreen: React.FC<{
  /** The rubric this student is graded on (a modified or per-student one when set). */
  rubricFor: (
    response: QuizResponse,
    question: QuizQuestion
  ) => Rubric | undefined;
  quizTitle: string;
  responses: QuizResponse[];
  questions: QuizQuestion[];
  /** On-screen name; a "Student n" label while names are hidden. */
  resolveName: (response: QuizResponse) => string;
  /** Real name for the clipboard. */
  resolveCopyName: (response: QuizResponse) => string;
  targetStats: QuizTargetStats;
  canGradeQuestion: (question: QuizQuestion) => boolean;
  onOpenGrader: (target: GraderTarget) => void;
  tabWarningsEnabled: boolean;
  session?: import('@/types').QuizSession | null;
  onDeleteResponse?: (responseKey: string) => Promise<void>;
  onUnlockResultsForStudent?: (responseKey: string) => Promise<void>;
  resultsTabWarningThreshold: number;
  addToast: (message: string, type?: import('@/types').Toast['type']) => void;
  fibGrading?: FibGradingContext | null;
  /** Tag each student with the modified level they took. */
  levelsOn?: boolean;
  studentResultsActions?: StudentResultsActions;
  onPrintStudents?: (responseKeys: string[]) => void;
  onReopenStudents?: (responseKeys: string[]) => Promise<boolean>;
  reopenBlockedReason?: string | null;
  onSubmitStudents?: (responseKeys: string[]) => Promise<boolean>;
  expandedKey: string | null;
  onExpandedKeyChange: (key: string | null) => void;
  /** A row to scroll to and focus once, after a jump from item analysis. */
  focusKey: string | null;
  onFocused: () => void;
  finalOverlay?: FinalScoreOverlay | null;
  overlayNow?: number;
  /** The Final score percent where it differs from the latest attempt; the score sort uses it. */
  finalPctFor?: (r: QuizResponse) => number | null;
  /** Last-name-first key for the name sort. */
  sortNameFor: (response: QuizResponse) => string;
  view: StudentView;
  onViewChange: (view: StudentView) => void;
  /** Teacher-only Live view actions per response key; absent without the flag. */
  liveLogByKey?: ReadonlyMap<string, QuizLiveLogEntry[]>;
  paperCopyBatchIds?: readonly string[];
  onSaveCountedChoices?: SaveCountedChoices;
  onAcceptFibAnswer?: AcceptFibAnswer;
  /** Upload audio for a recording question; absent hides it. */
  renderUploadAudio?: RenderUploadAudio;
}> = ({
  rubricFor,
  liveLogByKey,
  paperCopyBatchIds,
  quizTitle,
  responses,
  questions,
  resolveName,
  resolveCopyName,
  targetStats,
  canGradeQuestion,
  onOpenGrader,
  tabWarningsEnabled,
  session,
  onDeleteResponse,
  onUnlockResultsForStudent,
  resultsTabWarningThreshold,
  addToast,
  fibGrading = null,
  levelsOn = false,
  studentResultsActions,
  onPrintStudents,
  onReopenStudents,
  reopenBlockedReason,
  onSubmitStudents,
  expandedKey,
  onExpandedKeyChange,
  focusKey,
  onFocused,
  finalOverlay = null,
  overlayNow = 0,
  finalPctFor,
  sortNameFor,
  view,
  onViewChange,
  onSaveCountedChoices,
  onAcceptFibAnswer,
  renderUploadAudio,
}) => {
  const questionOrder = useMemo(() => questions.map((q) => q.id), [questions]);
  const questionWords = useMemo(
    () => questionWordCounts(questions),
    [questions]
  );
  const { t } = useTranslation();
  const selection = useStudentResultsSelection();
  const resultsActions = selection ? studentResultsActions : undefined;
  const classVisibility = session?.scoreVisibility ?? 'none';
  const allKeys = responses.map((r) => getResponseDocKey(r) as string);
  const allSelected =
    allKeys.length > 0 &&
    allKeys.every((k) => selection?.selectedResponseKeys.has(k));
  const checkboxStyle = {
    width: 'min(14px, 4.5cqmin)',
    height: 'min(14px, 4.5cqmin)',
  };
  const [confirmDeleteKey, setConfirmDeleteKey] =
    useState<ResponseDocKey | null>(null);
  const [deletingKey, setDeletingKey] = useState<ResponseDocKey | null>(null);
  const [unlockingKey, setUnlockingKey] = useState<ResponseDocKey | null>(null);
  const maxPoints = quizMaxPoints(
    questions,
    session?.sections,
    session?.bankSlots
  );
  const gamified = resultsInPoints(session);
  const isGame = isGameSession(session);
  const showPoints = view.display === 'points' && !gamified;

  // Mirror QuizLiveMonitor.handleUnlockResultsForStudent — same toast copy
  // and same one-shot semantics (decrement warnings by 1; one more
  // tab-switch re-locks). Surfacing this on the post-session Results view
  // matters because the live monitor goes away once the assignment ends,
  // but the lockout flag persists on the response doc.
  const handleUnlockResultsForStudent = useCallback(
    async (responseKey: ResponseDocKey, displayName: string) => {
      if (!onUnlockResultsForStudent) return;
      setUnlockingKey(responseKey);
      try {
        await onUnlockResultsForStudent(responseKey);
        addToast(
          `${displayName} can view results again — one more tab-switch will re-lock them.`,
          'success'
        );
      } catch (err) {
        logError('QuizResults.unlockResultsForStudent', err);
        addToast(
          `Could not unlock ${displayName}'s results — try again or check your connection.`,
          'error'
        );
      } finally {
        setUnlockingKey((k) => (k === responseKey ? null : k));
      }
    },
    [onUnlockResultsForStudent, addToast]
  );

  return (
    <div className="flex flex-col" style={{ gap: 'min(6px, 1.5cqmin)' }}>
      {responses.length === 0 && (
        <p
          className="text-brand-gray-primary text-center"
          style={{
            fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
            padding: 'min(8px, 2cqmin)',
          }}
        >
          No students in this period yet.
        </p>
      )}
      {selection && resultsActions && responses.length > 0 && (
        <StudentResultsBulkBar
          responses={responses}
          selection={selection}
          actions={resultsActions}
          classVisibility={classVisibility}
          resolveName={resolveCopyName}
          addToast={addToast}
          onPrint={onPrintStudents}
          onReopen={onReopenStudents}
          reopenBlockedReason={reopenBlockedReason}
          onSubmit={onSubmitStudents}
        />
      )}
      {responses.length > 0 && (
        <div
          className="flex flex-wrap items-center"
          style={{
            gap: 'min(8px, 2cqmin)',
            paddingLeft: 'min(10px, 2.5cqmin)',
          }}
        >
          {selection && resultsActions && (
            <label
              className="flex items-center font-sans text-brand-gray-primary cursor-pointer"
              style={{
                gap: 'min(6px, 1.5cqmin)',
                fontSize:
                  'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              <Checkbox
                checked={allSelected}
                onChange={() =>
                  allSelected
                    ? selection.clearSelection()
                    : selection.addToSelection(allKeys)
                }
                anchor={tourTypeAttr(
                  'quiz-results.students-select-all',
                  'quiz'
                )}
                style={checkboxStyle}
              />
              Select all
            </label>
          )}
          <div
            className="ml-auto flex flex-wrap items-center justify-end"
            style={{ gap: 'min(8px, 2cqmin)' }}
          >
            <SegmentedToggle
              label="Sort students"
              value={view.sort}
              options={[
                ['score', 'Score'],
                ['lastName', 'Last name'],
              ]}
              onChange={(sort) => onViewChange({ ...view, sort })}
              anchor={(v) =>
                tourFieldAttr('quiz-results.students-sort', 'quiz', v)
              }
            />
            {!gamified && (
              <SegmentedToggle
                label="Show scores as"
                value={view.display}
                options={[
                  ['percent', '%'],
                  ['points', 'Points'],
                ]}
                onChange={(display) => onViewChange({ ...view, display })}
                anchor={(v) =>
                  tourFieldAttr(
                    'quiz-results.students-score-display',
                    'quiz',
                    v
                  )
                }
              />
            )}
          </div>
        </div>
      )}
      {responses
        .slice()
        .sort((a, b) => {
          // Match the row's display gate (below): an unscoreable response
          // renders "—", so rank it with not-started (-1) rather than letting
          // its phantom 0 sort it in among genuine low scores. Computed inline
          // (no nested helper) so a closure isn't re-allocated per comparison.
          const scoreA =
            (a.status === 'completed' || a.status === 'in-progress') &&
            canShowResultsScore(a, questions, session)
              ? ((gamified ? null : finalPctFor?.(a)) ??
                resultsDisplayScore(a, questions, session, fibGrading))
              : -1;
          const scoreB =
            (b.status === 'completed' || b.status === 'in-progress') &&
            canShowResultsScore(b, questions, session)
              ? ((gamified ? null : finalPctFor?.(b)) ??
                resultsDisplayScore(b, questions, session, fibGrading))
              : -1;
          const byName = collator.compare(sortNameFor(a), sortNameFor(b));
          if (view.sort === 'lastName') return byName || scoreB - scoreA;
          return scoreB - scoreA || byName;
        })
        .map((r, studentIndex) => {
          const score = resultsDisplayScore(r, questions, session, fibGrading);
          const earned = isGame
            ? score
            : getEarnedPoints(r, questions, session, fibGrading);
          const firstTry = isGame ? gameFirstTry(r) : null;
          // A finished/in-progress response is only shown with a numeric
          // score once it can actually be graded — answer key loaded AND at
          // least one answer maps to a loaded question. Otherwise we render a
          // neutral placeholder instead of a misleading 0 (see
          // `canScoreResponse`).
          const scoreable =
            (r.status === 'completed' || r.status === 'in-progress') &&
            canShowResultsScore(r, questions, session);
          // The total counts an ungraded written answer as 0, so flag it as
          // provisional rather than letting it read as the final grade.
          // Written answers on paper whose sheet has not been scanned in yet.
          const paperNotScanned =
            scoreable &&
            r.status === 'completed' &&
            (session?.paperWrittenQuestionIds?.length ?? 0) > 0 &&
            !r.paperWrittenBatchId;
          const awaitingGrade =
            !paperNotScanned &&
            scoreable &&
            !isGame &&
            isResponseAwaitingGrade(
              r,
              questions,
              session?.paperWrittenQuestionIds
            );
          // Ungraded answers leave the score, so they leave the points shown too.
          const breakdown =
            scoreable && !isGame
              ? getResponseScoreBreakdown(r, questions, session, fibGrading)
              : null;
          const rowMaxPoints =
            breakdown && breakdown.awaitingPossible > 0
              ? breakdown.possible
              : maxPoints;
          const nothingGraded = breakdown?.percent === null;
          const final =
            finalOverlay && r.studentUid && !isGame
              ? finalScoreFor(
                  finalOverlay,
                  r.studentUid,
                  quizLiveRaw(
                    r,
                    questions,
                    fibGrading,
                    session?.paperWrittenQuestionIds
                  ),
                  overlayNow
                )
              : null;
          const finalPct = finalPillPct(
            final,
            !!r.studentUid && attemptPolicyApplies(finalOverlay, r.studentUid)
          );
          const finalPoints =
            final?.source === 'override' &&
            final.points !== null &&
            final.max !== null
              ? { points: roundScore(final.points), max: final.max }
              : finalPct !== null &&
                  !gamified &&
                  final?.source === 'raw' &&
                  final.points !== null &&
                  final.max !== null
                ? { points: roundScore(final.points), max: final.max }
                : null;
          const warnings = r.tabSwitchWarnings ?? 0;
          const resultsLockedOut = r.resultsLockedOut === true;
          const resultsTabWarnings = r.resultsTabWarnings ?? 0;

          const displayName = resolveName(r);
          // Mono face is reserved for the literal `PIN <num>` fallback —
          // anything else (real name, ClassLink name, or the "Student"
          // SSO fallback) renders in the regular sans face. Mirrors the
          // contract used by QuizLiveMonitor's StudentRow.
          const isResolved = !r.pin || displayName !== `PIN ${r.pin}`;
          const rowKey = getResponseDocKey(r);
          const liveLog = liveLogByKey?.get(rowKey);
          const canDelete = Boolean(onDeleteResponse);
          const canUnlockResults =
            resultsLockedOut && Boolean(onUnlockResultsForStudent);
          const isConfirming = confirmDeleteKey === rowKey;
          const isDeleting = deletingKey === rowKey;
          const isUnlocking = unlockingKey === rowKey;
          const isExpanded = expandedKey === rowKey;
          const panelId = `quiz-results-student-${rowKey}`;
          const toggleExpanded = () =>
            onExpandedKeyChange(isExpanded ? null : rowKey);
          const focusRef =
            focusKey === rowKey
              ? (el: HTMLButtonElement | null) => {
                  if (!el) return;
                  el.focus({ preventScroll: true });
                  el.closest('[data-student-row]')?.scrollIntoView?.({
                    block: 'start',
                  });
                  onFocused();
                }
              : undefined;
          const stop = (e: React.SyntheticEvent) => e.stopPropagation();

          if (isConfirming) {
            return (
              <div
                key={rowKey}
                className="flex items-center justify-between bg-red-50 rounded-lg"
                style={{
                  padding: 'min(8px, 2cqmin) min(10px, 2.5cqmin)',
                  gap: 'min(8px, 2cqmin)',
                }}
              >
                <span
                  className="text-red-700 font-sans font-semibold truncate"
                  style={{
                    fontSize:
                      'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  Delete {displayName}&rsquo;s submission?
                </span>
                <div
                  className="flex items-center shrink-0"
                  style={{ gap: 'min(6px, 1.5cqmin)' }}
                >
                  <button
                    onClick={() => {
                      setDeletingKey(rowKey);
                      setConfirmDeleteKey(null);
                      const pending = onDeleteResponse?.(rowKey);
                      if (!pending) {
                        setDeletingKey((k) => (k === rowKey ? null : k));
                        return;
                      }
                      void pending
                        .catch((err: unknown) => {
                          console.error(
                            '[QuizResults] failed to delete response',
                            err
                          );
                          addToast(
                            `Failed to delete ${displayName}’s submission. Please try again.`,
                            'error'
                          );
                        })
                        .finally(() => {
                          setDeletingKey((k) => (k === rowKey ? null : k));
                        });
                    }}
                    disabled={isDeleting}
                    {...tourTypeAttr(
                      'quiz-results.student-delete-confirm',
                      'quiz'
                    )}
                    className="bg-red-500 hover:bg-red-600 disabled:opacity-50 text-white font-sans font-semibold rounded-md px-3 py-1 shrink-0"
                    style={{
                      fontSize:
                        'calc(min(11px, 3cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    Yes
                  </button>
                  <button
                    onClick={() => setConfirmDeleteKey(null)}
                    {...tourTypeAttr(
                      'quiz-results.student-delete-cancel',
                      'quiz'
                    )}
                    className="bg-white border border-brand-gray-lighter text-brand-gray-dark font-sans font-semibold rounded-md px-3 py-1 shrink-0"
                    style={{
                      fontSize:
                        'calc(min(11px, 3cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            );
          }

          return (
            <div
              key={rowKey}
              data-student-row
              className={`rounded-lg border bg-white scroll-mt-12 ${isExpanded ? 'border-brand-blue-light' : 'border-brand-gray-lightest'}`}
              style={{ padding: 'min(7px, 1.8cqmin) min(10px, 2.5cqmin)' }}
            >
              {/* Mouse clicks anywhere on the header expand; the name button is the keyboard path. */}
              <div
                onClick={toggleExpanded}
                className="flex items-center justify-between cursor-pointer"
                style={{ gap: 'min(8px, 2cqmin)' }}
              >
                <div
                  className="flex items-center min-w-0"
                  style={{ gap: 'min(6px, 1.5cqmin)' }}
                >
                  {selection && resultsActions && (
                    <Checkbox
                      ariaLabel={`Select ${displayName}`}
                      checked={selection.selectedResponseKeys.has(rowKey)}
                      onChange={() => selection.toggle(rowKey)}
                      anchor={tourFieldAttr(
                        'quiz-results.student-select',
                        'quiz',
                        String(studentIndex)
                      )}
                      onClick={stop}
                      style={checkboxStyle}
                    />
                  )}
                  <button
                    ref={focusRef}
                    type="button"
                    onClick={(e) => {
                      stop(e);
                      toggleExpanded();
                    }}
                    aria-expanded={isExpanded}
                    aria-controls={isExpanded ? panelId : undefined}
                    {...tourFieldAttr(
                      'quiz-results.student-toggle',
                      'quiz',
                      `row-${studentIndex + 1}`
                    )}
                    className="flex items-center min-w-0 text-left rounded-sm focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-blue-primary"
                    style={{ gap: 'min(4px, 1cqmin)' }}
                  >
                    <ChevronRight
                      aria-hidden
                      className={`shrink-0 text-brand-gray-primary transition-transform ${isExpanded ? 'rotate-90' : ''}`}
                      style={SMALL_ICON}
                    />
                    <span
                      className={`font-sans font-medium text-brand-gray-dark truncate ${isResolved ? '' : 'font-mono'}`}
                      style={{
                        fontSize:
                          'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
                      }}
                    >
                      {displayName}
                    </span>
                  </button>
                  {resultsActions && (
                    <ResultsOverrideBadge override={r.resultsOverride} />
                  )}
                  {(() => {
                    const label = reducedQuestionsLabel(
                      r.servedQuestionIds,
                      questions,
                      (session?.bankSlots?.length ?? 0) > 0
                    );
                    return label ? (
                      <span className="shrink-0">
                        <SessionBadge tone="neutral" label={label} />
                      </span>
                    ) : null;
                  })()}
                  {levelsOn && (
                    <ModificationLevelBadge response={r} source={fibGrading} />
                  )}
                  {servedVersionLabels(
                    session?.bankSlots,
                    r.servedQuestionIds
                  ).map((label) => (
                    <span key={label} className="shrink-0">
                      <SessionBadge tone="neutral" label={label} />
                    </span>
                  ))}
                  {(r.answers?.some((a) => isPaperWrittenAnswer(a)) ||
                    (!!r.paperBatchId &&
                      !!paperCopyBatchIds?.includes(r.paperBatchId))) && (
                    <span className="shrink-0">
                      <SessionBadge
                        tone="neutral"
                        icon={FileScan}
                        label={t('quizMediaResponse.grading.paper.badge')}
                      />
                    </span>
                  )}
                  {tabWarningsEnabled && warnings > 0 && (
                    <TabExitsPopover
                      exits={r.tabExits}
                      warnings={warnings}
                      studentName={displayName}
                      completed={r.status === 'completed'}
                      sessionEnded={session?.status === 'ended'}
                    >
                      <span
                        title={`${warnings} Tab Switch Warning(s)`}
                        className="shrink-0"
                      >
                        <SessionBadge
                          tone="danger"
                          icon={AlertTriangle}
                          label={`${warnings}`}
                        />
                      </span>
                    </TabExitsPopover>
                  )}
                  {liveLog && liveLog.length > 0 && (
                    <BadgePopover
                      triggerLabel={`Show Live view log for ${displayName}`}
                      dialogLabel={`Live view log for ${displayName}`}
                      panel={
                        <>
                          <p className="mb-2 font-bold text-slate-800">
                            Live view log
                          </p>
                          <LiveLogList entries={liveLog} />
                        </>
                      }
                    >
                      <span title="Live view log" className="shrink-0">
                        <SessionBadge
                          tone="neutral"
                          icon={Eye}
                          label={`${liveLog.length}`}
                        />
                      </span>
                    </BadgePopover>
                  )}
                  <InputSignalsBadge
                    signals={r.inputSignals}
                    completedAttempts={r.completedAttempts}
                    completed={r.status === 'completed'}
                    answers={
                      session?.sessionMode === 'student' ? r.answers : undefined
                    }
                    questionWords={questionWords}
                    allAnswers={r.answers}
                    studentName={displayName}
                    questionOrder={questionOrder}
                  >
                    {(count, deviceOnly) => (
                      <span
                        title={
                          deviceOnly
                            ? `${count} device ${count === 1 ? 'detail' : 'details'}`
                            : `${count} unusual input ${count === 1 ? 'sign' : 'signs'}`
                        }
                        className="shrink-0"
                      >
                        <SessionBadge
                          tone={deviceOnly ? 'neutral' : 'warn'}
                          icon={deviceOnly ? Monitor : MousePointerClick}
                          label={`${count}`}
                        />
                      </span>
                    )}
                  </InputSignalsBadge>
                  <WritingPlaybackBadge
                    signals={r.inputSignals}
                    studentName={displayName}
                    questionOrder={questionOrder}
                  >
                    {(count) => (
                      <span
                        title={`Writing playback for ${count} ${count === 1 ? 'answer' : 'answers'}`}
                        className="shrink-0"
                      >
                        <SessionBadge
                          tone="neutral"
                          icon={History}
                          label={`${count}`}
                        />
                      </span>
                    )}
                  </WritingPlaybackBadge>
                  {/* Results-view lockout indicator. Student crossed the
                  `protection.tabWarningThreshold` while viewing
                  published results — the student app redirected
                  them out and wrote `resultsLockedOut: true`. Sits
                  next to the in-quiz tab-switch warning badge above
                  because both come from the same "nav warning"
                  family but track different surfaces (live attempt
                  vs. published results). */}
                  {onSaveCountedChoices &&
                    overAnsweredResponseSections(r, session?.sections).length >
                      0 && (
                      <span
                        title="Answered more than a section asks. Open to pick which answers count."
                        className="shrink-0"
                      >
                        <SessionBadge
                          tone="warn"
                          icon={ListChecks}
                          label="Answered extra"
                        />
                      </span>
                    )}
                  {resultsLockedOut && (
                    <span
                      aria-label="Results locked"
                      title={`Results locked after ${resultsTabWarnings} of ${resultsTabWarningThreshold} tab-switch warnings`}
                      className="shrink-0"
                    >
                      <SessionBadge
                        tone="warn"
                        icon={Lock}
                        label={`Locked (${resultsTabWarnings}/${resultsTabWarningThreshold})`}
                      />
                    </span>
                  )}
                </div>

                <div
                  className="flex items-center shrink-0"
                  style={{ gap: 'min(6px, 1.5cqmin)' }}
                >
                  <div className="text-right shrink-0">
                    {scoreable ? (
                      <>
                        {finalPct !== null ? (
                          showPoints && finalPoints ? (
                            <ScorePill
                              score={finalPct}
                              display="points"
                              points={finalPoints.points}
                              total={finalPoints.max}
                            />
                          ) : (
                            <ScorePill score={finalPct} display="percent" />
                          )
                        ) : nothingGraded ? (
                          <p
                            className="font-black text-brand-gray-primary"
                            style={{
                              fontSize:
                                'calc(min(14px, 4.5cqmin) * var(--widget-text-scale, 1))',
                            }}
                          >
                            &mdash;
                          </p>
                        ) : (
                          <ScorePill
                            score={gamified ? 0 : score}
                            display={showPoints ? 'points' : 'percent'}
                            gamified={gamified}
                            points={earned}
                            total={rowMaxPoints}
                          />
                        )}
                        <p
                          className="text-brand-gray-primary tabular-nums"
                          style={{
                            fontSize:
                              'calc(min(10px, 3cqmin) * var(--widget-text-scale, 1))',
                          }}
                        >
                          {firstTry
                            ? `${firstTry.correct}/${firstTry.tried} first attempt`
                            : nothingGraded && finalPct === null
                              ? ''
                              : showPoints && (finalPct === null || finalPoints)
                                ? `${Math.round(finalPct ?? score)}%`
                                : finalPoints
                                  ? `${finalPoints.points}/${finalPoints.max} pts`
                                  : `${earned}/${rowMaxPoints} pts`}
                          {r.status === 'in-progress' && ' (In Progress)'}
                        </p>
                        {awaitingGrade && (
                          <span
                            className="inline-flex"
                            style={{ marginTop: 'min(2px, 0.5cqmin)' }}
                            title="Ungraded written answers are left out of this score."
                          >
                            <SessionBadge tone="warn" label="Provisional" />
                          </span>
                        )}
                        {paperNotScanned && (
                          <span
                            className="inline-flex"
                            style={{ marginTop: 'min(2px, 0.5cqmin)' }}
                          >
                            <SessionBadge
                              tone="neutral"
                              label="Paper not scanned"
                            />
                          </span>
                        )}
                        {/* Shown only once a sync tagged the response (preSyncVersion > 0). */}
                        {typeof r.preSyncVersion === 'number' &&
                          r.preSyncVersion > 0 && (
                            <span
                              className="inline-flex"
                              style={{ marginTop: 'min(2px, 0.5cqmin)' }}
                              title="This response was started on an earlier version of the quiz. The teacher synced new content after the student began."
                            >
                              <SessionBadge
                                tone="warn"
                                label={`Pre-sync v${r.preSyncVersion}`}
                              />
                            </span>
                          )}
                      </>
                    ) : r.status === 'completed' ||
                      r.status === 'in-progress' ? (
                      <p
                        className="font-black text-brand-gray-primary"
                        style={{
                          fontSize:
                            'calc(min(15px, 5cqmin) * var(--widget-text-scale, 1))',
                        }}
                        title="Scoring unavailable — the quiz answer key hasn't loaded yet, or this submission doesn't match the current quiz version."
                      >
                        &mdash;
                      </p>
                    ) : (
                      <div
                        className="bg-brand-gray-lightest text-brand-gray-primary font-black uppercase rounded-sm tracking-tighter"
                        style={{
                          fontSize:
                            'calc(min(9px, 2.5cqmin) * var(--widget-text-scale, 1))',
                          padding: 'min(4px, 1cqmin) min(8px, 2cqmin)',
                        }}
                      >
                        {r.status}
                      </div>
                    )}
                    {final && finalOverlay && (
                      <FinalScoreNote
                        final={final}
                        flagDefs={finalOverlay.flagDefs}
                      />
                    )}
                  </div>

                  <div
                    onClick={stop}
                    className="flex items-center shrink-0"
                    style={{ gap: 'min(6px, 1.5cqmin)' }}
                  >
                    {/* Unlock results: only when this student is locked out of published results. */}
                    {canUnlockResults && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleUnlockResultsForStudent(
                            rowKey,
                            displayName
                          )
                        }
                        disabled={isUnlocking}
                        {...tourFieldAttr(
                          'quiz-results.student-unlock',
                          'quiz',
                          String(studentIndex)
                        )}
                        title="Decrement warnings by 1 and reopen the results view for this student"
                        aria-label={`Unlock results for ${displayName}`}
                        className="shrink-0 bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-900 font-sans font-semibold rounded-md transition-colors flex items-center gap-1"
                        style={{
                          fontSize:
                            'calc(min(11px, 3cqmin) * var(--widget-text-scale, 1))',
                          padding: 'min(6px, 1.5cqmin) min(12px, 3cqmin)',
                        }}
                      >
                        {isUnlocking ? (
                          <Loader2
                            className="animate-spin"
                            style={{
                              width: 'min(14px, 4cqmin)',
                              height: 'min(14px, 4cqmin)',
                            }}
                          />
                        ) : (
                          <Lock
                            style={{
                              width: 'min(14px, 4cqmin)',
                              height: 'min(14px, 4cqmin)',
                            }}
                          />
                        )}
                        Unlock results
                      </button>
                    )}

                    {resultsActions && (
                      <StudentResultsControl
                        responseKey={getResponseDocKey(r)}
                        tourRow={studentIndex + 1}
                        override={r.resultsOverride}
                        completed={r.status === 'completed'}
                        displayName={displayName}
                        classVisibility={classVisibility}
                        actions={resultsActions}
                        addToast={addToast}
                      />
                    )}

                    {session?.id && (
                      <ViewAsStudentButton
                        kind="quiz"
                        sessionId={session.id}
                        studentKey={rowKey}
                        anchor={tourFieldAttr(
                          'quiz-results.student-view-as',
                          'quiz',
                          rowKey
                        )}
                      />
                    )}

                    {canDelete && (
                      <button
                        onClick={() => setConfirmDeleteKey(rowKey)}
                        {...tourFieldAttr(
                          'quiz-results.student-delete',
                          'quiz',
                          String(studentIndex)
                        )}
                        disabled={isDeleting}
                        title="Delete this submission"
                        aria-label={`Delete ${displayName}'s submission`}
                        className="shrink-0 p-1.5 rounded-md text-brand-red-primary/50 hover:text-brand-red-primary hover:bg-brand-red-primary/10 disabled:opacity-30 transition-colors"
                        style={{ padding: 'min(6px, 1.5cqmin)' }}
                      >
                        {isDeleting ? (
                          <Loader2
                            className="animate-spin"
                            style={{
                              width: 'min(14px, 4cqmin)',
                              height: 'min(14px, 4cqmin)',
                            }}
                          />
                        ) : (
                          <Trash2
                            style={{
                              width: 'min(14px, 4cqmin)',
                              height: 'min(14px, 4cqmin)',
                            }}
                          />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>
              {isExpanded && (
                <StudentDrilldownPanel
                  rubricFor={rubricFor}
                  drawOrder={!!session?.bankSlots?.length}
                  id={panelId}
                  quizTitle={quizTitle}
                  response={r}
                  displayName={displayName}
                  questions={questions}
                  fibGrading={fibGrading}
                  targetStats={targetStats}
                  canGradeQuestion={canGradeQuestion}
                  onOpenGrader={onOpenGrader}
                  addToast={addToast}
                  onPrintStudents={onPrintStudents}
                  sessionId={session?.id}
                  sections={session?.sections}
                  paperWrittenQuestionIds={session?.paperWrittenQuestionIds}
                  onSaveCountedChoices={onSaveCountedChoices}
                  onAcceptFibAnswer={onAcceptFibAnswer}
                  renderUploadAudio={renderUploadAudio}
                  resultsControl={
                    resultsActions ? (
                      <StudentResultsControl
                        layout="panel"
                        responseKey={getResponseDocKey(r)}
                        tourRow={studentIndex + 1}
                        override={r.resultsOverride}
                        completed={r.status === 'completed'}
                        displayName={displayName}
                        classVisibility={classVisibility}
                        actions={resultsActions}
                        addToast={addToast}
                      />
                    ) : null
                  }
                />
              )}
            </div>
          );
        })}
    </div>
  );
};
