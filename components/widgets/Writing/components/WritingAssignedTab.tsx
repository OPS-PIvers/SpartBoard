import { writingSettings } from '@/components/common/library/assigned/assignmentSettings';
import { heldOf } from '@/utils/assignedStatus';
import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { AssignmentMakeUp } from '@/components/common/library/assigned/AssignmentMakeUp';
import { AssignedHeldStudents } from '@/components/common/library/assigned/HeldStudents';
import { runPassDocs } from '@/utils/heldStudentTime';
import {
  pickedClassSizes,
  pickedStudents,
  type PickedStudents,
} from '@/utils/assignedStudents';
import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  query,
  where,
} from 'firebase/firestore';
import { Trash2 } from 'lucide-react';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import type {
  ClassRoster,
  WritingAssignmentRecord,
  WritingAssignmentSession,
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
import { todaysBell } from '@/hooks/usePeriodAccess';
import { usePeriodRunner } from '@/hooks/usePeriodRunner';
import {
  restoreRun,
  useAssignmentClassActions,
  type AssignmentLifecycle,
} from '@/hooks/useAssignmentClassActions';
import { useSetAssignmentTargets } from '@/hooks/useSetAssignmentTargets';
import {
  WRITING_CLASS_COLLECTIONS,
  writingLifecycle,
} from '../utils/writingClassLifecycle';
import { writingAssignedInput } from '@/utils/assignedAdapters';
import {
  deriveAssignedStatus,
  type AssignedClass,
  type AssignedResponse,
  type AssignedStatus,
} from '@/utils/assignedStatus';
import type { EpochWindow } from '@/utils/periodPlan';
import { logError } from '@/utils/logError';
import {
  WritingAssignedFixture,
  type WritingClassCounts,
  type WritingGradingField,
} from './writingAssignedFixture';
import {
  AssignedCountsRequest,
  useAskedCounts,
} from '@/components/common/library/assigned/assignedCounts';

type Grading = WritingGradingField;

function useWritingLifecycle(): {
  uid: string;
  lifecycle: AssignmentLifecycle;
} {
  const { user } = useAuth();
  const { setAssignmentTargets } = useSetAssignmentTargets();
  const uid = user?.uid ?? '';
  const lifecycle = useMemo(
    () => writingLifecycle(uid, { setAssignmentTargets }),
    [uid, setAssignmentTargets]
  );
  return { uid, lifecycle };
}

export interface WritingAssignedHandlers {
  onMonitor: (r: WritingAssignmentRecord) => void;
  onResults: (r: WritingAssignmentRecord) => void;
  onDelete: (r: WritingAssignmentRecord) => void;
}

interface WritingAssignedTabProps extends WritingAssignedHandlers {
  records: WritingAssignmentRecord[];
  loading: boolean;
  rosters: ClassRoster[];
  pinnedId?: string | null;
  onBulkDelete?: (records: WritingAssignmentRecord[]) => Promise<number>;
  split?: boolean;
}

const TICK_MS = 30_000;
const COUNT_MS = 60_000;
const PIN_MS = 15 * 60_000;

const wantsLiveData = (r: WritingAssignmentRecord) =>
  !(r.status === 'ended' && r.doneAt != null) &&
  (r.status !== 'ended' ||
    r.closedAt != null ||
    Object.values(r.periodAccess ?? {}).some((p) => p.closedAt != null));

type SessionRules = Pick<
  WritingAssignmentSession,
  | 'grading'
  | 'allowPaste'
  | 'spellCheck'
  | 'recordingNotice'
  | 'studentCanViewRecord'
  | 'timeLimitMinutes'
  | 'tabWarningsEnabled'
  | 'focusLevel'
  | 'blockPrint'
>;

const sessionCache = new Map<string, Promise<SessionRules | null>>();

function readSession(id: string): Promise<SessionRules | null> {
  let pending = sessionCache.get(id);
  if (!pending) {
    pending = getDoc(doc(db, 'writing_assignment_sessions', id))
      .then((snap) => {
        const data = snap.data() as SessionRules | undefined;
        return data?.grading ? data : null;
      })
      .catch((err: unknown) => {
        logError('WritingAssignedTab.grading', err, { sessionId: id });
        return null;
      })
      .then((g) => {
        if (!g) sessionCache.delete(id);
        return g;
      });
    sessionCache.set(id, pending);
  }
  return pending;
}

function useGrading(ids: readonly string[]) {
  const fixture = useContext(WritingAssignedFixture);
  const key = fixture ? '' : ids.join('|');
  const [byId, setById] = useState<Record<string, Grading | null>>({});
  useEffect(() => {
    if (!key) return undefined;
    let cancelled = false;
    for (const id of key.split('|'))
      void readSession(id).then((g) => {
        if (!cancelled)
          setById((prev) => ({
            ...prev,
            [id]: g ? { grading: g.grading } : null,
          }));
      });
    return () => {
      cancelled = true;
    };
  }, [key]);
  return fixture?.grading ?? byId;
}

function useSessionRules(id: string | null): SessionRules | null {
  const fixture = useContext(WritingAssignedFixture);
  const key = fixture ? null : id;
  const [got, setGot] = useState<{ id: string; rules: SessionRules } | null>(
    null
  );
  useEffect(() => {
    if (!key) return undefined;
    let cancelled = false;
    void readSession(key).then((rules) => {
      if (!cancelled && rules) setGot({ id: key, rules });
    });
    return () => {
      cancelled = true;
    };
  }, [key]);
  return got && got.id === key ? got.rules : null;
}

function useCounts(records: readonly WritingAssignmentRecord[]) {
  const fixture = useContext(WritingAssignedFixture);
  const [byId, setById] = useState<
    Record<string, Record<string, WritingClassCounts>>
  >({});
  const [fetched] = useState(
    () => new Map<string, { sig: string; at: number }>()
  );
  const [tick, setTick] = useState(0);
  const active = !fixture && records.length > 0;
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => setTick((n) => n + 1), COUNT_MS);
    return () => clearInterval(t);
  }, [active]);
  useEffect(() => {
    if (fixture) return;
    const now = Date.now();
    for (const r of records) {
      const sig = JSON.stringify([
        r.updatedAt,
        Object.keys(r.periodAccess ?? {}),
      ]);
      const last = fetched.get(r.id);
      const waiting = Object.values(byId[r.id] ?? {}).some(
        (c) => c.turnedIn > 0
      );
      const due =
        !last ||
        last.sig !== sig ||
        (now - last.at >= COUNT_MS && (r.status !== 'ended' || waiting));
      if (!due) continue;
      fetched.set(r.id, { sig, at: now });
      const classKeys = Object.keys(r.periodAccess ?? {});
      const responses = collection(
        db,
        'writing_assignment_sessions',
        r.id,
        'responses'
      );
      const count = async (classKey: string, ...statuses: string[]) => {
        const filters = [
          where('status', 'in', statuses),
          ...(classKey ? [where('classId', '==', classKey)] : []),
        ];
        const snap = await getCountFromServer(query(responses, ...filters));
        return snap.data().count;
      };
      void Promise.all(
        (classKeys.length > 0 ? classKeys : ['']).map(async (k) => {
          const [turnedIn, returned, working] = await Promise.all([
            count(k, 'turned-in'),
            count(k, 'returned'),
            count(k, 'draft', 'revising'),
          ]);
          return [k, { turnedIn, returned, working }] as const;
        })
      )
        .then((entries) =>
          setById((prev) => ({ ...prev, [r.id]: Object.fromEntries(entries) }))
        )
        .catch((err: unknown) => {
          fetched.delete(r.id);
          logError('WritingAssignedTab.counts', err, { sessionId: r.id });
        });
    }
    // byId is read only to see which ended rows still wait; tick drives the minute recount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixture, records, tick, fetched]);
  return fixture?.counts ?? byId;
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
  record: WritingAssignmentRecord;
  assignment: WritingAssignmentRecord;
  needsGrading: number | null;
  bells: Record<string, EpochWindow | null>;
  picked: PickedStudents | null;
  closes: string | null;
}

export const WritingAssignedTab: React.FC<WritingAssignedTabProps> = ({
  records,
  loading,
  rosters,
  pinnedId,
  onBulkDelete,
  split,
  ...handlers
}) => {
  const { featurePermissions } = useAuth();
  const now = useNow();
  const live = useMemo(() => records.filter(wantsLiveData), [records]);
  const liveIds = useMemo(() => live.map((r) => r.id), [live]);
  const gradingById = useGrading(liveIds);
  const [asked, askCounts] = useAskedCounts();
  const counted = useMemo(
    () => records.filter((r) => wantsLiveData(r) || asked.has(r.id)),
    [records, asked]
  );
  const countsById = useCounts(counted);

  const rows: RowModel[] = useMemo(
    () =>
      records.map((r) => {
        const isLive = wantsLiveData(r);
        const counts = isLive || asked.has(r.id) ? countsById[r.id] : undefined;
        const grading = isLive ? (gradingById[r.id] ?? null) : null;
        let responses: AssignedResponse[] | null = null;
        let waiting = 0;
        if (counts) {
          responses = [];
          for (const [k, c] of Object.entries(counts)) {
            waiting += c.turnedIn;
            const piece = (needsGrade?: boolean) => ({
              ...(k ? { classId: k } : {}),
              started: true,
              submitted: true,
              ...(needsGrade == null ? {} : { needsGrade }),
            });
            const graded = grading ? grading.grading.mode !== 'ungraded' : null;
            for (let i = 0; i < c.turnedIn; i++)
              responses.push(piece(graded ?? undefined));
            for (let i = 0; i < c.returned; i++)
              responses.push(piece(graded == null ? undefined : false));
            for (let i = 0; i < (c.working ?? 0); i++)
              responses.push({
                ...(k ? { classId: k } : {}),
                started: true,
                submitted: false,
              });
          }
        }
        const ungraded = grading?.grading.mode === 'ungraded';
        const needsGrading =
          responses == null || (isLive && !grading)
            ? null
            : ungraded
              ? 0
              : waiting;
        const bells: Record<string, EpochWindow | null> = {};
        const bellFor = (access: { rosterId?: string }) =>
          todaysBell(access, rosters, featurePermissions, now);
        const sizeOf = (rosterId: string | undefined) => {
          const x = rosters.find((y) => y.id === rosterId);
          return x && x.students.length > 0 ? x.students.length : undefined;
        };
        const classSizes: Record<string, number> = {};
        for (const [k, row] of Object.entries(r.periodAccess ?? {})) {
          bells[k] = bellFor({ rosterId: row.rosterId ?? k });
          const n = sizeOf(row.rosterId ?? k);
          if (n != null) classSizes[k] = n;
        }
        if (r.rosterIds?.length === 1) {
          const n = sizeOf(r.rosterIds[0]);
          if (n != null) classSizes[''] = n;
        }
        const picked = pickedStudents(r, rosters);
        const input = writingAssignedInput(
          r,
          isLive ? grading : { grading: { mode: 'ungraded' } },
          {
            responses: isLive ? responses : (responses ?? []),
            needsGrading: isLive ? needsGrading : 0,
            countsKnown: responses != null,
            classSizes: picked
              ? pickedClassSizes(picked, r.periodAccess, classSizes)
              : classSizes,
            bellFor: (access) => bellFor({ rosterId: access.rosterId }),
          }
        );
        const status = deriveAssignedStatus(
          { ...input, publishesScores: false },
          now
        );
        return {
          id: r.id,
          status,
          record: r,
          assignment: r,
          needsGrading,
          bells,
          picked,
          closes: closeText(
            r,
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
    [records, countsById, gradingById, rosters, featurePermissions, now, asked]
  );

  const pinned = rows.find((r) => r.id === pinnedId);
  const freshPin =
    pinned &&
    pinned.record.createdAt > now - PIN_MS &&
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
          titleOf={writingTitleOf}
          rosters={rosters}
          now={now}
          loading={loading}
          kindLabel="Assignment"
          searchPlaceholder="Search assignments"
          emptyTitle="Nothing assigned yet"
          emptySub="Assign one from the Library."
          tourWidgetType="writing"
          host={(row, index, classKey) => (
            <WritingAssignedRowHost
              key={`${row.id}:${classKey ?? ''}`}
              row={row}
              index={index}
              now={now}
              rosters={rosters}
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
        titleOf={(r) => r.record.title || 'Untitled writing assignment'}
        targetsOf={(r) => r.record}
        rosters={rosters}
        loading={loading}
        pinnedId={freshPin}
        emptyTitle="Nothing assigned yet"
        emptySub="Assign one from the Library."
        tourWidgetType="writing"
        bulk={
          onBulkDelete
            ? { remove: (rs) => onBulkDelete(rs.map((x) => x.record)) }
            : undefined
        }
        renderLeftOpen={(row, cls, index, leaveOpen) => (
          <WritingLeftOpenHost
            row={row}
            cls={cls}
            index={index}
            rosters={rosters}
            onLeaveOpen={leaveOpen}
          />
        )}
        renderRow={(row, index) => (
          <WritingAssignedRowHost
            row={row}
            index={index}
            now={now}
            rosters={rosters}
            {...handlers}
          />
        )}
      />
    </AssignedCountsRequest.Provider>
  );
};

const WritingLeftOpenHost: React.FC<{
  row: RowModel;
  cls: AssignedClass;
  index: number;
  rosters: ClassRoster[];
  onLeaveOpen: () => void;
}> = ({ row, cls, index, rosters, onLeaveOpen }) => {
  const r = row.record;
  const { lifecycle } = useWritingLifecycle();
  const actions = useAssignmentClassActions(
    r,
    WRITING_CLASS_COLLECTIONS,
    lifecycle,
    rosters
  );
  const run = usePeriodRunner('WritingAssignedTab.leftOpen');
  const [busy, setBusy] = useState(false);
  const single = row.status.singleLine;
  return (
    <AssignedLeftOpenFlag
      title={r.title || 'Untitled writing assignment'}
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
      tourWidgetType="writing"
    />
  );
};

interface RowHostProps extends WritingAssignedHandlers {
  row: RowModel;
  index: number;
  now: number;
  rosters: ClassRoster[];
  classKey?: string | null;
}

const writingTitleOf = (r: RowModel) =>
  r.record.title || 'Untitled writing assignment';

const WritingAssignedRowHost: React.FC<RowHostProps> = ({
  row,
  index,
  now,
  rosters,
  onMonitor,
  onResults,
  onDelete,
  classKey,
}) => {
  const { record: r, status, needsGrading, bells, picked } = row;
  const split = classKey !== undefined;
  const rules = useSessionRules(split && classKey == null ? r.id : null);
  const { addToast } = useDashboard();
  const { uid, lifecycle } = useWritingLifecycle();
  const actions = useAssignmentClassActions(
    r,
    WRITING_CLASS_COLLECTIONS,
    lifecycle,
    rosters
  );
  const undo = (prev: WritingAssignmentRecord) =>
    restoreRun(prev, uid, WRITING_CLASS_COLLECTIONS, lifecycle);
  const run = usePeriodRunner('WritingAssignedTab.class');
  const [busy, setBusy] = useState(false);
  const exec = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await run(fn);
    } finally {
      setBusy(false);
    }
  };
  const title = r.title || 'Untitled writing assignment';

  const onClassAction = (kind: ClassActionKind, key: string | null) => {
    switch (kind) {
      case 'open':
      case 'resume':
        return void exec(() => actions.openClass(key));
      case 'pause':
        return void exec(() => actions.pauseClass(key));
      case 'close':
        if (split && r.periodAccess) return setMakeUp({ key });
        if (key == null)
          return withUndo(() => actions.closeAll(), `${title} is closed.`);
        return void exec(() => actions.closeClass(key));
      case 'reopen':
        return void exec(() => actions.reopenClass(key));
      case 'monitor':
        return onMonitor(r);
    }
  };

  const passDocs = useMemo(
    () =>
      runPassDocs(WRITING_CLASS_COLLECTIONS, {
        id: r.id,
        teacherUid: r.teacherUid,
      }),
    [r.id, r.teacherUid]
  );
  const [makeUp, setMakeUp] = useState<{ key: string | null } | null>(null);
  const makeUpKey = makeUp?.key;
  const closeForMakeUp = useCallback(async () => {
    try {
      await (makeUpKey == null
        ? actions.closeAll()
        : actions.closeClass(makeUpKey));
    } catch (err) {
      logError('WritingAssignedTab.makeUpClose', err);
      addToast('Could not close the class. Try again.', 'error');
      throw err;
    }
  }, [makeUpKey, actions, addToast]);
  const endMakeUp = useCallback(() => setMakeUp(null), []);
  const makeUpClass =
    makeUp && (makeUp.key ?? Object.keys(r.periodAccess ?? {})[0] ?? '');
  const makeUpDialog = makeUp && (
    <AssignmentMakeUp
      title={title}
      classLabel={
        (makeUp.key != null
          ? status.classes.find((c) => c.key === makeUp.key)?.label
          : status.classes[0]?.label) ?? title
      }
      accent={LIBRARY_HEADER_ACCENTS.writing}
      target={{
        kind: 'writing',
        sessionId: r.id,
        classIds: r.classIds,
        rosterId:
          r.periodAccess?.[makeUpClass ?? '']?.rosterId ?? makeUpClass ?? '',
        targetMode: r.targetMode,
        targetStudents: r.targetStudents,
        excludedTargets: r.excludedTargets,
      }}
      docs={passDocs}
      rosters={rosters}
      close={closeForMakeUp}
      onDone={endMakeUp}
    />
  );

  const withUndo = (act: () => Promise<void>, message: string) => {
    const prev = r;
    void exec(async () => {
      await act();
      addToast(message, 'success', {
        label: 'Undo',
        onClick: () => void run(() => undo(prev)),
      });
    });
  };

  const allClosed = status.classes.every((c) => c.status === 'closed');
  const [reopening, setReopening] = useState(false);
  useAssignedBulkOps({
    close: allClosed
      ? undefined
      : async () => {
          const prev = r;
          await actions.closeAll();
          return () => undo(prev);
        },
    moveToDone:
      status.bucket === 'active'
        ? async () => {
            const prev = r;
            await actions.moveToDone();
            return () => undo(prev);
          }
        : undefined,
  });
  const menuActions = assignedMenu({
    status,
    viewOnly: false,
    items: [
      {
        id: 'delete',
        label: 'Delete',
        icon: Trash2,
        destructive: true,
        onClick: () => onDelete(r),
      },
    ],
    published: false,
    onCloseAll: () =>
      withUndo(() => actions.closeAll(), `${title} is closed for all classes.`),
    onMoveToDone: split
      ? undefined
      : () =>
          withUndo(() => actions.moveToDone(), `${title} moved to Finished.`),
    page: split,
    onReopen: () => setReopening(true),
    tourWidgetType: 'writing',
    busy,
  });

  const onMain = () => {
    const { kind, classKey } = status.action;
    switch (kind) {
      case 'open':
      case 'resume':
        return onClassAction(kind, classKey);
      case 'monitor':
        return onMonitor(r);
      default:
        return onResults(r);
    }
  };

  const footer = [
    ...(row.closes ? [row.closes] : []),
    `Assigned ${new Date(r.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`,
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
          assignment={r}
          title={title}
          status={status}
          now={now}
          classKey={classKey}
          index={index}
          tourWidgetType="writing"
          viewOnly={false}
          busy={busy}
          canPause
          onMonitor={() => onMonitor(r)}
          onResults={() => onResults(r)}
          gradeCount={needsGrading}
          onClassAction={onClassAction}
          settings={classKey == null ? writingSettings(r, rules) : undefined}
          menuActions={menuActions}
          held={
            status.line.kind === 'students-scheduled'
              ? {
                  count: status.line.students.length,
                  list: (anchor) => (
                    <AssignedHeldStudents
                      run={{
                        id: r.id,
                        classIds: r.classIds,
                        targetMode: r.targetMode,
                        targetStudents: r.targetStudents,
                      }}
                      anchor={anchor}
                      students={heldOf(status)}
                      edit={
                        uid === r.teacherUid
                          ? {
                              teacherUid: r.teacherUid,
                              assignmentId: r.id,
                              hold: r.passHold,
                              docs: passDocs,
                              noun: 'assignment',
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
        assignment={r}
        title={title}
        status={status}
        nowMs={now}
        mainLabel={mainActionLabel(status.action, needsGrading)}
        onMain={onMain}
        onClassAction={onClassAction}
        onResults={() => onResults(r)}
        bellLabel={(c) => classBellText(r, bells[c.key])}
        footer={footer}
        menuActions={menuActions}
        busy={busy}
        tourIndex={index}
        tourWidgetType="writing"
        picked={picked}
        periodAccess={r.periodAccess}
      />
    </>
  );
};
