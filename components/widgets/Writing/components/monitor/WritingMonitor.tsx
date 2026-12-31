import React, {
  Suspense,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import { Eye, NotebookPen } from 'lucide-react';
import type {
  WritingAssignmentRecord,
  WritingAssignmentSession,
  WritingResponse,
} from '@/types';
import { isPausedAlone, useStudentPause } from '@/hooks/useStudentPause';
import { useAuth } from '@/context/useAuth';
import { AuthContext } from '@/context/AuthContextValue';
import { QUIZ_LIVE_VIEW_FEATURE } from '@/utils/quizLiveView';
import { useDashboard } from '@/context/useDashboard';
import { useWritingMonitor } from '@/hooks/useWritingMonitor';
import {
  useAssignmentPseudonymsMulti,
  type StudentName,
} from '@/hooks/useAssignmentPseudonyms';
import { useServerNow } from '@/hooks/useServerNow';
import {
  EXTEND_MS,
  usePeriodAccess,
  type PeriodAccessPatch,
} from '@/hooks/usePeriodAccess';
import { usePeriodRunner } from '@/hooks/usePeriodRunner';
import { updateWritingSession } from '@/hooks/useWritingAssignmentSessions';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { StudentNamesList } from '@/components/widgets/QuizWidget/components/monitor/StudentNamesList';
import {
  StatusBuckets,
  type BucketKey,
} from '@/components/widgets/QuizWidget/components/monitor/StatusBuckets';
import {
  MonitorHeader,
  type MonitorHeaderStatus,
} from '@/components/widgets/QuizWidget/components/monitor/MonitorHeader';
import {
  ClassPicker,
  PeriodBar,
  type PeriodBarProps,
} from '@/components/widgets/QuizWidget/components/monitor/PeriodBar';
import {
  RosterIdleChip,
  RosterPauseButton,
  RosterDoorNote,
  RosterRow,
  RosterRowMenu,
  type RosterMenuItem,
  ToggleChip,
} from '@/components/widgets/QuizWidget/components/monitor/RosterParts';
import { useDialog } from '@/context/useDialog';
import { getServerNow } from '@/utils/serverTime';
import { returnWriting } from '@/hooks/useWritingResults';
import {
  needsLetInToResume,
  resumePassUntil,
} from '@/utils/perClassConversion';
import {
  doorClosedFor,
  doorNote,
  STUDENT_ROW_ACTION_LABEL,
  studentRowAction,
  type StudentRowAction,
} from '@/utils/studentRowAction';
import { rawClassId } from '@/functions/src/shared/districtClassId';
import { rawClassIdSet } from '@/utils/districtClassMatch';
import { hasPeriodAccess } from '@/utils/periodAccess';
import {
  buildWritingMonitorRows,
  countWritingBuckets,
  type WritingMonitorRow,
} from '@/utils/writingMonitor';
import { formatAwayDuration } from '@/utils/tabAwayLimit';
import { studentTargetRefKey } from '@/utils/studentTargetRef';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import { logError } from '@/utils/logError';
import { peerStudentList, type PeerGroup } from '@/utils/writingPeerReview';
import { PeerPairingModal } from '../peerReview/PeerPairingModal';
import { markPreviewUsed } from '@/utils/previewUsage';
import { Spinner } from '@/components/common/Spinner';
import {
  namedSupportMark,
  type SupportActors,
} from '@/functions/src/shared/supportStaff';
import { SMALL_TEXT } from '@/components/widgets/QuizWidget/components/results/resultsStyles';
import { lazyNamed } from '@/utils/lazyNamed';

const WatchPanel = lazyNamed(
  () => import('./WritingLiveViewPanel'),
  'WritingLiveViewPanel'
);

const TYPE = 'writing';
const PEER_FEATURE = 'writing-peer-review';
const PEER_ACCESS_WORD = {
  view: 'View only',
  comment: 'Comment only',
  edit: 'Edit',
} as const;
const setPeerReview = httpsCallable<Record<string, unknown>, unknown>(
  functions,
  'setWritingPeerReviewV1'
);
const BUCKET_LABELS: Partial<Record<BucketKey, string>> = {
  done: 'Submitted',
};

export type WritingPeriodBar = Pick<
  PeriodBarProps,
  'periodAccess' | 'onStart' | 'onPause' | 'onExtend' | 'extendMs' | 'dueAt'
>;

export const WritingMonitor: React.FC<{
  sessionId: string;
  record: WritingAssignmentRecord | undefined;
  showWordCounts?: boolean;
  onShowWordCounts?: (on: boolean) => void;
  onBack: () => void;
  initialClass?: string | null;
}> = ({
  sessionId,
  record,
  showWordCounts,
  onShowWordCounts,
  onBack,
  initialClass,
}) => {
  const { orgId } = useAuth();
  const { session, responses, loading, missing, seenAt } =
    useWritingMonitor(sessionId);
  const [classId, setClassId] = useState(initialClass ?? '');
  const classIds = useMemo(
    () => session?.classIds ?? record?.classIds ?? [],
    [session?.classIds, record?.classIds]
  );
  const legacyPicked =
    record?.targetMode === 'students' ? record.targetStudents : undefined;
  const all = useAssignmentPseudonymsMulti(
    sessionId,
    classIds,
    orgId,
    legacyPicked
  );
  const targetStudents = record?.targetStudents;
  const narrowedIds = record?.studentTargetClassIds;
  const targeted = useMemo(
    () =>
      targetStudents?.length
        ? new Set(targetStudents.map(studentTargetRefKey))
        : null,
    [targetStudents]
  );
  const narrowed = useMemo(
    () =>
      rawClassIdSet(
        (legacyPicked ? classIds : targeted ? narrowedIds : null) ?? [],
        orgId
      ),
    [legacyPicked, classIds, targeted, narrowedIds, orgId]
  );
  const picked = useMemo(
    () => (classId ? [classId] : classIds),
    [classId, classIds]
  );
  const wholePicked = useMemo(
    () => picked.filter((id) => !narrowed.has(rawClassId(id, orgId))),
    [picked, narrowed, orgId]
  );
  const narrowedPicked = useMemo(
    () => picked.filter((id) => narrowed.has(rawClassId(id, orgId))),
    [picked, narrowed, orgId]
  );
  const whole = useAssignmentPseudonymsMulti(sessionId, wholePicked, orgId);
  const part = useAssignmentPseudonymsMulti(
    sessionId,
    narrowedPicked,
    orgId,
    legacyPicked
  );
  const excluded = useMemo(
    () => new Set((record?.excludedTargets ?? []).map(studentTargetRefKey)),
    [record?.excludedTargets]
  );
  const rosterKnown =
    !!record && !whole.loading && !part.loading && !(classId && legacyPicked);
  const rosterUids = useMemo(() => {
    const out: string[] = [];
    if (!rosterKnown) return out;
    for (const uid of whole.byStudentUid.keys()) {
      if (whole.formerStudentUids?.has(uid)) continue;
      const ref = whole.targetRefKeyByStudentUid.get(uid);
      if (!ref || !excluded.has(ref)) out.push(uid);
    }
    for (const uid of part.byStudentUid.keys()) {
      const ref = part.targetRefKeyByStudentUid.get(uid);
      if (ref && targeted?.has(ref) && !excluded.has(ref)) out.push(uid);
    }
    return out;
  }, [
    rosterKnown,
    whole.byStudentUid,
    whole.formerStudentUids,
    whole.targetRefKeyByStudentUid,
    part.byStudentUid,
    part.targetRefKeyByStudentUid,
    targeted,
    excluded,
  ]);
  const { rosters, addToast } = useDashboard();
  const perPeriod = hasPeriodAccess(record);
  const commit = useCallback(
    (patch: PeriodAccessPatch) => updateWritingSession({ sessionId, ...patch }),
    [sessionId]
  );
  const periods = usePeriodAccess(
    perPeriod ? (record ?? null) : null,
    {
      sessionCollection: 'writing_assignment_sessions',
      assignmentCollection: 'writing_assignment_records',
      refreshIdle: false,
      commit,
    },
    rosters
  );
  const runPeriod = usePeriodRunner('WritingMonitor.periodAccess');
  const handlePause = useStudentPause({
    sessionCollection: 'writing_assignment_sessions',
    session,
    commit,
    letIn: perPeriod ? periods.letIn : undefined,
    logTag: 'WritingMonitor',
  });
  const periodBar: WritingPeriodBar | null =
    perPeriod && record?.periodAccess && session?.status !== 'ended'
      ? {
          periodAccess: record.periodAccess,
          onStart: (key) => runPeriod(() => periods.startPeriod(key)),
          onPause: (key) => runPeriod(() => periods.pausePeriod(key)),
          onExtend: (key, by) => runPeriod(() => periods.extendPeriod(key, by)),
          extendMs: EXTEND_MS,
          dueAt: typeof record.dueAt === 'number' ? record.dueAt : null,
        }
      : null;
  const auth = useContext(AuthContext);
  const peerRunning =
    !!session?.peerReview && session.peerReview.endedAt == null;
  const canPeer =
    (auth?.canAccessFeature?.(PEER_FEATURE) === true || peerRunning) &&
    session?.status === 'active' &&
    auth?.user?.uid === session.teacherUid;
  const pauseOn =
    auth?.canAccessFeature?.('student-let-in') === true &&
    session?.status === 'active' &&
    auth?.user?.uid === session.teacherUid;
  const { showConfirm } = useDialog();
  const handleRowAction = async (
    row: WritingMonitorRow,
    action: StudentRowAction
  ) => {
    if (action === 'let-in' || action === 'reopen') {
      await runPeriod(() =>
        periods.letIn(row.key, resumePassUntil(getServerNow()))
      );
      return;
    }
    if (action !== 'unsubmit' || !session) return;
    const ok = await showConfirm(
      'This student will be able to change their writing and submit again.',
      { title: 'Unsubmit writing?', confirmLabel: 'Unsubmit' }
    );
    if (!ok) return;
    try {
      await returnWriting({ sessionId, studentUid: row.key }, true);
      const now = getServerNow();
      if (
        perPeriod &&
        needsLetInToResume(session, row.response?.classId, row.key, now)
      )
        await periods.letIn(row.key, resumePassUntil(now));
      addToast(`Unsubmitted ${row.name}.`, 'success');
    } catch (err) {
      logError('WritingMonitor.rowAction', err);
      addToast('Could not unsubmit the writing. Try again.', 'error');
    }
  };
  const [peerOpen, setPeerOpen] = useState(false);
  const peerStudents = useMemo(() => {
    const started = new Map(responses.map((r) => [r.studentUid, r.classId]));
    return peerStudentList(
      rosterUids,
      all.byStudentUid,
      (uid) => started.get(uid) ?? all.classIdByStudentUid?.get(uid)
    );
  }, [rosterUids, responses, all.byStudentUid, all.classIdByStudentUid]);
  const peerGroups = useMemo<PeerGroup[]>(
    () => (record?.peerGroups ?? []).map((g) => g.members),
    [record?.peerGroups]
  );
  const savePeer = async (
    patch: Record<string, unknown>,
    what: string
  ): Promise<boolean> => {
    try {
      await setPeerReview({ sessionId, ...patch });
      return true;
    } catch (err) {
      logError(`WritingMonitor.peerReview.${what}`, err);
      return false;
    }
  };
  const peerControl = canPeer ? (
    <div
      className="flex flex-wrap items-center"
      style={{ gap: 'min(6px, 1.5cqmin)' }}
    >
      <ToggleChip
        label={
          peerRunning && session?.peerReview
            ? `Peer review: ${PEER_ACCESS_WORD[session.peerReview.access]}`
            : 'Peer review'
        }
        anchor={tourTypeAttr('writing-monitor.peer-review', TYPE)}
        on={peerRunning}
        onToggle={() => setPeerOpen(true)}
      />
      {peerOpen && session && (
        <PeerPairingModal
          isOpen
          onClose={() => setPeerOpen(false)}
          students={peerStudents}
          initialGroups={peerGroups}
          initialAccess={session.peerReview?.access ?? 'comment'}
          running={peerRunning}
          onSave={(groups, access) => {
            const shown = new Set(peerStudents.map((p) => p.uid));
            const kept = peerGroups.filter((g) =>
              g.every((u) => !shown.has(u))
            );
            return savePeer({ access, groups: [...kept, ...groups] }, 'save');
          }}
          onEnd={() => savePeer({ end: true }, 'end')}
        />
      )}
    </div>
  ) : null;
  return (
    <WritingMonitorView
      session={session}
      peerControl={peerControl}
      periodBar={periodBar}
      showWordCounts={showWordCounts}
      onShowWordCounts={onShowWordCounts}
      fallbackTitle={record?.title}
      fallbackClasses={{
        classIds,
        periodNames: record?.periodNames ?? [],
      }}
      responses={responses}
      supportActors={record?.supportActors}
      names={all.byStudentUid}
      rosterUids={rosterUids}
      seenAt={seenAt}
      loading={loading}
      missing={missing}
      classId={classId}
      onClassChange={setClassId}
      onBack={onBack}
      onRowAction={
        pauseOn ? (row, action) => void handleRowAction(row, action) : undefined
      }
      canLetIn={perPeriod}
      onPause={
        pauseOn
          ? (row, paused) =>
              void handlePause(row.key, paused, row.response?.classId ?? null)
          : undefined
      }
    />
  );
};

export const WritingMonitorView: React.FC<{
  session: WritingAssignmentSession | null;
  peerControl?: React.ReactNode;
  periodBar?: WritingPeriodBar | null;
  showWordCounts?: boolean;
  onShowWordCounts?: (on: boolean) => void;
  fallbackTitle?: string;
  fallbackClasses: { classIds: string[]; periodNames: string[] };
  responses: WritingResponse[];
  supportActors?: SupportActors;
  names: Map<string, StudentName>;
  rosterUids: string[];
  seenAt?: Record<string, number>;
  loading: boolean;
  missing: boolean;
  classId: string;
  onClassChange: (classId: string) => void;
  onBack: () => void;
  onPause?: (row: WritingMonitorRow, paused: boolean) => void;
  onRowAction?: (row: WritingMonitorRow, action: StudentRowAction) => void;
  canLetIn?: boolean;
}> = ({
  session,
  onRowAction,
  canLetIn = false,
  periodBar = null,
  showWordCounts = false,
  onShowWordCounts,
  fallbackTitle,
  fallbackClasses,
  responses,
  supportActors,
  names,
  rosterUids,
  seenAt,
  loading,
  missing,
  classId,
  onClassChange,
  onBack,
  peerControl,
  onPause,
}) => {
  const now = useServerNow(15_000);
  const [openBucket, setOpenBucket] = useState<BucketKey | null>(null);
  const [watching, setWatching] = useState<string | null>(null);
  const auth = useContext(AuthContext);
  const canLiveView =
    auth?.canAccessFeature?.(QUIZ_LIVE_VIEW_FEATURE) === true &&
    !!session?.teacherUid &&
    auth.user?.uid === session.teacherUid;
  const classIds = session?.classIds ?? fallbackClasses.classIds;
  const periodNames = session?.periodNames ?? fallbackClasses.periodNames;
  const classLabel = (id: string): string =>
    periodNames[classIds.indexOf(id)] || 'Class';

  const rows = useMemo(
    () =>
      buildWritingMonitorRows({
        responses,
        names,
        rosterUids,
        classId,
        now,
        seenAt,
      }),
    [responses, names, rosterUids, classId, now, seenAt]
  );
  const counts = countWritingBuckets(rows);
  const idleCount = rows.filter((r) => r.idleMs != null).length;
  const watchable = rows.filter(
    (r) => r.response && (r.status === 'draft' || r.status === 'revising')
  );
  const title = (session?.title ?? fallbackTitle ?? '') || 'Writing assignment';

  const status: MonitorHeaderStatus =
    session?.status === 'ended'
      ? 'ended'
      : periodBar &&
          Object.values(periodBar.periodAccess).every((p) => p.state !== 'open')
        ? 'paused'
        : 'live';

  const periodControls = periodBar ? (
    <PeriodBar
      {...periodBar}
      selected={classId}
      onSelect={onClassChange}
      anchors={{
        select: tourTypeAttr('writing-monitor.class-picker', TYPE),
        start: tourTypeAttr('writing-monitor.period-start', TYPE),
        pause: tourTypeAttr('writing-monitor.period-pause', TYPE),
        moreTime: tourTypeAttr('writing-monitor.period-more-time', TYPE),
        extend: tourTypeAttr('writing-monitor.period-extend', TYPE),
      }}
    />
  ) : classIds.length > 1 ? (
    <ClassPicker
      names={classIds}
      labelFor={classLabel}
      selected={classId}
      onSelect={onClassChange}
      status={session?.status === 'ended' ? 'ended' : 'active'}
      selectAnchor={tourTypeAttr('writing-monitor.class-picker', TYPE)}
    />
  ) : null;

  const body = (() => {
    if (loading)
      return (
        <div className="flex flex-1 items-center justify-center">
          <Spinner
            size="ml"
            label="Loading"
            style={{ width: 'min(28px, 8cqmin)', height: 'min(28px, 8cqmin)' }}
            className="text-brand-gray-light"
          />
        </div>
      );
    if (missing || !session)
      return (
        <ScaledEmptyState
          icon={NotebookPen}
          title="This assignment is gone"
          subtitle="It may have been deleted."
        />
      );
    return (
      <div
        className="flex-1 overflow-y-auto"
        style={{
          padding: 'min(12px, 3cqmin)',
          paddingBottom: 'min(24px, 6cqmin)',
        }}
      >
        <div className="flex flex-col" style={{ gap: 'min(10px, 2.5cqmin)' }}>
          {periodControls && (
            <div
              className="border-b border-brand-gray-lightest"
              style={{ paddingBottom: 'min(10px, 2.5cqmin)' }}
            >
              {periodControls}
            </div>
          )}
          <StatusBuckets
            counts={counts}
            handCount={0}
            idleCount={idleCount}
            openBucket={openBucket}
            onToggle={(key) =>
              setOpenBucket((prev) => (prev === key ? null : key))
            }
            anchor={(key) =>
              tourFieldAttr('writing-monitor.status-bucket', TYPE, key)
            }
            labels={BUCKET_LABELS}
          />
          {peerControl}
          {openBucket && onShowWordCounts && (
            <div
              className="flex flex-wrap items-center"
              style={{ gap: 'min(6px, 1.5cqmin)' }}
            >
              <ToggleChip
                label="Word counts"
                anchor={tourTypeAttr('writing-monitor.word-counts', TYPE)}
                on={showWordCounts}
                onToggle={() => onShowWordCounts(!showWordCounts)}
              />
            </div>
          )}
          {openBucket && (
            <WritingRosterList
              session={session}
              supportActors={supportActors}
              onPause={onPause}
              onRowAction={onRowAction}
              actionFor={(row) =>
                writingRowAction(row, session, now, canLetIn, classId)
              }
              showWordCounts={showWordCounts}
              rows={rows.filter((r) => r.bucket === openBucket)}
              watchable={watchable}
              onLiveView={
                canLiveView
                  ? (uid) => {
                      markPreviewUsed('quiz-live-view');
                      setWatching(uid);
                    }
                  : undefined
              }
            />
          )}
          {!openBucket && (
            <StudentNamesList rows={rows} labels={BUCKET_LABELS} />
          )}
        </div>
      </div>
    );
  })();

  return (
    <div className="h-full w-full flex flex-col bg-white text-brand-gray-dark relative">
      <MonitorHeader
        title={title}
        status={status}
        accent={LIBRARY_HEADER_ACCENTS.writing}
        onBack={onBack}
        backAnchor={tourTypeAttr('writing-monitor.back', TYPE)}
      />
      {body}
      {session && canLiveView && watching && (
        <Suspense fallback={null}>
          <WatchPanel
            session={session}
            students={watchable.filter(
              (r) =>
                r.bucket ===
                (watchable.find((o) => o.key === watching)?.bucket ??
                  'inProgress')
            )}
            studentKey={watching}
            onSelect={setWatching}
            onClose={() => setWatching(null)}
          />
        </Suspense>
      )}
    </div>
  );
};

const WritingRosterList: React.FC<{
  session: WritingAssignmentSession | null;
  rows: WritingMonitorRow[];
  supportActors?: SupportActors;
  watchable: WritingMonitorRow[];
  onLiveView?: (key: string) => void;
  onPause?: (row: WritingMonitorRow, paused: boolean) => void;
  onRowAction?: (row: WritingMonitorRow, action: StudentRowAction) => void;
  actionFor: (row: WritingMonitorRow) => {
    action: StudentRowAction | null;
    note: string | null;
  };
  showWordCounts: boolean;
}> = ({
  session,
  rows,
  supportActors,
  watchable,
  onLiveView,
  onPause,
  onRowAction,
  actionFor,
  showWordCounts,
}) => {
  if (rows.length === 0)
    return (
      <p
        className="text-center font-sans text-brand-gray-primary"
        style={{
          fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
          padding: 'min(12px, 3cqmin)',
        }}
      >
        No students here.
      </p>
    );
  return (
    <div className="flex flex-col" style={{ gap: 'min(6px, 1.5cqmin)' }}>
      {rows.map((row, index) => {
        const canWatch =
          !!onLiveView && watchable.some((w) => w.key === row.key);
        const act = onRowAction ? actionFor(row) : { action: null, note: null };
        const pauseShown =
          !!onPause && (row.status === 'draft' || row.status === 'revising');
        const doorResume = pauseShown && act.action === 'let-in';
        const pausedNow = isPausedAlone(session, row.key) || doorResume;
        return (
          <RosterRow
            key={row.key}
            name={row.name}
            muted={!row.response}
            onOpen={
              canWatch
                ? {
                    onClick: () => onLiveView?.(row.key),
                    title: 'Live view',
                    anchor: tourFieldAttr(
                      'writing-monitor.student-name',
                      TYPE,
                      `row-${index + 1}`
                    ),
                  }
                : undefined
            }
          >
            {row.status === 'revising' && (
              <span
                className="font-sans text-brand-gray-primary"
                style={SMALL_TEXT}
              >
                Revising
              </span>
            )}
            {row.status === 'returned' && (
              <span
                className="font-sans text-brand-gray-primary"
                style={SMALL_TEXT}
              >
                Returned
              </span>
            )}
            {row.idleMs != null && (
              <RosterIdleChip minutes={Math.floor(row.idleMs / 60_000)} />
            )}
            {row.awayCount > 0 && (
              <span
                className="font-sans tabular-nums text-amber-700"
                title={`Left the page ${row.awayCount} time${row.awayCount === 1 ? '' : 's'}`}
                style={SMALL_TEXT}
              >
                Away {formatAwayDuration(row.awayMs)}
              </span>
            )}
            {showWordCounts && row.bucket !== 'notStarted' && (
              <span
                className="font-sans tabular-nums text-brand-gray-primary"
                style={SMALL_TEXT}
              >
                {row.wordCount} {row.wordCount === 1 ? 'word' : 'words'}
              </span>
            )}
            {act.note && <RosterDoorNote text={act.note} />}
            {onPause &&
              (row.status === 'draft' || row.status === 'revising') && (
                <RosterPauseButton
                  name={row.name}
                  paused={pausedNow}
                  onToggle={() => onPause(row, !pausedNow)}
                  anchor={
                    pausedNow
                      ? tourFieldAttr(
                          'assignment-monitor.student-resume',
                          TYPE,
                          `row-${index + 1}`
                        )
                      : tourFieldAttr(
                          'assignment-monitor.student-pause',
                          TYPE,
                          `row-${index + 1}`
                        )
                  }
                />
              )}
            {canWatch && (
              <button
                type="button"
                {...tourFieldAttr(
                  'writing-monitor.live-view',
                  TYPE,
                  `row-${index + 1}`
                )}
                onClick={() => onLiveView?.(row.key)}
                title="Live view"
                aria-label={`Live view of ${row.name}`}
                className="touch-target-expand relative inline-flex shrink-0 items-center rounded-md text-brand-blue-primary hover:bg-brand-blue-lighter"
                style={{ padding: 'min(3px, 1cqmin)' }}
              >
                <Eye
                  aria-hidden
                  style={{
                    width: 'min(14px, 4.5cqmin)',
                    height: 'min(14px, 4.5cqmin)',
                  }}
                />
              </button>
            )}
            <RosterRowMenu
              ariaLabel={`Actions for ${row.name}`}
              triggerAnchor={tourFieldAttr(
                'assignment-monitor.row-actions',
                TYPE,
                `row-${index + 1}`
              )}
              items={rowMenuItems(
                row,
                onRowAction && !doorResume ? act.action : null,
                onRowAction,
                tourFieldAttr(
                  'assignment-monitor.student-action',
                  TYPE,
                  `row-${index + 1}`
                )
              )}
              supportMark={namedSupportMark(
                row.response?.supportAction,
                supportActors?.[row.key]
              )}
            />
          </RosterRow>
        );
      })}
    </div>
  );
};

const rowMenuItems = (
  row: WritingMonitorRow,
  action: StudentRowAction | null,
  onRowAction:
    ((row: WritingMonitorRow, action: StudentRowAction) => void) | undefined,
  tour: RosterMenuItem['tour']
): RosterMenuItem[] =>
  action && onRowAction
    ? [
        {
          label: STUDENT_ROW_ACTION_LABEL[action],
          tour,
          closes: true,
          onClick: () => onRowAction(row, action),
        },
      ]
    : [
        {
          label: 'No actions right now',
          disabled: true,
          tour,
          onClick: () => undefined,
        },
      ];

const writingRowAction = (
  row: WritingMonitorRow,
  session: WritingAssignmentSession | null,
  now: number,
  canLetIn: boolean,
  shownClassId: string
): { action: StudentRowAction | null; note: string | null } => {
  if (!session || session.status === 'ended')
    return { action: null, note: null };
  const submitted = row.status === 'turned-in' || row.status === 'returned';
  const classId = row.response?.classId ?? (shownClassId || null);
  const doorShut =
    !submitted &&
    !!classId &&
    needsLetInToResume(session, classId, row.key, now);
  const action = studentRowAction({
    submitted,
    focusLocked: false,
    doorShut,
    doorClosed:
      doorShut && doorClosedFor({ ...session }, row.key, classId, now),
    canUnlock: false,
    canUnsubmit: true,
    canLetIn,
  });
  return {
    action,
    note: doorShut ? doorNote({ ...session }, row.key, classId, now) : null,
  };
};
