import type { AssignmentSummary } from '@/hooks/useStudentAssignments';
import type { TurnInCheck } from '@/hooks/useStudentTurnIns';

/** Attempts the student has left after a submission: a count, 'unlimited', or null when none or retakes don't apply. */
export type AttemptsLeft = number | 'unlimited' | null;

export function attemptsLeft(
  a: Pick<AssignmentSummary, 'attemptLimit'>,
  check:
    Pick<TurnInCheck, 'turnIn' | 'attemptsUsed' | 'retakeBlocked'> | undefined
): AttemptsLeft {
  if (a.attemptLimit === undefined || !check) return null;
  if (check.turnIn !== 'turned-in' || check.retakeBlocked) return null;
  return remainingAttempts(a.attemptLimit, check.attemptsUsed ?? 1);
}

/** Attempts left under a cap (null = unlimited) once `used` are submitted. */
export function remainingAttempts(
  limit: number | null,
  used: number
): AttemptsLeft {
  if (limit === null) return 'unlimited';
  const left = limit - used;
  return left > 0 ? left : null;
}

/** "2 attempts left", or "Unlimited attempts". */
export function attemptsLeftLabel(left: number | 'unlimited'): string {
  if (left === 'unlimited') return 'Unlimited attempts';
  return left === 1 ? '1 attempt left' : `${left} attempts left`;
}

interface QuizAttemptSession {
  sessionMode?: string;
  attemptLimit?: number | null;
  closeAt?: number | null;
}

interface QuizAttemptResponse {
  status?: string;
  completedAttempts?: number;
  discardedAttempts?: number;
}

/** A self-paced quiz's attempts left after this submission, counted as the quiz join counts them. */
export function quizAttemptsLeft(
  session: QuizAttemptSession,
  response: QuizAttemptResponse,
  nowMs: number
): AttemptsLeft {
  if (session.sessionMode !== 'student') return null;
  if (typeof session.closeAt === 'number' && nowMs >= session.closeAt)
    return null;
  const used = Math.max(
    (response.completedAttempts ?? 0) + (response.discardedAttempts ?? 0),
    response.status === 'completed' ? 1 : 0
  );
  return remainingAttempts(session.attemptLimit ?? null, used);
}
