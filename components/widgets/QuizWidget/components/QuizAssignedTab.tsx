import {
  notScoredSectionsOf,
  sessionSectionsFor,
  withNotChosen,
} from '@/utils/quizSections';
import type { QuizSessionSection } from '@/types';
import { scoresShown } from '@/utils/assignedStatus';
import { subscribeQuizGrades } from '@/hooks/useQuizGradedResponses';
import { applyQuizGrades } from '@/utils/applyQuizGrades';
import { stableStringify } from '@/utils/stableStringify';
import { bringBackEndedRun } from '@/utils/bringBackEndedRun';
import {
  pickedClassSizes,
  pickedStudents,
  type PickedStudents,
} from '@/utils/assignedStudents';
import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  collection,
  deleteField,
  doc,
  FieldPath,
  getDoc,
  onSnapshot,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { canShowJoinCode, classBuildingIds } from '@/utils/anonymousJoin';
import { useDashboard } from '@/context/useDashboard';
import type {
  ClassRoster,
  PassHold,
  QuizAssignment,
  QuizData,
  QuizMetadata,
  QuizQuestion,
  QuizResponse,
  QuizSession,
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
import {
  AssignedHeldDialog,
  HeldPopover,
  HeldStudentsList,
} from '@/components/common/library/assigned/HeldStudents';
import {
  useHeldPeople,
  type HeldPerson,
} from '@/components/common/library/assigned/heldStudentsData';
import type { HeldStudent } from '@/utils/assignedStatus';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import type { LibraryMenuAction } from '@/components/common/library/types';
import { tourTypeAttr, type TourAnchorAttrs } from '@/config/tourAnchors';
import { todaysBell } from '@/hooks/usePeriodAccess';
import { usePeriodRunner } from '@/hooks/usePeriodRunner';
import {
  useQuizClassActions,
  type QuizLifecycle,
} from '@/hooks/useQuizClassActions';
import {
  deriveAssignedStatus,
  heldStudents,
  quizAssignedInput,
  type AssignedClass,
  type AssignedStatus,
} from '@/utils/assignedStatus';
import type { EpochWindow } from '@/utils/periodPlan';
import { logError } from '@/utils/logError';
import { runClassIds } from '@/utils/resolveAssignmentTargets';
import { useQuizRuleGates } from '@/components/common/library/assignStepper/QuizRuleStepGates';
import { quizSettings } from '@/components/common/library/assigned/assignmentSettings';
import {
  getResponseScoreBreakdown,
  isResponseAwaitingGrade,
} from '../utils/quizScoreboard';
import { AssignedResponsesFixture } from './assignedResponsesFixture';
import { Merge, PowerOff } from 'lucide-react';
import { AssignedSplitTab } from '@/components/common/library/assigned/AssignedSplitTab';
import { AssignedSplitRows } from '@/components/common/library/assigned/AssignedSplitRows';
import {
  AssignedCountsRequest,
  useAskedCounts,
} from '@/components/common/library/assigned/assignedCounts';
import { QuizMakeUp } from './QuizMakeUp';
import { MAX_MERGE_ASSIGNMENTS } from '@/utils/mergeQuizAssignments';
import { QuizMergeDialog } from './QuizMergeDialog';
import { wellFormedQuizResponse } from '@/utils/quizResponseShape';

export interface QuizAssignedHandlers {
  onMonitor: (a: QuizAssignment) => void;
  onResults: (a: QuizAssignment) => void;
  onPublish?: (a: QuizAssignment) => void;
  legacyPrimary: (
    a: QuizAssignment
  ) => { label: string; onClick: () => void } | null;
  menu: (a: QuizAssignment) => LibraryMenuAction[];
  monitorBadge?: (a: QuizAssignment) => { count: number; label: string } | null;
}

interface QuizAssignedTabProps extends QuizAssignedHandlers {
  assignments: QuizAssignment[];
  loading: boolean;
  quizzes: QuizMetadata[];
  loadQuizData?: (quiz: QuizMetadata) => Promise<QuizData | null>;
  rosters: ClassRoster[];
  lifecycle: QuizLifecycle;
  pinnedId?: string | null;
  emptyTitle: string;
  emptySub: string;
  onBulkDelete?: (assignments: QuizAssignment[]) => Promise<number>;
  onBulkPublish?: (assignments: QuizAssignment[]) => void | Promise<boolean>;
  page?: boolean;
  metaFor?: (a: QuizAssignment) => React.ReactNode;
}

const TICK_MS = 30_000;
const NO_HELD: HeldStudent[] = [];
const noClose = () => Promise.resolve();
const PIN_MS = 15 * 60_000;

const wantsLiveData = (a: QuizAssignment) =>
  a.mode !== 'view-only' &&
  !(
    a.status === 'inactive' &&
    (a.doneAt != null || (!!a.scoreVisibility && a.scoreVisibility !== 'none'))
  ) &&
  (a.status !== 'inactive' ||
    a.closedAt != null ||
    Object.values(a.periodAccess ?? {}).some((r) => r.closedAt != null));

function useSubscriptionsById<T>(
  key: string,
  subscribe: (id: string, onValue: (value: T) => void) => () => void
): Record<string, T> {
  const [byId, setById] = useState<Record<string, T>>({});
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
      const unsub = subscribe(id, (value) =>
        setById((prev) => ({ ...prev, [id]: value }))
      );
      subs.set(id, () => {
        unsub();
        setById((prev) =>
          Object.fromEntries(
            Object.entries(prev).filter(([entry]) => entry !== id)
          )
        );
      });
    }
  }, [key, subs, subscribe]);
  useEffect(
    () => () => {
      for (const unsub of subs.values()) unsub();
      subs.clear();
    },
    [subs]
  );
  return byId;
}

function subscribeResponses(
  id: string,
  onResponses: (responses: QuizResponse[]) => void
): () => void {
  return onSnapshot(
    collection(db, 'quiz_sessions', id, 'responses'),
    (snap) =>
      onResponses(
        snap.docs.map((d) => ({
          ...wellFormedQuizResponse(d.data() as QuizResponse),
          _responseKey: d.id,
        }))
      ),
    (err) => {
      logError('QuizAssignedTab.responses', err, { assignmentId: id });
      onResponses([]);
    }
  );
}

function useResponsesById(ids: readonly string[]) {
  const fixture = useContext(AssignedResponsesFixture);
  const byId = useSubscriptionsById(
    fixture ? '' : ids.join('|'),
    subscribeResponses
  );
  const gradesById = useSubscriptionsById(
    Object.keys(byId)
      .filter((id) => byId[id].some((r) => r.status === 'completed'))
      .sort()
      .join('|'),
    subscribeQuizGrades
  );
  const graded = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(byId).map(([id, list]) => [
          id,
          applyQuizGrades(list, gradesById[id]),
        ])
      ),
    [byId, gradesById]
  );
  return fixture ?? graded;
}

function useSessionSections(ids: readonly string[]) {
  const fixture = useContext(AssignedResponsesFixture);
  const key = fixture ? '' : ids.join('|');
  const [byId, setById] = useState<Record<string, QuizSessionSection[]>>({});
  useEffect(() => {
    const unsubs = (key ? key.split('|') : []).map((id) =>
      onSnapshot(
        doc(db, 'quiz_sessions', id),
        (snap) => {
          if (!snap.exists()) return;
          const sections = (snap.data() as QuizSession).sections ?? [];
          setById((prev) =>
            prev[id] && stableStringify(prev[id]) === stableStringify(sections)
              ? prev
              : { ...prev, [id]: sections }
          );
        },
        (err) => logError('QuizAssignedTab.sections', err, { assignmentId: id })
      )
    );
    return () => unsubs.forEach((unsub) => unsub());
  }, [key]);
  return byId;
}

interface GradingQuiz {
  questions: QuizQuestion[];
  unscored: QuizSessionSection[];
  hasSections: boolean;
}

const readsSessionSections = (
  quiz: GradingQuiz | null | undefined,
  sectionScoring: boolean
): boolean =>
  !!quiz && (quiz.unscored.length > 0 || (sectionScoring && quiz.hasSections));

const questionCache = new Map<string, Promise<GradingQuiz | null>>();

function useQuestionsByQuizId(
  metas: readonly QuizMetadata[],
  load: ((quiz: QuizMetadata) => Promise<QuizData | null>) | undefined
) {
  const [byId, setById] = useState<Record<string, GradingQuiz | null>>({});
  const key = metas.map((m) => `${m.id}:${m.updatedAt ?? 0}`).join('|');
  useEffect(() => {
    if (!load || !key) return undefined;
    let cancelled = false;
    for (const meta of metas) {
      const cacheKey = `${meta.id}:${meta.updatedAt ?? 0}`;
      let pending = questionCache.get(cacheKey);
      if (!pending) {
        pending = load(meta)
          .then((d) => {
            if (!d) return null;
            const sections = sessionSectionsFor(d);
            return {
              questions: d.questions,
              unscored: notScoredSectionsOf(sections),
              hasSections: sections.length > 0,
            };
          })
          .catch(() => null)
          .then((qs) => {
            if (!qs) questionCache.delete(cacheKey);
            return qs;
          });
        questionCache.set(cacheKey, pending);
      }
      void pending.then((qs) => {
        if (!cancelled) setById((prev) => ({ ...prev, [meta.id]: qs }));
      });
    }
    return () => {
      cancelled = true;
    };
    // `key` names every meta's id and version.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, load]);
  return byId;
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(t);
  }, []);
  return now;
}

export interface QuizAssignedRowModel {
  id: string;
  status: AssignedStatus;
  assignment: QuizAssignment;
  needsGrading: number | null;
  bells: Record<string, EpochWindow | null>;
  viewOnly: boolean;
  published: boolean;
  inProgress: boolean;
  responseCount: number | null;
  picked: PickedStudents | null;
  closes: string | null;
}

// eslint-disable-next-line react-refresh/only-export-components -- kept beside the tab so parallel slices touch one file
export function useQuizAssignedRows(
  assignments: QuizAssignment[],
  quizzes: QuizMetadata[],
  loadQuizData: ((quiz: QuizMetadata) => Promise<QuizData | null>) | undefined,
  rosters: ClassRoster[]
): {
  rows: QuizAssignedRowModel[];
  now: number;
  askCounts: (id: string) => void;
} {
  const { featurePermissions, canAccessFeature } = useAuth();
  const sectionScoring = canAccessFeature('quiz-section-scoring');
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

  const gradingMetas = useMemo(() => {
    const wanted = new Set(
      assignments
        .filter(
          (a) =>
            wantsLiveData(a) &&
            (responsesById[a.id] ?? []).some((r) => r.status === 'completed')
        )
        .map((a) => a.quizId)
    );
    return quizzes.filter((q) => wanted.has(q.id));
  }, [assignments, responsesById, quizzes]);
  const questionsByQuizId = useQuestionsByQuizId(gradingMetas, loadQuizData);
  const gradedIds = useMemo(
    () =>
      assignments
        .filter(
          (a) =>
            readsSessionSections(questionsByQuizId[a.quizId], sectionScoring) &&
            loadedIds.includes(a.id) &&
            (responsesById[a.id] ?? []).some((r) => r.status === 'completed')
        )
        .map((a) => a.id),
    [assignments, questionsByQuizId, loadedIds, responsesById, sectionScoring]
  );
  const sectionsById = useSessionSections(gradedIds);

  const rows: QuizAssignedRowModel[] = useMemo(
    () =>
      assignments.map((a) => {
        const live = wantsLiveData(a);
        const loaded =
          live || asked.has(a.id) ? (responsesById[a.id] ?? null) : null;
        const quiz = questionsByQuizId[a.quizId];
        const qs = quiz?.questions;
        const own = sectionsById[a.id];
        const unscored = own ? notScoredSectionsOf(own) : quiz?.unscored;
        const scored = loaded && withNotChosen(loaded, unscored);
        const responses = live ? scored : (scored ?? []);
        let needsGrading: number | null = live ? null : 0;
        if (live && responses) {
          const completed = responses.filter((r) => r.status === 'completed');
          if (completed.length === 0) needsGrading = 0;
          else {
            if (qs)
              needsGrading = completed.filter((r) =>
                isResponseAwaitingGrade(r, qs)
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
        const scoring = { paperWrittenQuestionIds: a.paperWrittenQuestionIds };
        const status = deriveAssignedStatus(
          quizAssignedInput(a, {
            responses,
            needsGrading,
            gradeOf: qs
              ? (r) => ({
                  needsGrade: isResponseAwaitingGrade(
                    r,
                    qs,
                    a.paperWrittenQuestionIds
                  ),
                  scorePct: getResponseScoreBreakdown(r, qs, scoring).percent,
                })
              : undefined,
            countsKnown: loaded != null || (!live && a.mode === 'view-only'),
            classSizes: sizes,
            bellFor: (access) => bellFor({ rosterId: access.rosterId }),
          }),
          now
        );
        return {
          id: a.id,
          status,
          assignment: a,
          needsGrading,
          bells,
          viewOnly: a.mode === 'view-only',
          published: scoresShown(a.scoreVisibility),
          inProgress: a.status !== 'inactive',
          responseCount: live ? (responses?.length ?? null) : null,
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
      questionsByQuizId,
      sectionsById,
      rosters,
      featurePermissions,
      now,
      asked,
    ]
  );
  return { rows, now, askCounts };
}

const isFinishedRun = (a: QuizAssignment) =>
  a.status === 'inactive' ||
  (Object.values(a.periodAccess ?? {}).length > 0 &&
    Object.values(a.periodAccess ?? {}).every((r) => r.state === 'closed'));

export const QuizAssignedTab: React.FC<QuizAssignedTabProps> = ({
  assignments,
  loading,
  quizzes,
  loadQuizData,
  rosters,
  lifecycle,
  pinnedId,
  emptyTitle,
  emptySub,
  onBulkDelete,
  onBulkPublish,
  page = false,
  metaFor,
  ...handlers
}) => {
  const { rows, now, askCounts } = useQuizAssignedRows(
    assignments,
    quizzes,
    loadQuizData,
    rosters
  );
  const [merging, setMerging] = useState<{
    rows: QuizAssignment[];
    done: (merged: boolean) => void;
  } | null>(null);
  const mergeItems = (a: QuizAssignment): LibraryMenuAction[] => {
    if (!isFinishedRun(a)) return [];
    const same = assignments
      .filter((o) => o.quizId === a.quizId && isFinishedRun(o))
      .sort((x, y) => y.createdAt - x.createdAt)
      .slice(0, MAX_MERGE_ASSIGNMENTS);
    if (same.length < 2) return [];
    return [
      {
        id: 'merge',
        label: 'Merge',
        icon: Merge,
        description: `${same.length} assignments of this quiz`,
        anchor: tourTypeAttr('library-shell.assigned-merge', 'quiz'),
        onClick: () => setMerging({ rows: same, done: () => undefined }),
      },
    ];
  };
  useEffect(() => () => merging?.done(false), [merging]);
  const rowHandlers: QuizAssignedHandlers = {
    ...handlers,
    menu: (a) => [...handlers.menu(a), ...mergeItems(a)],
  };

  const pinned = rows.find((r) => r.id === pinnedId);
  const freshPin =
    pinned &&
    pinned.assignment.createdAt > now - PIN_MS &&
    pinned.status.classes.every(
      (c) => c.status === 'ready' || c.status === 'scheduled'
    )
      ? pinned.id
      : null;

  const mergeDialog = merging && (
    <QuizMergeDialog
      assignments={merging.rows}
      onDone={(merged) => {
        merging.done(merged);
        setMerging(null);
      }}
    />
  );

  if (page)
    return (
      <AssignedCountsRequest.Provider value={askCounts}>
        {mergeDialog}
        <QuizAssignedSplit
          rows={rows}
          now={now}
          loading={loading}
          rosters={rosters}
          lifecycle={lifecycle}
          emptyTitle={emptyTitle}
          emptySub={emptySub}
          metaFor={metaFor}
          handlers={rowHandlers}
        />
      </AssignedCountsRequest.Provider>
    );

  return (
    <AssignedCountsRequest.Provider value={askCounts}>
      <AssignedList<QuizAssignedRowModel>
        items={rows}
        titleOf={(r) => r.assignment.quizTitle}
        targetsOf={(r) => r.assignment}
        rosters={rosters}
        loading={loading}
        pinnedId={freshPin}
        emptyTitle={emptyTitle}
        emptySub={emptySub}
        tourWidgetType="quiz"
        bulk={
          onBulkDelete
            ? {
                remove: (rows) => onBulkDelete(rows.map((r) => r.assignment)),
                publish: onBulkPublish
                  ? (rows) => onBulkPublish(rows.map((r) => r.assignment))
                  : undefined,
                merge: (rows) =>
                  new Promise<boolean>((resolve) =>
                    setMerging({
                      rows: rows.map((r) => r.assignment),
                      done: resolve,
                    })
                  ),
              }
            : undefined
        }
        renderLeftOpen={(row, cls, index, leaveOpen) =>
          row.assignment.paper ? null : (
            <QuizLeftOpenHost
              row={row}
              cls={cls}
              index={index}
              rosters={rosters}
              lifecycle={lifecycle}
              onLeaveOpen={leaveOpen}
            />
          )
        }
        renderRow={(row, index) => (
          <QuizAssignedRowHost
            row={row}
            index={index}
            now={now}
            rosters={rosters}
            lifecycle={lifecycle}
            {...rowHandlers}
          />
        )}
      />
      {mergeDialog}
    </AssignedCountsRequest.Provider>
  );
};

const QuizAssignedSplit: React.FC<{
  rows: QuizAssignedRowModel[];
  now: number;
  loading: boolean;
  rosters: ClassRoster[];
  lifecycle: QuizLifecycle;
  emptyTitle: string;
  emptySub: string;
  metaFor?: (a: QuizAssignment) => React.ReactNode;
  handlers: QuizAssignedHandlers;
}> = ({
  rows,
  now,
  loading,
  rosters,
  lifecycle,
  emptyTitle,
  emptySub,
  metaFor,
  handlers,
}) => (
  <AssignedSplitTab<QuizAssignedRowModel>
    rows={rows}
    titleOf={quizTitleOf}
    rosters={rosters}
    now={now}
    loading={loading}
    kindLabel="Quiz"
    searchPlaceholder="Search quizzes"
    emptyTitle={emptyTitle}
    emptySub={emptySub}
    tourWidgetType="quiz"
    host={(r, index, classKey) => (
      <QuizAssignedRowHost
        key={`${r.id}:${classKey ?? ''}`}
        row={r}
        index={index}
        now={now}
        rosters={rosters}
        lifecycle={lifecycle}
        page
        split={{ classKey }}
        meta={metaFor?.(r.assignment)}
        {...handlers}
      />
    )}
  />
);

const quizTitleOf = (r: QuizAssignedRowModel) => r.assignment.quizTitle;

const QuizLeftOpenHost: React.FC<{
  row: QuizAssignedRowModel;
  cls: AssignedClass;
  index: number;
  rosters: ClassRoster[];
  lifecycle: QuizLifecycle;
  onLeaveOpen: () => void;
}> = ({ row, cls, index, rosters, lifecycle, onLeaveOpen }) => {
  const a = row.assignment;
  const { user } = useAuth();
  const { addToast } = useDashboard();
  const [held, setHeld] = useState<{ hold: PassHold; at: number } | null>(null);
  const onHeld = useCallback(
    (hold: PassHold) => setHeld({ hold, at: Date.now() }),
    []
  );
  const actions = useQuizClassActions(a, lifecycle, rosters, onHeld);
  const run = usePeriodRunner('QuizAssignedTab.leftOpen');
  const [busy, setBusy] = useState(false);
  const single = row.status.singleLine;
  const liveHold = a.passHold ?? held?.hold ?? null;
  const heldList = held ? heldStudents(liveHold, held.at) : [];
  return (
    <>
      {held && heldList.length > 0 && (
        <AssignedHeldDialog
          run={{
            id: a.id,
            classIds: runClassIds(a, rosters),
            targetMode: a.targetMode,
            targetStudents: a.targetStudents,
          }}
          classLabel={single ? null : cls.label}
          students={heldList}
          accent={LIBRARY_HEADER_ACCENTS.quiz}
          edit={
            user?.uid === a.teacherUid
              ? {
                  teacherUid: a.teacherUid,
                  assignmentId: a.id,
                  hold: liveHold,
                  dueAt: a.dueAt,
                }
              : null
          }
          onError={(m) => addToast(m, 'error')}
          onClose={() => setHeld(null)}
        />
      )}
      <AssignedLeftOpenFlag
        title={a.quizTitle}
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
        tourWidgetType="quiz"
      />
    </>
  );
};

export interface QuizAssignedRowHostProps extends QuizAssignedHandlers {
  row: QuizAssignedRowModel;
  index: number;
  now: number;
  rosters: ClassRoster[];
  lifecycle: QuizLifecycle;
  tourWidgetType?: string;
  mainKinds?: readonly AssignedStatus['action']['kind'][];
  meta?: React.ReactNode;
  selected?: boolean;
  onSelect?: () => void;
  selectAnchor?: TourAnchorAttrs;
  page?: boolean;
  split?: { classKey: string | null };
}

async function undoClose(
  prev: QuizAssignment,
  uid: string,
  lifecycle: QuizLifecycle
): Promise<void> {
  const assignmentRef = doc(db, 'users', uid, 'quiz_assignments', prev.id);
  const sessionRef = doc(db, 'quiz_sessions', prev.id);
  const ended = (await getDoc(assignmentRef)).data()?.status === 'inactive';
  if (prev.status !== 'inactive' && ended) {
    await lifecycle.reopenAssignment(prev.id);
    if (prev.status === 'active') await lifecycle.resumeAssignment(prev.id);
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
  if (!prev.passHold) {
    const batch = writeBatch(db);
    for (const ref of [sessionRef, assignmentRef])
      batch.update(ref, { passHold: deleteField() });
    await batch.commit();
  }
}

export const QuizAssignedRowHost: React.FC<QuizAssignedRowHostProps> = ({
  row,
  index,
  now,
  rosters,
  lifecycle,
  onMonitor,
  onResults,
  onPublish,
  legacyPrimary,
  menu,
  monitorBadge,
  tourWidgetType = 'quiz',
  mainKinds,
  meta,
  selected,
  onSelect,
  selectAnchor,
  page = false,
  split,
}) => {
  const { assignment: a, status, needsGrading, bells, picked } = row;
  const auth = useAuth();
  const { user } = auth;
  const showJoinCode = canShowJoinCode(auth, classBuildingIds(a, rosters));
  const ruleGates = useQuizRuleGates();
  const { addToast } = useDashboard();
  const [heldNotice, setHeldNotice] = useState<{
    classLabel: string | null;
    hold: PassHold;
  } | null>(null);
  const periodLabels = a.periodAccess;
  const onHeld = useCallback(
    (hold: PassHold, key: string | null) => {
      if (heldStudents(hold, Date.now()).length === 0) return;
      setHeldNotice({
        classLabel: key ? (periodLabels?.[key]?.label ?? null) : null,
        hold,
      });
    },
    [periodLabels]
  );
  const actions = useQuizClassActions(a, lifecycle, rosters, onHeld);
  const liveHold = a.passHold ?? heldNotice?.hold ?? null;
  const noticeStudents = heldNotice ? heldStudents(liveHold, now) : [];
  const heldEdit = (fallback: PassHold | null) =>
    user?.uid === a.teacherUid
      ? {
          teacherUid: a.teacherUid,
          assignmentId: a.id,
          hold: a.passHold ?? fallback,
          dueAt: a.dueAt,
        }
      : null;
  const run = usePeriodRunner('QuizAssignedTab.class');
  const [busy, setBusy] = useState(false);
  const exec = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await run(fn);
    } finally {
      setBusy(false);
    }
  };

  const viewOnly = a.mode === 'view-only';
  const paper = !!a.paper && a.status !== 'inactive';

  const onClassAction = (kind: ClassActionKind, key: string | null) => {
    switch (kind) {
      case 'open':
      case 'resume':
        return void exec(() => actions.openClass(key));
      case 'pause':
        return void exec(() => actions.pauseClass(key));
      case 'close':
        if (page && !viewOnly && !a.paper && a.periodAccess)
          return setMakeUp({ key });
        if (key == null)
          return withUndo(
            () => actions.closeAll(),
            viewOnly ? 'Share closed.' : `${a.quizTitle} is closed.`
          );
        return void exec(() => actions.closeClass(key));
      case 'reopen':
        return void exec(() => actions.reopenClass(key));
      case 'monitor':
        return onMonitor(a);
    }
  };

  const [makeUp, setMakeUp] = useState<{ key: string | null } | null>(null);
  const [scheduling, setScheduling] = useState<{ key: string | null } | null>(
    null
  );
  const endScheduling = useCallback(() => setScheduling(null), []);
  const ended = a.status === 'inactive';
  const bringBack = useCallback(
    () => (ended ? bringBackEndedRun(a, lifecycle) : Promise.resolve()),
    [ended, lifecycle, a]
  );
  const schedulingClass =
    scheduling?.key != null
      ? status.classes.find((c) => c.key === scheduling.key)
      : status.classes[0];
  const schedulingLabel =
    [schedulingClass?.label, a.quizTitle].find((l) => !!l) ?? '';
  const nobodyToSchedule = useCallback(() => {
    addToast('Every student submitted.', 'info');
    setScheduling(null);
  }, [addToast]);
  const makeUpKey = makeUp?.key;
  const closeForMakeUp = useCallback(async () => {
    try {
      await (makeUpKey == null
        ? actions.closeAll()
        : actions.closeClass(makeUpKey));
    } catch (err) {
      logError('QuizAssignedTab.makeUpClose', err);
      addToast('Could not close the class. Try again.', 'error');
      throw err;
    }
  }, [makeUpKey, actions, addToast]);
  const endMakeUp = useCallback(() => setMakeUp(null), []);

  const withUndo = (act: () => Promise<void>, message: string) => {
    const prev = a;
    void exec(async () => {
      await act();
      addToast(message, 'success', {
        label: 'Undo',
        onClick: () => {
          if (!user?.uid) return;
          const uid = user.uid;
          void run(() => undoClose(prev, uid, lifecycle));
        },
      });
    });
  };

  const onPaper = !!a.paper;
  const allClosed = status.classes.every((c) => c.status === 'closed');
  const [reopening, setReopening] = useState(false);
  useAssignedBulkOps({
    close: allClosed
      ? undefined
      : async () => {
          const prev = a;
          const uid = user?.uid;
          await actions.closeAll();
          return async () => {
            if (uid) await undoClose(prev, uid, lifecycle);
          };
        },
    moveToDone:
      !page && status.bucket === 'active' && !viewOnly
        ? async () => {
            const prev = a;
            const uid = user?.uid;
            await actions.moveToDone();
            return async () => {
              if (uid) await undoClose(prev, uid, lifecycle);
            };
          }
        : undefined,
  });
  const built = menu(a);
  const pickStudents = allClosed
    ? built
        .find((m) => m.id === 'reopen')
        ?.submenu?.find((m) => m.id === 'reopen-students')
    : undefined;
  const paperClose: LibraryMenuAction[] =
    onPaper && status.singleLine && !allClosed
      ? [
          {
            id: 'assigned-close',
            label: 'Close',
            icon: PowerOff,
            disabled: busy,
            onClick: () =>
              withUndo(() => actions.closeAll(), `${a.quizTitle} is closed.`),
          },
        ]
      : [];
  const menuActions = assignedMenu({
    status,
    viewOnly,
    items: [...paperClose, ...built],
    published: row.published,
    hasResponses: row.responseCount == null ? null : row.responseCount > 0,
    onCloseAll: () =>
      withUndo(
        () => actions.closeAll(),
        `${a.quizTitle} is closed for all classes.`
      ),
    onMoveToDone: page
      ? undefined
      : () =>
          withUndo(
            () => actions.moveToDone(),
            `${a.quizTitle} moved to Finished.`
          ),
    page,
    onReopen: onPaper
      ? undefined
      : viewOnly
        ? () => onClassAction('reopen', null)
        : () => setReopening(true),
    reopenAnchor: tourTypeAttr('quiz-library.archive-reopen', 'quiz'),
    onScheduleLater:
      onPaper || viewOnly || !a.periodAccess
        ? undefined
        : (key) => setScheduling({ key }),
    tourWidgetType,
    busy,
  });

  const legacy = (viewOnly && !allClosed) || paper ? legacyPrimary(a) : null;
  const badge = status.action.kind === 'monitor' ? monitorBadge?.(a) : null;
  const mainLabel = legacy
    ? legacy.label
    : viewOnly ||
        (mainKinds && paper) ||
        (mainKinds && !mainKinds.includes(status.action.kind))
      ? null
      : mainActionLabel(status.action, needsGrading);
  const onMain = () => {
    if (legacy) return legacy.onClick();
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

  const submitted = status.classes.reduce((n, c) => n + c.submitted, 0);
  const published = !!a.scoreVisibility && a.scoreVisibility !== 'none';
  const detail: string | undefined =
    status.bucket === 'done' && published && !viewOnly
      ? 'Scores published'
      : paper
        ? submitted > 0
          ? `On paper · ${submitted} submitted`
          : 'On paper'
        : undefined;

  const footer = [
    ...(row.closes ? [row.closes] : []),
    `Assigned ${new Date(a.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`,
    ...(a.code && a.status !== 'inactive' && !a.paper && showJoinCode
      ? [a.code]
      : []),
  ];

  const dialogs = (
    <>
      {heldNotice && noticeStudents.length > 0 && (
        <AssignedHeldDialog
          run={{
            id: a.id,
            classIds: runClassIds(a, rosters),
            targetMode: a.targetMode,
            targetStudents: a.targetStudents,
          }}
          classLabel={heldNotice.classLabel}
          students={noticeStudents}
          accent={LIBRARY_HEADER_ACCENTS.quiz}
          edit={heldEdit(heldNotice.hold)}
          onError={(m) => addToast(m, 'error')}
          onClose={() => setHeldNotice(null)}
        />
      )}
      {makeUp && (
        <QuizMakeUp
          assignment={a}
          classKey={makeUp.key ?? Object.keys(a.periodAccess ?? {})[0] ?? ''}
          classLabel={
            (makeUp.key != null
              ? status.classes.find((c) => c.key === makeUp.key)?.label
              : status.classes[0]?.label) ?? a.quizTitle
          }
          rosters={rosters}
          close={closeForMakeUp}
          onDone={endMakeUp}
        />
      )}
      {scheduling && (
        <QuizMakeUp
          assignment={a}
          classKey={
            scheduling.key ?? Object.keys(a.periodAccess ?? {})[0] ?? ''
          }
          classLabel={schedulingLabel}
          rosters={rosters}
          scheduleOnly
          afterSchedule={bringBack}
          onNobody={nobodyToSchedule}
          close={noClose}
          onDone={endScheduling}
        />
      )}
      {reopening && (
        <AssignedReopenDialog
          title={a.quizTitle}
          status={status}
          onPickStudents={pickStudents?.onClick}
          onReopen={(key) => exec(() => actions.reopenClass(key))}
          onClose={() => setReopening(false)}
        />
      )}
    </>
  );
  const heldNow =
    status.line.kind === 'students-scheduled' ? status.line.students : NO_HELD;
  const heldRun = useMemo(
    () => ({
      id: a.id,
      classIds: runClassIds(a, rosters),
      targetMode: a.targetMode,
      targetStudents: a.targetStudents,
    }),
    [a, rosters]
  );
  const classRosters = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(a.periodAccess ?? {}).map(([k, r]) => [k, r.rosterId])
      ),
    [a.periodAccess]
  );
  const { people: heldPeople, names: heldNames } = useHeldPeople(
    heldRun,
    heldNow,
    rosters,
    classRosters
  );
  const heldListOf = (list: readonly HeldPerson[]) => (
    <HeldStudentsList
      students={list}
      names={heldNames}
      fontSize="min(12.5px, 3.6cqmin)"
      rowColumns
      edit={heldEdit(null)}
      onError={(m) => addToast(m, 'error')}
    />
  );
  const heldElsewhere = (heldPeople ?? []).filter((p) => p.classKey == null);

  if (split)
    return (
      <>
        {dialogs}
        <AssignedSplitRows
          assignment={a}
          title={a.quizTitle}
          status={status}
          now={now}
          classKey={split.classKey}
          index={index}
          tourWidgetType={tourWidgetType}
          viewOnly={viewOnly}
          busy={busy}
          override={legacy}
          noClassControls={onPaper}
          canPause
          onMonitor={() => onMonitor(a)}
          onResults={() => onResults(a)}
          gradeCount={needsGrading}
          onClassAction={onClassAction}
          detail={paper && detail ? detail : undefined}
          settings={
            split.classKey == null
              ? quizSettings(showJoinCode ? a : { ...a, code: '' }, ruleGates)
              : undefined
          }
          menuActions={menuActions}
          onEditClasses={menuActions.find((m) => m.id === 'settings')?.onClick}
          meta={meta}
          held={
            heldNow.length > 0
              ? {
                  count: heldNow.length,
                  list: (anchor) => (
                    <HeldPopover
                      students={heldNow}
                      names={heldNames}
                      anchor={anchor}
                      edit={heldEdit(null)}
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
      {dialogs}
      <AssignedRow
        assignment={a}
        title={a.quizTitle}
        status={status}
        nowMs={now}
        mainLabel={mainLabel}
        onMain={onMain}
        mainBadgeCount={badge?.count}
        mainBadgeAriaLabel={badge?.label}
        detail={detail}
        onResults={viewOnly ? undefined : () => onResults(a)}
        canPause={!viewOnly}
        onClassAction={onClassAction}
        classControls={!onPaper}
        mainTone={legacy ? 'monitor' : undefined}
        bellLabel={(c) => classBellText(a, bells[c.key])}
        footer={footer}
        menuActions={menuActions}
        busy={busy}
        tourIndex={index}
        tourWidgetType={tourWidgetType}
        meta={meta}
        selected={selected}
        onSelect={onSelect}
        selectAnchor={selectAnchor}
        picked={picked}
        periodAccess={a.periodAccess}
        heldCount={heldNow.length}
        held={
          heldNow.length > 0
            ? (anchor) => (
                <HeldPopover
                  students={heldNow}
                  names={heldNames}
                  anchor={anchor}
                  edit={heldEdit(null)}
                  onError={(m) => addToast(m, 'error')}
                />
              )
            : null
        }
        heldIn={(key) => {
          const list = (heldPeople ?? []).filter((p) => p.classKey === key);
          if (list.length === 0) return null;
          const names = list.flatMap((p) =>
            p.rosterName ? [p.rosterName] : []
          );
          return {
            names,
            count: (anchor) => (
              <HeldPopover
                students={list}
                names={heldNames}
                anchor={anchor}
                edit={heldEdit(null)}
                onError={(m) => addToast(m, 'error')}
              />
            ),
          };
        }}
        heldElsewhere={
          heldElsewhere.length > 0 ? heldListOf(heldElsewhere) : undefined
        }
      />
    </>
  );
};
