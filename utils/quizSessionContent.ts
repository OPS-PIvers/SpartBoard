import type { QuizReadAloudManifest, QuizSession } from '@/types';
import { normalizeQuizSession } from '@/utils/quizQuestionNormalize';

export const QUIZ_CONTENT_COLLECTION = 'content';
export const QUIZ_CONTENT_DOC = 'questions';
export const QUIZ_READ_ALOUD_DOC = 'readAloud';

export type QuizSessionContent = Pick<
  QuizSession,
  'publicQuestions' | 'stimuli' | 'readAloudTextByStimulusId'
>;

export function mergeQuizSessionContent(
  session: QuizSession | null,
  content: QuizSessionContent | null,
  readAloudPaths: Partial<QuizReadAloudManifest> | null = null
): QuizSession | null {
  if (!session?.questionsInContent || !content) return session;
  return normalizeQuizSession({
    ...session,
    publicQuestions: Array.isArray(content.publicQuestions)
      ? content.publicQuestions
      : [],
    ...(content.stimuli ? { stimuli: content.stimuli } : {}),
    ...(content.readAloudTextByStimulusId
      ? { readAloudTextByStimulusId: content.readAloudTextByStimulusId }
      : {}),
    ...(readAloudPaths
      ? {
          readAloud: {
            ...session.readAloud,
            ...readAloudPaths,
          } as QuizReadAloudManifest,
        }
      : {}),
  });
}
