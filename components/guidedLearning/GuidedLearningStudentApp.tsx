import { Button } from '@/components/common/Button';
import { tourAttr } from '@/config/tourAnchors';
import React, {
  useState,
  useEffect,
  useReducer,
  useRef,
  useLayoutEffect,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  Trophy,
  XCircle,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useStudentAuthBootstrap } from '@/hooks/useStudentAuthBootstrap';
import { usePeriodGate } from '@/hooks/usePeriodGate';
import { logError } from '@/utils/logError';
import { studentPreviewBlocksWrite } from '@/utils/viewAsTab';
import { useDialog } from '@/context/useDialog';
import { useGuidedLearningSessionStudent } from '@/hooks/useGuidedLearningSession';
import { useGuidedLearningProgress } from '@/hooks/useGuidedLearningProgress';
import { useMyGradedGuidedLearningResponse } from '@/hooks/useMyGradedGuidedLearningResponse';
import { useStudentAssignmentPointer } from '@/hooks/useStudentAssignmentPointer';
import { AssignmentExcludedNotice } from '@/components/student/AssignmentExcludedNotice';
import { useStaffAudienceGate } from '@/components/student/useStaffAudienceGate';
import { isStaffAudience, staffResponseFields } from '@/utils/staffAudience';
import { GuidedLearningResponse, GuidedLearningSession } from '@/types';
import { GuidedLearningPlayer } from '@/components/widgets/GuidedLearning/components/GuidedLearningPlayer';
import { useServerNow } from '@/hooks/useServerNow';
import {
  getServerNow,
  resyncServerTime,
  syncServerTime,
} from '@/utils/serverTime';
import { useStudentWindow } from '@/hooks/useStudentWindow';
import { resolveResultsVisibility } from '@/utils/quizResultsVisibility';
import { ResultsProtectionGate } from '@/components/student/ResultsProtectionGate';
import {
  CompletionScreen,
  ErrorScreen,
  FullPageLoader,
  StartScreen,
} from './GuidedLearningStudentScreens';
import { GuidedLearningClosedScreen } from './GuidedLearningClosedScreen';
import { StudentPeriodLockedScreen } from '@/components/student/StudentPeriodScreens';
import { periodLockState } from '@/components/student/periodLockState';
import { StudentPeriodPausedOverlay } from '@/components/student/StudentPeriodPausedOverlay';
import {
  deriveGLStudentScreen,
  glFlowReducer,
  initialGLFlow,
  initialResponseLoad,
  loadedResponse,
  responseLoadReducer,
} from './glStudentViewState';
import type { StepEvent } from '@/components/widgets/GuidedLearning/types/stage';
import { useStudentTabTitle } from '@/hooks/useStudentTabTitle';
import { pickResponseClass } from '@/utils/responseClass';

const GL_TITLED_SCREENS = new Set([
  'start',
  'periodLocked',
  'playing',
  'completed',
  'returningSubmitted',
]);

const GL_SESSIONS_COLLECTION = 'guided_learning_sessions';

type ResponseAnswers = GuidedLearningResponse['answers'];

// eslint-disable-next-line react-refresh/only-export-components
export function mergeAnswers(
  saved: ResponseAnswers,
  local: ResponseAnswers
): ResponseAnswers {
  const localIds = new Set(local.map((a) => a.stepId));
  return [...saved.filter((a) => !localIds.has(a.stepId)), ...local];
}

const NAV_FOOTER_CLEARANCE_PX = 68;

export const GuidedLearningStudentApp: React.FC = () => {
  const { t } = useTranslation();
  const {
    ready: authReady,
    failed: authFailed,
    uid: anonymousUid,
    isStudentRole,
    classIds: claimClassIds,
  } = useStudentAuthBootstrap({
    readClaims: true,
    label: 'GuidedLearningStudentApp',
  });

  if (!authReady) return <FullPageLoader />;
  if (authFailed) return <ErrorScreen message={t('glStudent.error.connect')} />;
  if (!anonymousUid) return <FullPageLoader />;

  return (
    <StudentExperience
      anonymousUid={anonymousUid}
      isStudentRole={isStudentRole}
      claimClassIds={claimClassIds}
    />
  );
};

const StudentExperience: React.FC<{
  anonymousUid: string;
  isStudentRole: boolean;
  claimClassIds?: string[];
}> = ({ anonymousUid, isStudentRole, claimClassIds = [] }) => {
  const sessionId =
    window.location.pathname.split('/guided-learning/')[1] ?? '';
  const {
    session,
    loading,
    error,
    submitResponse,
    periodKeys = [],
    contentPending = false,
    takeSeat,
  } = useGuidedLearningSessionStudent(sessionId, anonymousUid);
  const { t } = useTranslation();
  const isViewOnly = session?.assignmentMode === 'view-only';
  const staffGate = useStaffAudienceGate(isStaffAudience(session));

  const wroteViewRef = React.useRef<string | null>(null);
  useEffect(() => {
    syncServerTime(anonymousUid);
  }, [anonymousUid]);
  useEffect(() => {
    if (!isViewOnly || !sessionId || !anonymousUid) return;
    if (studentPreviewBlocksWrite()) return;
    if (wroteViewRef.current === sessionId) return;
    wroteViewRef.current = sessionId;
    void addDoc(collection(db, GL_SESSIONS_COLLECTION, sessionId, 'views'), {
      viewedAt: serverTimestamp(),
    }).catch((err) => {
      logError('GuidedLearningStudentApp.viewLog', err, { sessionId });
    });
  }, [isViewOnly, sessionId, anonymousUid]);

  const [pin, setPin] = useState('');
  const [classPeriod, setClassPeriod] = useState<string | null>(null);
  const [flow, dispatchFlow] = useReducer(glFlowReducer, initialGLFlow);
  const started = flow.kind !== 'notStarted';
  const submitting = flow.kind === 'playing' && flow.submit === 'submitting';
  const submitFailed = flow.kind === 'playing' && flow.submit === 'failed';
  const reachedEnd = flow.kind === 'playing' && flow.reachedEnd;
  const endCardOpen = flow.kind === 'playing' && flow.endCardOpen;
  const replayKey = flow.kind === 'notStarted' ? 0 : flow.replayKey;
  const [answers, setAnswers] = useState<ResponseAnswers>([]);
  const answersRef = useRef<ResponseAnswers>([]);
  const responseCreatedRef = useRef(false);
  const seededRef = useRef(false);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const { showConfirm } = useDialog();
  const shouldSubscribeResponse = !!sessionId && !!anonymousUid && !isViewOnly;
  const [responseLoad, dispatchResponse] = useReducer(
    responseLoadReducer,
    shouldSubscribeResponse,
    initialResponseLoad
  );
  if ((responseLoad.kind !== 'off') !== shouldSubscribeResponse) {
    dispatchResponse({ type: 'subscribed', on: shouldSubscribeResponse });
  }
  const myResponse = useMyGradedGuidedLearningResponse(
    session,
    loadedResponse(responseLoad)
  );
  useEffect(() => {
    if (!shouldSubscribeResponse) return;
    const unsub = onSnapshot(
      doc(db, GL_SESSIONS_COLLECTION, sessionId, 'responses', anonymousUid),
      (snap) => {
        const data = snap.exists()
          ? (snap.data() as GuidedLearningResponse)
          : null;
        if (data) responseCreatedRef.current = true;
        if (
          data &&
          !seededRef.current &&
          typeof data.completedAt !== 'number'
        ) {
          seededRef.current = true;
          const merged = mergeAnswers(
            Array.isArray(data.answers) ? data.answers : [],
            answersRef.current
          );
          answersRef.current = merged;
          setAnswers(merged);
          if (data.pin) setPin((p) => p || (data.pin ?? ''));
          if (data.classPeriod)
            setClassPeriod((c) => c ?? data.classPeriod ?? null);
        }
        dispatchResponse({ type: 'snapshot', response: data });
      },
      (err) => {
        logError('GuidedLearningStudentApp.responseListener', err, {
          sessionId,
        });
        dispatchResponse({ type: 'listenerError' });
      }
    );
    return unsub;
  }, [sessionId, anonymousUid, shouldSubscribeResponse]);
  const pointer = useStudentAssignmentPointer(
    isStudentRole ? anonymousUid : null,
    sessionId || null,
    isStudentRole && !isViewOnly,
    { sessionId, teacherUid: session?.teacherUid, kind: 'guided-learning' }
  );
  const timeMultiplier = pointer?.override?.timeMultiplier;

  const startedAt = React.useRef<number>(0);
  useEffect(() => {
    if (startedAt.current === 0) {
      startedAt.current = Date.now();
    }
  }, []);

  const studentWindow = useStudentWindow(session, pointer);
  const windowGated = studentWindow.enforced && !isViewOnly;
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
    uid: anonymousUid,
    active: !isViewOnly,
    readyToEnter: started && !contentPending,
    ownWindow: {
      enforced: studentWindow.enforced,
      open: studentWindow.state === 'open',
    },
  });
  const closeAt = session?.closeAt;
  const closeNow = useServerNow(typeof closeAt === 'number' ? 5000 : null);
  const isClosed = windowGated
    ? studentWindow.state === 'closed'
    : typeof closeAt === 'number' && closeNow >= closeAt;
  const closedRef = useRef(isClosed);
  const pausedRef = useRef(periodPaused);
  useLayoutEffect(() => {
    closedRef.current = isClosed;
    pausedRef.current = periodPaused;
  });
  const [seatError, setSeatError] = useState<string | null>(null);
  const [seating, setSeating] = useState(false);

  const saveResponse = (completedAt: number | null): Promise<void> => {
    const trimmedPin = isStudentRole ? undefined : pin.trim() || undefined;
    const classId =
      periodKeys[0] ??
      (session && !perPeriod
        ? pickResponseClass(session, claimClassIds, {
            classPeriod,
            preferred: [pointer?.classId],
          })
        : undefined);
    const run = async () => {
      const response: GuidedLearningResponse = {
        sessionId,
        studentAnonymousId: anonymousUid,
        pin: trimmedPin,
        answers: answersRef.current,
        startedAt: startedAt.current,
        completedAt,
        score: null,
        ...(classPeriod ? { classPeriod } : {}),
        ...(classId ? { classId } : {}),
        ...staffResponseFields(staffGate.identity),
      };
      if (responseCreatedRef.current) {
        await submitResponse(response, { exists: true });
      } else {
        await submitResponse(response);
      }
      responseCreatedRef.current = true;
    };
    const write = saveChainRef.current.then(run);
    saveChainRef.current = write.catch(() => undefined);
    return write;
  };

  const isPermissionDenied = (err: unknown) =>
    (err as { code?: string } | null)?.code === 'permission-denied';

  const handleAnswer = (
    stepId: string,
    answer: string | string[],
    isCorrect: boolean | null
  ) => {
    const next = mergeAnswers(answersRef.current, [
      { stepId, answer, isCorrect },
    ]);
    answersRef.current = next;
    setAnswers(next);
    if (isViewOnly || periodPaused) return;
    saveResponse(null).catch((err: unknown) => {
      if (perPeriod && isPermissionDenied(err)) freeze();
      else logError('GuidedLearningStudentApp.saveAnswer', err, { sessionId });
    });
  };

  const handleComplete = async () => {
    if (!session || submitting) return;
    if (isViewOnly) {
      dispatchFlow({ type: 'finishedWithoutSaving' });
      return;
    }
    if (perPeriod && periodPaused) return;
    dispatchFlow({ type: 'submitStarted' });
    try {
      const save = () => saveResponse(getServerNow());
      try {
        await save();
      } catch (err) {
        const closeAt = session.closeAt;
        const closedNow =
          closedRef.current ||
          (typeof closeAt === 'number' && getServerNow() >= closeAt);
        if (!isPermissionDenied(err) || closedNow) throw err;
        await resyncServerTime(anonymousUid);
        if (perPeriod && pausedRef.current) throw err;
        await save();
      }
      dispatchFlow({ type: 'submitSucceeded' });
    } catch (err) {
      if (perPeriod && isPermissionDenied(err)) {
        freeze();
        dispatchFlow({ type: 'submitRefused' });
      } else {
        logError('GuidedLearningStudentApp.submit', err, { sessionId });
        dispatchFlow({ type: 'submitFailed' });
      }
    }
  };

  const { onStepEvent, stored: storedProgress } = useGuidedLearningProgress({
    sessionId,
    uid: anonymousUid,
    enabled: !!session && !pointer?.excluded,
    stepIds: session?.publicSteps.map((s) => s.id) ?? [],
    ...(gated ? { paused: periodHold } : {}),
  });

  const stepCount = session?.publicSteps.length ?? 0;
  const progressAtEnd =
    replayKey === 0 &&
    stepCount > 0 &&
    !!storedProgress &&
    (storedProgress.completed ||
      storedProgress.furthestStepIdx >= stepCount - 1);
  const [sawLastStep, setSawLastStep] = useState(false);
  const handleStepEvent = (e: StepEvent) => {
    if (e.type === 'enter' && e.stepId === session?.publicSteps.at(-1)?.id)
      setSawLastStep(true);
    onStepEvent(e);
  };

  const handleDone = async () => {
    if (!session || submitting) return;
    if (!submitFailed) {
      const answered = new Set(answersRef.current.map((a) => a.stepId));
      const unanswered = session.publicSteps.filter(
        (s) => s.interactionType === 'question' && !answered.has(s.id)
      ).length;
      const early =
        session.mode !== 'explore' &&
        !reachedEnd &&
        !progressAtEnd &&
        !sawLastStep;
      if (unanswered > 0 || early) {
        const ok = await showConfirm(
          unanswered > 0
            ? t('glStudent.confirmSubmit.unanswered', { count: unanswered })
            : t('glStudent.confirmSubmit.early'),
          {
            title: t('glStudent.confirmSubmit.title'),
            confirmLabel: t('glStudent.confirmSubmit.submit'),
            cancelLabel: t('glStudent.confirmSubmit.keepGoing'),
          }
        );
        if (!ok) return;
      }
    }
    await handleComplete();
  };

  const handleStart = async () => {
    const periods = session?.periodNames ?? [];
    const pickedPeriod =
      classPeriod ?? (periods.length === 1 ? periods[0] : null);
    if (!isViewOnly && periods.length === 1 && !classPeriod) {
      setClassPeriod(periods[0]);
    }
    if (perPeriod) {
      if (seating) return;
      setSeating(true);
      setSeatError(null);
      try {
        const seated = await takeSeat(pickedPeriod, claimClassIds);
        if (!seated) {
          setSeatError(t('glStudent.error.notInClass'));
          return;
        }
      } catch (err) {
        logError('GuidedLearningStudentApp.seat', err, { sessionId });
        setSeatError(t('glStudent.error.joinFailed'));
        return;
      } finally {
        setSeating(false);
      }
    }
    dispatchFlow({ type: 'started' });
  };

  const screen = deriveGLStudentScreen({
    sessionLoading: loading,
    sessionError: error,
    hasSession: !!session,
    excluded: pointer?.excluded === true,
    flow,
    response: responseLoad,
    isClosed,
    perPeriod,
    gated,
    assessmentMode: session?.accessMode === 'assessment',
    isStudentRole,
    entered,
    canEnter,
  });

  useStudentTabTitle(
    !staffGate.screen && GL_TITLED_SCREENS.has(screen.kind)
      ? session?.title
      : undefined
  );

  if (screen.kind === 'loading') return <FullPageLoader />;
  if (screen.kind === 'loadError') {
    return <ErrorScreen message={screen.message} />;
  }
  if (screen.kind === 'notFound' || !session) {
    return <ErrorScreen message={t('glStudent.error.notFound')} />;
  }
  if (staffGate.screen) return staffGate.screen;

  switch (screen.kind) {
    case 'excluded':
      return <AssignmentExcludedNotice />;
    case 'statusFailed':
      return <ErrorScreen message={t('glStudent.error.statusFailed')} />;
    case 'awaitingResponse':
      return <FullPageLoader />;
    case 'returningSubmitted': {
      const submitted = myResponse ?? screen.response;
      const { visibility, revealedAnswers, protection, publishedAt } =
        resolveResultsVisibility(session, submitted);
      if (visibility !== 'none') {
        return (
          <ResultsProtectionGate
            protection={protection}
            publishedAt={publishedAt}
            responseDocPath={`guided_learning_sessions/${session.id}/responses/${submitted.studentAnonymousId}`}
            tabWarnings={submitted.resultsTabWarnings ?? 0}
            lockedOut={submitted.resultsLockedOut === true}
            pin={submitted.pin}
            dark
          >
            <PublishedGLReview
              session={session}
              myResponse={submitted}
              visibility={visibility}
              revealedAnswers={revealedAnswers}
            />
          </ResultsProtectionGate>
        );
      }
      return (
        <CompletionScreen
          session={session}
          isViewOnly={false}
          visibility="none"
          onReplay={() => undefined}
        />
      );
    }
    case 'completed':
      return (
        <CompletionScreen
          session={session}
          isViewOnly={isViewOnly}
          visibility={resolveResultsVisibility(session, myResponse).visibility}
          onReplay={() => {
            answersRef.current = [];
            setAnswers([]);
            setSawLastStep(false);
            dispatchFlow({ type: 'replay' });
            startedAt.current = Date.now();
          }}
        />
      );
    case 'closed':
      return <GuidedLearningClosedScreen session={session} />;
    case 'needsSignIn':
      return <ErrorScreen message={t('glStudent.error.needsSignIn')} />;
    case 'start':
      return (
        <StartScreen
          session={session}
          pin={pin}
          onPinChange={setPin}
          selectedPeriod={classPeriod}
          onPeriodChange={setClassPeriod}
          isViewOnly={isViewOnly}
          signedIn={isStudentRole}
          staffName={
            staffGate.identity
              ? staffGate.identity.staffName || staffGate.identity.staffEmail
              : undefined
          }
          onStart={() => void handleStart()}
          error={seatError}
          busy={seating}
        />
      );
    case 'periodLocked':
      return (
        <StudentPeriodLockedScreen
          title={session.title}
          lock={periodLockState(
            session,
            periodKeys,
            windowGated ? studentWindow.now : periodNow,
            anonymousUid,
            windowGated ? studentWindow : null
          )}
        />
      );
    case 'enteringPeriod':
      return <FullPageLoader message={t('glStudent.loadingActivity')} />;
    case 'playing':
      break;
  }

  const setForPlayer = {
    id: session.id,
    schemaVersion: session.schemaVersion,
    title: session.title,
    imageUrls: session.imageUrls,
    imageKinds: session.imageKinds,
    videoTrims: session.videoTrims,
    steps: session.publicSteps,
    mode: session.mode,
    createdAt: session.createdAt,
    updatedAt: session.createdAt,
    hotspotPulse: session.hotspotPulse,
    imageTransition: session.imageTransition,
    welcomeEnabled: session.welcomeEnabled,
    welcomeMessage: session.welcomeMessage,
    watchPace: session.watchPace,
  };

  return (
    <div className="h-screen h-dvh overflow-hidden bg-slate-950">
      <div className="h-full relative" style={{ containerType: 'size' }}>
        <GuidedLearningPlayer
          key={`gl-player-${replayKey}`}
          set={
            setForPlayer as Parameters<typeof GuidedLearningPlayer>[0]['set']
          }
          onAnswer={handleAnswer}
          initialAnsweredStepIds={answers.map((a) => a.stepId)}
          initialAnswers={answers}
          resumeServerIdx={
            replayKey === 0 ? storedProgress?.furthestStepIdx : undefined
          }
          teacherMode={false}
          timeMultiplier={timeMultiplier}
          onStepEvent={handleStepEvent}
          autoPlay
          held={periodPaused || endCardOpen}
          onReachedEnd={() => dispatchFlow({ type: 'reachedEnd' })}
        />
        {endCardOpen && !periodPaused && (
          <FinishedCard
            submitting={submitting}
            onSubmit={() => void handleDone()}
            onBack={() => dispatchFlow({ type: 'endCardDismissed' })}
          />
        )}
        {periodPaused && (
          <StudentPeriodPausedOverlay
            closed={windowGated && studentWindow.state === 'closed'}
            alone={gateReason === 'student-paused'}
          />
        )}
        <div
          hidden={periodPaused}
          className="absolute right-3 z-40 flex flex-col items-end gap-2"
          style={{
            bottom:
              session.mode === 'explore'
                ? 'max(env(safe-area-inset-bottom, 0px), 0.75rem)'
                : `calc(max(env(safe-area-inset-bottom, 0px), 0.75rem) + ${NAV_FOOTER_CLEARANCE_PX}px)`,
          }}
        >
          {submitFailed && !submitting && (
            <p
              role="alert"
              className="flex items-center gap-1.5 rounded-lg bg-slate-900/95 border border-red-400/40 px-3 py-1.5 text-sm text-red-200 shadow-xl"
            >
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              {t('glStudent.submitFailed')}
            </p>
          )}
          <Button
            {...tourAttr('student.guided-learning.done')}
            onClick={() => void handleDone()}
            disabled={submitting}
            type="button"
            variant="success"
            textCase="sentence"
            shape="xl"
            className="backdrop-blur-xs"
          >
            {submitting
              ? t('glStudent.submitting')
              : submitFailed
                ? t('glStudent.retry')
                : t('glStudent.done')}
          </Button>
        </div>
      </div>
    </div>
  );
};

const FinishedCard: React.FC<{
  submitting: boolean;
  onSubmit: () => void;
  onBack: () => void;
}> = ({ submitting, onSubmit, onBack }) => {
  const { t } = useTranslation();
  const submitRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    submitRef.current?.focus();
  }, []);
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/60 p-4">
      <div
        role="dialog"
        aria-modal="false"
        aria-labelledby="gl-finished-title"
        className="w-full max-w-sm rounded-2xl border border-white/15 bg-slate-900/95 p-6 text-center shadow-2xl backdrop-blur-md"
      >
        <CheckCircle2
          className="mx-auto mb-3 h-10 w-10 text-emerald-400"
          aria-hidden="true"
        />
        <h2 id="gl-finished-title" className="text-xl font-bold text-white">
          {t('glStudent.finished.title')}
        </h2>
        <div className="mt-5 flex flex-col gap-2">
          <Button
            {...tourAttr('student.guided-learning.finished-submit')}
            ref={submitRef}
            type="button"
            onClick={onSubmit}
            disabled={submitting}
            variant="success"
            textCase="sentence"
            size="lg"
            shape="xl"
          >
            {submitting
              ? t('glStudent.submitting')
              : t('glStudent.finished.submit')}
            {!submitting && (
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            )}
          </Button>
          <button
            {...tourAttr('student.guided-learning.finished-back')}
            type="button"
            onClick={onBack}
            className="rounded-xl px-4 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/90"
          >
            {t('glStudent.finished.back')}
          </button>
        </div>
      </div>
    </div>
  );
};

export const PublishedGLReview: React.FC<{
  session: GuidedLearningSession;
  myResponse: GuidedLearningResponse;
  visibility: NonNullable<GuidedLearningSession['scoreVisibility']>;
  revealedAnswers?: Record<string, string>;
}> = ({ session, myResponse, visibility, revealedAnswers }) => {
  const { t } = useTranslation();
  const showResponses =
    visibility === 'score-and-responses' ||
    visibility === 'score-responses-and-answers';
  const showAnswers = visibility === 'score-responses-and-answers';

  const gradableSteps = session.publicSteps.filter((s) => !!s.question);
  const answersByStep = new Map<
    string,
    GuidedLearningResponse['answers'][number]
  >();
  for (const a of myResponse.answers) {
    if (!answersByStep.has(a.stepId)) {
      answersByStep.set(a.stepId, a);
    }
  }

  const score = myResponse.score ?? 0;
  const correctCount = Array.from(answersByStep.values()).filter(
    (a) => a.isCorrect === true
  ).length;
  const totalGradable = gradableSteps.length;

  return (
    <div className="h-screen h-dvh overflow-y-auto bg-slate-950">
      <div className="min-h-full flex items-start justify-center p-6">
        <div className="w-full max-w-md flex flex-col gap-4">
          <div className="bg-slate-900 border border-white/10 rounded-2xl p-6 text-center shadow-2xl">
            <Trophy
              className="w-10 h-10 text-yellow-400 mx-auto mb-2"
              aria-hidden="true"
            />
            <h1 className="text-white font-bold text-xl mb-1">
              {session.title}
            </h1>
            <p className="text-slate-300 text-xs mb-4">
              {t('glStudent.review.title')}
            </p>
            <p className="text-5xl font-black text-white mb-1">{score}%</p>
            {totalGradable > 0 && (
              <p className="text-slate-300 text-sm">
                {t('glStudent.review.correctOf', {
                  correct: correctCount,
                  total: totalGradable,
                })}
              </p>
            )}
          </div>

          {showResponses && totalGradable > 0 && (
            <div className="bg-slate-900 border border-white/10 rounded-2xl p-4 shadow-2xl">
              <ul className="flex flex-col gap-3">
                {gradableSteps.map((step) => {
                  const ans = answersByStep.get(step.id);
                  const isCorrect = ans?.isCorrect === true;
                  const canonical = showAnswers
                    ? (revealedAnswers ?? session.revealedAnswers)?.[step.id]
                    : undefined;
                  const studentAnswer = formatStudentAnswer(ans?.answer);
                  return (
                    <li
                      key={step.id}
                      className="border border-white/10 rounded-xl p-3 bg-slate-950/40"
                    >
                      <div className="flex items-start gap-2">
                        {isCorrect ? (
                          <CheckCircle2
                            className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5"
                            aria-label={t('glStudent.review.correct')}
                          />
                        ) : (
                          <XCircle
                            className="w-5 h-5 text-rose-400 shrink-0 mt-0.5"
                            aria-label={t('glStudent.review.incorrect')}
                          />
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="text-white text-sm font-semibold mb-1">
                            {t('glPlayer.outline.step', {
                              n: session.publicSteps.indexOf(step) + 1,
                            })}
                            {step.label ? ` · ${step.label}` : ''}
                          </p>
                          {step.question?.text && (
                            <p className="text-slate-300 text-xs mb-2">
                              {step.question.text}
                            </p>
                          )}
                          <p className="text-slate-200 text-sm whitespace-pre-line">
                            <span className="text-slate-300">
                              {t('glStudent.review.yourAnswer')}{' '}
                            </span>
                            {studentAnswer.includes('\n') && '\n'}
                            {studentAnswer || (
                              <span className="italic text-slate-300">
                                {t('glStudent.review.noAnswer')}
                              </span>
                            )}
                          </p>
                          {showAnswers && !isCorrect && canonical && (
                            <p className="text-slate-200 text-sm mt-1 whitespace-pre-line">
                              <span className="text-slate-300">
                                {t('glStudent.review.correctAnswer')}{' '}
                              </span>
                              {canonical}
                            </p>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export function formatStudentAnswer(
  answer: string | string[] | undefined
): string {
  if (answer === undefined) return '';
  if (typeof answer === 'string') return answer;
  if (answer.length === 0) return '';
  return answer
    .map((a) => {
      const i = a.indexOf(':');
      return i < 0 ? a : `${a.slice(0, i)} → ${a.slice(i + 1)}`;
    })
    .join('\n');
}
