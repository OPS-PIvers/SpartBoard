import {
  deleteField,
  doc,
  FieldPath,
  getDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { HeldPass, PassHold } from '@/types';
import type { PeriodAccessPatch } from '@/hooks/usePeriodAccess';
import type { AssignmentClassCollections } from '@/hooks/useAssignmentClassActions';

/** Where one run's passes live: its session doc and the teacher's assignment doc. */
export interface PassDocs {
  sessionCollection: string;
  sessionId: string;
  /** Under `users/{teacherUid}`. */
  assignmentCollection: string;
  assignmentId: string;
  teacherUid: string;
  /** Set for a kind only the server writes (Writing): passes go through it, and it moves the hold itself. */
  server?: (
    patch: PeriodAccessPatch,
    holdIfAllClosed: boolean
  ) => Promise<unknown>;
}

/** Where a run's passes live, from its kind's class collections. */
export function runPassDocs(
  c: Pick<
    AssignmentClassCollections,
    'sessionCollection' | 'assignmentCollection' | 'writer'
  >,
  run: { id: string; sessionId?: string; teacherUid: string }
): PassDocs {
  const { writer } = c;
  return {
    sessionCollection: c.sessionCollection,
    sessionId: run.sessionId ?? run.id,
    assignmentCollection: c.assignmentCollection,
    assignmentId: run.id,
    teacherUid: run.teacherUid,
    ...(writer
      ? {
          server: (patch: PeriodAccessPatch, hold: boolean) =>
            writer.passes(run.id, patch, hold),
        }
      : {}),
  };
}

type PassTime = { from: number | null; until: number };

const serverPatch = (
  times: Readonly<Record<string, PassTime | null>>
): PeriodAccessPatch => {
  const entries = Object.entries(times);
  return {
    studentAccess: Object.fromEntries(
      entries.map(([u, t]) => [u, t ? t.until : null])
    ),
    studentAccessFrom: Object.fromEntries(
      entries.flatMap(([u, t]) => (t && t.from != null ? [[u, t.from]] : []))
    ),
  };
};

/** A quiz's session and assignment share the assignment id. */
export const quizPassDocs = (
  teacherUid: string,
  assignmentId: string
): PassDocs => ({
  sessionCollection: 'quiz_sessions',
  sessionId: assignmentId,
  assignmentCollection: 'quiz_assignments',
  assignmentId,
  teacherUid,
});

const refsOf = (d: PassDocs) => ({
  session: doc(db, d.sessionCollection, d.sessionId),
  assignment: doc(
    db,
    'users',
    d.teacherUid,
    d.assignmentCollection,
    d.assignmentId
  ),
});

/** The hold after one student's time changes; with no pass left its until is now, so the sweep ends the run. */
export function nextHold(
  hold: PassHold | null | undefined,
  uid: string,
  pass: HeldPass | null,
  nowMs: number
): PassHold {
  const students = { ...(hold?.students ?? {}) };
  if (pass) students[uid] = pass;
  else delete students[uid];
  const untils = Object.values(students).map((p) => p.until);
  return { until: untils.length > 0 ? Math.max(...untils) : nowMs, students };
}

/** Changes or removes one held student's scheduled time on the session, and the hold on both docs. */
export async function setHeldStudentTime(
  docs: PassDocs,
  hold: PassHold | null | undefined,
  uid: string,
  time: { from: number; until: number } | null
): Promise<void> {
  if (docs.server) {
    await docs.server(serverPatch({ [uid]: time }), false);
    return;
  }
  const { session, assignment } = refsOf(docs);
  const next = nextHold(hold, uid, time, Date.now());
  const batch = writeBatch(db);
  batch.update(
    session,
    new FieldPath('studentAccess', uid),
    time ? time.until : deleteField(),
    new FieldPath('studentAccessFrom', uid),
    time ? time.from : deleteField(),
    new FieldPath('passHold'),
    next
  );
  batch.update(assignment, { passHold: next });
  await batch.commit();
}

/** M4: gives students their own window; with `hold` the run is already closed, so it records the hold too. */
export async function scheduleStudents(
  docs: PassDocs,
  times: Readonly<Record<string, { from: number; until: number }>>,
  hold?: { current: PassHold | null | undefined }
): Promise<void> {
  await writePasses(docs, times, hold);
}

/** Takes back passes written by `scheduleStudents` when the teacher cancels before the close. */
export async function unscheduleStudents(
  docs: PassDocs,
  uids: readonly string[]
): Promise<void> {
  await writePasses(docs, Object.fromEntries(uids.map((u) => [u, null])));
}

/** The passes these students hold now (null for none), read before a Schedule overwrites them. */
export async function readPasses(
  docs: PassDocs,
  uids: readonly string[]
): Promise<Record<string, HeldPass | null>> {
  const snap = await getDoc(doc(db, docs.sessionCollection, docs.sessionId));
  const access = (snap.get('studentAccess') ?? {}) as Record<string, unknown>;
  const from = (snap.get('studentAccessFrom') ?? {}) as Record<string, unknown>;
  return Object.fromEntries(
    uids.map((u) => {
      const until = access[u];
      const f = from[u];
      return [
        u,
        typeof until === 'number'
          ? { from: typeof f === 'number' ? f : null, until }
          : null,
      ];
    })
  );
}

/** Puts back what `readPasses` saw, so a cancel keeps a pass the student already had. */
export async function restorePasses(
  docs: PassDocs,
  prior: Readonly<Record<string, HeldPass | null>>
): Promise<void> {
  await writePasses(docs, prior);
}

async function writePasses(
  docs: PassDocs,
  times: Readonly<Record<string, PassTime | null>>,
  hold?: { current: PassHold | null | undefined }
): Promise<void> {
  const entries = Object.entries(times);
  if (entries.length === 0) return;
  if (docs.server) {
    // A Schedule on a closed run asks the server to hold the run for it, as the client kinds do below.
    await docs.server(serverPatch(times), !!hold);
    return;
  }
  const now = Date.now();
  let next = hold?.current ?? null;
  if (hold) for (const [uid, t] of entries) next = nextHold(next, uid, t, now);
  const pairs: unknown[] = entries.flatMap(([uid, t]) => [
    new FieldPath('studentAccess', uid),
    t ? t.until : deleteField(),
    new FieldPath('studentAccessFrom', uid),
    t && t.from != null ? t.from : deleteField(),
  ]);
  if (hold && next) pairs.push(new FieldPath('passHold'), next);
  const [field, value, ...rest] = pairs as [FieldPath, unknown, ...unknown[]];
  const { session, assignment } = refsOf(docs);
  const batch = writeBatch(db);
  batch.update(session, field, value, ...rest);
  if (hold && next) batch.update(assignment, { passHold: next });
  await batch.commit();
}
