import { useStudentPause } from '@/hooks/useStudentPause';
import React, { useMemo, useState } from 'react';
import {
  STUDENT_ROW_ACTION_LABEL,
  doorClosedFor,
  doorNote,
} from '@/utils/studentRowAction';
import type { FlashcardRowAction } from './flashcardRoster';
import { BarChart3 } from 'lucide-react';
import { staffResultsLabel } from '@/utils/staffAudience';
import type { FlashcardAssignment } from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useDialog } from '@/context/useDialog';
import {
  formatStudentName,
  useAssignmentPseudonymsMulti,
} from '@/hooks/useAssignmentPseudonyms';
import { useFlashcardResults } from '@/hooks/useFlashcardResults';
import { useMinuteClock } from '@/hooks/useMinuteClock';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { MonitorHeader } from '@/components/widgets/QuizWidget/components/monitor/MonitorHeader';
import { LaunchedBySubTag } from '@/components/common/sessionViews/LaunchedBySubTag';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { filterResultsByClass } from '@/utils/flashcardResults';
import { speakLanguageOf } from '@/config/pronunciationGroups';
import { EXTEND_MS, usePeriodAccess } from '@/hooks/usePeriodAccess';
import { useServerNow } from '@/hooks/useServerNow';
import { hasPeriodAccess, studentCanEnter } from '@/utils/periodAccess';
import { usePeriodRunner } from '@/hooks/usePeriodRunner';
import { tourTypeAttr } from '@/config/tourAnchors';
import {
  ClassPicker,
  PeriodBar,
} from '@/components/widgets/QuizWidget/components/monitor/PeriodBar';
import type { MonitorRosterPrefs } from '@/components/widgets/QuizWidget/components/monitor/rosterStyles';
import { logError } from '@/utils/logError';
import { flashcardClassVisibility } from '@/utils/flashcardResultsVisibility';
import type { StudentResultsActions } from '@/components/widgets/QuizWidget/components/results/studentResultsSelection';
import { canTryAgain } from '@/components/flashcards/checkAttempt';
import { FlashcardMonitor } from './FlashcardMonitor';
import {
  AssignmentPageViews,
  type AssignmentPageView,
} from '@/components/common/library/assigned/AssignmentPageViews';
import { FlashcardResultsScreen } from './FlashcardResultsScreen';
import { useSyncPlcFlashcardResult } from './useSyncPlcFlashcardResult';
import { lastFirst } from '@/utils/studentName';
import { getLocalIsoDate } from '@/utils/localDate';
import { notStartedStudents } from '@/components/widgets/QuizWidget/components/monitor/notStartedRows';
import { Spinner } from '@/components/common/Spinner';
import { confirmCloseAll } from '@/components/common/library/assigned/closeAll';
import { RunMakeUp } from '@/components/common/library/assigned/RunMakeUp';
import type { AssignmentLifecycle } from '@/hooks/useAssignmentClassActions';
import { FLASHCARD_CLASS_COLLECTIONS } from '../utils/flashcardClassLifecycle';

interface FlashcardResultsViewProps {
  assignment: FlashcardAssignment;
  onBack: () => void;
  syncPlcShare?: boolean;
  onEnd?: () => Promise<void>;
  monitorPrefs?: MonitorRosterPrefs;
  onUpdateMonitorPrefs?: (updates: Partial<MonitorRosterPrefs>) => void;
  screen?: 'monitor' | 'results';
  onEditSettings?: () => void;
  onScreen?: (screen: 'monitor' | 'results') => void;
  initialClass?: string | null;
  makeUpLifecycle?: AssignmentLifecycle;
}

export const FlashcardResultsView: React.FC<FlashcardResultsViewProps> = ({
  assignment,
  onBack,
  syncPlcShare = false,
  onEnd,
  monitorPrefs,
  onUpdateMonitorPrefs,
  screen = 'monitor',
  onEditSettings,
  onScreen,
  initialClass = null,
  makeUpLifecycle,
}) => {
  const { orgId, canAccessFeature } = useAuth();
  const { rosters, addToast } = useDashboard();
  const { showConfirm } = useDialog();
  const {
    session,
    results,
    loading,
    error,
    resetStudent,
    resolveFlag,
    setResultsOverride,
    unlockResults,
    unlockAttempt,
    clearHand,
  } = useFlashcardResults(assignment.sessionId);
  useSyncPlcFlashcardResult(
    assignment,
    session,
    results,
    syncPlcShare && !loading && !error && !session?.plcId
  );
  const [classFilters, setClassFilters] = useState<
    Record<'monitor' | 'results', string | null>
  >({
    monitor: screen === 'monitor' ? initialClass : null,
    results: initialClass,
  });
  const classFilter = classFilters[screen];
  const setClassFilter = (classId: string | null) =>
    setClassFilters((prev) => ({ ...prev, [screen]: classId }));
  const now = useMinuteClock();
  const perPeriod =
    !!session && hasPeriodAccess(session) && session.status !== 'ended';
  const periodActions = usePeriodAccess(
    perPeriod ? session : null,
    {
      sessionCollection: 'flashcard_sessions',
      assignmentCollection: 'flashcard_assignments',
      refreshIdle: false,
    },
    rosters
  );
  const runPeriod = usePeriodRunner('FlashcardResultsView.periodAccess');
  const periodNow = useServerNow(perPeriod ? 30_000 : null);
  const rowActionOn = canAccessFeature('student-let-in');
  const handlePause = useStudentPause({
    sessionCollection: 'flashcard_sessions',
    session,
    letIn: perPeriod ? periodActions.letIn : undefined,
    logTag: 'FlashcardResultsView',
  });
  const labelled = (run: () => void, label: string | null) =>
    Object.assign(run, label ? { label } : {});
  const letInFor = (studentUid: string): FlashcardRowAction | undefined => {
    const result = results.find((r) => r.studentUid === studentUid);
    if (!perPeriod || !result || typeof result.submittedAt === 'number')
      return undefined;
    if (
      studentCanEnter(
        session,
        result.classId ? [result.classId] : [],
        studentUid,
        periodNow
      )
    )
      return undefined;
    const note = rowActionOn
      ? doorNote({ ...session }, studentUid, result.classId, periodNow)
      : null;
    const closed = doorClosedFor(
      { ...session },
      studentUid,
      result.classId,
      periodNow
    );
    return labelled(
      Object.assign(
        () => void runPeriod(() => periodActions.letIn(studentUid)),
        note ? { note } : {},
        rowActionOn && !closed ? { resumes: true } : {}
      ),
      rowActionOn
        ? STUDENT_ROW_ACTION_LABEL[closed ? 'reopen' : 'let-in']
        : null
    );
  };

  const classIds = useMemo(
    () => session?.classIds ?? assignment.classIds ?? [],
    [assignment.classIds, session?.classIds]
  );
  const classLookup = useAssignmentPseudonymsMulti(
    assignment.sessionId,
    classIds,
    orgId
  );

  const { byStudentUid } = classLookup;

  const classLabels = useMemo(() => {
    const labels: Record<string, string> = {};
    for (const roster of rosters) {
      if (roster.classlinkClassId)
        labels[roster.classlinkClassId] = roster.name;
      if (roster.testClassId) labels[roster.testClassId] = roster.name;
    }
    return labels;
  }, [rosters]);

  const presentClassIds = useMemo(() => {
    const ids = new Set<string>();
    for (const result of results) if (result.classId) ids.add(result.classId);
    return [...ids].sort((a, b) =>
      (classLabels[a] ?? a).localeCompare(classLabels[b] ?? b)
    );
  }, [classLabels, results]);

  const activeFilter =
    classFilter &&
    (presentClassIds.includes(classFilter) ||
      (perPeriod && !!session?.periodAccess?.[classFilter]))
      ? classFilter
      : null;
  const visibleResults = useMemo(
    () => filterResultsByClass(results, activeFilter),
    [activeFilter, results]
  );

  const nameFor = useMemo(() => {
    const staffNames = new Map<string, string>();
    for (const result of results) {
      const label = staffResultsLabel(result);
      if (label) staffNames.set(result.studentUid, label);
    }
    return (studentUid: string): string =>
      staffNames.get(studentUid) ??
      (formatStudentName(byStudentUid.get(studentUid)) ||
        `Student ${studentUid.slice(0, 6)}`);
  }, [byStudentUid, results]);

  const sortNameFor = useMemo(
    () =>
      (studentUid: string): string => {
        return lastFirst(byStudentUid.get(studentUid)) || nameFor(studentUid);
      },
    [byStudentUid, nameFor]
  );
  const classLabelFor = useMemo(
    () =>
      (classId: string): string =>
        classLabels[classId] ?? classId,
    [classLabels]
  );

  const notStarted = useMemo(
    () =>
      session
        ? notStartedStudents({
            session: {
              rosterIds: session.rosterIds ?? assignment.rosterIds,
              classIds,
              periodNames: session.periodNames,
              individualTargeting: session.individualTargeting,
            },
            rosters,
            responses: results,
            targets: assignment,
            byStudentUid,
            targetRefKeyByStudentUid: classLookup.targetRefKeyByStudentUid,
            lookup: classLookup,
            nameFor,
            today: session.status === 'ended' ? '' : getLocalIsoDate(),
            orgId,
            inClass: (s) => !activeFilter || s.periodKey === activeFilter,
          })
        : undefined,
    [
      session,
      assignment,
      classIds,
      rosters,
      results,
      byStudentUid,
      classLookup,
      nameFor,
      orgId,
      activeFilter,
    ]
  );

  const testsByStudent = useMemo(() => {
    const map: Record<string, { at: number; count: number; score: number }[]> =
      {};
    for (const result of visibleResults)
      map[result.studentUid] = result.tests ?? [];
    return map;
  }, [visibleResults]);

  const handleRemove = async (studentUid: string): Promise<void> => {
    try {
      await resetStudent(studentUid);
    } catch (removeError) {
      logError('FlashcardResultsView.remove', removeError);
      addToast('Could not remove the student. Try again.', 'error');
    }
  };

  const handleUnlockAttempt = async (
    studentUid: string,
    action?: 'unlock' | 'unsubmit'
  ): Promise<void> => {
    const ok = await showConfirm(
      action === 'unsubmit'
        ? 'This student will be able to change their answers and submit again. Their score is cleared until they submit.'
        : action === 'unlock'
          ? 'This student will be able to continue their attempt. Their answers are saved.'
          : "Unlock this student's attempt so they can resume? Their answers are preserved.",
      action === 'unsubmit'
        ? { title: 'Unsubmit flashcards?', confirmLabel: 'Unsubmit' }
        : action === 'unlock'
          ? { title: 'Unlock flashcards?', confirmLabel: 'Unlock' }
          : {
              title: 'Unlock attempt?',
              variant: 'warning',
              confirmLabel: 'Unlock',
            }
    );
    if (!ok) return;
    try {
      await unlockAttempt(studentUid);
      addToast('Attempt unlocked.', 'success');
    } catch (unlockError) {
      logError('FlashcardResultsView.unlockAttempt', unlockError);
      addToast('Could not unlock the attempt. Try again.', 'error');
    }
  };

  const handleClearHand = (studentUid: string): void => {
    clearHand(studentUid).catch((handError: unknown) => {
      logError('FlashcardResultsView.clearHand', handError);
      addToast('Could not clear the hand. Try again.', 'error');
    });
  };

  const handleResolveFlag = async (
    studentUid: string,
    cardId: string,
    accept: boolean
  ): Promise<void> => {
    try {
      await resolveFlag(studentUid, cardId, accept);
      addToast(accept ? 'Answer accepted.' : 'Flag dismissed.', 'success');
    } catch (flagError) {
      addToast(
        flagError instanceof Error
          ? flagError.message
          : 'Flag could not be resolved.',
        'error'
      );
    }
  };

  const closeOffersMakeUp =
    !!makeUpLifecycle &&
    canAccessFeature('assignment-page') &&
    Object.keys(assignment.periodAccess ?? {}).length > 0;
  const [makingUp, setMakingUp] = useState(false);
  const handleCloseAll = async (onConfirmed: () => void): Promise<void> => {
    if (!onEnd) return;
    if (closeOffersMakeUp) return setMakingUp(true);
    const confirmed = await confirmCloseAll(showConfirm, assignment.setTitle);
    if (!confirmed) return;
    onConfirmed();
    try {
      await onEnd();
      addToast(`“${assignment.setTitle}” closed.`, 'success');
    } catch (endError) {
      addToast(
        endError instanceof Error
          ? endError.message
          : 'Assignment could not be closed.',
        'error'
      );
    }
  };

  const speakLanguage =
    session?.speak && canAccessFeature('flashcards-speak')
      ? speakLanguageOf(session.termLanguage)
      : null;

  const studentResultsActions = useMemo<StudentResultsActions>(
    () => ({
      publish: async (keys, visibility, expiresAt, protection) => {
        const submitted = new Set(
          results
            .filter((r) => typeof r.submittedAt === 'number')
            .map((r) => r.studentUid)
        );
        const shown = keys.filter((key) => submitted.has(key));
        await setResultsOverride(shown, {
          mode: 'shown',
          visibility,
          publishedAt: Date.now(),
          expiresAt,
          ...(protection ? { protection } : {}),
        });
        return {
          responsesUpdated: shown.length,
          skipped: keys.length - shown.length,
        };
      },
      hide: (keys) =>
        setResultsOverride(keys, { mode: 'hidden', publishedAt: Date.now() }),
      clear: (keys) => setResultsOverride(keys, null),
    }),
    [results, setResultsOverride]
  );

  if (loading)
    return (
      <div className="flex h-full items-center justify-center bg-white text-brand-gray-light">
        <Spinner
          size="ml"
          label="Loading results"
          style={{ width: 'min(24px, 6cqmin)', height: 'min(24px, 6cqmin)' }}
        />
      </div>
    );
  const pageViews = (current: AssignmentPageView) =>
    onScreen && session?.kind === 'check' ? (
      <AssignmentPageViews
        view={current}
        onView={(next) => {
          if (next === current) return;
          onScreen(next === 'students' ? 'monitor' : 'results');
        }}
        tourWidgetType="flashcards"
      />
    ) : undefined;
  if (!error && session && session.kind === 'check' && screen === 'results') {
    const launchedBy = assignment.launchedBy ? (
      <LaunchedBySubTag
        launchedBy={assignment.launchedBy}
        at={assignment.createdAt}
      />
    ) : null;
    return (
      <FlashcardResultsScreen
        assignment={assignment}
        session={session}
        results={visibleResults}
        nameFor={nameFor}
        sortNameFor={sortNameFor}
        classLabelFor={classLabelFor}
        exportNames={byStudentUid}
        speakLanguage={speakLanguage}
        onBack={onBack}
        classControls={
          presentClassIds.length > 1 ? (
            <ClassPicker
              names={presentClassIds}
              labelFor={classLabelFor}
              selected={activeFilter ?? ''}
              onSelect={(id) => setClassFilter(id || null)}
              status={
                session.status === 'ended' || assignment.status === 'ended'
                  ? 'ended'
                  : 'active'
              }
              periodAccess={session.periodAccess}
              selectAnchor={tourTypeAttr(
                'flashcards.class-picker',
                'flashcards'
              )}
            />
          ) : null
        }
        launchedBy={launchedBy}
        pageViews={pageViews('results')}
        addToast={addToast}
        studentResultsActions={studentResultsActions}
        onUnlockResults={unlockResults}
        classVisibility={flashcardClassVisibility(
          session.scoreVisibility ?? assignment.scoreVisibility
        )}
      />
    );
  }
  if (!error && session) {
    const classControls =
      perPeriod && session.periodAccess ? (
        <PeriodBar
          periodAccess={session.periodAccess}
          selected={activeFilter ?? ''}
          onSelect={(key) => setClassFilter(key || null)}
          onStart={(key) => runPeriod(() => periodActions.startPeriod(key))}
          onPause={(key) => runPeriod(() => periodActions.pausePeriod(key))}
          onExtend={(key, by) =>
            runPeriod(() => periodActions.extendPeriod(key, by))
          }
          extendMs={EXTEND_MS}
          anchors={{
            select: tourTypeAttr('flashcards.class-picker', 'flashcards'),
            start: tourTypeAttr('flashcards.period-start', 'flashcards'),
            pause: tourTypeAttr('flashcards.period-pause', 'flashcards'),
            moreTime: tourTypeAttr('flashcards.period-more-time', 'flashcards'),
            extend: tourTypeAttr('flashcards.period-extend', 'flashcards'),
          }}
        />
      ) : presentClassIds.length > 1 ? (
        <ClassPicker
          names={presentClassIds}
          labelFor={(id) => classLabels[id] ?? id}
          selected={activeFilter ?? ''}
          onSelect={(id) => setClassFilter(id || null)}
          status={
            session.status === 'ended' || assignment.status === 'ended'
              ? 'ended'
              : 'active'
          }
          selectAnchor={tourTypeAttr('flashcards.class-picker', 'flashcards')}
        />
      ) : null;
    return (
      <>
        <FlashcardMonitor
          assignment={assignment}
          session={session}
          results={visibleResults}
          notStarted={notStarted}
          tests={testsByStudent}
          nameFor={nameFor}
          sortNameFor={(uid) => lastFirst(byStudentUid.get(uid)) || undefined}
          now={now}
          speakLanguage={speakLanguage}
          onBack={onBack}
          onResetStudent={(uid) => void handleRemove(uid)}
          unlockFor={(uid) =>
            results.some((r) => r.studentUid === uid && r.resultsLockedOut)
              ? () =>
                  void unlockResults(uid)
                    .then(() => addToast('Results unlocked.', 'success'))
                    .catch((unlockError: unknown) => {
                      logError(
                        'FlashcardResultsView.unlockResults',
                        unlockError
                      );
                      addToast('Could not unlock results. Try again.', 'error');
                    })
              : undefined
          }
          unlockAttemptFor={(uid) => {
            const r = results.find((x) => x.studentUid === uid);
            return session.rules &&
              typeof r?.submittedAt === 'number' &&
              (r.forcedSubmit === 'tab' || !canTryAgain(session, r))
              ? rowActionOn
                ? labelled(
                    () =>
                      void handleUnlockAttempt(
                        uid,
                        r.forcedSubmit === 'tab' ? 'unlock' : 'unsubmit'
                      ),
                    STUDENT_ROW_ACTION_LABEL[
                      r.forcedSubmit === 'tab' ? 'unlock' : 'unsubmit'
                    ]
                  )
                : () => void handleUnlockAttempt(uid)
              : undefined;
          }}
          onClearHand={handleClearHand}
          prefs={monitorPrefs}
          onUpdatePrefs={onUpdateMonitorPrefs}
          onResolveFlag={handleResolveFlag}
          letInFor={letInFor}
          onPause={
            rowActionOn && session.status !== 'ended'
              ? (uid, paused) =>
                  void handlePause(
                    uid,
                    paused,
                    results.find((r) => r.studentUid === uid)?.classId
                  )
              : undefined
          }
          onEnd={onEnd ? handleCloseAll : undefined}
          onEditSettings={
            session.status !== 'ended' ? onEditSettings : undefined
          }
          classControls={classControls}
          pageViews={pageViews('students')}
          launchedBy={
            assignment.launchedBy ? (
              <LaunchedBySubTag
                launchedBy={assignment.launchedBy}
                at={assignment.createdAt}
              />
            ) : null
          }
        />
        {makingUp && makeUpLifecycle && (
          <RunMakeUp
            kind="flashcards"
            run={assignment}
            title={assignment.setTitle || 'Untitled set'}
            accent={LIBRARY_HEADER_ACCENTS.flashcards}
            classKey={null}
            collections={FLASHCARD_CLASS_COLLECTIONS}
            lifecycle={makeUpLifecycle}
            rosters={rosters}
            onDone={(closed) => {
              setMakingUp(false);
              if (closed)
                addToast(`“${assignment.setTitle}” closed.`, 'success');
            }}
          />
        )}
      </>
    );
  }

  return (
    <div className="flex h-full flex-col bg-slate-50">
      <MonitorHeader
        onBack={onBack}
        backAnchor={tourTypeAttr('flashcards.results-back', 'flashcards')}
        status="ended"
        label="Results"
        accent={LIBRARY_HEADER_ACCENTS.flashcards}
        title={assignment.setTitle || 'Untitled set'}
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ScaledEmptyState
          icon={BarChart3}
          title="Results are unavailable"
          subtitle={error ?? 'This assignment no longer exists.'}
          titleClassName="text-slate-800"
          subtitleClassName="text-slate-500"
        />
      </div>
    </div>
  );
};
