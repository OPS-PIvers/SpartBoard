import { plainPromptText } from '@/utils/promptMath';
import { tourAttr } from '@/config/tourAnchors';
import React, { useMemo, useState } from 'react';
import { Button } from '@/components/common/Button';
import { staffResultsLabel } from '@/utils/staffAudience';
import {
  ExternalLink,
  FileSpreadsheet,
  AlertTriangle,
  Clock,
  Users,
  CheckCircle2,
  XCircle,
  GraduationCap,
  Send,
  CircleDashed,
  MinusCircle,
  UserPlus,
  PenLine,
} from 'lucide-react';
import {
  PlcLinkage,
  QuizQuestion,
  StudentTargetRef,
  VideoActivityQuestion,
  VideoActivityResponse,
  VideoActivitySession,
} from '@/types';
import { useAuth } from '@/context/useAuth';
import { TabExitsPopover } from '@/components/common/TabExitsPopover';
import { formatTabAwayTotal } from '@/utils/tabExits';
import { useDialog } from '@/context/useDialog';
import { useDashboard } from '@/context/useDashboard';
import { QuizDriveService } from '@/utils/quizDriveService';
import {
  gradeVideoActivityAnswer,
  computeVideoActivityScorePct,
  computeVideoActivityScoreParts,
  hasNoMarkedVideoActivityScore,
  canScoreVideoActivityResponse,
  videoActivityMaxPoints,
  buildVideoActivityGradeEntries,
  countVideoActivityAnswersToMark,
  isVideoActivityResponseAwaitingGrade,
  liveScoredResponse,
  firstVaAnswers,
} from '@/utils/videoActivityGrading';
import { VaGrader } from './results/VaGrader';
import {
  computeQuestionAccuracy,
  countCorrectAnswers,
} from './questionAccuracyStats';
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
  awaitingSkippedNote,
  bucketLtiPushResults,
  formatLtiPushToast,
  ltiPushErrorMessage,
  type LtiPushGradesRequest,
  type LtiPushGradesData,
  LTI_PUSH_GRADES_CALL_OPTS,
} from '@/utils/ltiGradePush';
import { functions } from '@/config/firebase';
import { tourFieldAttr } from '@/config/tourAnchors';
import { httpsCallable } from 'firebase/functions';
import {
  useAssignmentPseudonymsMulti,
  formatStudentName,
} from '@/hooks/useAssignmentPseudonyms';
import { useLtiSessionNames } from '@/hooks/useLtiSessionNames';
import { ltiSectionsKey } from '@/utils/ltiSectionsKey';
import { logError } from '@/utils/logError';
import { lastFirst } from '@/utils/studentName';
import {
  SessionBadge,
  ScorePill,
  LaunchedBySubTag,
} from '@/components/common/sessionViews';
import { scoreColorClasses } from '@/utils/scoreColor';
import {
  isLiveVideoActivitySession,
  makeUpTargetStudents,
  notAskedVideoActivityQuestionIds,
  scoredVideoActivityQuestions,
} from '@/utils/videoActivityLive';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { useVideoActivityKeyQuestions } from '@/hooks/useVideoActivityKeyQuestions';
import { useFinalScoreOverlay } from '@/hooks/gradebook/useFinalScoreOverlay';
import {
  applyFinalScoresToEntries,
  finalPillPct,
  finalScoreFor,
} from '@/utils/gradebook/finalScoreOverlay';
import { videoActivityLiveRaw } from '@/utils/gradebook/liveRawScores';
import { FinalScoreNote } from '@/components/gradebook/FinalScoreNote';
import {
  ResultsOverrideBadge,
  StudentResultsControl,
} from '@/components/widgets/QuizWidget/components/results/StudentResultsControl';
import type { StudentResultsActions } from '@/components/widgets/QuizWidget/components/results/studentResultsSelection';
import {
  clearResultsOverride,
  hideResultsForStudents,
  publishVideoActivityResultsForStudents,
  unlockResultsForStudent,
  VA_SESSIONS_COLLECTION,
} from '@/utils/studentResultsPublish';
import { useViewAsOutward } from '@/hooks/useViewAsOutward';
import { useSchoologyToolColumnPush } from '@/hooks/useSchoologyToolColumnPush';
import { readLmsLink, schoologyLinkedTargets } from '@/utils/gradebook/lmsPush';
import { buildToolColumnGrades } from '@/utils/schoologyToolColumns';
import { ViewAsStudentButton } from '@/components/viewAs/ViewAsStudentButton';
import { isVaResponseCompleted } from '@/utils/videoActivityState';
import { ClassPicker } from '@/components/widgets/QuizWidget/components/monitor/PeriodBar';
import { vaResponsePeriod } from './monitor/vaMonitorData';
import { MonitorHeader } from '@/components/widgets/QuizWidget/components/monitor/MonitorHeader';
import { MonitorFooterButton } from '@/components/widgets/QuizWidget/components/monitor/MonitorFooterButton';
import { RosterRow } from '@/components/widgets/QuizWidget/components/monitor/RosterParts';
import {
  ResultsDrillRow,
  ResultsSummaryCard,
  ScoreDistributionBars,
} from '@/components/widgets/QuizWidget/components/results/ResultsHome';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const KEY_LOADING_TOAST =
  'Still loading the answer key — try again in a moment.';
const KEY_FAILED_TOAST =
  "Couldn't load this activity's answer key, so grades can't be pushed. Reload and try again.";

interface ResultsProps {
  session: VideoActivitySession;
  title?: string;
  responses: VideoActivityResponse[];
  initialClass?: string;
  onClassChange?: (name: string) => void;
  onBack: () => void;
  plc?: PlcLinkage;
  onAssignMakeUp?: (targetStudents: StudentTargetRef[]) => void;
  pageViews?: React.ReactNode;
  gradeStudentUid?: string;
}

const MARK_ICON_STYLE = {
  width: 'min(14px, 3.5cqmin)',
  height: 'min(14px, 3.5cqmin)',
};

export const Results: React.FC<ResultsProps> = ({
  session,
  title,
  responses: allResponses,
  initialClass = '',
  onClassChange,
  onBack,
  plc: _plc,
  onAssignMakeUp,
  pageViews,
  gradeStudentUid,
}) => {
  const outward = useViewAsOutward();
  const assignmentTitle = title ?? session.assignmentName;
  const {
    ensureGoogleScope,
    refreshGoogleToken,
    user,
    orgId,
    canAccessFeature,
    isExternalUser,
  } = useAuth();
  const tabAwayTimerOn = canAccessFeature('tab-away-timer');
  const { showConfirm } = useDialog();
  const { addToast, rosters } = useDashboard();
  const sessionClassIds = useMemo(() => {
    if (session.classIds && session.classIds.length > 0)
      return session.classIds;
    return session.classId ? [session.classId] : [];
  }, [session.classIds, session.classId]);
  const {
    byStudentUid: classLinkNames,
    targetRefKeyByStudentUid,
    loading: namesLoading,
  } = useAssignmentPseudonymsMulti(session.id, sessionClassIds, orgId);
  const ltiNames = useLtiSessionNames(
    session.id,
    session.ltiNrps === true,
    'va',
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
  const [exporting, setExporting] = useState(false);
  const [exportUrl, setExportUrl] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [pushingGrades, setPushingGrades] = useState(false);
  const [pushingSchoology, setPushingSchoology] = useState(false);
  const [activeTab, setActiveTab] = useState<
    'overview' | 'questions' | 'students'
  >('overview');
  const [grading, setGrading] = useState<{
    questionId?: string;
    studentUid?: string;
  } | null>(gradeStudentUid ? { studentUid: gradeStudentUid } : null);

  const {
    questions,
    loading: keyLoading,
    failed: keyFailed,
  } = useVideoActivityKeyQuestions(session);
  const graderReady =
    !grading?.studentUid ||
    (questions.length > 0 &&
      allResponses.some((r) => r.studentUid === grading.studentUid));
  const scoredQuestions = useMemo(
    () => scoredVideoActivityQuestions(session, questions),
    [session, questions]
  );
  const [pickedClass, setPickedClass] = useState(initialClass);
  const classNames = useMemo(
    () =>
      [
        ...new Set(
          allResponses.flatMap(
            (r) => vaResponsePeriod(r, session.classPeriodByClassId) ?? []
          )
        ),
      ].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    [allResponses, session.classPeriodByClassId]
  );
  const shownClass = classNames.includes(pickedClass) ? pickedClass : '';
  const responses = useMemo(
    () =>
      shownClass
        ? allResponses.filter(
            (r) =>
              vaResponsePeriod(r, session.classPeriodByClassId) === shownClass
          )
        : allResponses,
    [allResponses, shownClass, session.classPeriodByClassId]
  );
  const totalStudents = responses.length;
  const isLive = isLiveVideoActivitySession(session);
  const scoredResponses = useMemo(
    () => (isLive ? responses.map(liveScoredResponse) : responses),
    [isLive, responses]
  );
  const notAskedIds = useMemo(
    () => notAskedVideoActivityQuestionIds(session, questions),
    [session, questions]
  );
  const classVisibility = session.scoreVisibility ?? 'none';
  const resultsActions = useMemo<StudentResultsActions | null>(() => {
    if (!canAccessFeature('gradebook')) return null;
    return {
      publish: (keys, visibility, expiresAt, protection) => {
        if (keyLoading || keyFailed) {
          return Promise.reject(
            new Error(keyFailed ? KEY_FAILED_TOAST : KEY_LOADING_TOAST)
          );
        }
        return publishVideoActivityResultsForStudents(
          session.id,
          questions,
          keys,
          visibility,
          expiresAt,
          protection
        );
      },
      hide: (keys) =>
        hideResultsForStudents(VA_SESSIONS_COLLECTION, session.id, keys),
      clear: (keys) =>
        clearResultsOverride(VA_SESSIONS_COLLECTION, session.id, keys),
    };
  }, [canAccessFeature, keyLoading, keyFailed, session.id, questions]);
  const notAsked = useMemo(() => new Set(notAskedIds), [notAskedIds]);
  const finalOverlay = useFinalScoreOverlay({
    kind: 'video-activity',
    sessionId: session.id,
    teacherUid: session.teacherUid,
    dueAt: session.dueAt,
    closeAt: session.closeAt,
  });
  const [overlayNow] = useState(() => Date.now());
  const withFinalScores = (
    entries: { pseudonymUid: string; pointsEarned: number }[],
    maxPoints: number
  ) => {
    if (!finalOverlay) return entries;
    const byUid = new Map(allResponses.map((r) => [r.studentUid, r]));
    return applyFinalScoresToEntries(
      entries,
      maxPoints,
      finalOverlay,
      (uid) => {
        const r = byUid.get(uid);
        return r ? videoActivityLiveRaw(r, scoredQuestions, isLive) : null;
      },
      Date.now()
    );
  };
  const showMakeUp =
    isLive &&
    session.status === 'ended' &&
    !!onAssignMakeUp &&
    canAccessFeature('video-activity-live');
  const handleAssignMakeUp = () => {
    onAssignMakeUp?.(
      makeUpTargetStudents(
        rosters,
        session.rosterIds ?? [],
        allResponses,
        targetRefKeyByStudentUid
      )
    );
  };

  const answerMark = (
    r: VideoActivityResponse,
    questionId: string,
    answer: string
  ): 'correct' | 'incorrect' | 'to-mark' => {
    const q = questions.find((q) => q.id === questionId);
    if (!q) return 'incorrect';
    const g = gradeVideoActivityAnswer(q, answer, r.grading?.[q.id]);
    if (g.state === 'awaiting-grade') return 'to-mark';
    return g.isCorrect ? 'correct' : 'incorrect';
  };

  const getStudentScore = (r: VideoActivityResponse): number =>
    computeVideoActivityScorePct(
      scoredQuestions,
      (isLive ? liveScoredResponse(r) : r).answers,
      r.grading
    );

  const toMarkCount = useMemo(
    () =>
      countVideoActivityAnswersToMark(
        scoredQuestions,
        responses.filter((r) => isVaResponseCompleted(r))
      ),
    [scoredQuestions, responses]
  );
  const graderName = (r: VideoActivityResponse): string =>
    [
      staffResultsLabel(r),
      lastFirst(byStudentUid.get(r.studentUid)),
      r.name,
      r.pin,
    ].find((s) => typeof s === 'string' && s.length > 0) ?? 'Student';

  const { completed, avgScore, scores } = React.useMemo(() => {
    if (responses.length === 0) {
      return { completed: 0, avgScore: null, scores: [] as number[] };
    }

    let completedCount = 0;
    let scoreSum = 0;
    let scoredCount = 0;
    const scorePcts: number[] = [];

    for (const r of responses) {
      if (isVaResponseCompleted(r)) {
        completedCount++;
        const parts = computeVideoActivityScoreParts(
          scoredQuestions,
          (isLive ? liveScoredResponse(r) : r).answers,
          r.grading
        );
        if (
          canScoreVideoActivityResponse(scoredQuestions, r.answers) &&
          !(parts.max === 0 && parts.awaitingMax > 0)
        ) {
          const pct =
            parts.max > 0 ? Math.round((parts.earned / parts.max) * 100) : 0;
          scoreSum += pct;
          scorePcts.push(pct);
          scoredCount++;
        }
      }
    }

    return {
      completed: completedCount,
      avgScore: scoredCount > 0 ? Math.round(scoreSum / scoredCount) : null,
      scores: scorePcts,
    };
  }, [responses, scoredQuestions, isLive]);

  const getQuestionAccuracy = (question: VideoActivityQuestion): number =>
    computeQuestionAccuracy(question, scoredResponses);

  const formatTimestamp = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleExport = async () => {
    if (outward.active && !(await outward.confirm('Export to Sheets'))) return;
    const token = await ensureGoogleScope('drive.file', {
      interactive: true,
    });
    if (!token) {
      setExportError(
        'Google Drive access is required to export. Please sign out and sign in again.'
      );
      return;
    }

    setExporting(true);
    setExportError(null);

    try {
      const drive = new QuizDriveService(token, refreshGoogleToken);

      const quizResponses = allResponses.map((raw) => {
        const r = {
          ...raw,
          answers: [
            ...firstVaAnswers(
              (isLive ? liveScoredResponse(raw) : raw).answers
            ).values(),
          ],
        };
        return {
          studentUid: r.studentUid,
          pin: r.pin ?? '',
          joinedAt: r.joinedAt,
          status: isVaResponseCompleted(r)
            ? ('completed' as const)
            : ('in-progress' as const),
          answers: r.answers.map((a) => ({
            questionId: a.questionId,
            answer: a.answer,
            answeredAt: a.answeredAt,
            isCorrect: a.isCorrect,
          })),
          score: r.score,
          grading: r.grading,
          submittedAt: r.completedAt,
          tabSwitchWarnings: r.tabSwitchWarnings ?? 0,
          tabExits: r.tabExits,
          ...(r.staffEmail
            ? { staffEmail: r.staffEmail, staffName: r.staffName ?? '' }
            : {}),
        };
      });

      type ExporterOptions = Parameters<typeof drive.exportResultsToSheet>[3];
      const url = await drive.exportResultsToSheet(
        assignmentTitle,
        quizResponses,
        questions as unknown as QuizQuestion[],
        {
          byStudentUid,
          gradeFn: ((
            q: VideoActivityQuestion,
            answer: string,
            response?: { grading?: VideoActivityResponse['grading'] }
          ) =>
            gradeVideoActivityAnswer(
              q,
              answer,
              response?.grading?.[q.id]
            )) as unknown as NonNullable<ExporterOptions>['gradeFn'],
          timeAway: canAccessFeature('tab-away-timer'),
          ...(isLive ? { notAskedQuestionIds: notAskedIds } : {}),
        }
      );
      setExportUrl(url);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Export failed. Please try again.'
      );
    } finally {
      setExporting(false);
    }
  };

  const classroomAttachments = getClassroomAttachments(session);
  const handlePushGrades = async () => {
    if (keyLoading || keyFailed) {
      addToast(keyFailed ? KEY_FAILED_TOAST : KEY_LOADING_TOAST, 'info');
      return;
    }
    const validAttachments = classroomAttachments.filter((a) =>
      hasValidMaxPoints(a.maxPoints)
    );
    if (validAttachments.length === 0) {
      addToast(MISSING_MAX_POINTS_MESSAGE, 'error');
      return;
    }
    const maxPoints = validAttachments[0].maxPoints;
    const grades = withFinalScores(
      buildVideoActivityGradeEntries(
        allResponses,
        scoredQuestions,
        maxPoints,
        isLive
      ),
      maxPoints
    );
    if (grades.length === 0) {
      addToast(NOTHING_TO_PUSH_TOAST, 'info');
      return;
    }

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
      finalScores: { sessionId: session.id, kind: 'va' },
      confirm: () =>
        showConfirm(
          `Push ${grades.length} grade${grades.length === 1 ? '' : 's'} to Google ` +
            `Classroom${courseCount > 1 ? ` (${courseCount} courses)` : ''}? This writes draft grades to the assignment gradebook — ` +
            'you still review and return them in Classroom.',
          {
            title: 'Push grades to Google Classroom',
            confirmLabel: 'Push grades',
            cancelLabel: 'Cancel',
          }
        ),
      distinctTokenCancel: true,
      logTag: 'VideoActivityResults.pushClassroomGrades',
      logContext: {
        sessionId: session?.id,
        attachmentId: validAttachments[0].attachmentId,
      },
      ...createToastGradePushHandlers(addToast, setPushingGrades),
    });
  };

  const ltiAttachment = session?.ltiAttachment ?? null;
  const handlePushSchoologyGrades = async () => {
    if (!ltiAttachment) return;
    if (keyLoading || keyFailed) {
      addToast(keyFailed ? KEY_FAILED_TOAST : KEY_LOADING_TOAST, 'info');
      return;
    }

    setPushingSchoology(true);
    try {
      const callable = httpsCallable<LtiPushGradesRequest, LtiPushGradesData>(
        functions,
        'ltiPushGradesForAssignmentV1',
        LTI_PUSH_GRADES_CALL_OPTS
      );
      const { data } = await callable({
        sessionId: session.id,
        kind: 'va',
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
      logError('VideoActivityResults.pushSchoologyGrades', err, {
        sessionId: session?.id,
      });
      addToast(ltiPushErrorMessage(err), 'error');
    } finally {
      setPushingSchoology(false);
    }
  };

  const showClassroomPush =
    classroomAttachments.length > 0 && canAccessFeature('google-classroom');
  const schoologyTargets = useMemo(
    () => schoologyLinkedTargets(rosters),
    [rosters]
  );
  const lmsLink = readLmsLink(session, schoologyTargets);
  const toolColumnMode =
    lmsLink?.lms === 'schoology' && lmsLink.mode === 'tool-column';
  const toolColumnPush = useSchoologyToolColumnPush({
    sessionId: session.id,
    kind: 'va',
    title: session.assignmentName || session.activityTitle,
    closeAt: session.closeAt,
    dueAt: session.dueAt,
    endedAt: session.endedAt,
    buildPayload: async () => {
      if (keyLoading || keyFailed) {
        addToast(keyFailed ? KEY_FAILED_TOAST : KEY_LOADING_TOAST, 'info');
        return null;
      }
      const maxPoints = videoActivityMaxPoints(questions);
      const scored = withFinalScores(
        buildVideoActivityGradeEntries(
          allResponses,
          scoredQuestions,
          maxPoints,
          isLive
        ),
        maxPoints
      );
      return {
        maxPoints,
        finalScores: { includeMissing: true },
        grades: await buildToolColumnGrades({
          kind: 'va',
          ownerUid: user?.uid,
          sessionId: session.id,
          assignmentId: session.id,
          scored,
          rosterUids: classLinkNames.keys(),
          refKeyByUid: targetRefKeyByStudentUid,
          submittedUids: new Set(
            allResponses
              .filter((r) => isVaResponseCompleted(r) && !!r.studentUid)
              .map((r) => r.studentUid)
          ),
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
  const showSchoologyPush = !!ltiAttachment || toolColumnMode;

  const showExport = !exportUrl && !isExternalUser;
  const moreItemAnchor = tourFieldAttr(
    'video-activity.results-more-item',
    'video-activity',
    'item-1'
  );
  return (
    <div className="flex flex-col h-full font-sans bg-white text-brand-gray-dark">
      {/* Header */}
      <MonitorHeader
        title={
          activeTab === 'questions'
            ? 'Question results'
            : activeTab === 'students'
              ? 'Students'
              : assignmentTitle
        }
        status={session.status === 'ended' ? 'ended' : 'live'}
        label={session.status === 'ended' ? 'Results' : undefined}
        hidePill={!!pageViews}
        accent={LIBRARY_HEADER_ACCENTS['video-activity']}
        onBack={() =>
          activeTab === 'overview' ? onBack() : setActiveTab('overview')
        }
        backAnchor={tourAttr('video-activity.results-back')}
        actions={toolColumnPush.dialog}
      />
      {activeTab === 'overview' && pageViews}

      {session.launchedBy && (
        <div
          className="flex shrink-0 items-center border-b border-slate-200"
          style={{ padding: 'min(6px, 1.6cqmin) min(16px, 4cqmin)' }}
        >
          <LaunchedBySubTag
            launchedBy={session.launchedBy}
            at={session.createdAt}
          />
        </div>
      )}

      {exportError && (
        <div
          className="flex items-center bg-amber-50 border-b border-amber-200 text-amber-700"
          style={{
            padding: 'min(8px, 2cqmin) min(16px, 4cqmin)',
            gap: 'min(8px, 2cqmin)',
            fontSize: 'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          <AlertTriangle
            className="shrink-0"
            style={{
              width: 'min(14px, 4cqmin)',
              height: 'min(14px, 4cqmin)',
            }}
          />
          {exportError}
        </div>
      )}

      {/* Tab content */}
      <div
        className="flex-1 overflow-y-auto custom-scrollbar"
        style={{ padding: 'min(12px, 3cqmin)' }}
      >
        {activeTab === 'overview' && toMarkCount > 0 && (
          <button
            {...tourAttr('video-activity.results-to-mark')}
            type="button"
            onClick={() => setGrading({})}
            disabled={outward.locked}
            title={outward.lockedTitle}
            className="w-full flex items-center rounded-xl border border-amber-200 bg-amber-50 text-amber-800 font-bold hover:bg-amber-100 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            style={{
              gap: 'min(8px, 2cqmin)',
              padding: 'min(8px, 2cqmin) min(12px, 3cqmin)',
              marginBottom: 'min(10px, 2.5cqmin)',
              fontSize:
                'calc(min(12px, 3.8cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            <PenLine aria-hidden="true" style={MARK_ICON_STYLE} />
            {toMarkCount === 1
              ? '1 short answer to mark'
              : `${toMarkCount} short answers to mark`}
            <span className="ml-auto font-medium text-amber-700">
              Scores are provisional
            </span>
          </button>
        )}
        {activeTab === 'overview' && (
          <div className="flex flex-col" style={{ gap: 'min(10px, 2.5cqmin)' }}>
            {classNames.length > 1 && (
              <ClassPicker
                names={classNames}
                selected={shownClass}
                onSelect={(name) => {
                  setPickedClass(name);
                  onClassChange?.(name);
                }}
                status={session.status}
                periodAccess={session.periodAccess}
                selectAnchor={tourAttr('video-activity.results-class-picker')}
              />
            )}
            <ResultsSummaryCard
              label="Class average"
              value={avgScore === null ? '—' : `${avgScore}%`}
              detail={`${completed} of ${totalStudents} students finished`}
            />
            <ScoreDistributionBars scores={scores} />
            <div
              className="flex flex-col"
              style={{ gap: 'min(6px, 1.5cqmin)' }}
            >
              <ResultsDrillRow
                label="Question results"
                detail={plural(questions.length, 'question')}
                onClick={() => setActiveTab('questions')}
                anchor={tourFieldAttr(
                  'video-activity.results-tab',
                  'video-activity',
                  'questions'
                )}
              />
              <ResultsDrillRow
                label="Students"
                detail={plural(totalStudents, 'student')}
                onClick={() => setActiveTab('students')}
                anchor={tourFieldAttr(
                  'video-activity.results-tab',
                  'video-activity',
                  'students'
                )}
              />
            </div>
          </div>
        )}
        {/* Questions tab */}
        {activeTab === 'questions' &&
          (questions.length === 0 ? (
            <ScaledEmptyState
              icon={Clock}
              title={
                keyLoading
                  ? 'Loading questions…'
                  : keyFailed
                    ? "Couldn't load the answer key"
                    : 'No questions'
              }
              subtitle={
                keyFailed && !keyLoading
                  ? 'Reload to try again. Scores stay hidden until it loads.'
                  : undefined
              }
            />
          ) : (
            <div
              className="flex flex-col"
              style={{ gap: 'min(6px, 1.5cqmin)' }}
            >
              {questions.map((q, idx) => {
                const skipped = notAsked.has(q.id);
                const shortAnswer = q.type === 'SA';
                const accuracy = skipped ? 0 : getQuestionAccuracy(q);
                const colors = scoreColorClasses(accuracy);
                const toMark = shortAnswer
                  ? countVideoActivityAnswersToMark(
                      [q],
                      responses.filter((r) => isVaResponseCompleted(r))
                    )
                  : 0;
                return (
                  <RosterRow
                    key={q.id}
                    name={`${idx + 1}. ${plainPromptText(q.text)}`}
                    wrapName
                    nameNote={
                      <SessionBadge
                        tone="info"
                        label={formatTimestamp(q.timestamp)}
                      />
                    }
                    rowAttrs={tourFieldAttr(
                      'video-activity.results-question-row',
                      'video-activity',
                      `row-${idx + 1}`
                    )}
                    below={
                      !skipped && !shortAnswer ? (
                        <div
                          style={{
                            padding: '0 min(10px, 2.5cqmin) min(8px, 2cqmin)',
                          }}
                        >
                          <div
                            className="bg-brand-gray-lightest rounded-full overflow-hidden"
                            style={{ height: 'min(6px, 1.5cqmin)' }}
                          >
                            <div
                              className={`h-full rounded-full transition-[width] ${colors.bar}`}
                              style={{ width: `${accuracy}%` }}
                            />
                          </div>
                        </div>
                      ) : undefined
                    }
                  >
                    {skipped ? (
                      <SessionBadge tone="neutral" label="Not asked" />
                    ) : shortAnswer ? (
                      <Button
                        type="button"
                        variant={toMark > 0 ? 'primary' : 'outline'}
                        size="xs"
                        textCase="sentence"
                        onClick={() => setGrading({ questionId: q.id })}
                        disabled={outward.locked}
                        title={outward.lockedTitle}
                        {...tourFieldAttr(
                          'video-activity.results-mark-toggle',
                          'video-activity',
                          `row-${idx + 1}`
                        )}
                        icon={<PenLine aria-hidden style={MARK_ICON_STYLE} />}
                      >
                        {toMark > 0 ? `Grade (${toMark})` : 'Grade'}
                      </Button>
                    ) : (
                      <span
                        className={`font-sans font-semibold tabular-nums ${colors.text}`}
                        title="Accuracy"
                        style={{
                          fontSize:
                            'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
                        }}
                      >
                        {accuracy}% accuracy
                      </span>
                    )}
                  </RosterRow>
                );
              })}
            </div>
          ))}

        {/* Students tab */}
        {activeTab === 'students' &&
          (responses.length === 0 ? (
            <ScaledEmptyState icon={Users} title="No students yet" />
          ) : (
            <div
              className="flex flex-col"
              style={{ gap: 'min(6px, 1.5cqmin)' }}
            >
              {responses
                .slice()
                .sort((a, b) => {
                  const sa = canScoreVideoActivityResponse(
                    scoredQuestions,
                    a.answers
                  )
                    ? getStudentScore(a)
                    : -1;
                  const sb = canScoreVideoActivityResponse(
                    scoredQuestions,
                    b.answers
                  )
                    ? getStudentScore(b)
                    : -1;
                  return sb - sa;
                })
                .map((r, responseIndex) => {
                  const score = getStudentScore(r);
                  const scoreable =
                    canScoreVideoActivityResponse(scoredQuestions, r.answers) &&
                    !hasNoMarkedVideoActivityScore(
                      scoredQuestions,
                      (isLive ? liveScoredResponse(r) : r).answers,
                      r.grading
                    );
                  const correct = countCorrectAnswers(
                    isLive ? liveScoredResponse(r) : r,
                    scoredQuestions
                  );
                  const awaitingMark =
                    isVaResponseCompleted(r) &&
                    isVideoActivityResponseAwaitingGrade(scoredQuestions, r);
                  const final =
                    finalOverlay && r.studentUid
                      ? finalScoreFor(
                          finalOverlay,
                          r.studentUid,
                          videoActivityLiveRaw(r, scoredQuestions, isLive),
                          overlayNow
                        )
                      : null;
                  const finalPct = finalPillPct(final);
                  const warnings = r.tabSwitchWarnings ?? 0;
                  const displayName =
                    [
                      staffResultsLabel(r),
                      formatStudentName(byStudentUid.get(r.studentUid)),
                      r.name,
                      r.pin,
                    ].find((s) => typeof s === 'string' && s.length > 0) ?? '';
                  return (
                    <RosterRow
                      key={r._responseKey ?? r.studentUid ?? r.pin}
                      rowAttrs={tourFieldAttr(
                        'video-activity.results-student-row',
                        'video-activity',
                        r.studentUid
                      )}
                      name={displayName}
                      below={
                        <div
                          style={{
                            padding: '0 min(10px, 2.5cqmin) min(7px, 1.8cqmin)',
                          }}
                        >
                          <div
                            className="flex items-center"
                            style={{
                              gap: 'min(6px, 1.5cqmin)',
                              marginTop: 'min(3px, 0.8cqmin)',
                            }}
                          >
                            <SessionBadge
                              tone={
                                isVaResponseCompleted(r) ? 'success' : 'warn'
                              }
                              label={
                                isVaResponseCompleted(r)
                                  ? 'Completed'
                                  : 'In progress'
                              }
                            />
                            {resultsActions && (
                              <ResultsOverrideBadge
                                override={r.resultsOverride}
                              />
                            )}
                            {resultsActions && r.resultsLockedOut && (
                              <SessionBadge tone="warn" label="Locked" />
                            )}
                            {awaitingMark && (
                              <SessionBadge tone="warn" label="Needs marking" />
                            )}
                            <span
                              className="text-slate-500"
                              style={{
                                fontSize:
                                  'calc(min(10px, 3cqmin) * var(--widget-text-scale, 1))',
                              }}
                            >
                              {correct}/{scoredQuestions.length} correct
                            </span>
                            {(tabAwayTimerOn || isLive) &&
                              warnings > 0 &&
                              session.sessionOptions?.tabWarningsEnabled !==
                                false && (
                                <TabExitsPopover
                                  exits={r.tabExits}
                                  warnings={warnings}
                                  studentName={displayName}
                                  completed={isVaResponseCompleted(r)}
                                  sessionEnded={session.status === 'ended'}
                                >
                                  <SessionBadge
                                    tone="danger"
                                    icon={AlertTriangle}
                                    label={
                                      isLive && r.tabExits?.length
                                        ? `${warnings} · ${formatTabAwayTotal(r.tabExits)}`
                                        : `${warnings}`
                                    }
                                  />
                                </TabExitsPopover>
                              )}
                          </div>
                        </div>
                      }
                    >
                      <div
                        className="flex items-center shrink-0"
                        style={{ gap: 'min(6px, 1.5cqmin)' }}
                      >
                        {/* Iterate in canonical question order (not
                                submission order) so the icon strip matches the
                                Live Monitor for self-paced revisits. */}
                        {isLive
                          ? questions.map((q) => {
                              const a = r.answers.find(
                                (x) => x.questionId === q.id
                              );
                              if (notAsked.has(q.id))
                                return (
                                  <CircleDashed
                                    key={q.id}
                                    role="img"
                                    aria-label="Not asked"
                                    className="text-slate-300"
                                    style={MARK_ICON_STYLE}
                                  >
                                    <title>Not asked</title>
                                  </CircleDashed>
                                );
                              if (!a)
                                return (
                                  <MinusCircle
                                    key={q.id}
                                    role="img"
                                    aria-label="Missed"
                                    className="text-amber-500"
                                    style={MARK_ICON_STYLE}
                                  >
                                    <title>Missed</title>
                                  </MinusCircle>
                                );
                              const mark = answerMark(r, q.id, a.answer);
                              if (mark === 'to-mark')
                                return (
                                  <PenLine
                                    key={q.id}
                                    role="img"
                                    aria-label="Needs marking"
                                    className="text-amber-500"
                                    style={MARK_ICON_STYLE}
                                  >
                                    <title>Needs marking</title>
                                  </PenLine>
                                );
                              return mark === 'correct' ? (
                                <CheckCircle2
                                  key={q.id}
                                  role="img"
                                  aria-label="Correct"
                                  className="text-emerald-500"
                                  style={MARK_ICON_STYLE}
                                />
                              ) : (
                                <XCircle
                                  key={q.id}
                                  role="img"
                                  aria-label="Incorrect"
                                  className="text-brand-red-primary"
                                  style={MARK_ICON_STYLE}
                                />
                              );
                            })
                          : questions
                              .map((q) =>
                                r.answers.find((a) => a.questionId === q.id)
                              )
                              .filter(
                                (a): a is (typeof r.answers)[number] =>
                                  a !== undefined
                              )
                              .map((a) =>
                                answerMark(r, a.questionId, a.answer) ===
                                'to-mark' ? (
                                  <PenLine
                                    key={a.questionId}
                                    role="img"
                                    aria-label="Needs marking"
                                    className="text-amber-500"
                                    style={MARK_ICON_STYLE}
                                  >
                                    <title>Needs marking</title>
                                  </PenLine>
                                ) : answerMark(r, a.questionId, a.answer) ===
                                  'correct' ? (
                                  <CheckCircle2
                                    key={a.questionId}
                                    className="text-emerald-500"
                                    style={{
                                      width: 'min(14px, 3.5cqmin)',
                                      height: 'min(14px, 3.5cqmin)',
                                    }}
                                  />
                                ) : (
                                  <XCircle
                                    key={a.questionId}
                                    className="text-brand-red-primary"
                                    style={{
                                      width: 'min(14px, 3.5cqmin)',
                                      height: 'min(14px, 3.5cqmin)',
                                    }}
                                  />
                                )
                              )}
                      </div>
                      {final && finalOverlay && (
                        <FinalScoreNote
                          final={final}
                          flagDefs={finalOverlay.flagDefs}
                        />
                      )}
                      {finalPct !== null ? (
                        <ScorePill score={finalPct} display="percent" />
                      ) : scoreable ? (
                        <ScorePill score={score} display="percent" />
                      ) : (
                        <span
                          className="font-black tabular-nums shrink-0 text-slate-400"
                          style={{
                            fontSize:
                              'calc(min(14px, 4.5cqmin) * var(--widget-text-scale, 1))',
                          }}
                        >
                          —
                        </span>
                      )}
                      {resultsActions && r._responseKey && (
                        <StudentResultsControl
                          responseKey={r._responseKey}
                          tourRow={responseIndex + 1}
                          override={r.resultsOverride}
                          completed={isVaResponseCompleted(r)}
                          displayName={displayName || 'this student'}
                          classVisibility={classVisibility}
                          actions={resultsActions}
                          addToast={addToast}
                          onUnlock={
                            r.resultsLockedOut
                              ? () =>
                                  unlockResultsForStudent(
                                    VA_SESSIONS_COLLECTION,
                                    session.id,
                                    r._responseKey as string
                                  )
                              : undefined
                          }
                        />
                      )}
                      <ViewAsStudentButton
                        kind="video-activity"
                        sessionId={session.id}
                        studentKey={r._responseKey ?? r.studentUid}
                      />
                    </RosterRow>
                  );
                })}
            </div>
          ))}
      </div>

      {activeTab === 'overview' && (
        <div
          className="flex flex-wrap items-center border-t border-brand-gray-lightest shrink-0"
          style={{
            gap: 'min(8px, 2cqmin)',
            padding: 'min(10px, 2.5cqmin) min(12px, 3cqmin)',
          }}
        >
          {showClassroomPush && (
            <MonitorFooterButton
              tone="primary"
              label="Push Grades"
              icon={GraduationCap}
              anchor={tourAttr('video-activity.results-push-classroom')}
              busy={pushingGrades}
              disabled={pushingGrades}
              onClick={() => void handlePushGrades()}
            />
          )}
          {showSchoologyPush && (
            <MonitorFooterButton
              tone="primary"
              label="Push to Schoology"
              icon={Send}
              anchor={tourAttr('video-activity.results-push-schoology')}
              busy={pushingSchoology || toolColumnPush.busy}
              disabled={
                pushingSchoology || toolColumnPush.busy || completed === 0
              }
              onClick={() =>
                void (ltiAttachment
                  ? handlePushSchoologyGrades()
                  : toolColumnPush.start())
              }
            />
          )}
          {showMakeUp && (
            <MonitorFooterButton
              label="Assign make-up (self-paced)"
              icon={UserPlus}
              anchor={tourAttr('video-activity.results-assign-makeup')}
              onClick={handleAssignMakeUp}
            />
          )}
          <div
            className="ml-auto flex items-center shrink-0"
            style={{ gap: 'min(6px, 1.5cqmin)' }}
          >
            {exportUrl && (
              <MonitorFooterButton
                label="Open Sheet"
                icon={ExternalLink}
                anchor={moreItemAnchor}
                onClick={() =>
                  window.open(exportUrl, '_blank', 'noopener,noreferrer')
                }
              />
            )}
            {showExport && (
              <MonitorFooterButton
                label="Export to Sheets"
                icon={FileSpreadsheet}
                anchor={moreItemAnchor}
                busy={exporting}
                disabled={
                  exporting ||
                  totalStudents === 0 ||
                  outward.locked ||
                  namesLoading
                }
                title={namesLoading ? 'Loading student names…' : undefined}
                onClick={() => void handleExport()}
              />
            )}
          </div>
        </div>
      )}
      {grading && graderReady && user?.uid && !outward.locked && (
        <VaGrader
          session={{ ...session, assignmentName: assignmentTitle }}
          questions={questions}
          responses={responses}
          nameFor={graderName}
          teacherUid={user.uid}
          initialQuestionId={grading.questionId}
          initialStudentUid={grading.studentUid}
          onClose={() => setGrading(null)}
        />
      )}
    </div>
  );
};
