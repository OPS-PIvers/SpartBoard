import { useEffect, useMemo, useState } from 'react';
import {
  QuizSession,
  QuizResponse,
  QuizData,
  QuizConfig,
  QuizQuestion,
  ClassRoster,
} from '@/types';
import { useAuth } from '@/context/useAuth';
import type { FibGradingContext } from '@/utils/quizFibAnswers';
import { useAssignmentPseudonymsMulti } from '@/hooks/useAssignmentPseudonyms';
import { useLtiSessionNames } from '@/hooks/useLtiSessionNames';
import { ltiSectionsKey } from '@/utils/ltiSectionsKey';
import {
  buildPinToNameMap,
  canScoreResponse,
  getDisplayScore,
  getResponseScoreBreakdown,
  isResponseAwaitingGrade,
  isGamificationActive,
} from '@/components/widgets/QuizWidget/utils/quizScoreboard';
import {
  resolveResponseDisplayName,
  findDuplicateResponseIds,
  responseDuplicateKey,
} from '@/components/widgets/QuizWidget/utils/resolveDisplayName';
import {
  NO_FLAGS,
  studentFlags,
  ProficiencyBand,
  proficiencyBand,
} from './monitorUtils';
import {
  buildNotJoined,
  type MonitorRosterTargets,
  type NotJoinedStudent,
} from './rosterNotJoined';
import { getLocalIsoDate } from '@/utils/localDate';
import { sessionQuestionAt } from '@/utils/quizSessionPhase';
import { lastFirst } from '@/utils/studentName';

export interface MonitorStudent {
  response: QuizResponse;
  key: string;
  name: string;
  /** "Last, First" from the class list, for the last-name sort. */
  sortName?: string;
  /** Percentage band score for tint/filter; null when not scoreable. */
  bandScore: number | null;
  /** Display score (pts when gamified, else percent); null when not scoreable. */
  displayScore: number | null;
  /** `displayScore` is provisional — a written answer is still ungraded. */
  awaitingGrade: boolean;
  /** Graded points earned and possible; null when not scoreable or gamified. */
  points?: { earned: number; possible: number } | null;
  band: ProficiencyBand | null;
  tabWarnings: number;
  /** Minutes since the hand was raised; null when not raised. In-progress only. */
  hand: number | null;
  /** Minutes without an answer write past the threshold; null when active. */
  idle: number | null;
  duplicate: boolean;
  /** 1-based question the student is on (answers.length + 1, capped). */
  onQuestion: number;
}

export interface MonitorData {
  students: MonitorStudent[];
  byBucket: Record<'notStarted' | 'inProgress' | 'done', MonitorStudent[]>;
  /** Joined students only; the Not started bucket adds `notJoined`. */
  counts: { notStarted: number; inProgress: number; done: number };
  /** Roster students in the selected classes who haven't opened the quiz. */
  notJoined: NotJoinedStudent[];
  /** Every class's roster students who haven't opened the quiz. */
  allNotJoined: NotJoinedStudent[];
  /** Every response's key and shown name, across all classes. */
  allNames: { key: string; name: string; response: QuizResponse }[];
  handCount: number;
  idleCount: number;
  currentQ: QuizQuestion | undefined;
  answeredCurrent: number;
  totalStudents: number;
  isGamified: boolean;
  pinToName: Record<string, string>;
  byStudentUid: ReturnType<typeof useAssignmentPseudonymsMulti>['byStudentUid'];
  /** M17 E2 F2: `studentUid` -> namespaced `StudentTargetRef` key, used to
   *  resolve per-student tab-warning threshold overrides in `RosterList`. */
  targetRefKeyByStudentUid: ReturnType<
    typeof useAssignmentPseudonymsMulti
  >['targetRefKeyByStudentUid'];
  periodNames: string[];
  selectedPeriods: string[];
  setSelectedPeriods: (periods: string[]) => void;
  now: number;
}

const NO_PAPER_SEATS: ReadonlySet<string> = new Set();

const responseDocKey = (r: QuizResponse): string =>
  r._responseKey ?? r.studentUid;

export function useMonitorData(
  session: QuizSession,
  responses: QuizResponse[],
  quizData: QuizData,
  config: QuizConfig,
  rosters: ClassRoster[],
  /** Translated FIB answer keys + served-locale overrides from the assignment. */
  fibGrading?: FibGradingContext | null,
  /** Start on every class instead of the first one. */
  openOnAllClasses = false,
  /** The assignment's targeting; null leaves per-student assignments without roster rows. */
  rosterTargets: MonitorRosterTargets | null = null,
  /** Lists roster students who haven't joined, once responses have loaded. */
  showRoster = false,
  /** Students with an unscanned printed group copy; listed as On paper even without the roster. */
  paperSeats: ReadonlySet<string> = NO_PAPER_SEATS,
  /** False until responses load; paper rows wait for it like roster rows. */
  responsesLoaded = true
): MonitorData {
  const { orgId } = useAuth();

  const pinToName = useMemo(
    () =>
      buildPinToNameMap(
        rosters,
        config.periodNames ?? (config.periodName ? [config.periodName] : [])
      ),
    [rosters, config.periodNames, config.periodName]
  );

  const sessionClassIds = useMemo(
    () =>
      session.classIds?.length
        ? session.classIds
        : session.classId
          ? [session.classId]
          : [],
    [session.classIds, session.classId]
  );
  const {
    byStudentUid: classLinkNames,
    targetRefKeyByStudentUid,
    loading: namesLoading,
    error: namesError,
  } = useAssignmentPseudonymsMulti(session.id, sessionClassIds, orgId);
  const ltiNames = useLtiSessionNames(
    session.id,
    session.ltiNrps === true,
    'quiz',
    ltiSectionsKey(session)
  );
  const byStudentUid = useMemo(() => {
    if (ltiNames.size === 0) return classLinkNames;
    const merged = new Map(classLinkNames);
    ltiNames.forEach((name, uid) => {
      if (!merged.has(uid)) merged.set(uid, name);
    });
    return merged;
  }, [classLinkNames, ltiNames]);

  const periodNames = useMemo(
    () => [...new Set(session.periodNames ?? [])],
    [session.periodNames]
  );
  const [selectedPeriods, setSelectedPeriods] = useState<string[]>(() =>
    periodNames.length > 0 && !openOnAllClasses ? [periodNames[0]] : []
  );
  // A class added in Quiz settings widens a one-class filter to all classes.
  const [prevPeriodCount, setPrevPeriodCount] = useState(periodNames.length);
  if (prevPeriodCount !== periodNames.length) {
    setPrevPeriodCount(periodNames.length);
    if (prevPeriodCount === 1 && periodNames.length > 1) setSelectedPeriods([]);
  }

  // 30s ticker drives the stuck heuristic and hand-raise ages.
  const [now, setNow] = useState(() => Date.now());
  const anyInProgress = responses.some((r) => r.status === 'in-progress');
  useEffect(() => {
    if (session.status !== 'active' || !anyInProgress) return;
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [session.status, anyInProgress]);

  const filteredResponses = useMemo(() => {
    if (periodNames.length <= 1 || selectedPeriods.length === 0)
      return responses;
    const classIdToPeriod = session.classPeriodByClassId ?? {};
    const selected = new Set(selectedPeriods);
    return responses.filter((r) => {
      const period =
        r.classPeriod ?? (r.classId ? classIdToPeriod[r.classId] : undefined);
      return period != null && selected.has(period);
    });
  }, [responses, periodNames, selectedPeriods, session.classPeriodByClassId]);

  const duplicateIds = useMemo(
    () => findDuplicateResponseIds(responses, pinToName, byStudentUid),
    [responses, pinToName, byStudentUid]
  );

  const scoringConfig = useMemo(
    () => ({
      speedBonusEnabled: session.speedBonusEnabled,
      streakBonusEnabled: session.streakBonusEnabled,
      paperWrittenQuestionIds: session.paperWrittenQuestionIds,
    }),
    [
      session.speedBonusEnabled,
      session.streakBonusEnabled,
      session.paperWrittenQuestionIds,
    ]
  );
  const isGamified = isGamificationActive(scoringConfig);

  const currentQ = sessionQuestionAt(
    session,
    quizData.questions,
    session.currentQuestionIndex
  );

  const students = useMemo<MonitorStudent[]>(
    () =>
      filteredResponses.map((r) => {
        const scoreable =
          r.status === 'completed' && canScoreResponse(r, quizData.questions);
        // Ungraded answers leave the score; nothing graded yet means no band.
        const breakdown = scoreable
          ? getResponseScoreBreakdown(
              r,
              quizData.questions,
              { paperWrittenQuestionIds: session.paperWrittenQuestionIds },
              fibGrading
            )
          : null;
        const bandScore = breakdown ? breakdown.percent : null;
        const flags =
          r.status === 'in-progress' ? studentFlags(r, now) : NO_FLAGS;
        return {
          response: r,
          key: responseDocKey(r),
          name: resolveResponseDisplayName(r, pinToName, byStudentUid),
          sortName: lastFirst(byStudentUid.get(r.studentUid)) || undefined,
          bandScore,
          displayScore:
            scoreable && bandScore !== null
              ? getDisplayScore(
                  r,
                  quizData.questions,
                  scoringConfig,
                  fibGrading
                )
              : null,
          points:
            breakdown &&
            bandScore !== null &&
            breakdown.possible > 0 &&
            !isGamified
              ? { earned: breakdown.earned, possible: breakdown.possible }
              : null,
          awaitingGrade:
            scoreable &&
            isResponseAwaitingGrade(
              r,
              quizData.questions,
              session.paperWrittenQuestionIds
            ),
          band: bandScore != null ? proficiencyBand(bandScore) : null,
          tabWarnings: r.tabSwitchWarnings ?? 0,
          hand: flags.handMinutes,
          idle: flags.idleMinutes,
          duplicate: duplicateIds.has(responseDuplicateKey(r)),
          onQuestion: Math.min(
            r.answers.length + 1,
            session.totalQuestions || r.answers.length + 1
          ),
        };
      }),
    [
      filteredResponses,
      quizData.questions,
      session.paperWrittenQuestionIds,
      pinToName,
      byStudentUid,
      scoringConfig,
      isGamified,
      duplicateIds,
      now,
      session.totalQuestions,
      fibGrading,
    ]
  );

  const buildRoster = showRoster || (responsesLoaded && paperSeats.size > 0);
  const allNotJoined = useMemo(() => {
    const rows = buildRoster
      ? buildNotJoined({
          session,
          rosters,
          responses,
          targets: rosterTargets,
          byStudentUid,
          targetRefKeyByStudentUid,
          lookupReady: !namesLoading && !namesError,
          // An ended quiz may be from another day, so today's absences don't apply.
          today: session.status === 'ended' ? '' : getLocalIsoDate(),
          responseName: (r) =>
            resolveResponseDisplayName(r, pinToName, byStudentUid),
          paperSeats,
        })
      : [];
    // Without the roster only printed-copy students are listed.
    return showRoster ? rows : rows.filter((s) => s.onPaper);
  }, [
    buildRoster,
    showRoster,
    paperSeats,
    session,
    rosters,
    responses,
    rosterTargets,
    byStudentUid,
    targetRefKeyByStudentUid,
    namesLoading,
    namesError,
    pinToName,
  ]);
  const allNames = useMemo(
    () =>
      responses.map((r) => ({
        key: responseDocKey(r),
        name: resolveResponseDisplayName(r, pinToName, byStudentUid),
        response: r,
      })),
    [responses, pinToName, byStudentUid]
  );
  const notJoined = useMemo(() => {
    if (periodNames.length <= 1 || selectedPeriods.length === 0)
      return allNotJoined;
    const selected = new Set(selectedPeriods);
    return allNotJoined.filter((s) => selected.has(s.period));
  }, [allNotJoined, periodNames, selectedPeriods]);

  const { byBucket, counts, handCount, idleCount, answeredCurrent } =
    useMemo(() => {
      const buckets: MonitorData['byBucket'] = {
        notStarted: [],
        inProgress: [],
        done: [],
      };
      let hands = 0;
      let idle = 0;
      let answered = 0;
      for (const s of students) {
        if (
          currentQ &&
          s.response.answers.some((a) => a.questionId === currentQ.id)
        )
          answered++;
        if (s.hand != null) hands++;
        if (s.idle != null) idle++;
        if (s.response.status === 'completed') buckets.done.push(s);
        else if (s.response.status === 'in-progress')
          buckets.inProgress.push(s);
        else buckets.notStarted.push(s);
      }
      return {
        byBucket: buckets,
        counts: {
          notStarted: buckets.notStarted.length,
          inProgress: buckets.inProgress.length,
          done: buckets.done.length,
        },
        handCount: hands,
        idleCount: idle,
        answeredCurrent: answered,
      };
    }, [students, currentQ]);

  return {
    students,
    byBucket,
    counts,
    notJoined,
    allNotJoined,
    allNames,
    handCount,
    idleCount,
    currentQ,
    answeredCurrent,
    totalStudents: students.length,
    isGamified,
    pinToName,
    byStudentUid,
    targetRefKeyByStudentUid,
    periodNames,
    selectedPeriods,
    setSelectedPeriods,
    now,
  };
}
