import { MonitorCloseContext } from '@/components/common/library/assigned/monitorCloseContext';
import { Button } from '@/components/common/Button';
import { Spinner } from '@/components/common/Spinner';
import React, { useContext, useCallback, useMemo, useState } from 'react';
import { plainPromptText } from '@/utils/promptMath';
import { BarChart3, Pause, Play, Settings, Square } from 'lucide-react';
import type { VideoActivityQuestion, VideoActivityResponse } from '@/types';
import { useDialog } from '@/context/useDialog';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import {
  useAssignmentPseudonymsMulti,
  formatStudentName,
} from '@/hooks/useAssignmentPseudonyms';
import { useLtiSessionNames } from '@/hooks/useLtiSessionNames';
import { ltiSectionsKey } from '@/utils/ltiSectionsKey';
import { logError } from '@/utils/logError';
import { useVideoActivityKeyQuestions } from '@/hooks/useVideoActivityKeyQuestions';
import { EXTEND_MS, usePeriodAccess } from '@/hooks/usePeriodAccess';
import { useStudentPause } from '@/hooks/useStudentPause';
import {
  needsLetInToResume,
  resumePassUntil,
} from '@/utils/perClassConversion';
import { getServerNow } from '@/utils/serverTime';
import { hasPeriodAccess } from '@/utils/periodAccess';
import { useViewAsOutward, VIEW_AS_WRITES } from '@/hooks/useViewAsOutward';
import { deriveRunState } from '@/utils/sessionLifecycle';
import { buildDistribution } from '@/utils/answerDistribution';
import { gradeVideoActivityAnswer } from '@/utils/videoActivityGrading';
import { isLiveVideoActivitySession } from '@/utils/videoActivityLive';
import { tourAttr, tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { StudentNamesList } from '@/components/widgets/QuizWidget/components/monitor/StudentNamesList';
import {
  StatusBuckets,
  type BucketKey,
} from '@/components/widgets/QuizWidget/components/monitor/StatusBuckets';
import {
  ClassPicker,
  PeriodBar,
} from '@/components/widgets/QuizWidget/components/monitor/PeriodBar';
import { PeriodAccessStrip } from '@/components/widgets/QuizWidget/components/monitor/PeriodAccessStrip';
import { MonitorHeader } from '@/components/widgets/QuizWidget/components/monitor/MonitorHeader';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import type { MonitorRosterPrefs } from '@/components/widgets/QuizWidget/components/monitor/rosterStyles';
import {
  ItemDetailView,
  ItemResultsList,
} from '@/components/widgets/QuizWidget/components/monitor/QuestionResults';
import { MonitorFooterButton } from '@/components/widgets/QuizWidget/components/monitor/MonitorFooterButton';
import {
  monitorFooterButtonStyle,
  monitorFooterIcon,
} from '@/components/widgets/QuizWidget/components/monitor/monitorFooterStyles';
import type { VideoActivityLiveMonitorProps } from '../VideoActivityLiveMonitor';
import { VaRosterList } from './VaRosterList';
import type { StudentRowAction } from '@/utils/studentRowAction';
import {
  buildVaStudent,
  vaResponsePeriod,
  type VaMonitorStudent,
} from './vaMonitorData';
import { lastFirst } from '@/utils/studentName';
import { getLocalIsoDate } from '@/utils/localDate';
import { notStartedStudents } from '@/components/widgets/QuizWidget/components/monitor/notStartedRows';
import {
  CLOSE_ALL_LABEL,
  confirmCloseAll,
} from '@/components/common/library/assigned/closeAll';
import { RunMakeUp } from '@/components/common/library/assigned/RunMakeUp';
import { VIDEO_ACTIVITY_CLASS_COLLECTIONS } from '../../videoActivityLifecycle';

const TYPE = 'video-activity';

type Screen =
  | { name: 'home' }
  | { name: 'questions' }
  | { name: 'question'; index: number };

const formatTimestamp = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const pickDisplayLabel = (
  r: VideoActivityResponse,
  byStudentUid: Map<string, { givenName: string; familyName: string }>
): string =>
  [formatStudentName(byStudentUid.get(r.studentUid)), r.name, r.pin].find(
    (s): s is string => typeof s === 'string' && s.length > 0
  ) ?? '—';

export const VideoActivityMonitor: React.FC<VideoActivityLiveMonitorProps> = ({
  session,
  responses,
  onEnd,
  onPause,
  onResume,
  onUnlockStudent,
  onBack,
  onEditSettings,
  initialClass,
  makeUp,
}) => {
  const { showConfirm } = useDialog();
  const outward = useViewAsOutward();
  const { addToast, rosters } = useDashboard();
  const { orgId, canAccessFeature } = useAuth();

  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [openBucket, setOpenBucket] = useState<BucketKey | null>(null);
  const [rosterPrefs, setRosterPrefs] = useState<MonitorRosterPrefs>({});
  const [ending, setEnding] = useState(false);
  const [makingUp, setMakingUp] = useState(false);
  const [toggling, setToggling] = useState(false);

  const periodNames = useMemo(
    () => [...new Set(session.periodNames ?? [])],
    [session.periodNames]
  );
  const openOn = (s: typeof session) =>
    hasPeriodAccess(s) && s.status !== 'ended' ? (periodNames[0] ?? '') : '';
  const [selected, setSelected] = useState<string>(() =>
    initialClass?.length ? initialClass : openOn(session)
  );

  const [prevSessionId, setPrevSessionId] = useState(session.id);
  if (session.id !== prevSessionId) {
    setPrevSessionId(session.id);
    setScreen({ name: 'home' });
    setOpenBucket(null);
    setSelected(openOn(session));
  } else if (selected && !periodNames.includes(selected)) setSelected('');

  const perPeriod = hasPeriodAccess(session) && session.status !== 'ended';
  const periodActions = usePeriodAccess(
    perPeriod ? session : null,
    {
      sessionCollection: 'video_activity_sessions',
      assignmentCollection: 'video_activity_assignments',
      refreshIdle: false,
    },
    rosters
  );
  const runPeriod = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      logError('VideoActivityMonitor.periodAccess', err);
      addToast('Could not update the period. Try again.', 'error');
    }
  };
  const periodNameFor = (key: string): string =>
    session.classPeriodByClassId?.[key] ??
    session.periodAccess?.[key]?.label ??
    key;
  const chipNames = new Set(
    Object.keys(session.periodAccess ?? {}).map(periodNameFor)
  );
  const closing = useContext(MonitorCloseContext);
  const periodBar = perPeriod && periodNames.every((p) => chipNames.has(p));
  const classPicker = periodNames.length > 1 && !perPeriod;

  const sessionClassIds = useMemo(() => {
    if (session.classIds && session.classIds.length > 0)
      return session.classIds;
    return session.classId ? [session.classId] : [];
  }, [session.classIds, session.classId]);
  const classLookup = useAssignmentPseudonymsMulti(
    session.id,
    sessionClassIds,
    orgId
  );
  const classLinkNames = classLookup.byStudentUid;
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

  const {
    questions,
    loading: keyLoading,
    failed: keyFailed,
  } = useVideoActivityKeyQuestions(session);

  const filteredResponses = useMemo(() => {
    if (periodNames.length <= 1 || !selected || !(periodBar || classPicker))
      return responses;
    return responses.filter(
      (r) => vaResponsePeriod(r, session.classPeriodByClassId) === selected
    );
  }, [
    responses,
    periodNames,
    selected,
    periodBar,
    classPicker,
    session.classPeriodByClassId,
  ]);

  const students = useMemo(
    () =>
      filteredResponses.map((r) =>
        buildVaStudent(
          r,
          questions,
          pickDisplayLabel(r, byStudentUid),
          isLiveVideoActivitySession(session),
          lastFirst(byStudentUid.get(r.studentUid)) || undefined
        )
      ),
    [filteredResponses, questions, byStudentUid, session]
  );
  const byBucket = useMemo(() => {
    const out: Record<BucketKey, VaMonitorStudent[]> = {
      notStarted: [],
      inProgress: [],
      done: [],
    };
    for (const s of students) out[s.bucket].push(s);
    return out;
  }, [students]);

  const targets = makeUp?.run;
  const notStarted = useMemo(
    () =>
      notStartedStudents({
        session,
        rosters,
        responses,
        targets: targets ?? null,
        byStudentUid,
        targetRefKeyByStudentUid: classLookup.targetRefKeyByStudentUid,
        lookup: classLookup,
        nameFor: (uid) => formatStudentName(byStudentUid.get(uid)),
        today: session.status === 'ended' ? '' : getLocalIsoDate(),
        orgId,
        inClass: (s) =>
          !selected || periodNames.length <= 1 || s.period === selected,
      }),
    [
      session,
      rosters,
      responses,
      targets,
      byStudentUid,
      classLookup,
      orgId,
      selected,
      periodNames,
    ]
  );
  const showBucketList =
    openBucket !== 'notStarted' ||
    byBucket.notStarted.length > 0 ||
    notStarted.rows.length === 0;

  const run = deriveRunState('videoActivity', { status: session.status });
  const isLive = run?.phase === 'active';
  const isStopped = run?.phase === 'ended';
  const canToggle = (onPause ?? onResume) != null;

  const handleTogglePause = async () => {
    if (toggling) return;
    setToggling(true);
    try {
      if (isStopped) await onResume?.();
      else await onPause?.();
    } finally {
      setToggling(false);
    }
  };

  const handleEnd = async () => {
    if (outward.locked) return;
    if (makeUp) return setMakingUp(true);
    const ok = await confirmCloseAll(showConfirm, session.assignmentName);
    if (!ok) return;
    outward.audit('End assignment', VIEW_AS_WRITES.end);
    setEnding(true);
    try {
      await onEnd();
    } finally {
      setEnding(false);
    }
  };

  const handleUnlock = useCallback(
    async (responseKey: string, displayName: string) => {
      if (!onUnlockStudent) return;
      const ok = await showConfirm(
        `Reopen ${displayName}'s attempt so they can resume? Their previous answers will be kept. The next time they leave the activity tab, their work will be submitted automatically.`,
        {
          title: 'Unlock attempt?',
          variant: 'warning',
          confirmLabel: 'Unlock',
          cancelLabel: 'Cancel',
        }
      );
      if (!ok) return;
      try {
        await onUnlockStudent(session.id, responseKey);
        const r = responses.find(
          (x) => (x._responseKey ?? x.studentUid) === responseKey
        );
        const now = getServerNow();
        if (
          perPeriod &&
          r?.studentUid &&
          needsLetInToResume(session, r.classId, r.studentUid, now)
        ) {
          try {
            await periodActions.letIn(r.studentUid, resumePassUntil(now));
          } catch (err) {
            logError('VideoActivityMonitor.periodAccess', err);
            addToast('Could not update the period. Try again.', 'error');
            return;
          }
        }
        addToast(
          `${displayName}'s attempt is unlocked — they can resume now.`,
          'success'
        );
      } catch (err) {
        logError('VideoActivityMonitor.unlockStudent', err);
        addToast(
          `Could not unlock ${displayName}'s attempt — try again or check your connection.`,
          'error'
        );
      }
    },
    [
      onUnlockStudent,
      session,
      responses,
      perPeriod,
      periodActions,
      showConfirm,
      addToast,
    ]
  );

  const rowActionOn =
    canAccessFeature('student-let-in') && session.status !== 'ended';
  const handlePause = useStudentPause({
    sessionCollection: 'video_activity_sessions',
    session,
    letIn: perPeriod ? periodActions.letIn : undefined,
    logTag: 'VideoActivityMonitor',
  });
  const handleRowAction = async (
    s: VaMonitorStudent,
    action: StudentRowAction
  ) => {
    const r = s.response;
    if (action === 'let-in' || action === 'reopen') {
      await runPeriod(() =>
        periodActions.letIn(r.studentUid, resumePassUntil(getServerNow()))
      );
      return;
    }
    if (!onUnlockStudent) return;
    const unlock = action === 'unlock';
    const ok = await showConfirm(
      unlock
        ? 'This student will be able to continue their attempt. Their answers are saved. One tab warning is removed.'
        : 'This student will be able to change their answers and submit again. Their score is cleared until they submit.',
      unlock
        ? { title: 'Unlock activity?', confirmLabel: 'Unlock' }
        : { title: 'Unsubmit activity?', confirmLabel: 'Unsubmit' }
    );
    if (!ok) return;
    try {
      await onUnlockStudent(session.id, s.key, { takeBackWarning: unlock });
      const now = getServerNow();
      if (
        perPeriod &&
        r.studentUid &&
        needsLetInToResume(session, r.classId, r.studentUid, now)
      )
        await periodActions.letIn(r.studentUid, resumePassUntil(now));
      addToast(
        unlock ? `Unlocked ${s.name}.` : `Unsubmitted ${s.name}.`,
        'success'
      );
    } catch (err) {
      logError('VideoActivityMonitor.rowAction', err);
      addToast(
        unlock
          ? 'Could not unlock the student. Try again.'
          : 'Could not unsubmit the activity. Try again.',
        'error'
      );
    }
  };

  const onHome = screen.name === 'home';
  const headerTitle = onHome
    ? session.assignmentName
    : screen.name === 'question'
      ? `Q${screen.index + 1} results`
      : 'Question results';
  const periodControls = periodBar ? (
    <PeriodBar
      periodAccess={session.periodAccess ?? {}}
      selected={
        Object.keys(session.periodAccess ?? {}).find(
          (key) => periodNameFor(key) === selected
        ) ?? ''
      }
      onSelect={(key) => setSelected(key ? periodNameFor(key) : '')}
      onStart={(key) => runPeriod(() => periodActions.startPeriod(key))}
      onPause={(key) => runPeriod(() => periodActions.pausePeriod(key))}
      onExtend={(key, by) =>
        runPeriod(() => periodActions.extendPeriod(key, by))
      }
      extendMs={EXTEND_MS}
      anchors={{
        select: tourTypeAttr('video-activity.monitor-class-picker', TYPE),
        start: tourTypeAttr('video-activity.monitor-period-start', TYPE),
        pause: tourTypeAttr('video-activity.monitor-period-pause', TYPE),
        moreTime: tourTypeAttr('video-activity.monitor-period-more-time', TYPE),
        extend: tourTypeAttr('video-activity.monitor-period-extend', TYPE),
      }}
    />
  ) : classPicker ? (
    <ClassPicker
      names={periodNames}
      selected={selected}
      onSelect={setSelected}
      status={
        isLive ? 'active' : session.status === 'waiting' ? 'waiting' : 'paused'
      }
      onToggle={canToggle && !selected ? handleTogglePause : undefined}
      toggleAnchor={tourAttr('video-activity.monitor-pause-toggle')}
      selectAnchor={tourTypeAttr('video-activity.monitor-class-picker', TYPE)}
    />
  ) : null;

  const detailQuestion: VideoActivityQuestion | undefined =
    screen.name === 'question' ? questions[screen.index] : undefined;

  return (
    <div className="h-full w-full flex flex-col bg-white text-brand-gray-dark relative font-sans">
      <MonitorHeader
        title={headerTitle}
        status={isLive ? 'live' : 'paused'}
        label={!isLive && run?.phase === 'waiting' ? 'Not started' : undefined}
        accent={LIBRARY_HEADER_ACCENTS['video-activity']}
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
        backAnchor={tourTypeAttr('video-activity.monitor-back', TYPE)}
      />

      <div
        className="flex-1 overflow-y-auto"
        style={{ padding: 'min(12px, 3cqmin)' }}
      >
        {onHome && (
          <div className="flex flex-col" style={{ gap: 'min(10px, 2.5cqmin)' }}>
            {perPeriod && !periodBar && (
              <PeriodAccessStrip
                periodAccess={session.periodAccess}
                extendMs={EXTEND_MS}
                onStart={(key) =>
                  runPeriod(() => periodActions.startPeriod(key))
                }
                onPause={(key) =>
                  runPeriod(() => periodActions.pausePeriod(key))
                }
                onExtend={(key, by) =>
                  runPeriod(() => periodActions.extendPeriod(key, by))
                }
              />
            )}
            {periodControls && (
              <div
                className="border-b border-brand-gray-lightest"
                style={{ paddingBottom: 'min(10px, 2.5cqmin)' }}
              >
                {periodControls}
              </div>
            )}
            <StatusBuckets
              counts={{
                notStarted: byBucket.notStarted.length + notStarted.present,
                inProgress: byBucket.inProgress.length,
                done: byBucket.done.length,
              }}
              handCount={0}
              idleCount={0}
              openBucket={openBucket}
              onToggle={(key) =>
                setOpenBucket((cur) => (cur === key ? null : key))
              }
              anchor={(key) =>
                tourFieldAttr('video-activity.monitor-status-bucket', TYPE, key)
              }
            />
            {openBucket === 'notStarted' && (
              <StudentNamesList rows={notStarted.rows} />
            )}
            {showBucketList && openBucket && (
              <VaRosterList
                bucket={openBucket}
                students={byBucket[openBucket]}
                session={session}
                prefs={rosterPrefs}
                onUpdatePrefs={(updates) =>
                  setRosterPrefs((cur) => ({ ...cur, ...updates }))
                }
                onUnlock={
                  onUnlockStudent
                    ? (key, name) => void handleUnlock(key, name)
                    : undefined
                }
                onLetIn={
                  perPeriod
                    ? (uid) => void runPeriod(() => periodActions.letIn(uid))
                    : undefined
                }
                onRowAction={
                  rowActionOn
                    ? (s, action) => void handleRowAction(s, action)
                    : undefined
                }
                onPause={
                  rowActionOn
                    ? (uid, paused, classId) =>
                        void handlePause(uid, paused, classId)
                    : undefined
                }
              />
            )}
            {!openBucket && (
              <StudentNamesList rows={[...students, ...notStarted.rows]} />
            )}
          </div>
        )}

        {screen.name === 'questions' && questions.length === 0 && (
          <div className="flex flex-col" style={{ gap: 'min(4px, 1cqmin)' }}>
            <p
              className="font-semibold text-brand-gray-dark"
              style={{
                fontSize:
                  'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {keyLoading
                ? 'Loading questions…'
                : keyFailed
                  ? "Couldn't load the answer key"
                  : 'No questions'}
            </p>
            {keyFailed && !keyLoading && (
              <p
                className="text-brand-gray-primary"
                style={{
                  fontSize:
                    'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                Reload to try again. Scores stay hidden until it loads.
              </p>
            )}
          </div>
        )}

        {screen.name === 'questions' && questions.length > 0 && (
          <ItemResultsList
            items={questions.map((q, i) => ({
              id: q.id,
              label: `Q${i + 1} · ${formatTimestamp(q.timestamp)}`,
              text: plainPromptText(q.text),
              answered: filteredResponses.filter((r) =>
                r.answers.some((a) => a.questionId === q.id)
              ).length,
            }))}
            onOpen={(index) => setScreen({ name: 'question', index })}
            anchor={(id) =>
              tourFieldAttr('video-activity.monitor-question-result', TYPE, id)
            }
          />
        )}

        {detailQuestion && screen.name === 'question' && (
          <VaQuestionView
            question={detailQuestion}
            index={screen.index}
            responses={filteredResponses}
          />
        )}
      </div>

      {onHome && (
        <div
          className="flex flex-wrap items-center border-t border-brand-gray-lightest shrink-0"
          style={{
            gap: 'min(8px, 2cqmin)',
            padding: 'min(10px, 2.5cqmin) min(12px, 3cqmin)',
          }}
        >
          {canToggle && !perPeriod && !classPicker && (
            <Button
              type="button"
              onClick={() => void handleTogglePause()}
              disabled={toggling}
              {...tourAttr('video-activity.monitor-pause-toggle')}
              textCase="sentence"
              size="sm"
              className="whitespace-nowrap"
              style={monitorFooterButtonStyle}
            >
              {toggling ? (
                <Spinner style={monitorFooterIcon} />
              ) : isStopped ? (
                <Play style={monitorFooterIcon} />
              ) : (
                <Pause style={monitorFooterIcon} />
              )}
              {isStopped ? 'Resume' : 'Pause'}
            </Button>
          )}
          {!(closing?.onlyClass && periodBar) && (
            <MonitorFooterButton
              label={CLOSE_ALL_LABEL}
              icon={Square}
              tone="danger"
              onClick={() => void handleEnd()}
              busy={ending}
              disabled={outward.locked}
              title={outward.lockedTitle}
              anchor={tourAttr('video-activity.monitor-end')}
            />
          )}
          <MonitorFooterButton
            label="Question results"
            icon={BarChart3}
            onClick={() => setScreen({ name: 'questions' })}
            anchor={tourTypeAttr(
              'video-activity.monitor-question-results',
              TYPE
            )}
            className="ml-auto"
          />
          {onEditSettings && (
            <MonitorFooterButton
              label="Settings"
              icon={Settings}
              onClick={onEditSettings}
              anchor={tourTypeAttr('video-activity.monitor-settings', TYPE)}
            />
          )}
        </div>
      )}
      {makingUp && makeUp && (
        <RunMakeUp
          kind="video-activity"
          run={makeUp.run}
          title={session.assignmentName}
          accent={LIBRARY_HEADER_ACCENTS['video-activity']}
          classKey={null}
          collections={VIDEO_ACTIVITY_CLASS_COLLECTIONS}
          lifecycle={makeUp.lifecycle}
          rosters={rosters}
          onDone={(closed) => {
            setMakingUp(false);
            if (!closed) return;
            outward.audit('End assignment', VIEW_AS_WRITES.end);
            makeUp.onClosed();
          }}
        />
      )}
    </div>
  );
};

const VaQuestionView: React.FC<{
  question: VideoActivityQuestion;
  index: number;
  responses: VideoActivityResponse[];
}> = ({ question, index, responses }) => {
  const { type } = question;
  const { totalAnswered, rows } =
    type === 'SA'
      ? {
          totalAnswered: responses.filter((r) =>
            r.answers.some((a) => a.questionId === question.id)
          ).length,
          rows: [],
        }
      : buildDistribution(
          { ...question, type },
          responses,
          gradeVideoActivityAnswer
        );
  return (
    <ItemDetailView
      heading={`Question ${index + 1} · ${formatTimestamp(question.timestamp)}`}
      text={question.text}
      totalAnswered={totalAnswered}
      rows={rows}
      live={false}
      correctLabel="Correct"
      noDistribution={
        type === 'SA' ? (
          <p
            className="text-brand-gray-primary"
            style={{
              fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {totalAnswered === 0
              ? 'No answers yet.'
              : 'Mark these answers in Results.'}
          </p>
        ) : undefined
      }
    />
  );
};
