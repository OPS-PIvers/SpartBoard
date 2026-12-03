import { deleteField, doc, FieldPath, writeBatch } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { HeldPass, PassHold } from '@/types';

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

/** Changes or removes one held student's scheduled time on the quiz session, and the hold on both docs. */
export async function setHeldStudentTime(
  teacherUid: string,
  assignmentId: string,
  hold: PassHold | null | undefined,
  uid: string,
  time: { from: number; until: number } | null
): Promise<void> {
  const session = doc(db, 'quiz_sessions', assignmentId);
  const assignment = doc(
    db,
    'users',
    teacherUid,
    'quiz_assignments',
    assignmentId
  );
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

/** M4: gives students their own window on a quiz; with `hold` the run is already closed, so it records the hold too. */
export async function scheduleQuizStudents(
  teacherUid: string,
  assignmentId: string,
  times: Readonly<Record<string, { from: number; until: number }>>,
  hold?: { current: PassHold | null | undefined }
): Promise<void> {
  await writePasses(teacherUid, assignmentId, times, hold);
}

/** Takes back passes written by `scheduleQuizStudents` when the teacher cancels before the close. */
export async function unscheduleQuizStudents(
  teacherUid: string,
  assignmentId: string,
  uids: readonly string[]
): Promise<void> {
  await writePasses(
    teacherUid,
    assignmentId,
    Object.fromEntries(uids.map((u) => [u, null]))
  );
}

async function writePasses(
  teacherUid: string,
  assignmentId: string,
  times: Readonly<Record<string, { from: number; until: number } | null>>,
  hold?: { current: PassHold | null | undefined }
): Promise<void> {
  const entries = Object.entries(times);
  if (entries.length === 0) return;
  const now = Date.now();
  let next = hold?.current ?? null;
  if (hold) for (const [uid, t] of entries) next = nextHold(next, uid, t, now);
  const pairs: unknown[] = entries.flatMap(([uid, t]) => [
    new FieldPath('studentAccess', uid),
    t ? t.until : deleteField(),
    new FieldPath('studentAccessFrom', uid),
    t ? t.from : deleteField(),
  ]);
  if (hold && next) pairs.push(new FieldPath('passHold'), next);
  const [field, value, ...rest] = pairs as [FieldPath, unknown, ...unknown[]];
  const batch = writeBatch(db);
  batch.update(doc(db, 'quiz_sessions', assignmentId), field, value, ...rest);
  if (hold && next)
    batch.update(
      doc(db, 'users', teacherUid, 'quiz_assignments', assignmentId),
      { passHold: next }
    );
  await batch.commit();
}
