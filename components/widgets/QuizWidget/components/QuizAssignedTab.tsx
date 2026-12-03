import { scoresShown } from '@/utils/assignedStatus';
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
import { canShowJoinCode } from '@/utils/anonymousJoin';
import { useDashboard } from '@/context/useDashboard';
import type {
  ClassRoster,
  PassHold,
  QuizAssignment,
  QuizData,
  QuizMetadata,
  QuizQuestion,
  QuizResponse,
} from '@/types';
import {
  AssignedLeftOpenFlag,
  AssignedList,
  AssignedReopenDialog,
  AssignedRow,
  assignedMenu,
  useAssignedBulkOps,
  type ClassActionKind,
  mainActionLabel,
} from '@/components/common/library/assigned';
import {
  AssignedHeldDialog,
  AssignedHeldStudents,
} from '@/components/common/library/assigned/HeldStudents';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import type { LibraryMenuAction } from '@/components/common/library/types';
import {
  tourFieldAttr,
  tourTypeAttr,
  type TourAnchorAttrs,
} from '@/config/tourAnchors';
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
import { BELL_CLOSE_CUSHION_MS, type EpochWindow } from '@/utils/periodPlan';
import { logError } from '@/utils/logError';
import { isResponseAwaitingGrade } from '../utils/quizScoreboard';
import { AssignedResponsesFixture } from './assignedResponsesFixture';
import {
  ChevronDown,
  Eye,
  Inbox,
  Pause,
  PowerOff,
  RotateCcw,
  Users2,
} from 'lucide-react';
import { AssignedSplit } from '@/components/common/library/assigned/AssignedSplit';
import { AssignedClassRow } from '@/components/common/library/assigned/AssignedClassRow';
import { classBadge } from '@/components/common/library/assigned/assignedWording';
import {
  classMain,
  classMenuKinds,
  classRowDetail,
  stillOpen,
  type SplitClass,
} from '@/components/common/library/assigned/assignedSplit';
import { EDIT_CLASSES_LABEL } from '@/components/common/library/AssignmentClassesModal';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { libraryMenuProps } from '@/components/common/library/libraryMenuProps';
import { QuizMakeUp } from './QuizMakeUp';

/** What the row's main button does beyond the class actions. */
export interface QuizAssignedHandlers {
  onMonitor: (a: QuizAssignment) => void;
  onResults: (a: QuizAssignment) => void;
  onPublish?: (a: QuizAssignment) => void;
  /** View-only shares and paper quizzes keep today's main button (Copy link, Import responses). */
  legacyPrimary: (
    a: QuizAssignment
  ) => { label: string; onClick: () => void } | null;
  /** Today's flat overflow items; `assignedMenu` keeps what fits the row (R6). */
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
  /** Deletes without asking; resolves to how many failed. Turns on bulk select. */
  onBulkDelete?: (assignments: QuizAssignment[]) => Promise<number>;
  /** Opens the publish dialog once for the picked closed rows. */
  onBulkPublish?: (assignments: QuizAssignment[]) => void;
  /** ADR 0018 (`assignment-page`): one dated list whose rows open the assignment page. */
  page?: boolean;
  /** Notes after a page row's sentence, such as the sync pill. */
  metaFor?: (a: QuizAssignment) => React.ReactNode;
}

const TICK_MS = 30_000;
const PIN_MS = 15 * 60_000;

/** A row still being worked: anything not ended before the Assigned tab handled it (D20). */
const wantsLiveData = (a: QuizAssignment) =>
  a.mode !== 'view-only' &&
  // Done for good: moved there by hand, or closed with scores published.
  !(
    a.status === 'inactive' &&
    (a.doneAt != null || (!!a.scoreVisibility && a.scoreVisibility !== 'none'))
  ) &&
  (a.status !== 'inactive' ||
    a.closedAt != null ||
    Object.values(a.periodAccess ?? {}).some((r) => r.closedAt != null));

function useResponsesById(ids: readonly string[]) {
  const fixture = useContext(AssignedResponsesFixture);
  const key = fixture ? '' : ids.join('|');
  const [byId, setById] = useState<Record<string, QuizResponse[]>>({});
  const [subs] = useState(() => new Map<string, () => void>());
  // Subscribes and drops one id at a time, so a new row doesn't restart the others.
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
          collection(db, 'quiz_sessions', id, 'responses'),
          (snap) =>
            setById((prev) => ({
              ...prev,
              [id]: snap.docs.map((d) => d.data() as QuizResponse),
            })),
          (err) => {
            logError('QuizAssignedTab.responses', err, { assignmentId: id });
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
  return fixture ?? byId;
}

const questionCache = new Map<string, Promise<QuizQuestion[] | null>>();

/** Questions for grading counts, loaded once per quiz version. */
function useQuestionsByQuizId(
  metas: readonly QuizMetadata[],
  load: ((quiz: QuizMetadata) => Promise<QuizData | null>) | undefined
) {
  const [byId, setById] = useState<Record<string, QuizQuestion[] | null>>({});
  const key = metas.map((m) => `${m.id}:${m.updatedAt ?? 0}`).join('|');
  useEffect(() => {
    if (!load || !key) return undefined;
    let cancelled = false;
    for (const meta of metas) {
      const cacheKey = `${meta.id}:${meta.updatedAt ?? 0}`;
      let pending = questionCache.get(cacheKey);
      if (!pending) {
        pending = load(meta)
          .then((d) => d?.questions ?? null)
          .catch(() => null)
          .then((qs) => {
            // A failed load is retried next time, never read as nothing to grade.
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

const fmtTime = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

export interface QuizAssignedRowModel {
  id: string;
  status: AssignedStatus;
  assignment: QuizAssignment;
  needsGrading: number | null;
  bells: Record<string, EpochWindow | null>;
  viewOnly: boolean;
  published: boolean;
  /** The session is still active or paused. */
  inProgress: boolean;
  /** Responses so far; null where the row has no listener. */
  responseCount: number | null;
  picked: PickedStudents | null;
}

/** Quiz rows for any Assigned list: the widget tab and the Assignments hub (D18). */
// eslint-disable-next-line react-refresh/only-export-components -- kept beside the tab so parallel slices touch one file
export function useQuizAssignedRows(
  assignments: QuizAssignment[],
  quizzes: QuizMetadata[],
  loadQuizData: ((quiz: QuizMetadata) => Promise<QuizData | null>) | undefined,
  rosters: ClassRoster[]
): { rows: QuizAssignedRowModel[]; now: number } {
  const { featurePermissions } = useAuth();
  const now = useNow();
  const liveIds = useMemo(
    () => assignments.filter(wantsLiveData).map((a) => a.id),
    [assignments]
  );
  const responsesById = useResponsesById(liveIds);

  const gradingMetas = useMemo(() => {
    const wanted = new Set(
      assignments
        .filter((a) =>
          (responsesById[a.id] ?? []).some((r) => r.status === 'completed')
        )
        .map((a) => a.quizId)
    );
    return quizzes.filter((q) => wanted.has(q.id));
  }, [assignments, responsesById, quizzes]);
  const questionsByQuizId = useQuestionsByQuizId(gradingMetas, loadQuizData);

  const rows: QuizAssignedRowModel[] = useMemo(
    () =>
      assignments.map((a) => {
        const responses = wantsLiveData(a) ? (responsesById[a.id] ?? null) : [];
        let needsGrading: number | null = null;
        if (responses) {
          const completed = responses.filter((r) => r.status === 'completed');
          if (completed.length === 0) needsGrading = 0;
          else {
            // Unknown (row stays Active) until the questions load; a quiz no longer in the library stays unknown.
            const qs = questionsByQuizId[a.quizId];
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
        const status = deriveAssignedStatus(
          quizAssignedInput(a, {
            responses,
            needsGrading,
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
          responseCount: wantsLiveData(a) ? (responses?.length ?? null) : null,
          picked,
        };
      }),
    [
      assignments,
      responsesById,
      questionsByQuizId,
      rosters,
      featurePermissions,
      now,
    ]
  );
  return { rows, now };
}

/** The Quiz Assigned tab: one row per assignment, one status per class (ASSIGNED_TAB.md slice 2). */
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
  const { rows, now } = useQuizAssignedRows(
    assignments,
    quizzes,
    loadQuizData,
    rosters
  );

  // D17: only a just-assigned row that nothing has opened yet sits on top.
  const pinned = rows.find((r) => r.id === pinnedId);
  const freshPin =
    pinned &&
    pinned.assignment.createdAt > now - PIN_MS &&
    pinned.status.classes.every(
      (c) => c.status === 'ready' || c.status === 'scheduled'
    )
      ? pinned.id
      : null;

  if (page)
    return (
      <QuizAssignedSplit
        rows={rows}
        now={now}
        loading={loading}
        rosters={rosters}
        lifecycle={lifecycle}
        emptyTitle={emptyTitle}
        emptySub={emptySub}
        metaFor={metaFor}
        handlers={handlers}
      />
    );

  return (
    <AssignedList<QuizAssignedRowModel>
      items={rows}
      titleOf={(r) => r.assignment.quizTitle}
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
          {...handlers}
        />
      )}
    />
  );
};

/** ADR 0018: the Assigned tab as Quiz | Class, each class with one main button. */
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
}) => {
  const { featurePermissions } = useAuth();
  const idOf = (a: QuizAssignment, key: string) =>
    a.periodAccess?.[key]?.rosterId ?? key;
  const items = useMemo(
    () =>
      rows.map((r) => ({
        id: r.id,
        title: r.assignment.quizTitle,
        status: r.status,
        sortAt: r.assignment.createdAt,
        row: r,
      })),
    [rows]
  );
  const { classes, late } = useMemo(() => {
    const byId = new Map<string, SplitClass>();
    const lateIds = new Set<string>();
    for (const r of rows) {
      if (r.status.singleLine && !r.assignment.periodAccess) {
        // Assigned by roster alone: the roster loop below names the class.
        if (r.status.classes.some(stillOpen))
          for (const id of r.assignment.rosterIds ?? []) lateIds.add(id);
        continue;
      }
      for (const c of r.status.classes) {
        const id = idOf(r.assignment, c.key);
        if (!byId.has(id))
          byId.set(id, {
            id,
            label: c.label || id,
            bell: r.bells[c.key] ?? null,
          });
        if (stillOpen(c)) lateIds.add(id);
      }
    }
    for (const roster of rosters)
      if (!byId.has(roster.id))
        byId.set(roster.id, {
          id: roster.id,
          label: roster.name,
          bell: todaysBell(
            { rosterId: roster.id },
            rosters,
            featurePermissions,
            now
          ),
        });
    return { classes: [...byId.values()], late: lateIds };
  }, [rows, rosters, featurePermissions, now]);

  const host = (
    r: QuizAssignedRowModel,
    index: number,
    classKey: string | null
  ) => (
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
  );

  return (
    <AssignedSplit
      items={items}
      classes={classes}
      stillOpen={late}
      nowMs={now}
      loading={loading}
      kindLabel="Quiz"
      searchPlaceholder="Search quizzes"
      emptyTitle={emptyTitle}
      emptySub={emptySub}
      tourWidgetType="quiz"
      renderItem={(it) => host(it.row, 0, null)}
      renderClass={(cls) => (
        <QuizClassPane
          key={cls.id}
          label={cls.label}
          entries={rows.flatMap((r) => {
            if (r.status.singleLine && !r.assignment.periodAccess) {
              const only = r.status.classes[0];
              return only && r.assignment.rosterIds?.includes(cls.id)
                ? [{ r, c: only }]
                : [];
            }
            const c = r.status.classes.find(
              (x) => idOf(r.assignment, x.key) === cls.id
            );
            return c ? [{ r, c }] : [];
          })}
          host={host}
        />
      )}
    />
  );
};

const CLASS_ORDER: Record<AssignedClass['status'], number> = {
  open: 0,
  paused: 0,
  ready: 1,
  scheduled: 2,
  closed: 3,
};

/** One class's assignments: open first, then waiting, then closed; Finished folds away. */
const QuizClassPane: React.FC<{
  label: string;
  entries: { r: QuizAssignedRowModel; c: AssignedClass }[];
  host: (
    r: QuizAssignedRowModel,
    index: number,
    classKey: string | null
  ) => React.ReactNode;
}> = ({ label, entries, host }) => {
  const [showDone, setShowDone] = useState(false);
  if (entries.length === 0)
    return (
      <ScaledEmptyState
        icon={Inbox}
        title={`Nothing assigned to ${label}`}
        subtitle=""
      />
    );
  const rank = (e: { r: QuizAssignedRowModel; c: AssignedClass }) =>
    CLASS_ORDER[e.c.status] -
    (e.c.status === 'closed' && e.r.status.grading === 'needs-grading'
      ? 0.5
      : 0);
  const sorted = [...entries].sort(
    (x, y) =>
      rank(x) - rank(y) || y.r.assignment.createdAt - x.r.assignment.createdAt
  );
  const active = sorted.filter((e) => e.r.status.bucket !== 'done');
  const done = sorted.filter((e) => e.r.status.bucket === 'done');
  return (
    <>
      <h3
        className="font-bold text-slate-800 [overflow-wrap:anywhere]"
        style={{
          fontSize: 'calc(min(18px, 5cqmin) * var(--widget-text-scale, 1))',
          marginBottom: 'min(4px, 1cqmin)',
        }}
      >
        {label}
      </h3>
      {active.map(({ r, c }, n) => host(r, n, c.key))}
      {done.length > 0 && (
        <button
          type="button"
          aria-expanded={showDone}
          onClick={() => setShowDone(!showDone)}
          {...tourFieldAttr(
            'library-shell.assigned-done-section',
            'quiz',
            'class-done'
          )}
          className="flex items-center font-semibold text-slate-500 hover:text-slate-700"
          style={{
            fontSize: 'calc(min(12px, 3.4cqmin) * var(--widget-text-scale, 1))',
            gap: 'min(4px, 1cqmin)',
            paddingTop: 'min(10px, 2.2cqmin)',
          }}
        >
          Finished ({done.length})
          <ChevronDown
            aria-hidden="true"
            className={`transition-transform ${showDone ? 'rotate-180' : ''}`}
            style={{
              width: 'min(13px, 3.6cqmin)',
              height: 'min(13px, 3.6cqmin)',
            }}
          />
        </button>
      )}
      {showDone && done.map(({ r, c }, n) => host(r, active.length + n, c.key))}
    </>
  );
};

/** D11: Close or Leave open for one class left open, with the row's own class actions. */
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
          assignmentId={a.id}
          classIds={a.classIds}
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
  /** The Assignments hub tags its rows as its own (D18). */
  tourWidgetType?: string;
  /** Main-button kinds this list can act on; others show no button. */
  mainKinds?: readonly AssignedStatus['action']['kind'][];
  /** Extra inline items after the status line, such as the hub's kind label. */
  meta?: React.ReactNode;
  /** Hub selection, passed through to the row. */
  selected?: boolean;
  onSelect?: () => void;
  selectAnchor?: TourAnchorAttrs;
  /** ADR 0018: the assignment page design; drops Move to Finished. */
  page?: boolean;
  /** The Quiz | Class layout: every class of this quiz, or the one class picked. */
  split?: { classKey: string | null };
}

/** Puts back what Close for all classes or Move to Finished changed (D10 Undo). */
async function undoClose(
  prev: QuizAssignment,
  uid: string,
  lifecycle: QuizLifecycle
): Promise<void> {
  const assignmentRef = doc(db, 'users', uid, 'quiz_assignments', prev.id);
  const sessionRef = doc(db, 'quiz_sessions', prev.id);
  // A Close held live for scheduled students never ended the run, so only an ended run reopens.
  const ended = (await getDoc(assignmentRef)).data()?.status === 'inactive';
  if (prev.status !== 'inactive' && ended) {
    await lifecycle.reopenAssignment(prev.id);
    if (prev.status === 'active') await lifecycle.resumeAssignment(prev.id);
  }
  // Every class row goes back exactly as it was, times and marks included.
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
  const [heldOpen, setHeldOpen] = useState(false);
  const auth = useAuth();
  const { user } = auth;
  const showJoinCode = canShowJoinCode(auth);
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
  // The stored hold once it arrives, so edits and removals show at once.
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
        // M1: the assignment page's Close asks next about students who didn't submit.
        if (page && !viewOnly && !a.paper && a.periodAccess)
          return setMakeUp({ key });
        // A single-line Close is the whole assignment, so it offers Undo.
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

  // Paper quizzes are never opened online, so they get no class controls.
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
  // The per-student reopen sits under today's Reopen; the chooser offers it (R7).
  const pickStudents = allClosed
    ? built
        .find((m) => m.id === 'reopen')
        ?.submenu?.find((m) => m.id === 'reopen-students')
    : undefined;
  // A paper quiz has no class controls in its panel, so its Close stays in the menu.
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
    tourWidgetType,
    busy,
  });

  // D16 and paper: the link or the scan is still the thing to do while it runs.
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
  // Published rows skip the responses listener, so the text reads the doc.
  const published = !!a.scoreVisibility && a.scoreVisibility !== 'none';
  const detail: string | undefined =
    status.bucket === 'done' && published && !viewOnly
      ? 'Scores published'
      : paper
        ? submitted > 0
          ? `On paper · ${submitted} submitted`
          : 'On paper'
        : undefined;

  const endsAtBell = Object.values(a.periodAccess ?? {}).some(
    (r) => r.bellPeriodId != null
  );
  const footer = [
    endsAtBell ? 'Closes at the end of each class' : 'Closes manually',
    `Assigned ${new Date(a.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`,
    ...(a.code && a.status !== 'inactive' && !a.paper && showJoinCode
      ? [a.code]
      : []),
  ];

  const dialogs = (
    <>
      {heldNotice && noticeStudents.length > 0 && (
        <AssignedHeldDialog
          assignmentId={a.id}
          classIds={a.classIds}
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
  const heldList =
    status.line.kind === 'students-scheduled' ? (
      <AssignedHeldStudents
        assignmentId={a.id}
        classIds={a.classIds}
        students={status.line.students}
        edit={heldEdit(null)}
        onError={(m) => addToast(m, 'error')}
        heading={!page}
      />
    ) : undefined;

  if (split) {
    const one = split.classKey != null;
    const shown = one
      ? status.classes.filter((c) => c.key === split.classKey)
      : status.classes;
    const keyOf = (c: AssignedClass) => (status.singleLine ? null : c.key);
    const mainFor = (c: AssignedClass) => {
      if (legacy) return { label: legacy.label, onClick: legacy.onClick };
      const m = classMain(c, status);
      // View-only shares have no monitor or results.
      if (viewOnly) return null;
      switch (m.kind) {
        case 'monitor':
          return { label: m.label, onClick: () => onMonitor(a) };
        case 'results':
          return { label: m.label, onClick: () => onResults(a) };
        case 'grade':
          return {
            label: needsGrading ? `Grade (${needsGrading})` : 'Grade',
            onClick: () => onResults(a),
          };
        default:
          return {
            label: m.label,
            onClick: () => onClassAction(m.kind as ClassActionKind, keyOf(c)),
          };
      }
    };
    const CLASS_ICON = {
      close: PowerOff,
      pause: Pause,
      reopen: RotateCcw,
      monitor: Eye,
    } as const;
    const classMenu = (c: AssignedClass): LibraryMenuAction[] =>
      onPaper
        ? []
        : classMenuKinds(c)
            .filter((k) => !viewOnly || (k !== 'pause' && k !== 'monitor'))
            .map((k) => ({
              id: `class-${k}`,
              label:
                k === 'close' && c.label && !status.singleLine
                  ? `Close ${c.label}`
                  : k === 'reopen' && c.label && !status.singleLine
                    ? `Reopen ${c.label}`
                    : k === 'close'
                      ? 'Close'
                      : k === 'pause'
                        ? 'Pause'
                        : k === 'reopen'
                          ? 'Reopen'
                          : 'Monitor',
              icon: CLASS_ICON[k as keyof typeof CLASS_ICON],
              disabled: busy,
              onClick: () =>
                k === 'monitor' ? onMonitor(a) : onClassAction(k, keyOf(c)),
            }));
    const heldCount =
      status.line.kind === 'students-scheduled'
        ? status.line.students.length
        : 0;
    const heldToggle = heldCount > 0 && (
      <button
        type="button"
        aria-expanded={heldOpen}
        onClick={() => setHeldOpen(!heldOpen)}
        {...tourFieldAttr(
          'library-shell.assigned-held-toggle',
          tourWidgetType,
          `row-${index + 1}`
        )}
        className="relative touch-target-expand inline-flex items-center font-semibold text-brand-blue-primary hover:underline"
        style={{ gap: 'min(3px, 0.8cqmin)' }}
      >
        {heldCount === 1
          ? '1 student scheduled'
          : `${heldCount} students scheduled`}
        <ChevronDown
          aria-hidden="true"
          className={`shrink-0 transition-transform ${heldOpen ? 'rotate-180' : ''}`}
          style={{
            width: 'min(13px, 3.6cqmin)',
            height: 'min(13px, 3.6cqmin)',
          }}
        />
      </button>
    );
    const rowsFor = (offset: number) =>
      shown.map((c, n) => (
        <AssignedClassRow
          key={c.key}
          title={one ? a.quizTitle : c.label || 'All students'}
          badge={classBadge(c)}
          detail={paper && detail ? detail : classRowDetail(c, now)}
          main={mainFor(c)}
          menuActions={classMenu(c)}
          busy={busy}
          meta={
            one && (meta != null || (c.status === 'closed' && heldToggle)) ? (
              <>
                {meta}
                {c.status === 'closed' && heldToggle}
              </>
            ) : undefined
          }
          tourIndex={offset + n}
          tourWidgetType={tourWidgetType}
        />
      ));
    if (one)
      return (
        <>
          {dialogs}
          {rowsFor(index)}
          {heldOpen && heldList}
        </>
      );
    // Classes live in the Settings dialog; the header names that job too.
    const settingsItem = menuActions.find((m) => m.id === 'settings');
    const editClasses: LibraryMenuAction[] = settingsItem
      ? [
          {
            id: 'edit-classes',
            label: EDIT_CLASSES_LABEL,
            icon: Users2,
            disabled: busy,
            onClick: settingsItem.onClick,
            anchor: tourTypeAttr('library-shell.archive-edit-classes', 'quiz'),
          },
        ]
      : [];
    const headerMenu: LibraryMenuAction[] = [
      ...(viewOnly || menuActions.some((m) => m.id === 'results')
        ? []
        : [
            {
              id: 'results',
              label: 'Results',
              icon: Eye,
              onClick: () => onResults(a),
            },
          ]),
      ...editClasses,
      ...menuActions,
    ];
    return (
      <>
        {dialogs}
        <div
          className="flex items-start justify-between"
          style={{
            gap: 'min(10px, 2.2cqmin)',
            marginBottom: 'min(4px, 1cqmin)',
          }}
        >
          <div className="min-w-0">
            <h3
              className="font-bold text-slate-800 [overflow-wrap:anywhere]"
              style={{
                fontSize:
                  'calc(min(18px, 5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {a.quizTitle}
            </h3>
            {(meta != null || heldCount > 0) && (
              <div
                className="flex flex-wrap items-center text-slate-500"
                style={{
                  fontSize:
                    'calc(min(12.5px, 3.6cqmin) * var(--widget-text-scale, 1))',
                  gap: 'min(6px, 1.4cqmin)',
                  marginTop: 'min(2px, 0.5cqmin)',
                }}
              >
                {heldToggle}
                {meta}
              </div>
            )}
          </div>
          {headerMenu.length > 0 && (
            <OverflowMenu
              items={headerMenu}
              {...libraryMenuProps({
                widgetType: tourWidgetType,
                archive: true,
                anchor: tourTypeAttr(
                  'library-shell.assigned-quiz-menu',
                  tourWidgetType
                ),
              })}
            />
          )}
        </div>
        {heldOpen && heldList}
        <div>{rowsFor(0)}</div>
      </>
    );
  }

  return (
    <>
      {dialogs}
      <AssignedRow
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
        bellLabel={(c) => {
          const w = bells[c.key];
          return w
            ? `${fmtTime(w.openAt)} to ${fmtTime(w.closeAt - BELL_CLOSE_CUSHION_MS)}`
            : null;
        }}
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
        held={heldList}
      />
    </>
  );
};
