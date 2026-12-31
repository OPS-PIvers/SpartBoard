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
import { lastFirst } from '@/functions/src/shared/studentName';
import type { BucketKey } from '@/components/widgets/QuizWidget/components/monitor/bucketLabels';

export interface MonitorStudent {
  response: QuizResponse;
  key: string;
  name: string;
  sortName?: string;
  bandScore: number | null;
  displayScore: number | null;
  awaitingGrade: boolean;
  points?: { earned: number; possible: number } | null;
  band: ProficiencyBand | null;
  tabWarnings: number;
  hand: number | null;
  idle: number | null;
  duplicate: boolean;
  onQuestion: number;
}

export interface MonitorData {
  students: MonitorStudent[];
  byBucket: Record<BucketKey, MonitorStudent[]>;
  counts: Record<BucketKey, number>;
  notJoined: NotJoinedStudent[];
  allNotJoined: NotJoinedStudent[];
  allNames: { key: string; name: string; response: QuizResponse }[];
  handCount: number;
  idleCount: number;
  currentQ: QuizQuestion | undefined;
  answeredCurrent: number;
  totalStudents: number;
  isGamified: boolean;
  pinToName: Record<string, string>;
  byStudentUid: ReturnType<typeof useAssignmentPseudonymsMulti>['byStudentUid'];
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
  fibGrading?: FibGradingContext | null,
  openOnAllClasses = false,
  rosterTargets: MonitorRosterTargets | null = null,
  showRoster = false,
  paperSeats: ReadonlySet<string> = NO_PAPER_SEATS,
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
  const [prevPeriodCount, setPrevPeriodCount] = useState(periodNames.length);
  if (prevPeriodCount !== periodNames.length) {
    setPrevPeriodCount(periodNames.length);
    if (prevPeriodCount === 1 && periodNames.length > 1) setSelectedPeriods([]);
  }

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
          today: session.status === 'ended' ? '' : getLocalIsoDate(),
          responseName: (r) =>
            resolveResponseDisplayName(r, pinToName, byStudentUid),
          paperSeats,
          orgId,
        })
      : [];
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
    orgId,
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
