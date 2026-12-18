// Older Mini App submissions laid out like the Quiz monitor.
import { Spinner } from '@/components/common/Spinner';
import React, { useState } from 'react';
import { BarChart3, Inbox } from 'lucide-react';
import type { MiniAppBestAttempt, MiniAppSession } from '@/types';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { useDashboard } from '@/context/useDashboard';
import {
  formatStudentName,
  useAssignmentPseudonymsMulti,
  type StudentName,
} from '@/hooks/useAssignmentPseudonyms';
import { EXTEND_MS, type PeriodAccessActions } from '@/hooks/usePeriodAccess';
import { usePeriodRunner } from '@/hooks/usePeriodRunner';
import { periodKeyForRoster } from '@/utils/periodPlan';
import { compareLastFirst } from '@/utils/studentName';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { SubmissionDetails } from './SubmissionDetails';
import { MonitorHeader } from '@/components/widgets/QuizWidget/components/monitor/MonitorHeader';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import {
  ClassPicker,
  PeriodBar,
} from '@/components/widgets/QuizWidget/components/monitor/PeriodBar';
import {
  StatusBuckets,
  type BucketKey,
} from '@/components/widgets/QuizWidget/components/monitor/StatusBuckets';
import {
  RosterPauseButton,
  RosterDoorNote,
  RosterRow,
  StudentActionMenu,
} from '@/components/widgets/QuizWidget/components/monitor/RosterParts';
import { isPausedAlone } from '@/hooks/useStudentPause';
import { useServerNow } from '@/hooks/useServerNow';
import { needsLetInToResume } from '@/utils/perClassConversion';
import {
  doorClosedFor,
  doorNote,
  studentRowAction,
} from '@/utils/studentRowAction';
import {
  ItemDetailView,
  ItemResultsList,
} from '@/components/widgets/QuizWidget/components/monitor/QuestionResults';

export interface MonitorSubmission {
  id: string;
  submittedAt: number;
  payload: unknown;
  /** Best graded attempt's per-question marks, on scored apps. */
  best?: MiniAppBestAttempt | null;
}

const NAME_TEXT = {
  fontSize: 'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
} as const;
const SMALL_TEXT = {
  fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
} as const;
const ICON = {
  width: 'min(14px, 4.5cqmin)',
  height: 'min(14px, 4.5cqmin)',
} as const;

// LMS sections carry no ClassLink roster, so no names resolve for them.
const resolvable = (key: string): boolean =>
  !!key &&
  !key.startsWith('roster:') &&
  !key.startsWith('schoology:') &&
  !key.startsWith('classroom:');

const formatTime = (ms: number): string =>
  ms > 0
    ? new Date(ms).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : '';

export const MiniAppSubmissionsMonitor: React.FC<{
  session: MiniAppSession;
  assignmentName: string;
  submissions: MonitorSubmission[];
  loading: boolean;
  error: string | null;
  /** Every targeted student, keyed by their submission id. */
  names: Map<string, StudentName>;
  namesLoading: boolean;
  namesError: boolean;
  /** Per-period sessions only: Start, Pause and More time for each class. */
  periodActions?: PeriodAccessActions;
  orgId: string | null | undefined;
  onClose: () => void;
  /** The assignment page's Students / Results switch, under the header. */
  pageViews?: React.ReactNode;
  /** A submission id's student sign-in uid; null when unknown. */
  uidOf?: (id: string) => string | null;
  /** Pause or Resume one student, by their sign-in uid. */
  onPause?: (
    studentUid: string,
    paused: boolean,
    classId: string | null
  ) => void;
  /** Reopen or Let in now for one student whose class is shut. */
  onLetIn?: (studentUid: string) => void;
}> = ({
  session,
  assignmentName,
  submissions,
  loading,
  error,
  names,
  namesLoading,
  namesError,
  periodActions,
  orgId,
  onClose,
  pageViews,
  uidOf = () => null,
  onPause,
  onLetIn,
}) => {
  const now = useServerNow(onLetIn ? 30_000 : null);
  // doorResume: a shut class shows Resume, which lets this one student back in.
  const pauseButton = (
    id: string,
    name: string,
    field: string,
    doorResume = false
  ) => {
    const uid = uidOf(id);
    const pausedNow = isPausedAlone(session, uid) || doorResume;
    return onPause && uid ? (
      <RosterPauseButton
        name={name}
        paused={pausedNow}
        onToggle={() => onPause(uid, !pausedNow, shownClassId)}
        anchor={
          pausedNow
            ? tourFieldAttr(
                'assignment-monitor.student-resume',
                'miniApp',
                field
              )
            : tourFieldAttr(
                'assignment-monitor.student-pause',
                'miniApp',
                field
              )
        }
      />
    ) : null;
  };
  // Reopen or Let in now for a not-started student whose shown class is shut.
  const actionMenu = (id: string, name: string, field: string) => {
    const uid = uidOf(id);
    const action =
      onLetIn && uid && shownClassId
        ? (() => {
            const shut = needsLetInToResume(session, shownClassId, uid, now);
            return studentRowAction({
              submitted: false,
              focusLocked: false,
              doorShut: shut,
              doorClosed:
                shut && doorClosedFor({ ...session }, uid, shownClassId, now),
              canUnlock: false,
              canUnsubmit: false,
              canLetIn: true,
            });
          })()
        : null;
    const note =
      action && shownClassId
        ? doorNote({ ...session }, uid, shownClassId, now)
        : null;
    if (!uid || !onLetIn) return { note: null, menu: null, doorResume: false };
    const doorResume = !!onPause && action === 'let-in';
    return {
      doorResume,
      note: note ? <RosterDoorNote text={note} /> : null,
      menu: (
        <StudentActionMenu
          name={name}
          action={doorResume ? null : action}
          onAction={() => onLetIn(uid)}
          triggerAnchor={tourFieldAttr(
            'assignment-monitor.row-actions',
            'miniApp',
            field
          )}
          itemAnchor={tourFieldAttr(
            'assignment-monitor.student-action',
            'miniApp',
            field
          )}
        />
      ),
    };
  };
  const { rosters } = useDashboard();
  const [selected, setSelected] = useState('');
  const [openBucket, setOpenBucket] = useState<BucketKey | null>('done');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  // A number is one question's results.
  const [screen, setScreen] = useState<'home' | 'questions' | number>('home');
  const questions =
    session.resultsVersion === 2 ? (session.manifest?.questions ?? []) : [];
  const runPeriod = usePeriodRunner('MiniAppSubmissionsMonitor.periodAccess');

  const periodAccess =
    periodActions && session.periodAccess ? session.periodAccess : null;
  const classes: { key: string; label: string }[] = periodAccess
    ? Object.entries(periodAccess).map(([key, a]) => ({ key, label: a.label }))
    : rosters
        .filter((r) => session.rosterIds?.includes(r.id))
        .map((r) => ({ key: periodKeyForRoster(r), label: r.name }))
        // Only classes the name lookup can filter, one per label.
        .filter(
          (c, i, all) =>
            resolvable(c.key) &&
            all.findIndex((o) => o.key === c.key || o.label === c.label) === i
        )
        .sort((a, b) =>
          a.label.localeCompare(b.label, undefined, { numeric: true })
        );
  // Drop a picked class that is no longer listed.
  if (selected && !classes.some((c) => c.key === selected)) setSelected('');

  const classFilter = resolvable(selected) ? selected : '';
  // The one class a row belongs to: the picked class, or the only class.
  const periodKeys = periodAccess ? Object.keys(periodAccess) : [];
  const shownClassId =
    selected || (periodKeys.length === 1 ? periodKeys[0] : null);
  const classNames = useAssignmentPseudonymsMulti(
    classFilter ? session.id : null,
    classFilter ? [classFilter] : null,
    orgId
  );
  const members = classFilter ? classNames.byAssignmentPseudonym : names;
  const membersLoading = classFilter ? classNames.loading : namesLoading;
  // A picked class whose students can't be looked up can't be filtered, so its counts stay hidden.
  const cantFilter = !!selected && (!classFilter || !!classNames.error);
  // Per-student assignments target part of a class, so the class roster can't say who hasn't started.
  // On All classes, a section the lookup can't reach (LMS, PIN roster) would be missing from Not started.
  const everyClassKnown = (
    periodAccess
      ? Object.keys(periodAccess)
      : [
          ...(session.classIds ?? []),
          ...rosters
            .filter((r) => session.rosterIds?.includes(r.id))
            .map(periodKeyForRoster),
        ]
  ).every(resolvable);
  const knowRoster =
    (!!classFilter || everyClassKnown) &&
    !membersLoading &&
    !(classFilter ? classNames.error : namesError) &&
    !session.individualTargeting &&
    members.size > 0;

  // Shared-link launches carry no name; number them by id so a resubmit doesn't renumber them.
  const unnamed = new Map(
    submissions
      .filter((s) => !formatStudentName(names.get(s.id)))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((s, i) => [s.id, `Student ${i + 1}`])
  );
  const nameOf = (id: string): string =>
    formatStudentName(names.get(id)) || (unnamed.get(id) ?? 'Student');
  const done = classFilter
    ? submissions.filter((s) => members.has(s.id))
    : submissions;
  const submitted = new Set(submissions.map((s) => s.id));
  const notStarted = knowRoster
    ? [...members]
        .filter(([id]) => !submitted.has(id))
        .sort(([, a], [, b]) => compareLastFirst(a, b))
    : [];
  // Per question: students whose best attempt has a mark on it, and how many got it right.
  const questionStats = questions
    .map((q, n) => {
      const marks = done
        .map((sub) => sub.best?.items?.find((m) => m.id === q.id))
        .filter((m) => m !== undefined);
      return {
        q,
        number: n + 1,
        answered: marks.length,
        correct: marks.filter((m) => m.correct).length,
      };
    })
    // Unscored questions have no marks to count.
    .filter((st) => st.q.type !== 'other' || st.answered > 0);
  const counts = {
    notStarted: notStarted.length,
    inProgress: 0,
    done: done.length,
  };

  const classRow =
    classes.length < 2 && !periodAccess ? null : periodAccess &&
      periodActions ? (
      <PeriodBar
        periodAccess={periodAccess}
        selected={selected}
        onSelect={setSelected}
        onStart={(key) => runPeriod(() => periodActions.startPeriod(key))}
        onPause={(key) => runPeriod(() => periodActions.pausePeriod(key))}
        onExtend={(key, by) =>
          runPeriod(() => periodActions.extendPeriod(key, by))
        }
        extendMs={EXTEND_MS}
        anchors={{
          select: tourTypeAttr('quiz-monitor.period-class-picker', 'miniApp'),
          moreTime: tourTypeAttr('quiz-monitor.period-more-time', 'miniApp'),
          start: tourTypeAttr('quiz-monitor.period-start', 'miniApp'),
          pause: tourTypeAttr('quiz-monitor.period-pause', 'miniApp'),
          extend: tourTypeAttr('quiz-monitor.period-extend', 'miniApp'),
        }}
      />
    ) : (
      <ClassPicker
        names={classes.map((c) => c.label)}
        selected={classes.find((c) => c.key === selected)?.label ?? ''}
        onSelect={(label) =>
          setSelected(classes.find((c) => c.label === label)?.key ?? '')
        }
        status={session.status === 'ended' ? 'ended' : 'active'}
        selectAnchor={tourTypeAttr(
          'quiz-monitor.period-class-picker',
          'miniApp'
        )}
      />
    );

  return (
    <div className="absolute inset-0 z-overlay flex flex-col font-sans bg-white text-brand-gray-dark">
      <MonitorHeader
        title={
          screen === 'home'
            ? assignmentName
            : screen === 'questions'
              ? 'Question results'
              : `Question ${questionStats[screen]?.number ?? screen + 1}`
        }
        status={session.status === 'ended' ? 'ended' : 'live'}
        accent={LIBRARY_HEADER_ACCENTS.miniApp}
        onBack={() =>
          screen === 'home'
            ? onClose()
            : setScreen(screen === 'questions' ? 'home' : 'questions')
        }
        backAnchor={tourTypeAttr('mini-app.submissions-close', 'miniApp')}
      />
      {screen === 'home' && pageViews}

      <div
        className="flex-1 overflow-y-auto custom-scrollbar"
        style={{ padding: 'min(12px, 3cqmin)' }}
      >
        {error ? (
          <p className="text-brand-red-primary font-medium" style={NAME_TEXT}>
            {error}
          </p>
        ) : loading || namesLoading ? (
          <div className="h-full flex items-center justify-center text-brand-blue-primary">
            <Spinner size="md" />
          </div>
        ) : screen === 'questions' ? (
          <ItemResultsList
            items={questionStats.map(({ q, number, answered }) => ({
              id: q.id,
              label: `Q${number}`,
              text: q.prompt,
              answered,
            }))}
            onOpen={setScreen}
            anchor={(id) =>
              tourFieldAttr('mini-app.question-result', 'miniApp', id)
            }
          />
        ) : typeof screen === 'number' && questionStats[screen] ? (
          <ItemDetailView
            heading={`Question ${questionStats[screen].number}`}
            text={questionStats[screen].q.prompt}
            totalAnswered={questionStats[screen].answered}
            rows={[
              {
                key: 'correct',
                label: 'Correct',
                count: questionStats[screen].correct,
                isCorrect: true,
              },
              {
                key: 'missed',
                label: 'Missed',
                count:
                  questionStats[screen].answered -
                  questionStats[screen].correct,
                isCorrect: false,
              },
            ]}
            live={false}
          />
        ) : submissions.length === 0 && !knowRoster && !classRow ? (
          <ScaledEmptyState
            icon={Inbox}
            title="No submissions yet"
            subtitle="Submissions appear here as students finish the activity."
          />
        ) : (
          <div className="flex flex-col" style={{ gap: 'min(10px, 2.5cqmin)' }}>
            {classRow}
            {cantFilter ? null : membersLoading ? (
              <div className="flex justify-center text-brand-blue-primary">
                <Spinner size="md" />
              </div>
            ) : (
              <>
                <StatusBuckets
                  counts={counts}
                  handCount={0}
                  idleCount={0}
                  openBucket={openBucket}
                  onToggle={(key) =>
                    setOpenBucket((cur) => (cur === key ? null : key))
                  }
                  keys={knowRoster ? ['notStarted', 'done'] : ['done']}
                  anchor={(key) =>
                    tourFieldAttr('quiz-monitor.status-bucket', 'miniApp', key)
                  }
                />
                {openBucket === 'notStarted' && knowRoster && (
                  <div
                    className="flex flex-col"
                    style={{ gap: 'min(6px, 1.5cqmin)' }}
                  >
                    {notStarted.length === 0 ? (
                      <EmptyLine text="No students here yet." />
                    ) : (
                      notStarted.map(([id, name], i) => (
                        <RosterRow
                          key={id}
                          name={formatStudentName(name)}
                          muted
                        >
                          {
                            actionMenu(
                              id,
                              formatStudentName(name),
                              `not-started-${i + 1}`
                            ).note
                          }
                          {pauseButton(
                            id,
                            formatStudentName(name),
                            `not-started-${i + 1}`,
                            actionMenu(
                              id,
                              formatStudentName(name),
                              `not-started-${i + 1}`
                            ).doorResume
                          )}
                          {
                            actionMenu(
                              id,
                              formatStudentName(name),
                              `not-started-${i + 1}`
                            ).menu
                          }
                        </RosterRow>
                      ))
                    )}
                  </div>
                )}
                {openBucket === 'done' && (
                  <div
                    className="flex flex-col"
                    style={{ gap: 'min(6px, 1.5cqmin)' }}
                  >
                    {done.length === 0 ? (
                      <EmptyLine text="No students here yet." />
                    ) : (
                      done.map((s, i) => {
                        const open = expandedId === s.id;
                        return (
                          <RosterRow
                            key={s.id}
                            name={nameOf(s.id)}
                            expand={{
                              open,
                              onToggle: () =>
                                setExpandedId((cur) =>
                                  cur === s.id ? null : s.id
                                ),
                              anchor: tourFieldAttr(
                                'mini-app.submission-row',
                                'miniApp',
                                `row-${i + 1}`
                              ),
                            }}
                            below={
                              open ? (
                                <div
                                  className="max-h-60 overflow-auto border-t border-brand-gray-lightest"
                                  style={{
                                    padding:
                                      'min(8px, 2cqmin) min(10px, 2.5cqmin)',
                                  }}
                                >
                                  <SubmissionDetails value={s.payload} />
                                </div>
                              ) : undefined
                            }
                          >
                            <span
                              className="text-brand-gray-primary tabular-nums"
                              style={SMALL_TEXT}
                            >
                              {formatTime(s.submittedAt)}
                            </span>
                            {pauseButton(s.id, nameOf(s.id), `row-${i + 1}`)}
                          </RosterRow>
                        );
                      })
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
      {screen === 'home' && questionStats.length > 0 && (
        <div
          className="flex shrink-0 items-center justify-end border-t border-brand-gray-lightest"
          style={{ padding: 'min(10px, 2.5cqmin) min(12px, 3cqmin)' }}
        >
          <button
            type="button"
            onClick={() => setScreen('questions')}
            {...tourTypeAttr('mini-app.question-results', 'miniApp')}
            className="inline-flex items-center rounded-md border border-brand-gray-lighter bg-white font-sans font-semibold text-brand-gray-dark hover:border-brand-blue-light transition-colors"
            style={{
              gap: 'min(6px, 1.5cqmin)',
              padding: 'min(8px, 2cqmin) min(12px, 3cqmin)',
              fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            <BarChart3
              className="text-brand-blue-primary"
              aria-hidden
              style={ICON}
            />
            Question results
          </button>
        </div>
      )}
    </div>
  );
};

const EmptyLine: React.FC<{ text: string }> = ({ text }) => (
  <p
    className="text-brand-gray-primary text-center"
    style={{
      fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
      padding: 'min(8px, 2cqmin)',
    }}
  >
    {text}
  </p>
);
