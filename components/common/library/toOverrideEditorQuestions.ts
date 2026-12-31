import { isFreeResponseType, type QuizQuestion } from '@/types';
import type { OverrideEditorQuestion } from './OverrideEditorRow';
import { modifiedTextFor } from '@/functions/src/shared/quizModificationLevels';

export function toOverrideEditorQuestions(
  data: { questions: QuizQuestion[] } | null | undefined
): OverrideEditorQuestion[] {
  if (!data || !Array.isArray(data.questions)) return [];
  return data.questions.map((q, index) => ({
    id: q.id,
    levelText: {
      1: modifiedTextFor(q, 1),
      2: modifiedTextFor(q, 2),
    },
    label: q.text || `Question ${index + 1}`,
    options:
      q.type === 'MC'
        ? [
            { id: `${q.id}-correct`, text: q.correctAnswer, isCorrect: true },
            ...q.incorrectAnswers.map((text, i) => ({
              id: `${q.id}-incorrect-${i}`,
              text,
              isCorrect: false,
            })),
          ]
        : undefined,
    isWritten: isFreeResponseType(q.type),
  }));
}
