import { useCallback, useMemo } from 'react';
import {
  doc,
  FieldPath,
  getDoc,
  runTransaction,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { sessionPassHold } from '@/functions/src/shared/studentTimeDocs';
import { useAuth } from '@/context/useAuth';
import type { ClassRoster, PassHold, PeriodAccessSessionFields } from '@/types';
import {
  usePeriodAccess,
  type PeriodAccessPatch,
} from '@/hooks/usePeriodAccess';
import { runStatus } from '@/utils/assignedStatus';
import {
  closedRow,
  effectivePeriodState,
  isClassClosed,
  rowsKeepingRunWindow,
} from '@/utils/periodAccess';
import { withAllStudentTimes } from '@/utils/studentTimeDocs';
import {
  passesAtClose,
  type OwnTimesByStudentUid,
} from '@/utils/passesAtClose';

export interface AssignmentRun extends PeriodAccessSessionFields {
  id: string;
  teacherUid: string;
  status: string;
  sessionId?: string;
  openAt?: number | null;
  closeAt?: number | null;
  closedAt?: number | null;
  doneAt?: number | null;
  openedAt?: number | null;
  ownTimesByStudentUid?: OwnTimesByStudentUid;
}

export interface AssignmentClassCollections {
  sessionCollection: string;
  assignmentCollection: string;
  refreshIdle?: boolean;
  writer?: AssignmentWriter;
}

export interface AssignmentWriter {
  commit: (assignmentId: string, patch: PeriodAccessPatch) => Promise<void>;
  mark: (
    assignmentId: string,
    fields: Partial<Pick<AssignmentRun, 'closedAt' | 'doneAt'>>
  ) => Promise<void>;
  clearWindow: (
    assignmentId: string,
    patch: { openAt?: null; closeAt?: null }
  ) => Promise<void>;
  closeClass: (
    assignmentId: string,
    key: string,
    closedAt: number,
    holdForPasses: boolean
  ) => Promise<PassHold | null>;
  endOrHold: (assignmentId: string) => Promise<PassHold | null>;
  passes: (
    assignmentId: string,
    patch: PeriodAccessPatch,
    holdIfAllClosed: boolean
  ) => Promise<unknown>;
  restore: (prev: AssignmentRun, wasEnded: boolean) => Promise<void>;
}

export interface AssignmentLifecycle {
  pause?: (assignmentId: string) => Promise<void>;
  resume?: (assignmentId: string) => Promise<void>;
  end: (assignmentId: string) => Promise<void>;
  reopen: (assignmentId: string) => Promise<void>;
  turnInClass?: (
    sessionId: string,
    classKey: string,
    closedAt: number
  ) => Promise<void>;
  turnInDelayMs?: number;
  endTurnsIn?: boolean;
  onWindowCleared?: (
    assignmentId: string,
    patch: { openAt?: null; closeAt?: null }
  ) => Promise<void>;
  onClassOpened?: (assignmentId: string, key: string) => Promise<void>;
  reopenClearsMarks?: boolean;
  isEnded?: (doc: AssignmentRun) => boolean;
  keepLiveForPasses?: boolean | 'assignment-page';
  onHeld?: (hold: PassHold, classKey: string | null) => void;
}

export interface AssignmentClassActions {
  openClass: (key: string | null) => Promise<void>;
  pauseClass: (key: string | null) => Promise<void>;
  closeClass: (key: string | null) => Promise<void>;
  reopenClass: (key: string | null) => Promise<void>;
  closeAll: () => Promise<void>;
  moveToDone: () => Promise<void>;
}

export function useAssignmentClassActions(
  assignment: AssignmentRun | null,
  collections: AssignmentClassCollections,
  lifecycle: AssignmentLifecycle,
  rosters: readonly Pick<ClassRoster, 'id' | 'bellPeriod'>[] | undefined
): AssignmentClassActions {
  const { user, canAccessFeature } = useAuth();
  const uid = user?.uid ?? null;
  const pa = assignment?.periodAccess;
  const keys = useMemo(() => Object.keys(pa ?? {}), [pa]);
  const perClass = keys.length > 0;
  const { sessionCollection, assignmentCollection, refreshIdle, writer } =
    collections;
  const id = assignment?.id ?? null;
  const sessionId = assignment ? (assignment.sessionId ?? assignment.id) : null;
  const periodSession = useMemo(
    () =>
      perClass && assignment && sessionId
        ? { ...assignment, id: sessionId }
        : null,
    [perClass, assignment, sessionId]
  );
  const commit = useMemo(
    () =>
      writer && id
        ? (patch: PeriodAccessPatch) => writer.commit(id, patch)
        : undefined,
    [writer, id]
  );
  const periods = usePeriodAccess(
    periodSession,
    {
      sessionCollection,
      assignmentCollection,
      refreshIdle,
      ...(id ? { assignmentId: id } : {}),
      ...(commit ? { commit } : {}),
    },
    rosters
  );
  const {
    pause,
    resume,
    end,
    reopen,
    turnInClass,
    turnInDelayMs,
    endTurnsIn,
    reopenClearsMarks,
    onWindowCleared,
    onClassOpened,
    isEnded,
    keepLiveForPasses: keepLive,
    onHeld,
  } = lifecycle;
  const keepLiveForPasses =
    keepLive === 'assignment-page'
      ? canAccessFeature('assignment-page')
      : !!keepLive;
  const ended = useCallback(
    (a: AssignmentRun) =>
      isEnded ? isEnded(a) : runStatus(a.status) === 'inactive',
    [isEnded]
  );
  const teacherUid = assignment?.teacherUid;

  const refs = useMemo(() => {
    if (!id || !sessionId || !uid || uid !== teacherUid) return null;
    return {
      session: doc(db, sessionCollection, sessionId),
      assignment: doc(db, 'users', uid, assignmentCollection, id),
    };
  }, [id, sessionId, uid, teacherUid, sessionCollection, assignmentCollection]);

  const owned = useCallback(() => {
    if (!refs) throw new Error('Only the assigning teacher can change this.');
    return refs;
  }, [refs]);

  const fresh = useCallback(async () => {
    const snap = await getDoc(owned().assignment);
    return snap.data() as AssignmentRun | undefined;
  }, [owned]);

  const classKey = useCallback(
    (key: string | null): string | null => {
      if (!perClass) return null;
      if (key != null) {
        if (!keys.includes(key))
          throw new Error(`This assignment has no class "${key}".`);
        return key;
      }
      if (keys.length === 1) return keys[0];
      throw new Error('Pick a class: this assignment has more than one.');
    },
    [perClass, keys]
  );

  const mark = useCallback(
    async (
      fields: Partial<Pick<AssignmentRun, 'closedAt' | 'doneAt' | 'openedAt'>>
    ) => {
      const ref = owned().assignment;
      if (!writer) {
        await updateDoc(ref, fields);
        return;
      }
      const marks: Partial<Pick<AssignmentRun, 'closedAt' | 'doneAt'>> = {};
      if ('closedAt' in fields) marks.closedAt = fields.closedAt;
      if ('doneAt' in fields) marks.doneAt = fields.doneAt;
      if (id && Object.keys(marks).length > 0) await writer.mark(id, marks);
    },
    [owned, writer, id]
  );

  const scheduleTurnIn = useCallback(
    (key: string, closedAt: number) => {
      if (!sessionId || !turnInClass) return;
      const wait = Math.max(0, closedAt + (turnInDelayMs ?? 0) - Date.now());
      setTimeout(() => {
        turnInClass(sessionId, key, closedAt).catch((err: unknown) =>
          console.error(
            '[useAssignmentClassActions] Close turn-in failed:',
            err
          )
        );
      }, wait);
    },
    [sessionId, turnInClass, turnInDelayMs]
  );

  const ensureActive = useCallback(
    async (opened: string | null) => {
      if (!id) return;
      const a = await fresh();
      if (!a) return;
      if (ended(a)) {
        const now = Date.now();
        const stays: Array<[string, number]> = [];
        const stamp: string[] = [];
        for (const [k, row] of Object.entries(a.periodAccess ?? {})) {
          if (k === opened) continue;
          if (row.state === 'closed' && row.closedAt != null) {
            stays.push([k, row.closedAt]);
          } else {
            stamp.push(k);
            stays.push([k, now]);
          }
        }
        await periods.closePeriods(stamp, now);
        await reopen(id);
        if (!reopenClearsMarks && (a.closedAt != null || a.doneAt != null))
          await mark({ closedAt: null, doneAt: null });
        for (const [k, closedAt] of stays) scheduleTurnIn(k, closedAt);
      } else if (runStatus(a.status) === 'paused') {
        const now = Date.now();
        for (const [k, row] of Object.entries(a.periodAccess ?? {}))
          if (k !== opened && effectivePeriodState(row, now) === 'open')
            await periods.pausePeriod(k);
      } else return;
      if (resume) await resume(id);
    },
    [
      id,
      fresh,
      ended,
      periods,
      reopen,
      reopenClearsMarks,
      mark,
      resume,
      scheduleTurnIn,
    ]
  );

  const endIfLive = useCallback(async () => {
    if (!id) return;
    const a = await fresh();
    if (a && !ended(a)) await end(id);
  }, [id, fresh, ended, end]);

  const writeHold = useCallback(
    async (hold: PassHold, stored: object | undefined) => {
      if (writer) throw new Error('This assignment cannot wait on passes.');
      const { session, assignment: assignmentRef } = owned();
      const batch = writeBatch(db);
      batch.update(session, { passHold: sessionPassHold(stored, hold) });
      batch.update(assignmentRef, { passHold: hold });
      await batch.commit();
    },
    [owned, writer]
  );

  const endOrHold = useCallback(async (): Promise<PassHold | null> => {
    if (keepLiveForPasses && id && writer) {
      const a = await fresh();
      return a && !ended(a) ? writer.endOrHold(id) : null;
    }
    if (keepLiveForPasses && id) {
      const a = await fresh();
      if (a && !ended(a)) {
        const { session } = owned();
        const snap = await getDoc(session);
        const hold = passesAtClose(
          await withAllStudentTimes(session, snap.data()),
          a.ownTimesByStudentUid,
          Date.now()
        );
        if (hold) {
          await writeHold(hold, snap.data());
          return hold;
        }
      }
    }
    await endIfLive();
    return null;
  }, [
    keepLiveForPasses,
    id,
    writer,
    fresh,
    ended,
    owned,
    writeHold,
    endIfLive,
  ]);

  const clearSingleGate = useCallback(
    async (except?: string) => {
      const { session, assignment: assignmentRef } = owned();
      const a = await fresh();
      const s = writer
        ? undefined
        : ((await getDoc(session)).data() as
            | Pick<AssignmentRun, 'openAt' | 'closeAt' | 'periodAccess'>
            | undefined);
      const now = Date.now();
      const patch: Record<string, null> = {};
      const futureOpen = [s?.openAt, a?.openAt].find(
        (at): at is number => at != null && at > now
      );
      const pastClose = [s?.closeAt, a?.closeAt].find(
        (at): at is number => at != null && at <= now
      );
      if (futureOpen != null) patch.openAt = null;
      if (pastClose != null) patch.closeAt = null;
      if (Object.keys(patch).length === 0) return;
      if (writer && id) await writer.clearWindow(id, patch);
      else {
        const rows = rowsKeepingRunWindow(
          s?.periodAccess ?? a?.periodAccess,
          { openAt: futureOpen, closeAt: pastClose },
          except
        );
        const pairs: unknown[] = Object.entries(patch).flatMap(([f, v]) => [
          new FieldPath(f),
          v,
        ]);
        for (const [key, row] of Object.entries(rows))
          for (const [f, v] of Object.entries(row))
            pairs.push(new FieldPath('periodAccess', key, f), v);
        const [first, firstValue, ...rest] = pairs;
        const batch = writeBatch(db);
        batch.update(session, first as FieldPath, firstValue, ...rest);
        batch.update(assignmentRef, first as FieldPath, firstValue, ...rest);
        await batch.commit();
      }
      if (id && onWindowCleared) await onWindowCleared(id, patch);
    },
    [id, fresh, owned, writer, onWindowCleared]
  );

  const open = useCallback(
    async (key: string | null, isReopen: boolean): Promise<void> => {
      if (!id) return;
      owned();
      const k = classKey(key);
      if (k == null) {
        await clearSingleGate();
        await ensureActive(null);
        await mark({ openedAt: Date.now() });
        return;
      }
      if (!writer) await clearSingleGate(k);
      if (isReopen) await periods.reopenPeriod(k);
      else await periods.startPeriod(k);
      await ensureActive(k);
      if (onClassOpened) await onClassOpened(id, k);
    },
    [
      id,
      classKey,
      owned,
      clearSingleGate,
      writer,
      ensureActive,
      mark,
      periods,
      onClassOpened,
    ]
  );

  const closeOne = useCallback(
    async (
      key: string
    ): Promise<{
      last: boolean;
      closedAt: number;
      held: PassHold | null;
    } | null> => {
      const { session, assignment: assignmentRef } = owned();
      if (writer && id) {
        const now = Date.now();
        const held = await writer.closeClass(id, key, now, keepLiveForPasses);
        return { last: false, closedAt: now, held };
      }
      return runTransaction(db, async (tx) => {
        const a = (await tx.get(assignmentRef)).data() as
          AssignmentRun | undefined;
        const s = keepLiveForPasses
          ? await withAllStudentTimes(
              session,
              (await tx.get(session)).data() as
                PeriodAccessSessionFields | undefined
            )
          : undefined;
        const rows = a?.periodAccess ?? {};
        if (!rows[key]) return null;
        const now = Date.now();
        const othersClosed = Object.entries(rows).every(
          ([k, row]) => k === key || isClassClosed(row, now)
        );
        const last = othersClosed && !!a && !ended(a);
        const closed = closedRow(rows[key], now);
        const shut = { ...rows, [key]: { ...rows[key], ...closed } };
        const hold = last
          ? passesAtClose(
              s && { ...s, periodAccess: shut },
              a.ownTimesByStudentUid,
              now
            )
          : null;
        for (const [ref, held] of [
          [session, hold && sessionPassHold(s, hold)],
          [assignmentRef, hold],
        ] as const) {
          const [first, firstValue, ...rest] = [
            ...Object.entries(closed).flatMap(([f, v]) => [
              new FieldPath('periodAccess', key, f),
              v,
            ]),
            ...(held ? [new FieldPath('passHold'), held] : []),
          ];
          tx.update(ref, first as FieldPath, firstValue, ...rest);
        }
        return {
          last: last && !hold,
          closedAt: now,
          held: hold,
        };
      });
    },
    [owned, writer, id, ended, keepLiveForPasses]
  );

  const closeClass = useCallback(
    async (key: string | null) => {
      if (!id) return;
      owned();
      const k = classKey(key);
      if (k == null) {
        await mark({ closedAt: Date.now() });
        await endIfLive();
        return;
      }
      const closed = await closeOne(k);
      if (!closed) return;
      if (closed.last) {
        await end(id);
        if (endTurnsIn) return;
      }
      scheduleTurnIn(k, closed.closedAt);
      if (closed.held) onHeld?.(closed.held, k);
    },
    [
      id,
      owned,
      classKey,
      mark,
      endIfLive,
      closeOne,
      end,
      endTurnsIn,
      scheduleTurnIn,
      onHeld,
    ]
  );

  const turnInClosed = useCallback(
    async (held = false) => {
      if ((endTurnsIn && !held) || !turnInClass) return;
      const a = await fresh();
      for (const [k, row] of Object.entries(a?.periodAccess ?? {}))
        if (row.state === 'closed' && row.closedAt != null)
          scheduleTurnIn(k, row.closedAt);
    },
    [endTurnsIn, turnInClass, fresh, scheduleTurnIn]
  );

  const closeAll = useCallback(async () => {
    if (!id) return;
    owned();
    if (perClass) await periods.closeAllPeriods();
    else await mark({ closedAt: Date.now() });
    let held: PassHold | null = null;
    if (perClass) held = await endOrHold();
    else await endIfLive();
    if (perClass) await turnInClosed(held != null);
    if (held) onHeld?.(held, null);
  }, [
    id,
    owned,
    perClass,
    periods,
    mark,
    endOrHold,
    endIfLive,
    turnInClosed,
    onHeld,
  ]);

  const moveToDone = useCallback(async () => {
    if (!id) return;
    owned();
    if (perClass) await periods.closeAllPeriods();
    const a = await fresh();
    const now = Date.now();
    await mark({
      doneAt: now,
      ...(perClass || a?.closedAt != null ? {} : { closedAt: now }),
    });
    await endIfLive();
    if (perClass) await turnInClosed();
  }, [id, owned, perClass, periods, fresh, mark, endIfLive, turnInClosed]);

  const pauseClass = useCallback(
    async (key: string | null) => {
      if (!id) return;
      owned();
      const k = classKey(key);
      if (k != null) {
        await periods.pausePeriod(k);
        return;
      }
      if (!pause) throw new Error('This assignment cannot be paused.');
      await pause(id);
    },
    [id, owned, classKey, periods, pause]
  );

  return {
    openClass: (key) => open(key, false),
    pauseClass,
    closeClass,
    reopenClass: (key) => open(key, true),
    closeAll,
    moveToDone,
  };
}

export async function restoreRun(
  prev: AssignmentRun,
  uid: string,
  collections: AssignmentClassCollections,
  lifecycle: AssignmentLifecycle
): Promise<void> {
  const wasEnded = lifecycle.isEnded
    ? lifecycle.isEnded(prev)
    : runStatus(prev.status) === 'inactive';
  if (collections.writer) {
    await collections.writer.restore(prev, wasEnded);
    return;
  }
  const assignmentRef = doc(
    db,
    'users',
    uid,
    collections.assignmentCollection,
    prev.id
  );
  if (!wasEnded) {
    await lifecycle.reopen(prev.id);
    if (runStatus(prev.status) === 'active' && lifecycle.resume)
      await lifecycle.resume(prev.id);
  }
  const rows = Object.entries(prev.periodAccess ?? {});
  if (rows.length > 0) {
    const sessionRef = doc(
      db,
      collections.sessionCollection,
      prev.sessionId ?? prev.id
    );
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
