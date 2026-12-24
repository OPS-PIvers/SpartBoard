import { useQuizRuleGates } from '@/components/common/library/assignStepper/QuizRuleStepGates';
import { videoSettings } from '@/components/common/library/assigned/assignmentSettings';
import { heldOf } from '@/utils/assignedStatus';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { RunMakeUp } from '@/components/common/library/assigned/RunMakeUp';
import { ShareViewCount } from '@/components/common/library/ShareViewCount';
import { AssignedHeldStudents } from '@/components/common/library/assigned/HeldStudents';
import { scoresShown } from '@/utils/assignedStatus';
import React, { useEffect, useMemo, useState } from 'react';
import { doc, FieldPath, updateDoc, writeBatch } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import type { ClassRoster, VideoActivityAssignment } from '@/types';
import {
  AssignedLeftOpenFlag,
  AssignedList,
  AssignedReopenDialog,
  AssignedRow,
  assignedMenu,
  classBellText,
  closeText,
  useAssignedBulkOps,
  type ClassActionKind,
  mainActionLabel,
} from '@/components/common/library/assigned';
import { AssignedSplitTab } from '@/components/common/library/assigned/AssignedSplitTab';
import { AssignedSplitRows } from '@/components/common/library/assigned/AssignedSplitRows';
import type { LibraryMenuAction } from '@/components/common/library/types';
import { todaysBell } from '@/hooks/usePeriodAccess';
import { usePeriodRunner } from '@/hooks/usePeriodRunner';
import { useAssignmentClassActions } from '@/hooks/useAssignmentClassActions';
import {
  deriveAssignedStatus,
  type AssignedClass,
  type AssignedStatus,
} from '@/utils/assignedStatus';
import { videoActivityAssignedInput } from '@/utils/assignedAdapters';
import {
  videoAssignmentTitles,
  videoClassLine,
} from '@/utils/gradebook/gradebookModel';
import type { EpochWindow } from '@/utils/periodPlan';
import {
  assignedClassSizes,
  pickedStudents,
  type PickedStudents,
} from '@/utils/assignedStudents';
import { logError } from '@/utils/logError';
import { runClassIds } from '@/utils/resolveAssignmentTargets';
import {
  LIVE_PAUSE_REASON,
  LIVE_REOPEN_REASON,
  VIDEO_ACTIVITY_CLASS_COLLECTIONS,
  type VideoActivityLifecycle,
} from '../videoActivityLifecycle';
import {
  closedSingleLine,
  isLive,
  useVideoAssignedCounts,
  wantsLiveData,
  type MarkedAssignment,
} from './vaAssignedCounts';
import { finalizeRunVideoResponses } from '../videoClassTurnIn';
import { END_TURN_IN_DELAY_MS } from '@/utils/quizFinalizeOpenResponses';
import {
  AssignedCountsRequest,
  useAskedCounts,
} from '@/components/common/library/assigned/assignedCounts';

export interface VideoActivityAssignedHandlers {
  onMonitor: (a: VideoActivityAssignment, classKey?: string | null) => void;
  onResults: (a: VideoActivityAssignment, classKey?: string | null) => void;
  onPublish?: (a: VideoActivityAssignment) => void;
  onCopyLink?: (a: VideoActivityAssignment) => void;
  menu: (a: VideoActivityAssignment) => LibraryMenuAction[];
}

interface VideoActivityAssignedTabProps extends VideoActivityAssignedHandlers {
  assignments: VideoActivityAssignment[];
  loading: boolean;
  rosters: ClassRoster[];
  lifecycle: VideoActivityLifecycle;
  pinnedId?: string | null;
  emptyTitle: string;
  emptySub: string;
  onBulkDelete?: (assignments: VideoActivityAssignment[]) => Promise<number>;
  onBulkPublish?: (
    assignments: VideoActivityAssignment[]
  ) => void | Promise<boolean>;
  split?: boolean;
}

const TICK_MS = 30_000;
const PIN_MS = 15 * 60_000;
const COLLECTIONS = VIDEO_ACTIVITY_CLASS_COLLECTIONS;
const LIVE_REASONS = new Set([LIVE_PAUSE_REASON, LIVE_REOPEN_REASON]);

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(t);
  }, []);
  return now;
}

interface RowModel {
  id: string;
  status: AssignedStatus;
  assignment: MarkedAssignment;
  needsGrading: number | null;
  bells: Record<string, EpochWindow | null>;
  owesTurnIn: boolean;
  viewOnly: boolean;
  published: boolean;
  inProgress: boolean;
  picked: PickedStudents | null;
  closes: string | null;
}

export const VideoActivityAssignedTab: React.FC<
  VideoActivityAssignedTabProps
> = ({
  assignments,
  loading,
  rosters,
  lifecycle,
  pinnedId,
  emptyTitle,
  emptySub,
  onBulkDelete,
  onBulkPublish,
  split,
  ...handlers
}) => {
  const { featurePermissions, user } = useAuth();
  const now = useNow();
  const [asked, askCounts] = useAskedCounts();
  const loadedIds = useMemo(
    () =>
      assignments
        .filter(
          (a) => wantsLiveData(a) || (a.mode !== 'view-only' && asked.has(a.id))
        )
        .map((a) => a.id),
    [assignments, asked]
  );
  const countsById = useVideoAssignedCounts(assignments, loadedIds, now);

  const rows: RowModel[] = useMemo(() => {
    const titles = videoAssignmentTitles(assignments);
    return assignments.map((a: MarkedAssignment) => {
      const live = wantsLiveData(a);
      const counted = countsById[a.id];
      const loaded = counted?.docs ?? null;
      const needsGrading = live ? (counted?.needsGrading ?? null) : 0;
      const bells: Record<string, EpochWindow | null> = {};
      const bellFor = (access: { rosterId?: string }) =>
        todaysBell(access, rosters, featurePermissions, now);
      for (const [k, row] of Object.entries(a.periodAccess ?? {})) {
        bells[k] = bellFor({ rosterId: row.rosterId ?? k });
      }
      const picked = pickedStudents(a, rosters);
      const status = deriveAssignedStatus(
        videoActivityAssignedInput(
          { ...a, className: videoClassLine(a, titles) },
          {
            responses: counted?.responses ?? (live ? null : []),
            needsGrading,
            countsKnown: loaded != null || (!live && a.mode === 'view-only'),
            classSizes: assignedClassSizes(a, rosters),
            bellFor: (access) => bellFor({ rosterId: access.rosterId }),
          }
        ),
        now
      );
      const owesTurnIn =
        live &&
        !isLive(a) &&
        closedSingleLine(a) &&
        (loaded ?? []).some(
          (r) => r.completedAt == null && (r.answers ?? []).length > 0
        );
      return {
        id: a.id,
        status,
        assignment: a,
        needsGrading,
        bells,
        owesTurnIn,
        viewOnly: a.mode === 'view-only',
        published: scoresShown(a.scoreVisibility),
        inProgress: a.status !== 'inactive',
        picked,
        closes: closeText(
          a,
          now,
          (row, at) =>
            todaysBell(
              { rosterId: row.rosterId },
              rosters,
              featurePermissions,
              at
            )?.closeAt ?? null
        ),
      };
    });
  }, [assignments, countsById, rosters, featurePermissions, now]);

  const uid = user?.uid;
  const turnIns = rows
    .filter(
      (r) =>
        r.owesTurnIn &&
        r.assignment.mode !== 'view-only' &&
        r.assignment.closedAt != null
    )
    .map((r) => `${r.id}@${r.assignment.closedAt}`)
    .join('|');
  useEffect(() => {
    if (!uid || !turnIns) return undefined;
    const cancels = turnIns.split('|').map((pair) => {
      const at = pair.lastIndexOf('@');
      return scheduleRunTurnIn(
        pair.slice(0, at),
        uid,
        Number(pair.slice(at + 1))
      );
    });
    return () => {
      for (const cancel of cancels) cancel();
    };
  }, [uid, turnIns]);

  const pinned = rows.find((r) => r.id === pinnedId);
  const freshPin =
    pinned &&
    pinned.assignment.createdAt > now - PIN_MS &&
    pinned.status.classes.every(
      (c) => c.status === 'ready' || c.status === 'scheduled'
    )
      ? pinned.id
      : null;

  if (split)
    return (
      <AssignedCountsRequest.Provider value={askCounts}>
        <AssignedSplitTab<RowModel>
          rows={rows}
          titleOf={vaTitleOf}
          rosters={rosters}
          now={now}
          loading={loading}
          kindLabel="Activity"
          searchPlaceholder="Search activities"
          emptyTitle={emptyTitle}
          emptySub={emptySub}
          tourWidgetType="video-activity"
          host={(row, index, classKey) => (
            <VideoActivityAssignedRowHost
              key={`${row.id}:${classKey ?? ''}`}
              row={row}
              index={index}
              now={now}
              rosters={rosters}
              lifecycle={lifecycle}
              classKey={classKey}
              {...handlers}
            />
          )}
        />
      </AssignedCountsRequest.Provider>
    );

  return (
    <AssignedCountsRequest.Provider value={askCounts}>
      <AssignedList<RowModel>
        items={rows}
        titleOf={(r) => r.assignment.activityTitle}
        targetsOf={(r) => r.assignment}
        rosters={rosters}
        loading={loading}
        pinnedId={freshPin}
        emptyTitle={emptyTitle}
        emptySub={emptySub}
        tourWidgetType="video-activity"
        bulk={
          onBulkDelete
            ? {
                remove: (rs) => onBulkDelete(rs.map((r) => r.assignment)),
                publish: onBulkPublish
                  ? (rs) => onBulkPublish(rs.map((r) => r.assignment))
                  : undefined,
              }
            : undefined
        }
        renderLeftOpen={(row, cls, index, leaveOpen) => (
          <VideoActivityLeftOpenHost
            row={row}
            cls={cls}
            index={index}
            rosters={rosters}
            lifecycle={lifecycle}
            onLeaveOpen={leaveOpen}
          />
        )}
        renderRow={(row, index) => (
          <VideoActivityAssignedRowHost
            row={row}
            index={index}
            now={now}
            rosters={rosters}
            lifecycle={lifecycle}
            {...handlers}
          />
        )}
      />
    </AssignedCountsRequest.Provider>
  );
};

const VideoActivityLeftOpenHost: React.FC<{
  row: RowModel;
  cls: AssignedClass;
  index: number;
  rosters: ClassRoster[];
  lifecycle: VideoActivityLifecycle;
  onLeaveOpen: () => void;
}> = ({ row, cls, index, rosters, lifecycle, onLeaveOpen }) => {
  const a = row.assignment;
  const actions = useAssignmentClassActions(a, COLLECTIONS, lifecycle, rosters);
  const run = usePeriodRunner('VideoActivityAssignedTab.leftOpen');
  const [busy, setBusy] = useState(false);
  const single = row.status.singleLine;
  return (
    <AssignedLeftOpenFlag
      title={a.activityTitle}
      classLabel={single ? null : cls.label}
      busy={busy}
      onClose={() => {
        setBusy(true);
        void run(() => actions.closeClass(single ? null : cls.key)).finally(
          () => setBusy(false)
        );
      }}
      onLeaveOpen={onLeaveOpen}
      tourIndex={index}
      tourWidgetType="video-activity"
    />
  );
};

interface RowHostProps extends VideoActivityAssignedHandlers {
  row: RowModel;
  index: number;
  now: number;
  rosters: ClassRoster[];
  lifecycle: VideoActivityLifecycle;
  classKey?: string | null;
}

const vaTitleOf = (r: RowModel) => r.assignment.activityTitle;

function scheduleRunTurnIn(
  assignmentId: string,
  uid: string,
  closedAt: number
): () => void {
  const timer = setTimeout(
    () => {
      finalizeRunVideoResponses(assignmentId, uid, closedAt).catch(
        (err: unknown) =>
          logError('VideoActivityAssignedTab.turnIn', err, { assignmentId })
      );
    },
    Math.max(0, closedAt + END_TURN_IN_DELAY_MS - Date.now())
  );
  return () => clearTimeout(timer);
}

async function undoClose(
  prev: MarkedAssignment,
  uid: string,
  lifecycle: VideoActivityLifecycle
): Promise<void> {
  const { sessionCollection, assignmentCollection } =
    VIDEO_ACTIVITY_CLASS_COLLECTIONS;
  const assignmentRef = doc(db, 'users', uid, assignmentCollection, prev.id);
  const sessionRef = doc(db, sessionCollection, prev.id);
  if (prev.status !== 'inactive') {
    await lifecycle.reopen(prev.id);
    if (prev.status === 'paused') await lifecycle.pause(prev.id);
  }
  const rows = Object.entries(prev.periodAccess ?? {});
  if (rows.length > 0) {
    const batch = writeBatch(db);
    for (const ref of [sessionRef, assignmentRef])
      for (const [key, row] of rows)
        batch.update(ref, new FieldPath('periodAccess', key), row);
    await batch.commit();
  }
  await updateDoc(assignmentRef, {
    doneAt: prev.doneAt ?? null,
    closedAt: prev.closedAt ?? null,
  });
}

const VideoActivityAssignedRowHost: React.FC<RowHostProps> = ({
  row,
  index,
  now,
  rosters,
  lifecycle,
  onMonitor,
  onResults,
  onPublish,
  onCopyLink,
  menu,
  classKey,
}) => {
  const { assignment: a, status, needsGrading, bells } = row;
  const split = classKey !== undefined;
  const { user } = useAuth();
  const { pageProtectionsOn } = useQuizRuleGates();
  const { addToast } = useDashboard();
  const actions = useAssignmentClassActions(a, COLLECTIONS, lifecycle, rosters);
  const run = usePeriodRunner('VideoActivityAssignedTab.class');
  const [busy, setBusy] = useState(false);
  const guarded = async (fn: () => Promise<unknown>) => {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof Error && LIVE_REASONS.has(err.message)) {
        addToast(err.message, 'info');
        return undefined;
      }
      throw err;
    }
  };
  const exec = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await run(() => guarded(fn));
    } finally {
      setBusy(false);
    }
  };

  const viewOnly = a.mode === 'view-only';
  const live = isLive(a);
  const uid = user?.uid;
  const onClassAction = (kind: ClassActionKind, key: string | null) => {
    switch (kind) {
      case 'open':
      case 'resume':
        return void exec(() => actions.openClass(key));
      case 'pause':
        return void exec(() => actions.pauseClass(key));
      case 'close':
        if (split && !viewOnly && !live && a.periodAccess)
          return setMakeUp({ key });
        if (key == null)
          return withUndo(
            () => actions.closeAll(),
            viewOnly ? 'Share closed.' : `${a.activityTitle} is closed.`
          );
        return void exec(() => actions.closeClass(key));
      case 'reopen':
        return void exec(() => actions.reopenClass(key));
      case 'monitor':
        return onMonitor(a, key);
    }
  };

  const [makeUp, setMakeUp] = useState<{ key: string | null } | null>(null);
  const makeUpDialog = makeUp && (
    <RunMakeUp
      kind="video-activity"
      run={a}
      title={a.activityTitle}
      accent={LIBRARY_HEADER_ACCENTS['video-activity']}
      classKey={makeUp.key}
      collections={COLLECTIONS}
      lifecycle={lifecycle}
      rosters={rosters}
      onDone={() => setMakeUp(null)}
    />
  );

  const withUndo = (act: () => Promise<void>, message: string) => {
    const prev = a;
    void exec(async () => {
      await act();
      addToast(
        message,
        'success',
        live && prev.status !== 'inactive'
          ? undefined
          : {
              label: 'Undo',
              onClick: () => {
                if (!user?.uid) return;
                const uid = user.uid;
                void run(() => guarded(() => undoClose(prev, uid, lifecycle)));
              },
            }
      );
    });
  };

  const allClosed = status.classes.every((c) => c.status === 'closed');
  const [reopening, setReopening] = useState(false);
  const bulkUndo = (prev: VideoActivityAssignment) =>
    live && prev.status !== 'inactive'
      ? null
      : async () => {
          if (uid) await guarded(() => undoClose(prev, uid, lifecycle));
        };
  useAssignedBulkOps({
    close: allClosed
      ? undefined
      : async () => {
          const undo = bulkUndo(a);
          await guarded(() => actions.closeAll());
          return undo;
        },
    moveToDone:
      status.bucket === 'active' && !viewOnly
        ? async () => {
            const undo = bulkUndo(a);
            await guarded(() => actions.moveToDone());
            return undo;
          }
        : undefined,
  });
  const menuActions = assignedMenu({
    status,
    viewOnly,
    items: menu(a),
    published: row.published,
    onCloseAll: () =>
      withUndo(
        () => actions.closeAll(),
        `${a.activityTitle} is closed for all classes.`
      ),
    onMoveToDone: split
      ? undefined
      : () =>
          withUndo(
            () => actions.moveToDone(),
            `${a.activityTitle} moved to Finished.`
          ),
    page: split,
    onReopen: live
      ? undefined
      : viewOnly
        ? () => onClassAction('reopen', null)
        : () => setReopening(true),
    tourWidgetType: 'video-activity',
    busy,
  });

  const copyMain = viewOnly && !allClosed && onCopyLink;
  const mainLabel = copyMain
    ? 'Copy link'
    : viewOnly
      ? null
      : mainActionLabel(status.action, needsGrading);
  const onMain = () => {
    if (copyMain) return onCopyLink(a);
    const { kind, classKey } = status.action;
    switch (kind) {
      case 'open':
      case 'resume':
        return onClassAction(kind, classKey);
      case 'monitor':
        return onMonitor(a, classKey);
      case 'publish':
        return (onPublish ?? onResults)(a);
      default:
        return onResults(a);
    }
  };

  const published = !!a.scoreVisibility && a.scoreVisibility !== 'none';
  const detail =
    status.bucket === 'done' && published && !viewOnly
      ? 'Scores published'
      : undefined;

  const views = viewOnly ? (
    <ShareViewCount collection="video_activity_sessions" sessionId={a.id} />
  ) : undefined;

  const footer = [
    ...(row.closes ? [row.closes] : []),
    `Assigned ${new Date(a.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`,
  ];

  const reopenDialog = reopening && (
    <AssignedReopenDialog
      title={a.activityTitle}
      status={status}
      onReopen={(key) => exec(() => actions.reopenClass(key))}
      onClose={() => setReopening(false)}
    />
  );

  if (split)
    return (
      <>
        {reopenDialog}
        {makeUpDialog}
        <AssignedSplitRows
          assignment={a}
          title={a.activityTitle}
          status={status}
          now={now}
          classKey={classKey}
          index={index}
          tourWidgetType="video-activity"
          viewOnly={viewOnly}
          busy={busy}
          override={
            copyMain ? { label: 'Copy link', onClick: () => copyMain(a) } : null
          }
          canPause={!viewOnly}
          canReopen={!live}
          onMonitor={(key) => onMonitor(a, key)}
          onResults={(key) => onResults(a, key)}
          gradeCount={needsGrading}
          onClassAction={onClassAction}
          detail={detail}
          meta={views}
          settings={
            classKey == null
              ? videoSettings(a, pageProtectionsOn === true)
              : undefined
          }
          menuActions={menuActions}
          held={
            status.line.kind === 'students-scheduled'
              ? {
                  count: status.line.students.length,
                  list: (anchor) => (
                    <AssignedHeldStudents
                      run={{
                        id: a.id,
                        classIds: runClassIds(a, rosters),
                        targetMode: a.targetMode,
                        targetStudents: a.targetStudents,
                      }}
                      anchor={anchor}
                      students={heldOf(status)}
                      edit={
                        uid === a.teacherUid
                          ? {
                              teacherUid: a.teacherUid,
                              assignmentId: a.id,
                              hold: a.passHold,
                              docs: {
                                sessionCollection:
                                  COLLECTIONS.sessionCollection,
                                sessionId: a.id,
                                assignmentCollection:
                                  COLLECTIONS.assignmentCollection,
                                assignmentId: a.id,
                                teacherUid: a.teacherUid,
                              },
                              noun: 'activity',
                            }
                          : null
                      }
                      onError={(m) => addToast(m, 'error')}
                    />
                  ),
                }
              : null
          }
        />
      </>
    );

  return (
    <>
      {reopenDialog}
      <AssignedRow
        assignment={a}
        title={a.activityTitle}
        status={status}
        nowMs={now}
        mainLabel={mainLabel}
        onMain={onMain}
        detail={detail}
        classCounts={!viewOnly}
        meta={views}
        onResults={
          viewOnly ? undefined : (key) => onResults(a, key ?? undefined)
        }
        canPause={!viewOnly}
        onClassAction={onClassAction}
        mainTone={copyMain ? 'monitor' : undefined}
        bellLabel={(c) => classBellText(a, bells[c.key])}
        footer={footer}
        menuActions={menuActions}
        busy={busy}
        tourIndex={index}
        tourWidgetType="video-activity"
        picked={row.picked}
        periodAccess={a.periodAccess}
      />
    </>
  );
};
