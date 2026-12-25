import { answerSummary } from '@/utils/miniAppSubmissionText';

export const answerText = (answer: unknown): string => {
  if (answer === null || answer === undefined) return '';
  return typeof answer === 'string' ? answer : answerSummary(answer);
};
