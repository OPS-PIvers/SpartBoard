import { isPausedAlone, useStudentPause } from '@/hooks/useStudentPause';
import {
  RosterDoorNote,
  RosterPauseButton,
  StudentActionMenu,
} from '@/components/widgets/QuizWidget/components/monitor/RosterParts';
import {
  needsLetInToResume,
  resumePassUntil,
} from '@/utils/perClassConversion';
import {
  doorClosedFor,
  doorNote,
  studentRowAction,
} from '@/utils/studentRowAction';
import { getServerNow } from '@/utils/serverTime';
import React, { useEffect, useMemo, useState, type ReactNode } from 'react';
import { staffResultsLabel } from '@/utils/staffAudience';
import { BarChart2, X, Eye } from 'lucide-react';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  GuidedLearningSet,
  type GuidedLearningResponse,
  type GuidedLearningPublicStep,
  type GuidedLearningStep,
  type GuidedLearningScoreVisibility,
  type PeriodAccessSessionFields,
  type SubLaunchedSessionFields,
} from '@/types';
import {
  sessionClassPredicate,
  targetingKey,
  targetsFromKey,
} from '@/utils/sessionClassFilter';
import {
  useGuidedLearningSessionTeacher,
  isAnswerCorrect,
} from '@/hooks/useGuidedLearningSession';
import {
  useAssignmentPseudonymsMulti,
  formatStudentName,
} from '@/hooks/useAssignmentPseudonyms';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useSessionViewCount } from '@/hooks/useSessionViewCount';
import { useServerNow } from '@/hooks/useServerNow';
import { logError } from '@/utils/logError';
import { useResultsSheetExport } from '@/hooks/useResultsSheetExport';
import { exportGuidedLearningResults } from '@/utils/guidedLearningResultsExport';
import { GuidedLearningEngagement } from './results/GuidedLearningEngagement';
import { useGuidedLearningStudentProgress } from '@/hooks/useGuidedLearningStudentProgress';
import { LaunchedBySubTag } from '@/components/common/sessionViews/LaunchedBySubTag';
import { EXTEND_MS, usePeriodAccess } from '@/hooks/usePeriodAccess';
import { effectivePeriodState, hasPeriodAccess } from '@/utils/periodAccess';
import {
  ClassPicker,
  PeriodBar,
} from '@/components/widgets/QuizWidget/components/monitor/PeriodBar';
import type { BucketKey } from '@/components/widgets/QuizWidget/components/monitor/StatusBuckets';
import {
  GuidedLearningMonitor,
  type GlMonitorRow,
  type GlMonitorStatus,
  type GlQuestionStat,
} from './results/GuidedLearningMonitor';
import {
  GL_CONTENT_COLLECTION,
  GL_CONTENT_DOC,
} from '@/utils/guidedLearningSessionContent';
import { scoringStepsForSession } from '../utils/resultsScoring';
import { useFinalScoreOverlay } from '@/hooks/gradebook/useFinalScoreOverlay';
import {
  finalPillPct,
  finalScoreFor,
  finalScoreLabel,
} from '@/utils/gradebook/finalScoreOverlay';
import { guidedLearningLiveRaw } from '@/utils/gradebook/liveRawScores';
import { FinalScoreNote } from '@/components/gradebook/FinalScoreNote';
import { StudentStepProgress } from '@/components/widgets/QuizWidget/components/results/StudentAnswerLine';
import { RosterScorePill } from '@/components/widgets/QuizWidget/components/monitor/RosterParts';
import type { DistributionBarRow } from '@/components/common/AnswerDistributionBars';
import {
  ResultsOverrideBadge,
  StudentResultsControl,
} from '@/components/widgets/QuizWidget/components/results/StudentResultsControl';
import type { StudentResultsActions } from '@/components/widgets/QuizWidget/components/results/studentResultsSelection';
import {
  clearResultsOverride,
  GL_SESSIONS_COLLECTION,
  hideResultsForStudents,
  publishGuidedLearningResultsForStudents,
  unlockResultsForStudent,
} from '@/utils/studentResultsPublish';
import { ViewAsStudentButton } from '@/components/viewAs/ViewAsStudentButton';
import { iconBtn } from '@/components/common/lightChrome';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { Spinner } from '@/components/common/Spinner';

type PeriodSession = PeriodAccessSessionFields & {
  id: string;
  teacherUid: string;
};

/** The per-period fields the chips read, or null on a session without them. */
function toPeriodSession(
  sessionId: string,
  data: (PeriodAccessSessionFields & { teacherUid?: string }) | undefined
): PeriodSession | null {
  const teacherUid = data?.teacherUid ?? '';
  if (!hasPeriodAccess(data)) return null;
  return {
    id: sessionId,
    teacherUid,
    accessMode: data.accessMode,
    periodAccess: data.periodAccess,
    studentAccess: data.studentAccess,
  };
}
interface Props {
  set: GuidedLearningSet;
  sessionId: string;
  onClose: () => void;
  /** Share-link session: no responses; shows views and Engagement, else `viewOnlyFallback`. */
  viewOnly?: boolean;
  viewOnlyFallback?: ReactNode;
  /** The assignment is archived; the monitor shows it as Ended. */
  ended?: boolean;
}

type GlFirstAnswer = { stepId: string; answer: string | string[] };

/** Per-question correct counts and answer bars over the given students' first answers. */
function buildQuestionStats(
  qSteps: GuidedLearningStep[],
  stats: readonly { firstAnswers: GlFirstAnswer[] }[]
): GlQuestionStat[] {
  const answersByStep = new Map<string, GlFirstAnswer[]>();
  for (const { firstAnswers } of stats)
    for (const a of firstAnswers) {
      const bucket = answersByStep.get(a.stepId);
      if (bucket) bucket.push(a);
      else answersByStep.set(a.stepId, [a]);
    }
  return qSteps.map((step) => {
    const stepAnswers = answersByStep.get(step.id) ?? [];
    const correct = stepAnswers.filter((a) =>
      isAnswerCorrect(step, a.answer)
    ).length;
    const pct =
      stepAnswers.length > 0
        ? Math.round((correct / stepAnswers.length) * 100)
        : null;
    const choices = step.question?.choices ?? [];
    const rows: DistributionBarRow[] =
      step.question?.type === 'multiple-choice' && choices.length > 0
        ? choices.map((choice) => ({
            label: choice,
            count: stepAnswers.filter((a) => a.answer === choice).length,
            isCorrect: choice === step.question?.correctAnswer,
          }))
        : stepAnswers.length > 0
          ? [
              { label: 'Correct', count: correct, isCorrect: true },
              {
                label: 'Incorrect',
                count: stepAnswers.length - correct,
                isCorrect: false,
              },
            ]
          : [];
    return { step, correct, total: stepAnswers.length, pct, rows };
  });
}

const NO_RESPONSES: GuidedLearningResponse[] = [];

interface GlRow extends GlMonitorRow {
  response: GuidedLearningResponse | null;
  qCorrect: number;
}

const GuidedLearningResultsBody: React.FC<Props> = ({
  set,
  sessionId,
  onClose,
  viewOnly = false,
  viewOnlyFallback = null,
  ended = false,
}) => {
  const {
    responses: rawResponses,
    responsesLoading,
    subscribeToResponses,
  } = useGuidedLearningSessionTeacher(undefined);
  const [classTargets, setClassTargets] = useState('');
  const [sessionLoaded, setSessionLoaded] = useState(false);
  // A class removed from the assignment drops out of Results; its docs stay.
  const responses = useMemo(() => {
    if (!viewOnly && !sessionLoaded) return NO_RESPONSES;
    const keep = sessionClassPredicate(targetsFromKey(classTargets));
    const kept = rawResponses.filter(keep);
    return kept.length === rawResponses.length ? rawResponses : kept;
  }, [rawResponses, classTargets, viewOnly, sessionLoaded]);

  useEffect(() => {
    if (viewOnly) return;
    const unsub = subscribeToResponses(sessionId);
    return unsub;
  }, [sessionId, subscribeToResponses, viewOnly]);

  // Fetch the session doc once to learn the targeted ClassLink class ids.
  // Prefer `classIds` (multi-class sessions) so an assignment targeted at
  // multiple periods resolves names for students from every targeted class,
  // not just `classIds[0]`. Falls back to the legacy single `classId` for
  // older sessions written before multi-class support.
  const { addToast, rosters } = useDashboard();
  const [sessionClassIds, setSessionClassIds] = useState<string[]>([]);
  const [periodSession, setPeriodSession] = useState<PeriodSession | null>(
    null
  );
  const [sessionOwner, setSessionOwner] = useState<{
    teacherUid: string | null;
    dueAt: number | null;
    closeAt: number | null;
  } | null>(null);
  const [playerV2, setPlayerV2] = useState(false);
  const [launchedBy, setLaunchedBy] =
    useState<SubLaunchedSessionFields['launchedBy']>(undefined);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [classVisibility, setClassVisibility] =
    useState<GuidedLearningScoreVisibility>('none');
  const [sessionSteps, setSessionSteps] = useState<
    GuidedLearningPublicStep[] | null
  >(null);
  const [individualTargeting, setIndividualTargeting] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const snap = await getDoc(
          doc(db, 'guided_learning_sessions', sessionId)
        );
        if (cancelled) return;
        const data = snap.data() as
          | (PeriodAccessSessionFields & {
              classId?: string;
              classIds?: string[];
              playerV2?: boolean;
              createdAt?: number;
              publicSteps?: GuidedLearningPublicStep[];
              stepsInContent?: boolean;
              teacherUid?: string;
              launchedBy?: SubLaunchedSessionFields['launchedBy'];
              scoreVisibility?: GuidedLearningScoreVisibility;
              dueAt?: number | null;
              closeAt?: number | null;
              individualTargeting?: boolean;
            })
          | undefined;
        let frozen = Array.isArray(data?.publicSteps) ? data.publicSteps : null;
        if (data?.stepsInContent) {
          const content = await getDoc(
            doc(
              db,
              'guided_learning_sessions',
              sessionId,
              GL_CONTENT_COLLECTION,
              GL_CONTENT_DOC
            )
          ).catch(() => null);
          if (cancelled) return;
          const steps = (
            content?.data() as { publicSteps?: unknown } | undefined
          )?.publicSteps;
          frozen = Array.isArray(steps)
            ? (steps as GuidedLearningPublicStep[])
            : null;
        }
        setSessionSteps(frozen);
        setClassTargets(targetingKey(data));
        setSessionOwner({
          teacherUid: data?.teacherUid ?? null,
          dueAt: data?.dueAt ?? null,
          closeAt: data?.closeAt ?? null,
        });
        setPeriodSession(toPeriodSession(sessionId, data));
        setPlayerV2(data?.playerV2 === true);
        setIndividualTargeting(data?.individualTargeting === true);
        setLaunchedBy(data?.launchedBy);
        setClassVisibility(data?.scoreVisibility ?? 'none');
        setStartedAt(
          typeof data?.createdAt === 'number' ? data.createdAt : null
        );
        setSessionLoaded(true);
        if (data?.classIds && data.classIds.length > 0) {
          setSessionClassIds(data.classIds);
        } else if (data?.classId) {
          setSessionClassIds([data.classId]);
        } else {
          setSessionClassIds([]);
        }
      } catch (err) {
        if (cancelled) return;
        // Log for ops AND surface to the teacher. Without the toast, a
        // permissions regression on guided_learning_sessions/{id} silently
        // degrades name resolution to anonymous — observationally
        // identical to a legacy code+PIN session — and the teacher has no
        // way to know what changed.
        logError('GuidedLearningResults.fetchSessionClassIds', err, {
          sessionId,
        });
        setSessionLoaded(true);
        if (viewOnly) return;
        addToast(
          "Couldn't load student names for this session — they'll show as anonymous. Refresh to retry.",
          'error'
        );
        setSessionClassIds([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId, addToast, viewOnly]);
  // Per-period sessions keep the chips live; others read the session once above.
  const perPeriod = !viewOnly && periodSession !== null;
  useEffect(() => {
    if (!perPeriod) return;
    return onSnapshot(
      doc(db, 'guided_learning_sessions', sessionId),
      (snap) => {
        const next = toPeriodSession(sessionId, snap.data());
        if (next) setPeriodSession(next);
      },
      (err) => logError('GuidedLearningResults.periodListener', err)
    );
  }, [perPeriod, sessionId]);
  const periodActions = usePeriodAccess(
    perPeriod ? periodSession : null,
    {
      sessionCollection: 'guided_learning_sessions',
      assignmentCollection: 'guided_learning_assignments',
      refreshIdle: false,
    },
    rosters
  );
  const runPeriod = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      logError('GuidedLearningResults.periodAccess', err);
      addToast('Could not update the period. Try again.', 'error');
    }
  };

  const { count: viewCount } = useSessionViewCount(
    'guided_learning_sessions',
    sessionId,
    viewOnly && playerV2
  );

  const { orgId, canAccessFeature, user } = useAuth();
  // One student's Pause (flag student-let-in), read live from the session.
  const pauseOn = !viewOnly && !ended && canAccessFeature('student-let-in');
  const [pauseSession, setPauseSession] = useState<{
    id: string;
    pausedStudents?: Record<string, number>;
  } | null>(null);
  useEffect(() => {
    if (!pauseOn) return;
    return onSnapshot(
      doc(db, 'guided_learning_sessions', sessionId),
      (snap) =>
        setPauseSession({
          id: sessionId,
          pausedStudents: snap.data()?.pausedStudents as
            Record<string, number> | undefined,
        }),
      (err) => logError('GuidedLearningResults.pauseListener', err)
    );
  }, [pauseOn, sessionId]);
  const handlePause = useStudentPause({
    sessionCollection: 'guided_learning_sessions',
    session: pauseSession
      ? { ...pauseSession, ...(periodSession ?? {}), id: sessionId }
      : null,
    letIn: perPeriod ? periodActions.letIn : undefined,
    logTag: 'GuidedLearningResults',
  });
  // Reopen or Let in now for one unfinished student whose class is shut (flag student-let-in).
  const glRowAction = (
    uid: string,
    classId: string | null,
    completed: boolean,
    now: number
  ) => {
    if (!pauseOn || !perPeriod || !periodSession || completed)
      return { action: null, note: null };
    const s = { ...periodSession, closeAt: sessionOwner?.closeAt ?? null };
    const doorShut = needsLetInToResume(s, classId, uid, now);
    return {
      action: studentRowAction({
        submitted: false,
        focusLocked: false,
        doorShut,
        doorClosed: doorShut && doorClosedFor({ ...s }, uid, classId, now),
        canUnlock: false,
        canUnsubmit: false,
        canLetIn: true,
      }),
      note: doorShut ? doorNote({ ...s }, uid, classId, now) : null,
    };
  };
  const showStudentProgress = !viewOnly;
  const progressByUid = useGuidedLearningStudentProgress(
    sessionId,
    showStudentProgress
  );
  const { byStudentUid, formerStudentUids } = useAssignmentPseudonymsMulti(
    sessionId,
    sessionClassIds,
    orgId
  );

  const { questionSteps, responseStats } = useMemo(() => {
    const qSteps = scoringStepsForSession(sessionSteps, set.steps);
    const qStepMap = new Map(qSteps.map((step) => [step.id, step]));
    const rStats = responses.map((r) => {
      let qCorrect = 0;
      const seen = new Set<string>();
      const firstAnswers: GlFirstAnswer[] = [];
      // First answer per step counts, matching the CSV export and published scores.
      for (const a of r.answers) {
        const step = qStepMap.get(a.stepId);
        if (!step || seen.has(a.stepId)) continue;
        seen.add(a.stepId);
        if (isAnswerCorrect(step, a.answer)) qCorrect++;
        firstAnswers.push(a);
      }
      return { response: r, qCorrect, firstAnswers };
    });
    return { questionSteps: qSteps, responseStats: rStats };
  }, [sessionSteps, set.steps, responses]);

  const resultsActions = useMemo<StudentResultsActions | null>(() => {
    if (viewOnly || !canAccessFeature('gradebook')) return null;
    return {
      publish: (keys, visibility, expiresAt, protection) => {
        if (!sessionLoaded) {
          return Promise.reject(new Error('Session is still loading.'));
        }
        return publishGuidedLearningResultsForStudents(
          sessionId,
          questionSteps,
          keys,
          visibility,
          expiresAt,
          protection
        );
      },
      hide: (keys) =>
        hideResultsForStudents(GL_SESSIONS_COLLECTION, sessionId, keys),
      clear: (keys) =>
        clearResultsOverride(GL_SESSIONS_COLLECTION, sessionId, keys),
    };
  }, [viewOnly, canAccessFeature, sessionLoaded, sessionId, questionSteps]);

  const finalOverlay = useFinalScoreOverlay({
    kind: 'guided-learning',
    sessionId: viewOnly ? null : sessionId,
    teacherUid: sessionOwner?.teacherUid,
    dueAt: sessionOwner?.dueAt,
    closeAt: sessionOwner?.closeAt,
  });
  const [overlayNow] = useState(() => Date.now());
  const qCorrectByKey = new Map(
    responseStats.map((s) => [s.response.studentAnonymousId, s.qCorrect])
  );
  const finalFor = (r: GuidedLearningResponse, now: number) =>
    finalOverlay
      ? finalScoreFor(
          finalOverlay,
          r.studentAnonymousId,
          guidedLearningLiveRaw(
            r,
            qCorrectByKey.get(r.studentAnonymousId) ?? 0,
            questionSteps.length
          ),
          now
        )
      : null;

  const sheet = useResultsSheetExport(
    (token) =>
      exportGuidedLearningResults(token, set.title, responses, questionSteps, {
        byStudentUid,
        teacherName: user?.displayName ?? undefined,
        finalScore: finalOverlay
          ? (r) => {
              const final = finalFor(r, Date.now());
              return final
                ? finalScoreLabel(
                    final,
                    (id) =>
                      finalOverlay.flagDefs.find((f) => f.id === id)?.name ?? id
                  )
                : '';
            }
          : undefined,
      }),
    'GuidedLearningResults.export'
  );

  const periodAccess = perPeriod ? periodSession?.periodAccess : undefined;
  const classLabel = (classId: string): string =>
    periodAccess?.[classId]?.label ??
    (rosters ?? []).find(
      (r) => r.classlinkClassId === classId || r.testClassId === classId
    )?.name ??
    classId;
  const classKeys = !viewOnly
    ? [...(periodAccess ? Object.keys(periodAccess) : sessionClassIds)].sort(
        (a, b) =>
          classLabel(a).localeCompare(classLabel(b), undefined, {
            numeric: true,
          })
      )
    : [];
  // Opens on the first class, like the Quiz monitor; '' is All classes.
  const [pickedClass, setPickedClass] = useState<string | null>(null);
  // Per-period sessions always pick a class, so a lone class still gets its Start.
  const selectedClass =
    classKeys.length > (periodAccess ? 0 : 1)
      ? pickedClass === null
        ? classKeys[0]
        : classKeys.includes(pickedClass)
          ? pickedClass
          : ''
      : '';
  const { byStudentUid: pickedClassNames, loading: pickedClassLoading } =
    useAssignmentPseudonymsMulti(
      sessionId,
      !viewOnly && sessionClassIds.includes(selectedClass)
        ? [selectedClass]
        : [],
      orgId
    );
  const nameFor = (uid: string, r?: GuidedLearningResponse) =>
    staffResultsLabel(r) ??
    (formatStudentName(byStudentUid.get(uid)) ||
      (r?.pin ? `PIN: ${r.pin}` : 'Anonymous'));
  // A response's own class wins, so a student in two picked classes shows once.
  const inPickedClass = (uid: string, r?: GuidedLearningResponse) =>
    !selectedClass ||
    (r?.classId
      ? r.classId === selectedClass
      : pickedClassNames.has(uid) ||
        (r?.classPeriod != null &&
          r.classPeriod === classLabel(selectedClass)));
  const monitorRows: GlRow[] = [];
  if (!viewOnly) {
    const seen = new Set<string>();
    for (const { response: r, qCorrect } of responseStats) {
      seen.add(r.studentAnonymousId);
      if (!inPickedClass(r.studentAnonymousId, r)) continue;
      const bucket: BucketKey = r.completedAt !== null ? 'done' : 'inProgress';
      monitorRows.push({
        key: r.studentAnonymousId,
        name: nameFor(r.studentAnonymousId, r),
        bucket,
        response: r,
        qCorrect,
      });
    }
    // Opened the set but answered nothing yet.
    for (const uid of progressByUid?.keys() ?? []) {
      if (seen.has(uid)) continue;
      seen.add(uid);
      if (!inPickedClass(uid)) continue;
      monitorRows.push({
        key: uid,
        name: nameFor(uid),
        bucket: 'inProgress',
        response: null,
        qCorrect: 0,
      });
    }
    // The class roster; per-student assignments only target some of it.
    if (!individualTargeting) {
      for (const uid of byStudentUid.keys()) {
        if (seen.has(uid) || formerStudentUids?.has(uid) || !inPickedClass(uid))
          continue;
        monitorRows.push({
          key: uid,
          name: nameFor(uid),
          bucket: 'notStarted',
          response: null,
          qCorrect: 0,
        });
      }
    }
  }
  const statusNow = useServerNow(viewOnly ? null : 30_000);
  const pastClose =
    sessionOwner?.closeAt != null && sessionOwner.closeAt <= statusNow;
  const periodStates = Object.values(periodAccess ?? {}).map((a) =>
    effectivePeriodState(a, statusNow)
  );
  // A 'closed' period is waiting for Start, not over.
  const monitorStatus: GlMonitorStatus =
    ended ||
    pastClose ||
    (periodStates.length > 0 && periodStates.every((st) => st === 'ended'))
      ? 'ended'
      : periodStates.length === 0 || periodStates.includes('open')
        ? 'live'
        : periodStates.includes('paused')
          ? 'paused'
          : 'waiting';

  if (viewOnly && sessionLoaded && !playerV2) return <>{viewOnlyFallback}</>;
  const loading = !sessionLoaded || (!viewOnly && responsesLoading);

  if (!viewOnly) {
    const progressLine = (uid: string) =>
      showStudentProgress && sessionLoaded && progressByUid ? (
        <StudentStepProgress
          progress={progressByUid.get(uid)}
          tracked={playerV2}
          stepCount={sessionSteps?.length ?? set.steps.length}
          className="text-brand-gray-primary"
          style={{
            fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
          }}
        />
      ) : null;
    const classControls =
      periodAccess && !ended ? (
        <PeriodBar
          periodAccess={periodAccess}
          selected={selectedClass}
          onSelect={setPickedClass}
          onStart={(key) => runPeriod(() => periodActions.startPeriod(key))}
          onPause={(key) => runPeriod(() => periodActions.pausePeriod(key))}
          onExtend={(key, by) =>
            runPeriod(() => periodActions.extendPeriod(key, by))
          }
          extendMs={EXTEND_MS}
          anchors={{
            select: tourAttr('gl-results.class-picker'),
            start: tourAttr('gl-results.period-start'),
            pause: tourAttr('gl-results.period-pause'),
            moreTime: tourAttr('gl-results.period-more-time'),
            extend: tourAttr('gl-results.period-extend'),
          }}
        />
      ) : classKeys.length > 1 ? (
        <ClassPicker
          names={classKeys}
          labelFor={classLabel}
          selected={selectedClass}
          onSelect={setPickedClass}
          status={monitorStatus === 'ended' ? 'ended' : 'active'}
          selectAnchor={tourAttr('gl-results.class-picker')}
        />
      ) : null;
    return (
      <GuidedLearningMonitor<GlRow>
        title={set.title}
        status={monitorStatus}
        onBack={onClose}
        loading={
          loading ||
          (sessionClassIds.includes(selectedClass) && pickedClassLoading)
        }
        rows={monitorRows}
        classControls={classControls}
        banner={
          launchedBy ? (
            <div
              className="flex shrink-0 items-center border-b border-brand-gray-lightest bg-white"
              style={{ padding: 'min(6px, 1.4cqmin) min(12px, 3cqmin)' }}
            >
              <LaunchedBySubTag launchedBy={launchedBy} at={startedAt} />
            </div>
          ) : null
        }
        questionStats={buildQuestionStats(
          questionSteps,
          selectedClass
            ? responseStats.filter((st) =>
                inPickedClass(st.response.studentAnonymousId, st.response)
              )
            : responseStats
        )}
        summary={{
          scores:
            questionSteps.length > 0
              ? monitorRows
                  .filter((row) => row.bucket === 'done')
                  .map((row) =>
                    Math.round((row.qCorrect / questionSteps.length) * 100)
                  )
              : [],
          total: monitorRows.length,
        }}
        engagement={
          playerV2 ? (
            <GuidedLearningEngagement set={set} sessionId={sessionId} />
          ) : null
        }
        sheet={sheet}
        exportDisabled={responses.length === 0}
        renderDetail={(row) => {
          const r = row.response;
          if (!r) return progressLine(row.key);
          return (
            <>
              {resultsActions &&
                (r.resultsOverride != null || r.resultsLockedOut === true) && (
                  <span
                    className="inline-flex items-center"
                    style={{ gap: 'min(6px, 1.5cqmin)' }}
                  >
                    <ResultsOverrideBadge override={r.resultsOverride} />
                    {r.resultsLockedOut && (
                      <span
                        className="font-bold text-amber-700"
                        style={{
                          fontSize:
                            'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
                        }}
                      >
                        Locked
                      </span>
                    )}
                  </span>
                )}
              {progressLine(row.key)}
            </>
          );
        }}
        renderActions={(row, rowIndex) => {
          const r = row.response;
          if (!r) return null;
          const final = finalFor(r, overlayNow);
          const finalPct = finalPillPct(final);
          return (
            <>
              {questionSteps.length > 0 && (
                <span
                  className="text-brand-gray-primary tabular-nums"
                  style={{
                    fontSize:
                      'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  {row.qCorrect}/{questionSteps.length} correct
                </span>
              )}
              {finalPct !== null && (
                <RosterScorePill score={Math.round(finalPct)} suffix="%" />
              )}
              {final && finalOverlay && (
                <FinalScoreNote
                  final={final}
                  flagDefs={finalOverlay.flagDefs}
                  className="text-brand-gray-primary"
                />
              )}
              {resultsActions && (
                <StudentResultsControl
                  responseKey={r.studentAnonymousId}
                  tourRow={rowIndex + 1}
                  override={r.resultsOverride}
                  completed={typeof r.completedAt === 'number'}
                  displayName={row.name}
                  classVisibility={classVisibility}
                  actions={resultsActions}
                  addToast={addToast}
                  onUnlock={
                    r.resultsLockedOut
                      ? () =>
                          unlockResultsForStudent(
                            GL_SESSIONS_COLLECTION,
                            sessionId,
                            r.studentAnonymousId
                          )
                      : undefined
                  }
                  triggerClassName="rounded-md text-brand-gray-primary hover:bg-brand-gray-lightest hover:text-brand-blue-dark"
                />
              )}
              {glRowAction(
                r.studentAnonymousId,
                r.classId ?? null,
                typeof r.completedAt === 'number',
                statusNow
              ).note && (
                <RosterDoorNote
                  text={
                    glRowAction(
                      r.studentAnonymousId,
                      r.classId ?? null,
                      typeof r.completedAt === 'number',
                      statusNow
                    ).note ?? ''
                  }
                />
              )}
              {pauseOn &&
                monitorStatus !== 'ended' &&
                typeof r.completedAt !== 'number' && (
                  <RosterPauseButton
                    name={row.name}
                    paused={isPausedAlone(pauseSession, r.studentAnonymousId)}
                    onToggle={() =>
                      void handlePause(
                        r.studentAnonymousId,
                        !isPausedAlone(pauseSession, r.studentAnonymousId),
                        r.classId ?? null
                      )
                    }
                    anchor={
                      isPausedAlone(pauseSession, r.studentAnonymousId)
                        ? tourFieldAttr(
                            'assignment-monitor.student-resume',
                            'guided-learning',
                            `row-${rowIndex + 1}`
                          )
                        : tourFieldAttr(
                            'assignment-monitor.student-pause',
                            'guided-learning',
                            `row-${rowIndex + 1}`
                          )
                    }
                  />
                )}
              <StudentActionMenu
                name={row.name}
                action={
                  glRowAction(
                    r.studentAnonymousId,
                    r.classId ?? null,
                    typeof r.completedAt === 'number',
                    statusNow
                  ).action
                }
                onAction={() =>
                  void runPeriod(() =>
                    periodActions.letIn(
                      r.studentAnonymousId,
                      resumePassUntil(getServerNow())
                    )
                  )
                }
                triggerAnchor={tourFieldAttr(
                  'assignment-monitor.row-actions',
                  'guided-learning',
                  `row-${rowIndex + 1}`
                )}
                itemAnchor={tourFieldAttr(
                  'assignment-monitor.student-action',
                  'guided-learning',
                  `row-${rowIndex + 1}`
                )}
              />
              <ViewAsStudentButton
                kind="guided-learning"
                sessionId={sessionId}
                studentKey={r.studentAnonymousId}
                tone="light"
              />
            </>
          );
        }}
      />
    );
  }

  return (
    <div className="h-full flex flex-col bg-slate-50 text-slate-900">
      {/* Header */}
      <div
        className="flex items-center border-b border-slate-200 bg-white shrink-0"
        style={{
          gap: 'min(8px, 2cqmin)',
          padding: 'min(8px, 1.5cqmin) min(12px, 2.5cqmin)',
        }}
      >
        <button
          onClick={onClose}
          className={iconBtn}
          {...tourAttr('gl-results.back')}
          aria-label="Back"
        >
          <X
            style={{ width: 'min(16px, 4cqmin)', height: 'min(16px, 4cqmin)' }}
          />
        </button>
        <BarChart2
          className="text-brand-blue-primary shrink-0"
          style={{ width: 'min(16px, 4cqmin)', height: 'min(16px, 4cqmin)' }}
        />
        <span
          className="text-slate-900 font-semibold flex-1 truncate"
          style={{
            fontSize: 'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          Results: {set.title}
        </span>
      </div>

      {launchedBy && (
        <div
          className="flex shrink-0 items-center border-b border-slate-200 bg-white"
          style={{ padding: 'min(6px, 1.4cqmin) min(12px, 2.5cqmin)' }}
        >
          <LaunchedBySubTag launchedBy={launchedBy} at={startedAt} />
        </div>
      )}

      {loading ? (
        <div className="flex-1 flex items-center justify-center">
          <Spinner
            size="ml"
            style={{ width: 'min(24px, 6cqmin)', height: 'min(24px, 6cqmin)' }}
            className="text-slate-500"
          />
        </div>
      ) : (
        <div
          className="flex-1 overflow-y-auto flex flex-col"
          style={{
            padding: 'min(12px, 2.5cqmin)',
            gap: 'min(16px, 3.5cqmin)',
          }}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl text-center"
            style={{ padding: 'min(12px, 2.5cqmin)' }}
          >
            <div
              className="font-bold text-slate-900"
              style={{
                fontSize:
                  'calc(min(24px, 12cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {viewCount ?? '—'}
            </div>
            <div
              className="text-slate-500 flex items-center justify-center"
              style={{
                fontSize:
                  'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
                marginTop: 'min(2px, 0.5cqmin)',
                gap: 'min(4px, 1cqmin)',
              }}
            >
              <Eye
                aria-hidden="true"
                style={{
                  width: 'min(12px, 3cqmin)',
                  height: 'min(12px, 3cqmin)',
                }}
              />{' '}
              Views
            </div>
          </div>
          <GuidedLearningEngagement set={set} sessionId={sessionId} />
        </div>
      )}
    </div>
  );
};

// Keyed by session so a new session never shows old targets.
export const GuidedLearningResults: React.FC<Props> = (props) => (
  <GuidedLearningResultsBody key={props.sessionId} {...props} />
);
