import { Button } from '@/components/common/Button';
import React, {
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  BarChart3,
  PenLine,
  Eye,
  EyeOff,
  Hash,
  MonitorPlay,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Settings,
  Square,
  Trophy,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { deleteField, doc, FieldPath, updateDoc } from 'firebase/firestore';
import { useSetAssignmentTargets } from '@/hooks/useSetAssignmentTargets';
import { liftExpiredQuizClose } from '@/hooks/quizAssignments/liftExpiredClose';
import {
  clearLiveLeaderboard,
  publishLiveLeaderboard,
} from '@/components/widgets/QuizWidget/utils/liveLeaderboard';
import {
  QuizSession,
  QuizResponse,
  QuizData,
  QuizConfig,
  ClassRoster,
  StudentOverride,
  QuizAssignment,
  PassHold,
} from '@/types';
import { db } from '@/config/firebase';
import { useDialog } from '@/context/useDialog';
import { useTeacherSharedAccommodations } from '@/hooks/useTeacherSharedAccommodations';
import {
  heldStudentKeys,
  startHeldStudent,
} from '@/utils/supportStaff/sharedAccommodations';
import { useDashboard } from '@/context/useDashboard';
import { AuthContext } from '@/context/AuthContextValue';
import { useClickOutside } from '@/hooks/useClickOutside';
import { logError } from '@/utils/logError';
import { attemptLabel } from './deleteAttemptMenu';
import { deleteQuizAttempt } from '@/utils/deleteQuizAttempt';
import { setQuizStudentPaused } from '@/utils/quizStudentPause';
import { getServerNow } from '@/utils/serverTime';
import { ReopenStudentsDialog } from '../ReopenStudentsDialog';
import { buildReopenOptions } from './reopenOptions';
import {
  QUIZ_LIVE_VIEW_FEATURE,
  liveViewSupported,
} from '@/utils/quizLiveView';
import { REOPEN_ENDED_REASON } from '@/utils/quizTeacherSubmit';
import {
  playPodiumFanfare,
  playQuizCompleteCelebration,
} from '@/utils/quizAudio';
import type {
  FibGradingContext,
  LocalizedFibAnswers,
} from '@/utils/quizFibAnswers';
import {
  buildLiveLeaderboard,
  buildGameLeaderboard,
  getDisplayScore,
  isGamificationActive,
  toBroadcastLeaderboard,
} from '@/components/widgets/QuizWidget/utils/quizScoreboard';
import { Z_INDEX } from '@/config/zIndex';
import { resolveStimuli } from '@/utils/quizStimuli';
import { PresentSession } from '@/components/widgets/QuizWidget/components/present/PresentSession';
import { boardRankRows, rankOrdinal } from '@/utils/reviewLaunch';
import { useMonitorData } from './useMonitorData';
import { absentUntilChanges, endOfLocalDay } from './absentBlock';
import type { MonitorRosterTargets, NotJoinedStudent } from './rosterNotJoined';
import {
  usePaperCopySeats,
  type LoadPaperBatch,
} from '@/hooks/usePaperCopySeats';
import { getLocalIsoDate } from '@/utils/localDate';
import { CurrentQuestionCard } from './CurrentQuestionCard';
import { useGameClockControls } from './useGameClockControls';
import { GameBoard } from '@/components/widgets/QuizWidget/components/game/GameBoard';
import { useServerNow } from '@/hooks/useServerNow';
import { readGameClock, summarizeGameBoard } from '@/utils/quizGame';
import { StatusBuckets, BucketKey } from './StatusBuckets';
import { StudentNamesList } from './StudentNamesList';
import { OpenPartControl } from './OpenPartControl';
import { openQuizPart } from './openPart';
import { RosterList, type LetInNowMode } from './RosterList';
import { buildPrintSeats, type PrintSeat } from './printSeats';
import { MonitorHeader } from './MonitorHeader';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { CLASS_STATUS_WORD } from './classStatusWords';
import { PeriodAccessStrip } from './PeriodAccessStrip';
import {
  AssignedClassBar,
  ClassPicker,
  PeriodBar,
  type AssignedBarAction,
} from './PeriodBar';
import {
  useQuizClassActions,
  type QuizLifecycle,
} from '@/hooks/useQuizClassActions';
import {
  deriveAssignedStatus,
  heldStudents,
  quizAssignedInput,
  type AssignedClass,
  type ClassStatus,
} from '@/utils/assignedStatus';
import { HeldStudentsDialog } from '@/components/common/library/assigned/HeldStudents';
import {
  CLOSE_ALL_LABEL,
  confirmCloseAll,
} from '@/components/common/library/assigned/closeAll';
import { canShowJoinCode, classBuildingIds } from '@/utils/anonymousJoin';
import {
  EXTEND_MS,
  todaysBell,
  usePeriodAccess,
} from '@/hooks/usePeriodAccess';
import {
  dueLockAt,
  hasPeriodAccess,
  studentSetTime,
} from '@/utils/periodAccess';
import { SetStudentTimeDialog } from './SetStudentTimeDialog';
import { QuestionResults, QuestionDetail } from './QuestionResults';
import { MonitorFooterButton } from './MonitorFooterButton';
import { JoinCodeScreen } from './JoinCodeScreen';
import {
  QuizSettingsScreen,
  type LiveScoreboardLink,
} from './QuizSettingsScreen';
import { tourAttr, tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { isReviewGame } from '@/utils/quizWidgetKind';
import { useViewAsOutward, VIEW_AS_WRITES } from '@/hooks/useViewAsOutward';
import { convertQuizToPerClass } from '@/hooks/quizAssignments/perClassConversion';
import {
  canConvertToPerClass,
  studentCanEnterAnyGate,
  needsLetInToResume,
  resumePassUntil,
} from '@/utils/perClassConversion';
import { markPreviewUsed } from '@/utils/previewUsage';
import { Spinner } from '@/components/common/Spinner';

/** The attempt to delete or the one to bring back is not saved. */
const isMissingAttempt = (err: unknown): boolean => {
  const code = (err as { code?: unknown } | null)?.code;
  return (
    code === 'functions/not-found' || code === 'functions/failed-precondition'
  );
};

export interface QuizLiveMonitorProps {
  /** This widget instance's id, for live-tour anchor scoping. */
  widgetId?: string;
  session: QuizSession;
  responses: QuizResponse[];
  quizData: QuizData;
  onAdvance: () => Promise<void>;
  /** Make the assignment inactive (kills the student URL, keeps responses). */
  onEnd: () => Promise<void>;
  onPause?: () => Promise<void>;
  onResume?: () => Promise<void>;
  config: QuizConfig;
  rosters: ClassRoster[];
  onUpdateConfig: (updates: Partial<QuizConfig>) => void;
  /** Remove a student by response-doc key (`response._responseKey`). */
  onRemoveStudent?: (responseKey: string) => Promise<void>;
  /** Unlock a locked/auto-submitted attempt by response-doc key. */
  onUnlockStudent?: (
    responseKey: string,
    opts?: { takeBackWarning?: boolean }
  ) => Promise<void>;
  /** Reopen a turned-in attempt, answers kept, by response-doc key. */
  onReopenStudent?: (responseKey: string) => Promise<void>;
  /** Overrides the server delete of one attempt, e.g. in a dev harness. */
  onDeleteAttempt?: (responseKey: string, attempt: number) => Promise<void>;
  /** Overrides the one-student Pause and Resume write, e.g. in a dev harness. */
  onPauseStudent?: (responseKey: string, paused: boolean) => Promise<void>;
  /** Turn in a student's saved answers by response-doc key. */
  onSubmitForStudent?: (responseKey: string) => Promise<void>;
  /** Hands a claimed scanned row back to its PIN so another device can join. */
  onReleasePaperRow?: (responseKey: string) => Promise<void>;
  /** Unlock a results-view lockout by response-doc key. */
  onUnlockResultsForStudent?: (responseKey: string) => Promise<void>;
  /** Clear a student's raised hand by response-doc key. */
  onClearHand?: (responseKey: string) => Promise<void>;
  /** Lets one student work outside a school Chrome profile, by response-doc key. */
  onAllowAnyBrowser?: (responseKey: string) => Promise<void>;
  /** Prints one student's paper copy; offered on rows that match a roster student. */
  onPrintPaperCopy?: (seat: PrintSeat) => void;
  onRevealAnswer?: (questionId: string, correctAnswer: string) => Promise<void>;
  onHideAnswer?: (questionId: string) => Promise<void>;
  /** Opens the shared grader while the assignment is still open. */
  onGrade?: () => void;
  /** Navigate back to the manager view without ending the quiz. */
  onBack?: () => void;
  /** Hide the scoreboard-sync setting (contexts with no board behind). */
  hideLiveScoreboard?: boolean;
  /** The Scoreboard connected to this Review, which gets the live scores. */
  liveScoreboardLink?: LiveScoreboardLink;
  /** Quiz-kind session: no reveal, podium, sounds or scoreboard sync (D9). */
  assessmentOnly?: boolean;
  /** M17 E2 F2: the active assignment's per-student accommodation overrides
   *  (teacher's own assignment doc), keyed by `StudentTargetRef` key — used
   *  by `RosterList` to resolve each row's effective tab-warning threshold. */
  overridesBySourcedId?: Record<string, StudentOverride> | null;
  /** Translated FIB answer keys snapshotted on the assignment doc (PR4). */
  localizedFibAnswers?: LocalizedFibAnswers | null;
  /** Served locales graded with typo leniency. */
  lenientFibLocales?: readonly string[] | null;
  /** Per-student overrides keyed by pseudonym uid; names each student's served locale. */
  overridesByStudentUid?: Record<string, StudentOverride> | null;
  /** Write-once served language per uid; grades a de-targeted student's old work. */
  servedLanguageByStudentUid?: Record<string, string> | null;
  /** The assignment's assign-stepper steps, shown in place on the settings screen. */
  assignmentSettings?: React.ReactNode;
  /** The assignment's targeting, so Not started lists only the students it went to. */
  rosterTargets?: MonitorRosterTargets | null;
  /** False until the responses listener first delivers; roster rows wait for it. */
  responsesLoaded?: boolean;
  /** Reads a printed group stack; the dev harness passes a fixture. */
  loadPaperBatch?: LoadPaperBatch;
  /** Assigned tab (flag `assigned-tab`): the header acts on the picked class and Close all leaves the footer. */
  assignedTab?: { assignment: QuizAssignment; lifecycle: QuizLifecycle } | null;
  /** Assignment page (flag `assignment-page`): the Students / Results switch and ⋯ under the header. */
  pageViews?: React.ReactNode;
  /** Opens the picker that reopens this ended quiz for chosen students. */
  reopenPicker?: {
    /** Cancel: leave without reopening. */
    onClose: () => void;
    /** Reopened; the monitor stays on the now live quiz. */
    onDone: () => void;
    /** Takes the quiz out of Ended, paused, before any attempt reopens. */
    onStart: () => Promise<void>;
    /** Ends it again when the reopen fails partway. */
    onAbort: () => Promise<void>;
    onConfirm: (uids: string[]) => Promise<void>;
  } | null;
}

type Screen =
  | { name: 'home' }
  | { name: 'questions' }
  | { name: 'question'; index: number }
  | { name: 'code' }
  | { name: 'settings' };

const NO_LIFECYCLE: QuizLifecycle = {
  pauseAssignment: () => Promise.resolve(),
  resumeAssignment: () => Promise.resolve(),
  deactivateAssignment: () => Promise.resolve(),
  reopenAssignment: () => Promise.resolve(),
};

const STATUS_RANK: Record<ClassStatus, number> = {
  open: 0,
  paused: 1,
  ready: 2,
  scheduled: 3,
  closed: 4,
};

const formatClock = (ms: number): string =>
  new Date(ms).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

const LiveViewPanel = lazy(() =>
  import('./LiveViewPanel').then((m) => ({ default: m.LiveViewPanel }))
);

const SCREEN_TITLES: Record<
  Exclude<Screen['name'], 'home' | 'question'>,
  string
> = {
  questions: 'Question results',
  code: 'Join code',
  settings: 'Quiz settings',
};

export const MonitorShell: React.FC<QuizLiveMonitorProps> = (props) => {
  const {
    widgetId,
    session,
    responses,
    quizData,
    onAdvance,
    onEnd,
    onPause,
    onResume,
    config,
    rosters,
    onUpdateConfig,
    onRemoveStudent,
    onUnlockStudent,
    onReopenStudent,
    onDeleteAttempt,
    onPauseStudent,
    onSubmitForStudent,
    onReleasePaperRow,
    onUnlockResultsForStudent,
    onClearHand,
    onAllowAnyBrowser,
    onPrintPaperCopy,
    onRevealAnswer,
    onHideAnswer,
    onGrade,
    onBack,
    hideLiveScoreboard = false,
    liveScoreboardLink,
    assessmentOnly: assessmentOnlyProp = false,
    overridesBySourcedId = null,
    localizedFibAnswers = null,
    lenientFibLocales = null,
    overridesByStudentUid = null,
    servedLanguageByStudentUid = null,
    assignmentSettings,
    rosterTargets = null,
    responsesLoaded = true,
    reopenPicker = null,
    loadPaperBatch,
    assignedTab = null,
    pageViews,
  } = props;
  // Any Quiz-kind session is an assessment, including PLC mounts that omit the prop.
  const assessmentOnly = assessmentOnlyProp || !isReviewGame(session);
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

  const { showConfirm, showAlert } = useDialog();
  const outward = useViewAsOutward();
  const { addToast, setAbsentStudents } = useDashboard();
  // Read via context so a provider-less (sub portal) mount keeps today's behavior.
  const authContext = useContext(AuthContext);
  const joinCodeAllowed = canShowJoinCode(
    authContext,
    classBuildingIds(session, rosters)
  );
  const showJoinCode = !!session.code && joinCodeAllowed;
  const paperCopiesOn = authContext?.user?.uid === session.teacherUid;
  const paperSeats = usePaperCopySeats(
    session.teacherUid,
    paperCopiesOn ? rosterTargets?.paperCopyBatchIds : null,
    loadPaperBatch
  );
  const paperBatchIds = useMemo(
    () =>
      new Set(paperCopiesOn ? (rosterTargets?.paperCopyBatchIds ?? []) : []),
    [paperCopiesOn, rosterTargets?.paperCopyBatchIds]
  );
  const data = useMonitorData(
    session,
    responses,
    quizData,
    config,
    rosters,
    fibGrading,
    // Shared-Pause sessions open on All classes so Pause is in reach; per-period ones on the first class.
    !hasPeriodAccess(session) && session.sessionMode !== 'game',
    rosterTargets,
    responsesLoaded,
    paperSeats,
    responsesLoaded
  );
  const printSeats = useMemo(
    () =>
      onPrintPaperCopy
        ? buildPrintSeats({
            session,
            rosters,
            joined: data.students,
            notJoined: data.allNotJoined,
            targetRefKeyByStudentUid: data.targetRefKeyByStudentUid,
          })
        : null,
    [
      onPrintPaperCopy,
      session,
      rosters,
      data.students,
      data.allNotJoined,
      data.targetRefKeyByStudentUid,
    ]
  );
  const printCopyKeys = useMemo(
    () => (printSeats ? new Set(printSeats.keys()) : undefined),
    [printSeats]
  );
  const reopenOptions = useMemo(
    () => buildReopenOptions(data.allNames, data.allNotJoined, session),
    [data.allNames, data.allNotJoined, session]
  );

  const absentCount = data.notJoined.filter((s) => s.absent).length;
  // Writes the roster's absent list for today, the same list Group Maker uses.
  const markAbsent = (student: NotJoinedStudent, absent: boolean) => {
    const roster = rosters.find((r) => r.id === student.rosterId);
    if (!roster || !student.studentId) return;
    const today = getLocalIsoDate();
    const current =
      roster.absent?.date === today ? roster.absent.studentIds : [];
    const next = absent
      ? [...new Set([...current, student.studentId])]
      : current.filter((id) => id !== student.studentId);
    setAbsentStudents(roster.id, next).catch(() =>
      addToast('Could not save the absent list. Try again.', 'error')
    );
  };

  // C25: students of this teacher's who wait for an adult's Start; null sets (sub portal) hold nobody.
  const isOwner = authContext?.user?.uid === session.teacherUid;
  const deleteAttempt = useMemo(
    () =>
      onDeleteAttempt ??
      (isOwner
        ? (key: string, attempt: number) =>
            deleteQuizAttempt(session.id, key, attempt)
        : undefined),
    [onDeleteAttempt, isOwner, session.id]
  );
  // Absent rows block the join on the server; the owner's monitor keeps the session's list in step.
  const absentBlockOn = isOwner && session.status !== 'ended';
  const absentRows = data.allNotJoined;
  const sessionAbsentUntil = session.absentUntil;
  useEffect(() => {
    if (!absentBlockOn) return;
    const now = Date.now();
    const changes = absentUntilChanges(
      sessionAbsentUntil,
      absentRows,
      endOfLocalDay(now),
      now
    );
    if (!changes) return;
    // Per-student fields, so two monitor tabs never overwrite each other's marks.
    const fields: unknown[] = [];
    for (const [uid, until] of Object.entries(changes.set))
      fields.push(new FieldPath('absentUntil', uid), until);
    for (const uid of changes.clear)
      fields.push(new FieldPath('absentUntil', uid), deleteField());
    const [first, firstValue, ...rest] = fields;
    updateDoc(
      doc(db, 'quiz_sessions', session.id),
      first as FieldPath,
      firstValue,
      ...rest
    ).catch((err: unknown) => logError('QuizLiveMonitor.absentUntil', err));
  }, [absentBlockOn, absentRows, sessionAbsentUntil, session.id]);
  const sharedSets = useTeacherSharedAccommodations(
    isOwner ? session.teacherUid : null
  );
  const [startedUids, setStartedUids] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const heldForStart = useMemo(
    () => heldStudentKeys(data.notJoined, rosters, sharedSets, startedUids),
    [data.notJoined, rosters, sharedSets, startedUids]
  );
  const startHeld = (studentUid: string) => {
    startHeldStudent({ sessionId: session.id, studentUid }).then(
      () => setStartedUids((prev) => new Set(prev).add(studentUid)),
      (err: unknown) => {
        const reason = (err as { details?: { reason?: unknown } } | null)
          ?.details?.reason;
        // Someone already pressed Start, or the hold is gone: the student can begin.
        if (reason === 'no-change' || reason === 'not-held')
          setStartedUids((prev) => new Set(prev).add(studentUid));
        else addToast('Could not start this student. Try again.', 'error');
      }
    );
  };

  // Live view (QUIZ_LIVE_VIEW.md D3): only the assigning teacher, on a running self-paced quiz.
  const canLiveView =
    authContext?.canAccessFeature?.(QUIZ_LIVE_VIEW_FEATURE) === true &&
    !!session.teacherUid &&
    authContext.user?.uid === session.teacherUid &&
    liveViewSupported(session) &&
    session.status === 'active' &&
    !outward.locked;
  const [liveViewKey, setLiveViewKey] = useState<string | null>(null);
  const [heldNotice, setHeldNotice] = useState<{
    classLabel: string | null;
    hold: PassHold;
  } | null>(null);
  // Quiz passwords need questions kept behind the class gate (a quiz assigned by class).
  const passwordsOn =
    authContext?.canAccessFeature?.('assignment-passwords') === true &&
    session.questionsInContent === true &&
    authContext.user?.uid === session.teacherUid;
  const [timeFor, setTimeFor] = useState<{ uid: string; name: string } | null>(
    null
  );
  // Pause or a lost gate closes the panel so it can't re-open and re-stamp on resume.
  if (!canLiveView && liveViewKey !== null) setLiveViewKey(null);

  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [openBucket, setOpenBucket] = useState<BucketKey | null>(null);
  const [presenting, setPresenting] = useState(false);
  const [gameNames, setGameNames] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [soundMuted, setSoundMuted] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  useClickOutside(menuRef, () => setMenuOpen(false));

  // Per-period sessions swap the single Pause button for one chip per period.
  const perPeriod = hasPeriodAccess(session);
  const periodNameFor = (key: string): string =>
    session.classPeriodByClassId?.[key] ??
    session.periodAccess?.[key]?.label ??
    key;
  const showStrip = perPeriod && session.status !== 'ended';
  // Chips double as the class filter only when every filter name has a chip.
  const chipNames = new Set(
    Object.keys(session.periodAccess ?? {}).map(periodNameFor)
  );
  const chipsFilter =
    showStrip && data.periodNames.every((p) => chipNames.has(p));
  const ownsSession =
    !!session.teacherUid && authContext?.user?.uid === session.teacherUid;
  const { setAssignmentTargets } = useSetAssignmentTargets();
  const periodActions = usePeriodAccess(
    session,
    {
      sessionCollection: 'quiz_sessions',
      assignmentCollection: 'quiz_assignments',
      toPerClass: ownsSession
        ? () => convertQuizToPerClass(session.teacherUid, session.id, rosters)
        : undefined,
      beforePass: ownsSession
        ? () =>
            liftExpiredQuizClose(
              session.teacherUid,
              session.id,
              setAssignmentTargets
            )
        : undefined,
    },
    rosters
  );
  const periodFailed = (err: unknown) => {
    logError('QuizLiveMonitor.periodAccess', err);
    addToast('Could not update the period. Try again.', 'error');
  };
  const startPeriods = async (start: () => Promise<void>) => {
    try {
      await start();
    } catch (err) {
      periodFailed(err);
    }
  };
  const partFailed = (err: unknown) => {
    logError('QuizLiveMonitor.openPart', err);
    addToast('Could not open the part. Try again.', 'error');
  };
  // "Schedule": one student's own window on any quiz; a whole-quiz gate moves to per-class rows on first use.
  const canSetTime =
    session.sessionMode === 'student' &&
    session.status !== 'ended' &&
    (perPeriod || (ownsSession && canConvertToPerClass(session)));
  const runPeriod = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      periodFailed(err);
    }
  };
  // Assigned tab (ASSIGNED_TAB.md slice 3): Quiz only, never a Review game.
  const assignedAssignment =
    assignedTab && !isReviewGame(session) && session.sessionMode !== 'game'
      ? assignedTab.assignment
      : null;
  const assignedOn = assignedAssignment != null;
  const periodLabels = assignedAssignment?.periodAccess;
  const onHeld = useCallback(
    (hold: PassHold, key: string | null) => {
      if (heldStudents(hold, Date.now()).length === 0) return;
      setHeldNotice({
        classLabel: key ? (periodLabels?.[key]?.label ?? null) : null,
        hold,
      });
    },
    [periodLabels]
  );
  const classActions = useQuizClassActions(
    assignedAssignment,
    assignedTab?.lifecycle ?? NO_LIFECYCLE,
    rosters,
    onHeld
  );
  const assignedNow = useServerNow(assignedOn ? 10_000 : null);
  const noticeHold = session.passHold ?? heldNotice?.hold ?? null;
  const noticeStudents = heldNotice
    ? heldStudents(noticeHold, assignedNow)
    : [];
  const featurePermissions = authContext?.featurePermissions;
  const assigned = useMemo(
    () =>
      assignedAssignment
        ? deriveAssignedStatus(
            quizAssignedInput(assignedAssignment, {
              responses,
              needsGrading: 0,
              bellFor: (access) =>
                todaysBell(access, rosters, featurePermissions, assignedNow),
            }),
            assignedNow
          )
        : null,
    [assignedAssignment, responses, rosters, featurePermissions, assignedNow]
  );
  const perClassBar = !!assigned && !assigned.singleLine;
  // The bar's class picker also filters the lists when every filter name is a class.
  const barFilters =
    perClassBar && data.periodNames.every((p) => chipNames.has(p));
  // A shared-gate quiz in several classes keeps its name filter; the actions show beside All classes.
  const namesPicker =
    !!assigned && assigned.singleLine && data.periodNames.length > 1;
  const keyForName = (name: string | undefined): string =>
    name == null
      ? ''
      : (Object.keys(session.periodAccess ?? {}).find(
          (key) => periodNameFor(key) === name
        ) ?? '');
  const [localClassKey, setLocalClassKey] = useState('');
  const pickedKey = !perClassBar
    ? ''
    : barFilters
      ? data.selectedPeriods.length === 1
        ? keyForName(data.selectedPeriods[0])
        : ''
      : localClassKey;
  const pickClass = (key: string) => {
    if (barFilters) data.setSelectedPeriods(key ? [periodNameFor(key)] : []);
    else setLocalClassKey(key);
  };
  // Opens on the class in session, or the one open, once the assignment arrives (D8).
  const [defaultedFor, setDefaultedFor] = useState<string | null>(null);
  if (assigned && defaultedFor !== session.id) {
    setDefaultedFor(session.id);
    setLocalClassKey('');
    const { kind, classKey } = assigned.action;
    if (
      perClassBar &&
      classKey &&
      (kind === 'open' || kind === 'resume' || kind === 'monitor')
    )
      pickClass(classKey);
  }
  const classPicker =
    data.periodNames.length > 1 &&
    !chipsFilter &&
    !perPeriod &&
    session.sessionMode !== 'game' &&
    !assignedOn;
  // The class picker shows one class or all, so drop a multi-class filter or a class no longer listed.
  if (
    ((chipsFilter || classPicker || barFilters || namesPicker) &&
      data.selectedPeriods.length > 1) ||
    ((classPicker || namesPicker) &&
      data.selectedPeriods.length === 1 &&
      !data.periodNames.includes(data.selectedPeriods[0]))
  )
    data.setSelectedPeriods([]);
  const periodBar = chipsFilter &&
    !assignedOn &&
    session.periodAccess && {
      periodAccess: session.periodAccess,
      dueAt: dueLockAt(session),
      selected:
        data.selectedPeriods.length === 1
          ? (Object.keys(session.periodAccess).find(
              (key) => periodNameFor(key) === data.selectedPeriods[0]
            ) ?? '')
          : '',
      onSelect: (key: string) =>
        data.setSelectedPeriods(key ? [periodNameFor(key)] : []),
      onStart: (key: string) =>
        startPeriods(() => periodActions.startPeriod(key)),
      onPause: (key: string) => runPeriod(() => periodActions.pausePeriod(key)),
      onExtend: (key: string, by: number | null) =>
        runPeriod(() => periodActions.extendPeriod(key, by)),
      extendMs: EXTEND_MS,
    };

  const confirmClose = (name: string | null) =>
    showConfirm(
      name
        ? `Students in ${name} will no longer be able to access this quiz. Open attempts will be submitted.`
        : 'Students will no longer be able to access this quiz. Open attempts will be submitted.',
      {
        title: name ? `Close ${name}` : 'Close',
        variant: 'warning',
        confirmLabel: 'Close',
      }
    );
  const classBarActions = (
    c: AssignedClass,
    key: string | null,
    name: string | null
  ): AssignedBarAction[] => {
    const open: AssignedBarAction = {
      kind: 'open',
      label: name ? `Open for ${name}` : 'Open',
      primary: true,
      anchor: tourTypeAttr('quiz-monitor.period-start', 'quiz'),
      onClick: () => startPeriods(() => classActions.openClass(key)),
    };
    const close = (primary: boolean): AssignedBarAction => ({
      kind: 'close',
      label: name ? `Close ${name}` : 'Close',
      primary,
      anchor: tourTypeAttr('quiz-monitor.class-close', 'quiz'),
      onClick: async () => {
        if (!(await confirmClose(name))) return;
        outward.audit('Close class', VIEW_AS_WRITES.end);
        await runPeriod(() => classActions.closeClass(key));
      },
    });
    switch (c.status) {
      case 'open':
        return [
          {
            kind: 'pause',
            label: 'Pause',
            primary: false,
            anchor: tourTypeAttr('quiz-monitor.period-pause', 'quiz'),
            onClick: () => runPeriod(() => classActions.pauseClass(key)),
          },
          close(true),
        ];
      case 'paused':
        return [
          {
            kind: 'resume',
            label: 'Resume',
            primary: true,
            anchor: tourTypeAttr('quiz-monitor.class-resume', 'quiz'),
            onClick: () => startPeriods(() => classActions.openClass(key)),
          },
          close(false),
        ];
      case 'closed':
        return [
          {
            kind: 'reopen',
            label: name ? `Reopen for ${name}` : 'Reopen',
            primary: true,
            anchor: tourTypeAttr('quiz-monitor.class-reopen', 'quiz'),
            onClick: () => startPeriods(() => classActions.reopenClass(key)),
          },
        ];
      default:
        return [open];
    }
  };
  const assignedDueAt = dueLockAt(session);
  const classOptionText = (c: AssignedClass): string => {
    if (c.status === 'scheduled' && c.opensAt != null)
      return `Opens ${formatClock(c.opensAt)}`;
    if (
      c.status === 'open' &&
      assignedDueAt != null &&
      assignedNow >= assignedDueAt
    )
      return 'Late';
    if (c.status === 'open' && c.closesAt != null)
      return `Open until ${formatClock(c.closesAt)}`;
    // The assignment page has no word for a class not opened yet (V2).
    if (pageViews && c.status === 'ready')
      return c.inSession ? 'In class now' : '';
    return CLASS_STATUS_WORD[c.status];
  };
  const classOption = (label: string, c: AssignedClass) => {
    const text = classOptionText(c);
    return text ? `${label} · ${text}` : label;
  };
  const pickedClass = assigned?.classes.find((c) => c.key === pickedKey);
  const topClass = assigned?.classes.reduce<AssignedClass | undefined>(
    (best, c) =>
      !best || STATUS_RANK[c.status] < STATUS_RANK[best.status] ? c : best,
    undefined
  );
  const headerClassStatus = (pickedClass ?? topClass)?.status;
  // A one-class quiz with its own gate keeps More time on that class.
  const soleKey =
    assigned?.singleLine && Object.keys(session.periodAccess ?? {}).length === 1
      ? Object.keys(session.periodAccess ?? {})[0]
      : '';
  const timeKey = pickedKey || soleKey;
  const timeClass = pickedClass ?? (soleKey ? assigned?.classes[0] : undefined);
  const timeAccess = timeKey ? session.periodAccess?.[timeKey] : undefined;
  const assignedBar = assigned ? (
    <AssignedClassBar
      picker={
        perClassBar
          ? {
              value: pickedKey,
              options: [
                { value: '', label: 'All classes' },
                ...[...assigned.classes]
                  .sort((a, b) =>
                    a.label.localeCompare(b.label, undefined, {
                      numeric: true,
                    })
                  )
                  .map((c) => ({
                    value: c.key,
                    label: classOption(c.label, c),
                  })),
              ],
              onChange: pickClass,
            }
          : namesPicker && assigned.classes[0]
            ? {
                value:
                  data.selectedPeriods.length === 1
                    ? data.selectedPeriods[0]
                    : '',
                options: [
                  { value: '', label: 'All classes' },
                  ...data.periodNames.map((p) => ({
                    value: p,
                    label: classOption(p, assigned.classes[0]),
                  })),
                ],
                onChange: (name: string) =>
                  data.setSelectedPeriods(name ? [name] : []),
              }
            : undefined
      }
      actions={
        perClassBar
          ? pickedClass
            ? classBarActions(pickedClass, pickedClass.key, pickedClass.label)
            : []
          : assigned.classes[0] &&
              !(namesPicker && data.selectedPeriods.length === 1)
            ? classBarActions(assigned.classes[0], null, null)
            : []
      }
      moreTime={
        timeClass?.status === 'open' && timeAccess?.closeAt != null
          ? {
              classLabel: timeClass.label,
              extendMs: EXTEND_MS,
              onExtend: (by) =>
                runPeriod(() => periodActions.extendPeriod(timeKey, by)),
              anchors: {
                extend: tourTypeAttr('quiz-monitor.period-extend', 'quiz'),
              },
            }
          : undefined
      }
      disabled={outward.locked}
      disabledTitle={outward.lockedTitle}
    />
  ) : null;

  // Reset local navigation when the monitored session changes.
  const [prevSessionId, setPrevSessionId] = useState(session.id);
  if (session.id !== prevSessionId) {
    setPrevSessionId(session.id);
    setScreen({ name: 'home' });
    setOpenBucket(null);
    setPresenting(false);
    setGameNames(false);
    setLiveViewKey(null);
  }

  const isGame = session.sessionMode === 'game';
  const tourType = session.widgetKind ?? 'quiz';
  const gameNow = useServerNow(
    isGame && session.status !== 'ended' ? 250 : null
  );
  const gameControls = useGameClockControls(session, isGame, (message) =>
    addToast(message, 'error')
  );
  const gameClock = readGameClock(session, gameNow);
  const gameStats = isGame ? summarizeGameBoard(responses, gameNow) : null;
  const gameEntries = useMemo(
    () =>
      isGame
        ? buildGameLeaderboard(responses, data.pinToName, data.byStudentUid)
        : [],
    [isGame, responses, data.pinToName, data.byStudentUid]
  );
  const gameBoard = gameStats && {
    clock: gameClock,
    stats: gameStats,
    entries: gameEntries,
    rows: boardRankRows(session.boardRankLimit),
    showNames: gameNames,
    nowMs: gameNow,
  };
  const scoringConfig = {
    speedBonusEnabled: session.speedBonusEnabled,
    streakBonusEnabled: session.streakBonusEnabled,
  };

  // Review ranks everyone so each device finds its own row by studentUid.
  const liveEntries = () =>
    toBroadcastLeaderboard(
      isGame
        ? buildGameLeaderboard(responses, data.pinToName, data.byStudentUid)
        : buildLiveLeaderboard(
            responses,
            quizData.questions,
            scoringConfig,
            data.pinToName,
            data.byStudentUid,
            fibGrading,
            session.boardRankLimit ? null : 10
          )
    );

  // Broadcast the live leaderboard to the session doc (unchanged plumbing).
  const fingerprintRef = useRef<string | null>(null);
  const clearedRef = useRef(false);
  useEffect(() => {
    fingerprintRef.current = null;
    clearedRef.current = false;
  }, [session.id]);
  useEffect(() => {
    const shouldBroadcast =
      session.status === 'active' &&
      !assessmentOnly &&
      (isGame || isGamificationActive(scoringConfig));
    if (!shouldBroadcast) {
      if (session.status === 'ended' || clearedRef.current) return;
      clearedRef.current = true;
      fingerprintRef.current = null;
      clearLiveLeaderboard(session.id).catch((err) =>
        console.error(
          '[QuizLiveMonitor] Failed clearing live leaderboard:',
          err
        )
      );
      return;
    }
    clearedRef.current = false;
    const timer = setTimeout(() => {
      const entries = liveEntries();
      const fingerprint = JSON.stringify(entries);
      if (fingerprint === fingerprintRef.current) return;
      fingerprintRef.current = fingerprint;
      publishLiveLeaderboard(session.id, entries).catch((err) =>
        console.error(
          '[QuizLiveMonitor] Failed updating live leaderboard:',
          err
        )
      );
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    responses,
    quizData.questions,
    data.pinToName,
    data.byStudentUid,
    session.id,
    session.status,
    session.speedBonusEnabled,
    session.streakBonusEnabled,
    session.boardRankLimit,
  ]);

  // Sound cues on review phase and session end.
  const soundsOn = (session.soundEffectsEnabled ?? false) && !assessmentOnly;
  const isReviewing = session.questionPhase === 'reviewing';
  const prevReviewingRef = useRef(isReviewing);
  useEffect(() => {
    if (!prevReviewingRef.current && isReviewing) {
      if (soundsOn && !soundMuted) playPodiumFanfare();
    }
    prevReviewingRef.current = isReviewing;
  }, [isReviewing, soundsOn, soundMuted]);
  const prevStatusRef = useRef(session.status);
  useEffect(() => {
    if (prevStatusRef.current === 'active' && session.status === 'ended') {
      if (soundsOn && !soundMuted) playQuizCompleteCelebration();
    }
    prevStatusRef.current = session.status;
  }, [session.status, soundsOn, soundMuted]);

  const handleEnd = async () => {
    if (outward.locked) return;
    const ok = isGame
      ? await showConfirm(
          'End this game? The student link stops working, but all responses are preserved in the archive.',
          { title: 'End game', variant: 'warning', confirmLabel: 'End' }
        )
      : await confirmCloseAll(showConfirm, session.quizTitle || quizData.title);
    if (!ok) return;
    outward.audit('End assignment', VIEW_AS_WRITES.end);
    setEnding(true);
    try {
      // The game's final ranks land before devices switch to their end screen.
      if (isGame) await publishLiveLeaderboard(session.id, liveEntries());
      await onEnd();
    } catch (err) {
      logError('QuizLiveMonitor.end', err);
      addToast('Could not close the assignment. Try again.', 'error');
    } finally {
      setEnding(false);
    }
  };

  const handleAdvance = async () => {
    try {
      await onAdvance();
    } catch (err) {
      logError('QuizLiveMonitor.advance', err);
      addToast('Could not update the session. Try again.', 'error');
    }
  };

  const handleTogglePause = async () => {
    if (toggling) return;
    setToggling(true);
    try {
      if (session.status === 'paused') await onResume?.();
      else await onPause?.();
    } catch (err) {
      logError('QuizLiveMonitor.pause', err);
      addToast('Could not update the session. Try again.', 'error');
    } finally {
      setToggling(false);
    }
  };

  const handleRemove = useCallback(
    async (key: string) => {
      try {
        await onRemoveStudent?.(key);
      } catch (err) {
        logError('QuizLiveMonitor.remove', err);
        addToast('Could not remove the student. Try again.', 'error');
      }
    },
    [onRemoveStudent, addToast]
  );

  // Unlock and Reopen also let the student in when the quiz or their class has closed for them; false when that failed.
  const letBackIn = useCallback(
    async (key: string): Promise<boolean> => {
      const r = responses.find((x) => (x._responseKey ?? x.studentUid) === key);
      const now = getServerNow();
      if (
        !perPeriod ||
        !r?.studentUid ||
        !needsLetInToResume(session, r.classId, r.studentUid, now)
      )
        return true;
      try {
        await periodActions.letIn(r.studentUid, resumePassUntil(now));
        return true;
      } catch (err) {
        logError('QuizLiveMonitor.letIn', err);
        addToast('Could not update the period. Try again.', 'error');
        return false;
      }
    },
    [responses, perPeriod, session, periodActions, addToast]
  );

  const handleUnlockAttempt = useCallback(
    async (key: string) => {
      const ok = await showConfirm(
        "Unlock this student's attempt so they can resume? Their answers are preserved.",
        { title: 'Unlock attempt?', variant: 'warning', confirmLabel: 'Unlock' }
      );
      if (!ok) return;
      try {
        await onUnlockStudent?.(key);
        if (await letBackIn(key)) addToast('Attempt unlocked.', 'success');
      } catch (err) {
        logError('QuizLiveMonitor.unlock', err);
        addToast('Could not unlock the attempt. Try again.', 'error');
      }
    },
    [onUnlockStudent, letBackIn, showConfirm, addToast]
  );

  const handleDeleteAttempt = useCallback(
    async (key: string, attempt: number, attempts: number) => {
      const name = attemptLabel(attempt).toLowerCase();
      const latest = attempt === attempts;
      const message = latest
        ? `This will delete the student's ${name}. Their ${attemptLabel(attempt - 1).toLowerCase()} will come back as submitted. Select Reopen to let them keep working on their ${attemptLabel(attempt - 1).toLowerCase()}.`
        : typeof session.attemptLimit === 'number' && session.attemptLimit > 0
          ? `This will delete the student's ${name}. The deleted attempt still counts toward the attempt limit.`
          : `This will delete the student's ${name}.`;
      const ok = await showConfirm(message, {
        title: `Delete ${name}?`,
        variant: 'danger',
        confirmLabel: 'Delete attempt',
      });
      if (!ok) return;
      try {
        await deleteAttempt?.(key, attempt);
        addToast(`${attemptLabel(attempt)} deleted.`, 'success');
      } catch (err) {
        logError('QuizLiveMonitor.deleteAttempt', err);
        addToast(
          isMissingAttempt(err)
            ? 'This attempt is no longer saved.'
            : 'Could not delete the attempt. Try again.',
          'error'
        );
      }
    },
    [deleteAttempt, showConfirm, addToast, session.attemptLimit]
  );

  const sessionEnded = session.status === 'ended';
  const handleReopenPicked = useCallback(
    async (keys: string[]) => {
      if (!reopenPicker) return;
      const wanted = new Set(keys);
      const picks = reopenOptions.filter((o) => wanted.has(o.key));
      let started = false;
      try {
        // The quiz leaves Ended first, so End's delayed turn-in can't undo the reopens.
        await reopenPicker.onStart();
        started = true;
        const outcomes = await Promise.allSettled(
          picks.map((p) =>
            p.responseKey && onReopenStudent
              ? onReopenStudent(p.responseKey)
              : Promise.resolve()
          )
        );
        const failed = outcomes.filter((o) => o.status === 'rejected');
        if (failed.length > 0)
          logError('QuizLiveMonitor.reopenPicked', failed[0]);
        // A student whose attempt didn't reopen stays submitted, so the quiz can still end on its own.
        const reopened = picks.filter(
          (_, i) => outcomes[i].status === 'fulfilled'
        );
        if (reopened.length === 0) throw new Error('No student reopened');
        await reopenPicker.onConfirm(reopened.map((p) => p.uid));
        if (failed.length > 0)
          addToast(
            `Could not reopen for ${failed.length} student${failed.length === 1 ? '' : 's'}.`,
            'error'
          );
        addToast(
          `Reopened for ${reopened.length} student${reopened.length === 1 ? '' : 's'}.`,
          'success'
        );
        reopenPicker.onDone();
      } catch (err) {
        logError('QuizLiveMonitor.reopenPicked', err);
        // Put the quiz back to Ended rather than leave it paused for everyone.
        if (started)
          await reopenPicker
            .onAbort()
            .catch((e: unknown) => logError('QuizLiveMonitor.reopenAbort', e));
        addToast('Could not reopen the quiz. Try again.', 'error');
      }
    },
    [reopenPicker, reopenOptions, onReopenStudent, addToast]
  );

  const handleReopen = useCallback(
    async (key: string) => {
      if (sessionEnded) {
        await showAlert(REOPEN_ENDED_REASON, { title: 'Reopen quiz' });
        return;
      }
      const ok = await showConfirm(
        'Let this student change their answers and submit again? Their score is cleared until they do.',
        { title: 'Reopen quiz?', confirmLabel: 'Reopen' }
      );
      if (!ok) return;
      try {
        await onReopenStudent?.(key);
        if (await letBackIn(key)) addToast('Quiz reopened.', 'success');
      } catch (err) {
        logError('QuizLiveMonitor.reopen', err);
        addToast('Could not reopen the quiz. Try again.', 'error');
      }
    },
    [sessionEnded, onReopenStudent, showAlert, showConfirm, addToast, letBackIn]
  );

  // One Let in now (flag student-let-in): reopens, unlocks or opens the door, then lets the student past any close.
  const letInNowOn =
    authContext?.canAccessFeature?.('student-let-in') === true &&
    session.status !== 'ended';
  const handleLetInNow = async (
    key: string,
    mode: LetInNowMode,
    name: string
  ) => {
    const r = responses.find((x) => (x._responseKey ?? x.studentUid) === key);
    if (mode === 'door') {
      if (r?.studentUid)
        await runPeriod(() =>
          periodActions.letIn(r.studentUid, resumePassUntil(getServerNow()))
        );
      return;
    }
    const unlock = mode === 'unlock';
    const ok = await showConfirm(
      unlock
        ? 'This student will be able to continue their attempt. Their answers are saved. One tab warning is removed.'
        : 'This student will be able to change their answers and submit again. Their score is cleared until they submit.',
      unlock
        ? { title: 'Unlock quiz?', confirmLabel: 'Unlock' }
        : { title: 'Unsubmit quiz?', confirmLabel: 'Unsubmit' }
    );
    if (!ok) return;
    try {
      await (mode === 'reopen'
        ? onReopenStudent?.(key)
        : onUnlockStudent?.(key, { takeBackWarning: true }));
      if (await letBackIn(key))
        addToast(
          unlock ? `Unlocked ${name}.` : `Unsubmitted ${name}.`,
          'success'
        );
    } catch (err) {
      logError('QuizLiveMonitor.letInNow', err);
      addToast('Could not let the student in. Try again.', 'error');
    }
  };

  const handleSubmitForStudent = useCallback(
    async (key: string) => {
      const ok = await showConfirm(
        "Submit this student's quiz? Responses may be incomplete.",
        { title: 'Submit for student?', confirmLabel: 'Submit' }
      );
      if (!ok) return;
      try {
        await onSubmitForStudent?.(key);
        addToast('Submitted for the student.', 'success');
      } catch (err) {
        logError('QuizLiveMonitor.submitForStudent', err);
        addToast('Could not submit for the student. Try again.', 'error');
      }
    },
    [onSubmitForStudent, showConfirm, addToast]
  );

  // Pause or Resume one student; Resume also lets them in when their class is closed.
  const studentPauseOn =
    session.status !== 'ended' &&
    !outward.locked &&
    (!!onPauseStudent || isOwner);
  const canLetInOnResume = perPeriod || canSetTime;
  const handlePauseStudent = async (key: string, paused: boolean) => {
    try {
      await (onPauseStudent
        ? onPauseStudent(key, paused)
        : setQuizStudentPaused(session.id, key, paused));
    } catch (err) {
      logError('QuizLiveMonitor.pauseStudent', err);
      addToast(
        paused
          ? 'Could not pause the student. Try again.'
          : 'Could not resume the student. Try again.',
        'error'
      );
      return;
    }
    if (paused || !canLetInOnResume) return;
    const r = data.allNames.find((n) => n.key === key)?.response;
    if (
      r?.studentUid &&
      !studentCanEnterAnyGate(
        session,
        r.classId ? [r.classId] : [],
        r.studentUid,
        getServerNow()
      )
    )
      await runPeriod(() =>
        authContext?.canAccessFeature?.('student-let-in') === true
          ? periodActions.letIn(r.studentUid, resumePassUntil(getServerNow()))
          : periodActions.letIn(r.studentUid)
      );
  };

  const handleReleasePaperRow = useCallback(
    async (key: string) => {
      const ok = await showConfirm(
        'Their old device will lose this row. Their scanned answers stay. They can join again with their PIN.',
        { title: 'Let this student rejoin?', confirmLabel: 'Let rejoin' }
      );
      if (!ok) return;
      try {
        await onReleasePaperRow?.(key);
        addToast('Student can rejoin.', 'success');
      } catch (err) {
        logError('QuizLiveMonitor.releasePaperRow', err);
        addToast('Could not free this row. Try again.', 'error');
      }
    },
    [onReleasePaperRow, showConfirm, addToast]
  );

  const handleUnlockResults = useCallback(
    async (key: string) => {
      try {
        await onUnlockResultsForStudent?.(key);
        addToast('Results unlocked.', 'success');
      } catch (err) {
        logError('QuizLiveMonitor.unlockResults', err);
        addToast('Could not unlock results. Try again.', 'error');
      }
    },
    [onUnlockResultsForStudent, addToast]
  );

  const handleAllowAnyBrowser = useCallback(
    async (key: string) => {
      try {
        await onAllowAnyBrowser?.(key);
      } catch (err) {
        logError('QuizLiveMonitor.allowAnyBrowser', err);
        addToast("Couldn't allow any browser. Try again.", 'error');
      }
    },
    [onAllowAnyBrowser, addToast]
  );

  const handleClearHand = useCallback(
    async (key: string) => {
      try {
        await onClearHand?.(key);
      } catch (err) {
        logError('QuizLiveMonitor.clearHand', err);
        addToast('Could not clear the hand. Try again.', 'error');
      }
    },
    [onClearHand, addToast]
  );

  const handleUpdateSession = useCallback(
    (updates: Partial<QuizSession>) => {
      updateDoc(doc(db, 'quiz_sessions', session.id), updates).catch((err) => {
        logError('QuizLiveMonitor.updateSession', err);
        addToast('Could not save the setting. Try again.', 'error');
      });
    },
    [session.id, addToast]
  );

  const currentQ = data.currentQ;
  const revealed = currentQ
    ? session.revealedAnswers?.[currentQ.id]
    : undefined;

  // Presentation inputs. Standings reuse the broadcast leaderboard builder so
  // there is only ever one ranking path.
  const standings = useMemo(
    () =>
      presenting && isGame
        ? gameEntries
        : presenting
          ? buildLiveLeaderboard(
              responses,
              quizData.questions,
              {
                speedBonusEnabled: session.speedBonusEnabled,
                streakBonusEnabled: session.streakBonusEnabled,
              },
              data.pinToName,
              data.byStudentUid,
              fibGrading,
              session.boardRankLimit ? null : 10
            )
          : [],
    [
      fibGrading,
      presenting,
      isGame,
      gameEntries,
      session.boardRankLimit,
      responses,
      quizData.questions,
      session.speedBonusEnabled,
      session.streakBonusEnabled,
      data.pinToName,
      data.byStudentUid,
    ]
  );
  const classAverage = useMemo(() => {
    const scored = data.students
      .map((s) => s.bandScore)
      .filter((s): s is number => s != null);
    if (scored.length === 0) return null;
    return Math.round(scored.reduce((a, b) => a + b, 0) / scored.length);
  }, [data.students]);
  const presentHasMedia = resolveStimuli(
    currentQ?.stimulusIds,
    session.stimuli
  ).some((s) => s.type === 'audio' || s.type === 'video');
  const canReveal =
    !assessmentOnly &&
    (session.showCorrectOnBoard ?? false) &&
    session.sessionMode !== 'student' &&
    !sessionEnded &&
    !!currentQ &&
    // A random-number answer differs per student, so it has no class reveal.
    !currentQ.calc;

  // Live-game extras only; Quiz assessments have none, so their footer has no menu.
  const menuItems: {
    label: string;
    icon: React.ElementType;
    tour?: ReturnType<typeof tourAttr>;
    onClick: () => void;
  }[] = assessmentOnly
    ? []
    : [
        {
          label: presenting ? 'Close presentation' : 'Present to class',
          icon: MonitorPlay,
          tour: tourAttr('quiz-monitor.menu-present', widgetId, tourType),
          onClick: () => setPresenting((v) => !v),
        },
        ...(canReveal
          ? [
              revealed
                ? {
                    label: 'Hide revealed answer',
                    icon: EyeOff,
                    onClick: () => void onHideAnswer?.(currentQ.id),
                  }
                : {
                    label: 'Reveal answer to class',
                    icon: Eye,
                    onClick: () =>
                      void onRevealAnswer?.(
                        currentQ.id,
                        currentQ.correctAnswer
                      ),
                  },
            ]
          : []),
        ...(soundsOn
          ? [
              {
                label: soundMuted ? 'Unmute sounds' : 'Mute sounds',
                icon: soundMuted ? VolumeX : Volume2,
                tour: tourAttr(
                  'quiz-monitor.menu-mute-sounds',
                  widgetId,
                  tourType
                ),
                onClick: () => setSoundMuted((v) => !v),
              },
            ]
          : []),
      ];

  // Board view hides WHO raised a hand / is idle; on by default since the widget is usually projected.
  const boardView = config.monitorBoardView ?? true;

  const onHome = screen.name === 'home';
  const headerTitle = onHome
    ? session.quizTitle || quizData.title
    : screen.name === 'question'
      ? `Q${screen.index + 1} results`
      : SCREEN_TITLES[screen.name];

  return (
    <div className="h-full w-full flex flex-col bg-white text-brand-gray-dark relative">
      {reopenPicker && (
        <ReopenStudentsDialog
          isOpen
          title="Reopen for selected students"
          students={reopenOptions}
          onClose={reopenPicker.onClose}
          onConfirm={handleReopenPicked}
        />
      )}
      {heldNotice && noticeStudents.length > 0 && assignedAssignment && (
        <HeldStudentsDialog
          classLabel={heldNotice.classLabel}
          students={noticeStudents}
          names={data.byStudentUid}
          accent={LIBRARY_HEADER_ACCENTS.quiz}
          edit={
            authContext?.user?.uid === assignedAssignment.teacherUid
              ? {
                  teacherUid: assignedAssignment.teacherUid,
                  assignmentId: assignedAssignment.id,
                  hold: noticeHold,
                  dueAt: session.dueAt,
                }
              : null
          }
          onError={(m) => addToast(m, 'error')}
          onClose={() => setHeldNotice(null)}
        />
      )}
      {timeFor && (
        <SetStudentTimeDialog
          studentName={timeFor.name}
          current={studentSetTime(session, timeFor.uid)}
          dueAt={session.dueAt}
          password={
            passwordsOn && session.teacherUid
              ? {
                  sessionId: session.id,
                  teacherUid: session.teacherUid,
                  uid: timeFor.uid,
                  onError: (m) => addToast(m, 'error'),
                }
              : undefined
          }
          onClose={() => setTimeFor(null)}
          onSave={async (time) => {
            try {
              await periodActions.setStudentTime(timeFor.uid, time);
            } catch (err) {
              logError('QuizLiveMonitor.setStudentTime', err);
              addToast('Could not save the time. Try again.', 'error');
              throw err;
            }
          }}
        />
      )}
      {canLiveView && liveViewKey && (
        <Suspense fallback={null}>
          <LiveViewPanel
            session={session}
            students={data.byBucket.inProgress}
            studentKey={liveViewKey}
            onSelect={setLiveViewKey}
            onClose={() => setLiveViewKey(null)}
            overridesByStudentUid={overridesByStudentUid}
          />
        </Suspense>
      )}
      <MonitorHeader
        title={headerTitle}
        status={
          session.status === 'paused'
            ? 'paused'
            : session.status === 'ended'
              ? 'ended'
              : 'live'
        }
        classStatus={assignedOn ? headerClassStatus : undefined}
        hidePill={
          !!pageViews &&
          (headerClassStatus === 'ready' || headerClassStatus === 'scheduled')
        }
        onBack={
          onBack != null || !onHome
            ? () =>
                onHome
                  ? onBack?.()
                  : setScreen(
                      screen.name === 'question'
                        ? { name: 'questions' }
                        : { name: 'home' }
                    )
            : undefined
        }
        backAnchor={tourAttr('quiz-monitor.back', widgetId, tourType)}
        accent={LIBRARY_HEADER_ACCENTS[tourType]}
        // A connected Review carries the corner tab; keep the status pill clear of it.
        paddingRight={liveScoreboardLink ? 40 : undefined}
      />
      {screen.name === 'home' && pageViews}

      <div
        className="flex-1 overflow-y-auto"
        style={{ padding: 'min(12px, 3cqmin)' }}
      >
        {screen.name === 'home' && (
          <div
            className={`flex flex-col ${isGame && boardView ? 'min-h-full' : ''}`}
            style={{ gap: 'min(10px, 2.5cqmin)' }}
          >
            {showStrip && !periodBar && !assignedOn && (
              <PeriodAccessStrip
                periodAccess={session.periodAccess}
                extendMs={EXTEND_MS}
                dueAt={dueLockAt(session)}
                onStart={(key) =>
                  startPeriods(() => periodActions.startPeriod(key))
                }
                onPause={(key) =>
                  runPeriod(() => periodActions.pausePeriod(key))
                }
                onExtend={(key, by) =>
                  runPeriod(() => periodActions.extendPeriod(key, by))
                }
              />
            )}
            {data.periodNames.length > 1 &&
              !(assignedOn ? barFilters || namesPicker : chipsFilter) &&
              !classPicker && (
                <div
                  className="flex flex-wrap"
                  style={{ gap: 'min(4px, 1cqmin)' }}
                >
                  {data.periodNames.map((p) => {
                    const on = data.selectedPeriods.includes(p);
                    return (
                      <button
                        key={p}
                        onClick={() =>
                          data.setSelectedPeriods(
                            on
                              ? data.selectedPeriods.filter((x) => x !== p)
                              : [...data.selectedPeriods, p]
                          )
                        }
                        aria-pressed={on}
                        {...tourFieldAttr(
                          'quiz-monitor.period-filter',
                          'quiz',
                          p
                        )}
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
                        {p}
                      </button>
                    );
                  })}
                </div>
              )}
            {gameBoard ? (
              <div
                className={`rounded-xl overflow-hidden border border-brand-gray-lightest ${
                  boardView ? 'relative flex-1' : 'relative shrink-0'
                }`}
                style={{ height: boardView ? undefined : '55cqh' }}
              >
                <div
                  className="absolute inset-0"
                  {...tourAttr('review-game.board', widgetId, tourType)}
                >
                  <GameBoard {...gameBoard} />
                </div>
              </div>
            ) : (
              <CurrentQuestionCard
                session={session}
                currentQ={currentQ}
                answered={data.answeredCurrent}
                total={data.totalStudents}
                doneCount={data.counts.done}
                onAdvance={handleAdvance}
                widgetId={widgetId}
                periodControls={
                  assignedBar ??
                  (classPicker ? (
                    <ClassPicker
                      names={data.periodNames}
                      selected={
                        data.selectedPeriods.length === 1
                          ? data.selectedPeriods[0]
                          : ''
                      }
                      onSelect={(name) =>
                        data.setSelectedPeriods(name ? [name] : [])
                      }
                      status={session.status}
                      onToggle={
                        // One Pause stops every class, so it shows only beside All classes.
                        (onPause ?? onResume) &&
                        session.status !== 'ended' &&
                        data.selectedPeriods.length !== 1
                          ? handleTogglePause
                          : undefined
                      }
                      toggleAnchor={tourAttr(
                        'quiz.pause-resume',
                        widgetId,
                        tourType
                      )}
                    />
                  ) : (
                    periodBar && (
                      <PeriodBar
                        {...periodBar}
                        anchors={{
                          start: tourTypeAttr(
                            'quiz-monitor.period-start',
                            'quiz'
                          ),
                          pause: tourTypeAttr(
                            'quiz-monitor.period-pause',
                            'quiz'
                          ),
                          extend: tourTypeAttr(
                            'quiz-monitor.period-extend',
                            'quiz'
                          ),
                        }}
                      />
                    )
                  ))
                }
              />
            )}
            {!isGame && (
              <OpenPartControl
                session={session}
                responses={responses}
                periodNames={data.periodNames}
                disabled={outward.locked}
                disabledTitle={outward.lockedTitle}
                onError={partFailed}
              />
            )}
            {!(isGame && boardView) && (
              <StatusBuckets
                counts={{
                  ...data.counts,
                  notStarted:
                    data.counts.notStarted +
                    data.notJoined.length -
                    absentCount,
                }}
                notes={
                  absentCount > 0
                    ? {
                        notStarted: (
                          <span
                            className="font-sans text-brand-gray-primary tabular-nums"
                            style={{
                              fontSize:
                                'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
                              marginTop: 'min(2px, 0.5cqmin)',
                            }}
                          >
                            {absentCount} absent
                          </span>
                        ),
                      }
                    : undefined
                }
                handCount={
                  session.handRaiseEnabled === true ? data.handCount : 0
                }
                idleCount={data.idleCount}
                openBucket={openBucket}
                onToggle={(key) =>
                  setOpenBucket((cur) => (cur === key ? null : key))
                }
              />
            )}
            {openBucket && !(isGame && boardView) && (
              <RosterList
                bucket={openBucket}
                students={data.byBucket[openBucket]}
                notJoined={
                  openBucket === 'notStarted' ? data.notJoined : undefined
                }
                paperBatchIds={paperBatchIds}
                onSetAbsent={
                  !outward.locked && session.status !== 'ended'
                    ? markAbsent
                    : undefined
                }
                session={session}
                config={config}
                isGamified={data.isGamified}
                onUpdateConfig={onUpdateConfig}
                onRemove={onRemoveStudent ? handleRemove : undefined}
                onUnlockAttempt={
                  onUnlockStudent ? handleUnlockAttempt : undefined
                }
                onReopen={onReopenStudent ? handleReopen : undefined}
                onDeleteAttempt={
                  deleteAttempt ? handleDeleteAttempt : undefined
                }
                onSubmitForStudent={
                  onSubmitForStudent ? handleSubmitForStudent : undefined
                }
                onReleasePaperRow={
                  onReleasePaperRow && ownsSession
                    ? handleReleasePaperRow
                    : undefined
                }
                onUnlockResults={
                  onUnlockResultsForStudent ? handleUnlockResults : undefined
                }
                onClearHand={onClearHand ? handleClearHand : undefined}
                onAllowAnyBrowser={
                  onAllowAnyBrowser ? handleAllowAnyBrowser : undefined
                }
                onLetIn={
                  (perPeriod || canSetTime) && session.status !== 'ended'
                    ? (uid) => void runPeriod(() => periodActions.letIn(uid))
                    : undefined
                }
                onSetTime={
                  canSetTime
                    ? (uid, name) => setTimeFor({ uid, name })
                    : undefined
                }
                onLetInNow={
                  letInNowOn
                    ? (key, mode, name) => void handleLetInNow(key, mode, name)
                    : undefined
                }
                onPauseStudent={
                  studentPauseOn
                    ? (key, paused) => void handlePauseStudent(key, paused)
                    : undefined
                }
                heldForStart={heldForStart}
                onStartHeld={
                  heldForStart.size > 0 &&
                  session.status !== 'ended' &&
                  !outward.locked
                    ? startHeld
                    : undefined
                }
                onOpenPart={
                  session.status !== 'ended' && !outward.locked
                    ? (response, part) =>
                        void openQuizPart(
                          session.id,
                          { kind: 'student', response },
                          part
                        ).catch(partFailed)
                    : undefined
                }
                overridesBySourcedId={overridesBySourcedId}
                targetRefKeyByStudentUid={data.targetRefKeyByStudentUid}
                boardViewChip={!!assignmentSettings}
                onLiveView={
                  canLiveView
                    ? (key) => {
                        markPreviewUsed('quiz-live-view');
                        setLiveViewKey(key);
                      }
                    : undefined
                }
                onPrintCopy={
                  onPrintPaperCopy && printSeats && !outward.locked
                    ? (key) => {
                        const seat = printSeats.get(key);
                        if (seat) onPrintPaperCopy(seat);
                      }
                    : undefined
                }
                printCopyKeys={printCopyKeys}
              />
            )}
            {!openBucket && !(isGame && boardView) && (
              <StudentNamesList
                rows={[
                  ...(['notStarted', 'inProgress', 'done'] as const).flatMap(
                    (bucket) =>
                      data.byBucket[bucket].map((s) => ({
                        key: s.key,
                        name: s.name,
                        sortName: s.sortName,
                        bucket,
                      }))
                  ),
                  ...data.notJoined.map((s) => ({
                    key: s.key,
                    name: s.name,
                    bucket: 'notStarted' as const,
                    absent: s.absent,
                  })),
                ]}
              />
            )}
          </div>
        )}
        {screen.name === 'questions' && (
          <QuestionResults
            quizData={quizData}
            responses={responses}
            onOpenQuestion={(index) => setScreen({ name: 'question', index })}
          />
        )}
        {screen.name === 'question' && quizData.questions[screen.index] && (
          <QuestionDetail
            session={session}
            question={quizData.questions[screen.index]}
            index={screen.index}
            responses={responses}
            fibGrading={fibGrading}
          />
        )}
        {screen.name === 'code' && showJoinCode && (
          <JoinCodeScreen session={session} />
        )}
        {screen.name === 'settings' && (
          <QuizSettingsScreen
            session={session}
            config={config}
            hideLiveScoreboard={hideLiveScoreboard || assessmentOnly}
            liveScoreboardLink={liveScoreboardLink}
            assessmentOnly={assessmentOnly}
            hasNames={Object.keys(data.pinToName).length > 0}
            onUpdateSession={handleUpdateSession}
            onUpdateConfig={onUpdateConfig}
            assignmentSettings={assignmentSettings}
          />
        )}
      </div>

      {presenting && (
        <PresentSession
          session={session}
          currentQ={currentQ}
          responses={responses}
          answered={data.answeredCurrent}
          counts={data.counts}
          total={data.totalStudents}
          standings={standings}
          isGamified={isGame || data.isGamified}
          classAverage={gameStats ? gameStats.firstTryPct : classAverage}
          gameBoard={gameBoard ?? undefined}
          {...(isGame
            ? {
                showNames: gameNames,
                onToggleNames: () => setGameNames((v) => !v),
              }
            : {})}
          hasMedia={presentHasMedia}
          onSavePauseMessage={(message) =>
            handleUpdateSession({ pauseMessage: message })
          }
          onBlocked={() => {
            setPresenting(false);
            addToast(
              'Allow pop-ups for this site to present to the class.',
              'error'
            );
          }}
          onExit={() => setPresenting(false)}
        />
      )}

      {onHome && (
        <div
          className="flex flex-wrap items-center border-t border-brand-gray-lightest shrink-0"
          style={{
            gap: 'min(8px, 2cqmin)',
            padding: 'min(10px, 2.5cqmin) min(12px, 3cqmin)',
          }}
        >
          {(onPause ?? onResume) &&
            !perPeriod &&
            !isGame &&
            !classPicker &&
            !assignedOn &&
            session.status !== 'ended' && (
              <Button
                onClick={handleTogglePause}
                disabled={toggling}
                {...tourAttr('quiz.pause-resume', widgetId, tourType)}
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
                {toggling ? (
                  <Spinner
                    size="ml"
                    style={{
                      width: 'min(14px, 4.5cqmin)',
                      height: 'min(14px, 4.5cqmin)',
                    }}
                  />
                ) : session.status === 'paused' ? (
                  <Play
                    style={{
                      width: 'min(14px, 4.5cqmin)',
                      height: 'min(14px, 4.5cqmin)',
                    }}
                  />
                ) : (
                  <Pause
                    style={{
                      width: 'min(14px, 4.5cqmin)',
                      height: 'min(14px, 4.5cqmin)',
                    }}
                  />
                )}
                {session.status === 'paused' ? 'Resume' : 'Pause'}
              </Button>
            )}
          {isGame && session.status !== 'ended' && (
            <GameControls
              phase={gameClock.phase}
              busy={gameControls.busy}
              showNames={gameNames}
              onStart={() => void gameControls.start()}
              onTogglePause={() => void gameControls.togglePause()}
              onAddMinute={() => void gameControls.addMinute()}
              onToggleNames={() => setGameNames((v) => !v)}
              tour={{
                start: tourAttr('review-game.start', widgetId, tourType),
                pause: tourAttr('review-game.pause', widgetId, tourType),
                addMinute: tourAttr(
                  'review-game.add-minute',
                  widgetId,
                  tourType
                ),
                names: tourAttr('review-game.names', widgetId, tourType),
              }}
            />
          )}
          {!assignedOn && (
            <button
              onClick={handleEnd}
              disabled={ending || outward.locked}
              title={outward.lockedTitle}
              {...tourAttr('quiz.end-quiz', widgetId, tourType)}
              className="inline-flex items-center whitespace-nowrap bg-white border border-brand-gray-lighter hover:border-brand-red-light text-brand-red-primary font-sans font-semibold rounded-md transition-colors disabled:opacity-60"
              style={{
                gap: 'min(6px, 1.5cqmin)',
                padding: 'min(8px, 2cqmin) min(14px, 3cqmin)',
                fontSize:
                  'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {ending ? (
                <Spinner
                  size="ml"
                  style={{
                    width: 'min(14px, 4.5cqmin)',
                    height: 'min(14px, 4.5cqmin)',
                  }}
                />
              ) : (
                <Square
                  style={{
                    width: 'min(14px, 4.5cqmin)',
                    height: 'min(14px, 4.5cqmin)',
                  }}
                />
              )}
              {isGame ? 'End game' : CLOSE_ALL_LABEL}
            </button>
          )}
          <div
            className="flex flex-wrap items-center ml-auto"
            style={{ gap: 'min(8px, 2cqmin)' }}
          >
            {showJoinCode && (
              <FooterNavButton
                icon={Hash}
                label="Join code"
                tour={tourAttr(
                  'quiz-monitor.menu-show-join-code',
                  widgetId,
                  tourType
                )}
                onClick={() => setScreen({ name: 'code' })}
              />
            )}
            {onGrade && (
              <FooterNavButton
                icon={PenLine}
                label="Grade"
                tour={tourAttr('quiz-monitor.grade', widgetId, tourType)}
                onClick={onGrade}
              />
            )}
            <FooterNavButton
              icon={BarChart3}
              label="Question results"
              tour={tourAttr(
                'quiz-monitor.menu-question-results',
                widgetId,
                tourType
              )}
              onClick={() => setScreen({ name: 'questions' })}
            />
            <FooterNavButton
              icon={Settings}
              label="Quiz settings"
              tour={tourAttr('quiz-monitor.menu-settings', widgetId, tourType)}
              onClick={() => setScreen({ name: 'settings' })}
            />
          </div>
          {menuItems.length > 0 && (
            <div ref={menuRef} className="relative">
              <button
                onClick={() => setMenuOpen((v) => !v)}
                aria-label="More actions"
                aria-expanded={menuOpen}
                {...tourAttr('quiz.more-actions', widgetId, tourType)}
                className="rounded-md border border-brand-gray-lighter text-brand-gray-dark hover:border-brand-blue-light transition-colors"
                style={{ padding: 'min(8px, 2cqmin)' }}
              >
                <MoreHorizontal
                  style={{
                    width: 'min(16px, 5cqmin)',
                    height: 'min(16px, 5cqmin)',
                  }}
                />
              </button>
              {menuOpen && (
                <div
                  className="absolute right-0 bottom-full bg-white border border-brand-gray-lighter rounded-lg shadow-lg overflow-hidden"
                  style={{
                    zIndex: Z_INDEX.dropdown,
                    marginBottom: 'min(6px, 1.5cqmin)',
                    minWidth: 'min(200px, 70cqw)',
                  }}
                >
                  {menuItems.map((item) => (
                    <React.Fragment key={item.label}>
                      <button
                        onClick={() => {
                          setMenuOpen(false);
                          item.onClick();
                        }}
                        {...(item.label === 'Reveal answer to class' ||
                        item.label === 'Hide revealed answer'
                          ? tourAttr('quiz.reveal-answer', widgetId, tourType)
                          : item.tour)}
                        className="flex items-center w-full text-left font-sans text-brand-gray-dark hover:bg-brand-blue-lighter transition-colors"
                        style={{
                          gap: 'min(8px, 2cqmin)',
                          fontSize:
                            'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
                          padding: 'min(8px, 2cqmin) min(12px, 3cqmin)',
                        }}
                      >
                        <item.icon
                          className="text-brand-blue-primary"
                          aria-hidden
                          style={{
                            width: 'min(14px, 4.5cqmin)',
                            height: 'min(14px, 4.5cqmin)',
                          }}
                        />
                        {item.label}
                      </button>
                    </React.Fragment>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {isReviewing && session.showPodiumBetweenQuestions && !assessmentOnly && (
        <div
          className="absolute inset-0 bg-brand-blue-dark/95 text-white flex flex-col items-center overflow-y-auto"
          style={{
            zIndex: Z_INDEX.widgetInternalOverlay,
            gap: 'min(12px, 3cqmin)',
            padding: 'min(16px, 4cqmin)',
          }}
        >
          <Trophy
            className="text-amber-400 shrink-0 mt-auto"
            aria-hidden
            style={{
              width: 'min(32px, 12cqmin)',
              height: 'min(32px, 12cqmin)',
            }}
          />
          <p
            className="font-sans font-bold"
            style={{
              fontSize: 'calc(min(18px, 7cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            Top of the board
          </p>
          {data.students
            .filter((s) => s.response.answers.length > 0)
            .map((s) => ({
              key: s.key,
              name: s.name,
              score: getDisplayScore(
                s.response,
                quizData.questions,
                session,
                fibGrading
              ),
            }))
            .sort((a, b) => b.score - a.score)
            .slice(0, boardRankRows(session.boardRankLimit))
            .map((s, i) => (
              <p
                key={s.key}
                className="font-sans tabular-nums"
                style={{
                  fontSize:
                    'calc(min(15px, 5.5cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                {rankOrdinal(i + 1)} · {s.name} — {s.score}
                {data.isGamified ? ' pts' : '%'}
              </p>
            ))}
          <span aria-hidden className="mb-auto" />
        </div>
      )}
    </div>
  );
};

const footerButton =
  'inline-flex items-center whitespace-nowrap font-sans font-semibold rounded-md transition-colors disabled:opacity-60';
const footerButtonStyle = {
  gap: 'min(6px, 1.5cqmin)',
  padding: 'min(8px, 2cqmin) min(14px, 3cqmin)',
  fontSize: 'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
};
const footerIcon = {
  width: 'min(14px, 4.5cqmin)',
  height: 'min(14px, 4.5cqmin)',
};

const FooterNavButton: React.FC<{
  icon: React.ElementType;
  label: string;
  tour: ReturnType<typeof tourAttr>;
  onClick: () => void;
}> = ({ icon, label, tour, onClick }) => (
  <MonitorFooterButton
    icon={icon}
    label={label}
    anchor={tour}
    onClick={onClick}
  />
);

/** Review game footer (plan D26): Start or Pause, +1 min and the names toggle. */
const GameControls: React.FC<{
  phase: 'waiting' | 'running' | 'paused' | 'over';
  busy: boolean;
  showNames: boolean;
  onStart: () => void;
  onTogglePause: () => void;
  onAddMinute: () => void;
  onToggleNames: () => void;
  tour: Record<
    'start' | 'pause' | 'addMinute' | 'names',
    Record<string, string>
  >;
}> = ({
  phase,
  busy,
  showNames,
  onStart,
  onTogglePause,
  onAddMinute,
  onToggleNames,
  tour,
}) => (
  <>
    {phase === 'waiting' ? (
      <Button
        type="button"
        onClick={onStart}
        disabled={busy}
        {...tour.start}
        textCase="sentence"
        size="sm"
        className="whitespace-nowrap"
        style={footerButtonStyle}
      >
        {busy ? (
          <Spinner size="ml" style={footerIcon} />
        ) : (
          <Play style={footerIcon} aria-hidden />
        )}
        Start game
      </Button>
    ) : (
      <>
        {phase !== 'over' && (
          <Button
            type="button"
            onClick={onTogglePause}
            disabled={busy}
            {...tour.pause}
            textCase="sentence"
            size="sm"
            className="whitespace-nowrap"
            style={footerButtonStyle}
          >
            {phase === 'paused' ? (
              <Play style={footerIcon} aria-hidden />
            ) : (
              <Pause style={footerIcon} aria-hidden />
            )}
            {phase === 'paused' ? 'Resume' : 'Pause'}
          </Button>
        )}
        <button
          type="button"
          onClick={onAddMinute}
          disabled={busy}
          {...tour.addMinute}
          className={`${footerButton} bg-white border border-brand-gray-lighter text-brand-gray-dark hover:border-brand-blue-light`}
          style={footerButtonStyle}
        >
          <Plus style={footerIcon} aria-hidden />1 min
        </button>
      </>
    )}
    <button
      type="button"
      onClick={onToggleNames}
      aria-pressed={showNames}
      {...tour.names}
      className={`${footerButton} border ${
        showNames
          ? 'bg-brand-blue-primary border-brand-blue-primary text-white'
          : 'bg-white border-brand-gray-lighter text-brand-gray-dark hover:border-brand-blue-light'
      }`}
      style={footerButtonStyle}
    >
      <Users style={footerIcon} aria-hidden />
      {showNames ? 'Names on' : 'Names off'}
    </button>
  </>
);
