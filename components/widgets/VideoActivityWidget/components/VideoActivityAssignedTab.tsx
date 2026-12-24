import { useQuizRuleGates } from '@/components/common/library/assignStepper/QuizRuleStepGates';
import { videoSettings } from '@/components/common/library/assigned/assignmentSettings';
import { heldOf } from '@/utils/assignedStatus';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { AssignmentMakeUp } from '@/components/common/library/assigned/AssignmentMakeUp';
import { AssignedHeldStudents } from '@/components/common/library/assigned/HeldStudents';
import { scoresShown } from '@/utils/assignedStatus';
import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  collection,
  doc,
  FieldPath,
  getDoc,
  onSnapshot,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import type {
  ClassRoster,
  VideoActivityAssignment,
  VideoActivityQuestion,
  VideoActivityResponse,
  VideoActivitySession,
} from '@/types';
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
import {
  videoActivityAssignedInput,
  videoActivityAssignedResponse,
} from '@/utils/assignedAdapters';
import type { EpochWindow } from '@/utils/periodPlan';
import {
  pickedClassSizes,
  pickedStudents,
  type PickedStudents,
} from '@/utils/assignedStudents';
import { logError } from '@/utils/logError';
import { runClassIds } from '@/utils/resolveAssignmentTargets';
import {
  canScoreVideoActivityResponse,
  computeVideoActivityScorePct,
  hasNoMarkedVideoActivityScore,
  isVideoActivityResponseAwaitingGrade,
} from '@/utils/videoActivityGrading';
import { scoredVideoActivityQuestions } from '@/utils/videoActivityLive';
import { normalizeVideoActivityQuestions } from '@/utils/videoActivityNormalize';
import {
  hasEmbeddedAnswerKey,
  VA_KEY_DOC_ID,
  VA_KEY_SUBCOLLECTION,
  type VideoActivitySessionKeyDoc,
} from '@/utils/videoActivityPublicQuestions';
import {
  LIVE_PAUSE_REASON,
  LIVE_REOPEN_REASON,
  VIDEO_ACTIVITY_RUN_COLLECTIONS,
  type VideoActivityLifecycle,
} from '../videoActivityLifecycle';
import { VaAssignedFixture } from './vaAssignedFixture';
import { useVideoActivityGradesById } from '@/hooks/useVideoActivityGradedResponses';
import { applyVideoActivityGrades } from '@/utils/readVideoActivityGrade';
import { finalizeRunVideoResponses } from '../videoClassTurnIn';
import { END_TURN_IN_DELAY_MS } from '@/utils/quizFinalizeOpenResponses';
import {
  AssignedCountsRequest,
  useAskedCounts,
} from '@/components/common/library/assigned/assignedCounts';

type MarkedAssignment = VideoActivityAssignment & {
  closedAt?: number | null;
  doneAt?: number | null;
};

export interface VideoActivityAssignedHandlers {
  onMonitor: (a: VideoActivityAssignment) => void;
  onResults: (a: VideoActivityAssignment) => void;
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
const COLLECTIONS = { ...VIDEO_ACTIVITY_RUN_COLLECTIONS, refreshIdle: false };
const LIVE_REASONS = new Set([LIVE_PAUSE_REASON, LIVE_REOPEN_REASON]);

const isLive = (a: VideoActivityAssignment) => a.sessionMode === 'teacher';
const gradingKey = (a: VideoActivityAssignment) =>
  isLive(a) ? `${a.id}:${a.status}` : a.id;

const closedSingleLine = (a: MarkedAssignment) =>
  a.closedAt != null && Object.keys(a.periodAccess ?? {}).length === 0;

const toGrade = (
  a: MarkedAssignment,
  r: Pick<VideoActivityResponse, 'completedAt' | 'answers'>
) =>
  r.completedAt != null ||
  ((isLive(a) || closedSingleLine(a)) && (r.answers ?? []).length > 0);

const gradeOf = (qs: VideoActivityQuestion[], r: VideoActivityResponse) => {
  const answers = r.answers ?? [];
  return {
    needsGrade: isVideoActivityResponseAwaitingGrade(qs, { ...r, answers }),
    scorePct:
      canScoreVideoActivityResponse(qs, answers) &&
      !hasNoMarkedVideoActivityScore(qs, answers, r.grading)
        ? computeVideoActivityScorePct(qs, answers, r.grading)
        : null,
  };
};

const wantsLiveData = (a: MarkedAssignment) =>
  a.mode !== 'view-only' &&
  !(
    a.status === 'inactive' &&
    (a.doneAt != null || (!!a.scoreVisibility && a.scoreVisibility !== 'none'))
  ) &&
  (a.status !== 'inactive' ||
    a.closedAt != null ||
    Object.values(a.periodAccess ?? {}).some((r) => r.closedAt != null));

function useResponsesById(ids: readonly string[]) {
  const fixture = useContext(VaAssignedFixture);
  const key = fixture ? '' : ids.join('|');
  const [byId, setById] = useState<Record<string, VideoActivityResponse[]>>({});
  const [subs] = useState(() => new Map<string, () => void>());
  useEffect(() => {
    const wanted = new Set(key ? key.split('|') : []);
    for (const [id, unsub] of subs)
      if (!wanted.has(id)) {
        unsub();
        subs.delete(id);
      }
    for (const id of wanted) {
      if (subs.has(id)) continue;
      subs.set(
        id,
        onSnapshot(
          collection(
            db,
            VIDEO_ACTIVITY_RUN_COLLECTIONS.sessionCollection,
            id,
            'responses'
          ),
          (snap) =>
            setById((prev) => ({
              ...prev,
              [id]: snap.docs.map((d) => ({
                ...(d.data() as VideoActivityResponse),
                _responseKey: d.id,
              })),
            })),
          (err) => {
            logError('VideoActivityAssignedTab.responses', err, {
              assignmentId: id,
            });
            setById((prev) => ({ ...prev, [id]: [] }));
          }
        )
      );
    }
  }, [key, subs]);
  useEffect(
    () => () => {
      for (const unsub of subs.values()) unsub();
      subs.clear();
    },
    [subs]
  );
  const gradesById = useVideoActivityGradesById(
    Object.keys(byId).filter((id) =>
      byId[id].some((r) => r.completedAt != null)
    )
  );
  const graded = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(byId).map(([id, list]) => [
          id,
          applyVideoActivityGrades(list, gradesById[id]),
        ])
      ),
    [byId, gradesById]
  );
  return fixture?.responses ?? graded;
}

const questionCache = new Map<
  string,
  Promise<VideoActivityQuestion[] | null>
>();

async function loadScoredQuestions(
  sessionId: string
): Promise<VideoActivityQuestion[] | null> {
  const sessionCollection = VIDEO_ACTIVITY_RUN_COLLECTIONS.sessionCollection;
  const snap = await getDoc(doc(db, sessionCollection, sessionId));
  if (!snap.exists()) return null;
  const session = snap.data() as VideoActivitySession;
  let questions = session.questions;
  if (!hasEmbeddedAnswerKey(session.questions)) {
    if (!session.publicQuestions) return null;
    const key = await getDoc(
      doc(db, sessionCollection, sessionId, VA_KEY_SUBCOLLECTION, VA_KEY_DOC_ID)
    );
    if (!key.exists()) return null;
    questions = normalizeVideoActivityQuestions(
      (key.data() as VideoActivitySessionKeyDoc).questions
    );
  }
  return scoredVideoActivityQuestions(session, questions);
}

function useQuestionsById(ids: readonly string[], tick: number) {
  const fixture = useContext(VaAssignedFixture);
  const [byId, setById] = useState<
    Record<string, VideoActivityQuestion[] | null>
  >({});
  const key = fixture ? '' : ids.join('|');
  useEffect(() => {
    if (!key) return undefined;
    let cancelled = false;
    for (const cacheKey of key.split('|')) {
      const id = cacheKey.split(':')[0];
      let pending = questionCache.get(cacheKey);
      if (!pending) {
        pending = loadScoredQuestions(id)
          .catch((err: unknown) => {
            logError('VideoActivityAssignedTab.questions', err, {
              assignmentId: id,
            });
            return null;
          })
          .then((qs) => {
            if (!qs) questionCache.delete(cacheKey);
            return qs;
          });
        questionCache.set(cacheKey, pending);
      }
      void pending.then((qs) => {
        if (!cancelled) setById((prev) => ({ ...prev, [cacheKey]: qs }));
      });
    }
    return () => {
      cancelled = true;
    };
  }, [key, tick]);
  return fixture?.questions ?? byId;
}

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
  const responsesById = useResponsesById(loadedIds);

  const gradingKeys = useMemo(
    () =>
      assignments
        .filter(
          (a) =>
            wantsLiveData(a) &&
            (responsesById[a.id] ?? []).some((r) => toGrade(a, r))
        )
        .map(gradingKey),
    [assignments, responsesById]
  );
  const questionsByKey = useQuestionsById(gradingKeys, now);

  const rows: RowModel[] = useMemo(
    () =>
      assignments.map((a: MarkedAssignment) => {
        const live = wantsLiveData(a);
        const loaded =
          live || asked.has(a.id) ? (responsesById[a.id] ?? null) : null;
        const responses = live ? loaded : (loaded ?? []);
        let needsGrading: number | null = live ? null : 0;
        if (live && responses) {
          const completed = responses.filter((r) => toGrade(a, r));
          if (completed.length === 0) needsGrading = 0;
          else {
            const qs = questionsByKey[gradingKey(a)];
            if (qs)
              needsGrading = completed.filter((r) =>
                isVideoActivityResponseAwaitingGrade(qs, r)
              ).length;
          }
        }
        const bells: Record<string, EpochWindow | null> = {};
        const bellFor = (access: { rosterId?: string }) =>
          todaysBell(access, rosters, featurePermissions, now);
        const sizeOf = (rosterId: string | undefined) => {
          const r = rosters.find((x) => x.id === rosterId);
          return r && r.students.length > 0 ? r.students.length : undefined;
        };
        const classSizes: Record<string, number> = {};
        for (const [k, row] of Object.entries(a.periodAccess ?? {})) {
          bells[k] = bellFor({ rosterId: row.rosterId ?? k });
          const n = sizeOf(row.rosterId ?? k);
          if (n != null) classSizes[k] = n;
        }
        if (a.rosterIds?.length === 1) {
          const n = sizeOf(a.rosterIds[0]);
          if (n != null) classSizes[''] = n;
        }
        const picked = pickedStudents(a, rosters);
        const sizes = picked
          ? pickedClassSizes(picked, a.periodAccess, classSizes)
          : classSizes;
        const status = deriveAssignedStatus(
          videoActivityAssignedInput(a, {
            responses:
              responses?.map((r) => {
                const base = videoActivityAssignedResponse(r);
                const qs = questionsByKey[gradingKey(a)];
                return base.submitted && qs
                  ? { ...base, ...gradeOf(qs, r) }
                  : base;
              }) ?? null,
            needsGrading,
            countsKnown: loaded != null || (!live && a.mode === 'view-only'),
            classSizes: sizes,
            bellFor: (access) => bellFor({ rosterId: access.rosterId }),
          }),
          now
        );
        const owesTurnIn =
          live &&
          !isLive(a) &&
          closedSingleLine(a) &&
          (responses ?? []).some(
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
      }),
    [
      assignments,
      responsesById,
      questionsByKey,
      rosters,
      featurePermissions,
      now,
      asked,
    ]
  );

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
    VIDEO_ACTIVITY_RUN_COLLECTIONS;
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
        return onMonitor(a);
    }
  };

  const [makeUp, setMakeUp] = useState<{ key: string | null } | null>(null);
  const makeUpKey = makeUp?.key;
  const closeForMakeUp = useCallback(async () => {
    try {
      await (makeUpKey == null
        ? actions.closeAll()
        : actions.closeClass(makeUpKey));
    } catch (err) {
      logError('VideoActivityAssignedTab.makeUpClose', err);
      addToast('Could not close the class. Try again.', 'error');
      throw err;
    }
  }, [makeUpKey, actions, addToast]);
  const endMakeUp = useCallback(() => setMakeUp(null), []);
  const makeUpClass =
    makeUp && (makeUp.key ?? Object.keys(a.periodAccess ?? {})[0] ?? '');
  const makeUpDialog = makeUp && (
    <AssignmentMakeUp
      title={a.activityTitle}
      classLabel={
        (makeUp.key != null
          ? status.classes.find((c) => c.key === makeUp.key)?.label
          : status.classes[0]?.label) ?? a.activityTitle
      }
      accent={LIBRARY_HEADER_ACCENTS['video-activity']}
      target={{
        kind: 'video-activity',
        sessionId: a.id,
        classIds: a.classIds,
        rosterId:
          a.periodAccess?.[makeUpClass ?? '']?.rosterId ?? makeUpClass ?? '',
        targetMode: a.targetMode,
        targetStudents: a.targetStudents,
        excludedTargets: a.excludedTargets,
      }}
      docs={{
        sessionCollection: COLLECTIONS.sessionCollection,
        sessionId: a.id,
        assignmentCollection: COLLECTIONS.assignmentCollection,
        assignmentId: a.id,
        teacherUid: a.teacherUid,
      }}
      rosters={rosters}
      close={closeForMakeUp}
      onDone={endMakeUp}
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
        return onMonitor(a);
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
          onMonitor={() => onMonitor(a)}
          onResults={() => onResults(a)}
          gradeCount={needsGrading}
          onClassAction={onClassAction}
          detail={detail}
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
        onResults={viewOnly ? undefined : () => onResults(a)}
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
