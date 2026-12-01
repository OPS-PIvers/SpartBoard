import type { CreateAssignmentOptions } from '@/hooks/quizAssignments/types';

export interface AssignStart {
  initialStatus: CreateAssignmentOptions['initialStatus'];
  periodAccess?: CreateAssignmentOptions['periodAccess'];
  /** The shared open time, for a session with no class rows. */
  openAt?: number | null;
}

/** What the teacher does next, matching how a new quiz assignment starts. */
export function assignStartLine(start: AssignStart, now: number): string {
  if (start.initialStatus === 'paused')
    return 'Press Play when you’re ready to start.';
  const rows = Object.values(start.periodAccess ?? {});
  // Only "Different time for each student" closes a new run's classes, each with a closed time.
  if (rows.length > 0 && rows.every((row) => row.closedAt != null))
    return 'Each student can start at their own time.';
  if (rows.some((row) => row.state === 'closed'))
    return 'Start each class when you’re ready.';
  if (rows.some((row) => (row.openAt ?? 0) > now))
    return 'Each class opens at its scheduled time.';
  if (rows.length === 0 && (start.openAt ?? 0) > now)
    return 'The quiz opens at its scheduled time.';
  return 'Students can join now.';
}

/** The toast after a quiz assign; `link` says how the student link went. */
export function assignCreatedToast(
  start: AssignStart,
  link: 'copied' | 'failed' | 'none',
  now: number
): string {
  const lead =
    link === 'copied'
      ? 'Student link copied.'
      : link === 'failed'
        ? 'Assignment created. The student link could not be copied.'
        : 'Assignment created.';
  return `${lead} ${assignStartLine(start, now)}`;
}
