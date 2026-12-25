import type { QuizSession } from '@/types';

export function openViewOnlyQuiz(session: QuizSession): QuizSession {
  if (session.mode !== 'view-only' || session.status === 'ended')
    return session;
  return {
    ...session,
    status: 'active',
    sessionMode: 'student',
    currentQuestionIndex: 0,
    questionPhase: 'answering',
    reviewStep: false,
    mediaResponseEnabled: false,
    publicQuestions: (session.publicQuestions ?? []).map((q) => ({
      ...q,
      timeLimit: 0,
    })),
  };
}
