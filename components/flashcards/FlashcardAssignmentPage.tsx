import React, {
  useEffect,
  useEffectEvent,
  useReducer,
  useRef,
  useState,
} from 'react';
import { toProgressDoc } from './progressWrite';
import { flashcardAssignmentId } from '@/utils/publicPagePaths';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  Hand,
  Info,
  Layers3,
  Lock,
  PauseCircle,
} from 'lucide-react';
import { doc, onSnapshot, setDoc, updateDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { useTranslation } from 'react-i18next';
import { db, functions } from '@/config/firebase';
import { useStudentAuth } from '@/context/useStudentAuth';
import { useStudentAssignmentPointer } from '@/hooks/useStudentAssignmentPointer';
import { staffResponseFields, type StaffIdentity } from '@/utils/staffAudience';
import type {
  FlashcardProgress,
  FlashcardSession,
  StudentAssignmentPointer,
  StudentOverride,
} from '@/types';
import { getServerNow, syncServerTime } from '@/utils/serverTime';
import { AssignmentExcludedNotice } from '@/components/student/AssignmentExcludedNotice';
import { useSeatedPeriodContent } from '@/hooks/useSeatedPeriodContent';
import { usePeriodGate } from '@/hooks/usePeriodGate';
import { StudentPeriodLockedScreen } from '@/components/student/StudentPeriodScreens';
import { periodLockState } from '@/components/student/periodLockState';
import { STUDENT_TEXT_BUTTON } from '@/components/student/StudentScreenShell';
import { hasPeriodAccess, studentPeriodKeys } from '@/utils/periodAccess';
import {
  FC_CONTENT_DOC,
  type FlashcardSessionContent,
} from '@/utils/flashcardSessionContent';
import {
  LocalFlashcardAdapter,
  TrackedFlashcardAdapter,
  sanitizeFlashcardStudyState,
} from './adapters';
import { FlashcardCheckResults } from './FlashcardCheckResults';
import { learningReturnHref } from '@/config/professionalLearning';
import { TabStrikeWarning } from '@/components/common/TabWarningModal';
import { StudentOfflineBanner } from '@/components/common/StudentOfflineBanner';
import {
  canTryAgain,
  checkDeadline,
  checkOptionsOf,
  checkOverrideOf,
  forcedCheckSubmission,
  withCardSubset,
} from './checkAttempt';
import { QuizTimeLimitClock } from '@/components/quiz/QuizTimeLimitClock';
import { PageProtectionGuards } from '@/components/common/PageProtectionGuards';
import {
  effectivePageProtections,
  resultsRequireSchoolProfile,
} from '@/utils/pageProtections';
import {
  resolveTabStrikeRules,
  useTabStrikePolicy,
} from '@/hooks/useTabStrikePolicy';
import { isHandedOff } from '@/utils/attemptHandOff';
import { logError } from '@/utils/logError';
import { isFramedWindow } from './speak/micAccess';
import {
  FlashcardPlayer,
  type FlashcardCheckSubmission,
} from './FlashcardPlayer';
import { useSpeakWordFixes } from '@/hooks/useSpeakWordFixes';
import { remainingAttempts } from '@/utils/studentAttempts';
import {
  deriveFlashcardStudentView,
  initialProgressListen,
  initialSeat,
  initialSubmit,
  nextWindowBoundary,
  progressListenReducer,
  seatReducer,
  shouldEnter,
  submitReducer,
  type Loadable,
} from './flashcardStudentView';
import { Spinner } from '@/components/common/Spinner';
import { PageLoader } from '@/components/common/PageLoader';

const PROGRESS_SUBCOLLECTION = 'progress';
// A forced submit that failed waits this long before trying again.
const FORCED_RETRY_MS = 5000;
// setTimeout overflows past ~24.8 days, so a far-off boundary re-arms instead.
const MAX_TIMEOUT_MS = 2_147_483_647;

const isSession = (value: unknown): value is Omit<FlashcardSession, 'id'> => {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<FlashcardSession>;
  return (
    typeof candidate.title === 'string' &&
    (candidate.kind === 'check' || candidate.kind === 'study') &&
    typeof candidate.termLanguage === 'string' &&
    typeof candidate.definitionLanguage === 'string' &&
    Array.isArray(candidate.cards) &&
    Array.isArray(candidate.classIds)
  );
};

const PageMessage: React.FC<{
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  title: string;
  body?: string;
  children?: React.ReactNode;
}> = ({ icon: Icon, title, body, children }) => (
  <div className="flex h-full items-center justify-center bg-slate-100 p-6 text-center">
    <section className="max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-xl">
      <Icon aria-hidden={true} className="mx-auto h-10 w-10 text-rose-600" />
      <h1 className="mt-4 text-xl font-black text-slate-900">{title}</h1>
      {body && <p className="mt-2 text-sm leading-6 text-slate-600">{body}</p>}
      {children && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          {children}
        </div>
      )}
    </section>
  </div>
);

/** The Check's time and Raise hand bar above the player. */
export const FlashcardCheckBar: React.FC<{
  deadline: number | null;
  handOn: boolean;
  handRaised: boolean;
  onToggleHand: () => void;
}> = ({ deadline, handOn, handRaised, onToggleHand }) => {
  const { t } = useTranslation();
  return (
    <div className="flex shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4 py-2">
      {deadline !== null && <QuizTimeLimitClock deadline={deadline} light />}
      {handOn && (
        // no-tour-anchor: student page; live tours run in the teacher app
        <button
          type="button"
          onClick={onToggleHand}
          aria-pressed={handRaised}
          className={`ml-auto inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-bold transition-colors ${
            handRaised
              ? 'border-brand-red-primary bg-brand-red-primary text-white'
              : 'border-slate-300 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Hand aria-hidden="true" className="h-4 w-4" />
          {t(
            handRaised
              ? 'flashcards.assignment.handRaised'
              : 'flashcards.assignment.raiseHand'
          )}
        </button>
      )}
    </div>
  );
};

/** The assignment page's header and banner around its body. */
export const FlashcardAssignmentFrame: React.FC<{
  title: string;
  isCheck: boolean;
  banner: string | null;
  /** A Professional Learning Part goes back to its module instead. */
  moduleHref?: string | null;
  children: React.ReactNode;
}> = ({ title, isCheck, banner, moduleHref, children }) => {
  const { t } = useTranslation();
  return (
    <div className="flex h-screen h-dvh flex-col overflow-hidden bg-slate-100">
      <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-3 shadow-xs sm:px-6">
        <div className="mx-auto flex max-w-6xl items-center gap-3">
          <a
            href={moduleHref ?? '/my-assignments'}
            aria-label={
              moduleHref
                ? t('quizStudent.common.backToModule')
                : t('flashcards.assignment.back')
            }
            className="rounded-full bg-slate-100 p-3 text-slate-700 transition hover:bg-slate-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-rose-300"
          >
            <ArrowLeft aria-hidden="true" className="h-5 w-5" />
          </a>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
            <Layers3 aria-hidden="true" className="h-5 w-5" />
          </span>
          <h1 className="min-w-0 truncate text-lg font-black text-slate-900 sm:text-xl">
            {title}
          </h1>
          <span className="ml-auto shrink-0 rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">
            {t(
              isCheck
                ? 'flashcards.assignment.check'
                : 'flashcards.assignment.study'
            )}
          </span>
        </div>
      </header>
      {banner && (
        <div
          role="status"
          className="flex shrink-0 items-center justify-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm font-bold text-amber-900"
        >
          <Info aria-hidden="true" className="h-4 w-4 shrink-0" />
          {banner}
        </div>
      )}
      <main className="min-h-0 flex-1">{children}</main>
    </div>
  );
};

const createTrackedAdapter = (
  session: FlashcardSession,
  studentUid: string,
  classId: string,
  initial: FlashcardProgress | null,
  staff: StaffIdentity | undefined
): TrackedFlashcardAdapter =>
  new TrackedFlashcardAdapter({
    classId,
    initial,
    write: (payload) =>
      setDoc(
        doc(
          db,
          'flashcard_sessions',
          session.id,
          PROGRESS_SUBCOLLECTION,
          studentUid
        ),
        {
          ...toProgressDoc(payload),
          ...staffResponseFields(staff),
        },
        { merge: true }
      ),
    // Flashcards-mode Checks grade from mastery, so only the server may move it.
    rate:
      session.kind === 'check' && session.checkMode === 'flashcards'
        ? (ratings) =>
            httpsCallable(
              functions,
              'recordFlashcardCheckRatingsV1'
            )({ assignmentId: session.id, ratings })
        : undefined,
  });

export const TrackedPlayer: React.FC<{
  session: FlashcardSession;
  progress: FlashcardProgress | null;
  studentUid: string;
  classId: string;
  /** The student's period is shut: cover the player and hold progress writes. */
  paused?: boolean;
  /** The teacher paused this one student, not the class. */
  pausedAlone?: boolean;
  /** Bumps each time a teacher reset deletes this student's progress doc. */
  resetCount: number;
  /** A Staff-audience joiner, named on their progress doc. */
  staff?: StaffIdentity;
  /** The student's accommodations, already limited to Checks with rules. */
  override?: StudentOverride;
}> = ({
  session,
  progress,
  studentUid,
  classId,
  paused = false,
  pausedAlone = false,
  resetCount,
  staff,
  override,
}) => {
  const { t } = useTranslation();
  const [framed] = useState(isFramedWindow);
  const [tracked, setTracked] = useState(() => ({
    adapter: createTrackedAdapter(
      session,
      studentUid,
      classId,
      progress,
      staff
    ),
    resetCount,
    // This attempt's start, until the stamped one arrives.
    startedAt: Math.round(getServerNow()),
  }));
  const { adapter } = tracked;
  useEffect(() => {
    if (tracked.resetCount === resetCount) return;
    // Drop the old adapter's unsaved work so it can't recreate the deleted doc.
    tracked.adapter.discard();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- re-seeds after the progress snapshot shows a teacher reset
    setTracked({
      adapter: createTrackedAdapter(session, studentUid, classId, null, staff),
      resetCount,
      startedAt: Math.round(getServerNow()),
    });
  }, [resetCount, tracked, session, studentUid, classId, staff]);
  const [submitState, dispatchSubmit] = useReducer(
    submitReducer,
    initialSubmit
  );
  const isCheck = session.kind === 'check' && Boolean(session.checkMode);
  useEffect(() => {
    adapter.setPaused(paused);
  }, [adapter, paused]);

  const inFlightRef = useRef(false);
  // Set once the server took the submission, until the snapshot swaps this page out.
  const submittedRef = useRef(false);
  const [forced, setForced] = useState<'time' | 'tab' | null>(null);
  const forcedTriedAtRef = useRef(0);
  const submit = async (
    submission: FlashcardCheckSubmission,
    forcedBy?: 'time' | 'tab'
  ) => {
    if (paused || inFlightRef.current || submittedRef.current) return;
    inFlightRef.current = true;
    if (forcedBy) setForced(forcedBy);
    dispatchSubmit({ type: 'submitStarted' });
    try {
      await adapter.flush();
      if (adapter.hasUnsentRatings()) throw new Error('Ratings not saved yet.');
      await httpsCallable(
        functions,
        'submitFlashcardCheckV1'
      )({
        assignmentId: session.id,
        answerLog: submission.answerLog,
        flags: submission.flags,
        ...(forcedBy ? { forced: forcedBy } : {}),
      });
      submittedRef.current = true;
    } catch (submitError) {
      console.error('[FlashcardAssignmentPage] Submit failed:', submitError);
      dispatchSubmit({ type: 'submitFailed' });
    } finally {
      inFlightRef.current = false;
    }
  };

  // Check rules: time limit, tab warnings, page protections and raise hand.
  const options = isCheck ? checkOptionsOf(session) : null;
  const multiplier = override?.timeMultiplier;
  // Unlimited time still stamps a start: the rules and the server need one on any timed Check.
  const timeLimited = checkDeadline(options, 0) !== null;
  const rawStart = progress?.attemptStartedAt;
  const stampedStart =
    typeof rawStart === 'number' ? rawStart : rawStart?.toMillis();
  const deadline = checkDeadline(
    options,
    stampedStart ?? tracked.startedAt,
    multiplier
  );
  useEffect(() => {
    if (!timeLimited || paused || stampedStart !== undefined) return;
    void adapter.writeAttemptFields({ attemptStartedAt: 'server' });
  }, [adapter, timeLimited, paused, stampedStart]);

  // Copies the card subset onto progress so the teacher's counts use it.
  const subsetKey = override?.questionIds?.join('\n') ?? null;
  const stampedKey = progress?.cardSubset?.join('\n') ?? null;
  // Only onto an existing doc, and once per subset, so opening the page or a refused write doesn't loop.
  const hasProgress = progress !== null;
  const subsetTriedRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    // A teacher reset deletes the doc; the next one gets the subset again.
    if (!hasProgress) subsetTriedRef.current = undefined;
    if (paused || !hasProgress || subsetKey === stampedKey) return;
    if (subsetTriedRef.current === subsetKey) return;
    subsetTriedRef.current = subsetKey;
    void adapter.writeAttemptFields({
      cardSubset: subsetKey === null ? null : subsetKey.split('\n'),
    });
  }, [adapter, paused, hasProgress, subsetKey, stampedKey]);

  const submitForced = (by: 'time' | 'tab') => {
    // The tab the attempt moved to submits it; this stale copy must not.
    if (isHandedOff()) return;
    const now = Date.now();
    if (now - forcedTriedAtRef.current < FORCED_RETRY_MS) return;
    forcedTriedAtRef.current = now;
    void submit(forcedCheckSubmission(session, adapter.loadCheckLog()), by);
  };
  const onTimeUp = useEffectEvent(() => submitForced('time'));
  useEffect(() => {
    if (deadline === null || paused) return undefined;
    const check = () => {
      if (getServerNow() >= deadline) onTimeUp();
    };
    check();
    const id = window.setInterval(check, 1000);
    return () => window.clearInterval(id);
  }, [deadline, paused]);

  // A forced submit that failed (offline, say) keeps trying.
  const onForcedRetry = useEffectEvent(() => {
    if (forced) submitForced(forced);
  });
  const forcedFailed = forced !== null && submitState.kind === 'failed';
  useEffect(() => {
    if (!forcedFailed) return undefined;
    const id = window.setInterval(onForcedRetry, FORCED_RETRY_MS);
    return () => window.clearInterval(id);
  }, [forcedFailed]);

  const tabOn = options?.tabWarningsEnabled === true;
  const protections = options
    ? effectivePageProtections(options, override)
    : null;
  // Warning counts and auto-submit rules shared with every student app.
  const tabPolicy = useTabStrikePolicy({
    rules: resolveTabStrikeRules({ settings: options, override }),
    warn: true,
    serverCount: progress?.tabSwitchWarnings ?? 0,
    // A teacher reset starts the count over.
    resetKey: resetCount,
    // The warning shows at once; the count saves behind it, even offline.
    countStrike: (current) => {
      const next = current + 1;
      adapter
        .writeAttemptFields({ tabSwitchWarnings: next })
        .catch((err: unknown) =>
          logError('FlashcardAssignmentPage.tabSwitchWarnings', err)
        );
      return Promise.resolve(next);
    },
    submit: () => {
      submitForced('tab');
      return Promise.resolve();
    },
    enabled: tabOn && !paused && forced === null,
    sessionActive: session.status === 'active',
    ready: true,
    // The exit log lets a Schoology pop out hand this framed copy off.
    serverExits: progress?.tabExits,
    attempt: progress?.completedAttempts ?? 0,
    getPosition: () => ({}),
    // On its own write, so a refused log can't take other progress with it.
    saveExits: (tabExits) =>
      hasProgress
        ? updateDoc(
            doc(
              db,
              'flashcard_sessions',
              session.id,
              PROGRESS_SUBCOLLECTION,
              studentUid
            ),
            { tabExits }
          )
        : adapter.writeTabExits(tabExits),
    fullscreenRequired: protections?.fullscreen === true,
  });
  // A teacher reset starts the attempt over.
  const [seenReset, setSeenReset] = useState(resetCount);
  if (seenReset !== resetCount) {
    setSeenReset(resetCount);
    setForced(null);
  }

  const handOn = options?.handRaiseEnabled === true;
  const [handPending, setHandPending] = useState<boolean | null>(null);
  const handRaised = handPending ?? progress?.handRaisedAt != null;
  const toggleHand = () => {
    const raise = !handRaised;
    setHandPending(raise);
    void adapter
      .writeAttemptFields({
        handRaisedAt: raise ? Math.round(getServerNow()) : null,
      })
      .finally(() => setHandPending(null));
  };

  const speakCheck = isCheck && session.checkMode === 'speak';
  const speakFixes = useSpeakWordFixes(
    (!isCheck || speakCheck) && Boolean(session.speak)
  );
  const player = (
    <FlashcardPlayer
      key={tracked.resetCount}
      cards={session.cards}
      termLanguage={session.termLanguage}
      definitionLanguage={session.definitionLanguage}
      adapter={adapter}
      seed={`${session.id}:${studentUid}`}
      speak={isCheck && !speakCheck ? undefined : session.speak}
      testQuestionBar
      missedCards={session.missedCards === true}
      speakFixes={speakFixes}
      framed={framed}
      lockedSettings={isCheck ? session.lockedSettings : undefined}
      studySettings={isCheck ? undefined : session.studySettings}
      check={
        isCheck && session.checkMode
          ? {
              mode: session.checkMode,
              masteryThreshold: session.masteryThreshold,
              initialCheckLog: progress?.checkLog,
              answerChoices: override?.answerChoices,
              submitting: submitState.kind === 'submitting',
              error:
                submitState.kind === 'failed'
                  ? t('flashcards.assignment.submitError')
                  : null,
              onCheckWrite: (cardId, entry) =>
                adapter.recordCheckWrite(cardId, entry),
              onSubmit: (submission) => {
                forcedTriedAtRef.current = 0;
                void submit(submission);
              },
            }
          : undefined
      }
    />
  );
  return (
    <div className="relative flex h-full flex-col">
      <StudentOfflineBanner />
      {(deadline !== null || handOn) && (
        <FlashcardCheckBar
          deadline={deadline}
          handOn={handOn}
          handRaised={handRaised}
          onToggleHand={toggleHand}
        />
      )}
      <div className="min-h-0 flex-1">{player}</div>
      {protections && (
        <PageProtectionGuards protections={protections} wholePage />
      )}
      {forced === null && <TabStrikeWarning policy={tabPolicy} />}
      {forced !== null && (
        <div
          role="status"
          className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-white/95 p-6 text-center"
        >
          <h2 className="mb-2 text-2xl font-black text-slate-900">
            {t(
              forced === 'time'
                ? 'flashcards.assignment.timeUpTitle'
                : 'flashcards.assignment.tabSubmitTitle'
            )}
          </h2>
          <p className="max-w-sm text-sm text-slate-600">
            {submitState.kind === 'failed'
              ? t('flashcards.assignment.submitError')
              : t('flashcards.assignment.submittingAnswers')}
          </p>
        </div>
      )}
      {paused && (
        <div
          role="status"
          className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-slate-950/85 p-6 text-center backdrop-blur-xs"
        >
          <PauseCircle
            aria-hidden="true"
            className="mb-4 h-12 w-12 text-white/80"
          />
          <h2 className="mb-2 text-2xl font-black text-white">
            {pausedAlone
              ? t('glStudent.pausedOverlay.aloneTitle')
              : t('flashcards.assignment.periodPausedTitle')}
          </h2>
          <p className="max-w-sm text-sm text-slate-200">
            {t('flashcards.assignment.periodPausedBody')}
          </p>
        </div>
      )}
    </div>
  );
};

const UntrackedPlayer: React.FC<{
  session: FlashcardSession;
  progress: FlashcardProgress | null;
  studentUid: string;
}> = ({ session, progress, studentUid }) => {
  const [framed] = useState(isFramedWindow);
  const [adapter] = useState(
    () =>
      new LocalFlashcardAdapter(
        `assignment.${session.id}.${studentUid}`,
        progress ? sanitizeFlashcardStudyState(progress) : undefined
      )
  );
  const speakFixes = useSpeakWordFixes(
    session.kind !== 'check' && Boolean(session.speak)
  );
  return (
    <FlashcardPlayer
      cards={session.cards}
      termLanguage={session.termLanguage}
      definitionLanguage={session.definitionLanguage}
      adapter={adapter}
      seed={`${session.id}:${studentUid}`}
      testQuestionBar
      missedCards={session.missedCards === true}
      speak={session.kind === 'check' ? undefined : session.speak}
      studySettings={
        session.kind === 'check' ? undefined : session.studySettings
      }
      speakFixes={speakFixes}
      framed={framed}
    />
  );
};

const resolveClassId = (
  session: FlashcardSession,
  pointer: StudentAssignmentPointer | null,
  classIds: string[]
): string =>
  pointer?.classId ??
  session.classIds.find((classId) => classIds.includes(classId)) ??
  session.classId ??
  '';

export const FlashcardAssignmentPage: React.FC<{
  /** A Staff-audience link: the signed-in staff member, in place of a student. */
  staff?: StaffIdentity;
}> = ({ staff }) => {
  const { t } = useTranslation();
  const { pseudonymUid, classIds } = useStudentAuth();
  const [assignmentId] = useState(() =>
    flashcardAssignmentId(window.location.pathname)
  );
  const [sessionState, setSessionState] = useState<Loadable<FlashcardSession>>(
    assignmentId ? { kind: 'loading' } : { kind: 'unavailable' }
  );
  const [listen, dispatchListen] = useReducer(
    progressListenReducer,
    initialProgressListen
  );
  const rawSession = sessionState.kind === 'ready' ? sessionState.value : null;
  const pointer = useStudentAssignmentPointer(
    pseudonymUid,
    assignmentId,
    !staff,
    {
      sessionId: assignmentId,
      teacherUid: rawSession?.teacherUid,
      kind: 'flashcards',
    }
  );
  const perPeriod = hasPeriodAccess(rawSession);
  const { periodKeys, content, contentPending, takeSeat } =
    useSeatedPeriodContent<FlashcardSessionContent>({
      sessionCollection: 'flashcard_sessions',
      sessionId: assignmentId,
      session: rawSession,
      inContent: rawSession?.cardsInContent === true,
      contentDoc: FC_CONTENT_DOC,
      uid: pseudonymUid,
    });
  // The seat reducer below owns entering; the gate gives the clock and the open check.
  const {
    now: periodNow,
    canEnter,
    reason: gateReason,
  } = usePeriodGate({
    session: rawSession,
    periodKeys,
    uid: pseudonymUid,
  });
  const [seat, dispatchSeat] = useReducer(seatReducer, initialSeat);
  // Seat the student in their period once the session and pointer are known.
  const seatStarted = useRef(false);
  const readyToSeat =
    perPeriod && !!pseudonymUid && pointer !== undefined && !pointer?.excluded;
  useEffect(() => {
    if (!readyToSeat || !rawSession || seatStarted.current) return;
    seatStarted.current = true;
    takeSeat(studentPeriodKeys(rawSession, classIds))
      .then((seated) => dispatchSeat({ type: seated ? 'seated' : 'noSeat' }))
      .catch((error: unknown) => {
        console.error('[FlashcardAssignmentPage] Seat failed:', error);
        dispatchSeat({ type: 'seatFailed' });
      });
  }, [readyToSeat, rawSession, classIds, takeSeat]);
  // Once the player has shown, a later close pauses it in place rather than swapping screens.
  if (shouldEnter(seat, canEnter, contentPending)) {
    dispatchSeat({ type: 'entered' });
  }

  useEffect(() => {
    syncServerTime(pseudonymUid);
  }, [pseudonymUid]);

  useEffect(() => {
    if (!assignmentId) return undefined;
    return onSnapshot(
      doc(db, 'flashcard_sessions', assignmentId),
      (snapshot) => {
        const data: unknown = snapshot.data();
        setSessionState(
          snapshot.exists() && isSession(data)
            ? { kind: 'ready', value: { ...data, id: snapshot.id } }
            : { kind: 'unavailable' }
        );
      },
      (error) => {
        console.error('[FlashcardAssignmentPage] Session read failed:', error);
        setSessionState({ kind: 'unavailable' });
      }
    );
  }, [assignmentId]);

  const sessionReady = sessionState.kind === 'ready';
  useEffect(() => {
    if (!assignmentId || !pseudonymUid || !sessionReady) return undefined;
    let first = true;
    return onSnapshot(
      doc(
        db,
        'flashcard_sessions',
        assignmentId,
        PROGRESS_SUBCOLLECTION,
        pseudonymUid
      ),
      (snapshot) => {
        dispatchListen({
          type: 'snapshot',
          // The pending start stamp reads as its estimate, so the clock shows at once.
          value: snapshot.exists()
            ? (snapshot.data({
                serverTimestamps: 'estimate',
              }) as FlashcardProgress)
            : null,
          first,
        });
        first = false;
      },
      (error) => {
        console.error('[FlashcardAssignmentPage] Progress read failed:', error);
        dispatchListen({ type: 'error' });
      }
    );
  }, [assignmentId, pseudonymUid, sessionReady]);

  const title =
    sessionState.kind === 'ready' ? sessionState.value.title : undefined;
  useEffect(() => {
    if (title) {
      document.title = t('flashcards.assignment.pageTitle', { title });
    }
  }, [t, title]);

  const now = getServerNow();
  const view = deriveFlashcardStudentView({
    session: sessionState,
    progress: listen.progress,
    pointer,
    studentUid: pseudonymUid,
    content,
    now,
    perPeriod,
    seat,
    canEnter,
  });

  // Re-render at the next open or close so the screen changes on time.
  const boundary =
    'session' in view
      ? nextWindowBoundary(view.session, view.effectiveWindow, now)
      : null;
  const [boundaryTick, setBoundaryTick] = useState(0);
  useEffect(() => {
    if (boundary === null) return undefined;
    const delay = Math.min(
      Math.max(boundary - getServerNow(), 0) + 50,
      MAX_TIMEOUT_MS
    );
    const timer = window.setTimeout(
      () => setBoundaryTick((tick) => tick + 1),
      delay
    );
    return () => window.clearTimeout(timer);
  }, [boundary, boundaryTick]);

  if (view.kind === 'unavailable' || !pseudonymUid) {
    return (
      <div className="h-screen h-dvh">
        <PageMessage
          icon={AlertTriangle}
          title={t('flashcards.assignment.unavailableTitle')}
          body={t('flashcards.assignment.unavailableBody')}
        >
          {/* no-tour-anchor: student page */}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[44px] rounded-full bg-rose-600 px-5 text-sm font-black text-white hover:bg-rose-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-rose-300"
          >
            {t('flashcards.assignment.tryAgain')}
          </button>
          {/* no-tour-anchor: student page */}
          <a
            href="/my-assignments"
            className="inline-flex min-h-[44px] items-center rounded-full bg-slate-100 px-5 text-sm font-black text-slate-700 hover:bg-slate-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-rose-300"
          >
            {t('flashcards.assignment.back')}
          </a>
        </PageMessage>
      </div>
    );
  }

  if (view.kind === 'loading') {
    return (
      <PageLoader
        label={t('flashcards.assignment.loading')}
        className="bg-slate-100"
      />
    );
  }

  if (view.kind === 'excluded') return <AssignmentExcludedNotice />;

  const override = checkOverrideOf(view.session, pointer?.override);
  // Only this student's cards, for the player, the forced submission and the review.
  const session = withCardSubset(view.session, override);
  const { progress } = view;
  const isCheck = session.kind === 'check';

  let body: React.ReactNode;
  let banner: string | null = null;
  switch (view.kind) {
    case 'upcoming':
      body = (
        <PageMessage
          icon={CalendarClock}
          title={t('flashcards.assignment.opensTitle')}
          body={t('flashcards.assignment.opensBody', {
            date: new Date(view.openAt).toLocaleString(),
          })}
        />
      );
      break;
    case 'submitted':
      body = (
        <FlashcardCheckResults
          session={session}
          progress={view.progress}
          progressDocPath={`flashcard_sessions/${session.id}/${PROGRESS_SUBCOLLECTION}/${pseudonymUid}`}
          schoolProfile={resultsRequireSchoolProfile(
            checkOptionsOf(session) ?? {},
            override
          )}
          attemptsLeft={
            view.open && canTryAgain(session, view.progress)
              ? remainingAttempts(
                  session.rules?.attemptLimit ?? null,
                  view.progress.completedAttempts ?? 1
                )
              : null
          }
          onTryAgain={
            view.open && canTryAgain(session, view.progress)
              ? async () => {
                  await httpsCallable(
                    functions,
                    'reopenFlashcardCheckV1'
                  )({ assignmentId: session.id });
                }
              : undefined
          }
        />
      );
      break;
    case 'checkClosed':
      body = (
        <PageMessage
          icon={Lock}
          title={t('flashcards.assignment.checkClosedTitle')}
          body={t('flashcards.assignment.checkClosedBody')}
        />
      );
      break;
    case 'closed':
      banner =
        view.closeAt === null
          ? t('flashcards.assignment.endedBanner')
          : t('flashcards.assignment.closedBanner', {
              date: new Date(view.closeAt).toLocaleString(),
            });
      body = (
        <UntrackedPlayer
          session={session}
          progress={progress}
          studentUid={pseudonymUid}
        />
      );
      break;
    case 'seating':
      body =
        view.step === 'waiting' ? (
          <div className="flex h-full items-center justify-center text-slate-700">
            <Spinner size="md" className="mr-2 text-rose-600" />
            <span className="font-bold">
              {t('flashcards.assignment.loading')}
            </span>
          </div>
        ) : (
          <PageMessage
            icon={AlertTriangle}
            title={t('flashcards.assignment.unavailableTitle')}
            body={t(
              view.step === 'noSeat'
                ? 'flashcards.assignment.notInPeriod'
                : 'flashcards.assignment.seatError'
            )}
          />
        );
      break;
    case 'periodLocked':
      return (
        <StudentPeriodLockedScreen
          title={session.title}
          lock={periodLockState(session, periodKeys, periodNow, pseudonymUid)}
          footer={
            // no-tour-anchor: student back link on a locked screen
            <a
              href="/my-assignments"
              className={`block ${STUDENT_TEXT_BUTTON}`}
            >
              {t('flashcards.assignment.back')}
            </a>
          }
        />
      );
    case 'tracked':
      body = (
        <TrackedPlayer
          key={session.id}
          session={session}
          progress={progress}
          studentUid={pseudonymUid}
          classId={
            periodKeys[0] ?? resolveClassId(session, pointer ?? null, classIds)
          }
          paused={view.paused}
          pausedAlone={gateReason === 'student-paused'}
          resetCount={listen.resetCount}
          staff={staff}
          override={override}
        />
      );
      break;
  }

  return (
    <FlashcardAssignmentFrame
      title={session.title}
      isCheck={isCheck}
      banner={banner}
      moduleHref={learningReturnHref(session)}
    >
      {body}
    </FlashcardAssignmentFrame>
  );
};
