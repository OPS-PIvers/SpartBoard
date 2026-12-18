// The one per-student action a monitor row offers, in Paul's words (Dec 17): Unlock, Unsubmit, Reopen or Let in now.
import { studentAccess } from './studentAccess';
export type StudentRowAction = 'unlock' | 'unsubmit' | 'reopen' | 'let-in';

export const STUDENT_ROW_ACTION_LABEL: Record<StudentRowAction, string> = {
  unlock: 'Unlock',
  unsubmit: 'Unsubmit',
  reopen: 'Reopen',
  'let-in': 'Let in now',
};

export interface StudentRowFacts {
  /** The attempt was submitted (by the student, a sweep or the focus rules). */
  submitted: boolean;
  /** Focus-mode tab rules submitted it. */
  focusLocked: boolean;
  /** The student can't get in right now: a close, a paused or closed class, or one not open yet. */
  doorShut: boolean;
  /** Of those, the quiz or the class has closed (rather than not open yet or paused). */
  doorClosed: boolean;
  canUnlock: boolean;
  canUnsubmit: boolean;
  canLetIn: boolean;
}

/** Unlock after a focus lockout, Unsubmit for submitted work, Reopen past a close, Let in now otherwise. */
export function studentRowAction(f: StudentRowFacts): StudentRowAction | null {
  if (f.focusLocked && f.canUnlock) return 'unlock';
  if (f.submitted) return f.canUnsubmit ? 'unsubmit' : null;
  if (f.doorShut && f.canLetIn) return f.doorClosed ? 'reopen' : 'let-in';
  return null;
}

/** The quiz or class has closed for this student; a class never opened (Ready) is not closed. */
export function doorClosedFor(
  session: Record<string, unknown>,
  uid: string | null,
  classId: string | null | undefined,
  now: number
): boolean {
  const a = studentAccess({
    session,
    uid,
    classKeys: classId ? [classId] : [],
    now,
  });
  if (a.door !== 'closed') return false;
  if (a.reason !== 'class-closed') return true;
  const rows = session.periodAccess as
    Record<string, { closedAt?: unknown; closeAt?: unknown }> | undefined;
  const row = classId ? rows?.[classId] : undefined;
  return (
    typeof row?.closedAt === 'number' ||
    (typeof row?.closeAt === 'number' && row.closeAt <= now)
  );
}

/** Why a student can't get in, shown beside Reopen or Let in now; null when they can or Pause already says it. */
export function doorNote(
  session: Record<string, unknown>,
  uid: string | null,
  classId: string | null | undefined,
  now: number
): string | null {
  const { door, reason } = studentAccess({
    session,
    uid,
    classKeys: classId ? [classId] : [],
    now,
  });
  if (door === 'open' || reason === 'student-paused') return null;
  if (reason === 'absent') return 'Marked absent';
  const ofClass = reason.startsWith('class-');
  if (door === 'paused') return ofClass ? 'Class paused' : 'Paused';
  if (door === 'closed' && doorClosedFor(session, uid, classId, now))
    return ofClass ? 'Class closed' : 'Closed';
  return ofClass ? 'Class not open yet' : 'Not open yet';
}
