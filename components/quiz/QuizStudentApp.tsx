/**
 * QuizStudentApp — the student-facing quiz experience.
 * Accessible at /quiz?code=XXXXXX
 *
 * Flow (anonymous /join):
 *  1. Student is signed in anonymously on mount (no UI).
 *  2. Student enters quiz code + their roster PIN.
 *  3. Student waits in lobby for teacher to start.
 *  4. Questions are shown one by one as teacher advances.
 *  5. Student submits answers; teacher sees results.
 *
 * Flow (SSO `studentRole` from /my-assignments):
 *  1. Student is already signed in via custom token (claims.studentRole).
 *  2. Code is in the URL; PIN is unnecessary — identity = `auth.uid`.
 *  3. We auto-join on mount, bypassing both the PIN form and the period
 *     picker. SSO students are already linked to a class period via their
 *     classId, so classPeriod is irrelevant for the join — the response
 *     doc is keyed by `auth.uid` and the teacher's monitor view resolves
 *     the period from the classId via the roster.
 */

import { servedLevelOf } from '@/utils/quizModificationLevels';
import { Button } from '@/components/common/Button';
import { MathText } from '@/components/common/MathText';
import { PromptText } from '@/components/common/PromptText';
import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useReducer,
  useRef,
  useLayoutEffect,
  useEffectEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  deriveQuizStudentScreen,
  initialQuestionStep,
  initialQuizJoinFlow,
  isAttemptSubmitted,
  needsAttemptClock,
  questionStepReducer,
  questionTimedOut,
  questionTimeLocked,
  readQuestionTimer,
  writeQuestionTimer,
  quizJoinFlowReducer,
  type QuestionStepState,
} from '@/utils/quizStudentPhase';
import {
  isLockedByChooseCount,
  isSectionAnswered,
  notChosenQuestionIds,
  sectionOfQuestion,
  sectionProgress,
  shuffleWithinSections,
} from '@/utils/quizSections';
import {
  ClearSectionAnswerButton,
  SectionBreadcrumb,
  SectionCapNotice,
  SectionIntroDialog,
} from './QuizSectionParts';
import { QuizQuestionNav } from './QuizQuestionNav';
import {
  SupportsButton,
  SupportsDivider,
  SupportsPanel,
} from './QuizSupportsParts';
import { SUPPORTS_PCT_DEFAULT } from '@/utils/quizSupportsPanel';
import { QuizStopScreen } from './QuizStopScreen';
import { StudentExplanation } from './StudentExplanation';
import {
  openedPartFor,
  partGrantKeys,
  partOfQuestion,
  partsDoneOf,
  periodOfResponse,
  sessionHasStops,
} from '@/utils/quizParts';
import {
  ClipboardList,
  PencilLine,
  Loader2,
  CheckCircle2,
  Timer,
  ArrowRight,
  Trophy,
  AlertCircle,
  CircleSlash,
  Flame,
  Zap,
  X as XIcon,
  Check,
  Unlock as UnlockIcon,
  ShieldAlert,
  Hand,
  ChevronDown,
  ChevronRight,
  ListChecks,
  FileScan,
  Clock,
  Hourglass,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db } from '@/config/firebase';
import { useStudentAuthBootstrap } from '@/hooks/useStudentAuthBootstrap';
import { usePeriodGate } from '@/hooks/usePeriodGate';
import { QUIZ_SSO_REDIRECT_ENABLED } from '@/config/constants';
import { AnonymousJoinBlockedScreen } from '@/components/common/AnonymousJoinBlockedScreen';
import { shouldGateToSso } from '@/utils/studentJoinRouting';
import { logError } from '@/utils/logError';
import { runBankDraw } from '@/utils/bankDrawRetry';
import {
  getStudentPreview,
  isViewAsTab,
  studentPreviewBlocksWrite,
} from '@/utils/viewAsTab';
import { getServerNow, syncServerTime } from '@/utils/serverTime';
import { quizAttemptsLeft } from '@/utils/studentAttempts';
import { useStudentFeatureOpen } from '@/hooks/useStudentGrades';
import { AttemptsLeftNote } from '@/components/student/AttemptsLeftNote';
import {
  classPauses,
  resolveAttemptDeadline,
  timestampMillis,
} from '@/utils/quizTimeLimit';
import { QuizTimeLimitClock } from './QuizTimeLimitClock';
import {
  StudentAbsentScreen,
  StudentPeriodLockedScreen,
  StudentPeriodPicker,
} from '@/components/student/StudentPeriodScreens';
import { periodLockState } from '@/components/student/periodLockState';
import { StudentPinJoinCard } from '@/components/student/StudentPinJoinCard';
import {
  STUDENT_PRIMARY_BUTTON,
  STUDENT_TEXT_BUTTON,
  StudentScreenLogo,
  StudentScreenMark,
  StudentScreenShell,
  StudentScreenTitle,
} from '@/components/student/StudentScreenShell';
import {
  useQuizSessionStudent,
  normalizeAnswer,
  isWrittenAnswerAwaitingGrade,
  SessionEndedError,
  AttemptLimitReachedError,
} from '@/hooks/useQuizSession';
import {
  shufflePublicQuestions,
  shuffleQuestionForStudent,
} from '@/utils/quizShuffle';
import {
  resolveStimuli,
  splitStimuliForLayout,
  stimulusPlayKey,
  promptAudioPlayId,
} from '@/utils/quizStimuli';
import { splitStimuliForTabs } from '@/utils/quizStimulusTabs';
import { promptLabel } from '@/utils/quizPromptText';
import { StimulusTabsPanel } from './StimulusTabsPanel';
import { StimulusPanelDivider } from './StimulusPanelDivider';
import { useStimulusPanelWidth } from '@/hooks/useStimulusPanelWidth';
import {
  MarkForReviewButton,
  QuizReviewScreen,
  ReviewMarksCleanup,
  ReviewSwap,
} from './QuizReviewScreen';
import {
  reviewCounts,
  reviewRows,
  reviewStepActive,
} from '@/utils/quizReviewStep';
import { resumeQuestionIndex } from '@/utils/quizResume';
import { useResetOnChange } from '@/hooks/useResetOnChange';
import {
  clearReviewState,
  loadResumeQuestion,
  loadReviewState,
  reviewStateKey,
  saveResumeQuestion,
  saveReviewState,
} from '@/utils/quizReviewMarksStore';
import {
  CollapsibleStimuli,
  StimulusRenderer,
  type StimulusReadAloud,
} from './QuizStimulusView';
import {
  QuizSession,
  QuizPublicQuestion,
  WrittenAnswerAnnotation,
  WrittenAnswerGrade,
  WrittenReturnMode,
  Rubric,
  StudentOverride,
  TabExit,
  InputSignalCounts,
  QuizLiveState,
  QuizStimulus,
  isFreeResponseType,
  isAnswerSubmitted,
  type ArtifactUploadState,
  type ResponseArtifact,
  type UnrespondedReason,
  type ResultsProtection,
  type RevealedExplanations,
  type RevealedRubricExamples,
  type RevealedRubrics,
} from '@/types';
import {
  countCommittedTakes,
  isRecordingSlotClosed,
} from '@/utils/answerTakeOrdering';
import { AudioResponseCapture } from './recording/AudioResponseCapture';
import { WhiteboardResponseCapture } from './recording/WhiteboardResponseCapture';
import { RecordingNoticeDrawingContext } from './recording/recordingNoticeDrawing';
import { LiveViewNotice } from './LiveViewNotice';
import { MicrophoneGate } from './recording/MicrophoneGate';
import { useQuizRecordingNoticeSettings } from '@/hooks/useQuizRecordingNoticeSettings';
import {
  StimulusDrawer,
  StimulusDrawerButton,
} from './whiteboard/StimulusDrawer';
import { RotateDeviceGate } from './whiteboard/RotateDeviceGate';
import { useIsPortrait } from '@/hooks/useIsPortrait';
import { isWhiteboardRecording } from '@/config/quizRecordingDefaults';
import {
  buildWhiteboardTakeArtifacts,
  noticeDrawingForSession,
  sessionNeedsMic,
  studentRecordingFor,
  type WhiteboardTake,
} from '@/utils/quizWhiteboardSession';
import {
  defaultTakeRecoveryStore,
  takeRecoveryKey,
} from '@/utils/takeRecoveryStore';
import { commitActiveTake } from './recording/activeTake';
import { ResponsePlaybackCard } from './recording/ResponsePlaybackCard';
import {
  selectPlaybackTake,
  selectWhiteboardTake,
} from '@/utils/responseArtifacts';
import { hasUngradedRecording } from '@/utils/mediaGrading';
import type { AudioTake } from '@/hooks/useAudioRecording';
import {
  buildQuizMediaStoragePath,
  enqueueQuizMediaUpload,
  createTurnInUploadGate,
  resendRecording,
  type UploadSettleActions,
} from '@/utils/quizMediaUpload';
import { defaultRecordingOutbox } from '@/utils/recordingOutbox';
import { sanitizeQuizResponse } from '@/utils/security';
import { formatAnswerForDisplay } from '@/utils/quizAnswerDisplay';
import { RubricGuideExamples } from './RubricGuideExamples';
import { StudentRubricButton } from './StudentRubricButton';
import { RubricScaleTable } from './RubricScaleTable';
import {
  rubricConverts,
  rubricMaxPoints,
  sumRubricScorePoints,
} from '@/utils/rubricPoints';
import { formatScore } from '@/utils/formatScore';
import type { WrittenResponseEditorHandle } from './WrittenResponseEditor';
import { StimulusSelectionToolbar } from './StimulusSelectionToolbar';
import {
  hasSelectableStimulus,
  useQuizPassageTools,
} from './useQuizPassageTools';
import { countWords } from '@/utils/wordCount';
import { wordLimitStatus } from '@/utils/wordLimit';
import { AnnotatedResponseView } from '@/components/widgets/QuizWidget/components/AnnotatedResponseView';
import { useDialog } from '@/context/useDialog';
import { StudentLeaderboard } from './StudentLeaderboard';
import { QuizPausedPlaceholder } from './QuizPausedPlaceholder';
import {
  clearQuizDrafts,
  keepQuizDrafts,
  markQuizDraftSaved,
  stampQuizEdit,
  quizDraftKey,
  restoreQuizDrafts,
} from './quizDraftStore';
import { MatchingResponseInput } from './MatchingResponseInput';
import { OrderingResponseInput } from './OrderingResponseInput';
import {
  useQuizReadAloud,
  type ReadAloudItemControls,
} from './readAloud/useQuizReadAloud';
import { ReadAloudButton } from './readAloud/ReadAloudButton';
import { CrossOutChoiceButton } from './CrossOutChoiceButton';
import {
  AnswerImage,
  AnswerImageReloadArea,
  AnswerImageZoomButton,
} from './AnswerImage';
import { pictureOnlyName } from './pictureOnlyName';
import { AnswerPictureText } from './AnswerPictureText';
import { RecapChoiceList } from './RecapChoiceList';
import { publicImageOnlyPictures } from '@/utils/quizAnswerImages';
import { hasSideBank } from './structuredLayout';
import { OrderingListInput } from './OrderingListInput';
import { orderFromSaved, startingOrder } from './orderingListOrder';
import {
  crossOutStorageKey,
  useCrossedOutChoices,
} from './useCrossedOutChoices';
import { STUDENT_VIEW_SESSION_ID } from '@/utils/quizStudentViewSession';
import { StudentAccommodationBar } from './StudentAccommodationBar';
import {
  highlightClass,
  sameReadAloudPart,
} from './readAloud/readAloudHighlight';
import { useStaffAudienceGate } from '@/components/student/useStaffAudienceGate';
import { usePreviewMode } from '@/hooks/usePreviewMode';
import { isReviewGame } from '@/utils/quizWidgetKind';
import { ResultsWatermark } from './ResultsWatermark';
import { useWatermarkStudentName } from '@/components/student/useWatermarkStudentName';
import { ResultsTabWarningModal } from './ResultsTabWarningModal';
import { useResultsTabWarnings } from '@/hooks/useResultsTabWarnings';
import {
  myAttemptAsResponse,
  useMyQuizAttempts,
} from '@/hooks/useQuizResponseAttempts';
import {
  resolveTabStrikeRules,
  useTabStrikePolicy,
  type TabAutoSubmitReason,
} from '@/hooks/useTabStrikePolicy';
import { useTabSubmitNotice } from '@/hooks/useTabSubmitNotice';
import { useInputSignals } from '@/hooks/useInputSignals';
import { useLiveViewReport } from '@/hooks/useLiveViewReport';
import { isHandedOff } from '@/utils/attemptHandOff';
import {
  TabStrikeWarning,
  TabWarningModal,
} from '@/components/common/TabWarningModal';
import {
  getEffectiveTabWarningThreshold,
  hasReachedTabWarningThreshold,
} from '@/utils/tabWarningThreshold';
import {
  serveQuestionSubset,
  applyHiddenOptions,
  applyModifiedRubric,
  applyRevealedRubric,
  applyModifiedWording,
  applyStudentVersion,
  withStudentVersionStimuli,
  applyTimeMultiplier,
  serveLocalizedQuestion,
} from '@/utils/quizOverrideServing';
import { ttsLanguageForTranslationLocale } from '@/config/quizReadAloud';
import {
  applyLocalizedStrings,
  localizedQuizTitle,
} from '@/utils/quizLocalizedDisplay';
import { useEphemeralAppLanguage } from '@/hooks/useEphemeralAppLanguage';
import { dictationLanguages } from '@/utils/speechToText/languages';
import type { EditorDictation } from '@/utils/speechToText/types';
import { languageNativeLabel } from '@/utils/languageNativeLabel';
import {
  toCanonicalAnswer,
  toDisplayAnswer,
} from '@/utils/quizLocalizedAnswer';
import { encodeMultiAnswer, parseMultiAnswer } from '@/utils/quizMultiAnswer';
import { splitRevealedAnswer } from '@/utils/quizFibAlternates';
import {
  cleanBlankAnswer,
  FIB_BLANK_SEP,
  revealedBlanksMatch,
} from '@/utils/quizFibBlanks';
import { FibDictateMic, FibMultiBlankInput } from './FibMultiBlankInput';
import { FIB_ROW_ATTR } from '@/utils/speechToText/blankPhrase';
import { QuestionPrompt } from './QuestionPrompt';
import { StudentOfflineBanner } from '@/components/common/StudentOfflineBanner';
import { FibChoiceBlanksInput } from './FibChoiceBlanksInput';
import { hasChoiceBlanks } from '@/utils/quizBlankTypes';
import { fillWordBankChoice } from '@/utils/quizWordBank';
import { WordBankFillContext } from './wordBankFill';
import { AccentKeysArea } from '@/components/student/keyboards/AccentKeys';
import { answerAccents } from '@/config/studentKeyboards';
import { isValidDraw, orderServedQuestions } from '@/utils/questionBanks';
import { chooseServedDraw } from '@/utils/quizBankDraw';
import { groupQuestionsByTargets } from '@/utils/quizTargetStats';
import {
  formatScorePoints,
  publishedScorePoints,
  resolveResultsVisibility,
} from '@/utils/quizResultsVisibility';
import { useQuizScoreOnSubmit } from '@/hooks/useQuizScoreOnSubmit';
import { useMyPreviousAnswers } from '@/hooks/useMyPreviousAnswers';
import { PreviousAnswerPanel } from './PreviousAnswerPanel';
import {
  DEFAULT_WRITTEN_RETURN_MODE,
  isPaperWrittenAnswer,
  paperPageNumberOf,
  paperWrittenView,
  type GetPaperPageCall,
  type PaperWrittenPlaceholder,
  type PaperWrittenView,
} from '@/utils/paperWritten';
import { keptPageRefs } from '@/utils/paperPageFetch';
import { StudentPaperPages } from './paper/StudentPaperPages';
import {
  StudentPaperCrop,
  type StudentPaperCropProps,
} from './paper/StudentPaperCrop';
import type { GetPaperWrittenCropCall } from '@/utils/paperCropFetch';
import {
  countAnsweredQuestions,
  listOpenQuestions,
} from '@/utils/quizCompleteness';
import { useStudentAssignmentPointer } from '@/hooks/useStudentAssignmentPointer';
import { useMyStudentVersions } from '@/hooks/useMyStudentVersions';
import { AssignmentExcludedNotice } from '@/components/student/AssignmentExcludedNotice';
import { StudentBrandBackdrop } from '@/components/student/StudentBrandBackdrop';
import { resolveEffectiveWindow } from '@/utils/assignmentWindow';
import { effectivePageProtections } from '@/utils/pageProtections';
import { isForeignPointer } from '@/utils/pointerOwnership';
import { PageProtectionGuards } from '@/components/common/PageProtectionGuards';
import {
  fillCalcPublicQuestion,
  withAttemptCalcAnswers,
} from '@/utils/quizCalcResponse';
import { calcAttemptKey } from '@/utils/quizCalculated';
import {
  getScoreSuffix,
  isGamificationActive,
} from '@/components/widgets/QuizWidget/utils/quizScoreboard';
import {
  playCorrectChime,
  playIncorrectBuzz,
  playCountdownTick,
  playStreakSound,
} from '@/utils/quizAudio';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

// How long a turn-in waits for recordings still uploading before it goes ahead.
const TURN_IN_UPLOAD_WAIT_MS = 8000;
// A recording saved this recently is still on its first upload in some tab.
const OUTBOX_RESEND_GRACE_MS = 5 * 60_000;
const OUTBOX_RESEND_INTERVAL_MS = 60_000;
// Bounds the callable calls one open page makes for a recording that keeps failing.
const OUTBOX_MAX_RETRIES_PER_PAGE = 10;
// How long Submit waits on a slow recording before it offers Submit anyway.
const SAVING_BLOCK_MS = 30_000;

/** Starts the saving clock on its first call; true once it has run past SAVING_BLOCK_MS. */
function savingWaitOver(since: { current: number | null }): boolean {
  const now = Date.now();
  since.current ??= now;
  return now - since.current >= SAVING_BLOCK_MS;
}

// Lazy-load the rich-text editor so the bundle for legacy quiz types isn't
// pulled into the initial student-app payload. Loaded on first render of a
// free-response question.
const QuizGamePlay = React.lazy(() =>
  import('./game/QuizGamePlay').then((m) => ({ default: m.QuizGamePlay }))
);
const MathAnswerField = React.lazy(
  () => import('@/components/student/keyboards/MathAnswerField')
);
const WrittenResponseEditor = React.lazy(() =>
  import('./WrittenResponseEditor').then((m) => ({
    default: m.WrittenResponseEditor,
  }))
);

// ─── Root component ───────────────────────────────────────────────────────────

interface QuizStudentAppProps {
  /**
   * True when rendered inside the Google Classroom add-on iframe. Changes the
   * results lockout to an in-iframe "see your teacher" screen instead of
   * redirecting to the standalone /my-assignments page (which isn't designed
   * for the partitioned iframe). Threaded down to the results screens.
   */
  embedded?: boolean;
  /**
   * Watermark label for the otherwise-nameless studentRole (Classroom SSO)
   * session. Standalone routes (/join, /quiz, /my-assignments) leave this unset
   * and fall back to the auth displayName / PIN.
   */
  watermarkNameOverride?: string;
}

export const QuizStudentApp: React.FC<QuizStudentAppProps> = ({
  embedded = false,
  watermarkNameOverride,
}) => {
  // preview mode — see hooks/usePreviewMode
  const previewMode = usePreviewMode();
  const { t } = useTranslation();

  const {
    ready: authReady,
    failed: authFailed,
    isStudentRole,
    isPinLogin,
  } = useStudentAuthBootstrap({
    enabled: !previewMode,
    keepPinLogin: true,
    readClaims: true,
    label: 'QuizStudentApp',
  });

  if (previewMode) {
    return <QuizPreviewLobby />;
  }

  if (!authReady) {
    return <FullPageLoader message={t('quizStudent.common.loading')} />;
  }

  if (authFailed || !auth.currentUser) {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center gap-4 p-6">
        <AlertCircle className="w-10 h-10 text-red-400" />
        <p className="text-slate-300 text-sm text-center">
          {t('quizStudent.join.unableToConnect')}
        </p>
        <ReloadButton dark />
      </div>
    );
  }

  return (
    <QuizJoinFlow
      isStudentRole={isStudentRole}
      paidDictationAllowed={isStudentRole && !isPinLogin}
      embedded={embedded}
      watermarkNameOverride={watermarkNameOverride}
    />
  );
};

// ─── Preview lobby ────────────────────────────────────────────────────────────

/** Static read-only preview of the quiz join form — no hooks, no auth, no
 * submission. Mounted when the URL carries `?preview=1` so a teacher can
 * verify what students will see without their Firebase Auth session being
 * touched by `signInAnonymously` or the SSO auto-join path. */
const QuizPreviewLobby: React.FC = () => {
  const { t } = useTranslation();
  const urlCode =
    typeof window === 'undefined'
      ? ''
      : (new URLSearchParams(window.location.search).get('code') ?? '');
  return (
    <StudentPinJoinCard
      preview
      title={t('quizStudent.join.title')}
      intro={t('quizStudent.join.intro')}
      code={{
        value: urlCode,
        onChange: () => undefined,
        placeholder: t('quizStudent.join.codePlaceholder'),
        maxLength: 8,
      }}
      codeTourId="student.quiz.join-code"
      pin=""
      onPinChange={() => undefined}
      pinTourId="student.quiz.join-pin"
      onSubmit={() => undefined}
      submitTourId="student.quiz.join"
      busy={false}
    />
  );
};

// ─── Join flow ────────────────────────────────────────────────────────────────

const QuizJoinFlow: React.FC<{
  isStudentRole: boolean;
  /** Signed in with a school account, not a PIN (D15). */
  paidDictationAllowed: boolean;
  embedded: boolean;
  watermarkNameOverride?: string;
}> = ({
  isStudentRole,
  paidDictationAllowed,
  embedded,
  watermarkNameOverride,
}) => {
  const { t } = useTranslation();
  const params = new URLSearchParams(window.location.search);
  const urlCode = params.get('code') ?? '';
  // A Schoology launch names the teacher who added the quiz; join only their session.
  const urlTeacher = params.get('teacher') ?? undefined;

  const [code, setCode] = useState(urlCode);
  const [pin, setPin] = useState('');
  // View as student (ADMIN_VIEW_AS.md D15): show an existing response, never join.
  const preview = getStudentPreview();
  const previewSessionId = preview?.kind === 'quiz' ? preview.sessionId : null;
  const previewKey = preview?.kind === 'quiz' ? preview.studentKey : null;
  // Join flow: SSO gate lookup, PIN form, period picker, auto-join errors.
  // The gate starts 'pending' when a URL code must be looked up first.
  const [flow, dispatchFlow] = useReducer(
    quizJoinFlowReducer,
    {
      previewing: previewSessionId !== null,
      lookupFirst: !!urlCode && !embedded,
    },
    initialQuizJoinFlow
  );
  const joined = flow.step.kind === 'joined';
  const entry = flow.step.kind === 'entry' ? flow.step : null;
  const periodStep = entry?.periods ?? null;
  const selectedPeriod = entry?.selectedPeriod ?? null;
  const ssoGate = flow.gate;

  // SSO joiners auto-join on mount (no PIN). This guard prevents the effect
  // below from triggering twice in StrictMode and keeps the form invisible
  // while the lookup+join is in flight.
  const ssoAutoJoinStartedRef = useRef(false);
  // A Staff-audience link: district Google sign-in, then the same no-PIN join as SSO.
  const [staffLink, setStaffLink] = useState(false);
  const staffGate = useStaffAudienceGate(staffLink);
  const autoJoin = isStudentRole || staffGate.status === 'ok';
  const attemptsLeftOn = useStudentFeatureOpen('student-attempts-left');

  const {
    session,
    myResponse,
    loading,
    error,
    lookupSession,
    joinQuizSession,
    subscribeForReview,
    previewResponse,
    submitAnswer,
    commitRecordingTake,
    setArtifactUploadState,
    markUnresponded,
    acknowledgeRecordingNotice,
    completeQuiz,
    reportTabSwitch,
    saveTabExits,
    saveInputSignals,
    reportLivePosition,
    setHandRaised,
    setProfileBlocked,
    startAttemptClock,
    submitPart,
    resumePart,
    recordStimulusPlay,
    reportStimulusError,
    setServedQuestionIds,
    drawBankQuestions,
    warningCount,
    periodKeys,
    contentPending,
    waitingForStart,
    markedAbsent,
  } = useQuizSessionStudent();
  useQuizScoreOnSubmit(session, myResponse);
  // A response seen once and then gone means the teacher removed this student.
  const [responseSeenFor, setResponseSeenFor] = useState<string | null>(null);
  if (myResponse && session && responseSeenFor !== session.id) {
    setResponseSeenFor(session.id);
  }
  const hadResponse = !!session && responseSeenFor === session.id;

  const handleJoin = useCallback(
    async (joinCode: string, joinPin: string) => {
      // Anon (PIN) joiners must always disambiguate by period — same PIN can
      // recur across periods, and `pin-{period}-{pin}` is what keys the
      // response doc. Show the picker whenever the assignment declares any
      // periods, even when there is only one. (handleJoin is only reached on
      // the anon path; the SSO auto-join effect short-circuits before render.)
      let sessionInfo: Awaited<ReturnType<typeof lookupSession>>;
      try {
        sessionInfo = await lookupSession(joinCode);
      } catch (err) {
        // If a previous attempt advanced the form to the period picker and
        // the next lookup throws (network blip, code re-entered), reset the
        // form back to the code/PIN screen so the user isn't trapped on a
        // stale picker showing the hook's `error` text. The hook's own
        // error state surfaces below the form.
        dispatchFlow({ type: 'lookupFailed' });
        throw err;
      }
      if (sessionInfo?.anonymousJoinBlocked) {
        dispatchFlow({ type: 'joinBlocked' });
        return;
      }
      const periods = sessionInfo?.periodNames ?? [];
      if (periods.length > 0) {
        dispatchFlow({ type: 'periodsNeeded', periods });
        return;
      }
      // No periods configured — join with classPeriod undefined.
      await joinQuizSession(joinCode, joinPin, undefined);
      dispatchFlow({ type: 'joined' });
    },
    [lookupSession, joinQuizSession]
  );

  // Only anonymous joiners pick a period, so the PIN is set; it keys `pin-{period}-{pin}`.
  const handlePeriodPick = useCallback(
    async (period: string) => {
      dispatchFlow({ type: 'periodPicked', period });
      await joinQuizSession(code, pin, period);
      dispatchFlow({ type: 'joined' });
    },
    [joinQuizSession, code, pin]
  );

  // SSO auto-join: bypass the PIN form AND the period picker entirely. SSO
  // students arrive with a stable identity (auth.uid via /student/login),
  // already matched to their class via classId — so the response doc is
  // keyed by auth.uid and classPeriod is irrelevant for join. The teacher
  // monitor view can resolve a student's period from their classId via the
  // roster if it needs to group by period.
  useEffect(() => {
    if (!autoJoin) return;
    if (!urlCode) return;
    if (joined) return;
    if (ssoAutoJoinStartedRef.current) return;
    ssoAutoJoinStartedRef.current = true;

    const run = async () => {
      try {
        // Fail-open: a lookup failure falls through to the join below, which
        // surfaces its own error.
        try {
          const info = await lookupSession(urlCode, urlTeacher);
          const uid = auth.currentUser?.uid;
          if (info?.sessionId && uid) {
            const snap = await getDoc(
              doc(db, 'student_assignments', uid, 'items', info.sessionId)
            );
            if (
              snap.exists() &&
              snap.data()?.excluded === true &&
              !isForeignPointer(snap.data(), {
                sessionId: info.sessionId,
                kind: 'quiz',
              })
            ) {
              dispatchFlow({ type: 'excluded' });
              return;
            }
          }
        } catch {
          // Ignore — proceed to join.
        }
        await joinQuizSession(urlCode, undefined, undefined, urlTeacher);
        dispatchFlow({ type: 'joined' });
      } catch (err) {
        // Fall back to read-only review mode in two cases so the student can
        // see their published score / responses / answers:
        //   1. SessionEndedError — the session is over (the /my-assignments
        //      Completed path).
        //   2. AttemptLimitReachedError — the student already completed this
        //      quiz and is at the attempt cap, but the session is STILL active
        //      (a Google Classroom async attachment never gets "ended" by a
        //      live teacher). Without this, a completed student who reopens a
        //      published assignment hits the generic "attempt limit reached"
        //      error screen and can never reach the published-results gate —
        //      the exact symptom of grades being published but invisible until
        //      the teacher manually ends the session. Re-join threw BEFORE any
        //      reset, so the response is still `status: 'completed'` and the
        //      active-session gate renders PublishedScoreReview.
        // Branch on the typed sentinels rather than the error message — the
        // latter would silently break the fallback if the copy ever changes.
        // Other join failures (no such code, network error, etc.) bubble up to
        // the existing error UI.
        if (
          err instanceof SessionEndedError ||
          err instanceof AttemptLimitReachedError
        ) {
          try {
            await subscribeForReview(urlCode, urlTeacher);
            dispatchFlow({ type: 'joined' });
            return;
          } catch (reviewErr) {
            console.warn(
              '[QuizStudentApp] subscribeForReview fallback failed:',
              reviewErr
            );
            // No submission to review → the student is opening a closed
            // assignment they never took. The hook `error` is now the
            // misleading "No submission found…"; surface the real join reason
            // (e.g. "This quiz session has already ended.") with top precedence.
            dispatchFlow({
              type: 'reviewUnavailable',
              message:
                err instanceof Error
                  ? err.message
                  : t('quizStudent.join.closed'),
            });
            return;
          }
        }
        console.warn('[QuizStudentApp] SSO auto-join failed:', err);
        // Surface the failure to the UI. The hook's own `error` state will
        // also be populated, and the render branch below prefers that more
        // detailed message when available.
        const message =
          err instanceof Error ? err.message : t('quizStudent.join.loadFailed');
        dispatchFlow({ type: 'autoJoinFailed', message });
        // Re-arm so a retry button (if added later) can re-trigger.
        ssoAutoJoinStartedRef.current = false;
      }
    };
    void run();
  }, [
    autoJoin,
    urlCode,
    urlTeacher,
    joined,
    joinQuizSession,
    subscribeForReview,
    lookupSession,
    t,
  ]);

  useEffect(() => {
    if (previewSessionId && previewKey) {
      previewResponse(previewSessionId, previewKey);
    }
  }, [previewSessionId, previewKey, previewResponse]);

  // Resolve the SSO gate. SSO students skip it (the auto-join effect handles
  // them). Otherwise look up the session to learn whether it's ClassLink-
  // rostered; any failure falls back to the PIN path (fail-open) so a flaky
  // lookup never blocks a student from joining. Runs only for URL-code joins
  // (otherwise ssoGate starts at 'pin' and this effect returns immediately).
  useEffect(() => {
    if (ssoGate !== 'pending') return;
    // SSO students are handled by the auto-join effect, and the render branch
    // above returns for them before the gate is ever shown — so just skip the
    // lookup. We deliberately don't setState here: forcing ssoGate to 'pin'
    // would be a synchronous derived-state reset inside an effect (the
    // remaining 'pending' value is simply never rendered for SSO students).
    if (isStudentRole) return;
    // No run-once ref here: the `ssoGate !== 'pending'` guard already stops a
    // re-run once the gate resolves, and `cancelled` makes StrictMode's
    // double-invoke safe (run #1 is cancelled, run #2 resolves). A ref set
    // before the await would instead DEADLOCK under StrictMode — run #2 would
    // early-return on the ref while run #1's setState is suppressed by
    // `cancelled`, stranding the student on the 'pending' loader forever.
    let cancelled = false;
    void (async () => {
      try {
        const info = await lookupSession(urlCode);
        if (cancelled) return;
        if (info?.staffAudience) setStaffLink(true);
        const ssoOffered = shouldGateToSso({
          flagEnabled: QUIZ_SSO_REDIRECT_ENABLED,
          isStudentRole,
          embedded,
          hasCode: !!urlCode,
          classIds: info?.classIds,
        });
        // Sign-in stays available on a session closed to PIN joins.
        dispatchFlow({
          type: 'gateResolved',
          gate: ssoOffered
            ? 'gate'
            : info?.anonymousJoinBlocked
              ? 'blocked'
              : 'pin',
        });
      } catch {
        if (!cancelled) dispatchFlow({ type: 'gateResolved', gate: 'pin' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ssoGate, isStudentRole, embedded, urlCode, lookupSession]);

  const isViewOnly = session?.mode === 'view-only';

  // M17 C3 — this student's own accommodation override, read directly from
  // their pointer doc. A direct `/quiz?code=` visit never mounts
  // `useStudentAssignments` (that hook only backs `/my-assignments`), so the
  // student app reads its own pointer here. Only SSO (`studentRole`)
  // students can be individually targeted (spec §6 non-goal for PIN/anon
  // joiners) — `auth.currentUser.uid` is their stable pseudonym uid, the
  // same key `setAssignmentTargetsV1` fans out pointer docs to.
  const myStudentUid = isStudentRole ? (auth.currentUser?.uid ?? null) : null;
  const myPointer = useStudentAssignmentPointer(
    myStudentUid,
    session?.assignmentId ?? null,
    true,
    { sessionId: session?.id, teacherUid: session?.teacherUid, kind: 'quiz' }
  );
  const pointerOverride: StudentOverride | undefined = myPointer?.override;
  // S16: Student versions arrive from a function, never the pointer; they ride on the override from here.
  const studentVersions = useMyStudentVersions(
    session?.id ?? null,
    // Versions apply only when student-paced, so other modes never ask.
    isStudentRole &&
      session?.sessionMode === 'student' &&
      session.hasStudentVersions === true,
    myResponse ? (myResponse._responseKey ?? myResponse.studentUid) : null
  );
  const myOverride: StudentOverride | undefined = useMemo(
    () =>
      studentVersions.versions &&
      Object.keys(studentVersions.versions).length > 0
        ? { ...pointerOverride, studentVersions: studentVersions.versions }
        : pointerOverride,
    [pointerOverride, studentVersions.versions]
  );
  // D28/D34: Spanish students get the Spanish shell; the choice is never persisted.
  useEphemeralAppLanguage(myOverride?.language);
  // M17 F2 — the pointer's top-level window IS this student's effective one
  // (the CF folds `override.openAt`/`closeAt` into it); it wins over the session.
  const myEffectiveWindow = resolveEffectiveWindow(session, myPointer);
  // Push the live served subset into the session hook so submitAnswer can
  // snapshot it onto the response doc (publish-time scoring reads the
  // snapshot, surviving a later override removal). Ref write — render-safe.
  // Gated on pointer resolution: while the subscription is still loading
  // (`undefined`) a submit must not clear an existing snapshot.
  // Bank-draw sessions serve one persisted draw per attempt, not the M17 subset.
  const bankSlots =
    session?.bankSlots && session.bankSlots.length > 0
      ? session.bankSlots
      : undefined;
  const publicQuestionIds = useMemo(
    () => (session?.publicQuestions ?? []).map((q) => q.id),
    [session?.publicQuestions]
  );
  const drawKey =
    bankSlots && myResponse
      ? `${myResponse.studentUid}:${myResponse.completedAttempts ?? 0}`
      : null;
  // The server's draw for this attempt, or a display-only roll for a turned-in attempt that never got one.
  const [localDraw, setLocalDraw] = useState<{
    key: string;
    ids: string[];
    /** The server wrote these ids. */
    persisted?: boolean;
  } | null>(null);
  let drawIds: string[] | undefined;
  let drawPersisted = false;
  let dealPending = false;
  if (bankSlots && myResponse && drawKey) {
    const persisted = myResponse.servedQuestionIds;
    if (persisted && isValidDraw(publicQuestionIds, bankSlots, persisted)) {
      drawIds = persisted;
      drawPersisted = true;
    } else if (localDraw?.key === drawKey) {
      drawIds = localDraw.ids;
      drawPersisted = localDraw.persisted === true;
    } else if (!isAttemptSubmitted(myResponse)) {
      dealPending = true;
    } else {
      const chosen = chooseServedDraw(persisted, publicQuestionIds, bankSlots);
      setLocalDraw({ key: drawKey, ids: chosen.ids });
      drawIds = chosen.ids;
    }
  }
  // Questions stay pending until the server's draw lands, so no attempt runs on an unsaved roll.
  const dealingKeyRef = useRef<string | null>(null);
  const [drawStalledKey, setDrawStalledKey] = useState<string | null>(null);
  const [drawRefusedKey, setDrawRefusedKey] = useState<string | null>(null);
  useEffect(() => {
    if (!dealPending || !drawKey || !bankSlots) return;
    if (dealingKeyRef.current === drawKey) return;
    dealingKeyRef.current = drawKey;
    const cancel = runBankDraw({
      draw: drawBankQuestions,
      onDrawn: (ids) => {
        setDrawStalledKey(null);
        setDrawRefusedKey(null);
        setLocalDraw({ key: drawKey, ids, persisted: true });
      },
      onRefused: () => setDrawRefusedKey(drawKey),
      onFailure: (err, n) => {
        // A preview can't save a draw, so it shows a roll; a real attempt waits for the server's.
        if (studentPreviewBlocksWrite()) {
          const chosen = chooseServedDraw(
            undefined,
            publicQuestionIds,
            bankSlots
          );
          setLocalDraw({ key: drawKey, ids: chosen.ids });
          return true;
        }
        if (n === 3) console.warn('[QuizStudentApp] Bank draw failing:', err);
        if (n >= 3) setDrawStalledKey(drawKey);
        return false;
      },
    });
    return () => {
      cancel();
      dealingKeyRef.current = null;
    };
  }, [dealPending, drawKey, bankSlots, publicQuestionIds, drawBankQuestions]);
  if (bankSlots) {
    if (drawIds && drawPersisted) setServedQuestionIds(drawIds);
  } else if (myPointer !== undefined) {
    setServedQuestionIds(myOverride?.questionIds ?? null);
  }
  // Served subset of `session.publicQuestions` for this student (§3a-F).
  // Every student-facing denominator below derives from this, never from
  // `session.totalQuestions`/`session.publicQuestions.length` directly.
  const servedPublicQuestions = useMemo(
    () =>
      drawIds
        ? orderServedQuestions(session?.publicQuestions ?? [], drawIds)
        : serveQuestionSubset(
            session?.publicQuestions ?? [],
            myOverride?.questionIds
          ),
    [session?.publicQuestions, myOverride?.questionIds, drawIds]
  );
  const servedTotalQuestions =
    drawIds || myOverride?.questionIds
      ? servedPublicQuestions.length
      : (session?.totalQuestions ?? 0);
  const servedQuestionIdList = useMemo(
    () => servedPublicQuestions.map((q) => q.id),
    [servedPublicQuestions]
  );
  // Raw `answers.length` over-counts once `unresponded` markers exist.
  const myAnsweredCount = countAnsweredQuestions(
    myResponse?.answers ?? [],
    servedQuestionIdList,
    session?.paperWrittenQuestionIds
  );

  // Subscribe to auth so the view-log effect re-runs when anon sign-in
  // resolves; `auth.currentUser` alone is non-reactive.
  const [authedUid, setAuthedUid] = useState<string | null>(
    auth.currentUser?.uid ?? null
  );
  useEffect(() => {
    return onAuthStateChanged(auth, (user) => setAuthedUid(user?.uid ?? null));
  }, []);

  // Per-period gate, re-checked as the clock passes a window edge.
  const { now: periodNow, paused: periodLocked } = usePeriodGate({
    session,
    periodKeys,
    uid: authedUid,
    active: session?.status !== 'ended',
  });

  // M17 C2 (§3a-D) — clock-skew guard for the mid-attempt window-close
  // auto-submit below: window comparisons use server-offset time, not raw
  // Date.now().
  useEffect(() => {
    syncServerTime(authedUid);
  }, [authedUid]);

  // View tracking — log each pageview of a view-only Share link as an
  // immutable doc in the session's `views/` subcollection. Best-effort and
  // fire-and-forget; the Firestore rule accepts a single `viewedAt` field.
  // The `wroteViewRef` guard prevents duplicate writes from React StrictMode
  // double-invokes in dev and from unrelated session-doc field changes that
  // re-run the effect (e.g. teacher status flips). The contract is "URL
  // opens, refresh-inflation accepted" — but a single mount = one write.
  const wroteViewRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isViewOnly || !session?.id || !authedUid) return;
    if (studentPreviewBlocksWrite()) return;
    if (wroteViewRef.current === session.id) return;
    wroteViewRef.current = session.id;
    const sessionId = session.id;
    void addDoc(collection(db, 'quiz_sessions', sessionId, 'views'), {
      viewedAt: serverTimestamp(),
    }).catch((err) => {
      // logError (not warn) so a sustained 100% failure rate — e.g.
      // schema drift breaking the rule's keys().hasOnly check — surfaces in
      // any error-level log filter rather than getting lost in warn noise.
      logError('QuizStudentApp.viewLog', err, { sessionId });
    });
  }, [isViewOnly, session?.id, authedUid]);

  // Questions answered with Speech to text in this attempt; saved with the answer.
  const dictatedIdsRef = useRef<{ attempt: number; ids: Set<string> }>({
    attempt: 0,
    ids: new Set(),
  });
  const dictatedAttempt = myResponse?.completedAttempts ?? 0;
  const dictatedIdsFor = useCallback((attempt: number): Set<string> => {
    if (dictatedIdsRef.current.attempt !== attempt) {
      dictatedIdsRef.current = { attempt, ids: new Set() };
    }
    return dictatedIdsRef.current.ids;
  }, []);
  const handleAnswer = useCallback(
    async (
      questionId: string,
      answer: string,
      speedBonus?: number,
      opts?: {
        isDraft?: boolean;
        timedOutUnderMinimum?: boolean;
        timedOut?: boolean;
        liveRevisit?: boolean;
      }
    ) => {
      // View-only shares never persist responses — the Firestore rule
      // rejects the write defense-in-depth, but skip it client-side too so
      // the console stays clean.
      if (isViewOnly) return;
      await submitAnswer(
        questionId,
        answer,
        speedBonus,
        dictatedIdsFor(dictatedAttempt).has(questionId)
          ? { ...opts, dictated: true }
          : opts
      );
    },
    [submitAnswer, isViewOnly, dictatedIdsFor, dictatedAttempt]
  );
  const markDictated = useCallback(
    (questionId: string) => {
      dictatedIdsFor(dictatedAttempt).add(questionId);
    },
    [dictatedIdsFor, dictatedAttempt]
  );

  // Uploads around a turn-in: it waits briefly, and a failure after it is handed to the server.
  const [uploadGate] = useState(createTurnInUploadGate);
  const uploadActions = useMemo<UploadSettleActions>(
    () => ({
      write: (job, state) =>
        setArtifactUploadState(job.questionId, job.artifactId, state),
      handOff: async (job) => {
        if ((await resendRecording(job)) !== 'retry')
          await defaultRecordingOutbox()
            .remove(job.artifactId)
            .catch(() => undefined);
      },
    }),
    [setArtifactUploadState]
  );

  const handleComplete = useCallback(
    async (opts?: { timeUp?: boolean }) => {
      if (isViewOnly) return;
      await uploadGate.turnIn(
        () => (opts ? completeQuiz(opts) : completeQuiz()),
        uploadActions,
        TURN_IN_UPLOAD_WAIT_MS
      );
      const sessionId = session?.id;
      const responseKey = myResponse?._responseKey;
      if (sessionId && responseKey) clearQuizDrafts(sessionId, responseKey);
      if (sessionId && responseKey && session?.mediaResponseEnabled === true) {
        void defaultTakeRecoveryStore()
          .removeForResponse(sessionId, responseKey)
          .catch(() => undefined);
      }
    },
    [
      completeQuiz,
      isViewOnly,
      myResponse?._responseKey,
      session?.id,
      session?.mediaResponseEnabled,
      uploadActions,
      uploadGate,
    ]
  );

  // Tennessen acknowledgment. localStorage is the once-per-device fast path;
  // `recordingNoticeAckedAt` on the response doc is the durable proof and
  // carries the ack to a student who continues on another device.
  const noticeAckKey = session?.id
    ? `spart_quiz_recording_ack_${session.id}`
    : null;
  const [localNoticeAckedAt, setNoticeAckedAt] = useState<number | null>(null);
  const [ackKeyRead, setAckKeyRead] = useState<string | null>(null);
  if (noticeAckKey && ackKeyRead !== noticeAckKey) {
    setAckKeyRead(noticeAckKey);
    let stored: number | null;
    try {
      const raw = window.localStorage.getItem(noticeAckKey);
      stored = raw ? Number(raw) || null : null;
    } catch {
      stored = null;
    }
    setNoticeAckedAt(stored);
  }
  const noticeAckedAt =
    localNoticeAckedAt ?? myResponse?.recordingNoticeAckedAt ?? null;

  const handleAcknowledgeNotice = useCallback(() => {
    const at = Date.now();
    setNoticeAckedAt(at);
    void acknowledgeRecordingNotice(at).catch((err) => {
      console.error('[QuizStudentApp] notice ack write failed:', err);
    });
    if (!noticeAckKey) return;
    try {
      window.localStorage.setItem(noticeAckKey, String(at));
    } catch {
      // A blocked storage quota only costs a repeat of the notice.
    }
  }, [acknowledgeRecordingNotice, noticeAckKey]);

  const recordingNotice = useQuizRecordingNoticeSettings(
    session?.mediaResponseEnabled === true
  );
  const noticeRequired = recordingNotice.settings.enabled;
  // The session whose mic check passed on this page; a reload asks again.
  const [micReadyFor, setMicReadyFor] = useState<string | null>(null);
  const sessionIdForMic = session?.id ?? null;
  const handleMicReady = useCallback(() => {
    setMicReadyFor(sessionIdForMic);
  }, [sessionIdForMic]);

  // Bytes for takes whose archive failed, so "Try again" re-sends the SAME
  // artifact (same storagePath) instead of pretending something is retrying.
  const retryableTakesRef = useRef(new Map<string, Blob>());

  const runRecordingUpload = useCallback(
    async (questionId: string, artifact: ResponseArtifact, blob: Blob) => {
      const sessionId = session?.id;
      const studentUid = authedUid;
      const responseKey = myResponse?._responseKey;
      if (!sessionId || !studentUid || !responseKey) return;
      const job = {
        sessionId,
        studentUid,
        responseKey,
        questionId,
        artifactId: artifact.id,
        blob,
        mimeType: artifact.mimeType ?? blob.type,
      };
      // Kept on the device until SpartBoard has it, so Submit or a closed tab can't lose it.
      await defaultRecordingOutbox()
        .put(job, Date.now())
        .catch(() => undefined);
      const result = await uploadGate.run(
        job,
        async () => {
          const r = await enqueueQuizMediaUpload(job);
          if (r.uploadState === 'uploaded')
            void defaultRecordingOutbox()
              .remove(job.artifactId)
              .catch(() => undefined);
          if (r.uploadState === 'failed')
            retryableTakesRef.current.set(artifact.id, blob);
          else retryableTakesRef.current.delete(artifact.id);
          return r;
        },
        uploadActions
      );
      if (result.uploadState === 'failed') {
        throw new Error(result.error ?? 'Archive failed');
      }
    },
    [
      authedUid,
      myResponse?._responseKey,
      session?.id,
      uploadActions,
      uploadGate,
    ]
  );

  // Sends recordings this device still holds, including ones a closed tab or an early Submit left behind.
  const outboxRetriesRef = useRef(new Map<string, number>());
  const resendOutbox = useEffectEvent(async () => {
    if (!authedUid || isViewOnly) return;
    const outbox = defaultRecordingOutbox();
    const now = Date.now();
    const entries = await outbox.list(authedUid, now);
    for (const entry of entries) {
      if (uploadGate.stateOf(entry.artifactId) === 'uploading') continue;
      if (now - entry.savedAt < OUTBOX_RESEND_GRACE_MS) continue;
      const retries = outboxRetriesRef.current.get(entry.artifactId) ?? 0;
      if (retries >= OUTBOX_MAX_RETRIES_PER_PAGE) continue;
      const outcome = await resendRecording(entry);
      if (outcome === 'retry') {
        outboxRetriesRef.current.set(entry.artifactId, retries + 1);
        continue;
      }
      await outbox.remove(entry.artifactId).catch(() => undefined);
      // The answer on screen catches up, so Submit stops asking to record it again.
      if (
        outcome === 'sent' &&
        entry.sessionId === session?.id &&
        entry.responseKey === myResponse?._responseKey
      ) {
        retryableTakesRef.current.delete(entry.artifactId);
        await setArtifactUploadState(
          entry.questionId,
          entry.artifactId,
          'uploaded'
        ).catch(() => undefined);
      }
    }
  });
  useEffect(() => {
    if (!authedUid) return;
    let running = false;
    const run = () => {
      if (running) return;
      running = true;
      void resendOutbox()
        .catch(() => undefined)
        .finally(() => {
          running = false;
        });
    };
    run();
    const timer = window.setInterval(run, OUTBOX_RESEND_INTERVAL_MS);
    window.addEventListener('online', run);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', run);
    };
  }, [authedUid]);

  const handleRetryRecordingUpload = useCallback(
    async (questionId: string, artifact: ResponseArtifact) => {
      if (isViewOnly) return;
      const blob = retryableTakesRef.current.get(artifact.id);
      if (!blob) return;
      await setArtifactUploadState(questionId, artifact.id, 'pending');
      await runRecordingUpload(questionId, artifact, blob);
    },
    [isViewOnly, runRecordingUpload, setArtifactUploadState]
  );

  const recordingUploadState = useCallback(
    (artifactId: string) => uploadGate.stateOf(artifactId),
    [uploadGate]
  );

  const canRetryRecordingUpload = useCallback(
    (artifactId: string) => retryableTakesRef.current.has(artifactId),
    []
  );

  const handleCommitRecording = useCallback(
    async (questionId: string, take: AudioTake, locale?: string) => {
      if (isViewOnly) return;
      const sessionId = session?.id;
      const studentUid = authedUid;
      const responseKey = myResponse?._responseKey;
      if (!sessionId || !studentUid || !responseKey) return;

      const artifactId = crypto.randomUUID();
      const artifact: ResponseArtifact = {
        id: artifactId,
        slot: 'primary',
        kind: 'audio',
        storagePath: buildQuizMediaStoragePath(
          sessionId,
          responseKey,
          artifactId,
          take.mimeType
        ),
        mimeType: take.mimeType,
        bytes: take.blob.size,
        durationMs: take.durationMs,
        uploadState: 'pending',
      };

      // The metadata lands first, so a mid-upload crash still shows the
      // student a pending take rather than losing the question silently.
      const takeIndex = await commitRecordingTake({
        questionId,
        artifact,
        noticeAckedAt: noticeAckedAt ?? undefined,
        micState: take.micState,
        ...(locale ? { locale } : {}),
      });
      // null means the commit was declined (closed slot, or the response doc
      // no longer exists) — never upload an artifact no answers row references.
      if (takeIndex === null) return;

      await runRecordingUpload(questionId, artifact, take.blob);
    },
    [
      authedUid,
      commitRecordingTake,
      isViewOnly,
      myResponse?._responseKey,
      noticeAckedAt,
      runRecordingUpload,
      session?.id,
    ]
  );

  // One answer entry, up to three artifacts (D19); the entry lands before any upload.
  const handleCommitWhiteboard = useCallback(
    async (questionId: string, take: WhiteboardTake, locale?: string) => {
      if (isViewOnly) return;
      const sessionId = session?.id;
      const studentUid = authedUid;
      const responseKey = myResponse?._responseKey;
      if (!sessionId || !studentUid || !responseKey) return;

      const parts = buildWhiteboardTakeArtifacts(take, (artifactId, mimeType) =>
        buildQuizMediaStoragePath(sessionId, responseKey, artifactId, mimeType)
      );
      const takeIndex = await commitRecordingTake({
        questionId,
        artifacts: parts.map((p) => p.artifact),
        ...(take.micState ? { micState: take.micState } : {}),
        noticeAckedAt: noticeAckedAt ?? undefined,
        ...(locale ? { locale } : {}),
      });
      if (takeIndex === null) return;

      const results = await Promise.allSettled(
        parts.map((p) => runRecordingUpload(questionId, p.artifact, p.blob))
      );
      const failed = results.find((r) => r.status === 'rejected');
      if (failed) throw failed.reason;
    },
    [
      authedUid,
      commitRecordingTake,
      isViewOnly,
      myResponse?._responseKey,
      noticeAckedAt,
      runRecordingUpload,
      session?.id,
    ]
  );

  const handleMarkUnresponded = useCallback(
    async (questionId: string, reason: UnrespondedReason) => {
      if (isViewOnly) return;
      await markUnresponded(questionId, reason);
    },
    [isViewOnly, markUnresponded]
  );

  // Auto-join only works when a code AND a pin are both known. Since pin comes
  // from a form field there's no auto-join on URL code alone — the student
  // must always enter their PIN manually.
  // (If you want URL-based pin support: ?code=XXXXXX&pin=01 is an option for
  // future work, but not implemented here to avoid leaking PINs in URL logs.)

  // Teacher skipped this student: the class channel still carries the session,
  // so the exclusion marker is the only thing that can stop the activity here.
  if (flow.step.kind === 'excluded' || myPointer?.excluded) {
    return <AssignmentExcludedNotice />;
  }

  // Period selection step — shown to anon joiners when the session declares
  // any class periods. SSO joiners skip this and join via the auto-join effect.
  if (periodStep && !joined) {
    return (
      <StudentPeriodPicker
        periods={periodStep}
        pendingPeriod={loading ? selectedPeriod : null}
        onPick={(period) => {
          // joinQuizSession re-throws after setting `error`; catch so it isn't unhandled.
          handlePeriodPick(period).catch((err: unknown) => {
            console.warn('[QuizStudentApp] Period join failed:', err);
          });
        }}
        error={error}
        optionTourId="student.quiz.period"
        onBack={() => dispatchFlow({ type: 'periodBack' })}
        backTourId="student.quiz.period-back"
      />
    );
  }

  // Not yet joined
  if (!joined || !session) {
    // SSO students never see the PIN form — the auto-join effect above
    // handles them. Show a quiet loader (or the error if lookup/join
    // failed) until `joined` flips. Periods picker is rendered earlier in
    // the function and short-circuits before we reach this branch.
    //
    // Precedence: the terminal error wins — set only when the review fallback
    // found no submission for a CLOSED assignment, it carries the real "…has
    // already ended." reason over the hook's misleading "No submission found…".
    // Otherwise prefer the hook `error` (e.g. the friendly "ask your teacher to
    // enroll you" hint on a class-gate denial), then the auto-join error (which
    // captures lookupSession failures the hook never sees).
    if (previewSessionId)
      return <FullPageLoader message={t('quizStudent.common.loading')} />;
    if (markedAbsent) return <StudentAbsentScreen title={markedAbsent.title} />;
    if (waitingForStart)
      return (
        <StudentScreenShell>
          <StudentScreenMark icon={Hourglass} />
          <StudentScreenTitle>
            {t('quizStudent.startHold.title', {
              defaultValue: 'Waiting for your teacher to start your quiz.',
            })}
          </StudentScreenTitle>
          <p className="mt-3 text-sm text-slate-600">
            {t('quizStudent.startHold.body', {
              defaultValue: 'Keep this tab open.',
            })}
          </p>
        </StudentScreenShell>
      );
    if (staffGate.screen) return staffGate.screen;
    if (autoJoin) {
      const ssoError = flow.terminalError ?? error ?? flow.autoJoinError;
      if (ssoError) {
        // SSO students arrive from /my-assignments or the Classroom add-on —
        // always the async/self-paced flow, so this surface is LIGHT.
        return (
          <div className="min-h-screen bg-linear-to-b from-white to-slate-100 flex flex-col items-center justify-center gap-4 p-6">
            <AlertCircle className="w-10 h-10 text-red-500" />
            <p className="text-slate-600 text-sm text-center max-w-sm">
              {ssoError}
            </p>
            <ReloadButton />
          </div>
        );
      }
      return <FullPageLoader message={t('quizStudent.join.joining')} light />;
    }
    // SSO gate is still deciding whether this is a ClassLink session.
    if (ssoGate === 'pending') {
      return <FullPageLoader message={t('quizStudent.common.loading')} />;
    }
    if (ssoGate === 'blocked') {
      return (
        <AnonymousJoinBlockedScreen
          nextTarget={`${window.location.pathname}?code=${encodeURIComponent(urlCode)}`}
        />
      );
    }
    // ClassLink-rostered session: offer Google sign-in by default (keys the
    // response by the student's own stable auth.uid — no PIN/period fork),
    // with a PIN escape hatch for students who can't sign in.
    if (ssoGate === 'gate') {
      const nextTarget = `${window.location.pathname}?code=${encodeURIComponent(
        urlCode
      )}`;
      return (
        <StudentScreenShell>
          <StudentScreenLogo />
          <StudentScreenTitle>
            {t('quizStudent.join.signInTitle')}
          </StudentScreenTitle>
          <p className="mt-2 text-sm text-slate-600">
            {t('quizStudent.join.signInIntro')}
          </p>
          <button
            {...tourAttr('student.quiz.sign-in-google')}
            type="button"
            onClick={() =>
              window.location.assign(
                `/student/login?next=${encodeURIComponent(nextTarget)}`
              )
            }
            className={`mt-6 ${STUDENT_PRIMARY_BUTTON}`}
          >
            {t('quizStudent.join.signInGoogle')}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </button>
          <button
            {...tourAttr('student.quiz.use-pin')}
            type="button"
            onClick={() => dispatchFlow({ type: 'usePin' })}
            className={STUDENT_TEXT_BUTTON}
          >
            {t('quizStudent.join.usePin')}
          </button>
        </StudentScreenShell>
      );
    }
    return (
      <StudentPinJoinCard
        title={t('quizStudent.join.title')}
        intro={t('quizStudent.join.intro')}
        code={{
          value: code,
          onChange: (value) => setCode(value.toUpperCase()),
          placeholder: t('quizStudent.join.codePlaceholder'),
          maxLength: 8,
        }}
        codeTourId="student.quiz.join-code"
        pin={pin}
        onPinChange={setPin}
        pinTourId="student.quiz.join-pin"
        onSubmit={() => {
          // joinQuizSession re-throws after setting `error`; catch so it isn't unhandled.
          handleJoin(code, pin).catch((err: unknown) => {
            console.warn('[QuizStudentApp] Join failed:', err);
          });
        }}
        submitTourId="student.quiz.join"
        busy={loading}
        error={error}
      />
    );
  }

  const screen = deriveQuizStudentScreen({
    session,
    response: myResponse,
    hasError: !!error,
    periodLocked,
    questionsPending: contentPending || dealPending || studentVersions.pending,
    hadResponse,
    needsMicCheck:
      !isViewOnly &&
      micReadyFor !== session.id &&
      sessionNeedsMic(session, session.publicQuestions ?? []),
  });

  // Copy, paste and print blocking and fullscreen while the student is working (CHROME_EXTENSION.md F14).
  const protections = effectivePageProtections(session, myOverride);
  // A pause or a closed period keeps fullscreen so students don't have to re-enter it.
  const working =
    screen.kind === 'answering' ||
    screen.kind === 'reviewing' ||
    screen.kind === 'heldAtStop' ||
    screen.kind === 'paused' ||
    (screen.kind === 'periodLocked' && screen.started);
  const guards = (
    <PageProtectionGuards
      protections={{
        // ActiveQuiz and the game block the clipboard on their own answer areas.
        blockClipboard: false,
        blockPrint:
          protections.blockPrint && (working || screen.kind === 'game'),
        fullscreen: protections.fullscreen && working && !isViewOnly,
        schoolProfile:
          protections.schoolProfile &&
          working &&
          !isViewOnly &&
          myResponse?.allowAnyBrowser !== true,
      }}
      onSchoolProfileBlocked={(blocked) => {
        // Only a change is written, so a student in the right profile writes nothing.
        if (myResponse && blocked !== (myResponse.profileBlocked === true))
          void setProfileBlocked(blocked).catch(() => undefined);
      }}
    />
  );

  const content = (() => {
    switch (screen.kind) {
      case 'listenerError': {
        const light = isStudentRole || session.sessionMode === 'student';
        return (
          <div
            className={`min-h-screen flex flex-col items-center justify-center gap-4 p-6 ${
              light ? 'bg-linear-to-b from-white to-slate-100' : 'bg-slate-900'
            }`}
          >
            <AlertCircle
              className={`w-10 h-10 ${light ? 'text-red-500' : 'text-red-400'}`}
            />
            <p
              className={`text-sm text-center max-w-sm ${light ? 'text-slate-600' : 'text-slate-300'}`}
            >
              {error}
            </p>
            <ReloadButton dark={!light} />
          </div>
        );
      }

      // Per-period session whose period isn't open for this student: a locked
      // card before they start, the paused screen once they have (answers kept).
      case 'periodLocked':
        return screen.started ? (
          <QuizPausedPlaceholder session={session} pin={pin} periodClosed />
        ) : (
          <StudentPeriodLockedScreen
            title={session.quizTitle}
            lock={periodLockState(session, periodKeys, periodNow, authedUid)}
            pin={pin}
          />
        );

      case 'loadingQuestions':
        return (
          <div className="min-h-screen bg-brand-blue-dark flex flex-col items-center justify-center gap-4 p-6">
            {!(dealPending && drawRefusedKey === drawKey) && (
              <Loader2
                className="w-8 h-8 text-white/70 animate-spin"
                aria-label={t('quizStudent.common.loadingQuestions')}
              />
            )}
            {dealPending && drawRefusedKey === drawKey && (
              <p className="text-sm text-center text-white/80 max-w-sm">
                {t('quizStudent.common.drawRefused')}
              </p>
            )}
            {dealPending &&
              drawRefusedKey !== drawKey &&
              drawStalledKey === drawKey && (
                <>
                  <p className="text-sm text-center text-white/80 max-w-sm">
                    {t('quizStudent.common.lostConnection')}
                  </p>
                  <ReloadButton dark />
                </>
              )}
          </div>
        );

      // Self-paced Review game: its own clock, queue and screens (QUIZ_REVIEW_SPLIT.md PR 4).
      case 'game':
        return (
          <React.Suspense
            fallback={
              <FullPageLoader message={t('quizStudent.common.loading')} light />
            }
          >
            <QuizGamePlay
              session={session}
              myResponse={screen.response}
              servedQuestions={servedPublicQuestions}
              override={myOverride}
              pin={pin}
              onSetHandRaised={setHandRaised}
              reportTabSwitch={reportTabSwitch}
            />
          </React.Suspense>
        );

      // The teacher paused the session; submissions are blocked until Resume.
      case 'paused':
        return <QuizPausedPlaceholder session={session} pin={pin} />;

      case 'waiting':
        return (
          <WaitingRoom
            session={session}
            pin={pin}
            totalQuestions={servedTotalQuestions}
            locale={myOverride?.language}
          />
        );

      // Turned in, or at the attempt cap whatever the response status says.
      // Published results show at once, even while the session is still active,
      // so an async assignment no live teacher ends still reaches its score.
      case 'submitted': {
        const published = resolveResultsVisibility(session, screen.response);
        const left =
          attemptsLeftOn && autoJoin && !pin && screen.completed
            ? quizAttemptsLeft(session, screen.response, getServerNow())
            : null;
        const attemptsNote =
          left === null ? null : (
            <AttemptsLeftNote
              left={left}
              dark={!isBrandSubmitScreen(session, pin)}
              onTryAgain={embedded ? undefined : () => window.location.reload()}
            />
          );
        const marksCleanup = (
          <ReviewMarksCleanup
            sessionId={session.id}
            responseKey={screen.response._responseKey}
          />
        );
        if (published.visibility !== 'none' && screen.completed) {
          return (
            <>
              {marksCleanup}
              <PublishedScoreReview
                session={session}
                myResponse={screen.response}
                visibility={published.visibility}
                revealedAnswers={published.revealedAnswers}
                revealedRubricExamples={published.revealedRubricExamples}
                revealedRubrics={published.revealedRubrics}
                revealedExplanations={published.revealedExplanations}
                publishedAt={published.publishedAt}
                protection={published.protection}
                pin={pin}
                embedded={embedded}
                watermarkNameOverride={watermarkNameOverride}
                override={myOverride}
                drawIds={drawIds}
                attemptsNote={attemptsNote}
              />
            </>
          );
        }
        return (
          <>
            {marksCleanup}
            <QuizSubmittedWaitScreen
              attemptsNote={attemptsNote}
              session={session}
              myResponse={screen.response}
              pin={pin}
              answeredCount={myAnsweredCount}
              totalQuestions={servedTotalQuestions}
              pointerTabWarningThreshold={myOverride?.tabWarningThreshold}
            />
          </>
        );
      }

      case 'removed':
        return (
          <div
            role="status"
            className="min-h-screen flex flex-col items-center justify-center gap-3 bg-slate-100 px-6 text-center"
          >
            <CircleSlash
              className="w-10 h-10 text-slate-400"
              aria-hidden="true"
            />
            <h1 className="text-xl font-bold text-slate-800">
              {t('quizStudent.removed.title')}
            </h1>
            <p className="max-w-md text-sm text-slate-600">
              {t('quizStudent.removed.body')}
            </p>
          </div>
        );

      case 'loadingResponse': {
        // Self-paced / async loads onto the LIGHT quiz that follows; live stays dark.
        const lightLoad = session.sessionMode === 'student';
        return (
          <div
            className={`min-h-screen flex flex-col items-center justify-center p-6 text-center ${
              lightLoad
                ? 'bg-linear-to-b from-white to-slate-100'
                : 'bg-slate-900'
            }`}
          >
            <div
              className={`w-12 h-12 border-2 rounded-full animate-spin mb-4 ${
                lightLoad
                  ? 'border-brand-blue-primary/30 border-t-brand-blue-primary'
                  : 'border-violet-500/30 border-t-violet-400'
              }`}
            />
            <p
              className={`text-sm ${lightLoad ? 'text-slate-500' : 'text-slate-400'}`}
            >
              {t('quizStudent.common.loadingQuiz')}
            </p>
          </div>
        );
      }

      // A student held at a Stop waits here until the teacher opens the next part.
      case 'heldAtStop':
        return (
          <QuizStopScreen
            nextPart={screen.nextPart}
            ready={screen.ready}
            onStart={resumePart}
            pin={pin}
          />
        );

      // Leaderboard / answer review between questions.
      case 'reviewing':
        return (
          <ReviewPhase
            session={session}
            currentQuestion={screen.question}
            myResponse={screen.response}
            totalQuestions={servedTotalQuestions}
            servedLocale={myOverride?.language}
          />
        );

      case 'micCheck': {
        const publicQuestions = session.publicQuestions ?? [];
        return (
          <RecordingNoticeDrawingContext.Provider
            value={noticeDrawingForSession(session, publicQuestions)}
          >
            {recordingNotice.loaded ? (
              <MicrophoneGate
                light={session.sessionMode === 'student'}
                noticeRequired={noticeRequired}
                noticeAckedAt={noticeAckedAt}
                onAcknowledgeNotice={handleAcknowledgeNotice}
                onReady={handleMicReady}
              />
            ) : (
              <div
                className={`h-screen h-dvh ${
                  session.sessionMode === 'student'
                    ? 'bg-linear-to-b from-white to-slate-100'
                    : 'bg-slate-900'
                }`}
              />
            )}
          </RecordingNoticeDrawingContext.Provider>
        );
      }

      case 'answering':
        return (
          <RecordingNoticeDrawingContext.Provider
            value={noticeDrawingForSession(
              session,
              session.publicQuestions ?? []
            )}
          >
            <ActiveQuiz
              session={session}
              currentQuestion={screen.question}
              alreadyAnswered={screen.alreadyAnswered}
              myResponse={screen.response}
              onAnswer={handleAnswer}
              onCommitRecording={handleCommitRecording}
              onCommitWhiteboard={handleCommitWhiteboard}
              onRetryRecordingUpload={handleRetryRecordingUpload}
              canRetryRecordingUpload={canRetryRecordingUpload}
              recordingUploadState={recordingUploadState}
              onMarkUnresponded={handleMarkUnresponded}
              noticeAckedAt={noticeAckedAt}
              onAcknowledgeNotice={handleAcknowledgeNotice}
              noticeRequired={noticeRequired}
              onComplete={handleComplete}
              reportTabSwitch={reportTabSwitch}
              saveTabExits={saveTabExits}
              saveInputSignals={isViewOnly ? undefined : saveInputSignals}
              onDictated={isViewOnly ? undefined : markDictated}
              onReportLivePosition={isViewOnly ? undefined : reportLivePosition}
              onSetHandRaised={setHandRaised}
              onStartAttemptClock={isViewOnly ? undefined : startAttemptClock}
              onSubmitPart={isViewOnly ? undefined : submitPart}
              handRaised={!!screen.response.handRaisedAt}
              warningCount={warningCount}
              onRecordStimulusPlay={recordStimulusPlay}
              onReportStimulusError={reportStimulusError}
              pointerTabWarningThreshold={myOverride?.tabWarningThreshold}
              override={myOverride}
              drawIds={drawIds}
              fullscreenRequired={protections.fullscreen && !isViewOnly}
              effectiveCloseAt={
                // On a per-student run the student's own pass, moved or let in from the monitor, is their close.
                (session.studentTimes === true && authedUid
                  ? session.studentAccess?.[authedUid]
                  : undefined) ?? myEffectiveWindow.closeAt
              }
              readAloudRequested={
                isStudentRole &&
                (myOverride?.readAloud === true ||
                  session.readAloudAll === true)
              }
              paidDictationAssignmentId={
                paidDictationAllowed && myPointer && session.assignmentId
                  ? session.assignmentId
                  : undefined
              }
            />
          </RecordingNoticeDrawingContext.Provider>
        );

      case 'results':
        return (
          <ResultsScreen
            session={session}
            myResponse={myResponse}
            answeredCount={myAnsweredCount}
            totalQuestions={servedTotalQuestions}
            pin={pin}
            myStudentUid={myResponse?.studentUid}
            embedded={embedded}
            watermarkNameOverride={watermarkNameOverride}
            override={myOverride}
            drawIds={drawIds}
          />
        );
    }
  })();

  return (
    <>
      {guards}
      {content}
    </>
  );
};

// ─── Waiting room ─────────────────────────────────────────────────────────────

const WaitingRoom: React.FC<{
  session: QuizSession;
  /** Empty string for SSO `studentRole` joiners — PIN line is hidden. */
  pin: string;
  /** Served-subset denominator (M17 C3, §3a-F); defaults to the session total. */
  totalQuestions?: number;
  /** This student's assigned locale, when the session serves one. */
  locale?: string;
}> = ({ session, pin, totalQuestions, locale }) => {
  const { t } = useTranslation();
  return (
    <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center p-6 text-center">
      <div className="w-16 h-16 bg-violet-600/20 border border-violet-500/30 rounded-2xl flex items-center justify-center mb-6 animate-pulse">
        <ClipboardList className="w-8 h-8 text-violet-400" />
      </div>
      <h1 className="text-2xl font-black text-white mb-2">
        {localizedQuizTitle(session, locale)}
      </h1>
      <p className="text-slate-400 text-sm mb-2">
        {t('quizStudent.waiting.title')}
      </p>
      <p className="text-slate-500 text-xs mb-8">
        {t('quizStudent.waiting.questionCount', {
          count: totalQuestions ?? session.totalQuestions,
        })}
      </p>
      {pin && (
        <div className="p-4 bg-slate-800 rounded-xl">
          <p className="text-slate-300 text-sm">
            {t('quizStudent.common.joinedAs')}{' '}
            <span className="font-semibold text-white font-mono">{pin}</span>
          </p>
        </div>
      )}
    </div>
  );
};

// ─── Success pill (post-submit / complete acknowledgement) ───────────────────
//
// The "Quiz complete!" / "Waiting for teacher…" confirmation card. Shared by
// the self-paced (LIGHT) and teacher-paced (DARK) flows, so the palette is
// chosen by the `light` flag the caller passes.
const SuccessPill: React.FC<{ light: boolean; children: React.ReactNode }> = ({
  light,
  children,
}) => (
  <div
    className={`p-4 border rounded-2xl flex items-center justify-center gap-3 ${
      light
        ? 'bg-emerald-50 border-emerald-200'
        : 'bg-emerald-500/15 border-emerald-500/30'
    }`}
  >
    <CheckCircle2
      className={`w-5 h-5 shrink-0 ${light ? 'text-emerald-600' : 'text-emerald-400'}`}
    />
    <p
      className={`text-sm font-bold ${light ? 'text-emerald-700' : 'text-emerald-300'}`}
    >
      {children}
    </p>
  </div>
);

// ─── Active quiz ──────────────────────────────────────────────────────────────

export const ActiveQuiz: React.FC<{
  session: QuizSession;
  currentQuestion: QuizPublicQuestion | undefined;
  alreadyAnswered: boolean;
  myResponse: ReturnType<typeof useQuizSessionStudent>['myResponse'];
  onAnswer: (
    qId: string,
    answer: string,
    speedBonus?: number,
    opts?: {
      isDraft?: boolean;
      timedOutUnderMinimum?: boolean;
      timedOut?: boolean;
      locale?: string;
      liveRevisit?: boolean;
    }
  ) => Promise<void>;
  /** Appends one committed take; rejects so the recorder can show the failure. */
  onCommitRecording: (
    questionId: string,
    take: AudioTake,
    locale?: string
  ) => Promise<void>;
  /** Commits one whiteboard take (picture, log, optional audio); rejects on upload failure. */
  onCommitWhiteboard?: (
    questionId: string,
    take: WhiteboardTake,
    locale?: string
  ) => Promise<void>;
  /** Re-sends a failed take's own artifact; rejects if it fails again. */
  onRetryRecordingUpload: (
    questionId: string,
    artifact: ResponseArtifact
  ) => Promise<void>;
  /** Whether this device still holds the bytes for a failed take. */
  canRetryRecordingUpload: (artifactId: string) => boolean;
  /** This page's view of a take's upload; a pending take this page never sent can't finish. */
  recordingUploadState?: (
    artifactId: string
  ) => 'uploading' | ArtifactUploadState | undefined;
  onMarkUnresponded: (
    questionId: string,
    reason: UnrespondedReason
  ) => Promise<void>;
  /** Tennessen acknowledgment for this assignment; null until acknowledged. */
  noticeAckedAt: number | null;
  onAcknowledgeNotice: () => void;
  noticeRequired?: boolean;
  onComplete: (opts?: { timeUp?: boolean }) => Promise<void>;
  reportTabSwitch: () => Promise<number>;
  saveTabExits?: (exits: TabExit[]) => Promise<void>;
  saveInputSignals?: (
    attempt: number,
    counts: Record<string, InputSignalCounts>
  ) => Promise<void>;
  onSetHandRaised: (raised: boolean) => Promise<void>;
  /** Stamps a missing attempt start once a time limit applies. */
  onStartAttemptClock?: () => Promise<void>;
  /** Locks parts 1..`part` at a Stop; absent in previews, which never lock. */
  onSubmitPart?: (part: number, held: boolean) => Promise<void>;
  handRaised: boolean;
  warningCount: number;
  onRecordStimulusPlay: (playKey: string) => Promise<void>;
  onReportStimulusError: (stimulusId: string) => Promise<void>;
  /** Per-student pointer override (M17 B4); wired by C3. Absent = session value applies. */
  pointerTabWarningThreshold?: number | 'off';
  /** This student's pointer override (M17 C3) — question subset, hidden options, extended time. */
  override?: StudentOverride;
  /** This attempt's bank draw (serving order); wins over `override.questionIds` when set. */
  drawIds?: string[];
  /** Effective close (M17 F2): pointer top-level `closeAt` when present, else the session's. */
  effectiveCloseAt?: number;
  /** A question's answer took dictated text. */
  onDictated?: (questionId: string) => void;
  /** SSO student flagged for read-aloud (override or `readAloudAll`); the light shell decides the rest. */
  readAloudRequested?: boolean;
  /** Signed-in student's pointer id (D15): lets the paid Speech to text extras run. */
  paidDictationAssignmentId?: string;
  /** The page requires fullscreen, so leaving fullscreen counts as a tab exit. */
  fullscreenRequired?: boolean;
  /** Teacher's Live view: follow this question and mirror saved answers; null until one is known. */
  watchQuestionId?: string | null;
  /** Teacher's Live view: the student has the red tab warning up. */
  watchTabWarning?: boolean;
  /** Reports the question on screen while the teacher has Live view open. */
  onReportLivePosition?: (state: QuizLiveState) => Promise<void>;
}> = ({
  session,
  currentQuestion: sessionQuestion,
  alreadyAnswered: sessionAnswered,
  myResponse,
  onAnswer,
  onCommitRecording,
  onCommitWhiteboard,
  onRetryRecordingUpload,
  canRetryRecordingUpload,
  recordingUploadState,
  onMarkUnresponded,
  noticeAckedAt,
  onAcknowledgeNotice,
  noticeRequired = true,
  onComplete,
  reportTabSwitch,
  saveTabExits,
  saveInputSignals,
  onDictated,
  onSetHandRaised,
  onStartAttemptClock,
  onSubmitPart,
  handRaised,
  warningCount,
  onRecordStimulusPlay,
  onReportStimulusError,
  pointerTabWarningThreshold,
  override,
  drawIds,
  effectiveCloseAt,
  readAloudRequested,
  paidDictationAssignmentId,
  fullscreenRequired = false,
  watchQuestionId,
  watchTabWarning,
  onReportLivePosition,
}) => {
  const watching = watchQuestionId !== undefined;
  const { showAlert, showConfirm } = useDialog();
  // When Submit first found a recording still saving; it offers Submit anyway after a while.
  const savingSinceRef = useRef<number | null>(null);
  const { t } = useTranslation();
  const tRef = useRef(t);
  useLayoutEffect(() => {
    tRef.current = t;
  }, [t]);
  // Review before submit: this tab's sessionStorage only, so teachers never see marks.
  const reviewStoreKey = reviewStateKey(
    session.id,
    myResponse?._responseKey,
    myResponse?.completedAttempts ?? 0
  );
  const [reviewOpen, setReviewOpen] = useState(
    () => loadReviewState(reviewStoreKey).open
  );
  const [returnToReview, setReturnToReview] = useState(
    () => loadReviewState(reviewStoreKey).returnTo
  );
  const [markedIds, setMarkedIds] = useState<ReadonlySet<string>>(
    () => new Set(loadReviewState(reviewStoreKey).marked)
  );
  // A new attempt, or a response that loads after mount, reads its own saved state.
  useResetOnChange(reviewStoreKey, (key) => {
    const saved = loadReviewState(key);
    setMarkedIds(new Set(saved.marked));
    setReviewOpen(saved.open);
    setReturnToReview(saved.returnTo);
  });
  // Submitting bumps the attempt in the same write, so the finished attempt's key is cleared on the move.
  const prevReviewKeyRef = useRef(reviewStoreKey);
  useEffect(() => {
    const prev = prevReviewKeyRef.current;
    prevReviewKeyRef.current = reviewStoreKey;
    if (prev && reviewStoreKey && prev !== reviewStoreKey)
      clearReviewState(prev);
  }, [reviewStoreKey]);
  const reviewAttemptSubmitted = isAttemptSubmitted(myResponse);
  useEffect(() => {
    if (!reviewStoreKey) return;
    if (reviewAttemptSubmitted) {
      clearReviewState(reviewStoreKey);
      return;
    }
    saveReviewState(reviewStoreKey, {
      marked: [...markedIds],
      open: reviewOpen,
      returnTo: returnToReview,
    });
  }, [
    reviewStoreKey,
    reviewAttemptSubmitted,
    markedIds,
    reviewOpen,
    returnToReview,
  ]);
  const [handBusy, setHandBusy] = useState(false);
  const handleToggleHand = async () => {
    if (handBusy) return;
    setHandBusy(true);
    try {
      await onSetHandRaised(!handRaised);
    } catch (err) {
      console.error('[ActiveQuiz] hand toggle failed:', err);
    } finally {
      setHandBusy(false);
    }
  };
  // Show the "Your teacher unlocked your attempt" modal whenever the
  // student's response carries `unlocked: true` and they haven't yet
  // dismissed the prompt in this ActiveQuiz instance. The student keeps
  // their place and prior answers — dismissing simply reveals the
  // already-mounted quiz UI underneath.
  const [showResumeModal, setShowResumeModal] = useState(
    () => !!myResponse?.unlocked
  );
  // Track the previous unlocked value in state (not a ref) so we can
  // adjust state during render — the CLAUDE.md-blessed alternative to
  // an effect that watches a prop and calls a setter. Detects the
  // false→true edge so the prompt re-opens when the teacher unlocks
  // while the student is still on the active quiz screen.
  const isUnlockedNow = !!myResponse?.unlocked;
  const reopened = isUnlockedNow && myResponse?.unlockKind === 'reopen';
  const unlockedOneExit = isUnlockedNow && !reopened;
  const [prevUnlocked, setPrevUnlocked] = useState(isUnlockedNow);
  if (prevUnlocked !== isUnlockedNow) {
    setPrevUnlocked(isUnlockedNow);
    if (isUnlockedNow && !prevUnlocked) {
      setShowResumeModal(true);
    }
  }

  const submitForTab = useCallback(
    async (_reason: TabAutoSubmitReason) => {
      // Flush a pending written-response autosave first (`StudentQuestionView` listens), so the last edits land.
      document.dispatchEvent(new CustomEvent('spartboard:quiz:flush-written'));
      await commitActiveTake();
      await onComplete();
    },
    [onComplete]
  );
  const tabSubmitNotice = useTabSubmitNotice();

  // M17 C2 (§3a-D) — mid-attempt window close: when `closeAt` passes while
  // the student has an attempt open, auto-submit what's answered with a
  // brief NON-BLOCKING notice (never a silent rules rejection — the write
  // still lands inside the rules' post-closeAt grace window). Polls on an
  // interval rather than a countdown (Design Contract §4 forbids
  // countdowns) — this only needs to notice the boundary was crossed, not
  // display it.
  const [closeAutoSubmitted, setCloseAutoSubmitted] = useState(false);
  const [closeAutoSubmitFailed, setCloseAutoSubmitFailed] = useState(false);
  const [closeAutoSubmitInFlight, setCloseAutoSubmitInFlight] = useState(false);
  const closeAutoSubmitTriggeredRef = useRef(false);

  // `onComplete` must be awaited and its rejection handled — a rules
  // rejection (e.g. the tab was suspended past the post-closeAt grace
  // window) or a network failure must never render the success banner,
  // or the student sees a false "submitted" state while their response
  // stays in-progress with no way to retry. On failure we reset the
  // trigger ref so both the next poll tick and the banner's retry button
  // can attempt the write again.
  const attemptCloseAutoSubmit = useCallback(async () => {
    closeAutoSubmitTriggeredRef.current = true;
    setCloseAutoSubmitInFlight(true);
    document.dispatchEvent(new CustomEvent('spartboard:quiz:flush-written'));
    try {
      await commitActiveTake();
      await onComplete();
      setCloseAutoSubmitted(true);
      setCloseAutoSubmitFailed(false);
    } catch (err) {
      console.error(
        '[QuizStudentApp] mid-attempt close auto-submit failed:',
        err
      );
      closeAutoSubmitTriggeredRef.current = false;
      setCloseAutoSubmitFailed(true);
    } finally {
      setCloseAutoSubmitInFlight(false);
    }
  }, [onComplete]);

  // M17 F2 — a per-student window shift lands on the pointer doc's top-level
  // `closeAt`, so an extended student must not be auto-submitted at the
  // session's close. The session bound still applies server-side (§3a-E).
  const closeAtForAttempt = effectiveCloseAt ?? session.closeAt;
  useEffect(() => {
    if (typeof closeAtForAttempt !== 'number') return;
    if (myResponse?.status === 'completed') return;
    // A teacher reopen extends the attempt past the close time.
    if (reopened) return;
    if (closeAutoSubmitTriggeredRef.current) return;
    const check = () => {
      if (closeAutoSubmitTriggeredRef.current) return;
      if (getServerNow() < closeAtForAttempt) return;
      void attemptCloseAutoSubmit();
    };
    check();
    const id = window.setInterval(check, 5000);
    return () => window.clearInterval(id);
  }, [closeAtForAttempt, myResponse?.status, reopened, attemptCloseAutoSubmit]);

  // Overall time limit: counts from the server-stamped attempt start, scaled by extended time.
  const myPauses = classPauses(session, myResponse?.classId, {
    uid: myResponse?.studentUid,
    now: getServerNow(),
  });
  const attemptDeadline =
    session.sessionMode === 'student' && !myPauses.paused
      ? resolveAttemptDeadline(
          timestampMillis(myResponse?.attemptStartedAt),
          session.timeLimitMinutes,
          override?.timeMultiplier,
          myPauses.pauseSpans,
          myResponse?.supportRun
        )
      : null;
  // Any open timed attempt without a clock (a limit added mid-assignment, or a row a paper scan created) starts it.
  const attemptNeedsClock = needsAttemptClock(session, myResponse);
  const attemptClockRequestedRef = useRef(false);
  useEffect(() => {
    if (!attemptNeedsClock || !onStartAttemptClock) return;
    if (attemptClockRequestedRef.current) return;
    attemptClockRequestedRef.current = true;
    onStartAttemptClock().catch((err: unknown) => {
      console.error('[QuizStudentApp] attempt clock stamp failed:', err);
    });
  }, [attemptNeedsClock, onStartAttemptClock]);
  const [timeUpSubmitted, setTimeUpSubmitted] = useState(false);
  const [timeUpFailed, setTimeUpFailed] = useState(false);
  const timeUpTriggeredRef = useRef(false);
  const timeUpInFlightRef = useRef(false);
  const [timeUpInFlight, setTimeUpInFlight] = useState(false);
  const attemptTimeUpSubmit = useCallback(async () => {
    // The tab the attempt moved to submits it; this stale copy must not.
    if (timeUpInFlightRef.current || isHandedOff()) return;
    timeUpInFlightRef.current = true;
    setTimeUpInFlight(true);
    timeUpTriggeredRef.current = true;
    document.dispatchEvent(new CustomEvent('spartboard:quiz:flush-written'));
    try {
      await commitActiveTake();
      await onComplete({ timeUp: true });
      setTimeUpSubmitted(true);
      setTimeUpFailed(false);
    } catch (err) {
      console.error('[QuizStudentApp] time-limit auto-submit failed:', err);
      timeUpTriggeredRef.current = false;
      setTimeUpFailed(true);
    } finally {
      timeUpInFlightRef.current = false;
      setTimeUpInFlight(false);
    }
  }, [onComplete]);
  useEffect(() => {
    if (attemptDeadline == null) return;
    if (myResponse?.status === 'completed') return;
    const check = () => {
      if (timeUpTriggeredRef.current) return;
      if (getServerNow() < attemptDeadline) return;
      void attemptTimeUpSubmit();
    };
    check();
    const id = window.setInterval(check, 1000);
    return () => window.clearInterval(id);
  }, [attemptDeadline, myResponse?.status, attemptTimeUpSubmit]);
  const timeUpFailureActive =
    timeUpFailed && !timeUpSubmitted && myResponse?.status !== 'completed';

  // The Visibility Tracker — only active when tabWarningsEnabled
  const tabWarningsEnabled = session.tabWarningsEnabled !== false;

  // Test integrity: when the teacher enabled "Block Copy & Paste", suppress
  // copy/cut/paste — and drag-and-drop, the other channel for importing text
  // composed elsewhere — across the question + answer area. Default off
  // (clipboard allowed). The drop guard is safe alongside the Matching/
  // Ordering inputs because those use dnd-kit's pointer sensors, not native
  // HTML5 drag events.
  const blockCopyPaste = effectivePageProtections(
    session,
    override
  ).blockClipboard;
  const quoteEditorRef = useRef<WrittenResponseEditorHandle | null>(null);
  // Speech to text (D15): any student whose override carries it, signed in or not.
  const speechToText = override?.speechToText === true && !watching;
  const modificationLevel = servedLevelOf(myResponse, override);
  const dictationLangs = useMemo(
    () => dictationLanguages(override?.language),
    [override?.language]
  );
  const handleBlockedClipboard = (e: React.ClipboardEvent<HTMLDivElement>) =>
    e.preventDefault();
  const handleBlockedDrop = (e: React.DragEvent<HTMLDivElement>) =>
    e.preventDefault();
  const clipboardGuards = blockCopyPaste
    ? {
        onCopy: handleBlockedClipboard,
        onCut: handleBlockedClipboard,
        onPaste: handleBlockedClipboard,
        onDrop: handleBlockedDrop,
      }
    : undefined;

  // For student-paced mode, the student maintains their own local index
  const [localIndex, setLocalIndex] = useState(0);
  const [resumedKey, setResumedKey] = useState<string | null>(null);

  const isStudentPaced = session.sessionMode === 'student';
  const reviewOn = reviewStepActive(session);
  const currentIndex = isStudentPaced
    ? localIndex
    : session.currentQuestionIndex;

  // Warning counts and auto-submit rules shared with every student app.
  const tabPolicy = useTabStrikePolicy({
    rules: resolveTabStrikeRules({
      settings: session,
      override: {
        tabWarningThreshold: pointerTabWarningThreshold,
        tabAwayLimit: override?.tabAwayLimit,
      },
    }),
    warn: true,
    serverCount: warningCount,
    countStrike: () => reportTabSwitch(),
    // Teacher-unlocked attempts skip the warning; a teacher reopen has no such rule.
    oneExitLeft: unlockedOneExit,
    submit: submitForTab,
    onSubmitted: tabSubmitNotice,
    enabled:
      tabWarningsEnabled &&
      session.status === 'active' &&
      !isAttemptSubmitted(myResponse),
    sessionActive: session.status === 'active',
    ready: myResponse != null,
    serverExits: myResponse?.tabExits,
    attempt: myResponse?.completedAttempts ?? 0,
    getPosition: () => ({ questionIndex: currentIndex }),
    saveExits: saveTabExits,
    fullscreenRequired,
  });

  // Per-student answer shuffle. The session-level `publicQuestions` was
  // shuffled once teacher-side; we re-shuffle on the client deterministically
  // by student id so neighbours see different orders but a single student's
  // order stays stable across reload/back-nav.
  //
  // The seed includes `completedAttempts` so retakes get a fresh order: the
  // counter increments on every transition `in-progress → completed`, so a
  // student who finishes attempt 1 (counter 0 → 1) and re-joins for attempt
  // 2 picks up a new seed and walks through a different shuffle. Mid-attempt
  // refreshes / back-nav keep the same seed (the counter only moves on
  // submit) so the order stays stable while the attempt is in flight.
  //
  // The parent (QuizStudentAppContent) guards `ActiveQuiz` on myResponse
  // being non-null, so `completedAttempts` here always reflects the real
  // value — important for retakes, since otherwise the seed would default
  // to `attempt-0` before the snapshot arrived and visibly reorder once the
  // correct value appeared.
  const baseShuffleSeed =
    myResponse?.studentUid ?? auth.currentUser?.uid ?? 'anonymous-student';
  const attemptIndex = myResponse?.completedAttempts ?? 0;
  const studentShuffleSeed = `${baseShuffleSeed}:attempt-${attemptIndex}`;
  // Shuffle settings are read once per attempt, so a teacher's mid-attempt edit can't reorder a student's screen.
  const liveQuestionShuffle = session.shuffleQuestions === true;
  const liveAnswerShuffle = session.shuffleAnswerOptions !== false;
  const [attemptShuffle, setAttemptShuffle] = useState(() => ({
    attemptIndex,
    questions: liveQuestionShuffle,
    answers: liveAnswerShuffle,
  }));
  if (attemptShuffle.attemptIndex !== attemptIndex) {
    setAttemptShuffle({
      attemptIndex,
      questions: liveQuestionShuffle,
      answers: liveAnswerShuffle,
    });
  }

  // M17 C3 — served subset of the session's questions for this student.
  // Only meaningful in self-paced mode (individually-targeted assignments
  // are always self-paced; a teacher-paced `currentQuestionIndex` is shared
  // across the whole class and can't diverge per student).
  const servedPublicQuestions = useMemo(
    () =>
      drawIds
        ? orderServedQuestions(session.publicQuestions, drawIds)
        : serveQuestionSubset(session.publicQuestions, override?.questionIds),
    [session.publicQuestions, override?.questionIds, drawIds]
  );
  // Every student-facing denominator in this component derives from this,
  // never from `session.totalQuestions` (M17 spec §3a-F).
  const effectiveTotalQuestions =
    isStudentPaced && (drawIds || override?.questionIds)
      ? servedPublicQuestions.length
      : session.totalQuestions;

  // Question-order shuffle. Only meaningful in self-paced mode — in
  // teacher-paced/auto sessions every student must be on the SAME question
  // when the teacher advances `currentQuestionIndex`, so reordering per
  // student would put the projected screen out of sync with student devices.
  // Legacy/in-flight sessions without the field default to off.
  const questionOrderShuffleEnabled =
    isStudentPaced && attemptShuffle.questions;
  const orderedPublicQuestions = useMemo(() => {
    if (!questionOrderShuffleEnabled) return servedPublicQuestions;
    // A section's questions stay together, so each is shuffled on its own.
    if (session.sections?.length) {
      return shuffleWithinSections(
        servedPublicQuestions,
        session.sections,
        (items, key) =>
          shufflePublicQuestions(items, `${studentShuffleSeed}:${key}`)
      );
    }
    return shufflePublicQuestions(servedPublicQuestions, studentShuffleSeed);
  }, [
    questionOrderShuffleEnabled,
    servedPublicQuestions,
    studentShuffleSeed,
    session.sections,
  ]);

  // Stop checkpoints (QUIZ_IMPORT_VERSIONS.md V20): submitted parts are locked.
  const hasStops = isStudentPaced && sessionHasStops(session);
  const partOf = (q: { id: string } | undefined): number =>
    hasStops && q ? partOfQuestion(session.sections, q.id) : 1;
  const partsDone = hasStops && myResponse ? partsDoneOf(myResponse) : 0;
  const nextCrossesStop =
    hasStops &&
    localIndex < orderedPublicQuestions.length - 1 &&
    partOf(orderedPublicQuestions[localIndex + 1]) >
      partOf(orderedPublicQuestions[localIndex]);
  const crossesStopRef = useRef(nextCrossesStop);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  crossesStopRef.current = nextCrossesStop;
  // A reload or a pause remounts this screen; pick up where this tab left off.
  if (
    isStudentPaced &&
    !watching &&
    !reviewAttemptSubmitted &&
    reviewStoreKey &&
    resumedKey !== reviewStoreKey &&
    orderedPublicQuestions.length > 0
  ) {
    setResumedKey(reviewStoreKey);
    const at = resumeQuestionIndex(
      orderedPublicQuestions.map((q) => q.id),
      loadResumeQuestion(reviewStoreKey),
      myResponse?.answers ?? []
    );
    if (at !== localIndex) setLocalIndex(at);
  }
  // A rejoin or a just-submitted part lands on the first open question.
  const watchIndex = watchQuestionId
    ? orderedPublicQuestions.findIndex((q) => q.id === watchQuestionId)
    : -1;
  if (watchIndex >= 0 && watchIndex !== localIndex) setLocalIndex(watchIndex);
  if (
    !watching &&
    partsDone > 0 &&
    !isAttemptSubmitted(myResponse) &&
    partOf(orderedPublicQuestions[localIndex]) <= partsDone
  ) {
    const firstOpen = orderedPublicQuestions.findIndex(
      (q) => partOf(q) > partsDone
    );
    if (firstOpen > localIndex) setLocalIndex(firstOpen);
  }
  const resumeId =
    isStudentPaced && !watching
      ? orderedPublicQuestions[localIndex]?.id
      : undefined;
  useEffect(() => {
    if (!reviewStoreKey || !resumeId || resumedKey !== reviewStoreKey) return;
    if (reviewAttemptSubmitted) return;
    saveResumeQuestion(reviewStoreKey, resumeId);
  }, [reviewStoreKey, resumeId, resumedKey, reviewAttemptSubmitted]);

  const baseQuestion = isStudentPaced
    ? orderedPublicQuestions[localIndex]
    : sessionQuestion;

  // Answer-option shuffle. Defaults to ON when the field is absent so legacy
  // sessions that pre-date this toggle keep their always-on behavior.
  const answerOptionShuffleEnabled = attemptShuffle.answers;
  const currentQuestion = useMemo(() => {
    if (!baseQuestion) return baseQuestion;
    // The modified rubric grades every pace; the wording only shows when student-paced.
    const served = applyModifiedRubric(
      isStudentPaced
        ? applyHiddenOptions(
            applyStudentVersion(
              applyModifiedWording(baseQuestion, modificationLevel),
              override?.studentVersions
            ),
            override?.hiddenOptionIdsByQuestion
          )
        : baseQuestion,
      modificationLevel
    );
    if (!answerOptionShuffleEnabled) return served;
    return shuffleQuestionForStudent(served, studentShuffleSeed);
  }, [
    baseQuestion,
    isStudentPaced,
    override?.hiddenOptionIdsByQuestion,
    modificationLevel,
    override?.studentVersions,
    answerOptionShuffleEnabled,
    studentShuffleSeed,
  ]);
  // True when the words changed; a stimuli-only modified version keeps the prompt.
  const modifiedServed =
    !!baseQuestion &&
    isStudentPaced &&
    applyStudentVersion(
      applyModifiedWording(baseQuestion, modificationLevel),
      override?.studentVersions
    ).text !== baseQuestion.text;
  // Live view (QUIZ_LIVE_VIEW.md D12): position is reported only while the teacher's stamp is ahead.
  const liveView = watching ? null : myResponse?.liveView;
  const liveViewUntil = liveView?.until ?? 0;
  useLiveViewReport({
    until: liveViewUntil,
    questionId: currentQuestion?.id,
    warning: tabPolicy.warningOpen,
    shuffle: attemptShuffle.questions,
    report: onReportLivePosition,
  });
  // Unusual-input counters; stamped on the session only with the input-signals flag.
  useInputSignals({
    enabled:
      session.inputSignals === true &&
      tabWarningsEnabled &&
      session.status === 'active' &&
      !isAttemptSubmitted(myResponse),
    ready: myResponse != null,
    attempt: myResponse?.completedAttempts ?? 0,
    questionId: currentQuestion?.id,
    serverSignals: myResponse?.inputSignals,
    save: saveInputSignals,
  });

  // Sections (QUIZ_EXAMVIEW_IMPORT.md E12, E13): the intro shows once per section.
  const [seenSections, setSeenSections] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [directionsOpen, setDirectionsOpen] = useState(false);
  const [supportsOpen, setSupportsOpen] = useState(false);
  const [supportsPct, setSupportsPct] = useState(SUPPORTS_PCT_DEFAULT);
  const [clearingAnswer, setClearingAnswer] = useState(false);
  // The student's accommodation language; the toggle resets to it on advance (§4.6).
  const assignedLocale = override?.language;
  const currentQidForLocale = currentQuestion?.id ?? null;
  // Stores only an explicit English pick, so a pointer that loads after first render still applies.
  const [localeChoice, setLocaleChoice] = useState<{
    qid: string | null;
    english: boolean;
  }>({ qid: currentQidForLocale, english: false });
  if (localeChoice.qid !== currentQidForLocale) {
    setLocaleChoice({ qid: currentQidForLocale, english: false });
  }
  const activeLocale = localeChoice.english ? undefined : assignedLocale;
  // Per-question English fallback: a question with no reviewed translation just renders English.
  const localizedStrings = currentQuestion
    ? serveLocalizedQuestion(currentQuestion, activeLocale)
    : null;
  const localeAvailable =
    !!assignedLocale &&
    !!currentQuestion &&
    serveLocalizedQuestion(currentQuestion, assignedLocale) !== null;
  // A FIB answered in a translated locale is graded against the teacher's
  // translated key, which this client never sees — no local verdict here.
  const suppressFibVerdict =
    currentQuestion?.type === 'FIB' && localizedStrings !== null;

  // A localized rendering keeps read-aloud only where the locale has a TTS voice (so/hmn do not).
  const readAloudLocale =
    localizedStrings && ttsLanguageForTranslationLocale(activeLocale)
      ? activeLocale
      : undefined;

  // Read-aloud (docs/plans/shipped/QUIZ_READ_ALOUD.md §6.2): self-paced light shell only.
  const readAloud = useQuizReadAloud({
    enabled:
      readAloudRequested === true &&
      isStudentPaced &&
      (localizedStrings === null || readAloudLocale !== undefined),
    sessionId: session.id,
    manifest: session.readAloud,
    locale: readAloudLocale,
    canonicalQuestions: session.publicQuestions,
    promptRewritten: modifiedServed,
    // Nothing to read behind the review screen.
    question:
      reviewOn && reviewOpen && !isAttemptSubmitted(myResponse)
        ? undefined
        : currentQuestion,
    nextQuestion: isStudentPaced
      ? orderedPublicQuestions[localIndex + 1]
      : undefined,
    stimulusTextById: session.readAloudTextByStimulusId,
    language: session.language,
  });
  const readAloudOn = readAloud.enabled;
  // Waits for the response doc so a cross-out never lands under a placeholder key.
  const crossOutUid =
    session.allowCrossOut === true ? myResponse?.studentUid : undefined;
  const crossOutOn = !!crossOutUid;
  // Student view keeps cross-outs in memory, since it writes nothing anywhere.
  const crossedOut = useCrossedOutChoices(
    crossOutUid && session.id !== STUDENT_VIEW_SESSION_ID
      ? crossOutStorageKey(
          session.id,
          crossOutUid,
          `${myResponse?.completedAttempts ?? 0}-${myResponse?.joinedAt ?? 0}`
        )
      : null
  );
  const passageTools = useQuizPassageTools(session, myResponse);
  // Speaker + text pane only for image/pdf stimuli with reviewed text (plan §6.2).
  const stimulusReadAloudFor = (
    s: QuizStimulus
  ): StimulusReadAloud | undefined => {
    if (!readAloudOn || (s.type !== 'image' && s.type !== 'pdf'))
      return undefined;
    const text = readAloud.stimulusText(s.id);
    if (!text) return undefined;
    const part = { kind: 'stimulus', stimulusId: s.id } as const;
    return {
      text,
      status: readAloud.statusOf(part),
      highlighted: sameReadAloudPart(part, readAloud.highlightedPart),
      chunkIndex: readAloud.chunkIndex,
      onPlay: () => readAloud.play(part),
      onStop: readAloud.stop,
    };
  };

  // ─── Stimuli for the current question ───────────────────────────────────────
  // Resolved against the session's projected stimuli array. Renderers are
  // keyed by STIMULUS id (not question id) so a stimulus shared across
  // consecutive questions doesn't remount/restart when the student advances
  // within its set.
  const currentStimuli = useMemo(
    () =>
      resolveStimuli(
        currentQuestion?.stimulusIds,
        withStudentVersionStimuli(session.stimuli, override?.studentVersions)
      ),
    [currentQuestion?.stimulusIds, session.stimuli, override?.studentVersions]
  );
  const stimulusTabsOn = session.stimulusTabs === true;
  const { docShaped: docStimuli, inline: inlineStimuli } = useMemo(() => {
    if (!stimulusTabsOn) return splitStimuliForLayout(currentStimuli);
    const { panel, inline } = splitStimuliForTabs(currentStimuli);
    return { docShaped: panel, inline };
  }, [currentStimuli, stimulusTabsOn]);
  const recoveryQuestionId = currentQuestion?.id;
  const recoveryResponseKey = myResponse?._responseKey;
  const takeRecovery = useMemo(
    () =>
      recoveryQuestionId &&
      recoveryResponseKey &&
      session.mediaResponseEnabled === true
        ? {
            store: defaultTakeRecoveryStore(),
            key: takeRecoveryKey({
              sessionId: session.id,
              responseKey: recoveryResponseKey,
              questionId: recoveryQuestionId,
            }),
          }
        : undefined,
    [
      recoveryQuestionId,
      recoveryResponseKey,
      session.id,
      session.mediaResponseEnabled,
    ]
  );
  const handleStimulusPlayCompleted = useCallback(
    (stimulusId: string) => {
      void onRecordStimulusPlay(stimulusPlayKey(attemptIndex, stimulusId));
    },
    [onRecordStimulusPlay, attemptIndex]
  );
  const handleStimulusLoadError = useCallback(
    (stimulusId: string) => {
      void onReportStimulusError(stimulusId);
    },
    [onReportStimulusError]
  );
  const stimulusPlays = myResponse?.stimulusPlays;
  const playsUsedFor = useCallback(
    (stimulusId: string) =>
      stimulusPlays?.[stimulusPlayKey(attemptIndex, stimulusId)] ?? 0,
    [stimulusPlays, attemptIndex]
  );

  // Drafts don't count: a debounced autosave of a written-response in
  // progress must not flip `submitted` true and shouldn't trigger
  // `QuizCompleteCard`. Only explicit Submit writes `status: 'submitted'`.
  // A cleared answer in a choose-N section is saved empty, and doesn't count.
  const inChooseSection =
    !!currentQuestion &&
    !!sectionOfQuestion(session.sections, currentQuestion.id)?.chooseCount;
  const alreadyAnswered = isStudentPaced
    ? (myResponse?.answers ?? []).some(
        (a) =>
          a.questionId === currentQuestion?.id &&
          isAnswerSubmitted(a) &&
          (!inChooseSection || isSectionAnswered([a], a.questionId))
      )
    : sessionAnswered;

  // M17 C3 — per-student extended-time accommodation (self-paced only, same
  // reasoning as the subset/hidden-option overrides above).
  // Speed bonus divides by this same effective limit (M17 C3 F6) — dividing
  // by the raw limit would inflate an extended-time student's bonus past
  // 100% and leak the accommodation.
  const effectiveTimeLimit = isStudentPaced
    ? applyTimeMultiplier(
        currentQuestion?.timeLimit ?? 0,
        override?.timeMultiplier
      )
    : (currentQuestion?.timeLimit ?? 0);
  const initialTimeLimit = effectiveTimeLimit;
  // A self-paced countdown resumes where this tab left it, for this student only.
  const sessionIdForTimer = `${session.id}:${myResponse?._responseKey ?? ''}`;
  const timerCarryFor = (qid: string | undefined) =>
    isStudentPaced && !watching && qid && effectiveTimeLimit > 0
      ? readQuestionTimer(sessionIdForTimer, attemptIndex, qid)
      : undefined;
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Per-question live answer cache. Source of truth for editors and
  // inputs during a session — replaces the per-type live state slots
  // (writtenAnswer / fibAnswer / draftMcAnswer / structuredAnswerRef)
  // that used to be reset and re-hydrated from Firestore on every
  // question change. With the cache:
  //   - Navigation (next/back) reads from the cache. No Firestore round
  //     trip, no hydration race.
  //   - The Firestore snapshot only seeds the cache on demand — once
  //     per question, the first time it's visited with a saved value
  //     available. After that, the local value is authoritative.
  //   - The autosave path writes the cache value to Firestore in the
  //     background; student typing never depends on Firestore being
  //     current.
  //
  // Values are the canonical serialized form per type:
  //   - short / essay: sanitized HTML
  //   - MC: the chosen option string (absent if never clicked)
  //   - FIB: the typed string
  //   - Matching / Ordering: pipe-delimited serialization
  // Unsaved answers are kept in this tab and on the device, so a pause, closed class or reload can't drop them.
  const [draftKey] = useState(() =>
    !watching &&
    !studentPreviewBlocksWrite() &&
    !isViewAsTab &&
    myResponse?._responseKey
      ? quizDraftKey(
          session.id,
          myResponse._responseKey,
          myResponse.joinedAt ?? 0,
          attemptIndex
        )
      : null
  );
  const savedAnswers = myResponse?.answers;
  const [restoredDrafts] = useState(() =>
    restoreQuizDrafts(draftKey, (qid) =>
      savedAnswers?.find((a) => a.questionId === qid)
    )
  );
  const [answerCache, setAnswerCache] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(restoredDrafts).map(([qid, d]) => [qid, d.value])
    )
  );
  // Narrow ref mirror of ONLY the current question's cached value — not the
  // whole cache. The two imperative readers below (the timer auto-submit
  // effect and the visibility/unmount flush handler) are scoped to `[]`/
  // single-dep effects and can't read render state, but each only ever needs
  // the ACTIVE question's draft. Mirroring the entire cache (potentially 60
  // multi-paragraph essay answers on a long assignment) through the ref gave
  // those readers a handle on far more than they use; the previous
  // `answerCacheRef.current = answerCache` was a reference alias, so it never
  // duplicated the answer text, but a single-entry ref keeps the imperative
  // paths honest about what they touch and the ref's retained graph O(1).
  // The `qid` tag lets those readers confirm the mirror still matches the
  // question they're acting on. Synced in the render body once `cachedDraft`
  // is computed (see below).
  const currentAnswerRef = useRef<{
    qid: string | undefined;
    value: string | undefined;
  }>({ qid: undefined, value: undefined });
  // Questions the student has locally edited this session. Once a question
  // is touched, the in-memory cache is authoritative for it: the
  // seed-from-server block below stops mirroring later snapshots into it so
  // a resync can't clobber an in-progress local edit. Untouched questions
  // keep tracking the freshest saved value, which keeps the autosave's
  // saved-equal short-circuit holding and prevents a stale seed from being
  // written back over a newer server answer.
  const touchedQuestionsRef = useRef<Set<string>>(
    new Set(Object.keys(restoredDrafts))
  );
  // When the student last changed each answer here, for telling kept typing from newer saved text.
  const editedAtRef = useRef<Record<string, number>>(
    Object.fromEntries(
      Object.entries(restoredDrafts).map(([qid, d]) => [qid, d.editedAt])
    )
  );
  useLayoutEffect(() => {
    keepQuizDrafts(draftKey, answerCache, editedAtRef.current, (qid) =>
      savedAnswers?.find((a) => a.questionId === qid)
    );
  }, [draftKey, answerCache, savedAnswers]);
  // Questions whose cache entry was seeded from a Firestore saved value
  // (the seed-from-server block), NOT the student's own typing. The
  // `WrittenResponseEditor` seeds its `innerHTML` once on mount, so it must
  // remount when recovered text arrives after an empty mount — but it must
  // NOT remount when the student types the first character. Keying the
  // editor on general cache presence conflated the two and stole focus /
  // reset the caret on the first keystroke; keying on this set flips
  // `init`→`seeded` only for the recovery case.
  const seededQuestionsRef = useRef<Set<string>>(new Set());

  // Per-question draft autosave timer. Coalesces autosaves for every
  // answer type — dropping non-written answers on tab close was the
  // primary source of the originally reported quiz data loss.
  const draftAutosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // This question's countdown and submitted flag; `timedOutFor` fires the timeout submit exactly once.
  const [step, dispatchStep] = useReducer(
    questionStepReducer,
    null,
    (): QuestionStepState =>
      initialQuestionStep(
        currentQuestion?.id,
        alreadyAnswered,
        initialTimeLimit,
        timerCarryFor(currentQuestion?.id)
      )
  );
  const { submitted, timeLeft } = step;
  const autoSubmitTriggeredFor = step.timedOutFor;
  const savedTimedOut =
    !!currentQuestion &&
    (myResponse?.answers ?? []).some(
      (a) => a.questionId === currentQuestion.id && a.timedOut === true
    );
  // Read-only once its countdown has run out, on a revisit too.
  const timeLocked = questionTimeLocked(isStudentPaced, step, savedTimedOut);
  // A self-paced countdown keeps running on a revisit until it runs out or the quiz is submitted.
  const timerLive = isStudentPaced
    ? !timeLocked &&
      !watching &&
      !reviewOpen &&
      !isAttemptSubmitted(myResponse) &&
      !(submitted && !step.alreadyAnswered)
    : !submitted;
  const answerLocked = (submitted && !isStudentPaced) || timeLocked;
  const [stimulusDrawerOpen, setStimulusDrawerOpen] = useState(false);
  const [panelPct, setPanelPct] = useStimulusPanelWidth();

  // ─── Gamification state ─────────────────────────────────────────────────────
  const [answerFeedback, setAnswerFeedback] = useState<
    'correct' | 'incorrect' | null
  >(null);
  const [revealedAnswer, setRevealedAnswer] = useState<string | null>(null);
  const [speedBonusEarned, setSpeedBonusEarned] = useState<number | null>(null);
  const [streakCount, setStreakCount] = useState(0);
  // Speed, streak and sounds are Review game features; a Quiz assessment never uses them.
  const reviewGame = isReviewGame(session);
  const speedBonusOn = reviewGame && session.speedBonusEnabled === true;
  const streakBonusOn = reviewGame && session.streakBonusEnabled === true;
  const soundsOn = reviewGame && session.soundEffectsEnabled === true;

  // Self-paced save errors. `saveError` surfaces a retry banner above the
  // NEXT/SUBMIT button when `onAnswer`/`onComplete` rejects (offline,
  // permission-denied, etc.). `advancingRef` is a synchronous re-entry guard
  // so a tap-storm can't double-fire `handleSubmitAndAdvance` in the window
  // between calling `setSubmitting(true)` and React committing the render.
  const [saveError, setSaveError] = useState<string | null>(null);
  const advancingRef = useRef(false);

  // Look up any prior answer the student has already saved for the current
  // question. Used both to hydrate UI state on back-navigation in self-paced
  // mode and to seed `StructuredQuestionInput` for matching/ordering revisits.
  const savedEntryForCurrent = currentQuestion
    ? (myResponse?.answers ?? []).find(
        (a) => a.questionId === currentQuestion.id
      )
    : undefined;
  const savedAnswerForCurrent = savedEntryForCurrent?.answer ?? null;
  // Live view remounts seed-once inputs whenever the watched student's saved answer changes.
  const watchRev = watching ? `:${savedEntryForCurrent?.answeredAt ?? 0}` : '';
  // Synchronize `savedAnswerForCurrent` into a ref from the render body so
  // the draft-flush effect (deps: []) compares against the live value
  // instead of the mount-time closure capture. Without this, a student who
  // types and triggers a save before closing the tab would see the flush
  // compare draft against null (initial saved value) instead of the actually
  // persisted draft — almost always benign because most diffs are nonzero,
  // but a flush-after-no-edit would still spuriously re-write.
  const savedAnswerForCurrentRef = useRef<string | null>(null);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  savedAnswerForCurrentRef.current = savedAnswerForCurrent;

  // Reset `selectedAnswer` on question change. The per-type live values
  // (what's currently typed/selected) now live in `answerCache` and are
  // populated by the seed-from-server block below — so there's
  // nothing per-question to wipe here besides the post-submit display
  // indicator.
  const hydrateAnswerControls = (): void => {
    setSelectedAnswer(
      alreadyAnswered && savedAnswerForCurrent !== null
        ? savedAnswerForCurrent
        : null
    );
  };

  // Seed-from-server for the current question. For any question the
  // student hasn't locally edited this session, mirror the freshest saved
  // value into the cache so navigation / refresh / teacher-resume all
  // recover prior work without dedicated effects. Handles the same load
  // orders the old lazy-fill did (initial mount before myResponse arrives;
  // page refresh mid-quiz; teacher resume / late snapshot) plus the
  // stale-seed-clobber race. Two correctness details:
  //
  //   - Refresh, not fill-once: if the saved value changes while the
  //     question is still untouched, update the cache to match so the
  //     autosave's saved-equal short-circuit holds and never writes an
  //     outdated seed back over a newer server answer. Touched questions
  //     are skipped — the cache wins after the first local edit.
  //   - Re-read `savedAnswerForCurrentRef.current` inside the updater: if a
  //     newer snapshot lands between scheduling and React applying it, the
  //     closure would otherwise lock the stale value into the cache.
  if (
    currentQuestion?.id &&
    savedAnswerForCurrent !== null &&
    // eslint-disable-next-line react-hooks/refs -- seed-once guard while adjusting state
    !touchedQuestionsRef.current.has(currentQuestion.id) &&
    answerCache[currentQuestion.id] !== savedAnswerForCurrent
  ) {
    const qid = currentQuestion.id;
    // Mark as seeded BEFORE the setState so the editor questionKey (read
    // later in this same render pass) sees the right state on this commit.
    // eslint-disable-next-line react-hooks/refs -- seed-once guard while adjusting state
    seededQuestionsRef.current.add(qid);
    setAnswerCache((prev) => {
      const fresh = savedAnswerForCurrentRef.current;
      if (fresh === null || prev[qid] === fresh) return prev;
      return { ...prev, [qid]: fresh };
    });
  }

  // Derived state: full reset on question change, narrow update on alreadyAnswered flips.
  //
  // The two branches exist because their triggers race for SSO students:
  // their response doc is keyed by `auth.uid`, so the `myResponse` listener
  // fires from the local optimistic write before `setLocalIndex` advances.
  // If we naively re-ran the full reset on every `alreadyAnswered` flip, the
  // active submit-and-advance flow would briefly land in `submitted=true` on
  // the still-current question, swapping the button to the auto-submit
  // "NEXT QUESTION" fallback and forcing a second click. The narrow branch
  // skips the `submitted`/hydration updates while a submit is in flight;
  // when not in flight, we *do* hydrate so a page refresh mid-quiz (where
  // `myResponse` arrives after the initial mount) still highlights the
  // student's prior answer instead of leaving NEXT disabled.
  if (currentQuestion?.id !== step.questionId) {
    dispatchStep({
      type: 'question',
      questionId: currentQuestion?.id,
      alreadyAnswered,
      timeLimit: effectiveTimeLimit,
      carry: timerCarryFor(currentQuestion?.id),
    });
    setStimulusDrawerOpen(false);
    setAnswerFeedback(null);
    setRevealedAnswer(null);
    setSpeedBonusEarned(null);
    setSaveError(null);
    hydrateAnswerControls();
  } else if (alreadyAnswered !== step.alreadyAnswered) {
    // Gate the sentinel update with the same in-flight check as the visible
    // state. If we updated `step.alreadyAnswered` here unconditionally, a flip
    // observed mid-flight (e.g., a submit-and-advance that ultimately fails
    // and never advances `localIndex`) would leave `submitted` stuck at the
    // pre-flip value with no way to reconcile on the next non-flight render —
    // because `step.alreadyAnswered` would already match. Keeping them in
    // lockstep means the next non-flight render still has a chance to sync.
    // eslint-disable-next-line react-hooks/refs -- in-flight advance guard while adjusting state
    if (!submitting && !advancingRef.current) {
      // A render-phase dispatch always re-renders, so only send one that changes state.
      dispatchStep({
        type: 'answeredChanged',
        alreadyAnswered,
        inFlight: false,
      });
      hydrateAnswerControls();
    }
  }

  // Auto-submit detection: when the timer hits zero, mark as submitted during render.
  const steppedQuestionId = currentQuestion?.id;
  if (questionTimedOut(step, steppedQuestionId, submitting, timerLive)) {
    dispatchStep({ type: 'timeout', questionId: steppedQuestionId });
  }

  // Keep refs for volatile state used by the countdown / autosave / flush
  // paths so the timer doesn't restart on every keystroke or selection
  // change. The current question's live answer is mirrored separately
  // into `currentAnswerRef` (synced in the render body, above) so this
  // set only carries the values the cache doesn't represent.
  //
  // These are synced by direct assignment in the render body (not a
  // useEffect): every consumer reads them from an effect or an event
  // handler that runs AFTER commit, so assigning during render gives
  // them the freshest value with no staleness window — matching
  // `submittedRef` / `currentAnswerRef` and the project's ref-sync rule
  // (CLAUDE.md "useEffect is an escape hatch, not a default"). Using an
  // effect here would have meant any imperative reader firing in the
  // same commit (visibility flush, structured input change) would see
  // the previous render's value.
  const currentQuestionRef = useRef(currentQuestion);
  const promptWrapRef = useRef<HTMLDivElement | null>(null);
  const promptFocusSkippedRef = useRef(false);
  const currentQuestionId = currentQuestion?.id;
  useEffect(() => {
    if (!promptFocusSkippedRef.current) {
      promptFocusSkippedRef.current = true;
      return;
    }
    promptWrapRef.current?.focus({ preventScroll: true });
  }, [currentQuestionId]);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  currentQuestionRef.current = currentQuestion;
  const selectedAnswerRef = useRef(selectedAnswer);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  selectedAnswerRef.current = selectedAnswer;
  // `locale` is per-call (D18): stamped only while a localized rendering is on screen.
  const answerLocaleRef = useRef<{ qid: string | null; locale?: string }>({
    qid: null,
  });
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  answerLocaleRef.current = {
    qid: currentQidForLocale,
    locale: localizedStrings ? activeLocale : undefined,
  };
  const onAnswerRef = useRef(onAnswer);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  onAnswerRef.current = (qId, answer, speedBonus, opts) => {
    const stamp =
      answerLocaleRef.current.qid === qId
        ? answerLocaleRef.current.locale
        : undefined;
    return onAnswer(
      qId,
      answer,
      speedBonus,
      stamp ? { ...opts, locale: stamp } : opts
    ).then(() => markQuizDraftSaved(draftKey, qId, answer));
  };
  // Mirror of `myResponse.status` for the visibility/unmount flush
  // handlers (which are scoped to `[]` deps and can't read state
  // directly). Used to short-circuit the flush after the student has
  // already submitted — without this, the cleanup flush at unmount
  // re-writes the answer with `status: 'draft'`, downgrading the parent
  // response from `'completed'` back to `'in-progress'` and silently
  // breaking the teacher's "Finished" counter.
  const myResponseStatusRef = useRef(myResponse?.status);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  myResponseStatusRef.current = myResponse?.status;
  // Mirror of the per-question `submitted` state for the imperative
  // paths (flush handler, structured-input change callbacks) that can't
  // read state directly.
  const submittedRef = useRef(false);
  // A written answer or a reopened attempt keeps every revisit edit; other revisits autosave only while Live view watches.
  const revisitAlwaysSaves =
    reopened || (!!currentQuestion && isFreeResponseType(currentQuestion.type));
  const draftLocked =
    submitted &&
    !(
      (liveViewUntil > 0 || revisitAlwaysSaves) &&
      isStudentPaced &&
      !timeLocked &&
      step.alreadyAnswered &&
      step.timedOutFor !== currentQuestion?.id
    );
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  submittedRef.current = draftLocked;
  // A revisit draft writes only while the teacher's stamp is still ahead at write time.
  const liveRevisitRef = useRef<{ revisit: boolean; until: number }>({
    revisit: false,
    until: 0,
  });
  useLayoutEffect(() => {
    liveRevisitRef.current = {
      revisit: submitted,
      until: revisitAlwaysSaves ? Number.POSITIVE_INFINITY : liveViewUntil,
    };
  }, [submitted, liveViewUntil, revisitAlwaysSaves]);
  // A revisit over the word limit keeps its saved answer on every draft path, as Next does.
  const overLimitRevisitRef = useRef(false);
  // Pending draft tracker for question-change flushes. The state-driven
  // autosave effect populates this when it schedules a write; a watcher
  // on `currentQuestion?.id` calls `write()` synchronously when the
  // question advances, flushing the outgoing question's last edit before
  // the new question's autosave path clobbers the shared timer slot.
  const pendingDraftRef = useRef<{ qid: string; write: () => void } | null>(
    null
  );

  // Countdown — only runs the interval; auto-submit is handled above.
  useEffect(() => {
    if (timeLeft === null || timeLeft <= 0 || !timerLive || submitting) return;
    const id = setInterval(() => {
      dispatchStep({ type: 'tick' });
    }, 1000);
    return () => clearInterval(id);
  }, [timeLeft, timerLive, submitting]);

  // Keep this tab's countdown so a revisit or a reload resumes it.
  const timedQuestionId = step.questionId;
  useEffect(() => {
    if (!isStudentPaced || watching || !timedQuestionId || timeLeft === null)
      return;
    // Never 0 here: only a saved timeout marks the countdown spent, so an unsaved one retries.
    writeQuestionTimer(
      sessionIdForTimer,
      attemptIndex,
      timedQuestionId,
      Math.max(1, timeLeft)
    );
  }, [
    isStudentPaced,
    watching,
    sessionIdForTimer,
    attemptIndex,
    timedQuestionId,
    timeLeft,
  ]);
  const markTimerSpentRef = useRef<(qid: string) => void>(() => undefined);
  useLayoutEffect(() => {
    markTimerSpentRef.current = (qid) => {
      if (isStudentPaced && !watching) {
        writeQuestionTimer(sessionIdForTimer, attemptIndex, qid, 0);
      }
    };
  }, [isStudentPaced, watching, sessionIdForTimer, attemptIndex]);

  // Play tick sound for last 5 seconds (separate from state updater)
  useEffect(() => {
    if (
      timeLeft !== null &&
      timeLeft > 0 &&
      timeLeft <= 5 &&
      !submitted &&
      soundsOn
    ) {
      playCountdownTick();
    }
  }, [timeLeft, submitted, soundsOn]);

  // Same last-question rule as handleSubmit, read by the timeout effect below.
  const timeoutFinishesQuizRef = useRef(false);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  timeoutFinishesQuizRef.current =
    currentIndex >= effectiveTotalQuestions - 1 &&
    !isAttemptSubmitted(myResponse);
  // With the review step, a last-question timeout opens the review screen instead (M23).
  const timeoutOpensReviewRef = useRef(false);
  const lastQuestionOpen =
    currentIndex >= effectiveTotalQuestions - 1 &&
    !isAttemptSubmitted(myResponse);
  useLayoutEffect(() => {
    timeoutOpensReviewRef.current =
      reviewOn && (lastQuestionOpen || returnToReview);
  }, [reviewOn, lastQuestionOpen, returnToReview]);
  // Moves a self-paced student on once the timed-out answer is saved.
  const timeoutAdvanceRef = useRef<() => void>(() => undefined);
  useLayoutEffect(() => {
    timeoutAdvanceRef.current = () => {
      if (isStudentPaced && localIndex < effectiveTotalQuestions - 1) {
        // A Stop is crossed only through Next, which submits the part.
        if (crossesStopRef.current) return;
        setLocalIndex(localIndex + 1);
      }
    };
  }, [isStudentPaced, localIndex, effectiveTotalQuestions]);
  const onCompleteRef = useRef(onComplete);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  onCompleteRef.current = onComplete;

  // Side-effect: submit the answer when auto-submit is triggered.
  useEffect(() => {
    // A copy whose attempt moved to another tab must not overwrite it.
    if (!autoSubmitTriggeredFor || isHandedOff()) return;
    const question = currentQuestionRef.current;
    if (!question || question.id !== autoSubmitTriggeredFor) return;
    // Cancel any pending draft autosave for the same question — same
    // rationale as handleSubmit/handleSubmitAndAdvance. Without this
    // clear, the question-change watcher will later fire the captured
    // draft with `isDraft: true`, downgrading the just-auto-submitted
    // answer's status back to 'draft' on the next advance.
    if (draftAutosaveTimer.current) {
      clearTimeout(draftAutosaveTimer.current);
      draftAutosaveTimer.current = null;
    }
    pendingDraftRef.current = null;
    // Pull from the current-answer ref so a half-finished value (typed
    // essay, partial matching placement, etc.) is preserved on timeout
    // instead of submitting empty. The guard above already confirmed this
    // is the active question, so the ref's `qid` matches; check it anyway
    // and fall back to selectedAnswerRef (the post-explicit-submit value)
    // for the rare case where the student submitted, didn't touch the
    // cache afterward, and the timer expired.
    const cached =
      currentAnswerRef.current.qid === autoSubmitTriggeredFor
        ? currentAnswerRef.current.value
        : undefined;
    const answer = cached ?? selectedAnswerRef.current ?? '';
    // Enforcement lives at the Submit button only — a timeout always writes
    // through, flagged so the grader sees why the answer is short.
    const answerWords = countWords(answer);
    const timedOutUnderMinimum =
      isFreeResponseType(question.type) &&
      wordLimitStatus(answerWords, question).blocked &&
      answerWords < (question.minWords ?? 0);
    const opensReview = timeoutOpensReviewRef.current;
    const finishesQuiz = !opensReview && timeoutFinishesQuizRef.current;
    void onAnswerRef
      .current(
        autoSubmitTriggeredFor,
        answer,
        0, // Speed bonus is 0 when timer expires
        timedOutUnderMinimum
          ? { timedOut: true, timedOutUnderMinimum: true }
          : { timedOut: true }
      )
      .then(
        async () => {
          markTimerSpentRef.current(autoSubmitTriggeredFor);
          if (opensReview) {
            setReturnToReview(false);
            setReviewOpen(true);
            return;
          }
          if (!finishesQuiz) {
            // Only if the student is still on the question that timed out.
            if (currentQuestionRef.current?.id === autoSubmitTriggeredFor) {
              timeoutAdvanceRef.current();
            }
            return;
          }
          try {
            document.dispatchEvent(
              new CustomEvent('spartboard:quiz:flush-written')
            );
            await commitActiveTake();
            await onCompleteRef.current();
          } catch (err) {
            console.error('[QuizStudentApp] onComplete failed:', err);
            dispatchStep({ type: 'submitFailed' });
            setSaveError(tRef.current('quizStudent.errors.submitQuiz'));
          }
        },
        (err: unknown) => {
          console.error('[QuizStudentApp] auto-submit failed:', err);
          // Mid-quiz, stay submitted so NEXT QUESTION still moves on.
          if (!finishesQuiz) return;
          dispatchStep({ type: 'submitFailed' });
          setSaveError(tRef.current('quizStudent.errors.saveAnswer'));
        }
      );
  }, [autoSubmitTriggeredFor]);

  // Per-question draft autosave driven by the live answer cache. The
  // cache is the only source of truth for in-progress values, so this
  // single effect now covers every answer type — MC, FIB, short,
  // essay, matching, ordering. 500 ms debounce coalesces rapid edits.
  // Explicit Submit / submit-and-advance write the final state through
  // their own paths; the debounce is purely a write-rate optimization
  // and a tab-close safety net.
  const currentQid = currentQuestion?.id;
  const cachedDraft =
    currentQid && currentQid in answerCache ? answerCache[currentQid] : null;
  // Render-time live answer for editors and inputs. Falls back to the
  // Firestore saved value on the single render between question
  // navigation and the seed-from-server block populating the cache, so
  // controlled inputs (MC highlight, FIB value, structured initial
  // seed) never flicker through an empty state when a saved value is
  // available. `cachedDraft` (cache-only) is what drives autosave —
  // they intentionally differ here.
  const liveAnswer = cachedDraft ?? savedAnswerForCurrent ?? null;
  // Mirror only the current question's cached value into the ref for the
  // imperative readers (auto-submit, flush). `cachedDraft` is null when the
  // question has no cache entry; store `undefined` to preserve the old
  // per-key lookup semantics (`record[qid]` was `undefined` when absent).
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  currentAnswerRef.current = {
    qid: currentQid,
    value: cachedDraft ?? undefined,
  };
  // Submit-gating value: the cache-backed answer ONLY (no Firestore
  // fallback). The Submit / NEXT affordances gate on this — not on
  // `liveAnswer` — so a tap can never fire on a value the student hasn't
  // committed to the cache: something they typed/selected this session, or
  // that the seed-from-server seeded from a saved value (resume / revisit).
  // `liveAnswer` still feeds the inputs/highlights so a saved answer shows
  // immediately while the submit affordance waits for the cache to back it.
  // (React coalesces the seed-from-server render-phase update into the same
  // commit, so today this matches `liveAnswer` in committed renders — but
  // gating on the cache is the correct statement of intent and stays safe
  // if that seed ever moves into an effect, where the fallback WOULD reach
  // a committed render and a fast tap could re-submit-and-advance an answer
  // the student never re-affirmed.)
  const submittableAnswer = cachedDraft;
  // Word-limit gate for written questions. Counts the LIVE draft (what the
  // editor shows) so the message tracks typing rather than the last commit.
  // Hybrid paper quiz: this written question is answered on the printed sheet.
  const answerOnPaper =
    !!currentQuestion &&
    session.paperWrittenQuestionIds?.includes(currentQuestion.id) === true;
  const writtenLimit =
    currentQuestion &&
    isFreeResponseType(currentQuestion.type) &&
    !answerOnPaper
      ? wordLimitStatus(countWords(liveAnswer ?? ''), currentQuestion)
      : null;
  const wordLimitBlocked = writtenLimit?.blocked === true;
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  overLimitRevisitRef.current = submitted && wordLimitBlocked;
  // The blank a word bank tap fills on a multi-blank question.
  const lastBlankRef = useRef<{ qid: string; index: number } | null>(null);
  // Convenience cache writer for the editor / input onChange handlers.
  // Updates the cache for the current question; no-ops if there's no
  // current question (impossible in practice during render of an
  // answer slot, but keeps the type signature honest).
  const setCacheForCurrent = (value: string): void => {
    if (!currentQid) return;
    // Mark the question touched so the seed-from-server block above stops
    // mirroring later snapshots over this local edit.
    touchedQuestionsRef.current.add(currentQid);
    stampQuizEdit(editedAtRef.current, currentQid);
    setAnswerCache((prev) => ({ ...prev, [currentQid]: value }));
    // Clear any stale save-error banner once the student resumes editing.
    // The deliberate-clear banner ("Click Submit to clear it") and other
    // transient autosave errors otherwise linger on screen after the
    // student starts typing/selecting again, which is misleading.
    setSaveError(null);
  };
  useEffect(() => {
    const qid = currentQid;
    const type = currentQuestion?.type;
    if (!qid || !type) return;
    if (draftLocked) return;
    // A stamp that ran out without being cleared leaves the revisit to Next.
    if (submitted && !revisitAlwaysSaves && liveViewUntil <= getServerNow())
      return;
    // A revisit over the word limit keeps its saved answer, as Next does.
    if (submitted && wordLimitBlocked) return;
    // Cache miss — student hasn't touched this question this session
    // and there's no saved value either. Nothing to write.
    if (cachedDraft === null) return;
    // Saved-equal short-circuit: don't write what's already on the
    // server. Handles the "lazy-fill seeded cache from saved value"
    // case (cache and saved are identical → no-op) and the
    // "deliberate re-type to identical text" case.
    if (cachedDraft === (savedAnswerForCurrent ?? '')) return;
    // Deliberate-clear short-circuit: the student cleared a previously-
    // saved answer. The hook's `isUnsafeBlankDraft` guard would refuse
    // the write silently, so detect the condition here and surface a
    // hint to the student instead of queuing a doomed timer. Submit
    // with the explicit Submit/Next button still bypasses the guard
    // and lets them persist an empty answer if that's really intended.
    if (cachedDraft === '' && (savedAnswerForCurrent ?? '') !== '') {
      setSaveError(tRef.current('quizStudent.errors.draftStillSaved'));
      return;
    }

    const snapshot = cachedDraft;
    const capturedQid = qid;
    const liveRevisit = submitted;
    // Captured for this question: the ref may already hold the next question's value on Back.
    const alwaysSave = revisitAlwaysSaves;
    const writeNow = () => {
      if (
        liveRevisit &&
        !alwaysSave &&
        liveRevisitRef.current.until <= getServerNow()
      )
        return;
      void onAnswerRef
        .current(
          capturedQid,
          snapshot,
          undefined,
          liveRevisit ? { isDraft: true, liveRevisit } : { isDraft: true }
        )
        .catch((err: unknown) => {
          logError('QuizStudentApp.draftAutosave', err, {
            questionId: capturedQid,
            questionType: type,
          });
          // Surface autosave failures to the student. The
          // `lastWriteAt == request.time` Firestore rule rejects
          // writes from clients with stale auth tokens / session
          // state, and other transient failures (offline, quota)
          // land here too. Without this setter the student silently
          // loses keystrokes until the idle-finalize cron sweeps
          // their last successfully persisted value.
          setSaveError(tRef.current('quizStudent.errors.saveAnswer'));
        });
    };

    if (draftAutosaveTimer.current) {
      clearTimeout(draftAutosaveTimer.current);
    }
    draftAutosaveTimer.current = setTimeout(writeNow, 500);
    pendingDraftRef.current = { qid: capturedQid, write: writeNow };

    return () => {
      // Only clear the timer here. We can't flush from this cleanup
      // when the question has advanced — React runs cleanups BEFORE
      // the ref-sync effect updates `currentQuestionRef.current`. The
      // flush-on-advance happens in the question-change watcher
      // below, which runs after the ref-sync. handleSubmit /
      // handleSubmitAndAdvance / the timer-expiry auto-submit effect
      // all explicitly null `pendingDraftRef.current` so the watcher
      // skips already-submitted answers.
      if (draftAutosaveTimer.current) {
        clearTimeout(draftAutosaveTimer.current);
        draftAutosaveTimer.current = null;
      }
    };
  }, [
    cachedDraft,
    currentQid,
    currentQuestion?.type,
    draftLocked,
    submitted,
    liveViewUntil,
    revisitAlwaysSaves,
    wordLimitBlocked,
    savedAnswerForCurrent,
  ]);

  // Question-change watcher: if a draft is pending for the OUTGOING
  // question when the user advances, flush it synchronously before
  // the new question's autosave path clobbers the shared timer slot.
  // The state-driven effect's cleanup also flushes when its own deps
  // caused the cleanup, but Matching/Ordering pending saves are
  // scheduled imperatively (not in a tracked effect), so this watcher
  // is the only path that flushes them on advance.
  useEffect(() => {
    const pending = pendingDraftRef.current;
    if (pending && pending.qid !== currentQuestion?.id) {
      if (draftAutosaveTimer.current) {
        clearTimeout(draftAutosaveTimer.current);
        draftAutosaveTimer.current = null;
      }
      pending.write();
      pendingDraftRef.current = null;
    }
  }, [currentQuestion?.id]);

  // Flush pending draft autosave for the current question on unmount,
  // visibility-hidden, beforeunload, and on the teacher pause event. The
  // synchronous Firestore write can't be awaited inside an unload
  // handler, but kicking it off before the page tears down is the best-
  // effort flush we can do. Covers every answer type — without this the
  // 500 ms debounce window is enough for tab-close to lose the last
  // typed character / clicked option / dropped chip.
  useEffect(() => {
    const flush = () => {
      // Bail if the response has already been finalized at the doc
      // level (last-question submit / completeQuiz), OR if the current
      // question was just explicitly submitted locally. The doc-level
      // check covers the post-completeQuiz unmount path; the
      // `submittedRef` check covers the per-question-submit + tab-close
      // race where the listener hasn't yet propagated the just-submitted
      // answer back into savedAnswerForCurrent, so the saved-equal
      // bail-out below would otherwise fail and re-write the answer as
      // a draft — downgrading the just-submitted answer.
      if (myResponseStatusRef.current === 'completed') return;
      if (submittedRef.current || overLimitRevisitRef.current) return;
      const qid = currentQuestionRef.current?.id;
      const type = currentQuestionRef.current?.type;
      if (!qid || !type) return;

      // Read the live value from the narrow current-answer ref. An
      // `undefined` here means either the student never touched this
      // question in the current session, or the ref has already advanced to
      // a different question — either way there's nothing for THIS question
      // to flush.
      const cacheValue =
        currentAnswerRef.current.qid === qid
          ? currentAnswerRef.current.value
          : undefined;
      if (cacheValue === undefined) return;
      const draft = cacheValue;
      // Saved-equal short-circuit. Uses the ref-synced saved value so
      // the [] deps don't freeze the closure. Handles the "never typed"
      // empty case (saved null, draft '') without short-circuiting on
      // empty draft alone — a deliberate clear of a previously-saved
      // answer is allowed through; the #1 guard in submitAnswer
      // refuses the unsafe blank-over-non-blank case from there.
      if (draft === (savedAnswerForCurrentRef.current ?? '')) return;

      const { revisit: liveRevisit, until } = liveRevisitRef.current;
      if (liveRevisit && until <= getServerNow()) return;

      if (draftAutosaveTimer.current) {
        clearTimeout(draftAutosaveTimer.current);
        draftAutosaveTimer.current = null;
      }
      void onAnswerRef
        .current(
          qid,
          draft,
          undefined,
          liveRevisit ? { isDraft: true, liveRevisit } : { isDraft: true }
        )
        .catch((err: unknown) => {
          logError('QuizStudentApp.draftFlush', err, {
            questionId: qid,
            questionType: type,
          });
          // Surface flush failures from the visibility-hidden /
          // flush-written / unmount paths. beforeunload + unmount
          // cleanup paths see this as a no-op (component already
          // tearing down — React 19 silently ignores the setter), but
          // the visibilitychange-hidden path matters: when the student
          // tabs back in, they see the SaveErrorBanner instead of
          // silently believing their pre-switch keystrokes saved.
          setSaveError(tRef.current('quizStudent.errors.saveAnswer'));
        });
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    // Custom event from `ActiveQuiz.handleAutoSubmit` so a strike-3
    // auto-submit lands the latest draft (of any type) before completing
    // the response. Name preserved for backwards compatibility with the
    // existing `dispatchEvent('spartboard:quiz:flush-written')` call;
    // semantically it now flushes whichever type is active.
    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('spartboard:quiz:flush-written', flush);
    window.addEventListener('beforeunload', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('spartboard:quiz:flush-written', flush);
      window.removeEventListener('beforeunload', flush);
      flush();
    };
    // Event listeners register once; the live state needed by `flush`
    // (current question, draft values, saved-answer baseline) is read
    // fresh at flush time via refs synced in the render body, so this
    // effect has no React-tracked deps.
  }, []);

  // Answers kept on other questions (after a pause or reload) save once when this screen comes back.
  const resendKeptDrafts = useEffectEvent(() => {
    for (const [qid, { value }] of Object.entries(restoredDrafts)) {
      if (qid === currentQid || value === '') continue;
      const prior = savedAnswers?.find((a) => a.questionId === qid);
      if (prior?.timedOut === true || prior?.unresponded) continue;
      const q = orderedPublicQuestions.find((x) => x.id === qid);
      if (!q || q.timeLimit > 0) continue;
      const revisit = !!prior && isAnswerSubmitted(prior);
      if (
        revisit &&
        !(
          isStudentPaced &&
          (reopened || isFreeResponseType(q.type)) &&
          !wordLimitStatus(countWords(value), q).blocked
        )
      )
        continue;
      void onAnswerRef
        .current(
          qid,
          value,
          undefined,
          revisit ? { isDraft: true, liveRevisit: true } : { isDraft: true }
        )
        .catch((err: unknown) => {
          logError('QuizStudentApp.keptDraftResend', err, { questionId: qid });
        });
    }
  });
  useEffect(() => {
    resendKeptDrafts();
  }, []);

  // Watch for teacher revealing answers after student already submitted.
  // Uses "adjusting state during render" pattern to avoid setState-in-effect.
  const currentRevealed = currentQuestion
    ? session.revealedAnswers?.[currentQuestion.id]
    : undefined;
  const [prevRevealed, setPrevRevealed] = useState(currentRevealed);

  if (currentRevealed !== prevRevealed) {
    setPrevRevealed(currentRevealed);
    // Written question types have no canonical correct answer — they are
    // manually graded. Skip the reveal/feedback path entirely.
    const isWritten =
      !!currentQuestion && isFreeResponseType(currentQuestion.type);
    if (
      currentRevealed &&
      submitted &&
      !isWritten &&
      !suppressFibVerdict &&
      session.showResultToStudent &&
      answerFeedback === null
    ) {
      // Read order: selectedAnswer (post-explicit-submit) → cache (timer
      // auto-submit landed but the response listener hasn't echoed yet)
      // → Firestore answers as the final fallback. Without the cache
      // hop, an auto-submitted answer compared against a stale
      // myResponse can produce a false-incorrect on a correct
      // submission during the teacher's reveal-snapshot tick.
      const studentAns =
        selectedAnswer ??
        cachedDraft ??
        myResponse?.answers.find((a) => a.questionId === currentQuestion?.id)
          ?.answer;
      if (studentAns) {
        const isCorrect = revealMatches(
          currentQuestion?.type,
          studentAns,
          currentRevealed
        );
        setAnswerFeedback(isCorrect ? 'correct' : 'incorrect');
        if (isCorrect) {
          setStreakCount((s) => s + 1);
        } else {
          setStreakCount(0);
        }
        if (session.showCorrectAnswerToStudent) {
          setRevealedAnswer(
            revealedForDisplay(currentQuestion?.type, currentRevealed)
          );
        }
      }
    }
  }

  // Whiteboard questions (D9, D10): stimuli move to a drawer and portrait is gated.
  const isPortrait = useIsPortrait();
  const whiteboardQuestion = isWhiteboardRecording(
    studentRecordingFor(currentQuestion, session)
  );
  const whiteboardGated =
    whiteboardQuestion && isPortrait && !isAttemptSubmitted(myResponse);
  const gatedQuestionId =
    whiteboardGated &&
    currentQuestion &&
    !(myResponse?.answers ?? []).some(
      (a) => a.questionId === currentQuestion.id
    )
      ? currentQuestion.id
      : null;
  const markDeviceGated = useEffectEvent((questionId: string) => {
    void onMarkUnresponded(questionId, 'device-gated');
  });
  useEffect(() => {
    if (gatedQuestionId) markDeviceGated(gatedQuestionId);
  }, [gatedQuestionId]);

  // Last attempt's answers, only during a later attempt the teacher allowed them on.
  const previousAttempts = myResponse?.completedAttempts ?? 0;
  const previousAnswers = useMyPreviousAnswers(
    session.id,
    myResponse?._responseKey,
    isStudentPaced &&
      session.showPreviousAnswers === true &&
      previousAttempts >= 1 &&
      !isAttemptSubmitted(myResponse)
      ? `${previousAttempts}:${session.showPreviousVerdicts === true}`
      : null
  );
  // Bumped by Copy to my answer so the math box, which reads its value once, remounts.
  const [previousCopies, setPreviousCopies] = useState(0);

  if (!currentQuestion) {
    return (
      <div
        className={`min-h-screen flex items-center justify-center ${
          isStudentPaced
            ? 'bg-linear-to-b from-white to-slate-100'
            : 'bg-slate-900'
        }`}
      >
        <Loader2
          className={`w-8 h-8 animate-spin ${isStudentPaced ? 'text-brand-blue-primary' : 'text-violet-400'}`}
        />
      </div>
    );
  }

  const handleSubmit = async (answer: string) => {
    if (submitting || submitted) return;
    // Cancel any pending draft autosave so the flush-on-question-change
    // path doesn't double-fire submitAnswer with `isDraft: true` after
    // we explicitly submit. Without this clear, the autosave timer
    // captured the same (qid, answer) and its cleanup-on-advance fires
    // a redundant write that DOWNGRADES the just-submitted answer's
    // status back to 'draft'.
    if (draftAutosaveTimer.current) {
      clearTimeout(draftAutosaveTimer.current);
      draftAutosaveTimer.current = null;
    }
    pendingDraftRef.current = null;
    setSubmitting(true);
    setSaveError(null);
    dispatchStep({ type: 'submit' });
    setSelectedAnswer(answer);

    // Compute speed bonus before submit so it's persisted with the answer
    let computedSpeedBonus: number | undefined;
    if (speedBonusOn && effectiveTimeLimit > 0) {
      const remaining = Math.max(0, timeLeft ?? 0);
      const bonusPct = Math.round((remaining / effectiveTimeLimit) * 50);
      if (bonusPct > 0) computedSpeedBonus = bonusPct;
    }

    try {
      await onAnswerRef.current(currentQuestion.id, answer, computedSpeedBonus);
    } catch (err) {
      console.error('[QuizStudentApp] onAnswer failed:', err);
      dispatchStep({ type: 'submitFailed' });
      setSaveError(t('quizStudent.errors.saveAnswer'));
      setSubmitting(false);
      return;
    }
    setSubmitting(false);

    // ─── Answer feedback & gamification ──────────────────────────────────────
    // Check if answer is correct by reading revealedAnswers from session
    // (teacher-controlled). For student-paced mode, the teacher may auto-reveal.
    if (session.showResultToStudent && !suppressFibVerdict) {
      const revealed = session.revealedAnswers?.[currentQuestion.id];
      if (revealed) {
        const isCorrect = revealMatches(currentQuestion.type, answer, revealed);
        setAnswerFeedback(isCorrect ? 'correct' : 'incorrect');

        // Sound effects
        if (soundsOn) {
          if (isCorrect) {
            playCorrectChime();
          } else {
            playIncorrectBuzz();
          }
        }

        // Streak tracking
        if (isCorrect) {
          const newStreak = streakCount + 1;
          setStreakCount(newStreak);
          if (streakBonusOn && newStreak >= 2 && soundsOn) {
            playStreakSound();
          }
        } else {
          setStreakCount(0);
        }

        // Show correct answer text if enabled
        if (session.showCorrectAnswerToStudent) {
          setRevealedAnswer(revealedForDisplay(currentQuestion.type, revealed));
        }

        // Display speed bonus only when the answer was correct
        if (isCorrect && computedSpeedBonus != null && computedSpeedBonus > 0) {
          setSpeedBonusEarned(computedSpeedBonus);
        }
      }
    }

    // Auto-complete if on last question
    if (
      currentIndex >= effectiveTotalQuestions - 1 &&
      !isAttemptSubmitted(myResponse)
    ) {
      try {
        await onComplete();
      } catch (err) {
        console.error('[QuizStudentApp] onComplete failed:', err);
        dispatchStep({ type: 'submitFailed' });
        setSaveError(t('quizStudent.errors.submitQuiz'));
      }
    }
  };

  const handleNext = () => {
    if (
      reviewOn &&
      (returnToReview || localIndex >= effectiveTotalQuestions - 1)
    ) {
      setReturnToReview(false);
      setReviewOpen(true);
      return;
    }
    if (isStudentPaced && localIndex < effectiveTotalQuestions - 1) {
      if (onSubmitPart && nextCrossesStop) {
        void finishPart(partOf(orderedPublicQuestions[localIndex]));
        return;
      }
      setLocalIndex(localIndex + 1);
    }
  };

  // An open recording slot counts as blank in the submit warning; one prep expiry closed or a dead mic marked is resolved (RR-07).
  // A recording question locked out of a choose-N section can't be answered, so it never blocks.
  const recordingServedIds =
    drawIds || override?.questionIds
      ? servedPublicQuestions.map((q) => q.id)
      : undefined;
  const recordingQuestionEntries =
    session.mediaResponseEnabled === true
      ? orderedPublicQuestions
          .map((q, index) => ({ q, index }))
          .filter(
            ({ q }) =>
              studentRecordingFor(q, session) &&
              partOf(q) > partsDone &&
              !isLockedByChooseCount(
                session.sections,
                myResponse?.answers ?? [],
                q.id,
                recordingServedIds
              )
          )
      : [];
  const openRecordingIds = new Set(
    listOpenQuestions(
      myResponse?.answers ?? [],
      recordingQuestionEntries.map(({ q }) => q.id)
    )
  );
  const openRecordingQuestions = recordingQuestionEntries.filter(({ q }) =>
    openRecordingIds.has(q.id)
  );

  // Recording questions count by slot: a failed upload is open, a dead mic is resolved.
  const blankCount = (part?: number) => {
    const inPart = (index: number) =>
      part == null || partOf(orderedPublicQuestions[index]) <= part;
    const recordingIds = new Set(recordingQuestionEntries.map(({ q }) => q.id));
    const typed = reviewCounts(
      currentReviewRows().filter(
        (row) => inPart(row.index) && !recordingIds.has(row.id)
      )
    ).unanswered;
    const recording = openRecordingQuestions.filter(({ index }) =>
      inPart(index)
    ).length;
    return typed + recording;
  };

  // A recording still uploading blocks a submit for a while; one that failed asks first. Null means blocked, else how many failed recordings the student accepted.
  const checkRecordingsBeforeSubmit = async (
    part?: number
  ): Promise<number | null> => {
    const answers = myResponse?.answers ?? [];
    const saving: number[] = [];
    const failed: number[] = [];
    for (const { q, index } of recordingQuestionEntries) {
      if (part != null && partOf(orderedPublicQuestions[index]) > part)
        continue;
      const states = answers
        .filter((a) => a.questionId === q.id && !a.unresponded)
        .flatMap((a) => a.artifacts ?? [])
        .map((art) => {
          if (art.uploadState !== 'pending') return art.uploadState;
          // This page knows before the snapshot does; a pending take it never sent can't finish.
          const here = recordingUploadState?.(art.id);
          return here === 'uploading' ? 'pending' : (here ?? 'failed');
        });
      if (states.includes('pending')) saving.push(index + 1);
      else if (states.length > 0 && states.every((st) => st === 'failed'))
        failed.push(index + 1);
    }
    if (saving.length > 0) {
      if (!savingWaitOver(savingSinceRef)) {
        await showAlert(t('quizSubmit.recordingSavingBody'), {
          title: t('quizSubmit.recordingSavingTitle'),
        });
        return null;
      }
      const ok = await showConfirm(t('quizSubmit.recordingSlowBody'), {
        title: t('quizSubmit.recordingSavingTitle'),
        confirmLabel: t('quizSubmit.submitAnyway'),
      });
      if (!ok) return null;
    } else {
      savingSinceRef.current = null;
    }
    if (failed.length === 0) return 0;
    const ok = await showConfirm(
      t('quizSubmit.recordingFailedBody', {
        count: failed.length,
        numbers: failed.join(', '),
      }),
      {
        title: t('quizSubmit.recordingFailedTitle'),
        confirmLabel: t('quizSubmit.submitAnyway'),
      }
    );
    return ok ? failed.length : null;
  };

  // Blanks never block a submit; the student confirms and may go back instead.
  const confirmSubmitWithBlanks = (blank: number) =>
    showConfirm(
      blank > 0
        ? t('quizSubmit.confirmBlank', { count: blank })
        : t('quizSubmit.confirmBody'),
      {
        title: t('quizSubmit.confirmTitle'),
        confirmLabel: t('quizSubmit.confirmSubmit'),
      }
    );

  // Self-paced unified action: persist the answer, then advance (or complete
  // on the final question). Skips the per-question feedback banner — teachers
  // who want feedback should run the quiz in teacher-paced mode and reveal
  // answers manually.
  //
  // `advancingRef` is the synchronous re-entry guard (the `submitting` state
  // alone has a window between setSubmitting(true) and React committing).
  // On rejection we surface a retry banner via `saveError` instead of letting
  // the failure vanish into the console; the student's selection is still
  // intact (we never reset it on error) so the same tap retries.
  //
  // `skipWrite` advances WITHOUT calling `onAnswer`. It's used by the written
  // editor when the cache has no entry for the question (`submittableAnswer`
  // is null): the student either never typed (a deliberate skip) or their
  // saved answer hasn't echoed back into `myResponse` yet. In both cases
  // writing the editor's empty value would be wrong — at best a meaningless
  // blank, at worst an explicit-submit blank that CLOBBERS the not-yet-loaded
  // saved essay (explicit submits bypass the `isUnsafeBlankDraft` autosave
  // guard). Skipping the write lets the student move on while any saved answer
  // on the server is preserved untouched. A deliberate clear (cache holds '')
  // still writes through — `submittableAnswer` is '' there, not null.
  const handleSubmitAndAdvance = async (answer: string, skipWrite = false) => {
    if (advancingRef.current || submitting) return;
    // Self-paced revisits are intentional re-submissions — let them through
    // even when `submitted=true`. Teacher-paced still locks after first submit.
    if (submitted && !isStudentPaced) return;
    // A time-locked question moves on without saving over its sent answer.
    const skipSave = skipWrite || timeLocked;
    // A skip still keeps unsaved edits, as a draft.
    const pending = pendingDraftRef.current;
    if (skipWrite && !timeLocked && pending?.qid === currentQuestion.id)
      pending.write();
    // Cancel any pending draft autosave (see handleSubmit for the
    // double-fire-downgrade rationale).
    if (draftAutosaveTimer.current) {
      clearTimeout(draftAutosaveTimer.current);
      draftAutosaveTimer.current = null;
    }
    pendingDraftRef.current = null;
    advancingRef.current = true;
    setSubmitting(true);
    setSaveError(null);
    try {
      if (!skipSave) {
        let computedSpeedBonus: number | undefined;
        if (speedBonusOn && effectiveTimeLimit > 0) {
          const remaining = Math.max(0, timeLeft ?? 0);
          const bonusPct = Math.round((remaining / effectiveTimeLimit) * 50);
          if (bonusPct > 0) computedSpeedBonus = bonusPct;
        }

        try {
          await onAnswerRef.current(
            currentQuestion.id,
            answer,
            computedSpeedBonus
          );
        } catch (err) {
          console.error(
            '[QuizStudentApp] onAnswer failed for question',
            currentQuestion.id,
            err
          );
          setSaveError(t('quizStudent.errors.saveAnswer'));
          return;
        }
      }

      const isLast = currentIndex >= effectiveTotalQuestions - 1;
      if (reviewOn && (isLast || returnToReview)) {
        setReturnToReview(false);
        setReviewOpen(true);
      } else if (isLast) {
        if (!isAttemptSubmitted(myResponse)) {
          const accepted = await checkRecordingsBeforeSubmit();
          if (accepted === null) return;
          const blank = blankCount();
          if (
            (accepted === 0
              ? isStudentPaced || openRecordingQuestions.length > 0
              : blank > accepted) &&
            !(await confirmSubmitWithBlanks(blank))
          )
            return;
        }
        setSelectedAnswer(answer);
        dispatchStep({ type: 'submit' });
        if (!isAttemptSubmitted(myResponse)) {
          try {
            await onComplete();
          } catch (err) {
            console.error('[QuizStudentApp] onComplete failed:', err);
            dispatchStep({ type: 'submitFailed' });
            setSaveError(t('quizStudent.errors.submitQuiz'));
          }
        }
      } else if (
        onSubmitPart &&
        partOf(orderedPublicQuestions[localIndex + 1]) > partOf(currentQuestion)
      ) {
        await finishPart(partOf(currentQuestion));
      } else {
        setLocalIndex(localIndex + 1);
      }
    } finally {
      setSubmitting(false);
      advancingRef.current = false;
    }
  };

  // Next with no answer moves on without saving; clearing a saved answer still saves the blank.
  const advanceOrSkip = (answer: string) =>
    void handleSubmitAndAdvance(
      answer,
      submittableAnswer === null || (answer === '' && !savedAnswerForCurrent)
    );

  // The last question of a part: confirm, then lock it and stop unless the next part is open.
  const finishPart = async (part: number) => {
    if (!onSubmitPart || !myResponse) return;
    if ((await checkRecordingsBeforeSubmit(part)) === null) return;
    const blank = blankCount(part);
    const ok = await showConfirm(
      blank > 0
        ? t('quizSubmit.confirmBlank', { count: blank })
        : t(
            'quizParts.confirmBody',
            "You can't change your Part {{part}} answers after this.",
            { part }
          ),
      {
        title: t('quizParts.confirmTitle', 'Submit Part {{part}}?', { part }),
        confirmLabel: t('quizParts.confirmSubmit', 'Submit Part {{part}}', {
          part,
        }),
      }
    );
    if (!ok) return;
    const opened = openedPartFor(
      session.partsOpen,
      periodOfResponse(session, myResponse),
      partGrantKeys(myResponse)
    );
    try {
      await onSubmitPart(part, opened <= part);
    } catch (err) {
      console.error('[QuizStudentApp] submitPart failed:', err);
      setSaveError(t('quizStudent.errors.submitPart'));
    }
  };

  // Recording questions: absent block = every existing quiz, unchanged. The
  // session marker is the fail-closed gate — `/quiz` has no AuthProvider.
  const recordingConfig = studentRecordingFor(currentQuestion, session);
  const whiteboardConfig = whiteboardQuestion ? recordingConfig : undefined;
  const sideStimuli = whiteboardConfig ? [] : docStimuli;
  // Even split with a drag divider; ships with the stimulus tabs preview.
  const splitPanel = stimulusTabsOn && sideStimuli.length > 0;
  const questionGap = whiteboardConfig ? 'mb-4' : 'mb-8';
  const aboveStimuli = whiteboardConfig ? [] : inlineStimuli;
  // "Add to response" only while a written answer is open on screen.
  const quoteReady =
    session.allowStimulusQuotes === true &&
    !!currentQuestion &&
    !recordingConfig &&
    isFreeResponseType(currentQuestion.type) &&
    !answerOnPaper &&
    !answerLocked;
  const answersForQuestion = currentQuestion
    ? (myResponse?.answers ?? []).filter(
        (a) => a.questionId === currentQuestion.id
      )
    : [];
  const committedTakes = currentQuestion
    ? countCommittedTakes(
        myResponse?.answers ?? [],
        currentQuestion.id,
        myResponse?.artifactArchive
      )
    : 0;
  const recordingSlotClosed = currentQuestion
    ? isRecordingSlotClosed(myResponse?.answers ?? [], currentQuestion.id)
    : false;
  const latestTakeArtifacts =
    answersForQuestion
      .filter((a) => (a.artifacts?.length ?? 0) > 0)
      .sort((a, b) => (a.takeIndex ?? 0) - (b.takeIndex ?? 0))
      .at(-1)?.artifacts ?? [];
  // A whiteboard take carries three artifacts; the spoken recorder only shows audio.
  const latestRecordingArtifact =
    latestTakeArtifacts.find((a) => a.kind === 'audio') ??
    latestTakeArtifacts[0];
  const retryableWhiteboardArtifacts = latestTakeArtifacts.filter((a) =>
    canRetryRecordingUpload(a.id)
  );

  const handleRecordingPrepExpired = (
    expiry: NonNullable<QuizPublicQuestion['recording']>['prepExpiry']
  ) => {
    if (!currentQuestion) return;
    if (expiry === 'auto-advance') {
      void onMarkUnresponded(currentQuestion.id, 'passed').finally(() => {
        if (isStudentPaced) handleNext();
      });
    } else if (expiry === 'unanswered') {
      void onMarkUnresponded(currentQuestion.id, 'expired');
    }
  };

  const handleRecordingSubmit = async () => {
    if (reviewOn) {
      setReturnToReview(false);
      setReviewOpen(true);
      return;
    }
    const accepted = await checkRecordingsBeforeSubmit();
    if (accepted === null) return;
    const blank = blankCount();
    if (blank > accepted && !(await confirmSubmitWithBlanks(blank))) return;
    setSaveError(null);
    try {
      await onComplete();
    } catch (err) {
      console.error('[QuizStudentApp] onComplete failed:', err);
      setSaveError(t('quizStudent.errors.submitQuiz'));
    }
  };

  const toggleMarked = (questionId: string) =>
    setMarkedIds((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) next.delete(questionId);
      else next.add(questionId);
      return next;
    });

  // The review screen's Submit: the same completion a last answer runs without the step.
  const handleReviewSubmit = async () => {
    if (advancingRef.current || submitting) return;
    // A time-up submit owns completion so it is recorded as timed out.
    if (timeUpInFlightRef.current || timeUpTriggeredRef.current) return;
    if (attemptDeadline != null && getServerNow() >= attemptDeadline) {
      await attemptTimeUpSubmit();
      return;
    }
    const blank = blankCount();
    if (!isAttemptSubmitted(myResponse)) {
      advancingRef.current = true;
      const ok = await (async () => {
        const accepted = await checkRecordingsBeforeSubmit();
        if (accepted === null) return false;
        return blank <= accepted || confirmSubmitWithBlanks(blank);
      })().finally(() => {
        advancingRef.current = false;
      });
      if (!ok) return;
    }
    advancingRef.current = true;
    setSubmitting(true);
    setSaveError(null);
    try {
      dispatchStep({ type: 'submit' });
      if (!isAttemptSubmitted(myResponse)) await onComplete();
      setMarkedIds(new Set());
      setReviewOpen(false);
    } catch (err) {
      console.error('[QuizStudentApp] onComplete failed:', err);
      dispatchStep({ type: 'submitFailed' });
      setSaveError(t('quizStudent.errors.submitQuiz'));
    } finally {
      setSubmitting(false);
      advancingRef.current = false;
    }
  };

  const handleRecordingCaptureUnavailable = () => {
    if (!currentQuestion) return;
    void onMarkUnresponded(currentQuestion.id, 'capture-unavailable');
  };

  const progress = ((currentIndex + 1) / effectiveTotalQuestions) * 100;

  // Choices are pre-shuffled in publicQuestions by the teacher side
  // Rendered strings only; `currentQuestion` stays canonical for answer conversion.
  const displayQuestion = applyLocalizedStrings(
    currentQuestion,
    localizedStrings
  );
  // Already served: a modified prompt carries only its own recording.
  const promptAudio = currentQuestion.promptAudio;
  const promptAudioViews = playsUsedFor(promptAudioPlayId(currentQuestion.id));
  // Only a limited recording needs its plays counted on the response.
  const recordPromptAudioView = promptAudio?.playLimit
    ? () => handleStimulusPlayCompleted(promptAudioPlayId(currentQuestion.id))
    : undefined;
  const isMultiAnswer = currentQuestion.type === 'MA';
  const options =
    displayQuestion.type === 'MC' || displayQuestion.type === 'MA'
      ? (displayQuestion.choices ?? [])
      : [];
  const choiceLocked = answerLocked;
  // MA: the chosen options in display form; locked falls back like MC's highlight.
  const multiPicked = isMultiAnswer
    ? new Set(
        parseMultiAnswer(
          toDisplayAnswer(
            currentQuestion,
            activeLocale,
            (choiceLocked ? (selectedAnswer ?? liveAnswer) : liveAnswer) ?? ''
          )
        )
      )
    : null;
  const toggleMultiOption = (opt: string) => {
    if (!multiPicked) return;
    const next = new Set(multiPicked);
    if (next.has(opt)) next.delete(opt);
    else next.add(opt);
    setCacheForCurrent(
      toCanonicalAnswer(
        currentQuestion,
        activeLocale,
        encodeMultiAnswer(next, options)
      )
    );
  };

  // ─── Light / dark theme tokens ──────────────────────────────────────────────
  // The async / self-paced assignment experience renders LIGHT (matching the
  // Classroom add-on surfaces and the brand spec's "light mode for student-
  // facing"); the LIVE / teacher-paced quiz stays dark and immersive. Both
  // modes share this ActiveQuiz shell, so the surfaces that can appear in
  // either pull their classes from these tokens. The self-paced-only branches
  // below (the brand-blue NEXT/SUBMIT buttons and "complete" cards) render only
  // when `light`, so they use the light palette directly; the violet teacher-
  // paced affordances and the gamified AnswerFeedbackBanner stay dark.
  const light = isStudentPaced;
  const previousAnswer = previousAnswers?.get(currentQuestion.id);
  // Only typed answers can be copied; a choice is picked again with one tap.
  const copyPreviousAnswer =
    session.allowPreviousAnswerCopy === true &&
    !recordingConfig &&
    !answerOnPaper &&
    !answerLocked &&
    (isFreeResponseType(currentQuestion.type) || currentQuestion.type === 'FIB')
      ? (answer: string) => {
          if (isFreeResponseType(currentQuestion.type)) {
            quoteEditorRef.current?.appendResponse(answer);
            return;
          }
          setCacheForCurrent(answer);
          setPreviousCopies((n) => n + 1);
        }
      : undefined;
  const supports = override?.supports ?? [];
  const supportsPanelOpen = supportsOpen && supports.length > 0;
  const sectionAnswers = myResponse?.answers ?? [];
  const sectionServedIds =
    isStudentPaced && (drawIds || override?.questionIds)
      ? servedPublicQuestions.map((q) => q.id)
      : undefined;
  const currentSection = sectionOfQuestion(
    session.sections,
    currentQuestion.id
  );
  const sectionState = currentSection
    ? sectionProgress(currentSection, sectionAnswers, sectionServedIds)
    : null;
  const sectionLocked = isLockedByChooseCount(
    session.sections,
    sectionAnswers,
    currentQuestion.id,
    sectionServedIds
  );
  const quizDone = isAttemptSubmitted(myResponse);
  const atLastStep =
    currentIndex >= effectiveTotalQuestions - 1 || (reviewOn && returnToReview);
  const reviewLabel = t('quizReview.reviewButton', 'REVIEW');
  const finishLabel = reviewOn ? reviewLabel : t('quizStudent.nav.submit');
  const handBesideNext =
    !!whiteboardConfig && isStudentPaced && !(sectionLocked && sectionState);
  const raiseHandButton =
    session.handRaiseEnabled === true && session.mode !== 'view-only' ? (
      <button
        {...tourAttr('student.quiz.raise-hand')}
        onClick={() => void handleToggleHand()}
        disabled={handBusy}
        aria-pressed={handRaised}
        className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold border transition-colors disabled:opacity-60 ${
          handRaised
            ? 'bg-brand-red-primary border-brand-red-primary text-white'
            : 'bg-transparent border-red-400 text-red-300 hover:bg-red-500/10'
        }`}
      >
        <Hand className="w-4 h-4" aria-hidden />
        {handRaised
          ? t('quizStudent.hand.raised')
          : t('quizStudent.hand.raise')}
      </button>
    ) : null;
  const canClearSectionAnswer =
    isStudentPaced &&
    !quizDone &&
    sectionState !== null &&
    sectionState.required < sectionState.total &&
    isSectionAnswered(sectionAnswers, currentQuestion.id);
  const showSectionIntro =
    sectionState !== null &&
    (directionsOpen ||
      (!watching && !quizDone && !seenSections.has(sectionState.section.id)));
  const closeSectionIntro = () => {
    if (sectionState) {
      const id = sectionState.section.id;
      setSeenSections((prev) => new Set([...prev, id]));
    }
    setDirectionsOpen(false);
  };
  const handleClearSectionAnswer = async () => {
    if (clearingAnswer) return;
    setClearingAnswer(true);
    setSaveError(null);
    try {
      setCacheForCurrent('');
      await onAnswerRef.current(currentQuestion.id, '');
    } catch (err) {
      console.error('[QuizStudentApp] clearing an answer failed:', err);
      setSaveError(t('quizStudent.errors.clearAnswer'));
    } finally {
      setClearingAnswer(false);
    }
  };
  const appBg = light
    ? 'bg-linear-to-b from-white to-slate-100'
    : 'bg-slate-900';
  const headingText = light ? 'text-slate-900' : 'text-white';
  const progressTrack = light ? 'bg-slate-200' : 'bg-slate-800';
  const progressFill = light ? 'bg-brand-blue-primary' : 'bg-violet-500';
  const unlockedBannerCls = light
    ? 'bg-amber-50 border-amber-200 text-amber-800'
    : 'bg-amber-500/20 border-amber-500/40 text-amber-200';
  const mcSelectedCls = light
    ? 'border-brand-blue-primary bg-brand-blue-lighter text-brand-blue-primary'
    : 'border-violet-500 bg-violet-500/20 text-white';
  const mcCrossedOutCls = light
    ? 'border-slate-300 bg-slate-200 text-slate-500 hover:border-slate-400'
    : 'border-slate-800 bg-slate-900 text-slate-500 hover:border-slate-600';
  const mcUnselectedCls = light
    ? 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
    : 'border-slate-700 bg-slate-800 text-slate-300 hover:border-slate-500 hover:bg-slate-700/50';
  const mathKeyboardOn = currentQuestion.answerKeyboard === 'math';
  // The math box reads its value once, so remount it when a saved answer is recovered.
  const mathSeedKey = `${currentQuestion.id}:${
    // eslint-disable-next-line react-hooks/refs -- seeded set keys the math box remount
    seededQuestionsRef.current.has(currentQuestion.id) ? 'seeded' : 'init'
  }:${previousCopies}`;
  const accentKeys = answerAccents(currentQuestion.answerKeyboard);
  const dictation: EditorDictation | undefined = speechToText
    ? {
        languages: dictationLangs,
        onInsert: () => onDictated?.(currentQuestion.id),
        ...(paidDictationAssignmentId
          ? { paid: { assignmentId: paidDictationAssignmentId } }
          : {}),
      }
    : undefined;
  const wordBankFill =
    !recordingConfig &&
    currentQuestion.type === 'FIB' &&
    !hasChoiceBlanks(currentQuestion) &&
    !mathKeyboardOn &&
    !answerLocked
      ? (choice: string) => {
          const last = lastBlankRef.current;
          // The next tap fills the next empty blank unless a blank is focused again.
          lastBlankRef.current = null;
          setCacheForCurrent(
            fillWordBankChoice(
              liveAnswer ?? '',
              choice,
              currentQuestion.blankCount ?? 0,
              last && last.qid === currentQuestion.id ? last.index : null
            )
          );
        }
      : null;
  const fibInputCls = light
    ? 'bg-white border-slate-300 text-slate-900 placeholder-slate-400 focus:border-brand-blue-light'
    : 'bg-slate-800 border-slate-700 text-white focus:border-violet-500';
  const editorFallbackCls = light
    ? 'bg-white border-slate-200'
    : 'bg-slate-800 border-slate-700';
  const stickyCtaBg = light ? 'bg-white/85' : 'bg-slate-900/85';
  const typeBadgeCls = light
    ? currentQuestion.type === 'MC'
      ? 'bg-blue-100 text-blue-700'
      : currentQuestion.type === 'FIB'
        ? 'bg-amber-100 text-amber-700'
        : currentQuestion.type === 'Matching'
          ? 'bg-purple-100 text-purple-700'
          : currentQuestion.type === 'Ordering'
            ? 'bg-teal-100 text-teal-700'
            : currentQuestion.type === 'MA'
              ? 'bg-indigo-100 text-indigo-700'
              : 'bg-rose-100 text-rose-700'
    : currentQuestion.type === 'MC'
      ? 'bg-blue-500/20 text-blue-400'
      : currentQuestion.type === 'FIB'
        ? 'bg-amber-500/20 text-amber-400'
        : currentQuestion.type === 'Matching'
          ? 'bg-purple-500/20 text-purple-400'
          : currentQuestion.type === 'Ordering'
            ? 'bg-teal-500/20 text-teal-400'
            : currentQuestion.type === 'MA'
              ? 'bg-indigo-500/20 text-indigo-400'
              : 'bg-rose-500/20 text-rose-400';

  const isReviewLocked = (id: string): boolean =>
    partOf(orderedPublicQuestions.find((q) => q.id === id)) <= partsDone ||
    isLockedByChooseCount(
      session.sections,
      sectionAnswers,
      id,
      sectionServedIds
    );
  const currentReviewRows = () =>
    reviewRows(
      orderedPublicQuestions.map((base) => {
        const q = applyModifiedRubric(
          applyStudentVersion(
            applyModifiedWording(base, isStudentPaced ? modificationLevel : 0),
            isStudentPaced ? override?.studentVersions : undefined
          ),
          modificationLevel
        );
        return applyLocalizedStrings(
          q,
          serveLocalizedQuestion(q, assignedLocale)
        );
      }),
      myResponse?.answers ?? [],
      answerCache,
      markedIds,
      isReviewLocked
    );

  const reviewScreen =
    reviewOn && reviewOpen && !quizDone ? (
      <QuizReviewScreen
        title={localizedQuizTitle(session, assignedLocale)}
        rows={currentReviewRows()}
        onJump={(index) => {
          setReviewOpen(false);
          setReturnToReview(true);
          setLocalIndex(index);
        }}
        onBack={() => {
          setReviewOpen(false);
          setReturnToReview(false);
          setLocalIndex(Math.max(0, effectiveTotalQuestions - 1));
        }}
        onSubmit={() => void handleReviewSubmit()}
        submitting={submitting || timeUpInFlight}
        error={saveError}
        clock={
          attemptDeadline != null ? (
            <QuizTimeLimitClock deadline={attemptDeadline} light />
          ) : null
        }
        footer={raiseHandButton}
      />
    ) : null;

  // `overflow-x-hidden` is a defensive backstop so an oversized child
  // (a long unbreakable token in a student answer, a misconfigured
  // grid below a fold, a future refactor that adds a fixed-width
  // element) can never produce a horizontal scrollbar on an 11"
  // Chromebook. The max-width caps above keep content well-anchored
  // on widescreens; this guarantees the narrow-viewport path stays
  // scroll-free regardless of what's rendered inside.
  return (
    <WordBankFillContext.Provider value={wordBankFill}>
      <div
        className={`h-screen h-dvh overflow-y-auto overflow-x-hidden relative ${
          whiteboardConfig ? 'flex flex-col' : ''
        } ${appBg}`}
      >
        <LiveViewNotice
          liveView={liveView}
          language={activeLocale ?? session.language}
        />
        {/* The "your teacher unlocked your attempt" prompt — covers the quiz
          UI on first render after a teacher unlock so the student knows
          what happened before they touch anything. */}
        {showResumeModal && (
          <div className="fixed inset-0 z-quiz-lock bg-emerald-900/95 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center">
            <UnlockIcon className="w-20 h-20 text-emerald-300 mb-6" />
            <h2 className="text-4xl font-black text-white mb-4">
              {reopened
                ? t('quizStudent.unlock.reopenedTitle')
                : t('quizStudent.unlock.title')}
            </h2>
            {reopened ? (
              <p className="text-emerald-100 text-lg max-w-md mb-8">
                {t('quizStudent.unlock.reopenedBody')}
              </p>
            ) : (
              <>
                <p className="text-emerald-100 text-lg max-w-md mb-2">
                  {t('quizStudent.unlock.stillHere')}
                </p>
                <p className="text-amber-200 text-sm max-w-md mb-8">
                  {t('quizStudent.unlock.warning')}
                </p>
              </>
            )}
            <button
              {...tourAttr('student.quiz.resume')}
              onClick={() => setShowResumeModal(false)}
              className="px-8 py-4 bg-white text-emerald-900 font-bold rounded-xl active:scale-95 transition-transform"
            >
              {reopened
                ? t('quizStudent.unlock.keepWorking')
                : t('quizStudent.unlock.resume')}
            </button>
          </div>
        )}

        {/* Mid-attempt window close (M17 C2 §3a-D) — non-blocking notice, not
          a modal, so the student isn't gated behind an extra tap after
          their work has already been auto-submitted. */}
        {closeAutoSubmitted && !closeAutoSubmitFailed && (
          <div
            role="status"
            className={`sticky top-0 z-10 flex items-start gap-2 px-4 py-2 border-b text-xs ${unlockedBannerCls}`}
          >
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{t('quizStudent.closed.submitted')}</span>
          </div>
        )}

        {timeUpSubmitted && (
          <div
            role="status"
            className={`sticky top-0 z-10 flex items-start gap-2 px-4 py-2 border-b text-xs ${unlockedBannerCls}`}
          >
            <Clock className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {t(
                'quizTimeLimit.submitted',
                "Time's up. Your answers were submitted."
              )}
            </span>
          </div>
        )}

        {/* Auto-submit failed (offline, or the post-closeAt grace window
          passed before the write landed). Honest, non-blocking, with a
          retry the student can act on — the response is still
          in-progress, not silently marked complete. */}
        {(closeAutoSubmitFailed || timeUpFailureActive) && (
          <div
            role="alert"
            className="sticky top-0 z-10 flex items-start gap-2 px-4 py-2 border-b border-red-500/40 bg-red-500/10 text-red-200 text-xs"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="flex-1">
              {t('quizStudent.closed.submitFailed')}
            </span>
            <button
              {...tourAttr('student.quiz.retry-submit')}
              type="button"
              onClick={() =>
                void (timeUpFailureActive
                  ? attemptTimeUpSubmit()
                  : attemptCloseAutoSubmit())
              }
              disabled={closeAutoSubmitInFlight || timeUpInFlight}
              className="shrink-0 px-2 py-1 rounded-sm bg-red-500/20 hover:bg-red-500/30 disabled:opacity-50 font-semibold"
            >
              {closeAutoSubmitInFlight || timeUpInFlight
                ? t('quizStudent.nav.retrying')
                : t('quizStudent.nav.retry')}
            </button>
          </div>
        )}

        {/* Persistent "one strike and you're out" banner — visible for the
          duration of the resumed attempt so the rule stays top-of-mind. */}
        {unlockedOneExit && !showResumeModal && (
          <div
            className={`sticky top-0 z-10 flex items-start gap-2 px-4 py-2 border-b text-xs ${unlockedBannerCls}`}
          >
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {t('quizStudent.unlock.banner')}{' '}
              <strong>{t('quizStudent.unlock.bannerStrong')}</strong>
            </span>
          </div>
        )}

        {watching ? (
          watchTabWarning === true && (
            <TabWarningModal
              count={warningCount}
              threshold={tabPolicy.rules.threshold}
              rule={null}
              away={null}
              onDismiss={() => undefined}
            />
          )
        ) : (
          <TabStrikeWarning
            policy={tabPolicy}
            dismissAttrs={tourAttr('student.quiz.tab-warning-dismiss')}
          />
        )}

        {/* Progress bar */}
        <div className={`h-1 ${progressTrack}`}>
          <div
            className={`h-full transition-[width] ${progressFill}`}
            style={{ width: `${progress}%` }}
          />
        </div>
        {(readAloudOn || localeAvailable) && (
          <StudentAccommodationBar
            readAloud={readAloudOn ? readAloud : undefined}
            locale={
              localeAvailable && assignedLocale
                ? {
                    nativeLabel: languageNativeLabel(assignedLocale),
                    localized: activeLocale !== undefined,
                    onChange: (localized) =>
                      setLocaleChoice({
                        qid: currentQidForLocale,
                        english: !localized,
                      }),
                  }
                : undefined
            }
          />
        )}

        {(!!passageTools.annotations || quoteReady) &&
          hasSelectableStimulus(currentStimuli) && (
            <StimulusSelectionToolbar
              onQuote={
                quoteReady
                  ? (quote) => quoteEditorRef.current?.insertQuote(quote)
                  : undefined
              }
              annotations={passageTools.annotations}
            />
          )}

        {whiteboardConfig && currentStimuli.length > 0 && (
          <StimulusDrawer
            open={stimulusDrawerOpen}
            onClose={() => setStimulusDrawerOpen(false)}
          >
            {currentStimuli.map((s) => (
              <StimulusRenderer
                key={s.id}
                stimulus={s}
                light={light}
                playsUsed={playsUsedFor(s.id)}
                onPlayCompleted={handleStimulusPlayCompleted}
                onLoadError={handleStimulusLoadError}
                readAloud={stimulusReadAloudFor(s)}
                {...passageTools.stimulusProps}
              />
            ))}
          </StimulusDrawer>
        )}

        <ReviewSwap
          review={reviewScreen}
          className={
            splitPanel
              ? 'flex flex-col lg:flex-row lg:items-start mx-auto w-full max-w-[1920px]'
              : sideStimuli.length > 0 || supportsPanelOpen
                ? 'flex flex-col lg:flex-row lg:items-start mx-auto w-full max-w-[1700px]'
                : 'contents'
          }
        >
          {/* Doc-shaped stimuli: resizable left panel on wide screens,
          stacked (height-capped, scrollable) above the question on
          narrow ones. One DOM node for both breakpoints so crossing a
          breakpoint never remounts a viewer mid-read. */}
          {(sideStimuli.length > 0 || supportsPanelOpen) && (
            <div
              className={`shrink-0 w-full p-4 pb-0 lg:p-6 lg:sticky lg:top-0 lg:h-screen max-h-[45vh] lg:max-h-none overflow-y-auto flex flex-col gap-3 ${
                supportsPanelOpen && sideStimuli.length > 0
                  ? 'lg:overflow-hidden'
                  : 'lg:overflow-auto'
              } ${
                splitPanel
                  ? 'lg:w-[var(--stimulus-panel-w)] lg:pr-3'
                  : 'lg:w-[44%] lg:min-w-[320px] lg:max-w-[65%] lg:resize-x'
              }`}
              style={
                splitPanel
                  ? { ['--stimulus-panel-w' as string]: `${panelPct}%` }
                  : undefined
              }
            >
              {/* Supports sit on top of the sources, with a drag bar between them. */}
              {supportsPanelOpen && (
                <div
                  className={`flex min-h-0 flex-col ${
                    sideStimuli.length > 0
                      ? 'lg:h-[var(--supports-h)] lg:shrink-0'
                      : 'flex-1'
                  }`}
                  style={{ ['--supports-h' as string]: `${supportsPct}%` }}
                >
                  <SupportsPanel
                    supports={supports}
                    light={light}
                    onClose={() => setSupportsOpen(false)}
                  />
                </div>
              )}
              {supportsPanelOpen && sideStimuli.length > 0 && (
                <SupportsDivider
                  pct={supportsPct}
                  onChange={setSupportsPct}
                  light={light}
                />
              )}
              {sideStimuli.length > 0 && (
                <div className="flex min-h-0 flex-1 flex-col gap-3 lg:overflow-auto">
                  {stimulusTabsOn ? (
                    <StimulusTabsPanel
                      stimuli={sideStimuli}
                      light={light}
                      renderStimulus={(s) => (
                        <StimulusRenderer
                          stimulus={s}
                          light={light}
                          onLoadError={handleStimulusLoadError}
                          readAloud={stimulusReadAloudFor(s)}
                          {...passageTools.stimulusProps}
                          fill
                        />
                      )}
                    />
                  ) : (
                    sideStimuli.map((s) => (
                      <div
                        key={s.id}
                        className="flex-1 min-h-[280px] flex flex-col"
                      >
                        <StimulusRenderer
                          stimulus={s}
                          light={light}
                          onLoadError={handleStimulusLoadError}
                          readAloud={stimulusReadAloudFor(s)}
                          {...passageTools.stimulusProps}
                        />
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
          {splitPanel && (
            <StimulusPanelDivider
              pct={panelPct}
              onChange={setPanelPct}
              light={light}
            />
          )}

          <div
            {...clipboardGuards}
            className={`flex flex-col w-full min-w-0 ${
              whiteboardConfig ? 'flex-1 px-6 py-4' : 'p-6'
            } ${splitPanel ? 'lg:flex-1 lg:mx-auto' : sideStimuli.length > 0 || supportsPanelOpen ? 'lg:flex-1' : 'mx-auto'} ${
              // Free Response gets elbow room for long-form writing; structured
              // inputs read worse stretched across a widescreen.
              whiteboardConfig
                ? 'max-w-[1700px]'
                : currentQuestion.type === 'free-response'
                  ? 'max-w-7xl'
                  : hasSideBank(currentQuestion) &&
                      !(
                        session.orderingList === true &&
                        currentQuestion.type === 'Ordering'
                      )
                    ? 'max-w-2xl lg:max-w-7xl'
                    : splitPanel
                      ? 'max-w-2xl lg:max-w-4xl'
                      : 'max-w-2xl'
            }`}
          >
            <StudentOfflineBanner hidden={isAttemptSubmitted(myResponse)} />
            {/* Header */}
            <div
              className={`flex min-h-11 items-center justify-between ${whiteboardConfig ? 'mb-3' : 'mb-6'}`}
            >
              <div className="flex items-center gap-2">
                {isStudentPaced && !quizDone && !watching ? (
                  <QuizQuestionNav
                    index={localIndex}
                    total={effectiveTotalQuestions}
                    rows={currentReviewRows()}
                    canReach={(i) =>
                      partOf(orderedPublicQuestions[i]) ===
                      partOf(currentQuestion)
                    }
                    onJump={setLocalIndex}
                    disabled={submitting}
                  />
                ) : (
                  <span
                    className={`text-sm font-semibold ${light ? 'text-slate-600' : 'text-slate-300'}`}
                  >
                    {currentIndex + 1} / {effectiveTotalQuestions}
                  </span>
                )}
                {attemptDeadline != null && !isAttemptSubmitted(myResponse) && (
                  <QuizTimeLimitClock
                    deadline={attemptDeadline}
                    light={light}
                  />
                )}
                {supports.length > 0 && (
                  <SupportsButton
                    light={light}
                    open={supportsPanelOpen}
                    onToggle={() => setSupportsOpen((o) => !o)}
                  />
                )}
                {whiteboardConfig && currentStimuli.length > 0 && (
                  <StimulusDrawerButton
                    open={stimulusDrawerOpen}
                    onToggle={() => setStimulusDrawerOpen((o) => !o)}
                  />
                )}
              </div>
              {timeLocked && (
                <div
                  className={`flex items-center gap-1.5 text-sm font-bold ${
                    light ? 'text-red-500' : 'text-red-400'
                  }`}
                >
                  <Timer className="w-4 h-4" aria-hidden="true" />
                  {t('quizStudent.timer.timeUp')}
                </div>
              )}
              {timeLeft !== null && timerLive && (
                <div
                  role="timer"
                  aria-label={t('quizStudent.timer.secondsLeft', {
                    count: timeLeft,
                  })}
                  className={`flex items-center gap-1.5 text-sm font-bold ${
                    timeLeft <= 5
                      ? light
                        ? 'text-red-500'
                        : 'text-red-400'
                      : light
                        ? 'text-amber-600'
                        : 'text-amber-400'
                  }`}
                >
                  <Timer className="w-4 h-4" aria-hidden="true" />
                  {timeLeft}s
                  <span className="sr-only" aria-live="assertive">
                    {timeLeft === 10
                      ? t('quizStudent.timer.secondsLeft', { count: 10 })
                      : timeLeft === 0
                        ? t('quizStudent.timer.timeUp')
                        : ''}
                  </span>
                </div>
              )}
              {/* Choose all shows its type beside the choices instead. */}
              {!(
                isMultiAnswer &&
                !recordingConfig &&
                !(sectionLocked && sectionState)
              ) && (
                <span
                  className={`text-xs px-2 py-0.5 rounded-sm font-medium ${typeBadgeCls}`}
                >
                  {currentQuestion.type === 'MC'
                    ? t('quizStudent.type.multipleChoice')
                    : currentQuestion.type === 'FIB'
                      ? t('quizStudent.type.fillBlank')
                      : currentQuestion.type === 'Matching'
                        ? t('quizStudent.type.matching')
                        : currentQuestion.type === 'Ordering'
                          ? t('quizStudent.type.ordering')
                          : currentQuestion.type === 'MA'
                            ? t('quizStudent.type.chooseAll')
                            : t('quizStudent.type.freeResponse')}
                </span>
              )}
            </div>

            {reviewOn && !quizDone && (
              <div className="flex justify-end -mt-3 mb-4">
                <MarkForReviewButton
                  marked={markedIds.has(currentQuestion.id)}
                  onToggle={() => toggleMarked(currentQuestion.id)}
                />
              </div>
            )}
            {sectionState && (
              <div className="flex flex-wrap items-center">
                <SectionBreadcrumb
                  progress={sectionState}
                  light={light}
                  onOpen={() => setDirectionsOpen(true)}
                />
                {canClearSectionAnswer && (
                  <ClearSectionAnswerButton
                    light={light}
                    busy={clearingAnswer}
                    onClear={() => void handleClearSectionAnswer()}
                  />
                )}
              </div>
            )}
            {showSectionIntro && sectionState && (
              <SectionIntroDialog
                progress={sectionState}
                light={light}
                onClose={closeSectionIntro}
              />
            )}

            {/* Inline stimuli (image / video / youtube / audio) above the question */}
            {aboveStimuli.length > 0 && (
              <div className="flex flex-col gap-3 mb-6">
                {aboveStimuli.map((s) => (
                  <StimulusRenderer
                    key={s.id}
                    stimulus={s}
                    light={light}
                    playsUsed={playsUsedFor(s.id)}
                    onPlayCompleted={handleStimulusPlayCompleted}
                    onLoadError={handleStimulusLoadError}
                    readAloud={stimulusReadAloudFor(s)}
                  />
                ))}
              </div>
            )}

            {/* Question; a modified prompt plays only its own recording. */}
            {readAloudOn &&
            !modifiedServed &&
            (!promptAudio || displayQuestion.text.trim() !== '') ? (
              <div
                ref={promptWrapRef}
                tabIndex={-1}
                className={`${questionGap} flex items-start gap-3 rounded-2xl transition-colors focus:outline-hidden ${highlightClass({ kind: 'question' }, readAloud.highlightedPart)}`}
              >
                <QuestionPrompt
                  text={displayQuestion.text}
                  blankCount={currentQuestion.blankCount}
                  light={light}
                  className={`flex-1 ${headingText}`}
                  audio={promptAudio}
                  questionId={currentQuestion.id}
                  audioViewsUsed={promptAudioViews}
                  onAudioView={recordPromptAudioView}
                />
                <ReadAloudButton
                  variant="prominent"
                  label={t('quizReadAloud.readPrompt', 'Read question aloud')}
                  status={readAloud.statusOf({ kind: 'question' })}
                  onClick={() => readAloud.play({ kind: 'question' })}
                  onStop={readAloud.stop}
                />
              </div>
            ) : (
              <div
                ref={promptWrapRef}
                tabIndex={-1}
                className={`${questionGap} focus:outline-hidden`}
              >
                <QuestionPrompt
                  text={displayQuestion.text}
                  blankCount={currentQuestion.blankCount}
                  light={light}
                  className={headingText}
                  audio={promptAudio}
                  questionId={currentQuestion.id}
                  audioViewsUsed={promptAudioViews}
                  onAudioView={recordPromptAudioView}
                />
              </div>
            )}

            {/* Answer area */}
            {!isStudentPaced && !sectionLocked && saveError && (
              <SaveErrorBanner message={saveError} />
            )}
            {sectionLocked && sectionState ? (
              <div className="space-y-4">
                <SectionCapNotice
                  progress={sectionState}
                  light={light}
                  canClear={isStudentPaced && !timeLocked}
                />
                {saveError && <SaveErrorBanner message={saveError} />}
                {isStudentPaced &&
                  !quizDone &&
                  (currentIndex < effectiveTotalQuestions - 1 ? (
                    <Button
                      {...tourAttr('student.quiz.next')}
                      type="button"
                      onClick={handleNext}
                      textCase="sentence"
                      size="lg"
                      shape="xl"
                      fullWidth
                    >
                      {t('quizSections.next', 'Next')}
                    </Button>
                  ) : (
                    <Button
                      {...tourAttr('student.quiz.submit')}
                      type="button"
                      onClick={() => void handleSubmitAndAdvance('', true)}
                      disabled={submitting}
                      textCase="sentence"
                      size="lg"
                      shape="xl"
                      fullWidth
                    >
                      {reviewOn
                        ? t('quizReview.reviewLink', 'Review')
                        : t('quizSections.submit', 'Submit quiz')}
                    </Button>
                  ))}
              </div>
            ) : (
              <>
                {recordingConfig && (
                  <div
                    className={
                      whiteboardConfig
                        ? 'flex flex-1 flex-col gap-3'
                        : 'space-y-4'
                    }
                  >
                    {whiteboardConfig ? (
                      // The capture stays mounted under the gate so a live take survives rotation.
                      <div
                        className={`relative flex flex-1 flex-col ${
                          whiteboardGated ? 'min-h-64' : ''
                        }`}
                      >
                        <div
                          inert={whiteboardGated}
                          className="flex flex-1 flex-col"
                        >
                          <WhiteboardResponseCapture
                            key={currentQuestion.id}
                            config={whiteboardConfig}
                            takesCommitted={committedTakes}
                            noticeAckedAt={noticeAckedAt}
                            onAcknowledgeNotice={onAcknowledgeNotice}
                            noticeRequired={noticeRequired}
                            onCommit={(take) =>
                              onCommitWhiteboard
                                ? onCommitWhiteboard(
                                    currentQuestion.id,
                                    take,
                                    localizedStrings ? activeLocale : undefined
                                  )
                                : Promise.resolve()
                            }
                            onRetryUpload={
                              retryableWhiteboardArtifacts.length > 0
                                ? async () => {
                                    for (const artifact of retryableWhiteboardArtifacts)
                                      await onRetryRecordingUpload(
                                        currentQuestion.id,
                                        artifact
                                      );
                                  }
                                : undefined
                            }
                            onPrepExpired={handleRecordingPrepExpired}
                            latestArtifacts={latestTakeArtifacts}
                            slotClosed={recordingSlotClosed}
                            recovery={takeRecovery}
                          />
                        </div>
                        {whiteboardGated && <RotateDeviceGate overlay />}
                      </div>
                    ) : (
                      <AudioResponseCapture
                        key={currentQuestion.id}
                        config={recordingConfig}
                        takesCommitted={committedTakes}
                        noticeAckedAt={noticeAckedAt}
                        onAcknowledgeNotice={onAcknowledgeNotice}
                        noticeRequired={noticeRequired}
                        onCommit={(take) =>
                          onCommitRecording(
                            currentQuestion.id,
                            take,
                            localizedStrings ? activeLocale : undefined
                          )
                        }
                        onRetryUpload={
                          latestRecordingArtifact &&
                          canRetryRecordingUpload(latestRecordingArtifact.id)
                            ? () =>
                                onRetryRecordingUpload(
                                  currentQuestion.id,
                                  latestRecordingArtifact
                                )
                            : undefined
                        }
                        latestArtifact={latestRecordingArtifact}
                        light={light}
                        slotClosed={recordingSlotClosed}
                        onPrepExpired={handleRecordingPrepExpired}
                        onCaptureUnavailable={handleRecordingCaptureUnavailable}
                        recovery={takeRecovery}
                      />
                    )}
                    {isStudentPaced && (
                      <div className="space-y-3">
                        {currentIndex >= effectiveTotalQuestions - 1 &&
                          saveError && <SaveErrorBanner message={saveError} />}
                        <div className="flex items-center justify-end gap-3">
                          {handBesideNext && raiseHandButton && (
                            <div className="mr-auto">{raiseHandButton}</div>
                          )}
                          <Button
                            {...tourAttr('student.quiz.next')}
                            type="button"
                            onClick={
                              currentIndex >= effectiveTotalQuestions - 1
                                ? () => void handleRecordingSubmit()
                                : handleNext
                            }
                            textCase="sentence"
                            size="lg"
                            shape="xl"
                          >
                            {currentIndex >= effectiveTotalQuestions - 1
                              ? saveError
                                ? t('quizStudent.nav.retrySubmit')
                                : reviewOn
                                  ? t('quizReview.reviewLink', 'Review')
                                  : t('quizMediaResponse.capture.submitQuiz')
                              : t('quizMediaResponse.capture.nextQuestion')}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {!recordingConfig &&
                  (currentQuestion.type === 'MC' ||
                    currentQuestion.type === 'MA') && (
                    <AnswerImageReloadArea
                      resetKey={currentQuestion.id}
                      light={light}
                    >
                      <div className="space-y-3 flex-1">
                        {isMultiAnswer && (
                          <p
                            id={`ma-hint-${currentQuestion.id}`}
                            className={`text-sm font-semibold ${light ? 'text-slate-500' : 'text-slate-300'}`}
                          >
                            {t('quizStudent.answer.chooseAll')}
                          </p>
                        )}
                        {options.map((opt) => {
                          // Self-paced revisits stay editable, so the highlight tracks
                          // the live cache value. When locked, fall back to the
                          // post-submit `selectedAnswer` indicator; timer auto-submit
                          // never sets selectedAnswer, so degrade to liveAnswer so the
                          // student can still see which option was submitted from
                          // their cached pick.
                          const isLocked = choiceLocked;
                          const lockedRef = selectedAnswer ?? liveAnswer;
                          const isSelected = multiPicked
                            ? multiPicked.has(opt)
                            : isLocked
                              ? toDisplayAnswer(
                                  currentQuestion,
                                  activeLocale,
                                  lockedRef ?? ''
                                ) === opt
                              : toDisplayAnswer(
                                  currentQuestion,
                                  activeLocale,
                                  liveAnswer ?? ''
                                ) === opt;
                          let cls =
                            'w-full text-left px-5 py-4 rounded-2xl border-2 text-sm font-medium transition-all ';
                          const canonicalOpt = toCanonicalAnswer(
                            currentQuestion,
                            activeLocale,
                            opt
                          );
                          const isCrossedOut =
                            crossOutOn &&
                            crossedOut.isCrossedOut(
                              currentQuestion.id,
                              canonicalOpt
                            );
                          if (!isLocked) {
                            cls += isSelected
                              ? mcSelectedCls
                              : isCrossedOut
                                ? mcCrossedOutCls
                                : mcUnselectedCls;
                          } else {
                            cls += isSelected
                              ? 'border-emerald-500 bg-emerald-500/20 text-emerald-400'
                              : 'border-slate-700 bg-slate-800/50 text-slate-500 cursor-default';
                          }
                          const pick = () => {
                            if (isLocked) return;
                            // Choosing a crossed-out option brings it back.
                            if (isCrossedOut)
                              crossedOut.restore(
                                currentQuestion.id,
                                canonicalOpt
                              );
                            if (multiPicked) toggleMultiOption(opt);
                            else
                              setCacheForCurrent(
                                toCanonicalAnswer(
                                  currentQuestion,
                                  activeLocale,
                                  opt
                                )
                              );
                          };
                          // MA rows are checkboxes: a box glyph and checkbox semantics.
                          const multiProps = multiPicked
                            ? {
                                role: 'checkbox' as const,
                                'aria-checked': isSelected,
                                'aria-describedby': `ma-hint-${currentQuestion.id}`,
                              }
                            : {};
                          // Same index in every locale, since `options` only swaps the strings.
                          const choiceImage =
                            currentQuestion.choiceImages?.length ===
                            options.length
                              ? currentQuestion.choiceImages[
                                  options.indexOf(opt)
                                ]
                              : '';
                          // Same number the read-aloud says: the session's order, not this student's shuffle.
                          const sessionIndex =
                            session.publicQuestions
                              ?.find((q) => q.id === currentQuestion.id)
                              ?.choices?.indexOf(canonicalOpt) ?? -1;
                          const pictureNumber =
                            (sessionIndex >= 0
                              ? sessionIndex
                              : options.indexOf(opt)) + 1;
                          const pictureName = pictureOnlyName(
                            t,
                            currentQuestion,
                            canonicalOpt,
                            choiceImage,
                            pictureNumber
                          );
                          const picture = choiceImage ? (
                            <AnswerImage src={choiceImage} />
                          ) : null;
                          const shownText = pictureName ? (
                            <span className="sr-only">{pictureName}</span>
                          ) : (
                            <MathText text={opt} />
                          );
                          const content = multiPicked ? (
                            <span className="flex items-center gap-3">
                              <span
                                aria-hidden="true"
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 ${
                                  isSelected
                                    ? 'border-current bg-current'
                                    : 'border-current opacity-60'
                                }`}
                              >
                                {isSelected && (
                                  <Check
                                    className={`h-3.5 w-3.5 ${light ? 'text-white' : 'text-slate-900'}`}
                                    strokeWidth={3}
                                  />
                                )}
                              </span>
                              {picture}
                              <span
                                className={`min-w-0 wrap-break-word ${isCrossedOut ? 'line-through decoration-2' : ''}`}
                              >
                                {shownText}
                              </span>
                            </span>
                          ) : picture ? (
                            <span className="flex items-center gap-3">
                              {picture}
                              <span
                                className={`min-w-0 wrap-break-word ${isCrossedOut ? 'line-through decoration-2' : ''}`}
                              >
                                {shownText}
                              </span>
                            </span>
                          ) : isCrossedOut ? (
                            <span className="line-through decoration-2">
                              <MathText text={opt} />
                            </span>
                          ) : (
                            <MathText text={opt} />
                          );
                          const crossOutLabel = isCrossedOut && (
                            <span className="sr-only">
                              {' '}
                              {t('quizCrossOut.crossedOut', '(crossed out)')}
                            </span>
                          );
                          const shownIndex = options.indexOf(opt) + 1;
                          // A picked option can't be crossed out; picking a crossed-out one restores it.
                          const crossOutButton = crossOutOn && !isLocked && (
                            <CrossOutChoiceButton
                              n={shownIndex}
                              crossedOut={isCrossedOut}
                              light={light}
                              disabled={submitting || isSelected}
                              onToggle={() =>
                                crossedOut.toggle(
                                  currentQuestion.id,
                                  canonicalOpt
                                )
                              }
                              className="self-center"
                            />
                          );
                          if (!readAloudOn && !crossOutOn && !choiceImage) {
                            return (
                              <button
                                key={opt}
                                type="button"
                                {...multiProps}
                                {...tourFieldAttr(
                                  'student.quiz.choice',
                                  'quiz-student',
                                  `row-${options.indexOf(opt) + 1}`
                                )}
                                onClick={pick}
                                disabled={isLocked || submitting}
                                className={cls}
                              >
                                {content}
                              </button>
                            );
                          }
                          // D2: speaker beside the row, never inside the answer button.
                          const choicePart = readAloudOn
                            ? readAloud.choicePart(opt)
                            : null;
                          return (
                            <div
                              key={opt}
                              className={`flex items-stretch gap-2 rounded-2xl transition-colors ${highlightClass(choicePart, readAloud.highlightedPart)}`}
                            >
                              <button
                                type="button"
                                {...multiProps}
                                {...tourFieldAttr(
                                  'student.quiz.choice',
                                  'quiz-student',
                                  `row-${options.indexOf(opt) + 1}`
                                )}
                                onClick={pick}
                                disabled={isLocked || submitting}
                                className={`${cls} flex-1`}
                              >
                                {content}
                                {crossOutLabel}
                              </button>
                              {choiceImage && (
                                <AnswerImageZoomButton
                                  src={choiceImage}
                                  label={pictureName ?? opt}
                                  className="self-center"
                                />
                              )}
                              {choicePart && (
                                <ReadAloudButton
                                  label={t('quizReadAloud.readChoice', {
                                    defaultValue: 'Read choice {{n}} aloud',
                                    n: shownIndex,
                                  })}
                                  status={readAloud.statusOf(choicePart)}
                                  onClick={() => readAloud.play(choicePart)}
                                  onStop={readAloud.stop}
                                  className="self-center"
                                />
                              )}
                              {crossOutButton}
                            </div>
                          );
                        })}

                        <div className="animate-in fade-in slide-in-from-bottom-2 space-y-3">
                          {isStudentPaced ? (
                            submitted &&
                            currentIndex >= effectiveTotalQuestions - 1 &&
                            (!reviewOn || quizDone) ? (
                              <SuccessPill light={light}>
                                {t('quizStudent.common.quizComplete')}
                              </SuccessPill>
                            ) : submitted &&
                              (timeLocked ||
                                autoSubmitTriggeredFor ===
                                  currentQuestion.id) ? (
                              // Timeout-auto-submit fallback: timer expired without an
                              // answer; give the student a way to advance. Only fires for
                              // questions the timer actually ran out on, not back-nav
                              // revisits (which keep the editable NEXT button below).
                              <Button
                                {...tourAttr('student.quiz.next')}
                                onClick={handleNext}
                                type="button"
                                textCase="sentence"
                                size="lg"
                                shape="xl"
                                fullWidth
                              >
                                {reviewOn && atLastStep
                                  ? reviewLabel
                                  : t('quizStudent.nav.nextQuestion')}{' '}
                                <ArrowRight className="w-5 h-5" />
                              </Button>
                            ) : (
                              <>
                                {saveError && (
                                  <SaveErrorBanner message={saveError} />
                                )}
                                <Button
                                  {...tourAttr('student.quiz.submit-answer')}
                                  onClick={() =>
                                    advanceOrSkip(submittableAnswer ?? '')
                                  }
                                  disabled={submitting}
                                  type="button"
                                  textCase="sentence"
                                  size="lg"
                                  shape="xl"
                                  fullWidth
                                >
                                  {submitting ? (
                                    <Loader2 className="w-5 h-5 animate-spin" />
                                  ) : atLastStep ? (
                                    <>
                                      {saveError
                                        ? t('quizStudent.nav.retrySubmit')
                                        : finishLabel}{' '}
                                      <CheckCircle2 className="w-5 h-5" />
                                    </>
                                  ) : (
                                    <>
                                      {saveError
                                        ? t('quizStudent.nav.retry')
                                        : t('quizStudent.nav.next')}{' '}
                                      <ArrowRight className="w-5 h-5" />
                                    </>
                                  )}
                                </Button>
                              </>
                            )
                          ) : !submitted ? (
                            <button
                              {...tourAttr('student.quiz.submit-answer')}
                              onClick={() =>
                                submittableAnswer &&
                                void handleSubmit(submittableAnswer)
                              }
                              disabled={!submittableAnswer || submitting}
                              className="w-full py-4 bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-bold rounded-2xl flex items-center justify-center gap-2 transition-colors"
                            >
                              {submitting ? (
                                <Loader2 className="w-5 h-5 animate-spin" />
                              ) : (
                                t('quizStudent.nav.submitAnswer')
                              )}
                            </button>
                          ) : (
                            <div className="space-y-3">
                              <AnswerFeedbackBanner
                                feedback={answerFeedback}
                                revealedAnswer={revealedAnswer}
                                pictures={publicImageOnlyPictures(
                                  currentQuestion
                                )}
                                speedBonus={speedBonusEarned}
                                streakCount={streakCount}
                                streakEnabled={streakBonusOn}
                              />
                              <SuccessPill light={light}>
                                {currentIndex < effectiveTotalQuestions - 1
                                  ? t('quizStudent.common.waitingForTeacher')
                                  : t('quizStudent.common.quizComplete')}
                              </SuccessPill>
                            </div>
                          )}
                        </div>
                      </div>
                    </AnswerImageReloadArea>
                  )}

                {!recordingConfig && currentQuestion.type === 'FIB' && (
                  <div
                    className="space-y-4 flex-1"
                    onFocusCapture={(e) => {
                      const blanks = Array.from(
                        e.currentTarget.querySelectorAll('input')
                      );
                      const index = blanks.indexOf(
                        e.target as HTMLInputElement
                      );
                      if (index >= 0)
                        lastBlankRef.current = {
                          qid: currentQuestion.id,
                          index,
                        };
                    }}
                  >
                    <AccentKeysArea
                      accents={
                        hasChoiceBlanks(currentQuestion)
                          ? undefined
                          : accentKeys
                      }
                      disabled={answerLocked}
                      light={light}
                    >
                      {hasChoiceBlanks(currentQuestion) ? (
                        <FibChoiceBlanksInput
                          key={currentQuestion.id}
                          question={currentQuestion}
                          value={liveAnswer ?? ''}
                          onChange={setCacheForCurrent}
                          disabled={answerLocked}
                          light={light}
                        />
                      ) : (currentQuestion.blankCount ?? 0) >= 2 ? (
                        <FibMultiBlankInput
                          key={
                            mathKeyboardOn ? mathSeedKey : currentQuestion.id
                          }
                          count={currentQuestion.blankCount ?? 0}
                          value={liveAnswer ?? ''}
                          onChange={setCacheForCurrent}
                          disabled={answerLocked}
                          light={light}
                          inputClassName={fibInputCls}
                          math={mathKeyboardOn}
                          dictation={dictation}
                          onEnter={() => {
                            const cleaned = cleanBlankAnswer(
                              submittableAnswer ?? ''
                            );
                            if (!cleaned) return;
                            if (isStudentPaced) {
                              void handleSubmitAndAdvance(cleaned);
                            } else if (!submitted) {
                              void handleSubmit(cleaned);
                            }
                          }}
                        />
                      ) : mathKeyboardOn ? (
                        <React.Suspense fallback={null}>
                          <MathAnswerField
                            key={mathSeedKey}
                            value={liveAnswer ?? ''}
                            onChange={(plain) => setCacheForCurrent(plain)}
                            disabled={answerLocked}
                            ariaLabel={t('quizStudent.answer.label')}
                            className={fibInputCls}
                            onEnter={() => {
                              const trimmed = cleanBlankAnswer(
                                submittableAnswer ?? ''
                              );
                              if (!trimmed) return;
                              if (isStudentPaced) {
                                void handleSubmitAndAdvance(trimmed);
                              } else if (!submitted) {
                                void handleSubmit(trimmed);
                              }
                            }}
                          />
                        </React.Suspense>
                      ) : (
                        <div
                          className="flex items-center gap-3"
                          {...{ [FIB_ROW_ATTR]: '' }}
                        >
                          <input
                            {...tourAttr('student.quiz.short-answer')}
                            type="text"
                            value={liveAnswer ?? ''}
                            onChange={(e) => setCacheForCurrent(e.target.value)}
                            disabled={answerLocked}
                            placeholder={t('quizStudent.answer.placeholder')}
                            className={`w-full min-w-0 px-5 py-4 border-2 rounded-2xl text-base focus:outline-hidden focus:ring-0 disabled:opacity-50 ${fibInputCls}`}
                            onKeyDown={(e) => {
                              if (e.key !== 'Enter') return;
                              const trimmed = cleanBlankAnswer(
                                submittableAnswer ?? ''
                              );
                              if (!trimmed) return;
                              if (isStudentPaced) {
                                void handleSubmitAndAdvance(trimmed);
                              } else if (!submitted) {
                                void handleSubmit(trimmed);
                              }
                            }}
                          />
                          {dictation && (
                            <FibDictateMic
                              key={currentQuestion.id}
                              dictation={dictation}
                              onPhrase={setCacheForCurrent}
                              disabled={answerLocked}
                              light={light}
                            />
                          )}
                        </div>
                      )}
                    </AccentKeysArea>
                    <div className="animate-in fade-in slide-in-from-bottom-2 space-y-3">
                      {isStudentPaced ? (
                        submitted &&
                        currentIndex >= effectiveTotalQuestions - 1 &&
                        (!reviewOn || quizDone) ? (
                          <SuccessPill light={light}>
                            {t('quizStudent.common.quizComplete')}
                          </SuccessPill>
                        ) : submitted &&
                          (timeLocked ||
                            autoSubmitTriggeredFor === currentQuestion.id) ? (
                          <Button
                            {...tourAttr('student.quiz.next')}
                            onClick={handleNext}
                            type="button"
                            textCase="sentence"
                            size="lg"
                            shape="xl"
                            fullWidth
                          >
                            {reviewOn && atLastStep
                              ? reviewLabel
                              : t('quizStudent.nav.nextQuestion')}{' '}
                            <ArrowRight className="w-5 h-5" />
                          </Button>
                        ) : (
                          <>
                            {saveError && (
                              <SaveErrorBanner message={saveError} />
                            )}
                            <Button
                              {...tourAttr('student.quiz.submit-answer')}
                              onClick={() =>
                                advanceOrSkip(
                                  cleanBlankAnswer(submittableAnswer ?? '')
                                )
                              }
                              disabled={submitting}
                              type="button"
                              textCase="sentence"
                              size="lg"
                              shape="xl"
                              fullWidth
                            >
                              {submitting ? (
                                <Loader2 className="w-5 h-5 animate-spin" />
                              ) : atLastStep ? (
                                <>
                                  {saveError
                                    ? t('quizStudent.nav.retrySubmit')
                                    : finishLabel}{' '}
                                  <CheckCircle2 className="w-5 h-5" />
                                </>
                              ) : (
                                <>
                                  {saveError
                                    ? t('quizStudent.nav.retry')
                                    : t('quizStudent.nav.next')}{' '}
                                  <ArrowRight className="w-5 h-5" />
                                </>
                              )}
                            </Button>
                          </>
                        )
                      ) : !submitted ? (
                        <button
                          {...tourAttr('student.quiz.submit-answer')}
                          onClick={() =>
                            cleanBlankAnswer(submittableAnswer ?? '') &&
                            void handleSubmit(
                              cleanBlankAnswer(submittableAnswer ?? '')
                            )
                          }
                          disabled={
                            !cleanBlankAnswer(submittableAnswer ?? '') ||
                            submitting
                          }
                          className="w-full py-4 bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-bold rounded-2xl flex items-center justify-center gap-2 transition-colors"
                        >
                          {submitting ? (
                            <Loader2 className="w-5 h-5 animate-spin" />
                          ) : (
                            t('quizStudent.nav.submitAnswer')
                          )}
                        </button>
                      ) : (
                        <div className="space-y-3">
                          <AnswerFeedbackBanner
                            feedback={answerFeedback}
                            revealedAnswer={revealedAnswer}
                            pictures={publicImageOnlyPictures(currentQuestion)}
                            speedBonus={speedBonusEarned}
                            streakCount={streakCount}
                            streakEnabled={streakBonusOn}
                          />
                          <SuccessPill light={light}>
                            {currentIndex < effectiveTotalQuestions - 1
                              ? t('quizStudent.common.waitingForTeacher')
                              : t('quizStudent.common.quizComplete')}
                          </SuccessPill>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {!recordingConfig &&
                  (currentQuestion.type === 'Matching' ||
                    currentQuestion.type === 'Ordering') && (
                    <StructuredQuestionInput
                      key={`${currentQuestion.id}:${activeLocale ?? 'en'}${watchRev}`}
                      orderingList={session.orderingList === true}
                      shuffleSeed={studentShuffleSeed}
                      question={displayQuestion}
                      submitted={submitted}
                      isAutoSubmitted={
                        timeLocked ||
                        autoSubmitTriggeredFor === currentQuestion.id
                      }
                      savedAnswer={toDisplayAnswer(
                        currentQuestion,
                        activeLocale,
                        liveAnswer ?? ''
                      )}
                      onSubmit={(displayed) =>
                        void handleSubmit(
                          toCanonicalAnswer(
                            currentQuestion,
                            activeLocale,
                            displayed
                          )
                        )
                      }
                      onSkip={
                        draftLocked
                          ? undefined
                          : () => void handleSubmitAndAdvance('', true)
                      }
                      onSubmitAndAdvance={(displayed) =>
                        void handleSubmitAndAdvance(
                          toCanonicalAnswer(
                            currentQuestion,
                            activeLocale,
                            displayed
                          )
                        )
                      }
                      onAnswerChange={(displayed) => {
                        // Everything past this line is the English canonical value.
                        const answer = toCanonicalAnswer(
                          currentQuestion,
                          activeLocale,
                          displayed
                        );
                        // The input remounts per question (keyed by id) and its mount
                        // effect re-emits the seeded answer. Skip the write when the
                        // emitted value already matches the cached value: a back-nav
                        // remount would otherwise mark the question touched (freezing
                        // out the seed-from-server refresh) and churn the autosave /
                        // pollute the history log for a no-op overwrite. Genuine
                        // placements differ from the cache and fall through.
                        if (
                          currentAnswerRef.current.qid === currentQid &&
                          currentAnswerRef.current.value === answer
                        )
                          return;
                        // Push the live placement into the cache; the autosave
                        // effect picks it up and debounces the Firestore write.
                        setCacheForCurrent(answer);
                      }}
                      submitting={submitting}
                      isStudentPaced={isStudentPaced}
                      isLastQuestion={atLastStep}
                      finishLabel={finishLabel}
                      reviewPending={reviewOn && !quizDone}
                      onNext={handleNext}
                      saveError={saveError}
                      readAloud={readAloudOn ? readAloud.items : undefined}
                    />
                  )}

                {!recordingConfig &&
                  isFreeResponseType(currentQuestion.type) && (
                    <div className="space-y-4">
                      {displayQuestion.rubricSnapshot &&
                        !currentQuestion.rubricHidden && (
                          <CollapsibleRubric
                            rubric={displayQuestion.rubricSnapshot}
                            light={light}
                          />
                        )}
                      {answerOnPaper ? (
                        <div
                          className={`border rounded-2xl flex items-center gap-3 px-5 py-6 ${editorFallbackCls}`}
                        >
                          <PencilLine className="w-6 h-6 shrink-0 text-brand-blue-primary" />
                          <p
                            className={`text-base font-bold ${light ? 'text-brand-blue-dark' : 'text-slate-100'}`}
                          >
                            {t(
                              'quizPaperWritten.writeOnSheet',
                              'Write your answer on your paper response sheet.'
                            )}
                          </p>
                        </div>
                      ) : (
                        <AccentKeysArea
                          accents={accentKeys}
                          disabled={answerLocked}
                          light={light}
                        >
                          <React.Suspense
                            fallback={
                              <div
                                className={`h-48 border rounded-2xl flex items-center justify-center ${editorFallbackCls}`}
                              >
                                <Loader2 className="w-5 h-5 animate-spin text-slate-500" />
                              </div>
                            }
                          >
                            <WrittenResponseEditor
                              // The editor seeds its `innerHTML` once on mount (caret
                              // preservation), so we encode a "recovered text needs
                              // injecting" boolean in the questionKey. A page refresh
                              // mid-essay first mounts with value='' (cache empty,
                              // saved null); when the Firestore snapshot arrives the
                              // seed-from-server block recovery-seeds the cache, the key
                              // flips from `…:init` → `…:seeded`, and the editor
                              // remounts with the recovered text. Without this, the
                              // student stares at a blank editor while React state
                              // already holds the recovered value.
                              //
                              // Keyed on `seededQuestionsRef` (Firestore-sourced seeds)
                              // rather than general cache presence: a student's own first
                              // keystroke also populates `answerCache`, and keying on that
                              // remounted the editor mid-type, stealing focus and the caret.
                              questionKey={`${currentQuestion.id}:${
                                // eslint-disable-next-line react-hooks/refs -- seeded set keys the editor remount
                                seededQuestionsRef.current.has(
                                  currentQuestion.id
                                )
                                  ? 'seeded'
                                  : 'init'
                              }${watchRev}`}
                              value={liveAnswer ?? ''}
                              onChange={(html) => setCacheForCurrent(html)}
                              placeholder={displayQuestion.placeholder}
                              minWords={currentQuestion.minWords}
                              maxWords={currentQuestion.maxWords}
                              enforceWordLimit={
                                currentQuestion.enforceWordLimit
                              }
                              spellCheck={currentQuestion.noSpellCheck !== true}
                              disabled={answerLocked}
                              blockClipboard={blockCopyPaste}
                              light={light}
                              mathEnabled={mathKeyboardOn}
                              dictation={dictation}
                              ref={quoteEditorRef}
                            />
                          </React.Suspense>
                        </AccentKeysArea>
                      )}

                      {/*
            Sticky CTA: the editor can grow up to ~70vh tall, so without
            `sticky bottom-0` the Submit button rides below the fold and
            students miss it.
          */}
                      <div
                        className={`animate-in fade-in slide-in-from-bottom-2 space-y-3 sticky bottom-0 z-10 backdrop-blur-xs pt-3 pb-2 -mx-2 px-2 rounded-xl ${stickyCtaBg}`}
                      >
                        {isStudentPaced ? (
                          submitted &&
                          currentIndex >= effectiveTotalQuestions - 1 &&
                          (!reviewOn || quizDone) ? (
                            <QuizCompleteCard />
                          ) : (
                            <>
                              {saveError && (
                                <SaveErrorBanner message={saveError} />
                              )}
                              {/* Written NEXT stays enabled (only `submitting` gates it)
                      so a student can advance past a blank essay; gating it
                      on the cache like MC/FIB would trap anyone who wants to
                      skip. When the cache HAS a value (typed, seeded, or a
                      deliberate clear) we submit it; when it's unseeded
                      (`submittableAnswer === null`) we advance WITHOUT writing
                      so a fast tap can't clobber a not-yet-loaded saved essay
                      with a blank (see handleSubmitAndAdvance `skipWrite`).
                      An enforced word limit blocks only the final SUBMIT;
                      mid-quiz NEXT advances without writing so the draft
                      (already autosaved) stays editable on return. */}
                              <Button
                                {...tourAttr('student.quiz.submit-answer')}
                                onClick={() =>
                                  void handleSubmitAndAdvance(
                                    submittableAnswer ?? '',
                                    answerOnPaper ||
                                      submittableAnswer === null ||
                                      wordLimitBlocked
                                  )
                                }
                                disabled={
                                  submitting ||
                                  (wordLimitBlocked &&
                                    currentIndex >= effectiveTotalQuestions - 1)
                                }
                                aria-describedby={
                                  writtenLimit?.message &&
                                  currentIndex >= effectiveTotalQuestions - 1
                                    ? 'word-limit-status'
                                    : undefined
                                }
                                type="button"
                                textCase="sentence"
                                size="lg"
                                shape="xl"
                                fullWidth
                              >
                                {submitting ? (
                                  <Loader2 className="w-5 h-5 animate-spin" />
                                ) : atLastStep ? (
                                  <>
                                    {saveError
                                      ? t('quizStudent.nav.retrySubmit')
                                      : finishLabel}{' '}
                                    <CheckCircle2 className="w-5 h-5" />
                                  </>
                                ) : (
                                  <>
                                    {saveError
                                      ? t('quizStudent.nav.retry')
                                      : t('quizStudent.nav.next')}{' '}
                                    <ArrowRight className="w-5 h-5" />
                                  </>
                                )}
                              </Button>
                              {writtenLimit?.message &&
                                currentIndex >= effectiveTotalQuestions - 1 && (
                                  <p
                                    id="word-limit-status"
                                    role="status"
                                    className={`text-sm font-semibold ${light ? 'text-brand-red-primary' : 'text-red-300'}`}
                                  >
                                    {writtenLimit.message}
                                  </p>
                                )}
                            </>
                          )
                        ) : !submitted ? (
                          // Teacher-paced has no self-advance, so (unlike self-paced) we
                          // can safely gate Submit on the cache: disabled while the
                          // editor is unseeded (`submittableAnswer === null`) — never
                          // typed, or the saved answer hasn't echoed yet — so a fast tap
                          // can't write a blank over a not-yet-loaded saved essay. A
                          // deliberate clear (cache holds '') is non-null, so it stays
                          // enabled. The button re-enables once the student types or the
                          // saved answer loads and seeds the cache.
                          <>
                            <button
                              {...tourAttr('student.quiz.submit-answer')}
                              onClick={() =>
                                void handleSubmit(submittableAnswer ?? '')
                              }
                              disabled={
                                submitting ||
                                (submittableAnswer === null &&
                                  !answerOnPaper) ||
                                wordLimitBlocked
                              }
                              aria-describedby={
                                writtenLimit?.message
                                  ? 'word-limit-status'
                                  : undefined
                              }
                              className="w-full py-4 bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-bold rounded-2xl flex items-center justify-center gap-2 transition-colors"
                            >
                              {submitting ? (
                                <Loader2 className="w-5 h-5 animate-spin" />
                              ) : (
                                t('quizStudent.nav.submitResponse')
                              )}
                            </button>
                            {writtenLimit?.message && (
                              <p
                                id="word-limit-status"
                                role="status"
                                className={`text-sm font-semibold ${light ? 'text-brand-red-primary' : 'text-red-300'}`}
                              >
                                {writtenLimit.message}
                              </p>
                            )}
                          </>
                        ) : (
                          <WrittenSubmittedCard
                            isWaiting={
                              currentIndex < effectiveTotalQuestions - 1
                            }
                          />
                        )}
                      </div>
                    </div>
                  )}
              </>
            )}

            {previousAnswer && (
              <PreviousAnswerPanel
                key={currentQuestion.id}
                question={currentQuestion}
                displayQuestion={displayQuestion}
                locale={activeLocale}
                previous={previousAnswer}
                showMarks={session.showPreviousVerdicts === true}
                light={light}
                onCopy={copyPreviousAnswer}
                beside={handBesideNext ? null : raiseHandButton}
              />
            )}

            {/* Raise hand (whiteboard questions show it beside Next to save height) */}
            {raiseHandButton && !handBesideNext && !previousAnswer && (
              <div className="mt-6 flex justify-center">{raiseHandButton}</div>
            )}
          </div>
        </ReviewSwap>
      </div>
    </WordBankFillContext.Provider>
  );
};

// ─── Structured question (Matching / Ordering) ───────────────────────────────

const StructuredQuestionInput: React.FC<{
  question: QuizPublicQuestion;
  submitted: boolean;
  isAutoSubmitted: boolean;
  savedAnswer: string | null;
  onSubmit: (answer: string) => void;
  onSubmitAndAdvance: (answer: string) => void;
  /** Self-paced Next on an unfinished answer; absent when the revisit can't save edits. */
  onSkip?: () => void;
  /**
   * Forwarded to the parent so it can keep a ref to the live partial answer.
   * Timer auto-submit reads from this ref to preserve the student's work
   * when the clock runs out mid-placement.
   */
  onAnswerChange?: (answer: string) => void;
  submitting: boolean;
  isStudentPaced: boolean;
  isLastQuestion: boolean;
  onNext: () => void;
  saveError?: string | null;
  /** Per-item speaker controls (D8); absent when read-aloud is off. */
  readAloud?: ReadAloudItemControls;
  /** Ordering as one drag-to-order list; older sessions without the stamp use slots. */
  orderingList?: boolean;
  /** The student and attempt seed for the word bank order. */
  shuffleSeed?: string;
  /** The last step's label: REVIEW with the review step, else SUBMIT. */
  finishLabel?: string;
  /** Review step on and the attempt not yet submitted: never show the complete state. */
  reviewPending?: boolean;
}> = ({
  question,
  submitted,
  isAutoSubmitted,
  savedAnswer,
  onSubmit,
  onSubmitAndAdvance,
  onSkip,
  onAnswerChange,
  submitting,
  isStudentPaced,
  isLastQuestion,
  onNext,
  saveError,
  readAloud,
  orderingList,
  shuffleSeed,
  finishLabel,
  reviewPending = false,
}) => {
  const { t } = useTranslation();
  const finishText = finishLabel ?? t('quizStudent.nav.submit');
  const isMatching = question.type === 'Matching';
  const isList = !isMatching && orderingList === true;

  // Items come from the pre-computed public question fields — no correctAnswer needed
  const leftItems: string[] = isMatching
    ? (question.matchingLeft ?? [])
    : (question.orderingItems ?? []);

  // Live serialized answer driven by the structured input components below.
  // `canSubmit` derives from this string: every term/slot must be filled
  // (the structured inputs emit blank segments — `term:` or `||` — when a
  // zone is empty, so we check for any blank token).
  // One-list Ordering starts complete, so an untouched list submits the order shown.
  const [listStart] = useState<number[]>(() =>
    isList ? startingOrder(leftItems, savedAnswer) : []
  );
  const [initialAnswer] = useState<string>(() =>
    isList ? listStart.map((i) => leftItems[i]).join('|') : (savedAnswer ?? '')
  );
  const [currentAnswer, setCurrentAnswer] = useState<string>(initialAnswer);
  const answerToSubmit =
    isList && !orderFromSaved(leftItems, currentAnswer)
      ? listStart.map((i) => leftItems[i]).join('|')
      : currentAnswer;

  // Mirror every change up to the parent ref so timer auto-submit can
  // capture partial placements. We can't use the inline setter (the parent
  // stores the value in a useRef, not state) so an explicit propagation
  // call is required.
  const handleAnswerChange = (answer: string) => {
    setCurrentAnswer(answer);
    onAnswerChange?.(answer);
  };

  // Seed the parent with the starting answer so timer auto-submit and autosave keep untouched work.
  useEffect(() => {
    if (initialAnswer) onAnswerChange?.(initialAnswer);
    // Intentionally only on mount — the child component's onChange covers
    // every subsequent update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const canSubmit = useMemo(() => {
    if (!answerToSubmit) return false;
    const segments = answerToSubmit.split('|');
    if (isMatching) {
      if (segments.length !== leftItems.length) return false;
      return segments.every((s) => {
        const sep = s.indexOf(':');
        return sep >= 0 && s.slice(sep + 1).length > 0;
      });
    }
    return (
      segments.length === leftItems.length &&
      segments.every((s) => s.length > 0)
    );
  }, [answerToSubmit, isMatching, leftItems.length]);

  const handleSubmitStructured = () => {
    if (isStudentPaced) {
      if (canSubmit) onSubmitAndAdvance(answerToSubmit);
      else onSkip?.();
    } else {
      onSubmit(answerToSubmit);
    }
  };

  // Self-paced revisits stay editable. We only switch out of the form for
  // (a) the post-completion "Quiz complete!" placeholder on the last
  // question, or (b) the timeout fallback when the timer auto-submitted
  // without an answer.
  const showEditableForm = isStudentPaced
    ? !(submitted && isLastQuestion && !reviewPending) &&
      !(submitted && isAutoSubmitted)
    : !submitted;

  return (
    <div className="space-y-4">
      {showEditableForm ? (
        <>
          {isMatching ? (
            <MatchingResponseInput
              question={question}
              shuffleSeed={shuffleSeed}
              savedAnswer={savedAnswer}
              onChange={handleAnswerChange}
              disabled={submitting}
              light={isStudentPaced}
              readAloud={readAloud}
            />
          ) : isList ? (
            <OrderingListInput
              question={question}
              initialOrder={listStart}
              onChange={handleAnswerChange}
              disabled={submitting}
              light={isStudentPaced}
              readAloud={readAloud}
            />
          ) : (
            <OrderingResponseInput
              question={question}
              shuffleSeed={shuffleSeed}
              savedAnswer={savedAnswer}
              onChange={handleAnswerChange}
              disabled={submitting}
              light={isStudentPaced}
              readAloud={readAloud}
            />
          )}

          {isStudentPaced && saveError && (
            <SaveErrorBanner message={saveError} />
          )}
          <button
            {...tourAttr('student.quiz.submit-answer')}
            onClick={handleSubmitStructured}
            disabled={(!canSubmit && !(isStudentPaced && onSkip)) || submitting}
            className={`w-full py-4 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-2xl flex items-center justify-center gap-2 transition-all ${
              isStudentPaced
                ? 'bg-brand-blue-primary hover:bg-brand-blue-dark font-black shadow-lg active:scale-95'
                : 'bg-violet-600 hover:bg-violet-500'
            }`}
          >
            {submitting ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : isStudentPaced ? (
              isLastQuestion ? (
                <>
                  {saveError ? t('quizStudent.nav.retrySubmit') : finishText}{' '}
                  <CheckCircle2 className="w-5 h-5" />
                </>
              ) : (
                <>
                  {saveError
                    ? t('quizStudent.nav.retry')
                    : t('quizStudent.nav.next')}{' '}
                  <ArrowRight className="w-5 h-5" />
                </>
              )
            ) : (
              t('quizStudent.nav.submitAnswer')
            )}
          </button>
        </>
      ) : (
        <div className="animate-in fade-in slide-in-from-bottom-2">
          {isStudentPaced &&
          isAutoSubmitted &&
          (reviewPending || !isLastQuestion) ? (
            // Timeout-auto-submit fallback for self-paced: timer expired
            // without an answer; give the student a way to advance.
            <Button
              {...tourAttr('student.quiz.next')}
              onClick={onNext}
              type="button"
              textCase="sentence"
              size="lg"
              shape="xl"
              fullWidth
            >
              {reviewPending && isLastQuestion
                ? finishText
                : t('quizStudent.nav.nextQuestion')}{' '}
              <ArrowRight className="w-5 h-5" />
            </Button>
          ) : (
            <SuccessPill light={isStudentPaced}>
              {!isLastQuestion
                ? t('quizStudent.common.waitingForTeacher')
                : t('quizStudent.common.quizComplete')}
            </SuccessPill>
          )}
        </div>
      )}
    </div>
  );
};

// ─── Save-error banner (self-paced retry affordance) ────────────────────────

const SaveErrorBanner: React.FC<{ message: string }> = ({ message }) => (
  <div
    role="alert"
    className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm flex items-center gap-2"
  >
    <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
    <span>{message}</span>
  </div>
);

// ─── Written-response post-submit cards ──────────────────────────────────────
//
// Reused in two places: between essay questions (waiting state) and after
// the final question lands (`isWaiting=false`). The "Back to my
// assignments" CTA is what stops students from feeling stranded on the
// submitted screen with no way out.

const WrittenSubmittedCard: React.FC<{ isWaiting: boolean }> = ({
  isWaiting,
}) => {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      <SuccessPill light={false}>
        {isWaiting
          ? t('quizStudent.common.waitingForTeacher')
          : t('quizStudent.common.responseSubmitted')}
      </SuccessPill>
      {!isWaiting && <ReturnToAssignmentsButton />}
    </div>
  );
};

const QuizCompleteCard: React.FC = () => {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      <SuccessPill light>{t('quizStudent.common.quizComplete')}</SuccessPill>
      <ReturnToAssignmentsButton />
    </div>
  );
};

/**
 * Inline CTA used after submission. `variant="card"` matches the existing
 * full-width pill that sits inside the answer card on the active quiz
 * screen; `variant="standalone"` is a compact pill sized to its label —
 * used on the full-screen `QuizSubmittedWaitScreen` so it doesn't stretch
 * edge-to-edge.
 */
const ReturnToAssignmentsButton: React.FC<{
  variant?: 'card' | 'standalone';
}> = ({ variant = 'card' }) => {
  const { t } = useTranslation();
  return (
    <button
      {...tourAttr('student.quiz.back-to-list')}
      type="button"
      onClick={() => {
        window.location.assign('/my-assignments');
      }}
      className={
        variant === 'standalone'
          ? 'inline-flex items-center gap-2 px-5 py-2.5 bg-brand-blue-primary hover:bg-brand-blue-dark text-white text-sm font-bold rounded-full transition-colors'
          : 'w-full py-3 bg-brand-blue-primary hover:bg-brand-blue-dark text-white font-bold rounded-2xl flex items-center justify-center gap-2 transition-colors shadow-xs shadow-brand-blue-primary/20'
      }
    >
      {t('quizStudent.common.backToAssignments')}{' '}
      <ArrowRight className="w-4 h-4" />
    </button>
  );
};

const ReloadButton: React.FC<{ dark?: boolean }> = ({ dark = false }) => {
  const { t } = useTranslation();
  return (
    <button
      {...tourAttr('student.quiz.reload')}
      type="button"
      onClick={() => window.location.reload()}
      className={`inline-flex min-h-[44px] items-center px-5 py-2.5 text-sm font-bold rounded-full transition-colors ${
        dark
          ? 'bg-white text-slate-900 hover:bg-slate-100'
          : 'bg-brand-blue-primary text-white hover:bg-brand-blue-dark'
      }`}
    >
      {t('quizSubmit.tryAgain')}
    </button>
  );
};

// ─── Answer feedback banner ──────────────────────────────────────────────────

const AnswerFeedbackBanner: React.FC<{
  feedback: 'correct' | 'incorrect' | null;
  revealedAnswer: string | null;
  pictures?: ReturnType<typeof publicImageOnlyPictures>;
  speedBonus: number | null;
  streakCount: number;
  streakEnabled?: boolean;
}> = ({
  feedback,
  revealedAnswer,
  pictures,
  speedBonus,
  streakCount,
  streakEnabled,
}) => {
  const { t } = useTranslation();
  if (!feedback && !speedBonus && !(streakEnabled && streakCount >= 2))
    return null;

  return (
    <div className="space-y-2 animate-in fade-in slide-in-from-bottom-2">
      {feedback === 'correct' && (
        <div className="p-3 bg-emerald-500/20 border border-emerald-500/40 rounded-2xl flex items-center gap-3">
          <Check className="w-6 h-6 text-emerald-400 shrink-0" />
          <p className="text-emerald-300 font-bold text-sm">
            {t('quizStudent.feedback.correct')}
          </p>
        </div>
      )}
      {feedback === 'incorrect' && (
        <div className="p-3 bg-red-500/20 border border-red-500/40 rounded-2xl">
          <div className="flex items-center gap-3">
            <XIcon className="w-6 h-6 text-red-400 shrink-0" />
            <p className="text-red-300 font-bold text-sm">
              {t('quizStudent.feedback.incorrect')}
            </p>
          </div>
          {revealedAnswer && (
            <p className="text-slate-400 text-xs mt-2 ml-9">
              {t('quizStudent.feedback.correctAnswer')}{' '}
              <span className="text-emerald-400 font-semibold">
                {pictures ? (
                  <AnswerPictureText
                    text={revealedAnswer}
                    pictures={pictures}
                  />
                ) : (
                  <MathText text={revealedAnswer} />
                )}
              </span>
            </p>
          )}
        </div>
      )}
      {speedBonus !== null && speedBonus > 0 && (
        <div className="flex items-center gap-2 text-amber-400">
          <Zap className="w-4 h-4" />
          <span className="text-xs font-bold">
            {t('quizStudent.feedback.speedBonus', { n: speedBonus })}
          </span>
        </div>
      )}
      {streakEnabled && streakCount >= 2 && (
        <div className="flex items-center gap-2 text-orange-400">
          <Flame className="w-4 h-4" />
          <span className="text-xs font-bold">
            {t('quizStudent.feedback.streak', {
              n: streakCount,
              multiplier: streakCount >= 3 ? '2x' : '1.5x',
            })}
          </span>
        </div>
      )}
    </div>
  );
};

// ─── Results screen ───────────────────────────────────────────────────────────

// ─── Review phase (between-question leaderboard / answer review) ────────────

const ReviewPhase: React.FC<{
  session: QuizSession;
  currentQuestion: QuizPublicQuestion;
  myResponse: ReturnType<typeof useQuizSessionStudent>['myResponse'];
  /** Served-subset denominator (M17 C3, §3a-F); defaults to the session total. */
  totalQuestions?: number;
  /** The accommodation language this student was served, when any. */
  servedLocale?: string;
}> = ({
  session,
  currentQuestion,
  myResponse,
  totalQuestions,
  servedLocale,
}) => {
  const { t } = useTranslation();
  const reviewGame = isReviewGame(session);
  const gamificationEnabled = reviewGame && isGamificationActive(session);
  const revealed = session.revealedAnswers?.[currentQuestion.id];
  const myAnswer = myResponse?.answers.find(
    (a) => a.questionId === currentQuestion.id
  );

  // A translated FIB has no client-side key; only the teacher's flag is trustworthy.
  const localizedFib =
    currentQuestion.type === 'FIB' &&
    serveLocalizedQuestion(currentQuestion, servedLocale) !== null;

  let isCorrect: boolean | null = null;
  if (localizedFib) {
    isCorrect =
      typeof myAnswer?.isCorrect === 'boolean' ? myAnswer.isCorrect : null;
  } else if (myAnswer && revealed) {
    isCorrect = revealMatches(currentQuestion.type, myAnswer.answer, revealed);
  }

  return (
    <div className="h-screen h-dvh overflow-y-auto bg-slate-900">
      <div className="min-h-full flex flex-col items-center justify-center p-6 text-center">
        {/* Question recap */}
        <p className="text-slate-400 text-xs uppercase tracking-widest mb-3">
          {t('quizStudent.review.progress', {
            current: session.currentQuestionIndex + 1,
            total: totalQuestions ?? session.totalQuestions,
          })}
        </p>
        <h2 className="text-lg font-bold text-white mb-6 leading-snug max-w-md whitespace-pre-line">
          <PromptText
            text={
              currentQuestion.text.trim()
                ? currentQuestion.text
                : t('quizQuestionAudio.label', 'Audio question')
            }
          />
        </h2>

        {/* Correct answer */}
        {revealed && (
          <div className="p-4 bg-emerald-500/15 border border-emerald-500/30 rounded-2xl mb-4 max-w-sm w-full">
            <p className="text-emerald-400 font-bold text-sm">
              <Check className="w-4 h-4 inline-block mr-1 -mt-0.5" />
              <MathText
                text={revealedForDisplay(currentQuestion.type, revealed)}
              />
            </p>
          </div>
        )}

        {/* Student's result */}
        {reviewGame && isCorrect !== null && (
          <div
            className={`text-lg font-black mb-6 ${isCorrect ? 'text-emerald-400' : 'text-red-400'}`}
          >
            {isCorrect ? (
              <>
                <CheckCircle2 className="w-5 h-5 inline-block mr-1 -mt-0.5" />{' '}
                {t('quizStudent.review.right')}
              </>
            ) : (
              <>
                <XIcon className="w-5 h-5 inline-block mr-1 -mt-0.5" />{' '}
                {t('quizStudent.review.wrong')}
              </>
            )}
          </div>
        )}

        {gamificationEnabled && session.liveLeaderboard ? (
          <div className="w-full flex flex-col items-center gap-4">
            <StudentLeaderboard
              entries={session.liveLeaderboard}
              myPin={myResponse?.pin ?? ''}
              myStudentUid={myResponse?.studentUid}
              scoreSuffix={getScoreSuffix(session)}
            />
            <div className="flex items-center gap-2 text-slate-500 text-sm">
              <Loader2 className="w-4 h-4 animate-spin" />
              {t('quizStudent.review.waiting')}
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-slate-500 text-sm">
            <Loader2 className="w-4 h-4 animate-spin" />
            {t('quizStudent.review.waiting')}
          </div>
        )}
      </div>
    </div>
  );
};

export const ResultsScreen: React.FC<{
  session: QuizSession;
  myResponse: ReturnType<typeof useQuizSessionStudent>['myResponse'];
  answeredCount: number;
  totalQuestions: number;
  pin: string;
  /** Auth uid — used by `StudentLeaderboard` to highlight the SSO student's row. */
  myStudentUid?: string;
  /** Forwarded to PublishedScoreReview — see QuizStudentAppProps. */
  embedded?: boolean;
  watermarkNameOverride?: string;
  /** This student's pointer override (M17 C3) — served-subset denominators. */
  override?: StudentOverride;
  /** This attempt's bank draw; wins over `override.questionIds` when set. */
  drawIds?: string[];
}> = ({
  session,
  myResponse,
  answeredCount,
  totalQuestions,
  pin,
  myStudentUid,
  embedded = false,
  watermarkNameOverride,
  override,
  drawIds,
}) => {
  const { t } = useTranslation();
  const published = resolveResultsVisibility(session, myResponse);
  const showReview = published.visibility !== 'none' && !!myResponse;

  if (showReview) {
    return (
      <PublishedScoreReview
        session={session}
        myResponse={myResponse}
        visibility={published.visibility}
        revealedAnswers={published.revealedAnswers}
        revealedRubricExamples={published.revealedRubricExamples}
        revealedRubrics={published.revealedRubrics}
        revealedExplanations={published.revealedExplanations}
        publishedAt={published.publishedAt}
        protection={published.protection}
        pin={pin}
        embedded={embedded}
        watermarkNameOverride={watermarkNameOverride}
        override={override}
        drawIds={drawIds}
      />
    );
  }

  const light = isBrandSubmitScreen(session, pin);
  return (
    <div
      className={`relative h-screen h-dvh overflow-y-auto ${light ? 'bg-slate-50' : 'bg-slate-900'}`}
    >
      {light && <StudentBrandBackdrop fixed={false} />}
      <div className="relative min-h-full flex flex-col items-center justify-center p-6 text-center">
        {isReviewGame(session) ? (
          <Trophy
            className="w-16 h-16 text-amber-400 mb-6"
            aria-hidden="true"
          />
        ) : (
          light && <SubmittedMark light />
        )}
        <h1
          className={`text-3xl font-black mb-2 ${light ? 'text-slate-800' : 'text-white'}`}
        >
          {t('quizStudent.results.complete')}
        </h1>
        <p
          className={`text-sm mb-8 ${light ? 'text-slate-500' : 'text-slate-400'}`}
        >
          {pin ? (
            <>
              {t('quizStudent.results.greatJobPin')}{' '}
              <span
                className={`font-mono font-bold ${light ? 'text-slate-800' : 'text-white'}`}
              >
                {pin}
              </span>
              !
            </>
          ) : (
            t('quizStudent.results.greatJob')
          )}
        </p>

        <AnsweredCountCard
          light={light}
          answeredCount={answeredCount}
          total={totalQuestions}
          className="mb-8"
          size="lg"
        />

        <p className="text-slate-500 text-sm max-w-xs">
          {t('quizStudent.results.submitted')}
        </p>

        {isGamificationActive(session) &&
          isReviewGame(session) &&
          session.liveLeaderboard && (
            <div className="mt-8 w-full flex justify-center">
              <StudentLeaderboard
                entries={session.liveLeaderboard}
                myPin={pin}
                myStudentUid={myStudentUid}
                scoreSuffix={getScoreSuffix(session)}
                light={light}
              />
            </div>
          )}
      </div>
    </div>
  );
};

// ─── Published-score review ──────────────────────────────────────────────────
//
// Rendered on the post-end results screen when the teacher has flipped
// `scoreVisibility` on the session via the archive's "Publish Scores" kebab
// action. The three modes are progressive disclosure:
//
//   - score-only: top card with the percentage + correct/total tally.
//   - score-and-responses: above + per-question rows showing each of the
//     student's answers tagged correct (green) or incorrect (red), but
//     never the canonical correct answer.
//   - score-responses-and-answers: above + the canonical correct answer
//     under each row, from the student's own response (older publishes:
//     `session.revealedAnswers`), resolved by `resolveResultsVisibility`.
//
// All data the screen needs already lives on `myResponse` (score + each
// answer's `isCorrect`) and `session` (publicQuestions, revealedAnswers).
// We deliberately don't recompute correctness client-side — the teacher's
// publish step is the only writer for those fields, so a stale-cache
// student device can't manufacture a "correct" badge that isn't on the
// authoritative response doc.

export const PublishedScoreReview: React.FC<{
  session: QuizSession;
  myResponse: NonNullable<
    ReturnType<typeof useQuizSessionStudent>['myResponse']
  >;
  visibility: NonNullable<QuizSession['scoreVisibility']>;
  /** Answer key for this student; falls back to the legacy session copy. */
  revealedAnswers?: Record<string, string>;
  /** Scoring-guide example responses, published with the answer key. */
  revealedRubricExamples?: RevealedRubricExamples;
  /** Full rubrics the teacher hid while answering, published with responses. */
  revealedRubrics?: RevealedRubrics;
  /** Explanations published with the answer key when Show explanations is on. */
  revealedExplanations?: RevealedExplanations;
  /** Publish time for the watermark; falls back to the session's. */
  publishedAt?: number;
  /** This student's results protection; falls back to the session's. */
  protection?: ResultsProtection;
  pin: string;
  /**
   * Inside the Classroom add-on iframe: on tab-warning lockout, render an
   * in-iframe "see your teacher" screen instead of redirecting to the
   * standalone /my-assignments page (which the partitioned iframe can't host).
   */
  embedded?: boolean;
  /**
   * Watermark label for the nameless Classroom SSO session. Falls back to the
   * auth displayName / PIN / "Student" when unset (standalone routes).
   */
  watermarkNameOverride?: string;
  /** This student's pointer override (M17 C3) — served-subset denominators. */
  override?: StudentOverride;
  /** This attempt's bank draw; wins over `override.questionIds` when set. */
  drawIds?: string[];
  /** Test seam for the handwriting crop callable. */
  loadPaperCrop?: GetPaperWrittenCropCall;
  /** Test seam for the scanned page callable. */
  loadPaperPage?: GetPaperPageCall;
  /** Attempts left and Try again, while the student can submit again. */
  attemptsNote?: React.ReactNode;
}> = ({
  session,
  myResponse: liveResponse,
  visibility,
  revealedAnswers: liveRevealedAnswers,
  revealedRubricExamples,
  revealedRubrics,
  revealedExplanations,
  publishedAt: publishedAtProp,
  protection: protectionProp,
  pin,
  embedded = false,
  watermarkNameOverride,
  override,
  drawIds: liveDrawIds,
  loadPaperCrop,
  loadPaperPage,
  attemptsNote,
}) => {
  const protection = protectionProp ?? session.protection;
  const { t } = useTranslation();
  const liveAttemptN = liveResponse.completedAttempts ?? 0;
  const { attempts: myAttempts, finalScore } = useMyQuizAttempts(
    session.id,
    liveResponse._responseKey,
    // A grade saved on the latest attempt changes its score and can change the Final score.
    liveAttemptN >= 2
      ? `${liveAttemptN}:${visibility}:${liveResponse.score ?? ''}:${Object.keys(liveResponse.grading ?? {}).length}`
      : null
  );
  const [pickedAttempt, setPickedAttempt] = useState<number | null>(null);
  const picked = myAttempts.find((a) => a.n === pickedAttempt) ?? null;
  const myResponse = picked
    ? myAttemptAsResponse(liveResponse, picked)
    : liveResponse;
  const drawIds = picked ? picked.servedQuestionIds : liveDrawIds;
  // An earlier attempt had its own random numbers and answers.
  const pickedCalcKey =
    picked && liveResponse._responseKey
      ? calcAttemptKey(liveResponse._responseKey, {
          joinedAt: liveResponse.joinedAt,
          status: 'completed',
          completedAttempts: picked.n,
        })
      : null;
  const revealedAnswers = pickedCalcKey
    ? withAttemptCalcAnswers(
        liveRevealedAnswers ?? session.revealedAnswers,
        session.publicQuestions,
        picked?.calcAnswers
      )
    : liveRevealedAnswers;
  // Points lead, as on the score card; percent only when an attempt has no point total.
  const attemptLabel = (
    n: number,
    score: number | null | undefined,
    points: { earned: number; possible: number } | null | undefined
  ) =>
    points
      ? `${n} · ${formatScorePoints(points.earned)}/${formatScorePoints(points.possible)}`
      : typeof score === 'number'
        ? `${n} · ${score}%`
        : String(n);
  const attemptOptions =
    myAttempts.length > 0
      ? [
          ...myAttempts.map((a) => ({
            n: a.n,
            label: attemptLabel(a.n, a.score, a.points),
          })),
          {
            n: null,
            label: attemptLabel(
              Math.max(liveAttemptN, myAttempts[myAttempts.length - 1].n + 1),
              liveResponse.score,
              publishedScorePoints(liveResponse)
            ),
          },
        ]
      : [];
  // Async / self-paced assignments (e.g. a Google Classroom attachment) review
  // their results on a LIGHT surface — matching the add-on + brand spec; a LIVE
  // teacher-paced quiz that has ended keeps the dark, immersive treatment.
  const light = session.sessionMode === 'student';
  const pageBg = light
    ? 'bg-linear-to-b from-white to-slate-100'
    : 'bg-slate-900';
  const headingText = light ? 'text-slate-900' : 'text-white';
  const subtleText = light ? 'text-slate-500' : 'text-slate-400';
  const faintText = light ? 'text-slate-400' : 'text-slate-500';
  const prepText = light ? 'text-slate-600' : 'text-slate-300';
  const scoreCardCls = light
    ? 'border-slate-200 bg-white shadow-xs shadow-slate-900/5'
    : 'border-slate-700 bg-slate-800';
  const answerCardBase = light ? 'bg-white' : 'bg-slate-800/60';
  const neutralBorder = light ? 'border-slate-200' : 'border-slate-700';
  const correctBorder = light ? 'border-emerald-300' : 'border-emerald-500/40';
  const incorrectBorder = light ? 'border-red-300' : 'border-red-500/40';
  const numBadgeCls = light
    ? 'bg-slate-100 text-slate-600'
    : 'bg-slate-700 text-slate-200';
  const qTextCls = light ? 'text-slate-900' : 'text-slate-100';
  const answerCorrectText = light ? 'text-emerald-700' : 'text-emerald-300';
  const answerIncorrectText = light ? 'text-red-600' : 'text-red-300';
  const partialText = light ? 'text-amber-700' : 'text-amber-300';
  const answerNeutralText = light ? 'text-slate-700' : 'text-slate-200';
  const trophyCls = light ? 'text-amber-500' : 'text-amber-400';
  // Trophy belongs to Review games only; Quiz is an assessment.
  const showTrophy = isReviewGame(session);
  const checkIconCls = light ? 'text-emerald-600' : 'text-emerald-400';
  const xIconCls = light ? 'text-red-500' : 'text-red-400';

  const showResponses =
    visibility === 'score-and-responses' ||
    visibility === 'score-responses-and-answers';
  const showAnswers = visibility === 'score-responses-and-answers';
  const showChoiceList = session.recapAllOptions === true;
  const answerPoints = session.answerPoints === true;

  const scorePercent =
    typeof myResponse.score === 'number' ? myResponse.score : null;
  // An earlier attempt's points come from the attempt list, and only when they make its percent.
  const scorePoints = picked
    ? picked.points &&
      typeof picked.score === 'number' &&
      Math.round((picked.points.earned / picked.points.possible) * 100) ===
        picked.score
      ? picked.points
      : null
    : publishedScorePoints(myResponse);
  // Per-question correctness counts come straight off the authoritative
  // response — no client-side grading. Defensive default: a published
  // assignment with all-undefined `isCorrect` reads as 0 correct rather
  // than crashing.
  const answerById = new Map<string, (typeof myResponse.answers)[number]>();
  for (const a of myResponse.answers) {
    answerById.set(a.questionId, a);
  }
  // "Fully correct" only makes sense for auto-graded types. Counting an
  // essay or short-answer against this tally produces a misleading "0 of
  // 1 fully correct" beneath a 70% score for partial-credit work. Count
  // and label against auto-graded questions only; suppress the line
  // entirely when the quiz has no auto-graded questions at all. Restricted
  // to the served subset (M17 §3a-F) — an unmodified question the student
  // was never served must not count toward this denominator.
  const modificationLevel = servedLevelOf(myResponse, override);
  const wordingLevel =
    session.sessionMode === 'student' ? modificationLevel : 0;
  const publicQuestions = (
    drawIds
      ? orderServedQuestions(session.publicQuestions ?? [], drawIds)
      : serveQuestionSubset(
          session.publicQuestions ?? [],
          override?.questionIds
        )
  ).map((q) =>
    // The published rubric is already this student's version, so it goes on last.
    applyRevealedRubric(
      applyModifiedRubric(
        applyStudentVersion(
          applyModifiedWording(
            pickedCalcKey && q.calcUnfilled
              ? fillCalcPublicQuestion(q.calcUnfilled, pickedCalcKey)
              : q,
            wordingLevel
          ),
          session.sessionMode === 'student'
            ? override?.studentVersions
            : undefined
        ),
        modificationLevel
      ),
      revealedRubrics?.[q.id]
    )
  );
  const publicQuestionIndex = new Map(
    publicQuestions.map((question, index) => [question.id, index])
  );
  const reviewGroups =
    session.showLearningTargets === true
      ? groupQuestionsByTargets(publicQuestions)
      : [
          {
            key: 'all',
            targets: [],
            questions: publicQuestions,
          },
        ];
  // Nothing tagged means one "Other questions" group over everything — a
  // heading that labels the whole list as leftovers. Drop it in that case.
  const hasTargetGroups = reviewGroups.some(
    (group) => group.targets.length > 0
  );
  const autoGradedQuestionIds = new Set(
    publicQuestions.filter((q) => !isFreeResponseType(q.type)).map((q) => q.id)
  );
  const autoGradedCount = autoGradedQuestionIds.size;
  const correctCount = myResponse.answers.filter(
    (a) => autoGradedQuestionIds.has(a.questionId) && a.isCorrect === true
  ).length;
  // A score-on-submit result below the responses level carries no right/wrong to count.
  const hasVerdicts = myResponse.answers.some(
    (a) => typeof a.isCorrect === 'boolean'
  );
  // A written answer with no grade entry is still owed a teacher grade, so any
  // score shown here is provisional (M12 decision 8 / RR-06). Detected from the
  // student's own response — no answer key is exposed to this view.
  const writtenQuestionsById = new Map(
    publicQuestions
      .filter((q) => isFreeResponseType(q.type))
      .map((q) => [q.id, q] as const)
  );
  // An extra answer in a choose-N section is not scored, so it is never owed a grade.
  const notChosen = new Set(notChosenQuestionIds(myResponse, session.sections));
  const awaitingGrade = myResponse.answers.some((a) => {
    const q = writtenQuestionsById.get(a.questionId);
    return (
      q !== undefined &&
      !notChosen.has(a.questionId) &&
      isWrittenAnswerAwaitingGrade(
        q,
        a.answer ?? '',
        myResponse.grading?.[a.questionId],
        a.paperTranscript
      )
    );
  });

  // A committed recording with no grade entry is still owed a teacher grade,
  // so the score is provisional whether or not the student presses play.
  // Interim rule until Brief 3.4's per-slot GradeResult lands.
  const mediaEnabled = session.mediaResponseEnabled === true;
  const recordingAwaitingGrade =
    mediaEnabled &&
    hasUngradedRecording(
      myResponse.answers,
      myResponse.grading,
      publicQuestions.map((q) => q.id).filter((id) => !notChosen.has(id)),
      myResponse.artifactArchive
    );

  const writtenMode = session.writtenReturnMode ?? DEFAULT_WRITTEN_RETURN_MODE;
  // Client mirror of the callable's D38 check, so a denied request is never sent.
  const mayRequestCrop = showResponses && writtenMode !== 'typed' && !picked;
  // The server also checks the teacher's flag; a refusal hides the section.
  const keptPages =
    mayRequestCrop && myResponse._responseKey
      ? keptPageRefs(
          myResponse,
          myResponse._responseKey,
          (myResponse.paperPages ?? [])
            .map((a) => paperPageNumberOf(a.id))
            .filter((n): n is number => n !== null)
            .sort((a, b) => a - b)
        ).map((ref) => ({ page: ref.page, artifactId: ref.artifact.id }))
      : [];
  const paperReviewFor = (
    ans: (typeof myResponse.answers)[number] | undefined,
    questionNumber: number
  ): WrittenAnswerPaperProps | undefined => {
    if (!ans || !isPaperWrittenAnswer(ans)) return undefined;
    const view = paperWrittenView(ans, null, writtenMode);
    const key = myResponse._responseKey;
    return {
      view,
      mode: writtenMode,
      crop:
        mayRequestCrop && view.showCrop && view.crop && key
          ? {
              sessionId: session.id,
              responseKey: key,
              questionId: ans.questionId,
              artifactId: view.crop.id,
              questionNumber,
              ...(loadPaperCrop ? { loadCrop: loadPaperCrop } : {}),
            }
          : undefined,
    };
  };

  // Watermark overlay — rendered above content via fixed positioning, below
  // any future modal dialogs (z-50, well below `Z_INDEX.modal`/`Z_INDEX.toast`
  // from `config/zIndex.ts`). Strictly decorative + pointer-events-none, so
  // it doesn't interfere with scrolling, focus, or selection beneath it.
  // Student name is best-effort (see useWatermarkStudentName); it deters shared
  // screenshots, it does not authenticate.
  const watermarkEnabled = protection?.watermarkEnabled === true;
  // When the session has no `scorePublishedAt` (legacy or mid-publish), fall
  // back to a per-mount snapshot of `Date.now()`. `useState(fn)` runs `fn`
  // exactly once at mount, giving us a stable timestamp without calling
  // `Date.now()` in render (which would violate react-hooks/purity). The
  // listener will swap in the real publish time on its next snapshot.
  const [fallbackPublishedAt] = useState(() => Date.now());
  const publishedAt =
    publishedAtProp ?? session.scorePublishedAt ?? fallbackPublishedAt;
  // The Classroom add-on and LTI pass a roster name as the override.
  const watermarkStudentName = useWatermarkStudentName(
    watermarkNameOverride,
    pin
  );

  // ─── Tab-switch warning protection ─────────────────────────────────────────
  // Listens for visibility/focus loss; each return increments the warning
  // counter on the response doc and (at threshold) flips `resultsLockedOut`
  // true. The modal pops only when the count goes UP while the student is
  // viewing this page — we seed `shownForCount` from the persisted value at
  // mount so a stale count from a previous session doesn't auto-pop the modal
  // on first render. Lockout flips trigger a redirect to /my-assignments,
  // where the row will render in its locked state.
  const tabWarningEnabled = protection?.tabWarningEnabled === true;
  const threshold = protection?.tabWarningThreshold ?? 3;
  const currentWarnings = myResponse.resultsTabWarnings ?? 0;
  const lockedOut = myResponse.resultsLockedOut === true;

  const [shownForCount, setShownForCount] = useState(() => currentWarnings);
  const modalOpen =
    tabWarningEnabled && currentWarnings > shownForCount && !lockedOut;

  // `myResponse._responseKey` is the Firestore doc id, populated at read time
  // by the session-student listener (see `useQuizSession.ts` L1065). The path
  // mirrors how the response listener constructs its doc ref.
  const responseKey = myResponse._responseKey;
  useResultsTabWarnings({
    enabled: tabWarningEnabled && Boolean(responseKey),
    threshold,
    currentWarnings,
    lockedOut,
    responseDocPath: responseKey
      ? `quiz_sessions/${session.id}/responses/${responseKey}`
      : '',
  });

  // Lockout → redirect. The MyAssignments page will show the locked card.
  // We set the saved filter to 'completed' first so the student lands on the
  // tab that actually contains the locked row (active-tab would hide it).
  // No react-router in this app — match the existing `window.location.assign`
  // pattern used by `ReturnToAssignmentsButton`.
  //
  // Skipped when `embedded`: inside the Classroom add-on iframe, navigating to
  // the standalone /my-assignments page would load it INSIDE the partitioned
  // iframe (it expects the /student/login SSO lifecycle, not the add-on
  // handshake). Instead the render below short-circuits to an in-iframe locked
  // screen.
  useEffect(() => {
    if (!lockedOut || embedded) return;
    try {
      window.sessionStorage.setItem('sb_my_assignments_filter', 'completed');
    } catch {
      // sessionStorage may be disabled (privacy mode); the page will just
      // open on its default filter, which is fine.
    }
    window.location.assign('/my-assignments');
  }, [lockedOut, embedded]);

  // In-iframe lockout screen for the Classroom add-on. Mirrors the locked-card
  // messaging from /my-assignments but stays inside the iframe. Pure terminal
  // state — no results are rendered once locked.
  if (lockedOut && embedded) {
    return (
      <div className={`h-screen h-dvh overflow-y-auto ${pageBg}`}>
        <div className="min-h-full flex flex-col items-center justify-center gap-4 p-6 text-center">
          <ShieldAlert
            className={`h-12 w-12 ${light ? 'text-amber-500' : 'text-amber-400'}`}
            aria-hidden="true"
          />
          <h1 className={`text-2xl font-black ${headingText}`}>
            {t('quizStudent.results.lockedTitle')}
          </h1>
          <p className={`max-w-sm text-sm ${subtleText}`}>
            {t('quizStudent.results.lockedBody')}
          </p>
        </div>
      </div>
    );
  }

  // Per-question cards dominate this view (snapshot + teacher
  // annotations + score + comment block), so the container is sized
  // generously — written-response reviews benefit much more from
  // horizontal room than from a tight prose column. The annotation
  // engine inside each card handles its own internal line lengths.
  // `overflow-x-hidden` is the same horizontal-scroll backstop the
  // active-quiz screen uses — see comment there for why.
  return (
    <div
      className={`h-screen h-dvh overflow-y-auto overflow-x-hidden px-4 py-8 sm:px-6 sm:py-12 ${pageBg}`}
    >
      {watermarkEnabled && (
        <ResultsWatermark
          studentName={watermarkStudentName}
          publishedAt={publishedAt}
          light={light}
        />
      )}
      <ResultsTabWarningModal
        open={modalOpen}
        warningCount={currentWarnings}
        threshold={threshold}
        onDismiss={() => setShownForCount(currentWarnings)}
      />
      <div className="mx-auto w-full max-w-6xl">
        <header className="mb-6 flex flex-col items-center text-center">
          {showTrophy && (
            <Trophy
              className={`mb-4 h-12 w-12 ${trophyCls}`}
              aria-hidden="true"
            />
          )}
          <h1 className={`text-2xl font-black sm:text-3xl ${headingText}`}>
            {t('quizStudent.results.title')}
          </h1>
          <p className={`mt-1 text-sm ${subtleText}`}>
            {localizedQuizTitle(session, override?.language)}
          </p>
          {pin && (
            <p className={`mt-1 text-xs ${faintText}`}>
              {t('quizStudent.common.pin')}{' '}
              <span className={`font-mono ${prepText}`}>{pin}</span>
            </p>
          )}
        </header>

        {finalScore && (
          <div className="mb-3 text-center">
            <p className={`text-lg font-bold tabular-nums ${headingText}`}>
              {t('quizStudent.results.finalScore', {
                score: finalScore.score,
              })}
            </p>
            <p className={`text-sm ${subtleText}`}>
              {finalScore.policy === 'highest'
                ? t('quizStudent.results.finalHighest')
                : t('quizStudent.results.finalAverage')}
            </p>
          </div>
        )}

        {attemptOptions.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center justify-center gap-2">
            <span className={`text-sm font-semibold ${prepText}`}>
              {t('quizStudent.results.attempt')}
            </span>
            <div
              role="group"
              aria-label={t('quizStudent.results.attempt')}
              className={`inline-flex overflow-hidden rounded-lg border ${neutralBorder}`}
            >
              {attemptOptions.map((opt, i) => {
                const on = opt.n === (picked?.n ?? null);
                return (
                  <button
                    {...tourFieldAttr(
                      'student.quiz.results-attempt',
                      'quiz-student',
                      `row-${i + 1}`
                    )}
                    key={opt.n ?? 'current'}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setPickedAttempt(opt.n)}
                    className={`px-3 py-1.5 text-sm font-semibold transition-colors ${
                      i > 0 ? `border-l ${neutralBorder}` : ''
                    } ${
                      on
                        ? light
                          ? 'bg-brand-blue-lighter text-brand-blue-dark'
                          : 'bg-slate-600 text-white'
                        : light
                          ? 'bg-white text-slate-600 hover:text-slate-900'
                          : 'bg-slate-800 text-slate-300 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Score card — present at every visibility level. */}
        <section
          className={`mb-6 rounded-2xl border p-6 text-center ${scoreCardCls}`}
        >
          {scorePercent !== null ? (
            <>
              {scorePoints ? (
                <>
                  <p
                    className={`text-5xl font-black tabular-nums sm:text-6xl ${headingText}`}
                  >
                    <span className="sr-only">
                      {t('quizStudent.results.pointsOf', {
                        earned: formatScorePoints(scorePoints.earned),
                        possible: formatScorePoints(scorePoints.possible),
                      })}
                    </span>
                    <span aria-hidden="true">
                      {formatScorePoints(scorePoints.earned)}
                      <span className={prepText}>
                        {' / '}
                        {formatScorePoints(scorePoints.possible)}
                      </span>
                    </span>
                  </p>
                  <p
                    className={`mt-2 text-xl font-bold tabular-nums ${prepText}`}
                  >
                    {scorePercent}%
                  </p>
                </>
              ) : (
                <p className={`text-5xl font-black sm:text-6xl ${headingText}`}>
                  {scorePercent}%
                </p>
              )}
              {/* Per-question tally counts only fully-correct answers, so
                  it can lag the percentage on quizzes that award partial
                  credit (Matching/Ordering with `allowPartialCredit`) or
                  use non-1 point values — and it doesn't apply at all to
                  written-response questions where "fully correct" is a
                  category error. Hide the line on essay-only quizzes; on
                  mixed quizzes it counts only the auto-graded subset. */}
              {!scorePoints &&
                autoGradedCount > 0 &&
                (picked ? !!picked.answers : hasVerdicts) && (
                  <p className={`mt-2 text-sm ${subtleText}`}>
                    {t('quizStudent.results.fullyCorrect', {
                      correct: correctCount,
                      total: autoGradedCount,
                    })}
                  </p>
                )}
              {(awaitingGrade || recordingAwaitingGrade) && (
                <p
                  className={`mt-2 text-sm font-semibold ${
                    light ? 'text-amber-700' : 'text-amber-300'
                  }`}
                >
                  {t('quizMediaResponse.playback.provisionalScore')}
                </p>
              )}
            </>
          ) : (
            <p className={`text-sm ${prepText}`}>
              {awaitingGrade
                ? t('quizStudent.results.writtenPending')
                : recordingAwaitingGrade
                  ? t('quizMediaResponse.playback.provisionalScore')
                  : t('quizMediaResponse.playback.scorePending')}
            </p>
          )}
        </section>

        {attemptsNote && <div className="mb-4">{attemptsNote}</div>}

        {showResponses && (
          <section>
            <h2
              className={`mb-3 text-xs font-bold uppercase tracking-[0.14em] ${subtleText}`}
            >
              {t('quizStudent.results.yourAnswers')}
            </h2>
            <div className="flex flex-col gap-3">
              {reviewGroups.map((group) => (
                <div key={group.key} className="flex flex-col gap-3">
                  {session.showLearningTargets === true && hasTargetGroups && (
                    <div
                      className={`flex flex-wrap items-center gap-1.5 rounded-xl border px-3 py-2 ${
                        light
                          ? 'border-sky-200 bg-sky-50 text-sky-900'
                          : 'border-sky-500/30 bg-sky-500/10 text-sky-200'
                      }`}
                    >
                      <ListChecks className="h-4 w-4 shrink-0" aria-hidden />
                      {group.targets.length > 0 ? (
                        group.targets.map((target) => (
                          <span
                            key={target.id}
                            title={
                              target.code
                                ? `${target.code} — ${target.label}`
                                : target.label
                            }
                            className={`max-w-full truncate rounded-full border px-2 py-0.5 text-xs font-bold ${
                              light
                                ? 'border-sky-200 bg-white'
                                : 'border-sky-400/30 bg-slate-900/30'
                            }`}
                          >
                            {target.code
                              ? `${target.code} · ${target.label}`
                              : target.label}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs font-bold">
                          {t('quizStudent.results.otherQuestions')}
                        </span>
                      )}
                    </div>
                  )}
                  {group.questions.map((q) => {
                    const idx = publicQuestionIndex.get(q.id) ?? 0;
                    const ans = answerById.get(q.id);
                    const studentAnswer = ans?.answer ?? '';
                    // Recap follows the accommodation language, with no toggle (§4.6).
                    const recapStrings = serveLocalizedQuestion(
                      q,
                      override?.language
                    );
                    const recapLocale = recapStrings
                      ? override?.language
                      : undefined;
                    const recapQuestion = applyLocalizedStrings(
                      q,
                      recapStrings
                    );
                    const isWritten = isFreeResponseType(q.type);
                    const writtenGrade = isWritten
                      ? myResponse.grading?.[q.id]
                      : undefined;
                    const slotGrade = myResponse.grading?.[q.id];
                    // Written-response questions don't have a binary
                    // right/wrong outcome — a 7/10 essay is partial credit,
                    // not "incorrect". Suppress the red-X / red-border
                    // treatment entirely for written types. A full-credit
                    // essay still shows the ✓ as a positive ack, but never
                    // a red mark for anything below 100%.
                    const writtenMaxPoints = q.points ?? 1;
                    const writtenIsCorrect =
                      writtenGrade != null &&
                      writtenMaxPoints > 0 &&
                      writtenGrade.pointsAwarded === writtenMaxPoints;
                    const isCorrect = isWritten
                      ? writtenIsCorrect
                      : ans?.isCorrect === true;
                    // Points per auto-graded question; written answers show their own score.
                    const earned = ans?.earnedPoints;
                    const possible = ans?.possiblePoints;
                    const questionPoints =
                      answerPoints &&
                      showResponses &&
                      !isWritten &&
                      typeof earned === 'number' &&
                      typeof possible === 'number' &&
                      possible > 0
                        ? { earned, possible }
                        : null;
                    const isPartial =
                      !isCorrect &&
                      questionPoints !== null &&
                      questionPoints.earned > 0;
                    const isIncorrect = isWritten
                      ? false
                      : ans?.isCorrect === false && !isPartial;
                    const correctAnswer = (revealedAnswers ??
                      session.revealedAnswers)?.[q.id];
                    // A recorded answer IS the response; "no response" would lie.
                    const hasRecordedTake =
                      mediaEnabled &&
                      !!responseKey &&
                      (selectPlaybackTake(
                        myResponse.answers,
                        q.id,
                        'primary',
                        undefined,
                        myResponse.artifactArchive
                      ) !== null ||
                        selectWhiteboardTake(
                          myResponse.answers,
                          q.id,
                          'primary',
                          undefined,
                          myResponse.artifactArchive
                        ) !== null);
                    return (
                      <article
                        key={q.id}
                        className={`rounded-xl border p-4 ${answerCardBase} ${
                          isCorrect
                            ? correctBorder
                            : isIncorrect
                              ? incorrectBorder
                              : neutralBorder
                        }`}
                      >
                        <header className="mb-2 flex items-start gap-2">
                          <span
                            className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold ${numBadgeCls}`}
                          >
                            {idx + 1}
                          </span>
                          <p
                            className={`flex-1 min-w-0 wrap-break-word whitespace-pre-line text-sm font-semibold ${qTextCls}`}
                          >
                            {promptLabel(recapQuestion)}
                          </p>
                          {questionPoints && (
                            <span
                              className={`shrink-0 font-mono text-xs font-bold ${
                                isCorrect
                                  ? answerCorrectText
                                  : isPartial
                                    ? partialText
                                    : answerIncorrectText
                              }`}
                            >
                              {formatScorePoints(questionPoints.earned)} /{' '}
                              {formatScorePoints(questionPoints.possible)}
                            </span>
                          )}
                          {isCorrect && (
                            <Check
                              className={`h-5 w-5 shrink-0 ${checkIconCls}`}
                            />
                          )}
                          {isIncorrect && (
                            <XIcon className={`h-5 w-5 shrink-0 ${xIconCls}`} />
                          )}
                        </header>
                        {(q.stimulusIds?.length ?? 0) > 0 && (
                          <div className="ml-7 mb-2">
                            <CollapsibleStimuli
                              stimuli={resolveStimuli(
                                q.stimulusIds,
                                withStudentVersionStimuli(
                                  session.stimuli,
                                  override?.studentVersions
                                )
                              )}
                              light={light}
                            />
                          </div>
                        )}
                        <div className="ml-7 space-y-1.5">
                          {isWritten ? (
                            <WrittenAnswerReview
                              studentAnswer={studentAnswer}
                              grade={writtenGrade}
                              showResponse={showResponses}
                              maxPoints={q.points ?? 1}
                              rubricSnapshot={q.rubricSnapshot}
                              rubricExamples={revealedRubricExamples?.[q.id]}
                              light={light}
                              hideEmptyResponse={hasRecordedTake}
                              paper={paperReviewFor(ans, idx + 1)}
                            />
                          ) : showChoiceList &&
                            (q.type === 'MC' || q.type === 'MA') &&
                            (q.choices?.length ?? 0) > 0 ? (
                            <RecapChoiceList
                              question={recapQuestion}
                              canonicalChoices={q.choices ?? []}
                              hiddenChoices={
                                session.sessionMode === 'student'
                                  ? override?.hiddenOptionIdsByQuestion?.[q.id]
                                  : undefined
                              }
                              studentAnswer={studentAnswer}
                              verdict={ans?.isCorrect}
                              correctAnswer={
                                showAnswers ? correctAnswer : undefined
                              }
                              rightPicks={
                                answerPoints ? ans?.rightPicks : undefined
                              }
                              pictures={publicImageOnlyPictures(q)}
                              light={light}
                            />
                          ) : (
                            <>
                              {(studentAnswer || !hasRecordedTake) && (
                                <p className={`text-xs ${subtleText}`}>
                                  {t('quizStudent.results.yourAnswer')}{' '}
                                  <span
                                    className={`font-mono ${
                                      isCorrect
                                        ? answerCorrectText
                                        : isIncorrect
                                          ? answerIncorrectText
                                          : answerNeutralText
                                    }`}
                                  >
                                    {studentAnswer ? (
                                      <AnswerPictureText
                                        text={formatAnswerForDisplay(
                                          toDisplayAnswer(
                                            q,
                                            recapLocale,
                                            studentAnswer
                                          ),
                                          q.type
                                        )}
                                        pictures={publicImageOnlyPictures(q)}
                                      />
                                    ) : (
                                      t('quizStudent.results.noResponse')
                                    )}
                                  </span>
                                </p>
                              )}
                              {showAnswers && correctAnswer && (
                                <p className={`text-xs ${subtleText}`}>
                                  {t('quizStudent.feedback.correctAnswer')}{' '}
                                  <span
                                    className={`font-mono ${answerCorrectText}`}
                                  >
                                    <AnswerPictureText
                                      text={formatAnswerForDisplay(
                                        toDisplayAnswer(
                                          q,
                                          recapLocale,
                                          correctAnswer
                                        ),
                                        q.type
                                      )}
                                      pictures={publicImageOnlyPictures(q)}
                                    />
                                  </span>
                                </p>
                              )}
                            </>
                          )}
                          {session.showExplanations === true && (
                            <StudentExplanation
                              entry={revealedExplanations?.[q.id]}
                              light={light}
                            />
                          )}
                          {mediaEnabled && responseKey && (
                            <ResponsePlaybackCard
                              sessionId={session.id}
                              responseKey={responseKey}
                              questionId={q.id}
                              answers={myResponse.answers}
                              artifactArchive={myResponse.artifactArchive}
                              gradedTakeIndex={slotGrade?.gradedTakeIndex}
                              annotations={
                                slotGrade?.annotationUnit === 'ms'
                                  ? slotGrade.annotations
                                  : undefined
                              }
                              light={light}
                              whiteboardEnabled={
                                session.whiteboardResponseEnabled === true
                              }
                              startingPage={q.recording?.startingPage}
                            />
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              ))}
            </div>
          </section>
        )}

        {keptPages.length > 0 && myResponse._responseKey && (
          <StudentPaperPages
            sessionId={session.id}
            responseKey={myResponse._responseKey}
            pages={keptPages}
            light={light}
            {...(loadPaperPage ? { loadPage: loadPaperPage } : {})}
          />
        )}

        {!showResponses && (
          <p className={`text-center text-xs ${faintText}`}>
            {t('quizStudent.results.scoreOnly')}
          </p>
        )}
      </div>
    </div>
  );
};

/**
 * Per-question review surface for written-response questions on the
 * student score-review screen. Shows three things when present:
 *  1. The teacher's frozen snapshot of the student's answer with
 *     highlight marks + margin comments (Phase 2).
 *  2. The points awarded (e.g. "7 / 10").
 *  3. The teacher's overall comment.
 *
 * Falls back to a sanitized render of the student's live answer when
 * the question hasn't been graded yet — useful for self-paced quizzes
 * where the teacher publishes scores in chunks.
 */
/**
 * Collapsible rubric preview shown while a student is answering a written
 * question — criteria, levels, points, and descriptors. Contains no answer
 * key, so it's safe on the student-safe `QuizPublicQuestion` payload.
 */
export const CollapsibleRubric: React.FC<{
  rubric: Rubric;
  light?: boolean;
}> = ({ rubric, light = false }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const cardCls = light
    ? 'border-slate-200 bg-slate-50'
    : 'border-slate-700 bg-slate-800/60';
  const headingCls = light ? 'text-slate-900' : 'text-slate-100';
  const bodyCls = light ? 'text-slate-600' : 'text-slate-300';
  if (!Array.isArray(rubric?.criteria) || rubric.criteria.length === 0) {
    return null;
  }
  return (
    <div className={`rounded-xl border ${cardCls}`}>
      <button
        {...tourAttr('student.quiz.rubric-toggle')}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`flex w-full items-center gap-1.5 px-3 py-2 text-xs font-bold transition-colors ${
          open ? 'rounded-t-xl' : 'rounded-xl'
        } ${light ? 'hover:bg-slate-100' : 'hover:bg-slate-700/60'} ${headingCls}`}
        aria-expanded={open}
      >
        {open ? (
          <ChevronDown className="w-3.5 h-3.5" aria-hidden />
        ) : (
          <ChevronRight className="w-3.5 h-3.5" aria-hidden />
        )}
        <ListChecks className="w-3.5 h-3.5" aria-hidden />
        {rubric.title || t('quizStudent.rubric.fallbackTitle')}
      </button>
      {open && (
        <div className="space-y-3 px-3 pb-3">
          {rubric.criteria.map((criterion) => (
            <div key={criterion.id}>
              <p className={`text-xs font-semibold ${headingCls}`}>
                {criterion.name}
              </p>
              {criterion.description && (
                <p className={`text-xs ${bodyCls} mb-1`}>
                  {criterion.description}
                </p>
              )}
              <ul className="space-y-1">
                {[...criterion.levels]
                  .sort((a, b) => b.points - a.points)
                  .map((level) => (
                    <li
                      key={level.id}
                      className={`flex items-baseline gap-2 text-xs ${bodyCls}`}
                    >
                      <span className={`font-bold ${headingCls}`}>
                        {level.label} (
                        {t('quizStudent.rubric.points', {
                          count: level.points,
                        })}
                        )
                      </span>
                      {level.description && <span>{level.description}</span>}
                    </li>
                  ))}
              </ul>
            </div>
          ))}
          <RubricScaleTable
            rubric={rubric}
            light={light}
            labels={{
              title: t('quizStudent.rubric.scale'),
              rubricScore: t('quizStudent.written.rubricScore'),
              percent: t('quizStudent.rubric.percent'),
              score: t('quizStudent.written.score'),
            }}
          />
        </div>
      )}
    </div>
  );
};

/**
 * Scored rubric shown in published results — the level + points a student
 * earned per criterion, provisional-marked while any criterion is unscored.
 */
const ScoredRubricDisplay: React.FC<{
  rubric: Rubric;
  scores: import('@/types').WrittenAnswerRubricScore[];
  examples?: Record<string, string[]>;
  light?: boolean;
}> = ({ rubric, scores, examples, light = false }) => {
  const { t } = useTranslation();
  const headingCls = light ? 'text-slate-900' : 'text-slate-100';
  const bodyCls = light ? 'text-slate-600' : 'text-slate-300';
  if (!Array.isArray(rubric?.criteria) || rubric.criteria.length === 0) {
    return null;
  }
  const scoresByCriterion = new Map(scores.map((s) => [s.criterionId, s]));
  const criterionIds = new Set(rubric.criteria.map((c) => c.id));
  const staleSnapshot =
    scores.length > 0 && !scores.some((s) => criterionIds.has(s.criterionId));
  const heading = (
    <div className="flex items-center justify-between gap-2">
      <SectionLabel
        as="p"
        size="micro"
        tracking="wider"
        tone={light ? 'muted' : 'onDarkSlate'}
        space="none"
      >
        {t('quizStudent.rubric.label')}
      </SectionLabel>
      <StudentRubricButton
        rubric={rubric}
        scores={staleSnapshot ? [] : scores}
        examples={examples}
        light={light}
      />
    </div>
  );
  if (staleSnapshot) {
    return (
      <div className="space-y-1.5">
        {heading}
        <p className={`text-xs italic ${bodyCls}`}>
          {t('quizStudent.rubric.stale')}
        </p>
      </div>
    );
  }
  // Scored with points alone: the rubric is still there to read.
  if (scores.length === 0) return heading;
  return (
    <div className="space-y-1.5">
      {heading}
      {rubric.criteria.map((criterion) => {
        const score = scoresByCriterion.get(criterion.id);
        const level = score
          ? criterion.levels.find((l) => l.id === score.levelId)
          : undefined;
        return (
          <div key={criterion.id}>
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className={bodyCls}>{criterion.name}</span>
              <span className={`font-mono font-semibold ${headingCls}`}>
                {score ? (
                  `${level ? `${level.label} — ` : ''}${t('quizStudent.rubric.points', { count: score.points })}`
                ) : (
                  <span className={`italic ${bodyCls}`}>
                    {t('quizStudent.rubric.notScored')}
                  </span>
                )}
              </span>
            </div>
            {examples?.[criterion.id] && (
              <RubricGuideExamples
                examples={examples[criterion.id]}
                light={light}
              />
            )}
          </div>
        );
      })}
      <RubricScaleTable
        rubric={rubric}
        light={light}
        labels={{
          title: t('quizStudent.rubric.scale'),
          rubricScore: t('quizStudent.written.rubricScore'),
          percent: t('quizStudent.rubric.percent'),
          score: t('quizStudent.written.score'),
        }}
      />
    </div>
  );
};

export interface WrittenAnswerPaperProps {
  view: PaperWrittenView;
  mode: WrittenReturnMode;
  /** Present only when this student may be served the crop (D38). */
  crop?: Omit<StudentPaperCropProps, 'light'>;
}

const PaperPlaceholderLabel: React.FC<{
  placeholder: PaperWrittenPlaceholder;
  light: boolean;
}> = ({ placeholder, light }) => {
  const { t } = useTranslation();
  return (
    <p
      className={`inline-flex items-center gap-1 text-xs font-semibold ${
        light ? 'text-slate-500' : 'text-slate-300'
      }`}
    >
      {placeholder === 'transcribing' && (
        <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
      )}
      {t(`quizMediaResponse.paperReview.${placeholder}`)}
    </p>
  );
};

/** Handwriting crop, plus the teacher's highlight comments when no typed text shows. */
const PaperAnswerReview: React.FC<{
  paper: WrittenAnswerPaperProps;
  annotations: WrittenAnswerAnnotation[];
  light: boolean;
}> = ({ paper, annotations, light }) => {
  const { t } = useTranslation();
  const comments = annotations.filter(
    (a) => Boolean(a.comment?.trim()) || (a.rubricCriteria?.length ?? 0) > 0
  );
  const labelCls = `text-[10px] font-bold uppercase tracking-wider ${
    light ? 'text-slate-500' : 'text-slate-300'
  }`;
  return (
    <>
      {paper.view.showCrop && paper.crop ? (
        <section
          aria-label={t('quizMediaResponse.paperReview.handwriting')}
          className="space-y-1"
        >
          <p className={labelCls}>
            {t('quizMediaResponse.paperReview.handwriting')}
          </p>
          <StudentPaperCrop {...paper.crop} light={light} />
        </section>
      ) : paper.view.cropUnavailable ? (
        <p
          className={`inline-flex items-center gap-1 text-xs font-semibold ${
            light ? 'text-slate-500' : 'text-slate-300'
          }`}
        >
          <FileScan aria-hidden className="h-3.5 w-3.5" />
          {t('quizMediaResponse.paperReview.unavailable')}
        </p>
      ) : null}
      {comments.length > 0 && (
        <section
          aria-label={t('quizMediaResponse.paperReview.comments')}
          className="space-y-1"
        >
          <p className={labelCls}>
            {t('quizMediaResponse.paperReview.comments')}
          </p>
          <ul className="space-y-1.5">
            {comments.map((a) => (
              <li
                key={a.id}
                className={`rounded-lg border px-3 py-2 text-sm ${
                  light
                    ? 'border-slate-200 bg-white text-slate-800'
                    : 'border-slate-700 bg-slate-800 text-slate-100'
                }`}
              >
                {a.comment?.trim() && (
                  <p className="whitespace-pre-wrap">{a.comment}</p>
                )}
                {(a.rubricCriteria?.length ?? 0) > 0 && (
                  <p className={labelCls}>
                    {a.rubricCriteria?.map((c) => c.name).join(', ')}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
};

export const WrittenAnswerReview: React.FC<{
  studentAnswer: string;
  grade: WrittenAnswerGrade | undefined;
  showResponse: boolean;
  maxPoints: number;
  /** Frozen rubric snapshot for this question, if one was attached. */
  rubricSnapshot?: Rubric;
  /** Scoring-guide example responses by criterion, once published with answers. */
  rubricExamples?: Record<string, string[]>;
  /** LIGHT for the async/self-paced review; dark for a live-ended quiz. */
  light?: boolean;
  /** Set when a recorded take is the response, so "no response" would lie. */
  hideEmptyResponse?: boolean;
  /** A handwritten paper answer, rendered per the session's return mode. */
  paper?: WrittenAnswerPaperProps;
}> = ({
  studentAnswer,
  grade,
  showResponse,
  maxPoints,
  rubricSnapshot,
  rubricExamples,
  light = false,
  hideEmptyResponse = false,
  paper,
}) => {
  const { t } = useTranslation();
  if (!showResponse) {
    return null;
  }
  const hasGrade = !!grade;
  // `'ms'` annotations index into an audio take, not this text; the playback
  // card renders those. Anchoring them here would highlight arbitrary spans.
  const annotations =
    grade?.annotationUnit === 'ms' ? [] : (grade?.annotations ?? []);
  const typedAnswer = paper ? (paper.view.transcript ?? '') : studentAnswer;
  const showTyped = !paper || paper.mode !== 'handwriting';
  const snapshot = !showTyped
    ? ''
    : paper?.view.placeholder
      ? ''
      : (grade?.gradingSnapshot ??
        (typedAnswer ? sanitizeQuizResponse(typedAnswer) : ''));
  const showingLiveAnswer = !hasGrade && (!!typedAnswer || !!paper);
  return (
    <div className="space-y-3">
      {paper && (
        <PaperAnswerReview
          paper={paper}
          annotations={showTyped ? [] : annotations}
          light={light}
        />
      )}
      {!showTyped ? null : snapshot ? (
        <AnnotatedResponseView
          mode="read"
          snapshot={snapshot}
          annotations={annotations}
          light={light}
        />
      ) : paper?.view.placeholder ? (
        <PaperPlaceholderLabel
          placeholder={paper.view.placeholder}
          light={light}
        />
      ) : hideEmptyResponse ? null : (
        <p className="text-xs text-slate-500 italic">
          {t('quizStudent.results.noResponse')}
        </p>
      )}
      {hasGrade && (
        <>
          {grade.overallComment && (
            // Promoted from a tiny footnote to a violet-accented card so
            // the teacher's written feedback is the most visible thing
            // after the student's own answer — it's the part students
            // most need to read.
            <div
              className={`rounded-lg border px-3 py-2.5 ${
                light
                  ? 'border-brand-blue-primary/20 bg-brand-blue-lighter'
                  : 'border-violet-400/40 bg-violet-500/10'
              }`}
            >
              <p
                className={`text-[10px] font-black uppercase tracking-wider mb-1 ${
                  light ? 'text-brand-blue-primary' : 'text-violet-300'
                }`}
              >
                {t('quizStudent.written.teacherComment')}
              </p>
              <p
                className={`text-sm leading-relaxed whitespace-pre-wrap ${
                  light ? 'text-slate-800' : 'text-slate-100'
                }`}
              >
                {grade.overallComment}
              </p>
            </div>
          )}
          {rubricSnapshot && (
            <ScoredRubricDisplay
              rubric={rubricSnapshot}
              scores={grade.rubricScores ?? []}
              examples={rubricExamples}
              light={light}
            />
          )}
          {rubricSnapshot &&
            grade.rubricScores &&
            grade.rubricScores.length > 0 &&
            rubricConverts(rubricSnapshot) && (
              <div className="flex items-baseline justify-between gap-2">
                <SectionLabel
                  as="span"
                  size="micro"
                  tracking="wider"
                  tone={light ? 'muted' : 'onDarkSlate'}
                  block={false}
                >
                  {t('quizStudent.written.rubricScore')}
                </SectionLabel>
                <span
                  className={`font-mono text-sm font-bold ${
                    light ? 'text-slate-700' : 'text-slate-200'
                  }`}
                >
                  {formatScore(sumRubricScorePoints(grade.rubricScores))} /{' '}
                  {rubricMaxPoints(rubricSnapshot)}
                </span>
              </div>
            )}
          <div
            className={`flex items-baseline justify-between gap-2 pt-1 border-t ${
              light ? 'border-slate-200' : 'border-slate-700/60'
            }`}
          >
            <SectionLabel
              as="span"
              size="micro"
              tracking="wider"
              tone={light ? 'muted' : 'onDarkSlate'}
              block={false}
            >
              {t('quizStudent.written.score')}
            </SectionLabel>
            <span
              className={`font-mono text-base font-black ${
                light ? 'text-slate-900' : 'text-slate-100'
              }`}
            >
              {formatScore(grade.pointsAwarded)} / {maxPoints}
            </span>
          </div>
        </>
      )}
      {!hasGrade &&
        (showingLiveAnswer ? (
          <p
            className={`text-[11px] italic ${
              light ? 'text-slate-500' : 'text-slate-300'
            }`}
          >
            {t('quizStudent.written.notGraded')}
          </p>
        ) : (
          <p
            className={`text-[11px] italic ${
              light ? 'text-slate-500' : 'text-slate-300'
            }`}
          >
            {t('quizStudent.written.notGradedByTeacher')}
          </p>
        ))}
    </div>
  );
};

/** Revealed key as shown to the student; MA lists its options. */
function revealedForDisplay(
  type: QuizPublicQuestion['type'] | undefined,
  revealed: string
): string {
  return type === 'MA' || type === 'FIB'
    ? formatAnswerForDisplay(revealed, type)
    : revealed;
}

/** Client-side verdict against a revealed key; Matching and MA compare as sets. */
function revealMatches(
  type: QuizPublicQuestion['type'] | undefined,
  given: string,
  revealed: string
): boolean {
  if (type === 'Matching' || type === 'MA') {
    const parts = (v: string) =>
      (type === 'MA' ? parseMultiAnswer(v) : v.split('|')).map(normalizeAnswer);
    const correctSet = new Set(parts(revealed));
    const givenParts = parts(given);
    return (
      givenParts.length === correctSet.size &&
      givenParts.every((p) => correctSet.has(p))
    );
  }
  if (type === 'FIB' && revealed.includes(FIB_BLANK_SEP))
    return revealedBlanksMatch(revealed, given, normalizeAnswer);
  if (type === 'FIB') {
    const typed = normalizeAnswer(given);
    return splitRevealedAnswer(revealed).some(
      (a) => normalizeAnswer(a) === typed
    );
  }
  return normalizeAnswer(given) === normalizeAnswer(revealed);
}

export const QuizSubmittedWaitScreen: React.FC<{
  session: QuizSession;
  myResponse: NonNullable<
    ReturnType<typeof useQuizSessionStudent>['myResponse']
  >;
  pin: string;
  /** Completeness-aware numerator; see `utils/quizCompleteness.ts`. */
  answeredCount: number;
  /** Served-subset denominator (M17 C3, §3a-F); defaults to the session total. */
  totalQuestions?: number;
  /** Per-student pointer override (M17 B4); absent = session value applies. */
  pointerTabWarningThreshold?: number | 'off';
  /** Teacher Student view has no assignments page to return to. */
  hideReturnButton?: boolean;
  /** Attempts left and Try again, while the student can submit again. */
  attemptsNote?: React.ReactNode;
}> = ({
  session,
  myResponse,
  pin,
  answeredCount,
  totalQuestions,
  pointerTabWarningThreshold,
  hideReturnButton = false,
  attemptsNote,
}) => {
  const { t } = useTranslation();
  // Local variable name avoids shadowing `QuizResponse.autoSubmitted`
  // (the cron-set flag for idle-finalized responses). This banner is
  // tab-switch-specific; the cron-finalized case has no banner yet
  // (deferred UI surface).
  const effectiveTabWarningThreshold = getEffectiveTabWarningThreshold(
    session.tabWarningThreshold,
    pointerTabWarningThreshold
  );
  const tabSwitchAutoSubmitted = hasReachedTabWarningThreshold(
    myResponse.tabSwitchWarnings ?? 0,
    effectiveTabWarningThreshold
  );
  const scoreSuffix = getScoreSuffix(session);
  const light = isBrandSubmitScreen(session, pin);

  return (
    <div
      className={`relative h-screen h-dvh overflow-y-auto ${
        light ? 'bg-slate-50' : 'bg-slate-900'
      }`}
    >
      {light && <StudentBrandBackdrop fixed={false} />}
      <div className="relative min-h-full w-full flex flex-col items-center justify-center p-6 text-center">
        <SubmittedMark light={light} />
        <h1
          className={`text-3xl font-black mb-2 ${light ? 'text-slate-800' : 'text-white'}`}
        >
          {t('quizStudent.submitted.title')}
        </h1>
        <p
          className={`text-sm mb-6 ${light ? 'text-slate-500' : 'text-slate-400'}`}
        >
          {pin ? (
            <>
              {t('quizStudent.submitted.greatWorkPin')}{' '}
              <span
                className={`font-mono font-bold ${light ? 'text-slate-800' : 'text-white'}`}
              >
                {pin}
              </span>
              .
            </>
          ) : (
            t('quizStudent.submitted.greatWork')
          )}
        </p>

        <AnsweredCountCard
          light={light}
          answeredCount={answeredCount}
          total={totalQuestions ?? session.totalQuestions}
          className="mb-6"
        />

        {tabSwitchAutoSubmitted && (
          <div
            className={`max-w-sm mb-6 p-3 rounded-xl text-sm ${
              light
                ? 'bg-amber-50 border border-amber-200 text-amber-800'
                : 'bg-amber-500/20 border border-amber-500/40 text-amber-200'
            }`}
          >
            {t('quizStudent.submitted.autoSubmitted')}
          </div>
        )}

        {isGamificationActive(session) &&
          isReviewGame(session) &&
          session.liveLeaderboard && (
            <div className="mb-6 w-full flex justify-center">
              <StudentLeaderboard
                entries={session.liveLeaderboard}
                myPin={pin}
                myStudentUid={myResponse.studentUid}
                scoreSuffix={scoreSuffix}
                light={light}
              />
            </div>
          )}

        {attemptsNote ? (
          <div className="mb-2">{attemptsNote}</div>
        ) : (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2
              className={`w-4 h-4 animate-spin ${light ? 'text-brand-blue-primary' : ''}`}
            />
            {t('quizStudent.submitted.waitingFinal')}
          </div>
        )}

        {/*
        Pseudonym students (no PIN) reached this from /my-assignments and
        would otherwise be stranded waiting for the teacher to end the
        quiz. PIN-based students joined by code and have nowhere to go
        back to — skip the CTA for them.
      */}
        {!pin && !hideReturnButton && (
          <div className="mt-6">
            <ReturnToAssignmentsButton variant="standalone" />
          </div>
        )}
      </div>
    </div>
  );
};

// Students who came from My Assignments (no PIN) or a self-paced quiz get the brand page; live PIN joins stay dark.
const isBrandSubmitScreen = (session: QuizSession, pin: string): boolean =>
  !pin || session.sessionMode === 'student';

const SubmittedMark: React.FC<{ light: boolean }> = ({ light }) =>
  light ? (
    <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-blue-primary shadow-lg shadow-brand-blue-primary/20">
      <Check
        className="h-8 w-8 text-white"
        strokeWidth={3}
        aria-hidden="true"
      />
    </div>
  ) : (
    <CheckCircle2 className="w-16 h-16 text-emerald-400 mb-6" />
  );

const AnsweredCountCard: React.FC<{
  light: boolean;
  answeredCount: number;
  total: number;
  className?: string;
  size?: 'md' | 'lg';
}> = ({ light, answeredCount, total, className = '', size = 'md' }) => {
  const { t } = useTranslation();
  return (
    <div
      className={`${size === 'lg' ? 'p-6' : 'p-5'} rounded-2xl ${
        light
          ? 'min-w-[200px] bg-white border border-slate-200 shadow-xs'
          : 'bg-slate-800'
      } ${className}`}
    >
      <p
        className={`${size === 'lg' ? 'text-5xl' : 'text-4xl'} font-black mb-2 tabular-nums ${light ? 'text-brand-blue-primary' : 'text-white'}`}
      >
        {answeredCount}
      </p>
      <p className={`text-sm ${light ? 'text-slate-500' : 'text-slate-400'}`}>
        {t('quizStudent.results.answeredOf', { total })}
      </p>
    </div>
  );
};

// ─── Utilities ────────────────────────────────────────────────────────────────

const FullPageLoader: React.FC<{ message: string; light?: boolean }> = ({
  message,
  light = false,
}) => (
  <div
    className={`min-h-screen flex flex-col items-center justify-center gap-4 ${
      light ? 'bg-linear-to-b from-white to-slate-100' : 'bg-slate-900'
    }`}
  >
    <Loader2
      className={`w-10 h-10 animate-spin ${light ? 'text-brand-blue-primary' : 'text-violet-400'}`}
    />
    <p className={`text-sm ${light ? 'text-slate-500' : 'text-slate-400'}`}>
      {message}
    </p>
  </div>
);
