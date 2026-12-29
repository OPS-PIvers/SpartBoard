import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  assignedClassSizes,
  pickedStudents,
  type PickedStudents,
} from '@/utils/assignedStudents';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { tourFieldAttr, type TourAnchorAttrs } from '@/config/tourAnchors';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import type {
  ClassRoster,
  FlashcardProgress,
  GuidedLearningResponse,
  MiniAppSubmission,
  WritingResponse,
} from '@/types';
import {
  AssignedList,
  AssignedReopenDialog,
  AssignedRow,
  assignedMenu,
  mainActionLabel,
  type ClassActionKind,
} from '@/components/common/library/assigned';
import {
  QuizAssignedRowHost,
  useQuizAssignedRows,
  type QuizAssignedRowModel,
} from '@/components/widgets/QuizWidget/components/QuizAssignedTab';
import { useAssignedQuizLoaders } from '@/components/widgets/QuizWidget/components/assignedGradingQuiz';
import { useQuestionBanks } from '@/hooks/useQuestionBanks';
import { useQuiz } from '@/hooks/useQuiz';
import { todaysBell } from '@/hooks/usePeriodAccess';
import { usePeriodRunner } from '@/hooks/usePeriodRunner';
import {
  restoreRun,
  useAssignmentClassActions,
  type AssignmentClassCollections,
  type AssignmentLifecycle,
} from '@/hooks/useAssignmentClassActions';
import {
  SESSIONS_COLLECTION_BY_KIND,
  SUBCOLLECTION_BY_KIND,
} from '@/hooks/useAssignmentRosterStatus';
import {
  deriveAssignedStatus,
  runStatus,
  type AssignedActionKind,
  type AssignedExtras,
  type AssignedResponse,
  type AssignedStatus,
} from '@/utils/assignedStatus';
import {
  activityWallAssignedResponse,
  flashcardAssignedResponse,
  guidedLearningAssignedResponse,
  miniAppAssignedResponse,
  writingAssignedResponse,
} from '@/utils/assignedAdapters';
import { useVideoAssignedCounts } from '@/components/widgets/VideoActivityWidget/components/vaAssignedCounts';
import { useGrading } from '@/components/widgets/Writing/components/writingAssignedRules';
import type { WritingGradingField } from '@/components/widgets/Writing/components/writingAssignedFixture';
import { logError } from '@/utils/logError';
import {
  useKindActions,
  useOtherRuns,
  useQuizLifecycle,
  type OtherKind,
  type OtherRun,
} from './assignedRuns';
import {
  UnifiedAssignmentsFixture,
  type AssignmentKind,
  type UnifiedAssignmentRow,
  type UnifiedAssignmentSources,
} from './useUnifiedAssignments';
import {
  AssignedCountsRequest,
  useAskedCounts,
} from '@/components/common/library/assigned/assignedCounts';

const HUB = 'assignments-hub';
const HUB_MAIN_KINDS: readonly AssignedActionKind[] = [
  'open',
  'resume',
  'monitor',
  'choose-class',
];

const PAGE_MAIN_KINDS: readonly AssignedActionKind[] = [
  ...HUB_MAIN_KINDS,
  'grade',
];

interface OtherRowModel {
  id: string;
  kind: OtherKind;
  title: string;
  status: AssignedStatus;
  run: OtherRun;
  needsGrading: number | null;
  picked: PickedStudents | null;
}

type HubItem =
  | { id: string; status: AssignedStatus; quiz: QuizAssignedRowModel }
  | { id: string; status: AssignedStatus; other: OtherRowModel };

function wantsLiveData(run: OtherRun): boolean {
  const ended = runStatus(run.status) === 'inactive';
  const published = !!run.scoreVisibility && run.scoreVisibility !== 'none';
  if (ended && (run.doneAt != null || published)) return false;
  return (
    !ended ||
    run.closedAt != null ||
    Object.values(run.periodAccess ?? {}).some((r) => r.closedAt != null)
  );
}

const UNGRADED: WritingGradingField = { grading: { mode: 'ungraded' } };

const miniAppByClass = (kind: OtherKind, run: OtherRun) =>
  kind === 'mini-app' && Object.keys(run.periodAccess ?? {}).length > 1;

const pathOf = (kind: OtherKind, sessionId: string) =>
  `${SESSIONS_COLLECTION_BY_KIND[kind]}/${sessionId}/${SUBCOLLECTION_BY_KIND[kind]}`;

function useResponsesByPath(paths: readonly string[]) {
  const key = paths.join('|');
  const [byPath, setByPath] = useState<Record<string, unknown[]>>({});
  const [subs] = useState(() => new Map<string, () => void>());
  useEffect(() => {
    const wanted = new Set(key ? key.split('|') : []);
    for (const [p, unsub] of subs)
      if (!wanted.has(p)) {
        unsub();
        subs.delete(p);
      }
    for (const p of wanted) {
      if (subs.has(p)) continue;
      subs.set(
        p,
        onSnapshot(
          collection(db, p),
          (snap) =>
            setByPath((prev) => ({
              ...prev,
              [p]: snap.docs.map((d) => ({ ...d.data(), docId: d.id })),
            })),
          (err) => {
            logError('HubAssignedList.responses', err, { path: p });
            setByPath((prev) =>
              Object.fromEntries(
                Object.entries(prev).filter(([path]) => path !== p)
              )
            );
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
  return byPath;
}

function tally(
  kind: Exclude<OtherKind, 'video-activity'>,
  docs: readonly unknown[],
  onlyClass?: string,
  writing?: WritingGradingField | null
): { responses: AssignedResponse[]; needsGrading: number | null } {
  switch (kind) {
    case 'guided-learning':
      return {
        responses: (docs as GuidedLearningResponse[]).map(
          guidedLearningAssignedResponse
        ),
        needsGrading: 0,
      };
    case 'mini-app':
      return {
        responses: (docs as MiniAppSubmission[]).map((d) =>
          miniAppAssignedResponse(onlyClass, undefined, undefined, d.staffEmail)
        ),
        needsGrading: 0,
      };
    case 'flashcards':
      return {
        responses: (docs as (FlashcardProgress & { docId: string })[]).map(
          (d) => flashcardAssignedResponse(d, d.docId)
        ),
        needsGrading: 0,
      };
    case 'activity-wall': {
      const authors = new Set(
        (docs as { authorUid?: string; authorRole?: string }[])
          .filter((d) => d.authorRole !== 'teacher')
          .map((d, i) => d.authorUid ?? `post-${i}`)
      );
      return {
        responses: [...authors].map(() => activityWallAssignedResponse()),
        needsGrading: 0,
      };
    }
    case 'writing': {
      const graded = writing ? writing.grading.mode !== 'ungraded' : null;
      const waiting = (r: WritingResponse) => r.status === 'turned-in';
      const list = docs as WritingResponse[];
      return {
        responses: list.map((r) => {
          const base = writingAssignedResponse(r);
          return base.submitted && graded != null
            ? { ...base, needsGrade: graded && waiting(r) }
            : base;
        }),
        needsGrading:
          graded == null ? null : graded ? list.filter(waiting).length : 0,
      };
    }
  }
}

interface HubAssignedListProps {
  rows: readonly UnifiedAssignmentRow[];
  sources: UnifiedAssignmentSources;
  loading: boolean;
  rosters: ClassRoster[];
  selectedId: string | null;
  onSelect: (id: string, open?: boolean) => void;
  opensPages?: boolean;
  kindLabel: (kind: AssignmentKind) => string;
}

const KindMeta: React.FC<{ label: string }> = ({ label }) => (
  <span className="whitespace-nowrap text-slate-500">{label}</span>
);

export const HubAssignedList: React.FC<HubAssignedListProps> = ({
  rows,
  sources,
  loading,
  rosters,
  selectedId,
  onSelect,
  opensPages = false,
  kindLabel,
}) => {
  const { user, featurePermissions, orgId } = useAuth();
  const uid = user?.uid;
  const fixture = useContext(UnifiedAssignmentsFixture);
  const library = useQuiz(fixture ? undefined : uid);
  const quizzes = fixture?.quizzes ?? library.quizzes;
  const loadQuizData = fixture?.loadQuizData ?? library.loadQuizData;
  const { loadBankData } = useQuestionBanks(undefined);
  const quizLoaders = useAssignedQuizLoaders(uid, loadQuizData, loadBankData);
  const {
    rows: quizRows,
    now,
    askCounts: askQuizCounts,
  } = useQuizAssignedRows(
    sources.quiz.assignments,
    quizzes,
    quizLoaders,
    rosters
  );

  const runs = useOtherRuns(sources);
  const [asked, askOtherCounts] = useAskedCounts();
  const askCounts = useCallback(
    (id: string) => {
      askQuizCounts(id);
      askOtherCounts(id);
    },
    [askQuizCounts, askOtherCounts]
  );

  const loadedRuns = useMemo(
    () => runs.filter((r) => wantsLiveData(r.run) || asked.has(r.run.id)),
    [runs, asked]
  );
  const loadedPaths = useMemo(
    () =>
      loadedRuns
        .filter((r) => r.kind !== 'video-activity')
        .map((r) => pathOf(r.kind, r.run.sessionId ?? r.run.id)),
    [loadedRuns]
  );
  const responsesByPath = useResponsesByPath(loadedPaths);
  const videoCounts = useVideoAssignedCounts(
    sources.videoActivity.assignments,
    useMemo(
      () =>
        loadedRuns
          .filter((r) => r.kind === 'video-activity')
          .map((r) => r.run.id),
      [loadedRuns]
    ),
    now
  );
  const writingGrading = useGrading(
    useMemo(
      () =>
        runs
          .filter((r) => r.kind === 'writing' && wantsLiveData(r.run))
          .map((r) => r.run.id),
      [runs]
    )
  );

  const otherRows = useMemo<OtherRowModel[]>(
    () =>
      runs.map(({ kind, title, run, adapt }) => {
        const live = wantsLiveData(run);
        const writing =
          kind !== 'writing'
            ? null
            : live
              ? (writingGrading[run.id] ?? null)
              : UNGRADED;
        const classKeys = Object.keys(run.periodAccess ?? {});
        const docs =
          kind !== 'video-activity' && (live || asked.has(run.id))
            ? responsesByPath[pathOf(kind, run.sessionId ?? run.id)]
            : undefined;
        const loaded =
          kind === 'video-activity'
            ? videoCounts[run.id]
            : docs &&
              tally(
                kind,
                docs,
                classKeys.length === 1 ? classKeys[0] : undefined,
                writing
              );
        const counted =
          loaded ?? (live ? null : { responses: [], needsGrading: 0 });
        const byClassApp =
          miniAppByClass(kind, run) && run.resultsVersion === 2;
        const needsGrading = !live
          ? 0
          : byClassApp && docs?.length
            ? null
            : (counted?.needsGrading ?? null);
        const picked = pickedStudents(run, rosters, orgId);
        const extras: AssignedExtras = {
          responses: counted?.responses ?? null,
          needsGrading,
          countsKnown: loaded != null,
          classSizes: assignedClassSizes(run, rosters, orgId),
          bellFor: (access) =>
            todaysBell(access, rosters, featurePermissions, now),
        };
        const input = adapt(extras, writing);
        return {
          id: run.id,
          kind,
          title,
          run,
          needsGrading,
          status: deriveAssignedStatus(input, now),
          picked,
        };
      }),
    [
      runs,
      responsesByPath,
      videoCounts,
      writingGrading,
      rosters,
      orgId,
      featurePermissions,
      now,
      asked,
    ]
  );

  const items = useMemo<HubItem[]>(() => {
    const quizById = new Map(quizRows.map((r) => [r.id, r]));
    const otherByKey = new Map(otherRows.map((r) => [`${r.kind}:${r.id}`, r]));
    const out: HubItem[] = [];
    for (const row of rows) {
      if (row.kind === 'quiz') {
        const q = quizById.get(row.id);
        if (q) out.push({ id: `quiz:${q.id}`, status: q.status, quiz: q });
      } else {
        const o = otherByKey.get(`${row.kind}:${row.id}`);
        if (o)
          out.push({ id: `${o.kind}:${o.id}`, status: o.status, other: o });
      }
    }
    return out;
  }, [rows, quizRows, otherRows]);

  const quizLifecycle = useQuizLifecycle(sources);
  const kindActions = useKindActions(sources, uid);

  const pick = (id: string) => () => onSelect(id);
  const monitor = (id: string) => () => onSelect(id, true);
  const rowAnchor = (index: number) =>
    tourFieldAttr('assignments-hub.row', HUB, `row-${index + 1}`);

  return (
    <AssignedCountsRequest.Provider value={askCounts}>
      <AssignedList<HubItem>
        items={items}
        titleOf={(i) =>
          'quiz' in i ? i.quiz.assignment.quizTitle : i.other.title
        }
        targetsOf={(i) => ('quiz' in i ? i.quiz.assignment : i.other.run)}
        rosters={rosters}
        loading={loading}
        emptyTitle="Nothing active"
        emptySub=""
        tourWidgetType={HUB}
        renderRow={(item, index) =>
          'quiz' in item ? (
            <QuizAssignedRowHost
              row={item.quiz}
              index={index}
              now={now}
              rosters={rosters}
              lifecycle={quizLifecycle}
              onMonitor={monitor(item.quiz.id)}
              onResults={monitor(item.quiz.id)}
              legacyPrimary={() => null}
              menu={() => []}
              tourWidgetType={HUB}
              mainKinds={opensPages ? PAGE_MAIN_KINDS : HUB_MAIN_KINDS}
              meta={<KindMeta label={kindLabel('quiz')} />}
              selected={selectedId === item.quiz.id}
              onSelect={pick(item.quiz.id)}
              selectAnchor={rowAnchor(index)}
            />
          ) : (
            <OtherRowHost
              row={item.other}
              index={index}
              now={now}
              rosters={rosters}
              actions={kindActions[item.other.kind] ?? null}
              mainKinds={opensPages ? PAGE_MAIN_KINDS : HUB_MAIN_KINDS}
              meta={<KindMeta label={kindLabel(item.other.kind)} />}
              selected={selectedId === item.other.id}
              onSelect={pick(item.other.id)}
              onMonitor={monitor(item.other.id)}
              selectAnchor={rowAnchor(index)}
            />
          )
        }
      />
    </AssignedCountsRequest.Provider>
  );
};

const NO_COLLECTIONS: AssignmentClassCollections = {
  sessionCollection: '',
  assignmentCollection: '',
};
const NO_LIFECYCLE: AssignmentLifecycle = {
  end: () => Promise.resolve(),
  reopen: () => Promise.resolve(),
};

interface OtherRowHostProps {
  row: OtherRowModel;
  index: number;
  now: number;
  rosters: ClassRoster[];
  actions: {
    collections: AssignmentClassCollections;
    lifecycle: AssignmentLifecycle;
  } | null;
  mainKinds: readonly AssignedActionKind[];
  meta: React.ReactNode;
  selected: boolean;
  onSelect: () => void;
  onMonitor: () => void;
  selectAnchor: TourAnchorAttrs;
}

const OtherRowHost: React.FC<OtherRowHostProps> = ({
  row,
  index,
  now,
  rosters,
  actions,
  mainKinds,
  meta,
  selected,
  onSelect,
  onMonitor,
  selectAnchor,
}) => {
  const { status, run, title, kind } = row;
  const { addToast } = useDashboard();
  const { user } = useAuth();
  const uid = user?.uid;
  const classActions = useAssignmentClassActions(
    actions ? run : null,
    actions?.collections ?? NO_COLLECTIONS,
    actions?.lifecycle ?? NO_LIFECYCLE,
    rosters
  );
  const hasActions = actions != null;
  const undo = (prev: OtherRun, closeOnly: boolean): Promise<void> | void => {
    if (closeOnly && kind !== 'writing')
      return classActions.reopenClass(null).then(() => undefined);
    if (uid && actions)
      return restoreRun(prev, uid, actions.collections, actions.lifecycle);
  };
  const exec = usePeriodRunner('HubAssignedList.class');
  const [busy, setBusy] = useState(false);
  const runBusy = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await exec(fn);
    } finally {
      setBusy(false);
    }
  };

  const onClassAction = (kind: ClassActionKind, key: string | null) => {
    if (kind === 'monitor' || !hasActions) return onMonitor();
    switch (kind) {
      case 'open':
      case 'resume':
        return void runBusy(() => classActions.openClass(key));
      case 'pause':
        return void runBusy(() => classActions.pauseClass(key));
      case 'close':
        if (key == null) return closeSingle();
        return void runBusy(() => classActions.closeClass(key));
      case 'reopen':
        return void runBusy(() => classActions.reopenClass(key));
    }
  };

  const [reopening, setReopening] = useState(false);
  const closeSingle = () =>
    void runBusy(async () => {
      const prev = run;
      await classActions.closeClass(null);
      addToast(`${title} is closed.`, 'success', {
        label: 'Undo',
        onClick: () => void exec(async () => undo(prev, true)),
      });
    });
  const closeWithUndo = (moveToDone: boolean) => {
    const prev = run;
    void runBusy(async () => {
      await (moveToDone ? classActions.moveToDone() : classActions.closeAll());
      addToast(
        moveToDone
          ? `${title} moved to Finished.`
          : `${title} is closed for all classes.`,
        'success',
        {
          label: 'Undo',
          onClick: () => void exec(async () => undo(prev, false)),
        }
      );
    });
  };
  const viewOnly = status.line.kind === 'view-only';
  const menuActions = hasActions
    ? assignedMenu({
        status,
        viewOnly,
        items: [],
        published: false,
        onCloseAll: () => closeWithUndo(false),
        onMoveToDone: () => closeWithUndo(true),
        onReopen: viewOnly
          ? () => onClassAction('reopen', null)
          : () => setReopening(true),
        tourWidgetType: HUB,
        busy,
      })
    : [];

  const acts =
    mainKinds.includes(status.action.kind) &&
    (hasActions || ['monitor', 'grade'].includes(status.action.kind));
  const onMain = () => {
    const { kind, classKey } = status.action;
    if (kind === 'open' || kind === 'resume') onClassAction(kind, classKey);
    else onMonitor();
  };

  return (
    <>
      {reopening && (
        <AssignedReopenDialog
          title={title}
          status={status}
          onReopen={(key) => runBusy(() => classActions.reopenClass(key))}
          onClose={() => setReopening(false)}
        />
      )}
      <AssignedRow
        assignment={run}
        title={title}
        status={status}
        nowMs={now}
        mainLabel={
          acts ? mainActionLabel(status.action, row.needsGrading) : null
        }
        onMain={onMain}
        onClassAction={onClassAction}
        classControls={hasActions}
        canPause={!!actions?.lifecycle.pause}
        meta={meta}
        menuActions={menuActions}
        busy={busy}
        tourIndex={index}
        tourWidgetType={HUB}
        selected={selected}
        onSelect={onSelect}
        selectAnchor={selectAnchor}
        hideCounts={miniAppByClass(row.kind, run)}
        picked={row.picked}
        periodAccess={run.periodAccess}
      />
    </>
  );
};
