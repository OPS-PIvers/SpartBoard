import { useCallback, useMemo } from 'react';
import {
  arrayRemove,
  collection,
  deleteField,
  type DocumentReference,
  doc,
  FieldPath,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { letInRecord } from '@/functions/src/shared/passWindows';
import {
  readsStudentTimeDocs,
  sessionPassHold,
} from '@/functions/src/shared/studentTimeDocs';
import { useAuth } from '@/context/useAuth';
import type {
  ClassRoster,
  FeaturePermission,
  HeldPass,
  PeriodAccess,
  PeriodAccessSessionFields,
} from '@/types';
import {
  readBuildingScheduleDefaults,
  resolveBellWindow,
} from '@/utils/bellSchedule';
import { BELL_CLOSE_CUSHION_MS } from '@/utils/periodPlan';
import {
  closedRow,
  dueLockAt,
  isLetInPass,
  pausedRow,
} from '@/utils/periodAccess';
import { isOfflineError } from '@/utils/offlineError';
import { getServerNow } from '@/utils/serverTime';
import { nextHold } from '@/utils/heldStudentTime';
import { setStudentTimeDocs, updateStudentPass } from '@/utils/studentTimeDocs';
import { appendPauseSpan } from '@/utils/quizTimeLimit';

const IDLE_REFRESH_CUTOFF_MS = 80 * 60 * 1000;
const SAVED_ROWS_WAIT_MS = 4_000;
export const EXTEND_MS = 10 * 60 * 1000;
export const LET_IN_FALLBACK_MS = 30 * 60 * 1000;

export interface PeriodAccessCollections {
  sessionCollection: string;
  assignmentCollection: string;
  refreshIdle?: boolean;
  assignmentId?: string;
  commit?: (patch: PeriodAccessPatch) => Promise<unknown>;
  beforePass?: () => Promise<unknown>;
  toPerClass?: () => Promise<Record<string, PeriodAccess> | null>;
}

export interface PeriodAccessPatch {
  periodAccess?: Record<string, Partial<PeriodAccess>>;
  studentAccess?: Record<string, number | null>;
  studentAccessFrom?: Record<string, number | null>;
  pausedStudents?: Record<string, number | null>;
}

type PeriodSession = PeriodAccessSessionFields & {
  id: string;
  teacherUid: string;
  dueAt?: number | null;
};

const lockAt = (session: PeriodSession | null): number | null =>
  session ? dueLockAt(session) : null;

export function capAtDue(
  closeAt: number | null,
  dueAt: number | null,
  nowMs: number
): number | null {
  if (dueAt == null || dueAt <= nowMs) return closeAt;
  return closeAt == null ? dueAt : Math.min(closeAt, dueAt);
}

type BellRoster = Pick<ClassRoster, 'id' | 'bellPeriod'>;

export function todaysBell(
  access: Pick<PeriodAccess, 'rosterId'>,
  rosters: readonly BellRoster[],
  permissions: readonly FeaturePermission[] | undefined,
  nowMs: number
): { openAt: number; closeAt: number } | null {
  const roster = rosters.find((r) => r.id === access.rosterId);
  if (!roster?.bellPeriod) return null;
  const window = resolveBellWindow(
    readBuildingScheduleDefaults(permissions, roster.bellPeriod.buildingId),
    roster.bellPeriod,
    new Date(nowMs)
  );
  return window
    ? { ...window, closeAt: window.closeAt + BELL_CLOSE_CUSHION_MS }
    : null;
}

export function nextMeeting(
  rosterId: string | undefined,
  rosters: readonly BellRoster[],
  permissions: readonly FeaturePermission[] | undefined,
  nowMs: number
): { openAt: number; closeAt: number } | null {
  const roster = rosters.find((r) => r.id === rosterId);
  if (!roster?.bellPeriod) return null;
  const defaults = readBuildingScheduleDefaults(
    permissions,
    roster.bellPeriod.buildingId
  );
  for (let d = 0; d <= 14; d++) {
    const day = new Date(nowMs);
    day.setDate(day.getDate() + d);
    if (day.getDay() === 0 || day.getDay() === 6) continue;
    const window = resolveBellWindow(defaults, roster.bellPeriod, day);
    if (window && window.openAt > nowMs) return window;
  }
  return null;
}

export function letInUntil(
  periodAccess: Record<string, PeriodAccess>,
  rosters: readonly BellRoster[],
  permissions: readonly FeaturePermission[] | undefined,
  nowMs: number
): number {
  for (const access of Object.values(periodAccess)) {
    const window = todaysBell(access, rosters, permissions, nowMs);
    if (window && window.openAt <= nowMs && nowMs < window.closeAt)
      return window.closeAt;
  }
  return nowMs + LET_IN_FALLBACK_MS;
}

export function startCloseAt(
  session: PeriodAccessSessionFields & {
    dueLocks?: boolean;
    dueAt?: number | null;
  },
  access: PeriodAccess,
  nowMs: number
): number | null {
  const due = dueLockAt(session);
  if (session.accessMode === 'assessment')
    return due != null && due > nowMs ? due : null;
  return capAtDue(
    access.closeAt != null && access.closeAt > nowMs ? access.closeAt : null,
    due,
    nowMs
  );
}

interface RowWriter {
  update(
    ref: DocumentReference,
    field: FieldPath,
    value: unknown,
    ...rest: unknown[]
  ): unknown;
}

interface PeriodRefs {
  session: DocumentReference;
  assignment: DocumentReference | null;
}

async function endReopenFor(
  refs: PeriodRefs,
  sessionId: string,
  uid: string,
  keepOwnTimes: boolean,
  hidden: boolean
): Promise<void> {
  const snap = await getDocs(
    query(
      collection(db, 'quiz_sessions', sessionId, 'responses'),
      where('studentUid', '==', uid)
    )
  );
  const batch = writeBatch(db);
  setStudentTimeDocs(batch, refs.session, {
    [uid]: {
      studentAccess: deleteField(),
      studentAccessFrom: deleteField(),
      ...(keepOwnTimes ? {} : { studentOwnTimes: deleteField() }),
      reopenedFor: deleteField(),
    },
  });
  if (!hidden)
    batch.update(
      refs.session,
      new FieldPath('studentAccess', uid),
      deleteField(),
      new FieldPath('studentAccessFrom', uid),
      deleteField(),
      ...(keepOwnTimes
        ? []
        : [new FieldPath('studentOwnTimes', uid), deleteField()]),
      new FieldPath('reopenedFor'),
      arrayRemove(uid)
    );
  if (refs.assignment)
    batch.update(
      refs.assignment,
      new FieldPath('reopenedFor'),
      arrayRemove(uid)
    );
  for (const d of snap.docs)
    if (d.get('unlocked') === true && d.get('unlockKind') === 'reopen')
      batch.update(d.ref, { unlocked: false, unlockKind: deleteField() });
  await batch.commit();
}

export function usePeriodAccess(
  session: PeriodSession | null,
  {
    sessionCollection,
    assignmentCollection,
    refreshIdle = true,
    assignmentId,
    commit,
    toPerClass,
    beforePass,
  }: PeriodAccessCollections,
  rosters: readonly BellRoster[] | undefined
) {
  const { user, featurePermissions } = useAuth();
  const sessionId = session?.id ?? null;
  const periodAccess = session?.periodAccess;
  const uid = user?.uid ?? null;
  const ownerUid = uid && uid === session?.teacherUid ? uid : null;

  const refs = useMemo(() => {
    if (!sessionId) return null;
    return {
      session: doc(db, sessionCollection, sessionId),
      assignment: ownerUid
        ? doc(
            db,
            'users',
            ownerUid,
            assignmentCollection,
            assignmentId ?? sessionId
          )
        : null,
    };
  }, [
    sessionId,
    sessionCollection,
    assignmentCollection,
    ownerUid,
    assignmentId,
  ]);

  const stage = useCallback(
    (batch: RowWriter, key: string, patch: Partial<PeriodAccess>) => {
      if (!refs) return;
      const pairs = Object.entries(patch).flatMap(([field, value]) => [
        new FieldPath('periodAccess', key, field),
        value,
      ]);
      const [first, firstValue, ...rest] = pairs;
      for (const ref of [refs.session, refs.assignment]) {
        if (ref) batch.update(ref, first as FieldPath, firstValue, ...rest);
      }
    },
    [refs]
  );

  const write = useCallback(
    async (rows: Record<string, Partial<PeriodAccess>>) => {
      if (Object.keys(rows).length === 0) return;
      if (commit) {
        await commit({ periodAccess: rows });
        return;
      }
      const batch = writeBatch(db);
      for (const [key, patch] of Object.entries(rows)) stage(batch, key, patch);
      await batch.commit();
    },
    [commit, stage]
  );

  const refreshStaleResponses = useCallback(
    async (keys: readonly string[]) => {
      if (!sessionId || !refreshIdle) return;
      const snap = await getDocs(
        query(
          collection(db, sessionCollection, sessionId, 'responses'),
          where('status', 'in', ['joined', 'in-progress']),
          where(
            'lastWriteAt',
            '<',
            Timestamp.fromMillis(Date.now() - IDLE_REFRESH_CUTOFF_MS)
          )
        )
      );
      const stale = snap.docs.filter((d) => {
        const classId: unknown = d.get('classId');
        return typeof classId === 'string' && keys.includes(classId);
      });
      for (let i = 0; i < stale.length; i += 450) {
        const batch = writeBatch(db);
        for (const d of stale.slice(i, i + 450))
          batch.update(d.ref, { lastWriteAt: serverTimestamp() });
        await batch.commit();
      }
    },
    [sessionId, sessionCollection, refreshIdle]
  );

  const start = useCallback(
    async (keys: readonly string[], reopen = false): Promise<void> => {
      if (!session || !periodAccess || keys.length === 0) return;
      await refreshStaleResponses(keys);
      const now = Date.now();
      const rows: Record<string, Partial<PeriodAccess>> = {};
      for (const key of keys) {
        const access = periodAccess[key];
        if (!access) continue;
        const spans =
          sessionCollection === 'quiz_sessions' && access.state !== 'open'
            ? appendPauseSpan(access.pauseSpans, access.pausedAt, now)
            : null;
        rows[key] = {
          state: 'open',
          openAt: null,
          closeAt: startCloseAt(session, access, now),
          ...(reopen || access.closedAt != null ? { closedAt: null } : {}),
          openedAt: now,
          ...(spans ? { pauseSpans: spans } : {}),
        };
      }
      await write(rows);
    },
    [session, periodAccess, sessionCollection, refreshStaleResponses, write]
  );

  const writeFresh = useCallback(
    async (
      keys: readonly string[],
      patchFor: (
        row: PeriodAccess,
        pauseRow: PeriodAccess | undefined
      ) => Partial<PeriodAccess> | null
    ) => {
      if (!refs || !periodAccess || keys.length === 0) return;
      const rowsFrom = (saved: Record<string, PeriodAccess>) => {
        const rows: Record<string, Partial<PeriodAccess>> = {};
        for (const key of keys) {
          const row = saved[key];
          const patch = row ? patchFor(row, commit ? undefined : row) : null;
          if (patch) rows[key] = patch;
        }
        return rows;
      };
      if (commit || !navigator.onLine) {
        await write(rowsFrom(periodAccess));
        return;
      }
      let gaveUp = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const stalled = new Promise<'stalled'>((resolve) => {
        timer = setTimeout(() => {
          gaveUp = true;
          resolve('stalled');
        }, SAVED_ROWS_WAIT_MS);
      });
      try {
        const saving = runTransaction(db, async (tx) => {
          const saved = (await tx.get(refs.session)).data() as
            PeriodAccessSessionFields | undefined;
          if (gaveUp) throw new Error('Queued from this tab instead');
          const rows = rowsFrom(saved?.periodAccess ?? periodAccess);
          for (const [key, patch] of Object.entries(rows))
            stage(tx, key, patch);
        });
        if ((await Promise.race([saving, stalled])) !== 'stalled') return;
      } catch (err) {
        if (!isOfflineError(err)) throw err;
      } finally {
        clearTimeout(timer);
      }
      await write(rowsFrom(periodAccess));
    },
    [refs, periodAccess, commit, write, stage]
  );

  const pause = useCallback(
    async (keys: readonly string[]) => {
      const now = Date.now();
      await writeFresh(keys, (_row, pauseRow) => pausedRow(pauseRow, now));
    },
    [writeFresh]
  );

  const close = useCallback(
    async (keys: readonly string[], now = Date.now()) => {
      await writeFresh(keys, (_row, pauseRow) => closedRow(pauseRow, now));
    },
    [writeFresh]
  );

  const closeAllPeriods = useCallback(async () => {
    const now = Date.now();
    await writeFresh(Object.keys(periodAccess ?? {}), (row, pauseRow) =>
      row.state === 'closed' && row.closedAt != null
        ? null
        : closedRow(pauseRow, now)
    );
  }, [writeFresh, periodAccess]);

  const extend = useCallback(
    async (key: string, by: number | null) => {
      const access = periodAccess?.[key];
      if (!access) return;
      await write({
        [key]: {
          closeAt: capAtDue(
            by == null
              ? null
              : Math.max(access.closeAt ?? Date.now(), Date.now()) + by,
            lockAt(session),
            Date.now()
          ),
        },
      });
    },
    [periodAccess, write, session]
  );

  const refreshHold = useCallback(
    async (uid: string, pass: HeldPass | null) => {
      const hold = session?.passHold;
      if (!refs || !hold || commit) return;
      const next = nextHold(hold, uid, pass, Date.now());
      const batch = writeBatch(db);
      batch.update(refs.session, { passHold: sessionPassHold(session, next) });
      if (refs.assignment) batch.update(refs.assignment, { passHold: next });
      await batch.commit();
    },
    [refs, session, commit]
  );

  const perClassRows = useCallback(
    async () => periodAccess ?? (toPerClass ? await toPerClass() : null),
    [periodAccess, toPerClass]
  );

  const letIn = useCallback(
    async (uid: string, untilMs?: number) => {
      if (!refs) return;
      const rows = await perClassRows();
      if (!rows) {
        if (toPerClass) throw new Error('Cannot let in here');
        return;
      }
      await beforePass?.();
      const until =
        untilMs ??
        letInUntil(rows, rosters ?? [], featurePermissions, Date.now());
      if (commit) await commit({ studentAccess: { [uid]: until } });
      else if (sessionCollection === 'quiz_sessions') {
        await updateStudentPass(
          refs.session,
          sessionCollection,
          uid,
          {
            studentAccess: until,
            studentAccessFrom: deleteField(),
            studentLetIn: letInRecord(session, uid, until, getServerNow()),
          },
          session
        );
      } else
        await updateStudentPass(
          refs.session,
          sessionCollection,
          uid,
          {
            studentAccess: until,
            studentAccessFrom: deleteField(),
          },
          session
        );
      await refreshHold(uid, { from: null, until });
    },
    [
      refs,
      perClassRows,
      toPerClass,
      beforePass,
      rosters,
      featurePermissions,
      commit,
      refreshHold,
      sessionCollection,
      session,
    ]
  );

  const setStudentTime = useCallback(
    async (uid: string, time: { from: number; until: number } | null) => {
      if (!refs) throw new Error('Cannot schedule here');
      if (time && !(await perClassRows()))
        throw new Error('Cannot schedule here');
      if (time) await beforePass?.();
      if (commit) {
        await commit({
          studentAccess: { [uid]: time ? time.until : null },
          ...(time ? { studentAccessFrom: { [uid]: time.from } } : {}),
        });
        return;
      }
      const keepOwnTimes = isLetInPass(
        session?.studentAccess?.[uid],
        session?.studentAccessFrom?.[uid]
      );
      if (
        !time &&
        sessionId &&
        sessionCollection === 'quiz_sessions' &&
        (session?.reopenedFor ?? []).includes(uid)
      )
        await endReopenFor(
          refs,
          sessionId,
          uid,
          keepOwnTimes,
          readsStudentTimeDocs(session)
        );
      else
        await updateStudentPass(
          refs.session,
          sessionCollection,
          uid,
          {
            studentAccess: time ? time.until : deleteField(),
            studentAccessFrom: time ? time.from : deleteField(),
            ...(!time && !keepOwnTimes && session?.studentOwnTimes?.[uid]
              ? { studentOwnTimes: deleteField() }
              : {}),
          },
          session
        );
      await refreshHold(uid, time);
    },
    [
      refs,
      commit,
      perClassRows,
      beforePass,
      refreshHold,
      sessionId,
      sessionCollection,
      session,
    ]
  );

  const keys = useMemo(() => Object.keys(periodAccess ?? {}), [periodAccess]);
  return {
    startPeriod: (key: string) => start([key]),
    pausePeriod: (key: string) => pause([key]),
    extendPeriod: extend,
    startAll: () => start(keys),
    pauseAll: () => pause(keys),
    closePeriod: (key: string, at?: number) => close([key], at),
    closePeriods: (keys: readonly string[], at?: number) => close(keys, at),
    reopenPeriod: (key: string) => start([key], true),
    closeAllPeriods,
    letIn,
    setStudentTime,
  };
}

export type PeriodAccessActions = ReturnType<typeof usePeriodAccess>;
