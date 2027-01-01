import { studentAccess } from '@/functions/src/shared/studentAccess';
export type StudentRowAction = 'unlock' | 'unsubmit' | 'reopen' | 'let-in';

export const STUDENT_ROW_ACTION_LABEL: Record<StudentRowAction, string> = {
  unlock: 'Unlock',
  unsubmit: 'Unsubmit',
  reopen: 'Reopen',
  'let-in': 'Let in now',
};

export interface StudentRowFacts {
  submitted: boolean;
  focusLocked: boolean;
  doorShut: boolean;
  doorClosed: boolean;
  canUnlock: boolean;
  canUnsubmit: boolean;
  canLetIn: boolean;
}

export function studentRowAction(f: StudentRowFacts): StudentRowAction | null {
  if (f.focusLocked && f.canUnlock) return 'unlock';
  if (f.submitted) return f.canUnsubmit ? 'unsubmit' : null;
  if (f.doorShut && f.canLetIn) return f.doorClosed ? 'reopen' : 'let-in';
  return null;
}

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
