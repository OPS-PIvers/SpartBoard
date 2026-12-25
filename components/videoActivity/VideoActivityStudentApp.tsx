import { Button } from '@/components/common/Button';
import { tourAttr } from '@/config/tourAnchors';
import {
  learningReturnHref,
  tabWarningsOn,
} from '@/config/professionalLearning';
import { remainingAttempts } from '@/utils/studentAttempts';
import { AttemptsLeftNote } from '@/components/student/AttemptsLeftNote';
import React, {
  useMemo,
  useState,
  useCallback,
  useEffect,
  useReducer,
  useRef,
} from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  PlayCircle,
  AlertCircle,
  CheckCircle2,
  Trophy,
  Unlock as UnlockIcon,
  ShieldAlert,
  ArrowRight,
} from 'lucide-react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { useTranslation } from 'react-i18next';
import { usePeriodGate } from '@/hooks/usePeriodGate';
import { canRetakeVideoNow } from '@/hooks/quizSession/retakeGate';
import { auth, db } from '@/config/firebase';
import { useStudentAuthBootstrap } from '@/hooks/useStudentAuthBootstrap';
import { logError } from '@/utils/logError';
import {
  getStudentPreview,
  studentPreviewBlocksWrite,
} from '@/utils/viewAsTab';
import { useVideoActivitySessionStudent } from '@/hooks/useVideoActivitySession';
import { useMyGradedVideoActivityResponse } from '@/hooks/useVideoActivityGradedResponses';
import { useStudentAssignmentPointer } from '@/hooks/useStudentAssignmentPointer';
import { AssignmentExcludedNotice } from '@/components/student/AssignmentExcludedNotice';
import {
  VideoActivityNote,
  VideoActivityPublicQuestion,
  VideoActivitySession,
} from '@/types';
import {
  deriveVaSessionState,
  initialSelfPacedPlayerState,
  isVaResponseCompleted,
  selfPacedPlayerReducer,
  selfPacedVideoEnded,
} from '@/utils/videoActivityState';
import { studentQuestionsFromSession } from '@/utils/videoActivityPublicQuestions';
import { VideoPlayer } from './VideoPlayer';
import { QuestionOverlay } from './QuestionOverlay';
import { NoteOverlay } from './NoteOverlay';
import { videoActivityAnswerRules } from '@/utils/videoActivityAnswerRules';
import { VideoActivityLiveStudent } from './VideoActivityLiveStudent';
import {
  isLiveVideoActivitySession,
  scoredVideoActivityQuestions,
} from '@/utils/videoActivityLive';
import {
  resolveResultsVisibility,
  resultsPublishedToStudent,
} from '@/utils/quizResultsVisibility';
import { ResultsProtectionGate } from '@/components/student/ResultsProtectionGate';
import { isQuestionClosedError } from '@/utils/videoActivityLiveStudent';
import { useStaffAudienceGate } from '@/components/student/useStaffAudienceGate';
import { useStudentTabTitle } from '@/hooks/useStudentTabTitle';
import { isStaffAudience } from '@/utils/staffAudience';
import { usePreviewMode } from '@/hooks/usePreviewMode';
import {
  resolveTabStrikeRules,
  useTabStrikePolicy,
} from '@/hooks/useTabStrikePolicy';
import { useTabSubmitNotice } from '@/hooks/useTabSubmitNotice';
import { hasReachedTabWarningThreshold } from '@/utils/tabWarningThreshold';
import { AlertOverlay } from '@/components/common/AlertOverlay';
import { TabStrikeWarning } from '@/components/common/TabWarningModal';
import { StudentOfflineBanner } from '@/components/common/StudentOfflineBanner';
import { useStudentWindow } from '@/hooks/useStudentWindow';
import { syncServerTime } from '@/utils/serverTime';
import { isAnonymousJoinBlocked } from '@/utils/anonymousJoin';
import { AnonymousJoinBlockedScreen } from '@/components/common/AnonymousJoinBlockedScreen';
import { PageProtectionGuards } from '@/components/common/PageProtectionGuards';
import {
  effectivePageProtections,
  resultsRequireSchoolProfile,
} from '@/utils/pageProtections';
import {
  StudentPeriodLockedScreen,
  StudentPeriodPicker,
} from '@/components/student/StudentPeriodScreens';
import { periodLockState } from '@/components/student/periodLockState';
import { StudentPeriodPausedOverlay } from '@/components/student/StudentPeriodPausedOverlay';
import { StudentPinJoinCard } from '@/components/student/StudentPinJoinCard';
import { Spinner } from '@/components/common/Spinner';
import { PageLoader } from '@/components/common/PageLoader';

function errorCode(err: unknown): unknown {
  return err && typeof err === 'object' && 'code' in err
    ? (err as { code?: unknown }).code
    : undefined;
}

function isFrozenCheckError(err: unknown): boolean {
  const code = errorCode(err);
  return (
    code === 'failed-precondition' || code === 'functions/failed-precondition'
  );
}

function isFrozenWriteError(err: unknown): boolean {
  return errorCode(err) === 'permission-denied';
}

function resolveSsoClassPeriod(
  session: VideoActivitySession,
  classIdsClaim: string[]
): string | undefined {
  const map = session.classPeriodByClassId;
  if (!map) return undefined;
  const sessionClassIds = new Set(session.classIds ?? []);
  const matchedIds = classIdsClaim.filter(
    (id) => sessionClassIds.size === 0 || sessionClassIds.has(id)
  );
  const rosterIds = matchedIds.filter((id) => !id.startsWith('schoology:'));
  const matches = (rosterIds.length === 1 ? rosterIds : matchedIds)
    .map((id) => map[id])
    .filter((period): period is string => typeof period === 'string');
  const unique = new Set(matches);
  if (unique.size !== 1) return undefined;
  return matches[0];
}

const LIVE_COMPLETE_MAX_RETRIES = 8;
const LIVE_COMPLETE_RETRY_BASE_MS = 2000;

const NO_CLASS_IDS: string[] = [];

export const VideoActivityStudentApp: React.FC = () => {
  const previewMode = usePreviewMode();

  const {
    ready: authReady,
    failed: authFailed,
    isStudentRole,
    classIds,
  } = useStudentAuthBootstrap({
    enabled: !previewMode,
    keepPinLogin: true,
    readClaims: true,
    label: 'VideoActivityStudentApp',
  });
  const ssoClassIds = isStudentRole ? classIds : NO_CLASS_IDS;

  if (previewMode) {
    return <VideoActivityPreviewLobby />;
  }

  if (!authReady) {
    return <FullPageLoader message="Loading…" />;
  }

  if (authFailed || !auth.currentUser) {
    return (
      <ErrorScreen
        message="Unable to connect. Please refresh and try again."
        backToAssignments={isStudentRole}
      />
    );
  }

  return (
    <JoinAndPlay isStudentRole={isStudentRole} ssoClassIds={ssoClassIds} />
  );
};

const VideoActivityPreviewLobby: React.FC = () => {
  const { t } = useTranslation();
  return (
    <StudentPinJoinCard
      preview
      title={t('studentJoin.title')}
      intro={t('studentJoin.pinIntro')}
      pin=""
      onPinChange={() => undefined}
      pinTourId="student.video-activity.pin"
      onSubmit={() => undefined}
      submitTourId="student.video-activity.join"
      busy={false}
    />
  );
};

interface JoinAndPlayProps {
  isStudentRole: boolean;
  ssoClassIds: string[];
}

const JoinAndPlay: React.FC<JoinAndPlayProps> = ({
  isStudentRole,
  ssoClassIds,
}) => {
  const sessionId = window.location.pathname.replace(/^\/activity\/?/, '');
  const preview = getStudentPreview();
  const previewKey =
    preview?.kind === 'video-activity' && preview.sessionId === sessionId
      ? preview.studentKey
      : null;

  const [pin, setPin] = useState('');
  const [player, dispatchPlayer] = useReducer(
    selfPacedPlayerReducer,
    initialSelfPacedPlayerState
  );
  const { activeQuestion, overlayNonce, seekRequest } = player;
  const videoEnded = selfPacedVideoEnded(player);
  const finishPending = player.finish === 'retry';
  const finishSaving = player.finish === 'finishing';

  const {
    session,
    myResponse: ownResponse,
    joinStatus,
    error,
    lookupSession,
    joinSession,
    previewResponse,
    submitAnswer,
    checkAnswer,
    completeActivity,
    reportTabSwitch,
    saveTabExits,
    periodKeys,
    contentPending,
    retakePending,
    responseDocId,
  } = useVideoActivitySessionStudent();
  const myResponse = useMyGradedVideoActivityResponse(
    session,
    ownResponse,
    responseDocId
  );

  const isViewOnly = session?.mode === 'view-only';

  const [authedUid, setAuthedUid] = useState<string | null>(
    auth.currentUser?.uid ?? null
  );
  useEffect(() => {
    return onAuthStateChanged(auth, (user) => setAuthedUid(user?.uid ?? null));
  }, []);
  useEffect(() => {
    syncServerTime(authedUid);
  }, [authedUid]);

  const pointer = useStudentAssignmentPointer(
    authedUid,
    sessionId || null,
    isStudentRole,
    { sessionId, teacherUid: session?.teacherUid, kind: 'video-activity' }
  );

  const studentWindow = useStudentWindow(session, pointer);
  const windowGated =
    studentWindow.enforced && !isViewOnly && session?.status !== 'ended';
  const {
    perPeriod,
    gated,
    now: periodNow,
    canEnter,
    paused: periodPaused,
    reason: gateReason,
    entered,
    hold: periodHold,
    freeze,
  } = usePeriodGate({
    session,
    periodKeys,
    uid: authedUid,
    active: session?.status !== 'ended',
    readyToEnter: !contentPending && !retakePending && joinStatus === 'joined',
    ownWindow: {
      enforced: windowGated,
      open: studentWindow.state === 'open',
    },
  });
  const checkFrozenRef = useRef(false);
  const freezeForPeriod = useCallback(() => {
    freeze();
    dispatchPlayer({ type: 'periodFrozen' });
  }, [freeze]);
  const guardedCheckAnswer = useCallback(
    async (questionId: string, answer: string) => {
      try {
        return await checkAnswer(questionId, answer);
      } catch (err) {
        if (perPeriod && isFrozenCheckError(err)) checkFrozenRef.current = true;
        throw err;
      }
    },
    [checkAnswer, perPeriod]
  );

  const wroteViewRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isViewOnly || !session?.id || !authedUid) return;
    if (studentPreviewBlocksWrite()) return;
    if (wroteViewRef.current === session.id) return;
    wroteViewRef.current = session.id;
    const sessionId = session.id;
    void addDoc(collection(db, 'video_activity_sessions', sessionId, 'views'), {
      viewedAt: serverTimestamp(),
    }).catch((err) => {
      logError('VideoActivityStudentApp.viewLog', err, { sessionId });
    });
  }, [isViewOnly, session?.id, authedUid]);

  const [periodStep, setPeriodStep] = useState<string[] | null>(null);
  const [selectedPeriod, setSelectedPeriod] = useState<string | null>(null);
  const [periodTitle, setPeriodTitle] = useState('');
  const [lookingUp, setLookingUp] = useState(false);

  const [staffLink, setStaffLink] = useState(false);
  const staffGate = useStaffAudienceGate(staffLink);
  const autoJoin = isStudentRole || staffGate.status === 'ok';

  const [anonGate, setAnonGate] = useState<'pending' | 'blocked' | 'open'>(
    () =>
      isStudentRole || previewKey || !sessionId || sessionId.includes('/')
        ? 'open'
        : 'pending'
  );
  useEffect(() => {
    if (anonGate !== 'pending') return;
    let cancelled = false;
    void (async () => {
      try {
        const info = await lookupSession(sessionId);
        if (cancelled) return;
        if (isStaffAudience(info)) setStaffLink(true);
        setAnonGate(isAnonymousJoinBlocked(info) ? 'blocked' : 'open');
      } catch {
        if (!cancelled) setAnonGate('open');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [anonGate, sessionId, lookupSession]);

  const ssoAutoJoinStartedRef = useRef(false);
  const [ssoAutoJoinError, setSsoAutoJoinError] = useState<string | null>(null);

  // Re-arm the started ref when the hook reports an error so the effect
  // pass below can retry. Done as adjust-state-during-render rather than
  // an effect to avoid an extra render cycle (per CLAUDE.md "useEffect is
  // an escape hatch"). Pairs with `joinStatus` in the effect deps —
  // without that dep, the reset would have nothing to trigger the rerun.
  // eslint-disable-next-line react-hooks/refs -- re-arms SSO auto-join after an error
  if (joinStatus === 'error' && ssoAutoJoinStartedRef.current) {
    // eslint-disable-next-line react-hooks/refs -- re-arms SSO auto-join after an error
    ssoAutoJoinStartedRef.current = false;
  }

  useEffect(() => {
    if (previewKey) void previewResponse(sessionId, previewKey);
  }, [previewKey, sessionId, previewResponse]);

  useEffect(() => {
    if (!autoJoin || !sessionId || previewKey) return;
    if (ssoAutoJoinStartedRef.current) return;
    if (joinStatus === 'joined' || joinStatus === 'loading') return;
    if (pointer === undefined || pointer?.excluded === true) return;
    ssoAutoJoinStartedRef.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clears the error before the async join
    setSsoAutoJoinError(null);
    void (async () => {
      try {
        const sessionInfo = await lookupSession(sessionId);
        if (!sessionInfo) {
          setSsoAutoJoinError(
            'This activity session was not found. Check the link and try again.'
          );
          return;
        }
        const autoClassPeriod = resolveSsoClassPeriod(sessionInfo, ssoClassIds);
        await joinSession(sessionId, undefined, autoClassPeriod);
      } catch (err) {
        logError('VideoActivityStudentApp.ssoAutoJoin', err, { sessionId });
        setSsoAutoJoinError(
          'Something went wrong joining this activity. Please refresh and try again.'
        );
      }
    })();
  }, [
    autoJoin,
    sessionId,
    ssoClassIds,
    lookupSession,
    joinSession,
    joinStatus,
    pointer,
    previewKey,
  ]);

  const answeredQuestionIds = React.useMemo(
    () =>
      new Set<string>(
        (myResponse?.answers ?? []).map((answer) => answer.questionId)
      ),
    [myResponse?.answers]
  );
  const [viewOnlyAnsweredIds, setViewOnlyAnsweredIds] = useState<Set<string>>(
    () => new Set()
  );
  const passedQuestionIds = isViewOnly
    ? viewOnlyAnsweredIds
    : answeredQuestionIds;

  const handleJoin = async () => {
    if (!pin.trim() || !sessionId) return;
    if (lookingUp || joinStatus === 'loading') return;
    setLookingUp(true);
    try {
      const sessionInfo = await lookupSession(sessionId);
      const periodNames = sessionInfo?.periodNames ?? [];
      if (periodNames.length > 1) {
        setPeriodTitle(sessionInfo?.activityTitle ?? '');
        setPeriodStep(periodNames);
        return;
      }
      await joinSession(sessionId, pin.trim(), periodNames[0]);
    } finally {
      setLookingUp(false);
    }
  };

  const handlePeriodPick = useCallback(
    async (period: string) => {
      if (!sessionId) return;
      setSelectedPeriod(period);
      await joinSession(sessionId, pin.trim(), period);
    },
    [joinSession, sessionId, pin]
  );

  const handleQuestionTrigger = useCallback(
    (question: VideoActivityPublicQuestion) => {
      dispatchPlayer({ type: 'questionReached', question });
    },
    []
  );
  const [activeNote, setActiveNote] = useState<VideoActivityNote | null>(null);

  const sessionQuestions = session?.questions;
  const moduleHref = learningReturnHref(session);
  const sessionPublicQuestions = session?.publicQuestions;
  const sortedQuestions = React.useMemo(
    () =>
      [
        ...studentQuestionsFromSession({
          questions: sessionQuestions ?? [],
          publicQuestions: sessionPublicQuestions,
        }),
      ].sort((a, b) => a.timestamp - b.timestamp),
    [sessionQuestions, sessionPublicQuestions]
  );

  const answerRules = videoActivityAnswerRules(session);
  const optionSeed = answerRules.shuffleForEachStudent
    ? `${myResponse?.studentUid ?? authedUid ?? 'anonymous-student'}:attempt-${myResponse?.completedAttempts ?? 0}`
    : null;

  const handleAnswer = useCallback(
    async (answer: string, isCorrect: boolean, graded: boolean) => {
      if (!activeQuestion) return;
      if (checkFrozenRef.current) {
        checkFrozenRef.current = false;
        freezeForPeriod();
        return;
      }
      if (answerRules.requireCorrectAnswer && !isCorrect) {
        const activeIdx = sortedQuestions.findIndex(
          (q) => q.id === activeQuestion.id
        );
        const rewindTo =
          activeIdx > 0 ? (sortedQuestions[activeIdx - 1]?.timestamp ?? 0) : 0;
        dispatchPlayer({ type: 'rewind', time: rewindTo, nonce: Date.now() });
        return;
      }

      if (isViewOnly) {
        setViewOnlyAnsweredIds((prev) => new Set(prev).add(activeQuestion.id));
      } else {
        try {
          await submitAnswer(
            activeQuestion.id,
            answer,
            graded ? isCorrect : undefined
          );
        } catch (err) {
          if (!perPeriod || !isFrozenWriteError(err)) throw err;
          freezeForPeriod();
          return;
        }
      }
      dispatchPlayer({ type: 'questionDone' });
    },
    [
      activeQuestion,
      answerRules.requireCorrectAnswer,
      sortedQuestions,
      submitAnswer,
      isViewOnly,
      perPeriod,
      freezeForPeriod,
    ]
  );

  const isLive = isLiveVideoActivitySession(session);
  const sessionState = session ? deriveVaSessionState(session) : null;
  const liveEnded =
    sessionState?.mode === 'live' && sessionState.pacing.phase === 'ended';
  const liveCompleteStartedRef = useRef(false);
  const [liveCompleteRetry, setLiveCompleteRetry] = useState(0);
  const [liveCompleteStuck, setLiveCompleteStuck] = useState(false);
  const liveNeedsComplete =
    liveEnded &&
    joinStatus === 'joined' &&
    !isViewOnly &&
    myResponse != null &&
    !isVaResponseCompleted(myResponse);
  useEffect(() => {
    if (!liveNeedsComplete || liveCompleteStartedRef.current) return;
    liveCompleteStartedRef.current = true;
    completeActivity().catch((err: unknown) => {
      logError('VideoActivityStudentApp.liveComplete', err, {
        sessionId,
        attempt: liveCompleteRetry,
      });
      liveCompleteStartedRef.current = false;
      if (liveCompleteRetry >= LIVE_COMPLETE_MAX_RETRIES) {
        setLiveCompleteStuck(true);
        return;
      }
      setTimeout(
        () => setLiveCompleteRetry((n) => n + 1),
        Math.min(LIVE_COMPLETE_RETRY_BASE_MS * 2 ** liveCompleteRetry, 30_000)
      );
    });
  }, [liveNeedsComplete, completeActivity, sessionId, liveCompleteRetry]);
  const handleLiveCheckError = useCallback(
    (err: unknown) => {
      if (!perPeriod || isQuestionClosedError(err) || !isFrozenCheckError(err))
        return false;
      freezeForPeriod();
      return true;
    },
    [perPeriod, freezeForPeriod]
  );

  const handleVideoEnd = useCallback(async () => {
    dispatchPlayer({ type: 'videoEnded' });
    if (isViewOnly) return;
    try {
      await completeActivity();
      dispatchPlayer({ type: 'completeSucceeded' });
    } catch (err) {
      dispatchPlayer({ type: 'completeFailed' });
      if (perPeriod && isFrozenWriteError(err)) {
        freezeForPeriod();
        return;
      }
      logError('VideoActivityStudentApp.complete', err, { sessionId });
    }
  }, [completeActivity, isViewOnly, perPeriod, freezeForPeriod, sessionId]);

  const [showResumeModal, setShowResumeModal] = useState(
    () => !!myResponse?.unlocked
  );
  const playheadRef = useRef(0);
  // No player in live mode: tab exits log the board's last known position.
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  if (isLive) playheadRef.current = session?.live?.playheadSeconds ?? 0;
  const { t } = useTranslation();

  const resumeSeconds = useMemo(() => {
    if (
      isLive ||
      previewKey ||
      (myResponse != null && isVaResponseCompleted(myResponse))
    ) {
      return undefined;
    }
    const answered = sortedQuestions.filter((q) =>
      answeredQuestionIds.has(q.id)
    );
    return answered.length > 0
      ? Math.max(...answered.map((q) => q.timestamp))
      : undefined;
  }, [isLive, previewKey, myResponse, sortedQuestions, answeredQuestionIds]);

  const resumeDoneRef = useRef(false);
  useEffect(() => {
    if (
      resumeDoneRef.current ||
      answeredQuestionIds.size === 0 ||
      isLive ||
      previewKey ||
      (myResponse != null && isVaResponseCompleted(myResponse))
    ) {
      return;
    }
    resumeDoneRef.current = true;
    const time = sortedQuestions.reduce(
      (latest, q) =>
        answeredQuestionIds.has(q.id) ? Math.max(latest, q.timestamp) : latest,
      0
    );
    if (time > playheadRef.current + 2) {
      dispatchPlayer({ type: 'rewind', time, nonce: Date.now() });
    }
  }, [answeredQuestionIds, sortedQuestions, isLive, previewKey, myResponse]);

  const isUnlockedNow = !!myResponse?.unlocked;
  const [prevUnlocked, setPrevUnlocked] = useState(isUnlockedNow);
  if (prevUnlocked !== isUnlockedNow) {
    setPrevUnlocked(isUnlockedNow);
    if (isUnlockedNow && !prevUnlocked) {
      setShowResumeModal(true);
    }
  }

  const submitForTab = useCallback(async () => {
    try {
      await completeActivity();
      return true;
    } catch (err) {
      if (!perPeriod || !isFrozenWriteError(err)) throw err;
      freezeForPeriod();
      return false;
    }
  }, [completeActivity, perPeriod, freezeForPeriod]);
  const tabSubmitNotice = useTabSubmitNotice();

  const tabWarnings = tabWarningsOn(
    session,
    session?.sessionOptions?.tabWarningsEnabled
  );
  const tabPolicy = useTabStrikePolicy({
    rules: resolveTabStrikeRules({
      settings: session?.sessionOptions ?? {},
      override: session?.sessionOptions?.studentTabRules
        ? pointer?.override
        : undefined,
      live: isLive,
    }),
    warn: tabWarnings,
    serverCount: myResponse?.tabSwitchWarnings ?? 0,
    countStrike: () => reportTabSwitch(),
    oneExitLeft: !!myResponse?.unlocked && !isLive,
    submit: submitForTab,
    onSubmitted: tabSubmitNotice,
    enabled:
      tabWarnings &&
      joinStatus === 'joined' &&
      session?.status === 'active' &&
      !isViewOnly &&
      !periodHold &&
      (myResponse == null || !isVaResponseCompleted(myResponse)),
    sessionActive: session?.status === 'active',
    ready: myResponse != null,
    serverExits: myResponse?.tabExits,
    attempt: myResponse?.completedAttempts ?? 0,
    getPosition: () => ({ videoTime: Math.round(playheadRef.current) }),
    saveExits: saveTabExits,
    fullscreenRequired: effectivePageProtections(
      session?.sessionOptions ?? {},
      pointer?.override
    ).fullscreen,
  });
  const tabWarningThreshold = tabPolicy.rules.threshold;

  useStudentTabTitle(
    !sessionId || sessionId.includes('/') || pointer?.excluded
      ? undefined
      : joinStatus === 'joined'
        ? session?.activityTitle
        : periodStep
          ? periodTitle
          : t('studentJoin.title')
  );

  if (!sessionId || sessionId.includes('/')) {
    return (
      <ErrorScreen message="Invalid activity link. Please ask your teacher for the correct URL." />
    );
  }

  if (pointer?.excluded) {
    return <AssignmentExcludedNotice />;
  }

  if (periodStep && joinStatus !== 'joined') {
    return (
      <StudentPeriodPicker
        title={periodTitle}
        periods={periodStep}
        pendingPeriod={joinStatus === 'loading' ? selectedPeriod : null}
        onPick={(period) => void handlePeriodPick(period)}
        error={error}
        optionTourId="student.video-activity.period-option"
        onBack={() => {
          setPeriodStep(null);
          setSelectedPeriod(null);
        }}
        backTourId="student.video-activity.period-back"
      />
    );
  }

  if (joinStatus !== 'joined') {
    if (staffGate.screen) return staffGate.screen;
    if (autoJoin) {
      if (ssoAutoJoinError || error) {
        return (
          <ErrorScreen
            message={error ?? ssoAutoJoinError ?? ''}
            backToAssignments={isStudentRole}
          />
        );
      }
      return <FullPageLoader message="Joining activity…" />;
    }

    if (anonGate === 'pending') {
      return <FullPageLoader message="Loading…" />;
    }
    if (anonGate === 'blocked') {
      return (
        <AnonymousJoinBlockedScreen nextTarget={window.location.pathname} />
      );
    }

    return (
      <StudentPinJoinCard
        title={t('studentJoin.title')}
        intro={t('studentJoin.pinIntro')}
        pin={pin}
        onPinChange={setPin}
        pinTourId="student.video-activity.pin"
        onSubmit={() => void handleJoin()}
        submitTourId="student.video-activity.join"
        busy={joinStatus === 'loading' || lookingUp}
        error={error}
      />
    );
  }

  const attemptLimit = session?.sessionOptions?.attemptLimit ?? null;
  const completedCount = myResponse?.completedAttempts ?? 0;
  const atCap = attemptLimit !== null && completedCount >= attemptLimit;
  const retakeWaiting =
    retakePending &&
    gated &&
    !canEnter &&
    !resultsPublishedToStudent(session, myResponse);
  const attemptsLeftNow =
    isStudentRole &&
    !isViewOnly &&
    !isLive &&
    session != null &&
    session.status !== 'ended' &&
    canRetakeVideoNow(session, periodKeys, authedUid, pointer) &&
    myResponse != null &&
    isVaResponseCompleted(myResponse)
      ? remainingAttempts(
          attemptLimit,
          Math.max(myResponse.completedAttempts ?? 0, 1)
        )
      : null;
  if (
    (videoEnded ||
      (myResponse != null && isVaResponseCompleted(myResponse)) ||
      atCap ||
      liveEnded) &&
    !retakeWaiting
  ) {
    const scoredQuestions = scoredVideoActivityQuestions(
      session,
      sortedQuestions
    );
    const answeredCount = isLive
      ? scoredQuestions.filter((q) =>
          myResponse?.answers.some((a) => a.questionId === q.id)
        ).length
      : isViewOnly
        ? viewOnlyAnsweredIds.size
        : (myResponse?.answers.length ?? 0);
    const totalQuestions = scoredQuestions.length;
    const correctnessQuestions = scoredQuestions.filter((q) => {
      if (q.type !== 'SA') return true;
      const a = myResponse?.answers.find((x) => x.questionId === q.id);
      return !a || a.isCorrect !== undefined;
    });
    const correctTotal = correctnessQuestions.length;
    const published = resolveResultsVisibility(session, myResponse);
    const showScore = published.visibility !== 'none';
    const correct = showScore
      ? correctnessQuestions.filter(
          (q) =>
            myResponse?.answers.find((x) => x.questionId === q.id)
              ?.isCorrect === true
        ).length
      : 0;
    const verdictsWithheld =
      showScore && !isLive && myResponse?.verdictsWithheld === true;
    const lastAnsweredAt = Math.max(
      0,
      ...(myResponse?.answers ?? []).map((a) => a.answeredAt ?? 0)
    );
    const scoreIsStale =
      showScore &&
      !isLive &&
      typeof published.publishedAt === 'number' &&
      lastAnsweredAt > published.publishedAt + 5000;
    const withheldScore =
      !scoreIsStale && typeof myResponse?.score === 'number'
        ? myResponse.score
        : null;
    const answeredSincePublish =
      typeof published.publishedAt === 'number' &&
      lastAnsweredAt > published.publishedAt + 5000;
    const shownPercent =
      withheldScore !== null && !answeredSincePublish
        ? withheldScore
        : Math.round((correct / correctTotal) * 100);
    const questionsHidden =
      showScore && totalQuestions === 0 && withheldScore !== null;

    return (
      <ResultsProtectionGate
        protection={showScore ? published.protection : undefined}
        guards={!isViewOnly}
        publishedAt={published.publishedAt}
        responseDocPath={
          session && responseDocId
            ? `video_activity_sessions/${session.id}/responses/${responseDocId}`
            : null
        }
        tabWarnings={myResponse?.resultsTabWarnings ?? 0}
        lockedOut={myResponse?.resultsLockedOut === true}
        backHref={isStudentRole ? '/my-assignments' : undefined}
        pin={myResponse?.pin}
        schoolProfile={
          showScore &&
          resultsRequireSchoolProfile(
            session?.sessionOptions ?? {},
            pointer?.override
          )
        }
      >
        <div className="h-screen h-dvh overflow-y-auto bg-linear-to-b from-white to-slate-100">
          <div className="min-h-full flex flex-col items-center justify-center p-4">
            <div className="w-full max-w-sm">
              <div className="bg-white rounded-2xl shadow-xs shadow-slate-900/5 border border-slate-200 overflow-hidden text-center">
                <div className="bg-emerald-50 border-b border-emerald-200 px-5 py-6">
                  <Trophy className="w-10 h-10 text-emerald-600 mx-auto mb-2" />
                  <h2 className="text-emerald-700 font-black text-xl">
                    Activity Complete!
                  </h2>
                </div>

                <div className="p-6 flex flex-col gap-4">
                  <p className="text-slate-700 font-medium">Great work!</p>

                  {(verdictsWithheld || scoreIsStale || questionsHidden) && (
                    <div className="bg-brand-blue-lighter border border-brand-blue-primary/15 rounded-2xl p-5">
                      {withheldScore !== null ? (
                        <p className="text-5xl font-black text-brand-blue-primary">
                          {withheldScore}%
                        </p>
                      ) : (
                        <p className="text-slate-500 text-sm font-medium">
                          Your teacher is still marking your answers.
                        </p>
                      )}
                    </div>
                  )}

                  {!verdictsWithheld &&
                    !scoreIsStale &&
                    showScore &&
                    correctTotal > 0 && (
                      <div className="bg-brand-blue-lighter border border-brand-blue-primary/15 rounded-2xl p-5">
                        <p className="text-5xl font-black text-brand-blue-primary">
                          {shownPercent}%
                        </p>
                        <p className="text-slate-500 text-sm font-medium mt-1">
                          {correct} of {correctTotal} correct
                        </p>
                        {correctTotal < totalQuestions && (
                          <p className="text-slate-500 text-xs mt-1">
                            Your teacher is still marking{' '}
                            {totalQuestions - correctTotal === 1
                              ? '1 answer'
                              : `${totalQuestions - correctTotal} answers`}
                            .
                          </p>
                        )}
                      </div>
                    )}

                  {answeredCount < totalQuestions && (
                    <p className="text-slate-500 text-sm">
                      {totalQuestions - answeredCount} question(s) were skipped.
                    </p>
                  )}

                  {hasReachedTabWarningThreshold(
                    myResponse?.tabSwitchWarnings ?? 0,
                    tabWarningThreshold
                  ) && (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-700 text-sm">
                      Auto-submitted because you left the activity tab{' '}
                      {tabWarningThreshold === 1
                        ? 'once'
                        : `${tabWarningThreshold} times`}
                      .
                    </div>
                  )}

                  {liveNeedsComplete && liveCompleteStuck ? (
                    <div className="flex flex-col items-center gap-3">
                      <p
                        role="alert"
                        className="text-sm font-bold text-red-600"
                      >
                        Couldn&rsquo;t submit. Check your connection.
                      </p>
                      <Button
                        {...tourAttr('student.video-activity.finish-retry')}
                        type="button"
                        onClick={() => {
                          setLiveCompleteStuck(false);
                          setLiveCompleteRetry(0);
                        }}
                        textCase="sentence"
                        shape="pill"
                        className="min-h-[44px]"
                      >
                        Try again
                      </Button>
                    </div>
                  ) : finishSaving || liveNeedsComplete ? (
                    <div
                      role="status"
                      className="flex items-center justify-center gap-2 text-slate-600 text-sm font-bold"
                    >
                      <Spinner
                        size="sm"
                        className="motion-reduce:animate-none"
                      />
                      Submitting your results. Keep this tab open.
                    </div>
                  ) : (
                    <div className="flex items-center justify-center gap-2 text-emerald-600 text-sm font-bold">
                      <CheckCircle2 className="w-4 h-4" />
                      {moduleHref
                        ? 'Results submitted'
                        : 'Results submitted to your teacher'}
                    </div>
                  )}

                  {attemptsLeftNow !== null &&
                    !finishSaving &&
                    !liveNeedsComplete && (
                      <AttemptsLeftNote
                        left={attemptsLeftNow}
                        onTryAgain={() => window.location.reload()}
                      />
                    )}

                  {(isStudentRole || moduleHref) &&
                    !finishSaving &&
                    !liveNeedsComplete && (
                      <a
                        {...tourAttr('student.video-activity.back-link')}
                        href={moduleHref ?? '/my-assignments'}
                        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-brand-blue-primary py-3 font-bold text-white hover:bg-brand-blue-dark"
                      >
                        {moduleHref ? 'Continue' : 'Back to my assignments'}
                        {moduleHref && (
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        )}
                      </a>
                    )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </ResultsProtectionGate>
    );
  }

  if (gated && session && !entered) {
    if (!canEnter) {
      return (
        <StudentPeriodLockedScreen
          title={session.activityTitle}
          lock={periodLockState(
            session,
            periodKeys,
            windowGated ? studentWindow.now : periodNow,
            authedUid,
            windowGated ? studentWindow : null
          )}
          started={!retakePending && (myResponse?.answers.length ?? 0) > 0}
        />
      );
    }
    return <FullPageLoader message="Loading activity…" />;
  }

  const answeredCount = isViewOnly
    ? viewOnlyAnsweredIds.size
    : (myResponse?.answers.length ?? 0);
  const totalQuestions = sortedQuestions.length;

  const working =
    joinStatus === 'joined' &&
    session?.status === 'active' &&
    !isViewOnly &&
    !periodHold &&
    (myResponse == null || !isVaResponseCompleted(myResponse));
  const protections = effectivePageProtections(
    session?.sessionOptions ?? {},
    pointer?.override
  );
  const shellOverlays = (
    <>
      <PageProtectionGuards
        protections={{
          blockClipboard: protections.blockClipboard && working,
          blockPrint: protections.blockPrint && working,
          fullscreen: protections.fullscreen && working,
          schoolProfile: protections.schoolProfile && working,
        }}
        wholePage
      />
      {/* Resume prompt — covers the player on first render after a teacher
          unlock so the student knows what happened before they touch
          anything. */}
      {showResumeModal && (
        <AlertOverlay
          layer="panel"
          className="bg-emerald-900/95"
          icon={<UnlockIcon className="w-20 h-20 text-emerald-300 mb-6" />}
          title="Attempt Unlocked"
          body={
            <>
              <p className="text-emerald-100 text-lg max-w-md mb-2">
                Your teacher reopened this. Your answers are saved.
              </p>
              <p className="text-amber-200 text-sm max-w-md mb-8">
                If you leave this tab or open another window again, your work
                submits automatically.
              </p>
            </>
          }
        >
          <button
            {...tourAttr('student.video-activity.resume')}
            onClick={() => setShowResumeModal(false)}
            className="px-8 py-4 bg-white text-emerald-900 font-bold rounded-xl active:scale-95 transition-transform"
          >
            Resume Activity
          </button>
        </AlertOverlay>
      )}

      <StudentOfflineBanner />
      <TabStrikeWarning
        policy={tabPolicy}
        layer="panel"
        dismissAttrs={tourAttr('student.video-activity.tab-warning-return')}
      />

      {/* Persistent "one strike and you're out" banner for unlocked
          attempts. Sits above the top bar so it's visible alongside the
          progress counter. */}
      {myResponse?.unlocked && !showResumeModal && (
        <div className="flex items-start gap-2 px-4 py-2 bg-amber-50 border-b border-amber-200 text-amber-700 text-xs shrink-0">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Your teacher unlocked your attempt.{' '}
            <strong>
              Leaving this tab once more will submit your activity
            </strong>{' '}
            — no further warnings.
          </span>
        </div>
      )}
    </>
  );

  if (isLive && session) {
    return (
      <VideoActivityLiveStudent
        session={session}
        questions={sortedQuestions}
        answers={myResponse?.answers ?? []}
        checkAnswer={checkAnswer}
        submitAnswer={submitAnswer}
        onCheckError={handleLiveCheckError}
        readOnly={isViewOnly}
        paused={periodPaused}
      >
        {shellOverlays}
      </VideoActivityLiveStudent>
    );
  }

  return (
    <div className="h-screen h-dvh overflow-hidden bg-linear-to-b from-white to-slate-100 flex flex-col relative">
      {shellOverlays}

      {/* Top bar */}
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <PlayCircle className="w-4 h-4 text-brand-red-primary" />
          <span className="text-slate-900 font-bold text-sm truncate max-w-48">
            {session?.activityTitle}
          </span>
        </div>
        <span className="text-slate-500 text-xs font-medium">
          {answeredCount}/{totalQuestions} answered
        </span>
      </div>

      {/* Video area */}
      <div className="flex-1 flex flex-col" style={{ minHeight: 0 }}>
        <div
          className="px-4 md:px-6 py-4 md:py-6 flex-1"
          style={{ minHeight: 0 }}
        >
          <div className="w-full h-full max-w-5xl mx-auto flex items-center justify-center">
            <div className="relative aspect-video h-full w-auto max-w-full rounded-2xl overflow-hidden border border-slate-800 bg-black shadow-2xl">
              <VideoPlayer
                youtubeUrl={session?.youtubeUrl ?? ''}
                questions={sortedQuestions}
                answeredQuestionIds={passedQuestionIds}
                onQuestionTrigger={handleQuestionTrigger}
                onVideoEnd={handleVideoEnd}
                questionVisible={activeQuestion !== null || activeNote !== null}
                allowSkipping={session?.settings?.allowSkipping ?? false}
                autoPlay={session?.settings?.autoPlay ?? false}
                seekRequest={seekRequest}
                startSeconds={resumeSeconds}
                playheadRef={playheadRef}
                paused={periodPaused}
                clip={session?.clip}
                notes={session?.notes}
                onNoteTrigger={setActiveNote}
              />

              {periodPaused && (
                <StudentPeriodPausedOverlay
                  closed={windowGated && studentWindow.state === 'closed'}
                  alone={gateReason === 'student-paused'}
                />
              )}

              {finishPending && !periodPaused && (
                <div className="absolute inset-0 z-30 bg-slate-900/80 flex flex-col items-center justify-center gap-4 p-6 text-center">
                  <p role="alert" className="text-sm font-bold text-white">
                    Couldn&rsquo;t submit. Check your connection.
                  </p>
                  <button
                    {...tourAttr('student.video-activity.finish')}
                    onClick={() => void handleVideoEnd()}
                    className="px-8 py-4 bg-white text-slate-900 font-bold rounded-xl active:scale-95 transition-transform"
                  >
                    Finish activity
                  </button>
                </div>
              )}

              {activeNote && !activeQuestion && !periodPaused && (
                <div className="absolute inset-0 z-20 bg-black/60 backdrop-blur-[1px] flex items-center justify-center overflow-y-auto p-2 sm:p-4">
                  <NoteOverlay
                    note={activeNote}
                    onContinue={() => setActiveNote(null)}
                  />
                </div>
              )}

              {activeQuestion && !periodPaused && (
                <div className="absolute inset-0 z-20 bg-black/60 backdrop-blur-[1px] flex items-center justify-center overflow-y-auto p-2 sm:p-4">
                  <QuestionOverlay
                    key={`${activeQuestion.id}-${overlayNonce}`}
                    question={activeQuestion}
                    checkAnswer={(answer) =>
                      guardedCheckAnswer(activeQuestion.id, answer)
                    }
                    onAnswer={handleAnswer}
                    questionIndex={
                      sortedQuestions.findIndex(
                        (q) => q.id === activeQuestion.id
                      ) + 1
                    }
                    totalQuestions={totalQuestions}
                    requireCorrectAnswer={answerRules.requireCorrectAnswer}
                    showResult={answerRules.showResult}
                    revealAnswer={answerRules.revealAnswer}
                    optionSeed={optionSeed}
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        {!activeQuestion && (
          <div className="w-full px-4 md:px-6 pb-4 md:pb-6 pt-3">
            <div className="max-w-5xl mx-auto bg-white border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-700">
              {totalQuestions > 0
                ? 'Watch the video. Questions will appear on top of the video at each checkpoint.'
                : 'Watch the video to complete this activity.'}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const FullPageLoader: React.FC<{ message: string }> = ({ message }) => (
  <PageLoader label={message} className="bg-slate-50" />
);

const ErrorScreen: React.FC<{
  message: string;
  backToAssignments?: boolean;
}> = ({ message, backToAssignments = false }) => (
  <div className="min-h-screen bg-linear-to-b from-white to-slate-100 flex flex-col items-center justify-center gap-3 p-6">
    <AlertCircle className="w-8 h-8 text-red-500" />
    <p className="text-slate-700 text-sm text-center">{message}</p>
    <Button
      {...tourAttr('student.video-activity.error-retry')}
      type="button"
      onClick={() => window.location.reload()}
      textCase="sentence"
      shape="pill"
      className="min-h-[44px]"
    >
      Try again
    </Button>
    {backToAssignments && (
      <a
        {...tourAttr('student.video-activity.back-link')}
        href="/my-assignments"
        className="inline-flex min-h-[44px] items-center px-5 text-sm font-bold text-brand-blue-primary"
      >
        Back to my assignments
      </a>
    )}
  </div>
);
