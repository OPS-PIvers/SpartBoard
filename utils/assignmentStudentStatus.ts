import type { AssignmentStudentStatus } from '@/components/assignmentsHub/AssignmentStatusChip';
import type { QuizResponse } from '@/types';

export function deriveQuizStudentStatus(
  response: Partial<Pick<QuizResponse, 'status' | 'grading'>> | undefined
): AssignmentStudentStatus {
  if (!response || !response.status || response.status === 'joined')
    return 'not-started';
  if (response.status === 'in-progress') return 'in-progress';
  return Object.keys(response.grading ?? {}).length > 0
    ? 'graded'
    : 'submitted';
}

export function deriveCompletedAtStudentStatus(
  completedAt: number | null | undefined,
  hasResponse: boolean
): AssignmentStudentStatus {
  if (!hasResponse) return 'not-started';
  return completedAt == null ? 'in-progress' : 'submitted';
}

export function deriveSubmissionStudentStatus(
  hasSubmission: boolean
): AssignmentStudentStatus {
  return hasSubmission ? 'submitted' : 'not-started';
}

export function deriveWritingStudentStatus(
  response: { status?: unknown } | undefined
): AssignmentStudentStatus {
  if (!response) return 'not-started';
  if (response.status === 'returned') return 'graded';
  return response.status === 'turned-in' ? 'submitted' : 'in-progress';
}
