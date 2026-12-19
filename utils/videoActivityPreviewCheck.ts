import type { VideoActivityCheckResult, VideoActivityQuestion } from '@/types';
import { gradeVideoActivityAnswer } from '@/utils/videoActivityGrading';

export function previewCheckAnswer(
  key: readonly VideoActivityQuestion[],
  showResult: boolean,
  questionId: string,
  answer: string
): VideoActivityCheckResult {
  const question = key.find((q) => q.id === questionId);
  if (!question) return { isCorrect: null, correctAnswer: '' };
  const correctAnswer = question.correctAnswer ?? '';
  if (!showResult || (question.type ?? 'MC') === 'SA') {
    return { isCorrect: null, correctAnswer };
  }
  return {
    isCorrect: gradeVideoActivityAnswer(question, answer).isCorrect,
    correctAnswer,
  };
}
