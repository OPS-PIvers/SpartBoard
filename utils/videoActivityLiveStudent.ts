import type {
  VideoActivityAnswer,
  VideoActivityPublicQuestion,
  VideoActivitySession,
} from '@/types';
import { deriveVaLiveState } from '@/utils/videoActivityState';

export const QUESTION_CLOSED_REASON = 'question-closed';

export function isQuestionClosedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const details = (err as { details?: unknown }).details;
  return (
    typeof details === 'object' &&
    details !== null &&
    (details as { reason?: unknown }).reason === QUESTION_CLOSED_REASON
  );
}

export type LiveStudentScreen =
  | { kind: 'waiting' }
  | { kind: 'watch' }
  | { kind: 'ended' }
  | { kind: 'question'; question: VideoActivityPublicQuestion }
  | {
      kind: 'submitted';
      question: VideoActivityPublicQuestion;
      answer: string;
    }
  | {
      kind: 'revealed';
      question: VideoActivityPublicQuestion;
      answer: VideoActivityAnswer | null;
    }
  | { kind: 'closed'; question: VideoActivityPublicQuestion };

export function liveStudentScreen(
  session: Pick<VideoActivitySession, 'status' | 'live'>,
  questions: VideoActivityPublicQuestion[],
  answers: VideoActivityAnswer[],
  closedQuestionId: string | null = null
): LiveStudentScreen {
  const pacing = deriveVaLiveState(session);
  if (pacing.phase === 'ended') return { kind: 'ended' };
  if (pacing.phase === 'lobby') return { kind: 'waiting' };
  if (pacing.phase === 'watching') return { kind: 'watch' };
  const question = questions.find((q) => q.id === pacing.questionId);
  if (!question) return { kind: 'watch' };
  const answer = answers.find((a) => a.questionId === question.id) ?? null;
  if (pacing.answerRevealed) return { kind: 'revealed', question, answer };
  if (answer) return { kind: 'submitted', question, answer: answer.answer };
  if (pacing.open && closedQuestionId !== question.id)
    return { kind: 'question', question };
  return { kind: 'closed', question };
}
