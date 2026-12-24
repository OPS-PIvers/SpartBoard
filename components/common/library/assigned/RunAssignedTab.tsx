import { heldOf } from '@/utils/assignedStatus';
import React, { useCallback, useContext, useEffect, useState } from 'react';
import { collection, onSnapshot, type DocumentData } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import type { AssignmentKind, ClassRoster, StudentTargetRef } from '@/types';
import {
  pickedClassSizes,
  pickedStudents,
  type PickedStudents,
} from '@/utils/assignedStudents';
import { todaysBell } from '@/hooks/usePeriodAccess';
import { usePeriodRunner } from '@/hooks/usePeriodRunner';
import {
  restoreRun,
  useAssignmentClassActions,
  type AssignmentClassCollections,
  type AssignmentLifecycle,
  type AssignmentRun,
} from '@/hooks/useAssignmentClassActions';
import {
  deriveAssignedStatus,
  runStatus,
  scoresShown,
  type AssignedClass,
  type AssignedExtras,
  type AssignedInput,
  type AssignedResponse,
  type AssignedStatus,
} from '@/utils/assignedStatus';
import type { EpochWindow } from '@/utils/periodPlan';
import { logError } from '@/utils/logError';
import { runClassIds } from '@/utils/resolveAssignmentTargets';
import type { LibraryMenuAction } from '../types';
import { AssignedList } from './AssignedList';
import { AssignedSplitTab } from './AssignedSplitTab';
import { AssignedSplitRows } from './AssignedSplitRows';
import { AssignedLeftOpenFlag } from './AssignedLeftOpenFlag';
import { AssignedRow } from './AssignedRow';
import { AssignedReopenDialog } from './AssignedReopenDialog';
import { AssignmentMakeUp } from './AssignmentMakeUp';
import { AssignedHeldStudents } from './HeldStudents';
import { assignedMenu } from './assignedMenu';
import { useAssignedBulkOps } from './assignedBulkContext';
import { RunAssignedResponsesFixture } from './runAssignedFixture';
import { AssignedCountsRequest, useAskedCounts } from './assignedCounts';
import type { SettingItem } from './AssignmentSettingsCard';
import { commonSettings } from './assignmentSettings';
import {
  classBellText,
  closeText,
  detailText,
  mainActionLabel,
  type ClassActionKind,
} from './assignedWording';

export interface RunAssignment extends AssignmentRun {
  createdAt: number;
  rosterIds?: string[];
  scoreVisibility?: string | null;
  targetMode?: 'class' | 'students';
  targetStudents?: StudentTargetRef[];
  classIds?: string[];
  excludedTargets?: StudentTargetRef[];
}

export interface RunAssignedTabProps<A extends RunAssignment> {
  assignments: readonly A[];
  loading: boolean;
  rosters: readonly ClassRoster[];
  collections: AssignmentClassCollections;
  lifecycle: AssignmentLifecycle | null;
  tourWidgetType: string;
  emptyTitle: string;
  emptySub: string;
  title: (a: A) => string;
  viewOnly: (a: A) => boolean;
  toInput: (a: A, extras: AssignedExtras) => AssignedInput;
  responsesPath: (a: A) => string;
  toResponses: (a: A, docs: DocumentData[]) => AssignedResponse[];
  classCounts?: (a: A) => boolean;
  onMonitor?: (a: A) => void;
  onResults?: (a: A) => void;
  onPublish?: (a: A) => void;
  fallbackPrimary: (a: A) => { label: string; onClick: () => void } | null;
  menu: (a: A) => LibraryMenuAction[];
  replacedMenuIds: readonly string[];
  footer?: React.ReactNode;
  publishes?: (a: A) => boolean;
  normalize?: (a: A, nowMs: number) => A;
  submits?: (a: A) => boolean;
  footerLead?: (a: A) => string | null;
  settingsOf?: (a: A) => SettingItem[];
  onBulkDelete?: (assignments: A[]) => Promise<number>;
  onBulkPublish?: (assignments: A[]) => void | Promise<boolean>;
  split?: { kindLabel: string; searchPlaceholder: string };
  makeUp?: { kind: AssignmentKind; accent?: string };
}

const TICK_MS = 30_000;
const PIN_MS = 15 * 60_000;

function wantsLiveData(
  a: RunAssignment,
  viewOnly: boolean,
  publishes: boolean
): boolean {
  if (viewOnly) return false;
  const ended = runStatus(a.status) === 'inactive';
  if (!ended) return true;
  if (!publishes || a.doneAt != null || scoresShown(a.scoreVisibility))
    return false;
  return (
    a.closedAt != null ||
    Object.values(a.periodAccess ?? {}).some((r) => r.closedAt != null)
  );
}

function useRunResponses<A extends RunAssignment>(
  live: readonly A[],
  pathOf: (a: A) => string,
  toResponses: (a: A, docs: DocumentData[]) => AssignedResponse[]
): Record<string, readonly AssignedResponse[] | null> {
  const fixture = useContext(RunAssignedResponsesFixture);
  const key = fixture ? '' : live.map((a) => `${a.id}=${pathOf(a)}`).join('|');
  const [raw, setRaw] = useState<Record<string, DocumentData[]>>({});
  const [subs] = useState(() => new Map<string, () => void>());
  useEffect(() => {
    const wanted = new Map(
      (key ? key.split('|') : []).map((pair) => {
        const at = pair.indexOf('=');
        return [pair.slice(0, at), pair.slice(at + 1)] as const;
      })
    );
    for (const [id, unsub] of subs)
      if (!wanted.has(id)) {
        unsub();
        subs.delete(id);
      }
    for (const [id, path] of wanted) {
      if (subs.has(id)) continue;
      subs.set(
        id,
        onSnapshot(
          collection(db, path),
          (snap) =>
            setRaw((prev) => ({
              ...prev,
              [id]: snap.docs.map((d) => d.data()),
            })),
          (err) => {
            logError('RunAssignedTab.responses', err, { assignmentId: id });
            setRaw((prev) => ({ ...prev, [id]: [] }));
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
  if (fixture) return fixture;
  const out: Record<string, readonly AssignedResponse[] | null> = {};
  for (const a of live) {
    const docs = raw[a.id];
    out[a.id] = docs ? toResponses(a, docs) : null;
  }
  return out;
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(t);
  }, []);
  return now;
}

interface RowModel<A> {
  id: string;
  status: AssignedStatus;
  assignment: A;
  bells: Record<string, EpochWindow | null>;
  viewOnly: boolean;
  published: boolean;
  inProgress: boolean;
  picked: PickedStudents | null;
  closes: string | null;
}

export function RunAssignedTab<A extends RunAssignment>(
  props: RunAssignedTabProps<A>
): React.ReactElement {
  const {
    assignments: stored,
    loading,
    rosters,
    tourWidgetType,
    emptyTitle,
    emptySub,
    viewOnly,
    toInput,
    responsesPath,
    toResponses,
    footer,
    publishes,
    normalize,
    onBulkDelete,
    onBulkPublish,
    split,
  } = props;
  const { featurePermissions } = useAuth();
  const now = useNow();
  const assignments = normalize ? stored.map((a) => normalize(a, now)) : stored;
  const wants = (a: A) => wantsLiveData(a, viewOnly(a), publishes?.(a) ?? true);
  const [asked, askCounts] = useAskedCounts();
  const loads = (a: A) => wants(a) || (!viewOnly(a) && asked.has(a.id));
  const responsesById = useRunResponses(
    assignments.filter(loads),
    responsesPath,
    toResponses
  );

  const rows: RowModel<A>[] = assignments.map((a) => {
    const loaded = loads(a) ? (responsesById[a.id] ?? null) : null;
    const responses = wants(a) ? loaded : (loaded ?? []);
    const bellFor = (access: { rosterId?: string }) =>
      todaysBell(access, rosters, featurePermissions, now);
    const sizeOf = (rosterId: string | undefined) => {
      const r = rosters.find((x) => x.id === rosterId);
      return r && r.students.length > 0 ? r.students.length : undefined;
    };
    const bells: Record<string, EpochWindow | null> = {};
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
      toInput(a, {
        responses,
        needsGrading: 0,
        countsKnown: loaded != null || viewOnly(a),
        classSizes: sizes,
        bellFor,
      }),
      now
    );
    return {
      id: a.id,
      status,
      assignment: a,
      bells,
      viewOnly: viewOnly(a),
      published: scoresShown(a.scoreVisibility),
      inProgress: runStatus(a.status) !== 'inactive',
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

  const fresh = rows
    .filter(
      (r) =>
        r.assignment.createdAt > now - PIN_MS &&
        r.status.bucket === 'active' &&
        r.status.classes.every(
          (c) => c.status === 'ready' || c.status === 'scheduled'
        )
    )
    .sort((a, b) => b.assignment.createdAt - a.assignment.createdAt)[0];

  if (split)
    return (
      <AssignedCountsRequest.Provider value={askCounts}>
        <AssignedSplitTab<RowModel<A>>
          rows={rows}
          titleOf={(r) => props.title(r.assignment)}
          rosters={rosters}
          now={now}
          loading={loading}
          kindLabel={split.kindLabel}
          searchPlaceholder={split.searchPlaceholder}
          emptyTitle={emptyTitle}
          emptySub={emptySub}
          tourWidgetType={tourWidgetType}
          host={(row, index, classKey) => (
            <RunAssignedRowHost<A>
              key={`${row.id}:${classKey ?? ''}`}
              row={row}
              index={index}
              now={now}
              classKey={classKey}
              {...props}
            />
          )}
        />
        {footer}
      </AssignedCountsRequest.Provider>
    );

  return (
    <AssignedCountsRequest.Provider value={askCounts}>
      <div className="flex flex-col">
        <AssignedList<RowModel<A>>
          items={rows}
          titleOf={(r) => props.title(r.assignment)}
          targetsOf={(r) => r.assignment}
          rosters={rosters}
          loading={loading}
          pinnedId={fresh?.id ?? null}
          emptyTitle={emptyTitle}
          emptySub={emptySub}
          tourWidgetType={tourWidgetType}
          bulk={
            onBulkDelete
              ? {
                  remove: (rs) => onBulkDelete(rs.map((r) => r.assignment)),
                  publish: onBulkPublish
                    ? (rs) => onBulkPublish(rs.map((r) => r.assignment))
                    : undefined,
                  canPublish: (r) => publishes?.(r.assignment) ?? true,
                }
              : undefined
          }
          renderLeftOpen={(row, cls, index, leaveOpen) => (
            <RunLeftOpenHost<A>
              row={row}
              cls={cls}
              index={index}
              onLeaveOpen={leaveOpen}
              {...props}
            />
          )}
          renderRow={(row, index) => (
            <RunAssignedRowHost<A>
              row={row}
              index={index}
              now={now}
              {...props}
            />
          )}
        />
        {footer}
      </div>
    </AssignedCountsRequest.Provider>
  );
}

const NO_LIFECYCLE: AssignmentLifecycle = {
  end: () => Promise.reject(new Error('Sign in to change this.')),
  reopen: () => Promise.reject(new Error('Sign in to change this.')),
};

function RunLeftOpenHost<A extends RunAssignment>({
  row,
  cls,
  index,
  onLeaveOpen,
  rosters,
  collections,
  lifecycle,
  tourWidgetType,
  title,
}: RunAssignedTabProps<A> & {
  row: RowModel<A>;
  cls: AssignedClass;
  index: number;
  onLeaveOpen: () => void;
}): React.ReactElement {
  const a = row.assignment;
  const actions = useAssignmentClassActions(
    a,
    collections,
    lifecycle ?? NO_LIFECYCLE,
    rosters
  );
  const run = usePeriodRunner('RunAssignedTab.leftOpen');
  const [busy, setBusy] = useState(false);
  const single = row.status.singleLine;
  return (
    <AssignedLeftOpenFlag
      title={title(a)}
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
      tourWidgetType={tourWidgetType}
    />
  );
}

function RunAssignedRowHost<A extends RunAssignment>({
  row,
  index,
  now,
  rosters,
  collections,
  lifecycle: lifecycleProp,
  tourWidgetType,
  title: titleOf,
  viewOnly: viewOnlyOf,
  classCounts,
  onMonitor,
  onResults,
  onPublish,
  fallbackPrimary,
  menu,
  replacedMenuIds,
  submits,
  footerLead,
  settingsOf,
  split,
  makeUp: makeUpKind,
  classKey: splitKey,
}: RunAssignedTabProps<A> & {
  row: RowModel<A>;
  index: number;
  now: number;
  classKey?: string | null;
}): React.ReactElement {
  const { assignment: a, status, bells } = row;
  const { user } = useAuth();
  const { addToast } = useDashboard();
  const lifecycle = lifecycleProp ?? NO_LIFECYCLE;
  const actions = useAssignmentClassActions(a, collections, lifecycle, rosters);
  const run = usePeriodRunner('RunAssignedTab.class');
  const [busy, setBusy] = useState(false);
  const exec = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await run(fn);
    } finally {
      setBusy(false);
    }
  };
  const title = titleOf(a);
  const viewOnly = viewOnlyOf(a);
  const monitor = onMonitor ?? onResults;

  const onClassAction = (kind: ClassActionKind, key: string | null) => {
    switch (kind) {
      case 'open':
      case 'resume':
        return void exec(() => actions.openClass(key));
      case 'pause':
        return void exec(() => actions.pauseClass(key));
      case 'close':
        if (split && makeUpKind && !viewOnly && a.periodAccess)
          return setMakeUp({ key });
        if (key == null)
          return withUndo(
            () => actions.closeAll(),
            viewOnly ? 'Share closed.' : `${title} is closed.`
          );
        return void exec(() => actions.closeClass(key));
      case 'reopen':
        return void exec(() => actions.reopenClass(key));
      case 'monitor':
        return monitor?.(a);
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
      logError('RunAssignedTab.makeUpClose', err);
      addToast('Could not close the class. Try again.', 'error');
      throw err;
    }
  }, [makeUpKey, actions, addToast]);
  const endMakeUp = useCallback(() => setMakeUp(null), []);
  const makeUpKey0 =
    makeUp && (makeUp.key ?? Object.keys(a.periodAccess ?? {})[0] ?? '');
  const makeUpDialog = makeUp && makeUpKind && user && (
    <AssignmentMakeUp
      title={title}
      classLabel={
        (makeUp.key != null
          ? status.classes.find((c) => c.key === makeUp.key)?.label
          : status.classes[0]?.label) ?? title
      }
      accent={makeUpKind.accent}
      target={{
        kind: makeUpKind.kind,
        sessionId: a.sessionId ?? a.id,
        classIds: a.classIds,
        rosterId:
          a.periodAccess?.[makeUpKey0 ?? '']?.rosterId ?? makeUpKey0 ?? '',
        targetMode: a.targetMode,
        targetStudents: a.targetStudents,
        excludedTargets: a.excludedTargets,
      }}
      docs={{
        sessionCollection: collections.sessionCollection,
        sessionId: a.sessionId ?? a.id,
        assignmentCollection: collections.assignmentCollection,
        assignmentId: a.id,
        teacherUid: a.teacherUid,
      }}
      rosters={[...rosters]}
      close={closeForMakeUp}
      onDone={endMakeUp}
    />
  );

  const withUndo = (act: () => Promise<void>, message: string) => {
    const prev = a;
    void exec(async () => {
      await act();
      addToast(message, 'success', {
        label: 'Undo',
        onClick: () => {
          if (!user?.uid) return;
          const uid = user.uid;
          void run(() => restoreRun(prev, uid, collections, lifecycle));
        },
      });
    });
  };

  const allClosed = status.classes.every((c) => c.status === 'closed');
  const [reopening, setReopening] = useState(false);
  const undoFor = (prev: A) => async () => {
    if (user?.uid) await restoreRun(prev, user.uid, collections, lifecycle);
  };
  useAssignedBulkOps({
    close: allClosed
      ? undefined
      : async () => {
          const undo = undoFor(a);
          await actions.closeAll();
          return undo;
        },
    moveToDone:
      status.bucket === 'active' && !viewOnly
        ? async () => {
            const undo = undoFor(a);
            await actions.moveToDone();
            return undo;
          }
        : undefined,
  });
  const replaced = new Set(replacedMenuIds);
  const menuActions = assignedMenu({
    status,
    viewOnly,
    items: menu(a).filter((m) => !replaced.has(m.id)),
    published: row.published,
    onCloseAll: () =>
      withUndo(() => actions.closeAll(), `${title} is closed for all classes.`),
    onMoveToDone: split
      ? undefined
      : () =>
          withUndo(() => actions.moveToDone(), `${title} moved to Finished.`),
    page: !!split,
    onReopen: viewOnly
      ? () => onClassAction('reopen', null)
      : () => setReopening(true),
    tourWidgetType,
    busy,
  });

  const fallback = fallbackPrimary(a);
  const { kind, classKey } = status.action;
  const handlerFor = (): (() => void) | null => {
    switch (kind) {
      case 'open':
      case 'resume':
        return () => onClassAction(kind, classKey);
      case 'monitor':
        return monitor ? () => monitor(a) : null;
      case 'publish': {
        const publish = onPublish ?? onResults;
        return publish ? () => publish(a) : null;
      }
      case 'choose-class':
        return () => undefined;
      default:
        return onResults ? () => onResults(a) : null;
    }
  };
  const derived = viewOnly ? null : handlerFor();
  const useFallback = !derived && (!viewOnly || !allClosed);
  const mainLabel = derived
    ? mainActionLabel(status.action, 0)
    : useFallback
      ? (fallback?.label ?? null)
      : null;
  const onMain = derived ?? (() => fallback?.onClick());

  const turnsIn = submits ? submits(a) : true;
  const counts = turnsIn && (classCounts ? classCounts(a) : true);
  const submitted = status.classes.reduce((n, c) => n + c.submitted, 0);
  const detail: string | undefined =
    status.bucket === 'done' && scoresShown(a.scoreVisibility) && !viewOnly
      ? 'Scores published'
      : !counts && (!status.singleLine || !turnsIn) && !viewOnly
        ? [
            ...(turnsIn &&
            submitted > 0 &&
            status.classes.some((c) => c.status !== 'ready')
              ? [`${submitted} submitted`]
              : []),
            detailText(status, now, false),
          ]
            .filter(Boolean)
            .join(' · ')
        : undefined;

  const lead = footerLead?.(a);
  const footer = [
    ...(lead ? [lead] : []),
    ...(row.closes ? [row.closes] : []),
    `Assigned ${new Date(a.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`,
  ];

  const reopenDialog = reopening && (
    <AssignedReopenDialog
      title={title}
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
          title={title}
          status={status}
          now={now}
          classKey={splitKey ?? null}
          index={index}
          tourWidgetType={tourWidgetType}
          viewOnly={viewOnly}
          busy={busy}
          override={viewOnly && !allClosed ? fallback : null}
          fallback={viewOnly ? null : fallback}
          canPause={!viewOnly && !!lifecycle.pause}
          onMonitor={monitor ? () => monitor(a) : undefined}
          onResults={onResults ? () => onResults(a) : undefined}
          onClassAction={onClassAction}
          classCounts={counts}
          summary={detail}
          settings={
            splitKey == null
              ? (settingsOf?.(a) ?? commonSettings(a))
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
                        id: a.sessionId ?? a.id,
                        classIds: runClassIds(a, rosters),
                        targetMode: a.targetMode,
                        targetStudents: a.targetStudents,
                      }}
                      anchor={anchor}
                      students={heldOf(status)}
                      edit={
                        user?.uid === a.teacherUid && !collections.writer
                          ? {
                              teacherUid: a.teacherUid,
                              assignmentId: a.id,
                              hold: a.passHold,
                              docs: {
                                sessionCollection:
                                  collections.sessionCollection,
                                sessionId: a.sessionId ?? a.id,
                                assignmentCollection:
                                  collections.assignmentCollection,
                                assignmentId: a.id,
                                teacherUid: a.teacherUid,
                              },
                              noun: split?.kindLabel.toLowerCase(),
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
        title={title}
        status={status}
        nowMs={now}
        mainLabel={mainLabel}
        onMain={onMain}
        detail={detail}
        onResults={onResults && !viewOnly ? () => onResults(a) : undefined}
        canPause={!viewOnly && !!lifecycle.pause}
        onClassAction={onClassAction}
        classCounts={counts}
        mainTone={derived ? undefined : 'monitor'}
        bellLabel={(c) => classBellText(a, bells[c.key])}
        footer={footer}
        menuActions={menuActions}
        busy={busy}
        tourIndex={index}
        tourWidgetType={tourWidgetType}
        picked={row.picked}
        periodAccess={a.periodAccess}
      />
    </>
  );
}
