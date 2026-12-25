import type { PlcAssessmentAggregate } from '@/types';

export interface AssessmentWeakQuestion {
  questionId: string;
  text: string;
  correctPercent: number;
  points: number;
}

export function weakestQuestions(
  perQuestion: PlcAssessmentAggregate['perQuestion'],
  limit = 3
): AssessmentWeakQuestion[] {
  return perQuestion
    .filter(
      (question) =>
        question.servedCount === undefined || question.servedCount >= 5
    )
    .sort(
      (a, b) =>
        a.correctPercent - b.correctPercent ||
        a.questionId.localeCompare(b.questionId)
    )
    .slice(0, Math.max(0, limit));
}
