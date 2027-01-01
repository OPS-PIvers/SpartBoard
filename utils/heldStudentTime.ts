import {
  deleteField,
  doc,
  FieldPath,
  getDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  readsStudentTimeDocs,
  sessionPassHold,
} from '@/functions/src/shared/studentTimeDocs';
import { isLetInPass } from '@/utils/periodAccess';
import {
  readSessionUnlessOffline,
  setStudentTimeDocs,
  withAllStudentTimes,
} from '@/utils/studentTimeDocs';
import type { HeldPass, PassHold } from '@/types';
import type { PeriodAccessPatch } from '@/hooks/usePeriodAccess';
import type { AssignmentClassCollections } from '@/hooks/useAssignmentClassActions';

export interface PassDocs {
  sessionCollection: string;
  sessionId: string;
  assignmentCollection: string;
  assignmentId: string;
  teacherUid: string;
  server?: (
    patch: PeriodAccessPatch,
    holdIfAllClosed: boolean
  ) => Promise<unknown>;
}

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

export type PriorPass = {
  from: number | null;
  until: number | null;
  ownTimes?: { openAt: number } | { withClass: true };
} | null;

const serverPatch = (
  times: Readonly<Record<string, PriorPass>>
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

export function nextHold(
  hold: PassHold | null | undefined,
  uid: string,
  pass: HeldPass | null,
  nowMs: number
): PassHold {
  const students = { ...hold?.students };
  if (pass) students[uid] = pass;
  else delete students[uid];
  const untils = Object.values(students).map((p) => p.until);
  return { until: untils.length > 0 ? Math.max(...untils) : nowMs, students };
}

const isQuiz = (docs: PassDocs): boolean =>
  docs.sessionCollection === 'quiz_sessions';

async function readSession(docs: PassDocs): Promise<Record<string, unknown>> {
  const sessionRef = refsOf(docs).session;
  const stored = (await getDoc(sessionRef)).data();
  return (await withAllStudentTimes(sessionRef, stored)) ?? {};
}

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
  const stored = !isQuiz(docs)
    ? {}
    : time
      ? await readSessionUnlessOffline(session)
      : await readSession(docs);
  const prior = passesIn(stored ?? {}, [uid], isQuiz(docs))[uid];
  const dropsOwnTimes =
    !time && isQuiz(docs) && !isLetInPass(prior?.until, prior?.from);
  const batch = writeBatch(db);
  if (readsStudentTimeDocs(stored))
    batch.update(session, { passHold: sessionPassHold(stored, next) });
  else
    batch.update(
      session,
      new FieldPath('studentAccess', uid),
      time ? time.until : deleteField(),
      new FieldPath('studentAccessFrom', uid),
      time ? time.from : deleteField(),
      new FieldPath('passHold'),
      next,
      ...(dropsOwnTimes
        ? [new FieldPath('studentOwnTimes', uid), deleteField()]
        : [])
    );
  if (isQuiz(docs))
    setStudentTimeDocs(batch, session, {
      [uid]: {
        studentAccess: time ? time.until : deleteField(),
        studentAccessFrom: time ? time.from : deleteField(),
        ...(dropsOwnTimes ? { studentOwnTimes: deleteField() } : {}),
      },
    });
  batch.update(assignment, { passHold: next });
  await batch.commit();
}

export async function scheduleStudents(
  docs: PassDocs,
  times: Readonly<Record<string, { from: number; until: number }>>,
  hold?: { current: PassHold | null | undefined }
): Promise<void> {
  await writePasses(docs, times, hold);
}

function ownTimesMark(
  mark: { openAt?: unknown; withClass?: unknown } | undefined
): Pick<NonNullable<PriorPass>, 'ownTimes'> | null {
  if (mark?.withClass === true) return { ownTimes: { withClass: true } };
  return typeof mark?.openAt === 'number'
    ? { ownTimes: { openAt: mark.openAt } }
    : null;
}

export async function readPasses(
  docs: PassDocs,
  uids: readonly string[]
): Promise<Record<string, PriorPass>> {
  return passesIn(await readSession(docs), uids, isQuiz(docs));
}

function passesIn(
  session: Record<string, unknown>,
  uids: readonly string[],
  quiz: boolean
): Record<string, PriorPass> {
  const access = (session.studentAccess ?? {}) as Record<string, unknown>;
  const from = (session.studentAccessFrom ?? {}) as Record<string, unknown>;
  const own = (quiz ? (session.studentOwnTimes ?? {}) : {}) as Record<
    string,
    { openAt?: unknown; withClass?: unknown } | undefined
  >;
  return Object.fromEntries(
    uids.map((u): [string, PriorPass] => {
      const until = access[u];
      const f = from[u];
      const mark = ownTimesMark(own[u]);
      if (typeof until === 'number')
        return [u, { from: typeof f === 'number' ? f : null, until, ...mark }];
      return [u, mark && { from: null, until: null, ...mark }];
    })
  );
}

export async function restorePasses(
  docs: PassDocs,
  prior: Readonly<Record<string, PriorPass>>
): Promise<void> {
  await writePasses(docs, prior);
}

async function writePasses(
  docs: PassDocs,
  times: Readonly<Record<string, PriorPass>>,
  hold?: { current: PassHold | null | undefined }
): Promise<void> {
  const entries = Object.entries(times);
  if (entries.length === 0) return;
  if (docs.server) {
    await docs.server(serverPatch(times), !!hold);
    return;
  }
  const now = Date.now();
  let next = hold?.current ?? null;
  if (hold)
    for (const [uid, t] of entries)
      next = nextHold(
        next,
        uid,
        t?.until != null ? { from: t.from, until: t.until } : null,
        now
      );
  const pairs: unknown[] = entries.flatMap(([uid, t]) => [
    new FieldPath('studentAccess', uid),
    t?.until ?? deleteField(),
    new FieldPath('studentAccessFrom', uid),
    t?.from ?? deleteField(),
    ...(t?.ownTimes === undefined
      ? []
      : [new FieldPath('studentOwnTimes', uid), t.ownTimes]),
  ]);
  if (hold && next) pairs.push(new FieldPath('passHold'), next);
  const [field, value, ...rest] = pairs as [FieldPath, unknown, ...unknown[]];
  const { session, assignment } = refsOf(docs);
  const stored = isQuiz(docs)
    ? await readSessionUnlessOffline(session)
    : undefined;
  const batch = writeBatch(db);
  if (!readsStudentTimeDocs(stored))
    batch.update(session, field, value, ...rest);
  else if (hold && next)
    batch.update(session, { passHold: sessionPassHold(stored, next) });
  if (isQuiz(docs))
    setStudentTimeDocs(
      batch,
      session,
      Object.fromEntries(
        entries.map(([uid, t]) => [
          uid,
          {
            studentAccess: t?.until ?? deleteField(),
            studentAccessFrom: t?.from ?? deleteField(),
            ...(t?.ownTimes === undefined
              ? {}
              : { studentOwnTimes: t.ownTimes }),
          },
        ])
      )
    );
  if (hold && next) batch.update(assignment, { passHold: next });
  await batch.commit();
}
